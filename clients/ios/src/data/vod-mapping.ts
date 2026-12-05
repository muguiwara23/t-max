// Películas y series: conversión pura a filas locales y reglas de avance.
// Sin dependencias de React Native: se prueba en Node (test/vod.test.ts).
import type { Category, Episode, M3uMovie, M3uShow, SeriesSummary, VodMovie } from '@tmax/core';

export type VodKind = 'movie' | 'series';

export interface VodCategoryRow {
  id: string;
  source_id: string;
  kind: VodKind;
  source_category_id: string;
  name: string;
  sort: number;
}

export interface VodItemRow {
  /** `<fuente>:<m|s>:<id del proveedor>`; también es la clave de avance y favoritos. */
  key: string;
  source_id: string;
  kind: VodKind;
  source_item_id: string;
  category_id: string | null;
  title: string;
  poster: string | null;
  rating: string | null;
  year: number | null;
  /** Xtream: extensión del archivo. Listas M3U: el enlace completo de la película. */
  ext: string | null;
  sort: number;
  /** Listas M3U: los episodios de la serie (JSON `{ m3u: { episodes } }`). */
  extra?: string | null;
  /** Id de TMDB si el proveedor lo manda (para cruzar con las tendencias). */
  tmdb?: string | null;
  /** Cuándo la agregó el proveedor (segundos desde 1970). */
  added?: number | null;
}

export const movieKey = (sourceId: string, id: string) => `${sourceId}:m:${id}`;
export const seriesKey = (sourceId: string, id: string) => `${sourceId}:s:${id}`;
export const episodeKey = (sourceId: string, id: string) => `${sourceId}:e:${id}`;

function cats(sourceId: string, kind: VodKind, list: Category[]): VodCategoryRow[] {
  const p = kind === 'movie' ? 'm' : 's';
  return list.map((c, i) => ({ id: `${sourceId}:${p}c:${c.id}`, source_id: sourceId, kind, source_category_id: c.id, name: c.name, sort: i }));
}

export function mapVod(
  sourceId: string,
  movieCats: Category[],
  movies: VodMovie[],
  seriesCats: Category[],
  series: SeriesSummary[],
): { categories: VodCategoryRow[]; items: VodItemRow[] } {
  const categories = [...cats(sourceId, 'movie', movieCats), ...cats(sourceId, 'series', seriesCats)];
  const items: VodItemRow[] = [];
  const seen = new Set<string>();
  movies.forEach((m, i) => {
    const key = movieKey(sourceId, m.sourceItemId);
    if (seen.has(key)) return;
    seen.add(key);
    items.push({
      key, source_id: sourceId, kind: 'movie', source_item_id: m.sourceItemId,
      category_id: m.categoryId ? `${sourceId}:mc:${m.categoryId}` : null,
      title: m.title, poster: m.poster, rating: cleanRating(m.rating), year: m.year, ext: m.containerExtension, sort: i,
      tmdb: m.tmdbId, added: m.added ?? null,
    });
  });
  series.forEach((s, i) => {
    const key = seriesKey(sourceId, s.sourceItemId);
    if (seen.has(key)) return;
    seen.add(key);
    items.push({
      key, source_id: sourceId, kind: 'series', source_item_id: s.sourceItemId,
      category_id: s.categoryId ? `${sourceId}:sc:${s.categoryId}` : null,
      title: s.title, poster: s.poster, rating: cleanRating(s.rating), year: s.year, ext: null, sort: i,
      tmdb: s.tmdbId, added: s.added ?? null,
    });
  });
  return { categories, items };
}

/** "0", "", "N/A" no son calificaciones. */
/**
 * Películas y series que venían dentro de una lista M3U. Las categorías son sus `group-title`.
 * La película guarda su enlace en `ext`; la serie guarda sus episodios en `extra`.
 */
export function mapM3uVod(sourceId: string, movies: M3uMovie[], shows: M3uShow[]): { categories: VodCategoryRow[]; items: VodItemRow[] } {
  const categories: VodCategoryRow[] = [];
  const catOf = (kind: VodKind, group: string | null): string | null => {
    if (!group) return null;
    const p = kind === 'movie' ? 'm' : 's';
    const id = `${sourceId}:${p}c:${group}`;
    if (!categories.some((c) => c.id === id)) categories.push({ id, source_id: sourceId, kind, source_category_id: group, name: group, sort: categories.length });
    return id;
  };
  const items: VodItemRow[] = [];
  movies.forEach((m, i) => {
    items.push({
      key: movieKey(sourceId, m.id), source_id: sourceId, kind: 'movie', source_item_id: m.id, category_id: catOf('movie', m.group),
      title: m.title, poster: m.poster, rating: null, year: m.year, ext: m.url, sort: i, extra: null,
    });
  });
  shows.forEach((s, i) => {
    items.push({
      key: seriesKey(sourceId, s.id), source_id: sourceId, kind: 'series', source_item_id: s.id, category_id: catOf('series', s.group),
      title: s.title, poster: s.poster, rating: null, year: null, ext: null, sort: i,
      extra: JSON.stringify({ m3u: { episodes: s.episodes } }),
    });
  });
  return { categories, items };
}

export function cleanRating(r: string | null): string | null {
  if (!r) return null;
  const n = Number.parseFloat(r.replace(',', '.'));
  if (!Number.isFinite(n) || n <= 0) return null;
  return (Math.round(n * 10) / 10).toString();
}

/** Visto si pasó el 95 % o quedan menos de 2 minutos de algo largo. */
export function isCompleted(position: number, duration: number): boolean {
  if (!(duration > 0)) return false;
  return position / duration >= 0.95 || (duration > 600 && duration - position < 120);
}

/** Posición desde la que conviene continuar (null = empezar desde el inicio). */
export function resumeFrom(position: number | null | undefined, duration: number | null | undefined): number | null {
  if (!position || position < 30) return null;
  if (duration && isCompleted(position, duration)) return null;
  return Math.max(0, position - 5);
}

/** 1:05:09 / 4:07 */
export function clock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

/** "1 h 52 min" / "48 min" */
export function humanDuration(sec: number | null | undefined): string | null {
  if (!sec || sec <= 0) return null;
  const min = Math.round(sec / 60);
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}

export const episodeLabel = (e: Pick<Episode, 'season' | 'episode'>) => `T${e.season} · E${e.episode}`;

/** Episodios en orden de reproducción (temporada, episodio). */
export function orderEpisodes<T extends Pick<Episode, 'season' | 'episode'>>(eps: T[]): T[] {
  return [...eps].sort((a, b) => a.season - b.season || a.episode - b.episode);
}

export interface EpisodeProgress {
  position: number;
  duration: number;
  completed: boolean;
  updated: number;
}

/**
 * Qué episodio ofrecer en "Continuar": el último que se vio si quedó a medias;
 * si se terminó, el siguiente; si no hay avance, el primero.
 */
export function continueEpisode<T extends Pick<Episode, 'season' | 'episode' | 'sourceItemId'>>(
  eps: T[],
  progress: (e: T) => EpisodeProgress | undefined,
): { episode: T; resume: boolean } | null {
  const ordered = orderEpisodes(eps);
  if (ordered.length === 0) return null;
  let last: { i: number; p: EpisodeProgress } | null = null;
  ordered.forEach((e, i) => {
    const p = progress(e);
    if (p && (!last || p.updated > last.p.updated)) last = { i, p };
  });
  if (!last) return { episode: ordered[0]!, resume: false };
  const { i, p } = last as { i: number; p: EpisodeProgress };
  if (!p.completed && resumeFrom(p.position, p.duration) !== null) return { episode: ordered[i]!, resume: true };
  const next = ordered[i + 1];
  return next ? { episode: next, resume: false } : { episode: ordered[i]!, resume: false };
}
