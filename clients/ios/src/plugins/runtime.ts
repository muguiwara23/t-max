// Administrador de las cajas de los plugins. Cada plugin activo tiene su propia caja (WebView invisible que dibuja
// <PluginHost/>); se arranca la primera vez que se le pide algo y se apaga sola tras unos minutos sin uso.
// Todo lo que el plugin pide a internet pasa por aquí y se revisa contra el manifiesto o un permiso explícito.
import {
  hostAllowed,
  kinoAudioHost,
  kinoPermissionHost,
  kinoServerMatches,
  parseHttpUrl,
  normalizeEpisodes,
  normalizeItems,
  normalizePage,
  normalizeRows,
  normalizeStream,
  PluginError,
  type PluginEpisode,
  type PluginItem,
  type PluginManifest,
  type PluginPage,
  type PluginRow,
  type PluginStream,
} from '@tmax/core';

import { formProblem, DomainPermissions, type PermissionKind } from './permissions';
import { pc } from '../platform/pc';
import { hasPluginMetadataKey, pluginArt, pluginMetadata } from '../data/meta';
import { lookup, MetadataQueue } from './metadata';
import { checked, contract, destination, repoOf, RequestBudget } from './protocol';
import { Alert, Platform } from 'react-native';
import { logEvent } from '../data/diag';
import { pluginOptions, listPlugins, pluginSession, getPlugin, getPluginCode, getPluginStore, onPluginCodeChanged, setPluginStore } from '../data/plugins';

const CALL_TIMEOUT = 60000;
const START_TIMEOUT = 20000;
const IDLE_STOP = 10 * 60000;
const FETCH_TIMEOUT = 30000;
const MAX_BODY = 8 * 1024 * 1024;

interface Pending {
  hints?: Set<string>;
  stage: string;
  res: (v: unknown) => void;
  rej: (e: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

interface Box {
  id: string;
  /** Cambia cada vez que la caja se vuelve a crear (la WebView se monta de nuevo). */
  key: string;
  manifest: PluginManifest;
  send: ((s: string) => void) | null;
  budget: RequestBudget;
  metadata: MetadataQueue;
  serving: boolean;
  busy: number;
  started: Promise<void>;
  startOk: () => void;
  startFail: (e: Error) => void;
  calls: Map<number, Pending>;
  idle: ReturnType<typeof setTimeout> | null;
  logs: number;
  lastLog?: string;
  grants: DomainPermissions;
  session?: ReturnType<typeof pluginSession>;
}

const boxes = new Map<string, Box>();
let seq = 0;

// ---- lo que <PluginHost/> dibuja ----

export interface BoxView {
  id: string;
  key: string;
}
const viewListeners = new Set<(list: BoxView[]) => void>();
export function activeBoxes(): BoxView[] {
  return [...boxes.values()].map((b) => ({ id: b.id, key: b.key }));
}
export function onBoxes(l: (list: BoxView[]) => void): () => void {
  viewListeners.add(l);
  return () => viewListeners.delete(l);
}
function boxesChanged(): void {
  const list = activeBoxes();
  for (const l of viewListeners) l(list);
}

/** Si el código o los ajustes cambian (o se quita el plugin), su caja se cierra; la próxima petición la recrea. */
onPluginCodeChanged((id) => stop(id, 'El plugin se actualizó.'));

function stop(id: string, why: string): void {
  const b = boxes.get(id);
  if (!b) return;
  b.grants.close();
  boxes.delete(id);
  notifyPermissions();
  if (b.idle) clearTimeout(b.idle);
  b.startFail(new PluginError(why));
  for (const p of b.calls.values()) {
    clearTimeout(p.timer);
    p.rej(new PluginError(why));
  }
  b.calls.clear();
  boxesChanged();
}

function touch(b: Box): void {
  if (b.idle) clearTimeout(b.idle);
  b.idle = setTimeout(() => {
    if (b.calls.size === 0) stop(b.id, 'Sin uso.');
    else touch(b);
  }, IDLE_STOP);
}

async function boxFor(id: string): Promise<Box> {
  let b = boxes.get(id);
  if (!b) {
    const info = await getPlugin(id);
    if (!info) throw new PluginError('Ese plugin ya no está instalado.');
    if (!info.enabled) throw new PluginError('Ese plugin está apagado (Ajustes → Plugins).');
    const concurrent = boxes.get(id);
    if (concurrent) return concurrent;
    let ok!: () => void;
    let fail!: (e: Error) => void;
    const started = new Promise<void>((res, rej) => {
      ok = res;
      fail = rej;
    });
    started.catch(() => {});
    const session = info.manifest.kinoAccess === 'server' ? pluginSession(id) : undefined;
    if (info.manifest.kinoAccess === 'server' && !session) throw new PluginError('Abre Ajustes → Plugins e inicia sesión en tu servidor.');
    b = { id, session, budget: new RequestBudget(), metadata: new MetadataQueue(), serving: false, busy: 0, grants: new DomainPermissions(), key: `${id}#${++seq}`, manifest: info.manifest, send: null, started, startOk: ok, startFail: fail, calls: new Map(), idle: null, logs: 0 };
    const box = b;
    const t = setTimeout(() => box.startFail(new PluginError('El plugin tardó demasiado en arrancar.')), START_TIMEOUT);
    started.then(() => clearTimeout(t), () => clearTimeout(t));
    boxes.set(id, b);
    boxesChanged();
  }
  touch(b);
  return b;
}

// ---- mensajes que llegan de la caja ----

/** La WebView avisa aquí lo que manda la página. `send` le contesta. */
export function handleBoxMessage(key: string, data: string, send: (s: string) => void): void {
  const b = [...boxes.values()].find((x) => x.key === key);
  if (!b) return;
  let m: Record<string, unknown>;
  try {
    m = JSON.parse(data) as Record<string, unknown>;
  } catch {
    return;
  }
  switch (m.t) {
    case 'ready':
      if (b.send) return;
      b.send = send;
      void (async () => {
        const [code, info, store] = await Promise.all([getPluginCode(b.id), getPlugin(b.id), getPluginStore(b.id)]);
        if (boxes.get(b.id) !== b || !code || !info?.enabled) return b.startFail(new PluginError('Ese plugin ya no está instalado.'));
        send(JSON.stringify({ t: 'load', code, engine: info.manifest.engine, catalog: info.manifest.kinoCatalog, apiVersion: b.manifest.kinoVersion ?? b.manifest.apiVersion, device: Platform.isTV ? 'tv' : 'phone', large: b.manifest.kinoLarge, provider: !!b.manifest.kinoProtocol?.provides, settings: b.session ? { server: b.session.server, user: b.session.user } : pluginOptions(info), store: b.session ? {} : store }));
      })().catch((e: unknown) => b.startFail(new PluginError(String(e))));
      break;
    case 'loaded':
      b.startOk();
      break;
    case 'loadError':
      if (!b.session && b.manifest.engine !== 'kino') log(b, `no arrancó: ${String(m.error)}`);
      b.startFail(new PluginError(b.manifest.engine === 'kino'
        ? `Kino API ${b.manifest.apiVersion} · Carga del módulo · ${String(m.error)}`
        : `El plugin tiene un error: ${String(m.error)}`));
      break;
    case 'result': {
      const p = b.calls.get(Number(m.id));
      if (!p) return;
      b.calls.delete(Number(m.id));
      clearTimeout(p.timer);
      if (m.ok) p.res(m.value);
      else {
        const detail = String(m.error ?? 'Error del plugin');
        const hints = [...(p.hints ?? [])].filter(h => !detail.includes(h));
        p.rej(new PluginError([detail, ...hints].join(' · ')));
      }
      break;
    }
    case 'service':
    case 'fetch': {
      // Solo asociar un fallo si hay una única operación candidata en esta caja.
      const pending = b.calls.size === 1 ? [...b.calls.values()][0] : undefined;
      const reply = (r: Record<string, unknown>) => {
        if (boxes.get(b.id) !== b) return;
        if (b.manifest.engine === 'kino' && (!r.ok || Number(r.status) >= 400)) {
          const step = pending?.stage ?? 'consulta';
          const op = m.t === 'fetch' ? (m.method === 'POST' ? 'POST' : m.method === 'GET' ? 'GET' : 'otro método')
            : m.service === 'call' ? 'proveedor' : 'metadatos';
          const reason = r.ok ? 'HTTP ' + Number(r.status) : String(r.error ?? 'Error');
          log(b, step + ' · ' + (reason.startsWith(op + ' ') ? reason : op + ' · ' + reason));
        }
        if (pending && b.manifest.engine === 'kino' && !r.ok && typeof r.error === 'string') {
          const source = m.t === 'fetch' ? 'Red' : m.service === 'call' ? 'Proveedor' : 'TMDB';
          pending.hints ??= new Set();
          if (pending.hints.size < 3) pending.hints.add(source + ' · ' + r.error);
        }
        send(JSON.stringify(r));
      };
      const metadata = b.manifest.engine === 'kino' && m.t === 'service' && (m.service === 'tmdb' || m.service === 'meta');
      if (b.manifest.engine === 'kino' && ((!metadata && b.busy >= 12) || !b.budget.take('total', 600, 600000))) {
        reply({ t: 'fetched', id: m.id, ok: false, code: 'rate_limited', error: 'Demasiadas solicitudes. Espera un momento.' });
        break;
      }
      if (!metadata) b.busy++;
      void (m.t === 'fetch' ? doFetch(b, m) : service(b, m)).then(reply)
        .catch(() => reply({ t: 'fetched', id: m.id, ok: false, code: 'unavailable', error: 'Servicio no disponible.' }))
        .finally(() => { if (!metadata) b.busy--; });
      break;
    }
    case 'store':
      if (!b.session && typeof m.key === 'string') void setPluginStore(b.id, m.key, typeof m.value === 'string' ? m.value : null, b.manifest).catch(() => {});
      break;
    case 'log':
      if (!b.session && b.manifest.engine !== 'kino') log(b, String(m.text ?? ''));
      break;
  }
}

function log(b: Box, text: string): void {
  // Un plugin no puede llenar el registro: máximo 30 líneas por arranque.
  if (b.lastLog === text || b.logs++ >= 30) return;
  b.lastLog = text;
  logEvent({ kind: 'info', source: `plugin ${b.manifest.name}`, msg: text.slice(0, 300) });
}

const BAD_HEADER = /^(host|content-length|connection|transfer-encoding|upgrade|te|trailer|cookie|proxy-.*|sec-.*)$/i;

const permissionListeners = new Set<() => void>();
function notifyPermissions() { for (const update of permissionListeners) update(); }
export function onPermissionsChanged(update: () => void): () => void {
  permissionListeners.add(update);
  return () => { permissionListeners.delete(update); };
}
export function pluginPermissions(id: string) { return boxes.get(id)?.grants.list() ?? []; }
export function forgetPermission(id: string, key: string) {
  boxes.get(id)?.grants.forget(key);
  notifyPermissions();
}

// Un solo diálogo visible, aun si el plugin intenta abrir varias conexiones en paralelo.
let dialogs = Promise.resolve();
async function askDomain(b: Box, host: string, kind: PermissionKind): Promise<boolean> {
  if (boxes.get(b.id) !== b) return false;
  const allowed = await b.grants.request(kind, host, () => {
    const result = dialogs.then(() => new Promise<boolean>((resolve) => {
      if (boxes.get(b.id) !== b || ((!['reproducción', 'audio'].includes(kind)) && !b.calls.size)) return resolve(false);
      const timer = setTimeout(() => resolve(false), 45000);
      const finish = (ok: boolean) => { clearTimeout(timer); resolve(ok); };
      Alert.alert('Permiso temporal de ' + kind,
        host + '\n¿Permites a ' + b.manifest.name + ' usar este destino para ' + kind + '? Puedes cambiarlo en Ajustes → Plugins.',
        [{ text: 'Denegar', style: 'cancel', onPress: () => finish(false) },
         { text: 'Permitir', onPress: () => finish(true) }], { cancelable: true, onDismiss: () => finish(false) });
    }));
    dialogs = result.then(() => {}, () => {});
    return result;
  });
  notifyPermissions();
  return allowed && boxes.get(b.id) === b;
}

async function service(b: Box, m: Record<string, unknown>) {
  const base = { t: 'fetched', id: m.id };
  const active = [...b.calls.keys()];
  const live = () => boxes.get(b.id) === b && active.some(n => b.calls.has(n));
  const api = b.manifest.kinoVersion ?? b.manifest.apiVersion ?? 0;
  try {
    if (b.manifest.engine !== 'kino' || b.session || !live()) throw Error('not_declared');
    let value: unknown;
    if (m.service === 'call' && api >= 20) {
      if (b.serving) throw Error('provider_busy');
      const d = destination(b.manifest.kinoProtocol?.consumes, m.alias, m.method);
      if (!b.budget.take(d.repo + ':' + d.door, 30, 10000)) throw Error('rate_limited');
      const candidates = (await listPlugins()).filter(p => p.id !== b.id &&
        p.manifest.engine === 'kino' && !p.manifest.kinoAccess &&
        repoOf(p.manifest.manifestUrl) === d.repo && repoOf(p.manifest.entryUrl) === d.repo);
      const matches = candidates.filter(p => p.enabled);
      if (!candidates.length) throw Error('provider_absent');
      if (!matches.length) throw Error('provider_disabled');
      if (matches.length > 1) throw Error('provider_ambiguous');
      const target = matches[0];
      if (!target || !target.manifest.kinoProtocol ||
          target.manifest.kinoProtocol.adult !== b.manifest.kinoProtocol?.adult) throw Error('provider_missing');
      const spec = contract(target.manifest.kinoProtocol.provides, d.door, d.method);
      const arg = checked(m.arg === undefined ? {} : m.arg, spec.input, spec.types, true);
      const label = d.repo + ' · ' + d.door + '.' + d.method + ' · ' + target.manifest.version;
      if (!live() || !await askDomain(b, label, 'comunicación') || !live()) throw Error('denied');
      const provider = await boxFor(target.id);
      if (provider.serving || b.serving || !live() || JSON.stringify(provider.manifest) !== JSON.stringify(target.manifest)) throw Error('provider_busy');
      provider.serving = true;
      let result: unknown;
      try {
        result = (await call(target.id, spec.fn, [arg], provider, live)).value;
      } catch { throw Error('provider_failed'); }
      finally { provider.serving = false; }
      value = checked(result, spec.output, spec.types, false);
    } else if (m.service === 'meta' || m.service === 'tmdb') {
      const key = JSON.stringify([active, m.service, m.query, m.path, m.params]);
      if (key.length > 16384) throw Error('invalid_request');
      value = await b.metadata.run(key, async () => {
        if (!live() || !await askDomain(b, 'TMDB', 'metadatos') || !live()) throw Error('denied');
        if (!await hasPluginMetadataKey()) throw Error('no_tmdb_key');
        if (!b.budget.take('metadata', 30, 60000)) throw Error('rate_limited');
        const get = (path: string, params?: unknown) => {
          if (!live() || !b.budget.take('tmdb', 20, 10000)) throw Error('rate_limited');
          return pluginMetadata(path, params);
        };
        if (m.service === 'tmdb') return get(String(m.path), m.params);
        else {
          const query = m.query as { ids?: unknown; type?: unknown } | undefined;
          const row = await lookup(api >= 9 ? query : { ids: query?.ids, type: query?.type }, get);
          return row && { ...row, poster: pluginArt(row.poster), backdrop: pluginArt(row.backdrop) };
        }
      });
    } else throw Error('not_declared');
    return { ...base, ok: true, value };
  } catch (e) {
    const errors: Record<string, string> = {
      denied: 'Permiso denegado.', no_tmdb_key: 'Configura la llave de TMDB en Ajustes y pulsa Probar y guardar.',
      invalid_request: 'Consulta inválida.', rate_limited: 'Demasiadas consultas.', not_found: 'Sin resultados.',
      not_declared: 'Función no declarada.', provider_missing: 'Falta un proveedor compatible y activo.',
      provider_absent: 'No se encontró el proveedor del repositorio declarado.',
      provider_disabled: 'El proveedor está desactivado en Ajustes → Plugins.',
      provider_ambiguous: 'Hay varios proveedores activos para este repositorio.',
      provider_busy: 'Proveedor ocupado.', provider_failed: 'Falló el proveedor.',
      bad_input: 'Datos de entrada inválidos.', bad_output: 'Respuesta del proveedor inválida.',
      invalid_key: 'Revisa la clave configurada en Ajustes.', unavailable: 'Servicio no disponible.',
    };
    const code = e instanceof Error && Object.prototype.hasOwnProperty.call(errors, e.message) ? e.message : 'unavailable';
    return { ...base, ok: false, code, error: errors[code] };
  }
}

async function doFetch(b: Box, m: Record<string, unknown>): Promise<Record<string, unknown>> {
  const id = m.id;
  const url = typeof m.url === 'string' ? m.url : '';
  if (b.manifest.engine === 'kino' && (url.length > 8192 || !b.budget.take('fetch', 60, 60000) ||
      (typeof m.body === 'string' && m.body.length > 1048576))) {
    return { t: 'fetched', id, ok: false, code: 'rate_limited', error: 'Límite de solicitudes o tamaño excedido.' };
  }
  const gated = !!b.manifest.kinoNetwork;
  const external = gated || (!b.session && !hostAllowed(url, b.manifest.hosts));
  const desktop = pc();
  const post = gated && m.method === 'POST';
  const active = [...b.calls.keys()];
  const inProgress = () => boxes.get(b.id) === b && active.some(key => b.calls.has(key));
  const feed = external && (m.method === 'GET' || post) && b.calls.size
    ? gated ? kinoPermissionHost(b.manifest, url, 'consulta') : b.manifest.kinoAccess === 'podcast' ? kinoAudioHost(url) : null
    : null;
  const block = (error: string) => {
    if (b.manifest.engine !== 'kino') log(b, error);
    return { t: 'fetched', id, ok: false, code: 'denied', error };
  };
  if (gated) {
    if (!inProgress()) return block('Consulta fuera de una operación activa.');
    if (!post && m.method !== 'GET') return block(m.method === 'HEAD' ? 'Método HEAD no admitido.' : 'Método HTTP no admitido.');
    const parsed = parseHttpUrl(url);
    if (!parsed || !url.startsWith('https://')) return block('Dirección inválida o sin HTTPS.');
    if (parsed.port && parsed.port !== '443') return block('Puerto distinto de 443.');
    if (!kinoAudioHost(url)) return block('Nombre de dominio no permitido.');
    if (post) {
      const reason = formProblem(hostAllowed(url, b.manifest.hosts), !!desktop, m.body, m.headers);
      if (reason) return block(reason);
    }
  }
  const kind = post ? 'envío de formulario' : gated ? 'consulta' : 'RSS';
  if ((b.session && !kinoServerMatches(b.session.server, url)) ||
      (b.manifest.engine === 'kino' && !url.startsWith('https://')) || (external && !feed)) {
    return block('El dominio no está autorizado para esta consulta.');
  }
  if (external && feed && (!await askDomain(b, feed, kind) || !inProgress())) {
    return block('Consulta denegada o vencida. Revisa los permisos en Ajustes → Plugins.');
  }
  const method = m.method === 'POST' || m.method === 'HEAD' ? m.method : 'GET';
  const headers: Record<string, string> = {};
  if (!external && m.headers && typeof m.headers === 'object') {
    for (const [k, v] of Object.entries(m.headers as Record<string, unknown>).slice(0, 30)) {
      if (typeof v === 'string' && /^[A-Za-z0-9-]{1,64}$/.test(k) && !BAD_HEADER.test(k) && !/[\r\n]/.test(v)) headers[k] = v;
    }
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT);
  try {
    let payload = method === 'POST' && typeof m.body === 'string' ? m.body : undefined;
    // La contraseña solo sale hacia la ruta de autenticación del origen elegido.
    if (b.session && method === 'POST') {
      if (url !== b.session.server + '/auth') throw new Error('Ruta no permitida');
      payload = JSON.stringify({ user: b.session.user, password: b.session.password });
      headers['Content-Type'] = 'application/json';
    }
    if (external && desktop) {
      const r = await desktop.pluginRequest(url, post ? String(m.body) : null);
      return { t: 'fetched', id, ok: true, status: r.status, body: r.body, url, headers: {} };
    }
    const res = await fetch(url, { method, headers, body: payload, signal: ctrl.signal,
      ...(external || b.session ? { credentials: 'omit' as const, redirect: 'error' as const } : {}) });
    if (res.url && ((b.session && !kinoServerMatches(b.session.server, res.url)) ||
        (external && kinoAudioHost(res.url) !== feed))) throw new Error('Redirección no permitida');
    let body = '';
    if (m.catalog === true && b.manifest.engine === 'kino' && b.manifest.kinoCatalog) {
      // Un carácter por byte para transportar gzip sin perder datos al decodificar UTF-8.
      const limit = 2 * 1024 * 1024;
      if (Number(res.headers.get('content-length')) > limit) throw new Error('Catálogo demasiado grande');
      const bytes = new Uint8Array(await res.arrayBuffer());
      if (bytes.length > limit) throw new Error('Catálogo demasiado grande');
      for (let i = 0; i < bytes.length; i += 8192) body += String.fromCharCode(...bytes.subarray(i, i + 8192));
    } else if (method !== 'HEAD') body = await res.text();
    if (body.length > MAX_BODY) return { t: 'fetched', id, ok: false, error: 'La respuesta es demasiado grande.' };
    const out: Record<string, string> = {};
    let n = 0;
    res.headers.forEach((v, k) => {
      if (n++ < 40 && !/^set-cookie$/i.test(k)) out[k.toLowerCase()] = v;
    });
    return { t: 'fetched', id, ok: true, status: res.status, url: res.url || url, headers: out, body };
  } catch (e: unknown) {
    const reason = e instanceof Error ? e.message : e;
    const timeout = ctrl.signal.aborted || reason === 'plugin_timeout' || (e instanceof Error && e.name === 'AbortError');
    const errors = new Map([
      ['plugin_dns', 'No se pudo resolver el dominio.'],
      ['plugin_connect', 'Falló la conexión HTTPS.'],
      ['plugin_redirect', 'El sitio respondió con una redirección no permitida.'],
      ['plugin_size', 'La respuesta superó 8 MiB.'],
      ['plugin_read', 'Se interrumpió la descarga.'],
    ]);
    const msg = timeout ? 'El sitio no respondió a tiempo.' :
      (typeof reason === 'string' && errors.get(reason)) || 'No se pudo conectar con el sitio.';
    return { t: 'fetched', id, ok: false, code: timeout ? 'timeout' : 'network', error: msg };
  } finally {
    clearTimeout(timer);
  }
}

// ---- pedirle algo al plugin ----

async function call(id: string, method: string, args: unknown[], expected?: Box, live?: () => boolean): Promise<{ value: unknown; manifest: PluginManifest; box: Box }> {
  const b = expected ?? await boxFor(id);
  try {
    await b.started;
  } catch (e) {
    // La próxima petición vuelve a intentar desde cero (otra caja).
    if (boxes.get(id) === b) stop(id, 'No arrancó.');
    throw e;
  }
  if (!b.send || boxes.get(id) !== b || (live && !live())) throw new PluginError('La caja del plugin no está lista.');
  const n = ++seq;
  const value = await new Promise<unknown>((res, rej) => {
    const timer = setTimeout(() => {
      b.calls.delete(n);
      rej(new PluginError('El plugin tardó demasiado en contestar.'));
    }, expected ? 10000 : CALL_TIMEOUT);
    b.calls.set(n, { res, rej, timer, stage: ['home', 'browse', 'search', 'resolve', 'details', 'episodes'].includes(method) ? method : 'servicio' });
    b.send!(JSON.stringify({ t: 'call', id: n, method, args }));
  }).catch((err: unknown) => {
    if (b.manifest.engine !== 'kino') throw err;
    const stage: Record<string, string> = { home: 'Portada', browse: 'Catálogo', search: 'Búsqueda', episodes: 'Episodios', resolve: 'Reproducción' };
    throw new PluginError(`Kino API ${b.manifest.apiVersion} · ${stage[method] ?? method} · ${pluginErrorText(err)}`);
  });
  touch(b);
  return { value, manifest: b.manifest, box: b };
}

/** Filas del inicio del plugin. */
export async function pluginHome(id: string): Promise<PluginRow[]> {
  return normalizeRows((await call(id, 'home', [])).value);
}

/** "Ver más" de una fila: página siguiente (cursor null = la primera). */
export async function pluginBrowse(id: string, rowId: string, cursor: string | null): Promise<PluginPage> {
  return normalizePage((await call(id, 'browse', [rowId, cursor])).value);
}

export async function pluginSearch(id: string, query: string): Promise<PluginItem[]> {
  return (await pluginSearchPage(id, query, null)).items;
}

export async function pluginSearchPage(id: string, query: string, cursor: string | null): Promise<PluginPage> {
  const q = query.trim().slice(0, 200);
  if (!q) return normalizePage({ items: [] });
  const v = (await call(id, 'search', cursor ? [q, cursor] : [q])).value;
  return normalizePage(Array.isArray(v) ? { items: v } : v);
}

/** Ficha completa de un título (si el plugin la sabe dar; si no, null). */
export async function pluginDetails(id: string, itemId: string): Promise<PluginItem | null> {
  try {
    const v = (await call(id, 'details', [itemId])).value;
    return normalizeItems([v])[0] ?? null;
  } catch {
    return null;
  }
}

export async function pluginEpisodes(id: string, itemId: string): Promise<PluginEpisode[]> {
  return normalizeEpisodes((await call(id, 'episodes', [itemId])).value);
}

/** El enlace a reproducir: se verifica contra el manifiesto o el permiso explícito de esta caja. */
export async function pluginResolve(id: string, itemId: string): Promise<PluginStream> {
  const r = await call(id, 'resolve', [itemId]).catch((error: unknown) => {
    const current = boxes.get(id);
    if (current?.manifest.engine === 'kino') log(current, 'resolve · El plugin falló antes de entregar un enlace.');
    throw error;
  });
  const url = String((r.value as { url?: unknown } | null)?.url ?? '');
  const mode = r.manifest.kinoAccess;
  if (mode === 'server') {
    const server = r.box.session?.server;
    if (!server || !kinoServerMatches(server, url)) throw new PluginError('El video salió de tu servidor.');
    const stream = normalizeStream(r.value, [parseHttpUrl(server)!.host]);
    stream.subtitles = stream.subtitles.filter(s => kinoServerMatches(server, s.url));
    return stream;
  }
  if (r.manifest.kinoNetwork) {
    const host = kinoPermissionHost(r.manifest, url, 'reproducción');
    if (!host) {
      log(r.box, url ? 'resolve · Destino de reproducción no autorizado.' : 'resolve · El plugin respondió sin enlace directo.');
      throw new PluginError('Reproducción bloqueada. Se requiere un dominio permitido con HTTPS en el puerto 443.');
    }
    if (!await askDomain(r.box, host, 'reproducción')) throw new PluginError('Reproducción denegada. Revisa Ajustes → Plugins.');
    // Un permiso para un enlace directo no autoriza cabeceras ni recursos adicionales.
    const direct = normalizeStream({ url, durationSec: (r.value as PluginStream).durationSec }, [host]);
    log(r.box, 'resolve · Enlace directo validado para el reproductor.');
    return direct;
  }
  if (mode === 'radio' || mode === 'podcast') {
    const host = kinoAudioHost(url);
    if (!host) throw new PluginError('Esta prueba solo reproduce audio HTTPS en el puerto 443.');
    if (!await askDomain(r.box, host, 'audio')) throw new PluginError('Reproducción cancelada.');
    return normalizeStream({ url, durationSec: (r.value as PluginStream).durationSec }, [host]);
  }
  return normalizeStream(r.value, r.manifest.hosts);
}

/** Texto para mostrar de un error de plugin. */
export function pluginErrorText(e: unknown): string {
  return e instanceof Error ? e.message.replace(/^PluginError:\s*/, '') : String(e);
}
