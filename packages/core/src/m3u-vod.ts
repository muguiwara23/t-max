// Películas y series dentro de una lista M3U.
// Muchas listas mezclan canales en vivo con películas y episodios. Aquí se separan (por el atributo
// tvg-type, por la ruta /movie/ o /series/ del enlace, o por la extensión del archivo) y los episodios
// se agrupan en series a partir del nombre ("Serie S01E02", "Serie 1x02"). Código puro, sin red.
import type { M3uEntry } from './models.ts';

export type M3uKind = 'live' | 'movie' | 'series';

const VOD_EXT = /\.(mp4|mkv|avi|mov|m4v|wmv|webm|mpe?g|divx|flv)$/i;

function pathOf(url: string): string {
  const noQuery = url.split(/[?#]/)[0] ?? '';
  const m = /^[a-z][a-z0-9+.-]*:\/\/[^/]*(\/.*)?$/i.exec(noQuery);
  return m ? (m[1] ?? '/') : noQuery;
}

/** ¿Canal en vivo, película o episodio de serie? */
export function m3uKind(e: Pick<M3uEntry, 'name' | 'url' | 'attributes'>): M3uKind {
  const type = (e.attributes['tvg-type'] ?? e.attributes['type'] ?? '').toLowerCase();
  if (type === 'live' || type === 'channel') return 'live';
  if (type === 'movie' || type === 'movies' || type === 'vod') return 'movie';
  if (type === 'series' || type === 'serie' || type === 'tvshow') return 'series';
  const path = pathOf(e.url);
  if (/\/series\//i.test(path)) return 'series';
  if (/\/movies?\//i.test(path)) return 'movie';
  if (VOD_EXT.test(path)) return parseEpisode(e.name) ? 'series' : 'movie';
  return 'live';
}

export interface ParsedEpisode {
  show: string;
  season: number;
  episode: number;
}

const SEP = /[\s._\-–—|:]+$/;

/** "La Serie S01 E02", "La.Serie.s1e2", "La Serie 1x02" → { show, season, episode }. */
export function parseEpisode(name: string): ParsedEpisode | null {
  const m = /^(.*?)[\s._\-–—|:(]*\b[Ss](\d{1,2})[\s._-]?[Ee](\d{1,4})\b/.exec(name) ?? /^(.*?)[\s._\-–—|:(]*\b(\d{1,2})x(\d{1,4})\b/.exec(name);
  if (!m) return null;
  const show = (m[1] ?? '').replace(/[._]/g, ' ').replace(SEP, '').replace(/\s+/g, ' ').trim();
  if (!show) return null;
  return { show, season: Number(m[2]), episode: Number(m[3]) };
}

/** Identificador corto y estable (no cambia entre actualizaciones si el texto es el mismo). */
export function stableId(text: string): string {
  let a = 0x811c9dc5;
  let b = 0x01000193 ^ text.length;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193) >>> 0;
    b = Math.imul(b ^ c, 0x5bd1e995) >>> 0;
  }
  return a.toString(36) + b.toString(36);
}

function yearOf(title: string): number | null {
  const m = /[([]((?:19|20)\d{2})[)\]]/.exec(title);
  return m ? Number(m[1]) : null;
}

export interface M3uMovie {
  id: string;
  title: string;
  url: string;
  group: string | null;
  poster: string | null;
  year: number | null;
}

export interface M3uEpisode {
  id: string;
  season: number;
  episode: number;
  title: string;
  url: string;
}

export interface M3uShow {
  id: string;
  title: string;
  group: string | null;
  poster: string | null;
  episodes: M3uEpisode[];
}

export interface M3uSplit {
  live: M3uEntry[];
  movies: M3uMovie[];
  shows: M3uShow[];
}

/** Separa una lista en canales en vivo, películas y series (con sus episodios ordenados). */
export function splitM3u(entries: M3uEntry[]): M3uSplit {
  const live: M3uEntry[] = [];
  const movies: M3uMovie[] = [];
  const shows = new Map<string, M3uShow>();
  const seenMovie = new Set<string>();
  for (const e of entries) {
    const kind = m3uKind(e);
    if (kind === 'live') {
      live.push(e);
      continue;
    }
    const group = e.attributes['group-title']?.trim() || null;
    const poster = e.attributes['tvg-logo']?.trim() || null;
    const title = e.name.trim() || 'Sin título';
    if (kind === 'movie') {
      const id = stableId(e.url);
      if (seenMovie.has(id)) continue;
      seenMovie.add(id);
      movies.push({ id, title, url: e.url, group, poster, year: yearOf(title) });
      continue;
    }
    const ep = parseEpisode(title);
    const showTitle = ep?.show ?? title;
    const showId = stableId(`${group ?? ''}|${showTitle.toLowerCase()}`);
    let show = shows.get(showId);
    if (!show) {
      show = { id: showId, title: showTitle, group, poster, episodes: [] };
      shows.set(showId, show);
    }
    if (!show.poster && poster) show.poster = poster;
    const id = stableId(e.url);
    if (show.episodes.some((x) => x.id === id)) continue;
    show.episodes.push({ id, season: ep?.season ?? 1, episode: ep?.episode ?? show.episodes.length + 1, title, url: e.url });
  }
  for (const s of shows.values()) s.episodes.sort((a, b) => a.season - b.season || a.episode - b.episode);
  return { live, movies, shows: [...shows.values()] };
}
