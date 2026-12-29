// Plugins de T-Max: formato del manifiesto, sitios permitidos y limpieza de lo que contesta un plugin.
//
// Un plugin es un manifiesto JSON (nombre, versión, sitios a los que puede conectarse) más un archivo JavaScript.
// El código del plugin corre ENCERRADO en la app (WebView o iframe sin red propia): todo lo que pide pasa por la
// app, que revisa aquí que el sitio esté en su lista. Lo que el plugin contesta también se limpia aquí antes de
// dibujarlo: un plugin mal hecho no puede romper las pantallas ni meter enlaces a sitios que no declaró.
// Este archivo no hace peticiones: solo revisa textos.

export const PLUGIN_FORMAT = 1;

export class PluginError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PluginError';
  }
}

export interface PluginSetting {
  key: string;
  label: string;
  type: 'text' | 'url' | 'toggle' | 'select' | 'list' | 'password';
  initial?: string;
  required?: boolean;
  options?: { value: string; label: string }[];
  hint: string | null;
}

export interface PluginManifest {
  format: number;
  /** Ausente en plugins nativos instalados antes de Kino. */
  engine?: 'kino';
  apiVersion?: number;
  kinoCatalog?: boolean;
  kinoVersion?: number;
  kinoLarge?: boolean;
  kinoAuxiliary?: boolean;
  kinoTabExplicit?: boolean;
  kinoProtocol?: { provides?: unknown; consumes?: unknown; adult: boolean };
  /** Las solicitudes abiertas requieren confirmación local, nunca se convierten en comodines. */
  kinoNetwork?: { fetch: boolean; stream: boolean };
  kinoWarnings?: string[];
  kinoAccess?: 'radio' | 'podcast' | 'server';
  /** Identificador estable (minúsculas, números, punto, guion). */
  id: string;
  name: string;
  version: string;
  description: string | null;
  author: string | null;
  homepage: string | null;
  /** Dirección completa del ícono (o null). */
  iconUrl: string | null;
  /** Dirección completa del archivo JavaScript del plugin. */
  entryUrl: string;
  /** De dónde se bajó el manifiesto (para buscar actualizaciones). */
  manifestUrl: string;
  /** Sitios a los que el plugin puede conectarse: "archive.org", "*.archive.org". */
  hosts: string[];
  settings: PluginSetting[];
}

// ---------------------------------------------------------------- direcciones

interface UrlParts {
  scheme: 'http' | 'https';
  host: string;
  port: string;
  path: string;
}

/** Separa una dirección http(s). Rechaza usuario/contraseña dentro de la dirección. */
export function parseHttpUrl(url: string): UrlParts | null {
  const m = /^(https?):\/\/([^/?#]*)([/?#][^\s]*)?$/i.exec(String(url ?? '').trim());
  if (!m) return null;
  const auth = m[2]!;
  if (auth.includes('@')) return null;
  const hp = /^([a-z0-9.-]+|\[[0-9a-f:.]+\])(?::(\d{1,5}))?$/i.exec(auth);
  if (!hp) return null;
  const host = hp[1]!.toLowerCase();
  if (!host || host.startsWith('.') || host.endsWith('.') || host.includes('..')) return null;
  return { scheme: m[1]!.toLowerCase() as 'http' | 'https', host, port: hp[2] ?? '', path: m[3] ?? '/' };
}

/** ¿La dirección es http(s) y su sitio está en la lista? "*.ejemplo.test" vale para los subdominios. */
export function hostAllowed(url: string, hosts: readonly string[]): boolean {
  const u = parseHttpUrl(url);
  if (!u) return false;
  return hosts.some((h) => {
    const p = h.toLowerCase();
    if (p.startsWith('*.')) return u.host.endsWith(p.slice(1)) && u.host.length > p.length - 1;
    return u.host === p;
  });
}

/** Resuelve una dirección relativa (p. ej. "plugin.js") contra la del manifiesto. */
export function resolveUrl(ref: string, base: string): string | null {
  const r = String(ref ?? '').trim();
  if (!r) return null;
  if (/^[a-z][a-z0-9+.-]*:/i.test(r)) return parseHttpUrl(r) ? r : null;
  const b = parseHttpUrl(base);
  if (!b) return null;
  const origin = `${b.scheme}://${b.host}${b.port ? `:${b.port}` : ''}`;
  if (r.startsWith('//')) return parseHttpUrl(`${b.scheme}:${r}`) ? `${b.scheme}:${r}` : null;
  const basePath = b.path.replace(/[?#].*$/, '');
  const q = r.search(/[?#]/);
  const pathPart = q === -1 ? r : r.slice(0, q);
  const rest = q === -1 ? '' : r.slice(q);
  const dir = r.startsWith('/') ? [] : basePath.split('/').slice(1, -1);
  for (const seg of pathPart.split('/')) {
    if (seg === '..') dir.pop();
    else if (seg !== '.' && seg !== '') dir.push(seg);
  }
  const trailing = pathPart.endsWith('/') && dir.length ? '/' : '';
  return `${origin}/${dir.join('/')}${trailing}${rest}`;
}

// ---------------------------------------------------------------- manifiesto

// Versiones con el contrato básico de catálogo, sin permisos adicionales implícitos.
const KINO_CATALOG_APIS = Array.from({ length: 37 }, (_, i) => i + 1);
const ID_RE = /^[a-z0-9][a-z0-9._-]{1,63}$/;
const HOST_RE = /^(\*\.)?[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;
const KEY_RE = /^[a-zA-Z][a-zA-Z0-9_]{0,31}$/;

function str(v: unknown, max: number): string | null {
  if (typeof v !== 'string') return null;
  const t = v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
  return t ? t.slice(0, max) : null;
}

function kinoFields(raw: unknown): PluginSetting[] {
  const result: PluginSetting[] = [];
  if (!Array.isArray(raw)) return result;
  for (const f of raw) {
    if (!f || typeof f.key !== 'string' || !KEY_RE.test(f.key) || f.key in Object.prototype ||
        !['text', 'url', 'select', 'toggle', 'list', 'password'].includes(f.type) || result.some(r => r.key === f.key)) continue;
    const field: PluginSetting = { key: f.key, type: f.type, label: str(f.label, 80) ?? f.key, hint: str(f.hint, 160), required: f.required === true };
    if (f.type === 'toggle') field.initial = String(f.default === true);
    if (f.type === 'text' && typeof f.default === 'string') field.initial = f.default.slice(0, 500);
    if (f.type === 'select') {
      const options: { value: string; label: string }[] = [];
      if (Array.isArray(f.options)) for (const o of f.options.slice(0, 60)) {
        if (typeof o?.value === 'string') options.push({ value: o.value, label: str(o.label, 80) ?? o.value });
      }
      if (!options.length) continue;
      field.options = options;
      field.initial = options.find(o => o.value === f.default)?.value ?? options[0]!.value;
    }
    result.push(field);
    if (result.length === 12) break;
  }
  return result;
}

export function kinoConfig(fields: PluginSetting[], values: Record<string, string>, validate = false): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of fields) {
    if (f.key in Object.prototype) continue;
    const v = values[f.key] ?? f.initial ?? '';
    const invalid = () => new PluginError('Revisa el ajuste «' + f.label + '».');
    if (f.type === 'toggle') out[f.key] = v === 'true';
    else if (f.type === 'select') out[f.key] = f.options?.find(o => o.value === v)?.value ?? f.initial;
    else if (f.type === 'list' && v) {
      try {
        const rows: unknown = JSON.parse(v);
        if (!Array.isArray(rows) || rows.length > 50 || rows.some(r => !r || typeof r !== 'object' || Array.isArray(r))) throw invalid();
        if (rows.length) out[f.key] = rows;
      } catch { if (validate) throw invalid(); }
    } else if (v) {
      if (validate && f.type === 'url' && !parseHttpUrl(v)) throw invalid();
      out[f.key] = v;
    }
    if (validate && f.required && out[f.key] === undefined) throw invalid();
  }
  return out;
}

/** Revisa un manifiesto ya leído como JSON. Lanza PluginError con un texto en español si algo falta. */
export function parsePluginManifest(raw: unknown, manifestUrl: string): PluginManifest {
  if (!parseHttpUrl(manifestUrl)) throw new PluginError('La dirección del manifiesto debe empezar con http:// o https://.');
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new PluginError('El manifiesto no es un objeto JSON.');
  const m = raw as Record<string, unknown>;
  // Solo versiones ensayadas con el adaptador de catálogo y permisos explícitos.
  if (m.tmaxPlugin === undefined && m.apiVersion !== undefined) {
    const access = m.apiVersion === 7 && m.id === 'own-server' && Array.isArray(m.hosts) && !m.hosts.length ? 'server'
      : m.apiVersion === 35 && m.streamHosts === 'any' && m.id === 'kino-radio' ? 'radio'
      : m.apiVersion === 35 && m.streamHosts === 'any' && m.fetchHosts === 'any' && m.id === 'kino-podcast' ? 'podcast'
      : undefined;
    if (typeof m.apiVersion !== 'number' || (!access && !KINO_CATALOG_APIS.includes(m.apiVersion))) {
      throw new PluginError(`Versión de API de Kino no admitida. Catálogos: ${KINO_CATALOG_APIS.join(', ')}.`);
    }
    const api = 'Kino API ' + m.apiVersion + ' · ';
    if (m.id === 'own-server' && access !== 'server') throw new PluginError(api + 'Tu servidor requiere un origen elegido por el usuario.');
    if (m.secrets !== undefined) throw new PluginError(api + 'El módulo declara secretos sellados. T-Max no puede abrirlos.');
    if (!Array.isArray(m.capabilities)) throw new PluginError(api + 'Falta la lista de funciones del plugin.');
    if (m.capabilities.includes('drm')) throw new PluginError(api + 'El módulo declara DRM. T-Max no admite esa protección en plugins.');
    const provider = m.apiVersion >= 20 && !!m.provides && typeof m.provides === 'object' && Object.keys(m.provides).length > 0;
    if (!provider && !m.capabilities.includes('resolve')) throw new PluginError(api + 'Falta la función de reproducción (resolve).');
    if (!Array.isArray(m.hosts) || m.hosts.some(h => typeof h !== 'string')) throw new PluginError(api + 'Lista de dominios inválida.');
    // Solicitar un dominio no lo autoriza. Cada destino sigue pasando por el permiso temporal.
    // Los perfiles de audio y servidor conservan sus restricciones propias.
    const flexible = m.apiVersion >= 6 && !access && m.id !== 'kino-radio' && m.id !== 'kino-podcast';
    const askFetch = flexible && m.fetchHosts === 'any';
    const askStream = flexible && m.streamHosts === 'any';
    if (m.fetchHosts !== undefined && !askFetch && access !== 'podcast') throw new PluginError(api + 'Permiso de consulta no admitido (fetchHosts).');
    if (m.streamHosts !== undefined && !askStream && access !== 'radio' && access !== 'podcast') throw new PluginError(api + 'Permiso de reproducción no admitido (streamHosts).');
    if (m.liveStreamHosts !== undefined && !(askStream && m.liveStreamHosts === 'any')) {
      throw new PluginError(api + 'Permiso de canales no admitido (liveStreamHosts).');
    }
    if (!m.hosts.length && !provider && !askFetch && access !== 'server') throw new PluginError(api + 'No hay sitios declarados para el catálogo.');
    const hosts = [...new Set((m.hosts as string[]).map(h => h.trim().toLowerCase()))];
    const limit = flexible ? 128 : 20;
    if (hosts.length > limit) throw new PluginError(api + 'Declara ' + hosts.length + ' dominios. El límite es ' + limit + '.');
    // La validación común del formato nativo conserva su límite original de 20.
    const native = parsePluginManifest({ ...m, tmaxPlugin: 1, hosts: ['pending.invalid'] }, manifestUrl);
    native.hosts = hosts;
    const warnings: string[] = [];
    if (!m.capabilities.includes('home') && !m.capabilities.includes('channels')) {
      warnings.push(m.capabilities.includes('search') ? 'Sin portada declarada. Prueba el buscador.' : 'Sin portada ni búsqueda declaradas.');
    }
    if (askFetch && !hosts.length && !askStream) warnings.push('Este módulo puede consultar sitios con permiso, pero no declara destinos para reproducir directamente.');
    if (m.capabilities.includes('screen')) warnings.push('Se usará la interfaz de T-Max en lugar de la pantalla personalizada.');
    if (askFetch || askStream || hosts.length > 20) {
      native.kinoNetwork = { fetch: askFetch, stream: askStream };
    }
    if (warnings.length) native.kinoWarnings = warnings;
    if (native.id.length > 58 || !/^[a-z0-9][a-z0-9._-]{1,57}$/.test(native.id)) {
      throw new PluginError('Identificador Kino no compatible.');
    }
    if (!native.entryUrl.startsWith('https://') || !manifestUrl.startsWith('https://') ||
        native.hosts.some(h => !HOST_RE.test(h) || !kinoAudioHost('https://' + h.replace(/^\*\./, '')))) {
      throw new PluginError(api + 'Se requieren HTTPS y dominios válidos. No se admiten IP ni nombres locales.');
    }
    let fields = kinoFields(m.settings);
    let effective = m.apiVersion;
    let provides = m.apiVersion >= 20 ? m.provides : undefined;
    let consumes = m.apiVersion >= 20 ? m.consumes : undefined;
    // Solo se aplican bloques completos que el adaptador sabe representar.
    if (m.enhancements && typeof m.enhancements === 'object') {
      for (const [key, block] of Object.entries(m.enhancements)) {
        const level = Number(key);
        if (!Number.isInteger(level) || level <= m.apiVersion || level > 37 || !block || typeof block !== 'object') continue;
        const extra = block as Record<string, unknown>;
        const keys = Object.keys(extra);
        if (!keys.length || keys.some(k => k !== 'settings' && !(level >= 20 && ['provides', 'consumes'].includes(k)))) {
          warnings.push('Mejora opcional de API ' + key + ' sin aplicar.');
          continue;
        }
        if (extra.settings !== undefined) {
          const next = kinoFields(extra.settings);
          if (!Array.isArray(extra.settings) || next.length !== extra.settings.length || fields.some(f => !next.some(n => n.key === f.key && n.type === f.type))) continue;
          fields = next;
        }
        provides = extra.provides ?? provides;
        consumes = extra.consumes ?? consumes;
        effective = Math.max(level, effective);
      }
    }
    native.kinoAuxiliary = !!provides && !m.capabilities.includes('home') && !m.capabilities.includes('channels');
    if (m.setup) warnings.push('La configuración desde la pantalla de otro plugin no está disponible. Revisa los ajustes manuales.');
    native.kinoVersion = effective;
    native.kinoLarge = m.apiVersion >= 13 && m.capabilities.includes('storageLarge');
    if (provides || consumes) native.kinoProtocol = { provides, consumes, adult: m.adult === true };
    if (warnings.length) native.kinoWarnings = warnings;
    if (access === 'server') {
      native.hosts = [];
      native.settings = [
        { key: 'server', label: 'Servidor HTTPS', type: 'url', hint: 'Dirección de la API de Tu servidor' },
        { key: 'user', label: 'Usuario temporal', type: 'text', hint: null },
        { key: 'password', label: 'Contraseña temporal', type: 'text', hint: null },
      ];
    } else {
      native.settings = fields;
      const country = fields.find(f => f.key === 'country');
      if (access && country && country.type !== 'select') country.initial = 'MX';
    }
    return { ...native, kinoAccess: access, id: 'kino.' + native.id, engine: 'kino', apiVersion: m.apiVersion, kinoCatalog: m.capabilities.includes('catalog') };
  }
  const format = typeof m.tmaxPlugin === 'number' ? m.tmaxPlugin : NaN;
  if (!Number.isInteger(format)) throw new PluginError('Este archivo no es un manifiesto de plugin de T-Max (falta "tmaxPlugin").');
  if (format > PLUGIN_FORMAT) throw new PluginError('Este plugin pide una versión más nueva de T-Max. Actualiza la app.');
  const id = typeof m.id === 'string' ? m.id.trim().toLowerCase() : '';
  if (!ID_RE.test(id)) throw new PluginError('El "id" del plugin no es válido (minúsculas, números, punto o guion).');
  const name = str(m.name, 60);
  if (!name) throw new PluginError('Al plugin le falta el nombre ("name").');
  const version = str(m.version, 20) ?? '0';
  const entryUrl = resolveUrl(typeof m.entry === 'string' ? m.entry : '', manifestUrl);
  if (!entryUrl) throw new PluginError('Al plugin le falta su archivo de código ("entry").');
  const hosts = Array.isArray(m.hosts) ? [...new Set(m.hosts.filter((h): h is string => typeof h === 'string').map((h) => h.trim().toLowerCase()))] : [];
  if (hosts.length === 0) throw new PluginError('El plugin no dice a qué sitios se conecta ("hosts").');
  if (hosts.length > 20) throw new PluginError('El plugin pide demasiados sitios (máximo 20).');
  for (const h of hosts) if (h !== 'localhost' && !HOST_RE.test(h)) throw new PluginError(`Sitio no válido en "hosts": ${h.slice(0, 60)}`);
  const settings: PluginSetting[] = [];
  if (Array.isArray(m.settings)) {
    for (const s of m.settings.slice(0, 12)) {
      if (!s || typeof s !== 'object') continue;
      const o = s as Record<string, unknown>;
      const key = typeof o.key === 'string' ? o.key : '';
      const label = str(o.label, 60);
      if (!KEY_RE.test(key) || !label || settings.some((x) => x.key === key)) continue;
      settings.push({ key, label, type: o.type === 'url' ? 'url' : 'text', hint: str(o.hint, 120) });
    }
  }
  const homepage = typeof m.homepage === 'string' && parseHttpUrl(m.homepage) ? m.homepage.trim() : null;
  return {
    format,
    id,
    name,
    version,
    description: str(m.description, 300),
    author: str(m.author, 60),
    homepage,
    iconUrl: typeof m.icon === 'string' ? resolveUrl(m.icon, manifestUrl) : null,
    entryUrl,
    manifestUrl: manifestUrl.trim(),
    hosts,
    settings,
  };
}

/** ¿b es más nueva que a? Compara "1.2.10" por partes numéricas. */
export function isNewerVersion(a: string, b: string): boolean {
  const pa = a.split(/[.-]/).map((x) => parseInt(x, 10) || 0);
  const pb = b.split(/[.-]/).map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pb[i] ?? 0) - (pa[i] ?? 0);
    if (d) return d > 0;
  }
  return false;
}

// ---------------------------------------------------------------- respuestas del plugin

export interface PluginItem {
  id: string;
  type: 'movie' | 'series';
  title: string;
  poster: string | null;
  backdrop: string | null;
  year: number | null;
  description: string | null;
  genres: string[];
}

export interface PluginRow {
  id: string;
  title: string;
  items: PluginItem[];
  /** La fila tiene "Ver más" (el plugin sabe dar más páginas). */
  more: boolean;
}

export interface PluginPage {
  items: PluginItem[];
  /** Texto para pedir la siguiente página (null = ya no hay más). */
  next: string | null;
}

export interface PluginEpisode {
  id: string;
  season: number;
  episode: number;
  title: string;
  poster: string | null;
  description: string | null;
  durationSec: number | null;
}

export interface PluginSubtitle {
  url: string;
  lang: string | null;
  label: string | null;
}

export interface PluginStream {
  url: string;
  headers: Record<string, string>;
  subtitles: PluginSubtitle[];
  durationSec: number | null;
}

const MAX_ITEMS = 500;
const MAX_ROWS = 30;
const MAX_EPISODES = 3000;

const ref = (v: unknown): string | null => {
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  if (typeof v !== 'string') return null;
  const t = v.trim();
  return t && t.length <= 1000 ? t : null;
};

/** Imagen: solo http(s) o una imagen incrustada pequeña (data:image/…). */
function image(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  if (/^data:image\/(png|jpe?g|webp|gif);base64,/i.test(t)) return t.length <= 200_000 ? t : null;
  return parseHttpUrl(t) && t.length <= 2000 ? t : null;
}

function num(v: unknown, min: number, max: number): number | null {
  const n = typeof v === 'string' ? parseInt(v, 10) : typeof v === 'number' ? Math.trunc(v) : NaN;
  return Number.isFinite(n) && n >= min && n <= max ? n : null;
}

export function normalizeItem(raw: unknown): PluginItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const id = ref(o.id);
  const title = str(o.title, 200);
  if (!id || !title) return null;
  const genres = Array.isArray(o.genres) ? o.genres.map((g) => str(g, 40)).filter((g): g is string => !!g).slice(0, 6) : [];
  return {
    id,
    type: o.type === 'series' ? 'series' : 'movie',
    title,
    poster: image(o.poster),
    backdrop: image(o.backdrop),
    year: num(o.year, 1800, 2200),
    description: str(o.description, 2000),
    genres,
  };
}

/** Lista de títulos: lo inválido se descarta (no la lista entera), sin repetidos. */
export function normalizeItems(raw: unknown): PluginItem[] {
  if (!Array.isArray(raw)) return [];
  const out: PluginItem[] = [];
  const seen = new Set<string>();
  for (const r of raw) {
    const it = normalizeItem(r);
    if (!it || seen.has(it.id)) continue;
    seen.add(it.id);
    out.push(it);
    if (out.length >= MAX_ITEMS) break;
  }
  return out;
}

export function normalizeRows(raw: unknown): PluginRow[] {
  if (!Array.isArray(raw)) return [];
  const out: PluginRow[] = [];
  for (const r of raw) {
    if (!r || typeof r !== 'object') continue;
    const o = r as Record<string, unknown>;
    const id = ref(o.id);
    const title = str(o.title, 80);
    const items = normalizeItems(o.items);
    if (!id || !title || items.length === 0 || out.some((x) => x.id === id)) continue;
    out.push({ id, title, items, more: o.more === true });
    if (out.length >= MAX_ROWS) break;
  }
  return out;
}

export function normalizePage(raw: unknown): PluginPage {
  if (Array.isArray(raw)) return { items: normalizeItems(raw), next: null };
  if (!raw || typeof raw !== 'object') return { items: [], next: null };
  const o = raw as Record<string, unknown>;
  return { items: normalizeItems(o.items), next: ref(o.next) };
}

export function normalizeEpisodes(raw: unknown): PluginEpisode[] {
  if (!Array.isArray(raw)) return [];
  const out: PluginEpisode[] = [];
  const seen = new Set<string>();
  for (const r of raw) {
    if (!r || typeof r !== 'object') continue;
    const o = r as Record<string, unknown>;
    const id = ref(o.id);
    if (!id || seen.has(id)) continue;
    const season = num(o.season, 0, 9999) ?? 1;
    const episode = num(o.episode, 0, 99999) ?? out.filter((e) => e.season === season).length + 1;
    seen.add(id);
    out.push({
      id,
      season,
      episode,
      title: str(o.title, 200) ?? `Episodio ${episode}`,
      poster: image(o.poster),
      description: str(o.description, 2000),
      durationSec: num(o.durationSec, 1, 86400),
    });
    if (out.length >= MAX_EPISODES) break;
  }
  return out.sort((a, b) => a.season - b.season || a.episode - b.episode);
}

// Cabeceras que un plugin no puede poner al reproducir (las maneja el sistema o delatan otra cosa).
const BAD_HEADER = /^(host|content-length|connection|transfer-encoding|upgrade|te|trailer|proxy-.*|sec-.*)$/i;

/**
 * El enlace a reproducir. Debe ser de un sitio que el plugin declaró: así un plugin no puede mandar
 * al reproductor a cualquier parte. Los subtítulos siguen la misma regla.
 */
export function normalizeStream(raw: unknown, hosts: readonly string[]): PluginStream {
  if (!raw || typeof raw !== 'object') throw new PluginError('El plugin no devolvió un enlace para reproducir.');
  const o = raw as Record<string, unknown>;
  const url = typeof o.url === 'string' ? o.url.trim() : '';
  if (!url) throw new PluginError('El plugin no devolvió un enlace para reproducir.');
  if (!hostAllowed(url, hosts)) throw new PluginError('El plugin quiso reproducir un enlace de un sitio que no declaró.');
  const headers: Record<string, string> = {};
  if (o.headers && typeof o.headers === 'object' && !Array.isArray(o.headers)) {
    for (const [k, v] of Object.entries(o.headers as Record<string, unknown>).slice(0, 20)) {
      if (typeof v !== 'string' || !/^[A-Za-z0-9-]{1,64}$/.test(k) || BAD_HEADER.test(k) || /[\r\n]/.test(v) || v.length > 2000) continue;
      headers[k] = v;
    }
  }
  const subtitles: PluginSubtitle[] = [];
  if (Array.isArray(o.subtitles)) {
    for (const s of o.subtitles.slice(0, 20)) {
      if (!s || typeof s !== 'object') continue;
      const so = s as Record<string, unknown>;
      const su = typeof so.url === 'string' ? so.url.trim() : '';
      if (!hostAllowed(su, hosts)) continue;
      subtitles.push({ url: su, lang: str(so.lang, 12), label: str(so.label, 40) });
    }
  }
  return { url, headers, subtitles, durationSec: num(o.durationSec, 1, 86400 * 2) };
}

// Un permiso de audio nunca equivale a un comodín para peticiones del plugin.
export function kinoAudioHost(url: string): string | null {
  const u = parseHttpUrl(url);
  if (!u || u.scheme !== 'https' || (u.port && u.port !== '443') || /[\\\s]/.test(url)) return null;
  if (!/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(u.host)) return null;
  if (/(^|\.)(localhost|local|internal|lan|home|arpa|onion)$/.test(u.host)) return null;
  return u.host;
}

export function kinoServerMatches(server: string, url: string): boolean {
  const base = parseHttpUrl(server), dest = parseHttpUrl(url);
  return !!base && !!dest && base.scheme === 'https' && dest.scheme === 'https' &&
    base.host === dest.host && (base.port || '443') === (dest.port || '443') &&
    base.path === '/' && !/[\\\s]/.test(server + url);
}


export type KinoUse = 'consulta' | 'reproducción';

/** Solo se comparte el dominio con la interfaz de permisos, nunca la ruta ni la consulta. */
export function kinoPermissionHost(m: PluginManifest, url: string, use: KinoUse): string | null {
  if (m.engine !== 'kino' || !m.kinoNetwork) return null;
  if (!hostAllowed(url, m.hosts) && !(use === 'consulta' ? m.kinoNetwork.fetch : m.kinoNetwork.stream)) return null;
  return kinoAudioHost(url);
}

/** Avisos orientativos, sin ejecutar el código descargado ni registrar fragmentos. */
export function kinoModuleWarnings(code: string): string[] {
  const messages: string[] = [];
  if (/^\s*import\s/m.test(code)) messages.push('Importa módulos externos. Solo se admiten archivos autónomos.');
  const optional = ['cookies', 'identity', 'browser', 'player', 'progress', 'notifications', 'schedule'];
  const missing = optional.filter(name => new RegExp('\\bkino[0-9]*\\.' + name + '\\.').test(code));
  if (/\bkino\d*\.crypto\.(?!uuid\b)/.test(code)) missing.push('crypto (solo UUID)');
  if (/\bkino\d*\.plugins\.setup/.test(code)) missing.push('configuración entre plugins');
  if (/\bkino\d*\.browser\.capture\b/.test(code)) messages.push('Las fuentes que exigen captura de navegador no estarán disponibles.');
  if (/\bkino\d*\.crypto\.(hash|decrypt)\b/.test(code)) messages.push('El módulo usa funciones de criptografía no disponibles en T-Max.');
  if (missing.length) messages.push('Posibles funciones no disponibles: ' + missing.join(', ') + '.');
  return messages;
}
