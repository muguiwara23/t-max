// Cliente de Jellyfin (el servidor de medios de la propia persona). Escrito para T-Max a partir de las rutas públicas de
// su API; probado contra lo que contestan las versiones 10.9 en adelante y la 12 (que ya no acepta el inicio de sesión viejo).
// Aquí no hay red: la plataforma pone `send`. La contraseña se usa una sola vez, para pedir un permiso (token).
import { AppError, httpError } from './errors.ts';
import type { Category, Episode, SeriesDetail, SeriesSummary, VodMovie, VodMovieDetail } from './models.ts';

export interface JellyfinRequest {
  method: 'GET' | 'POST' | 'DELETE';
  url: string;
  headers: Record<string, string>;
  body?: string;
  timeoutMs?: number;
}
export interface JellyfinResponse {
  status: number;
  /** Dirección final, si el servidor mandó a otra (p. ej. de http a https). */
  url?: string;
  text: string;
}
export type JellyfinSend = (r: JellyfinRequest) => Promise<JellyfinResponse>;

/** Cómo se presenta este aparato en el panel de Jellyfin. */
export interface JellyfinDevice {
  name: string;
  id: string;
  version: string;
}

export interface JellyfinSession {
  server: string;
  serverName: string;
  userId: string;
  userName: string;
  token: string;
}

/** Lo que el servidor recuerda de un título. */
export interface JellyfinState {
  id: string;
  kind: 'movie' | 'series' | 'episode';
  title: string;
  positionSec: number;
  durationSec: number;
  played: boolean;
  favorite: boolean;
  /** Última vez que se vio (ms), 0 si no lo dice. */
  at: number;
  seriesId?: string;
  seriesTitle?: string;
  season?: number;
  episode?: number;
}

export interface JellyfinLibrary {
  category: Category;
  movies: boolean;
  series: boolean;
}

export interface JellyfinVersion {
  id: string;
  label: string;
}

export interface JellyfinSubtitle {
  url: string;
  lang: string | null;
  label: string | null;
}

export interface JellyfinSegment {
  kind: 'intro' | 'recap' | 'credits';
  start: number;
  end: number;
}

type Json = Record<string, unknown>;
const TICKS = 10_000_000;
const obj = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {});
const arr = (v: unknown): Json[] => (Array.isArray(v) ? v.map(obj) : []);
const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const secs = (ticks: unknown): number => Math.max(0, (num(ticks) ?? 0) / TICKS);
const when = (v: unknown): number => {
  const t = typeof v === 'string' ? Date.parse(v) : NaN;
  return Number.isFinite(t) && t > 0 ? t : 0;
};
const enc = encodeURIComponent;
const PAGE = 500;

/** Las direcciones que vale la pena probar para lo que escribió la persona, en orden. */
export function jellyfinAddresses(input: string): string[] {
  let s = input.trim().replace(/[#?].*$/, '').replace(/\/+$/, '').replace(/\/web(\/index\.html)?$/i, '').replace(/\/+$/, '');
  if (!s) return [];
  if (/^https?:\/\//i.test(s)) return [s.replace(/^https?/i, (x) => x.toLowerCase())];
  s = s.replace(/^\/+/, '');
  const host = s.split('/')[0]!;
  if (/:\d+$/.test(host)) return [`http://${s}`, `https://${s}`];
  const rest = s.slice(host.length);
  const local = /^(\d{1,3}\.){3}\d{1,3}$/.test(host) || !host.includes('.') || /\.(local|lan|home)$/i.test(host);
  const direct = `http://${host}:8096${rest}`;
  return local ? [direct, `http://${s}`, `https://${s}`] : [`https://${s}`, direct, `http://${s}`];
}

/** Cabecera de sesión. Los valores van codificados: así un nombre con acentos o comas no la rompe. */
export function jellyfinAuth(device: JellyfinDevice, token?: string): string {
  const parts = [`Client="${enc('T-Max')}"`, `Device="${enc(device.name)}"`, `DeviceId="${enc(device.id)}"`, `Version="${enc(device.version)}"`];
  if (token) parts.push(`Token="${enc(token)}"`);
  return `MediaBrowser ${parts.join(', ')}`;
}

function parse(text: string): unknown {
  const t = text.trim();
  if (!t) return null;
  try {
    return JSON.parse(t);
  } catch {
    throw new AppError('PROVIDER_UNEXPECTED', 'Jellyfin contestó algo que no se entiende.');
  }
}

/** Busca el servidor en las direcciones posibles y confirma que es Jellyfin. */
export async function findJellyfin(send: JellyfinSend, input: string): Promise<{ server: string; name: string; version: string }> {
  const list = jellyfinAddresses(input);
  if (!list.length) throw new AppError('PROVIDER_UNEXPECTED', 'Jellyfin: falta la dirección del servidor.');
  let last: unknown = null;
  let answered = false;
  for (const base of list) {
    try {
      const r = await send({ method: 'GET', url: `${base}/System/Info/Public`, headers: { Accept: 'application/json' }, timeoutMs: 12000 });
      answered = true;
      if (r.status < 200 || r.status >= 300) continue;
      const j = obj(parse(r.text));
      const version = str(j.Version);
      if (!version || !/jellyfin/i.test(str(j.ProductName) ?? '')) continue;
      const [a = 0, b = 0] = version.split('.').map((x) => Number.parseInt(x, 10));
      if (a < 10 || (a === 10 && b < 9)) throw new AppError('PROVIDER_UNEXPECTED', `Jellyfin ${version} es muy viejo para T-Max. Actualiza tu servidor a la 10.9 o más nueva.`);
      const moved = /^(https?:\/\/.+)\/System\/Info\/Public$/i.exec(r.url ?? '');
      return { server: moved ? moved[1]! : base, name: str(j.ServerName) ?? 'Jellyfin', version };
    } catch (e) {
      if (e instanceof AppError && e.code === 'PROVIDER_UNEXPECTED' && /muy viejo/.test(e.detail ?? '')) throw e;
      last = e;
    }
  }
  if (answered) throw new AppError('PROVIDER_UNEXPECTED', 'Jellyfin no contestó en esa dirección: hay otra cosa ahí. Revisa la dirección y el puerto (normalmente 8096).');
  throw last instanceof AppError ? last : new AppError('NET_OFFLINE', 'No se pudo conectar con el servidor.');
}

/** Entra con usuario y contraseña. Devuelve el permiso; la contraseña no se guarda. */
export async function jellyfinSignIn(send: JellyfinSend, input: string, user: string, password: string, device: JellyfinDevice): Promise<JellyfinSession> {
  const at = await findJellyfin(send, input);
  const r = await send({
    method: 'POST', url: `${at.server}/Users/AuthenticateByName`, timeoutMs: 20000,
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', Authorization: jellyfinAuth(device) },
    body: JSON.stringify({ Username: user, Pw: password }),
  });
  if (r.status === 401) throw new AppError('AUTH_INVALID', 'Jellyfin no aceptó el usuario o la contraseña.', 401);
  if (r.status === 403) throw new AppError('AUTH_INVALID', 'Jellyfin no deja entrar a este usuario desde este aparato. Revisa sus permisos en el servidor.', 403);
  if (r.status < 200 || r.status >= 300) throw httpError(r.status, `Jellyfin contestó con un error (${r.status}) al iniciar sesión.`);
  const j = obj(parse(r.text));
  const u = obj(j.User);
  const token = str(j.AccessToken);
  const userId = str(u.Id);
  if (!token || !userId) throw new AppError('PROVIDER_UNEXPECTED', 'Jellyfin no dio permiso para entrar.');
  return { server: at.server, serverName: at.name, userId, userName: str(u.Name) ?? user, token };
}

const label = (n: number) => (n === 0 ? 'Especiales' : `Temporada ${n}`);

/** Nombre corto de una versión: el que tenga en el servidor o, si no dice nada, su calidad. */
function versionLabel(m: Json, title: string): string {
  const v = arr(m.MediaStreams).find((s) => s.Type === 'Video');
  const w = num(v?.Width) ?? 0;
  const h = num(v?.Height) ?? 0;
  const q = w >= 3200 || h >= 1800 ? '4K' : w >= 1800 || h >= 1000 ? '1080p' : w >= 1200 || h >= 700 ? '720p' : h ? `${h}p` : '';
  const range = str(v?.VideoRange);
  const auto = [q, range && range !== 'SDR' && range !== 'Unknown' ? range : ''].filter((x) => x).join(' ');
  const name = str(m.Name);
  if (!name || name === title) return auto || name || 'Versión';
  return auto && !name.toLowerCase().includes(q.toLowerCase()) ? `${name} · ${auto}` : name;
}

const SUB_FORMAT: Record<string, string> = { subrip: 'srt', srt: 'srt', mov_text: 'srt', text: 'srt', ass: 'ass', ssa: 'ass', webvtt: 'vtt', vtt: 'vtt' };

export class JellyfinClient {
  private readonly send: JellyfinSend;
  private readonly s: { server: string; userId: string; token: string };
  private readonly device: JellyfinDevice;

  constructor(send: JellyfinSend, session: { server: string; userId: string; token: string }, device: JellyfinDevice) {
    this.send = send;
    this.s = { ...session, server: session.server.replace(/\/+$/, '') };
    this.device = device;
  }

  private async call(method: JellyfinRequest['method'], path: string, body?: unknown, timeoutMs = 30000): Promise<unknown> {
    const r = await this.send({
      method, url: this.s.server + path, timeoutMs,
      headers: { Accept: 'application/json', Authorization: jellyfinAuth(this.device, this.s.token), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (r.status === 401) throw new AppError('AUTH_EXPIRED', 'Jellyfin ya no acepta esta sesión. Edita la lista y vuelve a escribir tu contraseña.', 401);
    if (r.status === 403) throw new AppError('AUTH_INVALID', 'Jellyfin no le da permiso a tu usuario para eso.', 403);
    if (r.status === 404) throw new AppError('HTTP_4XX', 'Jellyfin ya no tiene ese título. Actualiza la lista.', 404);
    if (r.status < 200 || r.status >= 300) throw httpError(r.status, `Jellyfin contestó con un error (${r.status}).`);
    return parse(r.text);
  }

  private image(id: string, kind: 'Primary' | 'Backdrop/0', tag: string | null, width: number): string | null {
    return tag ? `${this.s.server}/Items/${enc(id)}/Images/${kind}?maxWidth=${width}&quality=90&tag=${enc(tag)}` : null;
  }
  private poster(it: Json): string | null {
    return this.image(str(it.Id) ?? '', 'Primary', str(obj(it.ImageTags).Primary), 400);
  }

  /** Confirma que el permiso guardado sigue sirviendo. */
  async check(): Promise<void> {
    await this.call('GET', '/Users/Me', undefined, 15000);
  }

  /** Bibliotecas de video. La música, los libros, las fotos y los canales en vivo no entran. */
  async libraries(): Promise<JellyfinLibrary[]> {
    const r = obj(await this.call('GET', `/UserViews?userId=${enc(this.s.userId)}`));
    const out: JellyfinLibrary[] = [];
    for (const v of arr(r.Items)) {
      const id = str(v.Id);
      const t = (str(v.CollectionType) ?? 'mixed').toLowerCase();
      if (!id) continue;
      const movies = ['movies', 'mixed', 'unknown', 'folders', 'homevideos', 'musicvideos'].includes(t);
      const series = ['tvshows', 'mixed', 'unknown', 'folders'].includes(t);
      if (movies || series) out.push({ category: { id, name: str(v.Name) ?? 'Biblioteca' }, movies, series });
    }
    return out;
  }

  /** Todo lo de una biblioteca, por partes. */
  async items(lib: JellyfinLibrary, kind: 'movie' | 'series', onCount?: (n: number, total: number) => void): Promise<{ movies: VodMovie[]; series: SeriesSummary[]; states: JellyfinState[] }> {
    const movies: VodMovie[] = [];
    const series: SeriesSummary[] = [];
    const states: JellyfinState[] = [];
    const types = kind === 'series' ? 'Series' : 'Movie,Video,MusicVideo';
    for (let from = 0; ; ) {
      const r = obj(await this.call('GET', `/Items?userId=${enc(this.s.userId)}&parentId=${enc(lib.category.id)}&recursive=true&includeItemTypes=${types}`
        + `&collapseBoxSetItems=false&fields=ProviderIds,DateCreated&enableImageTypes=Primary&imageTypeLimit=1&sortBy=SortName&sortOrder=Ascending&startIndex=${from}&limit=${PAGE}`, undefined, 120000));
      const list = arr(r.Items);
      for (const it of list) {
        const id = str(it.Id);
        if (!id) continue;
        const rating = num(it.CommunityRating);
        const added = Math.floor(when(it.DateCreated) / 1000) || null;
        const base = {
          sourceItemId: id, title: str(it.Name) ?? 'Sin título', poster: this.poster(it), categoryId: lib.category.id, rating: rating === null ? null : String(rating),
          year: num(it.ProductionYear), tmdbId: str(obj(it.ProviderIds).Tmdb), added,
        };
        if (kind === 'series') series.push({ ...base, synopsis: null, genres: [] });
        else movies.push({ ...base, containerExtension: null });
        states.push(this.state(it));
      }
      from += list.length;
      const total = num(r.TotalRecordCount) ?? from;
      onCount?.(from, total);
      if (!list.length || from >= total) return { movies, series, states };
    }
  }

  private state(it: Json): JellyfinState {
    const u = obj(it.UserData);
    const type = str(it.Type);
    const s: JellyfinState = {
      id: str(it.Id) ?? '', kind: type === 'Series' ? 'series' : type === 'Episode' ? 'episode' : 'movie', title: str(it.Name) ?? '',
      positionSec: secs(u.PlaybackPositionTicks), durationSec: secs(it.RunTimeTicks), played: u.Played === true, favorite: u.IsFavorite === true, at: when(u.LastPlayedDate),
    };
    if (s.kind === 'episode') {
      s.seriesId = str(it.SeriesId) ?? undefined;
      s.seriesTitle = str(it.SeriesName) ?? undefined;
      s.season = num(it.ParentIndexNumber) ?? undefined;
      s.episode = num(it.IndexNumber) ?? undefined;
    }
    return s;
  }

  /** Lo que está a medias y lo último que se terminó: para "Continuar viendo". */
  async recent(): Promise<JellyfinState[]> {
    const u = enc(this.s.userId);
    const [half, done] = await Promise.all([
      this.call('GET', `/UserItems/Resume?userId=${u}&limit=60&mediaTypes=Video&enableImages=false`),
      this.call('GET', `/Items?userId=${u}&recursive=true&includeItemTypes=Movie,Episode&isPlayed=true&sortBy=DatePlayed&sortOrder=Descending&limit=100&enableImages=false&enableTotalRecordCount=false&collapseBoxSetItems=false`),
    ]);
    const out = new Map<string, JellyfinState>();
    for (const it of [...arr(obj(half).Items), ...arr(obj(done).Items)]) {
      const s = this.state(it);
      if (s.id && !out.has(s.id)) out.set(s.id, s);
    }
    return [...out.values()];
  }

  /** Lo que el servidor recuerda de títulos concretos. */
  async states(ids: string[]): Promise<JellyfinState[]> {
    const out: JellyfinState[] = [];
    for (let i = 0; i < ids.length; i += 80) {
      const r = obj(await this.call('GET', `/Items?userId=${enc(this.s.userId)}&ids=${ids.slice(i, i + 80).map(enc).join(',')}&enableImages=false&enableTotalRecordCount=false`));
      for (const it of arr(r.Items)) out.push(this.state(it));
    }
    return out;
  }

  private item(id: string): Promise<Json> {
    return this.call('GET', `/Items/${enc(id)}?userId=${enc(this.s.userId)}`).then(obj);
  }

  async movie(id: string): Promise<{ detail: VodMovieDetail; state: JellyfinState }> {
    const it = await this.item(id);
    const people = arr(it.People);
    const names = (type: string) => people.filter((p) => p.Type === type).map((p) => str(p.Name)).filter((n): n is string => !!n);
    const title = str(it.Name) ?? '';
    const sources = arr(it.MediaSources).filter((m) => str(m.Id));
    const rating = num(it.CommunityRating);
    const tags = Array.isArray(it.BackdropImageTags) ? it.BackdropImageTags : [];
    return {
      state: this.state(it),
      detail: {
        sourceItemId: id, title, poster: this.poster(it), categoryId: null, rating: rating === null ? null : String(rating), year: num(it.ProductionYear), containerExtension: null,
        tmdbId: str(obj(it.ProviderIds).Tmdb), synopsis: str(it.Overview), durationSec: Math.round(secs(it.RunTimeTicks)) || null,
        genres: Array.isArray(it.Genres) ? it.Genres.filter((g): g is string => typeof g === 'string') : [], cast: names('Actor').slice(0, 12), director: names('Director').join(', ') || null,
        backdrop: this.image(id, 'Backdrop/0', str(tags[0]), 1280),
        ...(sources.length > 1 ? { versions: sources.map((m) => ({ id: str(m.Id)!, label: versionLabel(m, title) })) } : {}),
      },
    };
  }

  async series(id: string): Promise<{ detail: SeriesDetail; states: JellyfinState[] }> {
    const u = enc(this.s.userId);
    const [it, seasons, eps] = await Promise.all([
      this.item(id),
      this.call('GET', `/Shows/${enc(id)}/Seasons?userId=${u}&enableImages=false`).then((r) => arr(obj(r).Items)),
      this.call('GET', `/Shows/${enc(id)}/Episodes?userId=${u}&fields=Overview&enableImages=false`, undefined, 60000).then((r) => arr(obj(r).Items)),
    ]);
    const names = new Map<number, string>();
    for (const s of seasons) {
      const n = num(s.IndexNumber);
      const name = str(s.Name);
      if (n !== null && name && !names.has(n)) names.set(n, n === 0 || /^(season|temporada) \d+$/i.test(name) ? label(n) : name);
    }
    const episodes: Episode[] = [];
    const states: JellyfinState[] = [];
    const last = new Map<number, number>();
    for (const e of eps) {
      const eid = str(e.Id);
      if (!eid || e.LocationType === 'Virtual') continue; // los que el servidor sabe que existen, pero no tiene
      const season = num(e.ParentIndexNumber) ?? 1;
      const n = num(e.IndexNumber) ?? (last.get(season) ?? 0) + 1;
      last.set(season, n);
      episodes.push({ sourceItemId: eid, season, episode: n, title: str(e.Name) ?? `Episodio ${n}`, durationSec: Math.round(secs(e.RunTimeTicks)) || null, containerExtension: null, synopsis: str(e.Overview) });
      states.push({ ...this.state(e), seriesId: id, seriesTitle: str(it.Name) ?? '', season, episode: n });
    }
    const rating = num(it.CommunityRating);
    return {
      states: [this.state(it), ...states],
      detail: {
        summary: {
          sourceItemId: id, title: str(it.Name) ?? '', poster: this.poster(it), categoryId: null, synopsis: str(it.Overview),
          genres: Array.isArray(it.Genres) ? it.Genres.filter((g): g is string => typeof g === 'string') : [], rating: rating === null ? null : String(rating), year: num(it.ProductionYear), tmdbId: str(obj(it.ProviderIds).Tmdb),
        },
        seasons: [...new Set(episodes.map((e) => e.season))].sort((a, b) => a - b).map((n) => ({ number: n, name: names.get(n) ?? label(n), episodeCount: episodes.filter((e) => e.season === n).length })),
        episodes,
      },
    };
  }

  /**
   * De dónde se reproduce: el archivo original tal como está o, si la persona puso un límite y el archivo lo pasa
   * (o es un disco que no se puede mandar tal cual), una copia que el servidor va convirtiendo.
   */
  async playback(id: string, opts: { version?: string | null; maxMbps?: number } = {}): Promise<{ url: string; headers: Record<string, string>; subs: JellyfinSubtitle[]; converted: boolean }> {
    // Sin comas a propósito: hay reproductores que parten las cabeceras por comas. El resto lo sabe el servidor por el permiso.
    const headers = { Authorization: `MediaBrowser Token="${enc(this.s.token)}"` };
    const max = opts.maxMbps && opts.maxMbps > 0 ? Math.round(opts.maxMbps * 1_000_000) : 0;
    const pick = (list: Json[]): Json | undefined => list.find((m) => !!opts.version && m.Id === opts.version) ?? list.find((m) => m.Id === id) ?? list[0];
    let m = pick(arr((await this.item(id)).MediaSources));
    if (!m) throw new AppError('PROVIDER_UNEXPECTED', 'Jellyfin no tiene el archivo de este título.');
    const mid = str(m.Id) ?? id;
    let path = `/Videos/${enc(id)}/stream?static=true&mediaSourceId=${enc(mid)}`;
    let converted = false;
    const disc = ['Dvd', 'BluRay'].includes(str(m.VideoType) ?? '');
    if (disc || (max && (num(m.Bitrate) ?? Infinity) > max)) {
      const rate = max || 120_000_000;
      const r = obj(await this.call('POST', `/Items/${enc(id)}/PlaybackInfo?userId=${enc(this.s.userId)}`, {
        UserId: this.s.userId, MediaSourceId: mid, MaxStreamingBitrate: rate, StartTimeTicks: 0, EnableDirectPlay: !disc, EnableDirectStream: !disc, EnableTranscoding: true, AutoOpenLiveStream: false,
        DeviceProfile: {
          Name: 'T-Max', MaxStreamingBitrate: rate, MaxStaticBitrate: rate, DirectPlayProfiles: [{ Type: 'Video' }],
          TranscodingProfiles: [{ Type: 'Video', Context: 'Streaming', Protocol: 'hls', Container: 'ts', VideoCodec: 'h264', AudioCodec: 'aac,ac3,mp3', MaxAudioChannels: '6' }],
          CodecProfiles: [], ContainerProfiles: [], SubtitleProfiles: ['srt', 'subrip', 'ass', 'ssa', 'vtt'].map((Format) => ({ Format, Method: 'External' })),
        },
      }, 60000));
      const got = pick(arr(r.MediaSources).filter((x) => x.Id === mid)) ?? pick(arr(r.MediaSources));
      const conv = str(got?.TranscodingUrl);
      if (got && conv && (disc || got.SupportsDirectPlay !== true)) {
        m = got;
        path = conv.startsWith('/') ? conv : `/${conv}`;
        converted = true;
      } else if (disc) throw new AppError('PROVIDER_UNEXPECTED', 'Jellyfin no pudo preparar este disco para verlo.');
    }
    const subs: JellyfinSubtitle[] = [];
    for (const s of arr(m.MediaStreams)) {
      const f = SUB_FORMAT[(str(s.Codec) ?? '').toLowerCase()];
      const i = num(s.Index);
      // Los que van dentro del archivo ya los ve el reproductor; en la copia convertida no vienen, así que se piden aparte.
      if (s.Type !== 'Subtitle' || !f || i === null || !(s.IsExternal === true || converted)) continue;
      subs.push({ url: `${this.s.server}/Videos/${enc(id)}/${enc(mid)}/Subtitles/${i}/Stream.${f}`, lang: str(s.Language), label: str(s.DisplayTitle) ?? str(s.Title) });
    }
    return { url: this.s.server + path, headers, subs, converted };
  }

  /** Intro, resumen y créditos, si el servidor los tiene marcados (Jellyfin 10.10 en adelante). */
  async segments(id: string): Promise<JellyfinSegment[]> {
    const kinds: Record<string, JellyfinSegment['kind']> = { Intro: 'intro', Recap: 'recap', Outro: 'credits' };
    const out: JellyfinSegment[] = [];
    for (const s of arr(obj(await this.call('GET', `/MediaSegments/${enc(id)}`, undefined, 8000)).Items)) {
      const kind = kinds[str(s.Type) ?? ''];
      const start = secs(s.StartTicks);
      const end = secs(s.EndTicks);
      if (kind && end > start + 2) out.push({ kind, start, end });
    }
    return out.sort((a, b) => a.start - b.start);
  }

  // ---------- Lo que se le avisa al servidor (solo si la persona lo encendió) ----------

  async setFavorite(id: string, on: boolean): Promise<void> {
    await this.call(on ? 'POST' : 'DELETE', `/UserFavoriteItems/${enc(id)}?userId=${enc(this.s.userId)}`);
  }
  async setPlayed(id: string, on: boolean, at: number): Promise<void> {
    await this.call(on ? 'POST' : 'DELETE', `/UserPlayedItems/${enc(id)}?userId=${enc(this.s.userId)}${on ? `&datePlayed=${enc(new Date(at).toISOString())}` : ''}`);
  }
  /** Dónde se quedó. Si ya estaba vista y se empezó otra vez, deja de contar como vista (así lo hace Jellyfin). */
  async setPosition(id: string, positionSec: number, at: number): Promise<void> {
    await this.call('POST', `/UserItems/${enc(id)}/UserData?userId=${enc(this.s.userId)}`, positionSec > 0
      ? { PlaybackPositionTicks: Math.round(positionSec * TICKS), Played: false, LastPlayedDate: new Date(at).toISOString() }
      : { PlaybackPositionTicks: 0 });
  }
}

// ---------- Emparejar lo de aquí con lo del servidor ----------

export interface LocalState {
  position: number;
  completed: boolean;
  favorite: boolean;
  /** Cuándo cambió aquí (ms). 0 = nunca, o la persona lo quitó de "Continuar viendo". */
  updated: number;
}

/**
 * Qué hacer con un título que se vio aquí, en el servidor o en los dos: gana lo más reciente. `lastSync` = la última vez que los
 * dos quedaron iguales (0 = nunca): lo de aquí que no ha cambiado desde entonces ya lo sabe el servidor, así que manda él.
 */
export function mergeJellyfin(local: LocalState | null, server: JellyfinState, lastSync: number): {
  save: { position: number; completed: boolean; updated: number } | null;
  favorite: boolean | null;
  push: { progress: boolean; favorite: boolean };
} {
  const l = local ?? { position: 0, completed: false, favorite: false, updated: 0 };
  const push = { progress: false, favorite: false };
  let favorite: boolean | null = null;
  if (l.favorite !== server.favorite) {
    if (l.favorite && lastSync === 0) push.favorite = true;
    else favorite = server.favorite;
  }
  let save: { position: number; completed: boolean; updated: number } | null = null;
  if (server.kind !== 'series') {
    const done = server.played && server.positionSec <= 0;
    const here = l.completed || l.position > 0;
    const there = done || server.positionSec > 0;
    const same = l.completed === done && (done || Math.abs(l.position - server.positionSec) < 15);
    if (!same) {
      const serverWins = !here || server.at > l.updated || (lastSync > 0 && l.updated <= lastSync);
      if (!serverWins) push.progress = true;
      else if (there || here) save = { position: done ? server.durationSec : server.positionSec, completed: done, updated: there ? server.at || l.updated : 0 };
    }
  }
  return { save, favorite, push };
}
