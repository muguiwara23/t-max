// Cliente de portales Stalker/Ministra. Autenticación por MAC + handshake (token Bearer).
// Inicio de sesión, identidad MAG250 y codificación de cmd basados en IPTVnator (MIT, © 2019-2026 4gray):
// https://github.com/4gray/iptvnator — ver AVISOS-DE-TERCEROS.md.
// Las cabeceras siguen contracts/fixtures/stalker/expected_headers.json.
// Ver ADR-0006: en las web apps de TV algunas cabeceras pueden estar bloqueadas.
import { AppError } from './errors.ts';
import { sha1Hex, sha256Hex, utf8 } from './hash.ts';
import { httpError } from './errors.ts';
import { redact } from './redact.ts';
import type { HttpClient } from './http.ts';
import type { Category, LiveChannel } from './models.ts';
import { toInt, toNum, toStr } from './xtream.ts';

export interface StalkerConfig {
  portalUrl: string;
  mac: string;
  timezone?: string;
  lang?: string;
  /** Ruta completa del API si el portal no usa las habituales. */
  apiUrlOverride?: string;
  /**
   * Identidad del decodificador (opcional). Algunos portales atan la MAC a estos valores:
   * se copian del MAG real (o se generan una vez desde la MAC) y no deben cambiar después.
   */
  serialNumber?: string;
  deviceId1?: string;
  deviceId2?: string;
  signature?: string;
  signature2?: string;
  /** Usuario/contraseña del portal, solo si el portal los pide (get_profile status 2 → do_auth). */
  login?: string;
  password?: string;
  /** Aviso de eventos de sesión para el registro de diagnóstico de la app (sin datos sensibles). */
  onEvent?: (e: 'handshake' | 'renewed' | 'watchdog-fail' | 'link-retry' | 'do-auth') => void;
}

/**
 * Identidad coherente de un MAG250: User-Agent, firmware y modelo describen la misma caja.
 * Basado en IPTVnator (MIT, © 4gray) — ver AVISOS-DE-TERCEROS.md.
 */
export const MAG_USER_AGENT = 'Mozilla/5.0 (QtEmbedded; U; Linux; C) AppleWebKit/533.3 (KHTML, like Gecko) MAG250';
export const MAG_X_USER_AGENT = MAG_USER_AGENT;
export const STB_PROFILE_PARAMS: Readonly<Record<string, string>> = Object.freeze({
  ver: 'ImageDescription: 0.2.18-r14-pub-250; ImageDate: Fri Jan 15 15:20:44 EET 2016; PORTAL version: 5.6.0; API Version: JS API version: 328; STB API version: 134; Player Engine version: 0x566',
  stb_type: 'MAG250',
  hw_version: '1.7-BD-00',
  image_version: '218',
  client_type: 'STB',
  num_banks: '2',
  video_out: 'hdmi',
  hd: '1',
});

/** Respuestas en texto plano con las que el portal rechaza la sesión. */
const AUTH_FAILURE_TEXT = /^(authorization\s+failed|access\s+denied|unauthorized\s+request)[.!]*(\s+\d+)?$/i;
const DEVICE_CONFLICT = [/device\s*conflict/i, /device[\s_-]?id[^.!?]{0,40}?(mismatch|conflict|does\s*not\s*match|not\s*match)/i];

/**
 * Codificación del parámetro cmd como la manda un MAG real: el portal decodifica una sola vez,
 * así que "%" no se vuelve a codificar y los caracteres seguros van tal cual;
 * & # ; espacio y no-ASCII sí se codifican (nadie puede colar parámetros extra).
 */
export function encodeStalkerCmd(value: string): string {
  let out = '';
  for (const ch of value) {
    if (/^[A-Za-z0-9\-_.~!*()/:?@$,+=[\]%]$/.test(ch)) out += ch;
    else for (const b of utf8(ch)) out += '%' + b.toString(16).toUpperCase().padStart(2, '0');
  }
  return out;
}

/** device_id / device_id2 derivados de la MAC (como StbEmu): para RELLENAR el formulario una vez, nunca en automático. */
export function deriveStalkerDeviceIds(mac: string): { deviceId1: string; deviceId2: string } | null {
  const m = mac.trim().toUpperCase();
  if (!/^([0-9A-F]{2}:){5}[0-9A-F]{2}$/.test(m)) return null;
  return { deviceId1: sha256Hex(m), deviceId2: sha256Hex(m + 'stalker') };
}

/** http://host/stalker_portal/c/ → http://host/stalker_portal/server/load.php ; http://host/c/ → http://host/portal.php */
export function resolveStalkerApi(portalUrl: string): string {
  let u = portalUrl.trim();
  if (!/^https?:\/\//i.test(u)) u = 'http://' + u;
  if (/\.php(\?|$)/i.test(u)) return u.replace(/\?.*$/, '');
  u = u.replace(/\/+$/, '').replace(/\/c$/i, '');
  if (/\/stalker_portal$/i.test(u)) return u + '/server/load.php';
  return u + '/portal.php';
}

export function stalkerHeaders(
  cfg: Pick<StalkerConfig, 'mac' | 'timezone' | 'lang' | 'serialNumber'>,
  token?: string,
): Record<string, string> {
  const sn = cfg.serialNumber?.trim();
  const cookie = [`mac=${cfg.mac.toUpperCase()}`, `stb_lang=${cfg.lang ?? 'en'}`, `timezone=${cfg.timezone ?? 'UTC'}`];
  if (sn) {
    const prefix = sn.toLowerCase().replace(/[^a-f0-9]/g, '');
    cookie.push(`__cfduid=${(prefix + 'e030245495acd6ebfc1').slice(0, 32).padEnd(32, '0')}`);
  }
  const h: Record<string, string> = {
    'User-Agent': MAG_USER_AGENT,
    'X-User-Agent': MAG_X_USER_AGENT,
    Cookie: cookie.join('; '),
    Accept: '*/*',
  };
  if (sn) h.SN = sn;
  if (token) h.Authorization = `Bearer ${token}`;
  return h;
}

/** Truthiness de las banderas del portal: llegan como '1'/'0', 1/0 o true/false. */
function flagOn(v: unknown): boolean {
  if (v === null || v === undefined) return false;
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return Number.isFinite(v) && v !== 0;
  const s = String(v).trim().toLowerCase();
  return s !== '' && s !== '0' && s !== 'false';
}

/**
 * Enlace fijo de un canal, si el portal dice que no hace falta create_link.
 * Comportamiento tomado de IPTVnator (MIT, © 2019-2026 4gray; stalker-link-semantics.utils.ts), que a su vez
 * sigue al player.js del portal y al cliente Stalker de Kodi: solo se pide un enlace temporal cuando el canal
 * lo pide (`use_http_tmp_link`, el portal lo sirve por un enlace de sesión) o cuando el portal elige servidor
 * en cada petición (`use_load_balancing`). Si las dos banderas vienen en 0 y el cmd ya es una dirección
 * http(s) que no apunta a la propia máquina ("localhost"), se abre directo: una petición menos por canal.
 * Si las banderas no vienen, no se asume nada (se sigue pidiendo create_link).
 */
export function stalkerStaticUrl(c: { use_http_tmp_link?: unknown; use_load_balancing?: unknown; cmd?: unknown }): string | null {
  if (c.use_http_tmp_link == null && c.use_load_balancing == null) return null;
  if (flagOn(c.use_http_tmp_link) || flagOn(c.use_load_balancing)) return null;
  const cmd = typeof c.cmd === 'string' ? stripCmd(c.cmd) : '';
  if (!/^https?:\/\//i.test(cmd) || /\s/.test(cmd)) return null;
  const host = urlParts(cmd)?.host;
  if (!host) return null;
  if (host === 'localhost' || host.endsWith('.localhost') || host === '0.0.0.0' || host === '::1' || host === '::'
    || /^127\./.test(host) || /^::ffff:(127\.|7f|0:0$|0\.0\.0\.0)/.test(host)) return null;
  return cmd;
}

/** Esquema y host (sin puerto, en minúsculas, sin corchetes ni punto final) de una dirección http(s). */
function urlParts(u: string): { scheme: string; host: string } | null {
  const m = /^(https?):\/\/(?:[^@/?#]*@)?(\[[^\]]+\]|[^/:?#]+)/i.exec(u.trim());
  if (!m) return null;
  return { scheme: m[1]!.toLowerCase(), host: m[2]!.replace(/^\[|\]$/g, '').replace(/\.$/, '').toLowerCase() };
}

/**
 * ¿El video está en el mismo servidor que el portal? Solo entonces se le mandan los datos de la caja (cookie con
 * la MAC). A otro servidor, o si se baja de https a http, no: su permiso ya va dentro del enlace.
 * (Misma regla que IPTVnator, MIT: mismo host aunque cambie el puerto.)
 */
export function sameStalkerHost(portalUrl: string, streamUrl: string): boolean {
  const p = urlParts(/^https?:\/\//i.test(portalUrl.trim()) ? portalUrl : `http://${portalUrl.trim()}`);
  const s = urlParts(streamUrl);
  if (!p || !s) return false;
  if (p.scheme === 'https' && s.scheme === 'http') return false;
  return p.host === s.host;
}

/** "ffmpeg http://…" → "http://…" */
export function stripCmd(cmd: string): string {
  return cmd.replace(/^\s*(ffmpeg|ffrt\d?|auto)\s+/i, '').trim();
}

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {});
const js = (v: unknown): unknown => obj(v).js;

export function parseStalkerGenres(json: unknown): Category[] {
  const list = js(json);
  return (Array.isArray(list) ? list : [])
    .map((g) => ({ id: toStr(obj(g).id) ?? '', name: toStr(obj(g).title) ?? '' }))
    .filter((g) => g.id !== '' && g.id !== '*');
}

export function parseStalkerChannels(json: unknown): LiveChannel[] {
  const data = obj(js(json)).data;
  const out: LiveChannel[] = [];
  for (const raw of Array.isArray(data) ? data : []) {
    const c = obj(raw);
    const id = toStr(c.id);
    if (!id) continue;
    const archive = toInt(c.tv_archive) === 1;
    const hours = toInt(c.tv_archive_duration) ?? 0;
    out.push({
      sourceChannelId: id,
      name: toStr(c.name) ?? `Canal ${id}`,
      number: toNum(c.number),
      logo: toStr(c.logo),
      categoryId: toStr(c.tv_genre_id),
      epgChannelId: toStr(c.xmltv_id),
      catchupDays: archive ? Math.ceil(hours / 24) : 0,
      stalkerCmd: toStr(c.cmd) ?? undefined,
      stalkerStaticUrl: stalkerStaticUrl(c) ?? undefined,
    });
  }
  return out;
}

/** Lee la respuesta del portal: JSON, o texto plano de rechazo ("Authorization failed."). */
async function portalJson(http: HttpClient, req: { url: string; headers: Record<string, string>; timeoutMs: number }, secrets: readonly string[]): Promise<unknown> {
  const res = await http.get(req);
  const body = (await res.text()).trim();
  if (res.status === 401 || res.status === 403 || AUTH_FAILURE_TEXT.test(body)) {
    throw new AppError('AUTH_INVALID', body && body.length < 120 ? `El portal rechazó la sesión: ${body}` : redact(req.url, secrets), res.status);
  }
  if (res.status < 200 || res.status >= 300) throw httpError(res.status, redact(req.url, secrets));
  if (body === '') return null;
  try {
    return JSON.parse(body);
  } catch {
    throw new AppError('PROVIDER_UNEXPECTED', 'La respuesta del portal no es JSON: ' + redact(req.url, secrets));
  }
}

const num = (v: unknown): number | undefined => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  return Number.isFinite(n) ? n : undefined;
};

const clean = (s: unknown): string => (typeof s === 'string' ? s.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim() : '');

export type StalkerVodModule = 'vod' | 'series';

export interface StalkerVodItem {
  id: string;
  name: string;
  description: string | null;
  director: string | null;
  actors: string | null;
  year: number | null;
  durationMin: number | null;
  rating: string | null;
  poster: string | null;
  /** Comando del portal; algunos portales no lo mandan en la lista (se resuelve al reproducir). */
  cmd: string;
  /** El portal guarda los archivos aparte: el comando real se busca al reproducir (`/media/file_<id>.mpg`). */
  hasFiles: boolean;
  isSeries: boolean;
}

export interface StalkerVodPage {
  items: StalkerVodItem[];
  total: number;
  perPage: number;
}

export interface StalkerEpisode {
  number: number;
  /** id del episodio (portales con temporadas/episodios/archivos); null en portales con lista `series`. */
  id: string | null;
  name: string | null;
  cmd: string | null;
}

export interface StalkerSeason {
  id: string;
  name: string;
  number: number;
  episodes: StalkerEpisode[];
  cmd: string;
}

/** Qué reproducir: película o episodio, con lo necesario para pedir su enlace al portal. */
export interface StalkerVodRef {
  movieId: string;
  cmd: string;
  hasFiles?: boolean;
  seasonId?: string;
  episodeId?: string | null;
  /** Número de episodio (portales con lista `series` dentro de la temporada). */
  series?: number;
}

/** Cartel: algunos portales dan rutas relativas al propio portal. */
function absUrl(v: string | null, portalUrl: string): string | null {
  if (!v) return null;
  if (/^https?:\/\//i.test(v)) return v;
  const m = /^(https?:\/\/[^/]+)/i.exec(portalUrl);
  return m ? `${m[1]}${v.startsWith('/') ? '' : '/'}${v}` : null;
}

// Lectura del catálogo y de las temporadas basada en IPTVnator (MIT, github.com/4gray/iptvnator):
// id en id/stream_id/movie_id, títulos y carteles en varios campos, y `cmd` opcional.
const first = (...v: unknown[]): string | null => {
  for (const x of v) {
    const t = toStr(x);
    if (t) return t;
  }
  return null;
};
const rowsOf = (json: unknown): unknown[] => {
  const j = js(json);
  if (Array.isArray(j)) return j;
  const d = obj(j).data;
  return Array.isArray(d) ? d : [];
};

export function parseStalkerVodPage(json: unknown, portalUrl: string): StalkerVodPage {
  const root = obj(js(json));
  const items: StalkerVodItem[] = [];
  for (const raw of rowsOf(json)) {
    const o = obj(raw);
    const id = first(o.id, o.stream_id, o.movie_id);
    const name = first(o.name, o.o_name, o.title);
    if (!id || !name) continue;
    const rating = first(o.rating_imdb, o.rating_kinopoisk);
    items.push({
      id, name,
      cmd: toStr(o.cmd) ?? '',
      hasFiles: o.has_files !== undefined,
      description: toStr(o.description) || null,
      director: toStr(o.director) || null,
      actors: toStr(o.actors) || null,
      year: toInt(String(o.year ?? '').slice(0, 4)),
      durationMin: toInt(o.time),
      rating: rating && rating !== '0' && rating !== 'N/A' ? rating : null,
      poster: absUrl(first(o.screenshot_uri, o.cover, o.cover_big, o.logo, o.poster_url), portalUrl),
      isSeries: toInt(o.is_series) === 1 || o.is_series === true || (Array.isArray(o.series) && o.series.length > 0),
    });
  }
  return { items, total: toInt(root.total_items) ?? items.length, perPage: toInt(root.max_page_items) ?? (items.length || 14) };
}

export function parseStalkerSeasons(json: unknown): StalkerSeason[] {
  const out: StalkerSeason[] = [];
  rowsOf(json).forEach((raw, i) => {
    const o = obj(raw);
    const id = toStr(o.id);
    if (!id) return;
    const name = first(o.name, o.season_name) ?? `Temporada ${i + 1}`;
    const num = toInt(o.season_number) ?? toInt(/(\d+)\s*$/.exec(name)?.[1]) ?? toInt(String(id).split(':').pop()) ?? i + 1;
    const eps = (Array.isArray(o.series) ? o.series : [])
      .map((x) => toInt(x))
      .filter((x): x is number => x !== null && x > 0)
      .map((n) => ({ number: n, id: null, name: null, cmd: null }));
    out.push({ id, name, number: num, episodes: eps, cmd: toStr(o.cmd) ?? '' });
  });
  return out.sort((a, b) => a.number - b.number);
}

/** Episodios de una temporada (portales que los dan aparte). */
export function parseStalkerEpisodes(json: unknown): StalkerEpisode[] {
  const out: StalkerEpisode[] = [];
  rowsOf(json).forEach((raw, i) => {
    const o = obj(raw);
    const id = toStr(o.id);
    if (!id) return;
    const name = first(o.name, o.episode_name);
    const num = toInt(o.series_number) ?? toInt(o.episode_number) ?? toInt(/(\d+)\s*$/.exec(name ?? '')?.[1]) ?? i + 1;
    out.push({ number: num, id, name, cmd: toStr(o.cmd) });
  });
  return out.sort((a, b) => a.number - b.number);
}

/** Un programa de la guía corta del portal (get_short_epg). Horas en milisegundos. */
export interface StalkerEpgItem {
  start: number;
  end: number;
  title: string;
  description: string | null;
}

/** Guía corta de un canal: lo que pasa ahora y lo que sigue (los portales sin guía XMLTV la traen así). */
export function parseStalkerShortEpg(json: unknown): StalkerEpgItem[] {
  const list = js(json);
  const out: StalkerEpgItem[] = [];
  for (const raw of Array.isArray(list) ? list : []) {
    const o = obj(raw);
    const start = toInt(o.start_timestamp);
    const end = toInt(o.stop_timestamp);
    const title = toStr(o.name);
    if (!start || !end || end <= start || !title) continue;
    out.push({ start: start * 1000, end: end * 1000, title, description: toStr(o.descr) || null });
  }
  return out.sort((a, b) => a.start - b.start);
}

/** Programa del día con su id del portal; `archived` = el portal lo tiene grabado (programas pasados). */
export interface StalkerDayItem extends StalkerEpgItem {
  id: string;
  archived: boolean;
}

/** Una página de la guía de un día (`epg/get_simple_data_table`). */
export function parseStalkerDayTable(json: unknown): { items: StalkerDayItem[]; total: number; perPage: number } {
  const root = obj(js(json));
  const out: StalkerDayItem[] = [];
  for (const raw of Array.isArray(root.data) ? root.data : []) {
    const o = obj(raw);
    const id = toStr(o.id);
    const start = toInt(o.start_timestamp);
    const end = toInt(o.stop_timestamp);
    const title = toStr(o.name);
    if (!id || !start || !end || end <= start || !title) continue;
    out.push({ id, start: start * 1000, end: end * 1000, title, description: toStr(o.descr) || null, archived: toInt(o.mark_archive) === 1 });
  }
  return { items: out, total: toInt(root.total_items) ?? out.length, perPage: toInt(root.max_page_items) ?? (out.length || 10) };
}

export class StalkerClient {
  private readonly http: HttpClient;
  private readonly cfg: StalkerConfig;
  private readonly api: string;
  private token: string | null = null;
  private random = '';
  private pending: Promise<void> | null = null;
  private tokenAt = 0;
  /** Cada cuánto quiere el portal la señal de vida (get_profile → watchdog_timeout; 120 s por omisión). */
  watchdogSeconds = 120;
  /** Los tokens de portal caducan: se renuevan pasado este tiempo aunque el portal no avise. */
  static readonly TOKEN_TTL_MS = 20 * 60 * 1000;

  constructor(http: HttpClient, cfg: StalkerConfig) {
    this.http = http;
    this.cfg = cfg;
    this.api = cfg.apiUrlOverride ?? resolveStalkerApi(cfg.portalUrl);
  }

  private get secrets(): string[] {
    const c = this.cfg;
    return [c.mac, c.mac.toUpperCase(), this.token ?? '', c.serialNumber ?? '', c.deviceId1 ?? '', c.deviceId2 ?? '', c.signature ?? '', c.signature2 ?? '', c.password ?? ''].filter(Boolean);
  }

  /** cmd con la codificación de un MAG real; el resto, codificación completa. */
  private url(params: Record<string, string>): string {
    const q = Object.entries({ ...params, JsHttpRequest: '1-xml' })
      .map(([k, v]) => `${encodeURIComponent(k)}=${k === 'cmd' ? encodeStalkerCmd(v) : encodeURIComponent(v)}`)
      .join('&');
    return `${this.api}?${q}`;
  }

  private send(params: Record<string, string>, timeoutMs = 30000, token = this.token): Promise<unknown> {
    return portalJson(this.http, { url: this.url(params), headers: stalkerHeaders(this.cfg, token ?? undefined), timeoutMs }, this.secrets);
  }

  private tokenExpired(): boolean {
    return !this.token || Date.now() - this.tokenAt > StalkerClient.TOKEN_TTL_MS;
  }

  private async call(params: Record<string, string>, retried = false): Promise<unknown> {
    if (this.tokenExpired()) {
      this.token = null;
      await this.ensureToken();
    }
    try {
      return await this.send(params);
    } catch (e) {
      // Sesión rechazada: un handshake nuevo y un solo reintento.
      if (!retried && e instanceof AppError && e.code === 'AUTH_INVALID') {
        this.resetToken();
        this.cfg.onEvent?.('renewed');
        return this.call(params, true);
      }
      throw e;
    }
  }

  /** Olvida el token actual (p. ej. si otro proceso hizo handshake con la misma MAC). */
  resetToken(): void {
    this.token = null;
  }

  /** Un solo inicio de sesión a la vez: pedir dos tokens seguidos con la misma MAC invalida el primero. */
  private ensureToken(): Promise<void> {
    if (!this.pending) {
      this.pending = this.handshake().finally(() => {
        this.pending = null;
      });
    }
    return this.pending;
  }

  /**
   * Inicio de sesión como un MAG real: handshake (con prehash) → get_profile con la identidad completa
   * → si el portal pide usuario (status 2): do_auth y get_profile otra vez.
   * Flujo basado en IPTVnator (MIT, © 4gray).
   */
  async handshake(): Promise<void> {
    const prehash = sha1Hex(this.cfg.mac.toUpperCase());
    const res = await this.send({ type: 'stb', action: 'handshake', token: '', prehash }, 15000, null);
    const j = obj(js(res));
    const token = toStr(j.token);
    if (!token) throw new AppError('AUTH_INVALID', 'El portal no entregó un token (¿MAC no registrada?).');
    this.token = token;
    this.tokenAt = Date.now();
    this.random = toStr(j.random) ?? Array.from({ length: 40 }, () => '0123456789abcdef'[Math.floor(Math.random() * 16)]).join('');
    const notValid = num(j.not_valid) === 1;
    this.cfg.onEvent?.('handshake');

    let prof = await this.getProfile(false, notValid).catch((e: unknown) => {
      // Hay portales sin get_profile; el token puede servir igual. Un rechazo explícito sí es fatal.
      if (e instanceof AppError && e.code === 'AUTH_INVALID') throw e;
      return null;
    });
    if (prof && num(prof.status) === 2) {
      if (!this.cfg.login || !this.cfg.password) {
        throw new AppError('AUTH_INVALID', `El portal pide usuario y contraseña. ${clean(prof.msg) || clean(prof.block_msg)}`.trim());
      }
      this.cfg.onEvent?.('do-auth');
      const ok = obj(await this.send({ type: 'stb', action: 'do_auth', login: this.cfg.login, password: this.cfg.password, ...this.deviceParams() }, 15000)).js === true;
      if (!ok) throw new AppError('AUTH_INVALID', 'El portal rechazó el usuario o la contraseña.');
      prof = await this.getProfile(true, notValid);
      if (num(prof.status) === 2) throw new AppError('AUTH_INVALID', 'El portal rechazó el usuario o la contraseña.');
    }
    if (prof) {
      const text = [clean(prof.msg), clean(prof.block_msg)].filter(Boolean).join(' ');
      if (num(prof.status) === 1 || (text && num(prof.status) !== 0 && !prof.id)) {
        const conflict = DEVICE_CONFLICT.some((r) => r.test(text));
        throw new AppError(
          'AUTH_INVALID',
          conflict
            ? 'El portal dice que esta MAC ya está ligada a otro aparato (device_id distinto). Usa los mismos datos del decodificador original.'
            : `El portal bloqueó la sesión${text ? `: ${text}` : '.'}`,
        );
      }
      const wd = num(prof.watchdog_timeout);
      if (wd) this.watchdogSeconds = Math.min(3600, Math.max(30, wd));
    }
  }

  private deviceParams(): Record<string, string> {
    const c = this.cfg;
    const p: Record<string, string> = {};
    if (c.deviceId1?.trim()) p.device_id = c.deviceId1.trim();
    if (c.deviceId2?.trim()) p.device_id2 = c.deviceId2.trim();
    return p;
  }

  private async getProfile(secondStep: boolean, notValid: boolean): Promise<Json> {
    const c = this.cfg;
    const sn = c.serialNumber?.trim();
    const metrics: Record<string, string> = { mac: c.mac.toUpperCase(), model: 'MAG250', type: 'STB', random: this.random, ...(sn ? { sn } : {}) };
    const params: Record<string, string> = {
      type: 'stb',
      action: 'get_profile',
      ...STB_PROFILE_PARAMS,
      not_valid_token: notValid ? '1' : '0',
      auth_second_step: secondStep ? '1' : '0',
      metrics: JSON.stringify(metrics),
      ...(sn ? { sn } : {}),
      ...this.deviceParams(),
      ...(c.signature?.trim() ? { signature: c.signature.trim() } : {}),
      ...(c.signature2?.trim() ? { signature2: c.signature2.trim() } : {}),
      prehash: sha1Hex(c.mac.toUpperCase()),
    };
    return obj(js(await this.send(params, 15000)));
  }

  /**
   * Señal de vida, como la que mandan los decodificadores MAG (cada watchdogSeconds).
   * Sin ella, muchos portales dan la sesión por muerta. Un fallo aquí no invalida la sesión.
   */
  async watchdog(playing: boolean): Promise<void> {
    if (!this.token) return;
    try {
      await this.send({ type: 'watchdog', action: 'get_events', event_active_id: '0', init: '0', cur_play_type: playing ? '1' : '0' }, 15000);
    } catch (e) {
      this.cfg.onEvent?.('watchdog-fail');
      if (e instanceof AppError && e.code === 'AUTH_INVALID') this.resetToken();
    }
  }

  async profile(): Promise<Json> {
    if (this.tokenExpired()) await this.ensureToken();
    return this.getProfile(false, false);
  }

  async genres(): Promise<Category[]> {
    return parseStalkerGenres(await this.call({ type: 'itv', action: 'get_genres' }));
  }

  async channels(): Promise<LiveChannel[]> {
    return parseStalkerChannels(await this.call({ type: 'itv', action: 'get_all_channels' }));
  }

  /**
   * Resuelve la URL real (suele caducar: pedirla justo antes de reproducir).
   * Si el token ya no sirve (otro handshake con la misma MAC, sesión vencida), se renueva y se reintenta una vez.
   */
  /** Guía corta de un canal (ahora y lo que sigue). */
  async shortEpg(channelId: string, size = 10): Promise<StalkerEpgItem[]> {
    return parseStalkerShortEpg(await this.call({ type: 'itv', action: 'get_short_epg', ch_id: channelId, size: String(size) }));
  }

  /** Guía completa de un día (fecha YYYY-MM-DD en la hora del portal), todas sus páginas (máx. 8). */
  async epgDay(channelId: string, date: string): Promise<StalkerDayItem[]> {
    const out: StalkerDayItem[] = [];
    for (let p = 1; p <= 8; p++) {
      const page = parseStalkerDayTable(await this.call({ type: 'epg', action: 'get_simple_data_table', ch_id: channelId, date, p: String(p) }));
      out.push(...page.items.filter((x) => !out.some((o) => o.id === x.id)));
      if (page.items.length === 0 || p * page.perPage >= page.total) break;
    }
    return out.sort((a, b) => a.start - b.start);
  }

  /** Enlace de un programa pasado grabado por el portal (tv_archive). */
  archiveLink(programmeId: string): Promise<{ url: string; headers: Record<string, string> }> {
    return this.createLink(`auto /media/${programmeId}.mpg`, { type: 'tv_archive', forceNewToken: true });
  }

  // ---------- Películas y series (videoclub del portal) ----------
  // El portal entrega el catálogo en páginas pequeñas (≈14 títulos), así que no se descarga completo:
  // se piden las categorías y luego cada página cuando hace falta.

  async vodCategories(module: StalkerVodModule = 'vod'): Promise<Category[]> {
    return parseStalkerGenres(await this.call({ type: module, action: 'get_categories' }));
  }

  async vodPage(module: StalkerVodModule, categoryId: string, page: number): Promise<StalkerVodPage> {
    // Como IPTVnator: la categoría va también en `genre` (algunos portales filtran por ahí).
    const res = await this.call({ type: module, action: 'get_ordered_list', category: categoryId, genre: categoryId, sortby: 'added', p: String(page) });
    return parseStalkerVodPage(res, this.cfg.portalUrl);
  }

  /**
   * Buscar en el catálogo del portal (títulos que no se han abierto). Primero sin categoría; algunos
   * portales solo responden con la categoría "todas" (`*`), así que se reintenta con ella.
   */
  async vodSearch(module: StalkerVodModule, text: string, page = 1): Promise<StalkerVodPage> {
    const first = parseStalkerVodPage(await this.call({ type: module, action: 'get_ordered_list', search: text, sortby: 'added', p: String(page) }), this.cfg.portalUrl);
    if (first.items.length) return first;
    return parseStalkerVodPage(
      await this.call({ type: module, action: 'get_ordered_list', search: text, category: '*', genre: '*', sortby: 'added', p: String(page) }),
      this.cfg.portalUrl,
    );
  }

  /** Temporadas de una serie, cada una con sus episodios. */
  async vodSeasons(module: StalkerVodModule, movieId: string): Promise<StalkerSeason[]> {
    const seasons = parseStalkerSeasons(await this.call({ type: module, action: 'get_ordered_list', movie_id: movieId, season_id: '0', episode_id: '0', p: '1' }));
    for (const s of seasons) {
      if (s.episodes.length) continue;
      // Portales nuevos: los episodios se piden por temporada.
      const eps = parseStalkerEpisodes(await this.call({ type: module, action: 'get_ordered_list', movie_id: movieId, season_id: s.id, episode_id: '0', p: '1' }).catch(() => null));
      s.episodes = eps.length ? eps : [{ number: 1, id: null, name: null, cmd: null }];
    }
    return seasons;
  }

  /** Comando real de un archivo (`/media/file_<id>.mpg`) cuando el portal guarda los archivos aparte. */
  private async fileCmd(params: Record<string, string>): Promise<string | null> {
    for (const raw of rowsOf(await this.call({ type: 'vod', action: 'get_ordered_list', p: '1', ...params }))) {
      const f = obj(raw);
      const isFile = f.is_file === undefined || [true, 1, '1'].includes(f.is_file as never);
      if (isFile && toStr(f.id)) return toStr(f.cmd) ?? `/media/file_${toStr(f.id)}.mpg`;
    }
    return null;
  }

  /** Enlace para ver una película o un episodio. */
  async vodLink(ref: StalkerVodRef): Promise<{ url: string; headers: Record<string, string> }> {
    let cmd = ref.cmd;
    if (ref.episodeId && ref.seasonId) {
      cmd = (await this.fileCmd({ movie_id: ref.movieId, season_id: ref.seasonId, episode_id: ref.episodeId })) ?? cmd;
    } else if (!ref.seasonId && (!cmd || (ref.hasFiles && !cmd.includes('://') && cmd.includes('/media/') && !cmd.includes('/media/file_')))) {
      cmd = (await this.fileCmd({ movie_id: ref.movieId })) ?? cmd;
    }
    if (!cmd) throw new AppError('PROVIDER_UNEXPECTED', 'El portal no tiene un archivo para este título.');
    return this.createLink(cmd, { type: 'vod', series: ref.series ? String(ref.series) : '' });
  }

  async createLink(cmd: string, opts: { forceNewToken?: boolean; type?: string; series?: string } = {}): Promise<{ url: string; headers: Record<string, string> }> {
    if (opts.forceNewToken) this.resetToken();
    const attempt = async (): Promise<string | null> => {
      const res = await this.call({ type: opts.type ?? 'itv', action: 'create_link', cmd, series: opts.series ?? '', forced_storage: 'undefined', disable_ad: '0', download: '0' });
      const out = toStr(obj(js(res)).cmd);
      const url = out ? stripCmd(out) : null;
      // Algunos portales devuelven el cmd sin resolver (localhost) cuando el token no es válido.
      return url && !/^https?:\/\/(localhost|127\.0\.0\.1)(:|\/)/i.test(url) ? url : null;
    };
    let url: string | null = null;
    try {
      url = await attempt();
    } catch (e) {
      if (!(e instanceof AppError) || (e.code !== 'AUTH_INVALID' && e.code !== 'HTTP_4XX')) throw e;
    }
    if (!url) {
      this.cfg.onEvent?.('link-retry');
      this.resetToken();
      url = await attempt();
    }
    if (!url) throw new AppError('PROVIDER_UNEXPECTED', 'El portal no devolvió la URL del canal.');
    return { url, headers: this.playbackHeaders(url) };
  }

  /**
   * Cabeceras para el servidor de video (algunos comprueban User-Agent y cookie de MAC). La cookie (con la MAC)
   * solo va al mismo servidor del portal; a otro servidor, solo el User-Agent de la caja.
   */
  playbackHeaders(streamUrl?: string): Record<string, string> {
    const h = stalkerHeaders(this.cfg);
    if (streamUrl && !sameStalkerHost(this.cfg.portalUrl, streamUrl)) return { 'User-Agent': h['User-Agent']! };
    return { 'User-Agent': h['User-Agent']!, Cookie: h.Cookie! };
  }
}
