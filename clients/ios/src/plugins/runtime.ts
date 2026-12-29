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
import { backupSources, expiry, publicVideoHeaders, supportedSource, trackUrls } from './playback-session';
import { pc } from '../platform/pc';
import { hasPluginMetadataKey, pluginArt, pluginMetadata } from '../data/meta';
import { lookup, MetadataCache, MetadataQueue, tmdbQuery } from './metadata';
import { failureCategory, prefixEnd, streamSummary, authorDoor, providerInfo, checked, contract, destination, repoOf, RequestBudget } from './protocol';
import { Alert, Platform } from 'react-native';
import { logEvent } from '../data/diag';
import { type PluginInfo, pluginOptions, listPlugins, pluginSession, getPlugin, getPluginCode, getPluginStore, onPluginCodeChanged, setPluginStore } from '../data/plugins';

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
  cache: MetadataCache;
  serving: boolean;
  waiting: number;
  tail: Promise<void>;
  busy: number;
  started: Promise<void>;
  startOk: () => void;
  startFail: (e: Error) => void;
  calls: Map<number, Pending>;
  idle: ReturnType<typeof setTimeout> | null;
  logs: number;
  grantedHeadersLogged?: boolean;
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
// La caja se descarga por inactividad. Su sesión solo vive en memoria y se invalida al cambiar el plugin.
const sleeping = new Map<string, DomainPermissions>();
onPluginCodeChanged((id) => stop(id, 'El plugin se actualizó.'));

function stop(id: string, why: string, idle = false): void {
  sleeping.get(id)?.close();
  sleeping.delete(id);
  const b = boxes.get(id);
  if (!b) { notifyPermissions(); return; }
  if (idle) sleeping.set(id, b.grants.suspend());
  else b.grants.close();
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
    if (b.calls.size === 0 && !b.waiting && !b.serving) stop(b.id, 'Sin uso.', true);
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
    b = { id, session, budget: new RequestBudget(), metadata: new MetadataQueue(), cache: new MetadataCache(), serving: false, waiting: 0, tail: Promise.resolve(), busy: 0, grants: sleeping.get(id) ?? new DomainPermissions(), key: `${id}#${++seq}`, manifest: info.manifest, send: null, started, startOk: ok, startFail: fail, calls: new Map(), idle: null, logs: 0 };
    const box = b;
    const t = setTimeout(() => box.startFail(new PluginError('El plugin tardó demasiado en arrancar.')), START_TIMEOUT);
    started.then(() => clearTimeout(t), () => clearTimeout(t));
    sleeping.delete(id);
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
        send(JSON.stringify({ t: 'load', code, engine: info.manifest.engine, fetchAnyHost: !!info.manifest.kinoNetwork?.fetch, catalog: info.manifest.kinoCatalog, apiVersion: b.manifest.kinoVersion ?? b.manifest.apiVersion, device: Platform.isTV ? 'tv' : 'phone', large: b.manifest.kinoLarge, server: !!b.session, provider: !!b.manifest.kinoProtocol?.provides, settings: b.session ? { server: b.session.server, user: b.session.user } : pluginOptions(info), store: b.session ? {} : store }));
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
        if (p.stage === 'resolve' && b.manifest.engine === 'kino') log(b, 'resolve · ' + failureCategory(m.category));
        const missing = ['missing_hash', 'missing_decrypt', 'missing_method'].includes(String(m.category));
        const detail = missing && b.manifest.engine === 'kino' ? failureCategory(m.category) : String(m.error ?? 'Error del plugin');
        const hints = [...(p.hints ?? [])].filter(h => !detail.includes(h));
        p.rej(new PluginError([detail, ...hints].join(' · ')));
      }
      break;
    }
    case 'service':
    case 'fetch': {
      // Solo asociar un fallo si hay una única operación candidata en esta caja.
      const pending = b.calls.size === 1 ? [...b.calls.values()][0] : undefined;
      const startedAt = Date.now();
      const reply = (r: Record<string, unknown>) => {
        if (boxes.get(b.id) !== b) return;
        if (b.manifest.engine === 'kino' && (!r.ok || Number(r.status) >= 400) && r.code !== 'not_declared') {
          const step = pending?.stage ?? 'consulta';
          const op = m.t === 'fetch' ? (m.method === 'POST' ? 'POST' : m.method === 'GET' ? 'GET' : m.method === 'HEAD' ? 'HEAD' : 'otro método')
            : m.service === 'meta' || m.service === 'tmdb' ? 'metadatos' : 'proveedor';
          const reason = r.ok ? 'HTTP ' + Number(r.status) : String(r.error ?? 'Error');
          log(b, step + ' · ' + (reason.startsWith(op + ' ') ? reason : op + ' · ' + reason));
        }
        if (pending && b.manifest.engine === 'kino' && r.ok && m.t === 'fetch' && Date.now() - startedAt >= 3000) {
          log(b, pending.stage + ' · Consulta lenta (incluye permisos) · ' + (Date.now() - startedAt) + ' ms');
        }
        if (pending && b.manifest.engine === 'kino' && !r.ok && r.code !== 'not_declared' && typeof r.error === 'string') {
          const source = m.t === 'fetch' ? 'Red' : m.service === 'meta' || m.service === 'tmdb' ? 'TMDB' : 'Proveedor';
          pending.hints ??= new Set();
          if (pending.hints.size < 3) pending.hints.add(source + ' · ' + r.error);
        }
        if (pending?.stage === 'resolve' && b.manifest.engine === 'kino') {
          const result = r.value as { error?: unknown; streams?: unknown } | undefined;
          const hint = m.t === 'fetch' && [403, 404, 429].includes(Number(r.status)) ? 'HTTP ' + Number(r.status)
            : m.service === 'call' && result?.error === 'needs_browser' && Array.isArray(result.streams) && !result.streams.length
              ? 'El proveedor requiere un navegador que T-Max no admite.' : '';
          if (hint) (pending.hints ??= new Set()).add(hint);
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
export function pluginPermissions(id: string) { return (boxes.get(id)?.grants ?? sleeping.get(id))?.list() ?? []; }
export function forgetPermission(id: string, key: string) {
  const box = boxes.get(id);
  (box?.grants ?? sleeping.get(id))?.forget(key);
  if (box && key.startsWith('metadatos:')) box.cache = new MetadataCache();
  notifyPermissions();
}

// Un solo diálogo visible, aun si el plugin intenta abrir varias conexiones en paralelo.
let dialogs = Promise.resolve();
async function askDomain(b: Box, host: string, kind: PermissionKind): Promise<boolean> {
  if (boxes.get(b.id) !== b) return false;
  const allowed = await b.grants.request(kind, host, () => {
    const result = dialogs.then(() => new Promise<boolean>((resolve) => {
      if (boxes.get(b.id) !== b || ((!['reproducción', 'audio', 'cabeceras de video', 'pistas adicionales'].includes(kind)) && !b.calls.size)) return resolve(false);
      const timer = setTimeout(() => resolve(false), 45000);
      const finish = (ok: boolean) => { clearTimeout(timer); resolve(ok); };
      const detail = kind === 'consulta'
        ? 'consultas GET y HEAD con cabeceras públicas (User-Agent, Accept, Accept-Language, Origin y Referer sin rutas)'
        : kind === 'cabeceras de video'
          ? 'enviar User-Agent, Origin y Referer sin rutas al reproducir, incluidos segmentos y redirecciones'
          : kind;
      Alert.alert('Permiso temporal de ' + kind,
        host + '\n¿Permites a ' + b.manifest.name + ' usar este destino para ' + detail + ' durante esta sesión? Puedes cambiarlo en Ajustes → Plugins.',
        [{ text: 'Denegar', style: 'cancel', onPress: () => finish(false) },
         { text: 'Permitir', onPress: () => finish(true) }], { cancelable: true, onDismiss: () => finish(false) });
    }));
    dialogs = result.then(() => {}, () => {});
    return result;
  });
  notifyPermissions();
  return allowed && boxes.get(b.id) === b;
}

function origin(p: PluginInfo, b: Box) {
  const m = p.manifest;
  if (p.id === b.id || m.engine !== 'kino' || m.kinoAccess) return null;
  const repo = repoOf(m.manifestUrl);
  return repo && repo === repoOf(m.entryUrl) ? repo : null;
}

async function invokeProvider(b: Box, target: PluginInfo, d: { repo: string; door: string; method: string },
  input: unknown, live: () => boolean, group: boolean) {
  const protocol = target.manifest.kinoProtocol;
  if (!protocol || protocol.adult !== b.manifest.kinoProtocol?.adult) throw Error('provider_missing');
  if (!b.budget.take(d.repo + ':' + d.door, 30, 10000)) throw Error('rate_limited');
  const spec = contract(protocol.provides, d.door, d.method);
  const arg = checked(input === undefined ? {} : input, spec.input, spec.types, true);
  const label = d.repo + ' · ' + d.door + '.' + d.method + ' · ' + target.manifest.version;
  if (!live() || (!group && !await askDomain(b, label, 'comunicación')) || !live()) throw Error('denied');
  const provider = await boxFor(target.id);
  if (provider.waiting >= 8 || b.serving || !live()) throw Error('provider_busy');
  const deadline = Date.now() + 10000;
  const previous = provider.tail;
  let release!: () => void;
  provider.tail = new Promise<void>(resolve => { release = resolve; });
  provider.waiting++;
  try {
    await previous;
    if (boxes.get(provider.id) !== provider || !live() || b.serving ||
        provider.manifest.version !== target.manifest.version || provider.manifest.entryUrl !== target.manifest.entryUrl ||
        JSON.stringify(provider.manifest.kinoProtocol) !== JSON.stringify(target.manifest.kinoProtocol)) throw Error('provider_missing');
    if (Date.now() >= deadline) throw Error('timeout');
    provider.serving = true;
    let result: unknown;
    try {
      result = (await call(target.id, spec.fn, [arg], provider, live, deadline)).value;
    } catch { throw Error(Date.now() >= deadline ? 'timeout' : 'provider_failed'); }
    return checked(result, spec.output, spec.types, false);
  } finally {
    provider.serving = false;
    provider.waiting--;
    release();
  }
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
      const candidates = (await listPlugins()).filter(p => origin(p, b) === d.repo);
      const matches = candidates.filter(p => p.enabled);
      if (!candidates.length) throw Error('provider_absent');
      if (!matches.length) throw Error('provider_disabled');
      if (matches.length > 1) throw Error('provider_ambiguous');
      value = await invokeProvider(b, matches[0]!, d, m.arg, live, false);
      if (d.method === 'resolve') {
        const summary = streamSummary(value, true);
        if (summary) log(b, summary);
      }
    } else if ((m.service === 'providers' || m.service === 'callAll') && api >= 31) {
      if (b.serving) throw Error('provider_busy');
      const all = m.service === 'callAll';
      if (all && typeof m.method !== 'string') throw Error('bad_input');
      const d = authorDoor(b.manifest.kinoProtocol?.consumes, m.alias, all ? m.method : undefined);
      const only = m.only;
      if (only !== undefined && (!Array.isArray(only) || only.length > 32 || only.some(x => typeof x !== 'string'))) throw Error('bad_input');
      if (!b.budget.take('authors', 30, 10000)) throw Error('rate_limited');
      if (!await askDomain(b, 'Autor ' + d.author + ' · ' + d.door + ' · plugins actuales y futuros', 'comunicación') || !live()) throw Error('denied');
      const targets = (await listPlugins()).flatMap(p => {
        const repo = origin(p, b);
        if (!p.enabled || !repo?.startsWith(d.author + '/') || (Array.isArray(only) && !only.includes(repo)) ||
            p.manifest.kinoProtocol?.adult !== b.manifest.kinoProtocol?.adult ||
            !providerInfo(p.manifest.kinoProtocol?.provides, d.door, d.calls)) return [];
        return [{ repo, id: p.id.slice(5), name: p.manifest.name, version: p.manifest.version, target: p }];
      }).sort((x, y) => x.name.localeCompare(y.name)).slice(0, 32);
      value = all ? await Promise.all(targets.map(async ({ repo, id, name, target }) => {
        try {
          const result = await invokeProvider(b, target, { repo, door: d.door, method: String(m.method) }, m.arg, live, true);
          return { repo, id, name, ok: true, value: result };
        } catch (e) {
          const code = e instanceof Error && /^(provider_missing|bad_input|bad_output|timeout|rate_limited)$/.test(e.message) ? e.message : 'provider_failed';
          return { repo, id, name, ok: false, code };
        }
      })) : targets.map(({ repo, id, name, version }) => ({ repo, id, name, version }));
    } else if (m.service === 'meta' || m.service === 'tmdb') {
      const playback = active.some(n => b.calls.get(n)?.stage === 'resolve');
      const query = m.query as { ids?: unknown; type?: unknown } | undefined;
      const key = m.service === 'tmdb' ? tmdbQuery(m.path, m.params) : JSON.stringify(query);
      if (!key || key.length > 16384) throw Error('invalid_request');
      const kind = m.service;
      value = await b.metadata.run(JSON.stringify([active, kind, key]), async () => {
        if (!live() || !await askDomain(b, 'TMDB', 'metadatos') || !live()) throw Error('denied');
        if (!await hasPluginMetadataKey()) {
          b.cache = new MetadataCache();
          throw Error('no_tmdb_key');
        }
        const cache = b.cache;
        const get = async (path: string, params?: unknown) => {
          if (!live()) throw Error('denied');
          const result = await cache.read(tmdbQuery(path, params), 'tmdb', playback, () => pluginMetadata(path, params));
          if (!result) throw Error('not_found');
          return result;
        };
        if (kind === 'tmdb') return get(String(m.path), m.params);
        return cache.read('meta:' + key, 'meta', playback, async () => {
          const row = await lookup(api >= 9 ? query : { ids: query?.ids, type: query?.type }, get);
          return row && { ...row, poster: pluginArt(row.poster), backdrop: pluginArt(row.backdrop) };
        });
      });
    } else throw Error('not_declared');
    return { ...base, ok: true, value };
  } catch (e) {
    const errors: Record<string, string> = {
      denied: 'Permiso denegado.', no_tmdb_key: 'Configura la llave de TMDB en Ajustes y pulsa Probar y guardar.',
      invalid_request: 'Consulta inválida.', rate_limited: 'Demasiadas consultas.', not_found: 'Sin resultados.',
      not_declared: 'Función no declarada.', provider_missing: 'Falta un proveedor compatible y activo.',
      timeout: 'El proveedor tardó demasiado.',
      provider_absent: 'No se encontró el proveedor del repositorio declarado.',
      provider_disabled: 'El proveedor está desactivado en Ajustes → Plugins.',
      provider_ambiguous: 'Hay varios proveedores activos para este repositorio.',
      provider_busy: 'Proveedor ocupado.', provider_failed: 'Falló el proveedor.',
      bad_input: 'Datos de entrada inválidos.', bad_output: 'Respuesta del proveedor inválida.',
      invalid_key: 'Revisa la clave configurada en Ajustes.', unavailable: 'Servicio no disponible.',
    };
    const code = e instanceof Error && Object.prototype.hasOwnProperty.call(errors, e.message) ? e.message : 'unavailable';
    const publicCode = ['provider_absent', 'provider_disabled', 'provider_ambiguous'].includes(code) ? 'provider_missing' : code;
    return { ...base, ok: false, code: publicCode, error: errors[code] };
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
  const requested = b.manifest.engine === 'kino' && (b.manifest.kinoVersion ?? b.manifest.apiVersion ?? 0) >= 14 ? m.maxBytes ?? null : null;
  const limit = typeof requested === 'number' ? requested : null;
  if (requested !== null && (limit === null || !Number.isInteger(limit) || limit < 1 || limit > 2000000)) {
    return { t: 'fetched', id, ok: false, code: 'invalid_request', error: 'Límite de lectura inválido.' };
  }
  const external = gated || (!b.session && !hostAllowed(url, b.manifest.hosts));
  const desktop = pc();
  const head = gated && m.method === 'HEAD';
  const manual = gated && m.manual === true;
  const marker = (b.manifest.kinoVersion ?? b.manifest.apiVersion ?? 0) >= 14 ? m.stopAt ?? null : null;
  if (marker !== null && (typeof marker !== 'string' || !/^[ -~]{1,32}$/.test(marker))) {
    return { t: 'fetched', id, ok: false, code: 'invalid_request', error: 'Marcador inválido.' };
  }
  const post = gated && m.method === 'POST';
  const active = [...b.calls.keys()];
  const inProgress = () => boxes.get(b.id) === b && active.some(key => b.calls.has(key));
  const feed = external && (m.method === 'GET' || head || post) && b.calls.size
    ? gated ? kinoPermissionHost(b.manifest, url, 'consulta') : b.manifest.kinoAccess === 'podcast' ? kinoAudioHost(url) : null
    : null;
  const block = (error: string) => {
    if (b.manifest.engine !== 'kino') log(b, error);
    return { t: 'fetched', id, ok: false, code: 'denied', error };
  };
  if (gated) {
    if (!inProgress()) return block('Consulta fuera de una operación activa.');
    if (!post && !head && m.method !== 'GET') return block('Método HTTP no admitido.');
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
  if (gated && feed) {
    const offered = publicVideoHeaders(m.headers, 'query', kinoAudioHost);
    const names = Object.keys(offered).sort();
    if (names.length) {
      // El diálogo GET ya enumera la lista permitida. Un POST conserva su autorización independiente.
      const approved = !post || await askDomain(b, feed + ' · ' + names.join(', '), 'cabeceras de consulta');
      if (!inProgress()) return block('Consulta vencida.');
      if (approved) Object.assign(headers, offered);
      if (!approved) log(b, 'Consulta sin permiso para cabeceras opcionales.');
      else if (!b.grantedHeadersLogged) {
        b.grantedHeadersLogged = true;
        log(b, 'Primera consulta con cabeceras autorizadas · ' + names.join(', '));
      }
    }
  }
  const end = gated && method === 'GET' && limit !== null ? prefixEnd(m.headers, limit) : null;
  if (!desktop && end !== null) headers.Range = 'bytes=0-' + end;
  const ctrl = new AbortController();
  const timeoutMs = gated && typeof m.timeoutMs === 'number' && Number.isFinite(m.timeoutMs) && m.timeoutMs > 0
    ? Math.max(500, Math.min(FETCH_TIMEOUT, Math.ceil(m.timeoutMs))) : FETCH_TIMEOUT;
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    let payload = method === 'POST' && typeof m.body === 'string' ? m.body : undefined;
    // La contraseña solo sale hacia la ruta de autenticación del origen elegido.
    if (b.session && method === 'POST') {
      if (url !== b.session.server + '/auth') throw new Error('Ruta no permitida');
      payload = JSON.stringify({ user: b.session.user, password: b.session.password });
      headers['Content-Type'] = 'application/json';
    }
    if (external && desktop) {
      const r = await desktop.pluginRequest(url, post ? String(m.body) : null, timeoutMs, limit, end, headers, head, manual, marker);
      return { t: 'fetched', id, ok: true, status: r.status, body: r.body, binary: r.binary, url: r.url || url, headers: r.headers ?? {}, truncated: r.truncated };
    }
    const res = await fetch(url, { method, headers, body: payload, signal: ctrl.signal,
      ...(external || b.session ? { credentials: 'omit' as const, redirect: manual ? 'manual' as const : 'error' as const } : {}) });
    if (res.url && ((b.session && !kinoServerMatches(b.session.server, res.url)) ||
        (external && kinoAudioHost(res.url) !== feed))) throw new Error('Redirección no permitida');
    let body = '', truncated = false, binary = false;
    function transfer(bytes: Uint8Array) {
      // Evitar transportar texto UTF-8 como si fuera una lista de bytes.
      if (typeof TextDecoder !== 'undefined' && !bytes.includes(0) && bytes[0] !== 0xef) {
        try {
          const decoded = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
          if (!decoded.includes('\uFFFD')) { body = decoded; return; }
        } catch { /* conservar los bytes originales */ }
      }
      binary = true;
      const parts: string[] = [];
      for (let i = 0; i < bytes.length; i += 8192) parts.push(String.fromCharCode(...bytes.subarray(i, i + 8192)));
      body = parts.join('');
    }
    if (m.catalog === true && b.manifest.engine === 'kino' && b.manifest.kinoCatalog) {
      // Un carácter por byte para transportar gzip sin perder datos al decodificar UTF-8.
      const limit = 2 * 1024 * 1024;
      if (Number(res.headers.get('content-length')) > limit) throw new Error('Catálogo demasiado grande');
      const bytes = new Uint8Array(await res.arrayBuffer());
      if (bytes.length > limit) throw new Error('Catálogo demasiado grande');
      for (let i = 0; i < bytes.length; i += 8192) body += String.fromCharCode(...bytes.subarray(i, i + 8192));
    } else if (limit !== null && method !== 'HEAD') {
      const reader = res.body?.getReader?.();
      if (reader) {
        const prefix = new Uint8Array(limit);
        let size = 0;
        try {
          while (true) {
            const part = await reader.read();
            if (part.done) break;
            const take = Math.min(limit - size, part.value.length);
            prefix.set(part.value.subarray(0, take), size);
            size += take;
            if (take < part.value.length) {
              truncated = true;
              break;
            }
          }
        } finally {
          await reader.cancel().catch(() => {});
        }
        transfer(prefix.subarray(0, size));
      } else {
        // Algunos transportes nativos solo ofrecen el cuerpo completo.
        if (Number(res.headers.get('content-length')) > MAX_BODY) throw Error('plugin_size');
        const bytes = new Uint8Array(await res.arrayBuffer());
        if (bytes.length > MAX_BODY) throw Error('plugin_size');
        truncated = bytes.length > limit;
        transfer(bytes.subarray(0, limit));
      }
    } else if (method !== 'HEAD' && b.manifest.engine === 'kino') {
      if (Number(res.headers.get('content-length')) > MAX_BODY) throw Error('plugin_size');
      const bytes = new Uint8Array(await res.arrayBuffer());
      if (bytes.length > MAX_BODY) throw Error('plugin_size');
      transfer(bytes);
    } else if (method !== 'HEAD') body = await res.text();
    if (body.length > MAX_BODY) return { t: 'fetched', id, ok: false, error: 'La respuesta es demasiado grande.' };
    const out: Record<string, string> = {};
    let n = 0;
    res.headers.forEach((v, k) => {
      if (manual && /^location$/i.test(k) && !(v.startsWith('/') && !v.startsWith('//') && !v.includes('\\')) &&
          kinoAudioHost(v) !== feed) return;
      if (n++ < 40 && !/^set-cookie$/i.test(k)) out[k.toLowerCase()] = v;
    });
    return { t: 'fetched', id, ok: true, status: res.status, url: res.url || url, headers: out, body, binary, truncated };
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

async function call(id: string, method: string, args: unknown[], expected?: Box, live?: () => boolean, deadline?: number): Promise<{ value: unknown; manifest: PluginManifest; box: Box }> {
  const b = expected ?? await boxFor(id);
  try {
    await b.started;
  } catch (e) {
    // La próxima petición vuelve a intentar desde cero (otra caja).
    if (boxes.get(id) === b) stop(id, 'No arrancó.');
    throw e;
  }
  if (deadline && Date.now() >= deadline) throw Error('timeout');
  if (!b.send || boxes.get(id) !== b || (live && !live())) throw new PluginError('La caja del plugin no está lista.');
  const n = ++seq;
  const value = await new Promise<unknown>((res, rej) => {
    const timer = setTimeout(() => {
      b.calls.delete(n);
      rej(new PluginError('El plugin tardó demasiado en contestar.'));
    }, deadline ? Math.max(1, deadline - Date.now()) : CALL_TIMEOUT);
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

export interface PlaybackSource extends PluginStream {
  audioUrls?: string[];
  expiresAt?: number;
  mime?: string;
  retrySource?: () => Promise<PlaybackSource>;
  nextSource?: () => Promise<PlaybackSource>;
}

/** El enlace a reproducir: se verifica contra el manifiesto o el permiso explícito de esta caja. */
export async function pluginResolve(id: string, itemId: string): Promise<PlaybackSource> {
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
    let created = Date.now();
    const options = backupSources(r.value, itemId);
    const tried = new Set<string>();
    const active = () => boxes.get(id) === r.box;
    const authorize = async (raw: unknown, timestamp: number, renewing = false): Promise<PlaybackSource> => {
      if (!active() || !supportedSource(raw)) throw new PluginError('Fuente no disponible.');
      const address = typeof raw.url === 'string' ? raw.url : '';
      const host = kinoPermissionHost(r.manifest, address, 'reproducción');
      if (!host || tried.has(address)) throw new PluginError('Destino de reproducción no permitido o repetido.');
      if (!await askDomain(r.box, host, 'reproducción')) throw new PluginError('Reproducción denegada. Revisa Ajustes → Plugins.');
      tried.add(address);
      const allowed = publicVideoHeaders(raw.headers, 'video', kinoAudioHost);
      const names = Object.keys(allowed).sort();
      const grant = names.length > 0 && await askDomain(r.box, host, 'cabeceras de video');
      const same = (u: string) => kinoPermissionHost(r.manifest, u, 'reproducción') === host;
      const audio = trackUrls(raw.audioTracks, same);
      const subs = new Set(trackUrls(raw.subtitles, same));
      const tracks = (audio.length > 0 || subs.size > 0) && await askDomain(r.box, host, 'pistas adicionales');
      if (!active()) throw new PluginError('La sesión de reproducción terminó.');
      const subtitles = tracks && Array.isArray(raw.subtitles)
        ? raw.subtitles.slice(0, 12).filter(t => t && subs.has(t.url)) : [];
      const stream: PlaybackSource = normalizeStream({ url: address, durationSec: raw.durationSec,
        headers: grant ? allowed : {}, subtitles }, [host]);
      if (tracks && audio.length) stream.audioUrls = audio;
      if (typeof raw.mime === 'string' && /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/i.test(raw.mime)) stream.mime = raw.mime;
      stream.expiresAt = expiry(raw.expiresInSeconds, timestamp);
      if (options.length) stream.nextSource = nextSource;
      else if (!renewing && tried.size === 1) {
        // Sin alternativas, renovar una sola vez y únicamente dentro de la misma caja.
        stream.retrySource = async () => {
          if (!active()) throw new PluginError('La sesión de reproducción terminó.');
          log(r.box, 'Falló la apertura sin alternativas · solicitando un enlace nuevo.');
          const fresh = await call(id, 'resolve', [itemId], r.box, active);
          if (!active() || !supportedSource(fresh.value)) throw new PluginError('Fuente no disponible.');
          created = Date.now();
          options.push(...backupSources(fresh.value, itemId));
          if (fresh.value.url === address) {
            // Una misma URL puede venir con cabeceras nuevas. Volver a pedir los permisos pertinentes.
            tried.delete(address);
            const updated = await authorize(fresh.value, Date.now(), true);
            const keys = new Set([...Object.keys(stream.headers), ...Object.keys(updated.headers)]);
            if ([...keys].some(key => stream.headers[key] !== updated.headers[key])) return updated;
          }
          if (!fresh.value.url || tried.has(String(fresh.value.url))) {
            if (options.length) return nextSource();
            log(r.box, 'El plugin devolvió el mismo enlace o ninguno.');
            throw new PluginError('No hay otro enlace disponible.');
          }
          return authorize(fresh.value, Date.now(), true);
        };
      }
      log(r.box, 'Video autorizado · cabeceras ' + (grant ? names.join(', ') : 'ninguna') +
        ' · subtítulos ' + stream.subtitles.length + ' · audios ' + (stream.audioUrls?.length ?? 0) +
        ' · alternativas ' + options.length);
      return stream;
    };
    async function nextSource(): Promise<PlaybackSource> {
      while (active() && options.length) {
        const backup = options.shift()!;
        if ('ref' in backup) {
          const reply = await call(id, 'resolve', [backup.ref], r.box, active).catch(() => null);
          if (!reply || !supportedSource(reply.value) || typeof reply.value.url !== 'string' ||
              tried.has(reply.value.url) || !kinoPermissionHost(r.manifest, reply.value.url, 'reproducción')) continue;
          return authorize(reply.value, Date.now());
        }
        const expires = expiry(backup.stream.expiresInSeconds, created);
        if ((expires && expires <= Date.now()) || tried.has(String(backup.stream.url)) ||
            !kinoPermissionHost(r.manifest, String(backup.stream.url), 'reproducción')) continue;
        return authorize(backup.stream, created);
      }
      throw new PluginError('Se agotaron las alternativas del plugin.');
    }
    const summary = streamSummary(r.value, false);
    if (summary) log(r.box, summary);
    if (options.length && !kinoPermissionHost(r.manifest, url, 'reproducción')) return nextSource();
    return authorize(r.value, created);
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
