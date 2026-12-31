// Películas y series: lecturas del catálogo local, fichas del proveedor y avance del usuario.
import { XtreamClient, type SeriesDetail, type VodMovieDetail } from '@tmax/core';

import { fetchHttp } from '../platform/http';
import { getDb } from './db';
import { freshJellyfin, jellyfinMovie, jellyfinNote, jellyfinSeries } from './jellyfin';
import { getSecrets, listSources, sourceSettings, type Source } from './sources';
import { isCompleted, type VodItemRow, type VodKind } from './vod-mapping';

export const VOD_ALL = '__all';
export const VOD_FAV = '__fav';

export interface VodCategory {
  id: string;
  name: string;
  count: number;
}

export interface VodItem extends VodItemRow {
  favorite: boolean;
  position: number;
  duration: number;
  completed: boolean;
}

export interface UserVod {
  key: string;
  kind: 'movie' | 'episode' | 'series';
  position: number;
  duration: number;
  completed: boolean;
  favorite: boolean;
  updated: number;
  parent_key: string | null;
  title: string | null;
  subtitle: string | null;
  poster: string | null;
  extra: string | null;
}

type UserVodDb = Omit<UserVod, 'completed' | 'favorite'> & { completed: number; favorite: number };
const fromUser = (r: UserVodDb): UserVod => ({ ...r, completed: !!r.completed, favorite: !!r.favorite });

/** Fuentes activas que tienen películas o series de este tipo. */
export async function vodSources(kind: VodKind): Promise<Source[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<{ source_id: string }>('SELECT DISTINCT source_id FROM vod_items WHERE kind = ?', [kind]);
  const ids = new Set(rows.map((r) => r.source_id));
  return (await listSources()).filter((s) => s.enabled && ids.has(s.id));
}

const ITEM_SELECT = `SELECT v.*, COALESCE(u.favorite, 0) AS favorite, COALESCE(u.position, 0) AS position,
  COALESCE(u.duration, 0) AS duration, COALESCE(u.completed, 0) AS completed
  FROM vod_items v JOIN sources s ON s.id = v.source_id AND s.enabled = 1
  LEFT JOIN user_vod u ON u.key = v.key`;

type ItemDb = VodItemRow & { favorite: number; position: number; duration: number; completed: number };
const fromItem = (r: ItemDb): VodItem => ({ ...r, favorite: !!r.favorite, completed: !!r.completed });

export async function listVodCategories(kind: VodKind, sourceId: string | null): Promise<VodCategory[]> {
  const db = await getDb();
  const p: (string | number)[] = [kind];
  const rows = await db.getAllAsync<VodCategory>(
    `SELECT c.id, c.name, COUNT(v.key) AS count
       FROM vod_categories c JOIN sources s ON s.id = c.source_id AND s.enabled = 1
       LEFT JOIN vod_items v ON v.category_id = c.id
      WHERE c.kind = ?${sourceId ? ' AND c.source_id = ?' : ''}
      GROUP BY c.id HAVING count > 0 ORDER BY s.sort, c.sort`,
    sourceId ? [...p, sourceId] : p,
  );
  return rows;
}

export async function listVodItems(kind: VodKind, sourceId: string | null, categoryId: string, limit: number, offset: number): Promise<VodItem[]> {
  const db = await getDb();
  const where: string[] = ['v.kind = ?'];
  const p: (string | number)[] = [kind];
  if (sourceId) {
    where.push('v.source_id = ?');
    p.push(sourceId);
  }
  if (categoryId === VOD_FAV) where.push('u.favorite = 1');
  else if (categoryId !== VOD_ALL) {
    where.push('v.category_id = ?');
    p.push(categoryId);
  }
  const rows = await db.getAllAsync<ItemDb>(`${ITEM_SELECT} WHERE ${where.join(' AND ')} ORDER BY s.sort, v.sort LIMIT ? OFFSET ?`, [...p, limit, offset]);
  return rows.map(fromItem);
}

export async function searchVod(kind: VodKind, sourceId: string | null, q: string): Promise<VodItem[]> {
  const db = await getDb();
  const like = `%${q.trim().replace(/[%_\\]/g, '\\$&')}%`;
  const rows = await db.getAllAsync<ItemDb>(
    `${ITEM_SELECT} WHERE v.kind = ?${sourceId ? ' AND v.source_id = ?' : ''} AND v.title LIKE ? ESCAPE '\\' ORDER BY v.title LIMIT 300`,
    sourceId ? [kind, sourceId, like] : [kind, like],
  );
  return rows.map(fromItem);
}

export async function getVodItem(key: string): Promise<VodItem | null> {
  const db = await getDb();
  const r = await db.getFirstAsync<ItemDb>(`${ITEM_SELECT} WHERE v.key = ?`, [key]);
  return r ? fromItem(r) : null;
}

/** Varios títulos por su clave, en el mismo orden (los que ya no existan se omiten). */
export async function getVodItems(keys: string[]): Promise<VodItem[]> {
  if (keys.length === 0) return [];
  const db = await getDb();
  const rows = await db.getAllAsync<ItemDb>(`${ITEM_SELECT} WHERE v.key IN (${keys.map(() => '?').join(',')})`, keys);
  const by = new Map(rows.map((r) => [r.key, fromItem(r)]));
  return keys.map((k) => by.get(k)).filter((x): x is VodItem => !!x);
}

/** Filas del inicio: lo más reciente que agregó el proveedor o lo mejor calificado. */
export async function vodRow(kind: VodKind, order: 'added' | 'rating', limit = 30): Promise<VodItem[]> {
  const db = await getDb();
  const where = order === 'added' ? 'v.added IS NOT NULL' : "v.rating IS NOT NULL AND CAST(v.rating AS REAL) > 0";
  const by = order === 'added' ? 'v.added DESC' : 'CAST(v.rating AS REAL) DESC, v.year DESC';
  const rows = await db.getAllAsync<ItemDb>(`${ITEM_SELECT} WHERE v.kind = ? AND ${where} ORDER BY ${by} LIMIT ?`, [kind, limit]);
  return rows.map(fromItem);
}

/**
 * "Recomendadas para ti", calculado SOLO en el equipo: los grupos de lo que más ha visto este perfil y, dentro
 * de ellos, lo mejor calificado que todavía no ha empezado. No se manda nada a ningún servicio.
 */
export async function localRecommendations(kind: VodKind, limit = 20): Promise<VodItem[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<ItemDb>(
    `WITH seen AS (
       SELECT DISTINCT COALESCE(x.parent_key, x.key) AS k FROM user_vod x WHERE x.position > 0 OR x.completed = 1
     ), top AS (
       SELECT w.category_id AS c, COUNT(*) AS n FROM vod_items w JOIN seen ON seen.k = w.key
       WHERE w.kind = ? AND w.category_id IS NOT NULL GROUP BY w.category_id ORDER BY n DESC LIMIT 4
     )
     ${ITEM_SELECT}
     WHERE v.kind = ? AND v.category_id IN (SELECT c FROM top) AND v.key NOT IN (SELECT k FROM seen)
     ORDER BY CAST(COALESCE(v.rating, '0') AS REAL) DESC, v.added DESC LIMIT ?`,
    [kind, kind, limit],
  );
  return rows.map(fromItem);
}

/**
 * "Continuar viendo": películas a medias y, de cada serie, el último episodio tocado
 * (terminado o no; la ficha de la serie decide si ofrece ese o el siguiente).
 */
export async function continueWatching(kind: VodKind, sourceId: string | null, max = 20): Promise<UserVod[]> {
  const db = await getDb();
  const sources = await listSources();
  await freshJellyfin(sourceId ? sources.filter((s) => s.id === sourceId) : sources).catch(() => {});
  const prefix = sourceId ? `${sourceId.replace(/[%_\\]/g, '\\$&')}:%` : '%';
  const rows = await db.getAllAsync<UserVodDb>(
    `SELECT u.* FROM user_vod u
      WHERE u.kind = ? AND u.updated > 0 AND u.key LIKE ? ESCAPE '\\'
      ORDER BY u.updated DESC LIMIT 200`,
    [kind === 'movie' ? 'movie' : 'episode', prefix],
  );
  const enabled = new Set(sources.filter((s) => s.enabled).map((s) => s.id));
  const out: UserVod[] = [];
  const seen = new Set<string>();
  for (const r of rows.map(fromUser)) {
    if (!enabled.has(r.key.split(':')[0]!)) continue;
    if (kind === 'movie') {
      if (r.completed || r.position < 30) continue;
    } else {
      const parent = r.parent_key ?? r.key;
      if (seen.has(parent)) continue;
      seen.add(parent);
    }
    out.push(r);
    if (out.length >= max) break;
  }
  return out;
}

export async function userVodFor(keys: string[]): Promise<Map<string, UserVod>> {
  const out = new Map<string, UserVod>();
  if (keys.length === 0) return out;
  const db = await getDb();
  for (let i = 0; i < keys.length; i += 500) {
    const part = keys.slice(i, i + 500);
    const rows = await db.getAllAsync<UserVodDb>(`SELECT * FROM user_vod WHERE key IN (${part.map(() => '?').join(',')})`, part);
    for (const r of rows) out.set(r.key, fromUser(r));
  }
  return out;
}

export interface ProgressInput {
  key: string;
  kind: 'movie' | 'episode';
  position: number;
  duration: number;
  parentKey?: string | null;
  title: string;
  subtitle?: string | null;
  poster?: string | null;
  /** JSON con lo necesario para reanudar sin abrir la ficha (id, extensión, temporada…). */
  extra?: string | null;
  /** Forzar "visto" (p. ej. el reproductor llegó al final). */
  ended?: boolean;
}

export async function saveProgress(p: ProgressInput): Promise<void> {
  const db = await getDb();
  const completed = p.ended || isCompleted(p.position, p.duration) ? 1 : 0;
  await db.runAsync(
    `INSERT INTO user_vod (key, kind, position, duration, completed, favorite, updated, parent_key, title, subtitle, poster, extra)
     VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET position = excluded.position, duration = excluded.duration, completed = excluded.completed,
       updated = excluded.updated, parent_key = excluded.parent_key, title = excluded.title, subtitle = excluded.subtitle,
       poster = COALESCE(excluded.poster, user_vod.poster), extra = COALESCE(excluded.extra, user_vod.extra)`,
    [p.key, p.kind, p.position, p.duration, completed, Date.now(), p.parentKey ?? null, p.title, p.subtitle ?? null, p.poster ?? null, p.extra ?? null],
  );
  void jellyfinNote([p.key], completed ? { played: true } : { pos: p.position }).catch(() => {});
}

/** Marcar como visto / no visto a mano. */
export async function setWatched(key: string, kind: 'movie' | 'episode', watched: boolean, info: { title: string; parentKey?: string | null; subtitle?: string | null; poster?: string | null; extra?: string | null }): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `INSERT INTO user_vod (key, kind, position, duration, completed, favorite, updated, parent_key, title, subtitle, poster, extra)
     VALUES (?, ?, 0, 0, ?, 0, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET completed = excluded.completed, position = 0, updated = excluded.updated`,
    [key, kind, watched ? 1 : 0, watched ? Date.now() : 0, info.parentKey ?? null, info.title, info.subtitle ?? null, info.poster ?? null, info.extra ?? null],
  );
  void jellyfinNote([key], { played: watched }).catch(() => {});
}

/** Quitar de "Continuar viendo" sin borrar favoritos. */
export async function forgetProgress(keys: string[]): Promise<void> {
  if (keys.length === 0) return;
  const db = await getDb();
  await db.runAsync(`UPDATE user_vod SET position = 0, updated = 0 WHERE key IN (${keys.map(() => '?').join(',')})`, keys);
  void jellyfinNote(keys, { pos: 0 }).catch(() => {});
}

export async function toggleVodFavorite(item: Pick<VodItemRow, 'key' | 'kind' | 'title' | 'poster'>, on: boolean): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `INSERT INTO user_vod (key, kind, favorite, title, poster) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET favorite = excluded.favorite`,
    [item.key, item.kind, on ? 1 : 0, item.title, item.poster],
  );
  void jellyfinNote([item.key], { fav: on }).catch(() => {});
}

// ---- Fichas y URLs: directo contra el servidor Xtream del usuario ----

async function clientFor(sourceId: string): Promise<XtreamClient> {
  const source = (await listSources()).find((s) => s.id === sourceId);
  if (!source || source.type !== 'xtream') throw new Error('La fuente de este título ya no existe.');
  const secrets = await getSecrets(source.id);
  const ua = sourceSettings(source).userAgent;
  const http = ua ? { get: (req: Parameters<typeof fetchHttp.get>[0]) => fetchHttp.get({ ...req, headers: { 'User-Agent': ua, ...(req.headers ?? {}) } }) } : fetchHttp;
  return new XtreamClient(http, { server: source.config.server ?? '', username: source.config.username ?? '', password: secrets.password ?? '' });
}

// Caché en memoria mientras la app está abierta: abrir la misma ficha dos veces no repite la petición.
const movieCache = new Map<string, VodMovieDetail>();
const seriesCache = new Map<string, { at: number; detail: SeriesDetail }>();

const typeOf = async (sourceId: string) => (await listSources()).find((s) => s.id === sourceId)?.type;

export async function movieDetail(item: Pick<VodItemRow, 'key' | 'source_id' | 'source_item_id'>): Promise<VodMovieDetail> {
  const hit = movieCache.get(item.key);
  if (hit) return hit;
  const type = await typeOf(item.source_id);
  if (type === 'jellyfin') {
    const d = await jellyfinMovie(item.source_id, item.source_item_id);
    movieCache.set(item.key, d);
    return d;
  }
  // Las películas y series de una lista M3U no tienen ficha en un servidor.
  if (type === 'm3u') {
    // Lista M3U: solo hay título, póster y enlace (guardado en `ext`).
    const db = await getDb();
    const row = await db.getFirstAsync<{ title: string; poster: string | null; year: number | null; ext: string | null; category_id: string | null }>(
      'SELECT title, poster, year, ext, category_id FROM vod_items WHERE key = ?', [item.key]);
    const d: VodMovieDetail = {
      sourceItemId: item.source_item_id, title: row?.title ?? '', poster: row?.poster ?? null, categoryId: row?.category_id ?? null,
      rating: null, year: row?.year ?? null, containerExtension: row?.ext ?? null, tmdbId: null,
      synopsis: null, durationSec: null, genres: [], cast: [], director: null, backdrop: null,
    };
    movieCache.set(item.key, d);
    return d;
  }
  const d = await (await clientFor(item.source_id)).vodInfo(item.source_item_id);
  movieCache.set(item.key, d);
  return d;
}

export async function seriesDetail(item: Pick<VodItemRow, 'key' | 'source_id' | 'source_item_id'>): Promise<SeriesDetail> {
  const hit = seriesCache.get(item.key);
  if (hit && Date.now() - hit.at < 30 * 60000) return hit.detail;
  const type = await typeOf(item.source_id);
  if (type === 'jellyfin') {
    const d = await jellyfinSeries(item.source_id, item.source_item_id);
    seriesCache.set(item.key, { at: Date.now(), detail: d });
    return d;
  }
  if (type === 'm3u') {
    // Lista M3U: los episodios se guardaron con la serie al actualizar; el enlace va en `containerExtension`.
    const db = await getDb();
    const row = await db.getFirstAsync<{ title: string; poster: string | null; category_id: string | null; extra: string | null }>(
      'SELECT title, poster, category_id, extra FROM vod_items WHERE key = ?', [item.key]);
    let eps: { id: string; season: number; episode: number; title: string; url: string }[] = [];
    try {
      eps = (JSON.parse(row?.extra ?? '{}') as { m3u?: { episodes?: typeof eps } }).m3u?.episodes ?? [];
    } catch {
      eps = [];
    }
    const seasons = [...new Set(eps.map((e) => e.season))].sort((a, b) => a - b);
    const d: SeriesDetail = {
      summary: { sourceItemId: item.source_item_id, title: row?.title ?? '', poster: row?.poster ?? null, categoryId: row?.category_id ?? null, synopsis: null, genres: [], rating: null, year: null, tmdbId: null },
      seasons: seasons.map((n) => ({ number: n, name: `Temporada ${n}`, episodeCount: eps.filter((e) => e.season === n).length })),
      episodes: eps.map((e) => ({ sourceItemId: e.id, season: e.season, episode: e.episode, title: e.title, durationSec: null, containerExtension: e.url, synopsis: null })),
    };
    seriesCache.set(item.key, { at: Date.now(), detail: d });
    return d;
  }
  const d = await (await clientFor(item.source_id)).seriesInfo(item.source_item_id);
  seriesCache.set(item.key, { at: Date.now(), detail: d });
  return d;
}

export async function movieUrl(sourceId: string, id: string, ext: string | null): Promise<string> {
  return (await clientFor(sourceId)).movieUrl(id, ext);
}

export async function episodeUrl(sourceId: string, id: string, ext: string | null): Promise<string> {
  return (await clientFor(sourceId)).episodeUrl(id, ext);
}

// ---- Lo que el reproductor necesita para reproducir y guardar avance ----

export interface VodPlayItem {
  key: string;
  kind: 'movie' | 'episode';
  sourceId: string;
  streamId: string;
  ext: string | null;
  title: string;
  subtitle?: string | null;
  poster?: string | null;
  parentKey?: string | null;
  durationSec?: number | null;
  /** Archivo en el iPad (grabaciones del DVR) o enlace ya resuelto (programas pasados). */
  localUrl?: string | null;
  /** Cabeceras para ese enlace (p. ej. las del portal Stalker). */
  headers?: Record<string, string> | null;
  /** Número de TMDB (de la película o de la serie) y, en episodios, temporada y episodio: para saltar intro. */
  tmdb?: string | null;
  season?: number | null;
  episode?: number | null;
  /** Título de un plugin: el enlace se le pide al plugin en el momento (id del plugin y del título). */
  plugin?: { id: string; item: string } | null;
}

export interface VodPlayRequest {
  queue: VodPlayItem[];
  index: number;
  /** Segundo desde el que empezar el primer elemento (null = desde el inicio). */
  startAt: number | null;
}

export function playUrl(it: VodPlayItem): Promise<string> {
  if (it.localUrl) return Promise.resolve(it.localUrl);
  // Listas M3U: el enlace completo viene en `ext`.
  if (it.ext && /^https?:\/\//i.test(it.ext)) return Promise.resolve(it.ext);
  return it.kind === 'movie' ? movieUrl(it.sourceId, it.streamId, it.ext) : episodeUrl(it.sourceId, it.streamId, it.ext);
}

/** Quitar una serie entera de "Continuar viendo" (todos sus episodios). */
export async function forgetSeriesProgress(parentKey: string): Promise<void> {
  const db = await getDb();
  await db.runAsync('UPDATE user_vod SET updated = 0 WHERE parent_key = ?', [parentKey]);
}
