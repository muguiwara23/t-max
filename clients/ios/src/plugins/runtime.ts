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
  normalizePage,
  normalizeRows,
  normalizeItems,
  normalizeStream,
  PluginError,
  type PluginEpisode,
  type PluginItem,
  type PluginManifest,
  type PluginPage,
  type PluginRow,
  type PluginStream,
} from '@tmax/core';

import { DomainPermissions, type PermissionKind } from './permissions';
import { Alert } from 'react-native';
import { logEvent } from '../data/diag';
import { pluginSession, getPlugin, getPluginCode, getPluginStore, onPluginCodeChanged, setPluginStore } from '../data/plugins';

const CALL_TIMEOUT = 60000;
const START_TIMEOUT = 20000;
const IDLE_STOP = 10 * 60000;
const FETCH_TIMEOUT = 30000;
const MAX_BODY = 8 * 1024 * 1024;

interface Pending {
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
  started: Promise<void>;
  startOk: () => void;
  startFail: (e: Error) => void;
  calls: Map<number, Pending>;
  idle: ReturnType<typeof setTimeout> | null;
  logs: number;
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
    let ok!: () => void;
    let fail!: (e: Error) => void;
    const started = new Promise<void>((res, rej) => {
      ok = res;
      fail = rej;
    });
    started.catch(() => {});
    const session = info.manifest.kinoAccess === 'server' ? pluginSession(id) : undefined;
    if (info.manifest.kinoAccess === 'server' && !session) throw new PluginError('Abre Ajustes → Plugins e inicia sesión en tu servidor.');
    b = { id, session, grants: new DomainPermissions(), key: `${id}#${++seq}`, manifest: info.manifest, send: null, started, startOk: ok, startFail: fail, calls: new Map(), idle: null, logs: 0 };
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
      b.send = send;
      void (async () => {
        const [code, info, store] = await Promise.all([getPluginCode(b.id), getPlugin(b.id), getPluginStore(b.id)]);
        if (!code || !info) return b.startFail(new PluginError('Ese plugin ya no está instalado.'));
        send(JSON.stringify({ t: 'load', code, engine: info.manifest.engine, catalog: info.manifest.kinoCatalog, apiVersion: info.manifest.apiVersion, settings: b.session ? { server: b.session.server, user: b.session.user } : info.settings, store: b.session ? {} : store }));
      })().catch((e: unknown) => b.startFail(new PluginError(String(e))));
      break;
    case 'loaded':
      b.startOk();
      break;
    case 'loadError':
      if (!b.session) log(b, `no arrancó: ${String(m.error)}`);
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
      else p.rej(new PluginError(String(m.error ?? 'Error del plugin')));
      break;
    }
    case 'fetch':
      void doFetch(b, m).then((r) => send(JSON.stringify(r)));
      break;
    case 'store':
      if (!b.session && typeof m.key === 'string') void setPluginStore(b.id, m.key, typeof m.value === 'string' ? m.value : null).catch(() => {});
      break;
    case 'log':
      if (!b.session) log(b, String(m.text ?? ''));
      break;
  }
}

function log(b: Box, text: string): void {
  // Un plugin no puede llenar el registro: máximo 30 líneas por arranque.
  if (b.logs++ >= 30) return;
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
      if (boxes.get(b.id) !== b || ((kind === 'consulta' || kind === 'RSS') && !b.calls.size)) return resolve(false);
      const timer = setTimeout(() => resolve(false), 45000);
      const finish = (ok: boolean) => { clearTimeout(timer); resolve(ok); };
      Alert.alert('Permiso temporal de ' + kind,
        host + '\n¿Permites a ' + b.manifest.name + ' usar este dominio para ' + kind + '? Puedes cambiarlo en Ajustes → Plugins.',
        [{ text: 'Denegar', style: 'cancel', onPress: () => finish(false) },
         { text: 'Permitir', onPress: () => finish(true) }], { cancelable: true, onDismiss: () => finish(false) });
    }));
    dialogs = result.then(() => {}, () => {});
    return result;
  });
  notifyPermissions();
  return allowed && boxes.get(b.id) === b;
}

async function doFetch(b: Box, m: Record<string, unknown>): Promise<Record<string, unknown>> {
  const id = m.id;
  const url = typeof m.url === 'string' ? m.url : '';
  const gated = !!b.manifest.kinoNetwork;
  const external = gated || (!b.session && !hostAllowed(url, b.manifest.hosts));
  const feed = external && m.method === 'GET' && b.calls.size
    ? gated ? kinoPermissionHost(b.manifest, url, 'consulta') : b.manifest.kinoAccess === 'podcast' ? kinoAudioHost(url) : null
    : null;
  if ((b.session && !kinoServerMatches(b.session.server, url)) ||
      (external && (!feed || !await askDomain(b, feed, gated ? 'consulta' : 'RSS') || !b.calls.size)) ||
      (b.manifest.engine === 'kino' && !url.startsWith('https://'))) {
    const error = feed ? 'Consulta denegada. Revisa los permisos en Ajustes → Plugins.'
      : gated ? 'Consulta bloqueada. Solo se admiten solicitudes GET HTTPS a dominios autorizados en el puerto 443.'
      : 'T-Max bloqueó esa conexión. El sitio no está autorizado.';
    log(b, error);
    return { t: 'fetched', id, ok: false, error };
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
    const msg = e instanceof Error && e.name === 'AbortError' ? 'El sitio no respondió a tiempo.' : 'No se pudo conectar con el sitio.';
    return { t: 'fetched', id, ok: false, error: msg };
  } finally {
    clearTimeout(timer);
  }
}

// ---- pedirle algo al plugin ----

async function call(id: string, method: string, args: unknown[]): Promise<{ value: unknown; manifest: PluginManifest; box: Box }> {
  const b = await boxFor(id);
  try {
    await b.started;
  } catch (e) {
    // La próxima petición vuelve a intentar desde cero (otra caja).
    stop(id, 'No arrancó.');
    throw e;
  }
  if (!b.send) throw new PluginError('La caja del plugin no está lista.');
  const n = ++seq;
  const value = await new Promise<unknown>((res, rej) => {
    const timer = setTimeout(() => {
      b.calls.delete(n);
      rej(new PluginError('El plugin tardó demasiado en contestar.'));
    }, CALL_TIMEOUT);
    b.calls.set(n, { res, rej, timer });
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
  const q = query.trim().slice(0, 200);
  if (!q) return [];
  const v = (await call(id, 'search', [q])).value;
  return Array.isArray(v) ? normalizeItems(v) : normalizePage(v).items;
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
  const r = await call(id, 'resolve', [itemId]);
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
    if (!host) throw new PluginError('Reproducción bloqueada. Se requiere un dominio permitido con HTTPS en el puerto 443.');
    if (!await askDomain(r.box, host, 'reproducción')) throw new PluginError('Reproducción denegada. Revisa Ajustes → Plugins.');
    // Un permiso para un enlace directo no autoriza cabeceras ni recursos adicionales.
    return normalizeStream({ url, durationSec: (r.value as PluginStream).durationSec }, [host]);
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
