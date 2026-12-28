import { tmdbQuery } from '../plugins/metadata';
// Fichas y tendencias para el inicio de Películas/Series (el "Top 10 de la semana" y los fondos grandes).
// Cada equipo pregunta directo al servicio elegido (sin servidor de T-Max). Solo se piden LISTAS de
// tendencias: nunca se manda qué ve la persona ni qué hay en su lista.
//   · Cinemeta (de fábrica): catálogo público de metadatos, sin llave. Datos en inglés.
//   · TMDB: con la llave gratuita de la persona (se guarda solo en el equipo). Datos en español.
//     "This product uses the TMDB API but is not endorsed or certified by TMDB."
//   · Mi servidor: un servidor de metadatos propio con el mismo formato que Cinemeta (manifest.json + catalog), por su dirección.
import { getDb, getSetting, setSetting } from './db';
import { addonBase, type CatalogRef, type MetaItem } from './meta-match';
import type { VodKind } from './vod-mapping';

export { addonBase, matchTrending, normTitle, type CatalogRef, type MetaItem } from './meta-match';

export type MetaSource = 'cinemeta' | 'tmdb' | 'addon';
export const META_LABEL: Record<MetaSource, string> = { cinemeta: 'Cinemeta (sin llave)', tmdb: 'TMDB (tu llave)', addon: 'Mi servidor' };

export interface MetaPrefs {
  source: MetaSource;
  tmdbKey: string;
  addonUrl: string;
}


const CINEMETA = 'https://v3-cinemeta.strem.io';
const TMDB = 'https://api.themoviedb.org/3';
const TMDB_IMG = 'https://image.tmdb.org/t/p';
const CACHE_MS = 12 * 3600_000;

export async function getMetaPrefs(): Promise<MetaPrefs> {
  const [s, k, u] = await Promise.all([getSetting('metaSource'), getSetting('metaTmdbKey'), getSetting('metaAddonUrl')]);
  return { source: s === 'tmdb' || s === 'addon' ? s : 'cinemeta', tmdbKey: k ?? '', addonUrl: u ?? '' };
}

export async function setMetaPrefs(p: Partial<MetaPrefs>): Promise<void> {
  if (p.source) await setSetting('metaSource', p.source);
  if (p.tmdbKey !== undefined) await setSetting('metaTmdbKey', p.tmdbKey.trim());
  if (p.addonUrl !== undefined) await setSetting('metaAddonUrl', p.addonUrl.trim());
  // Otra fuente: las tendencias guardadas ya no sirven.
  await setSetting('metaTrend:movie', '');
  await setSetting('metaTrend:series', '');
}

async function getJson(url: string, headers?: Record<string, string>): Promise<unknown> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 12000);
  try {
    const r = await fetch(url, { headers: { Accept: 'application/json', ...headers }, signal: ctrl.signal });
    if (r.status === 401) throw new Error('La llave no es válida (401).');
    if (!r.ok) throw new Error(`El servicio respondió ${r.status}.`);
    return await r.json();
  } catch (e) {
    if (e instanceof Error && e.name === 'AbortError') throw new Error('El servicio tardó demasiado en responder.');
    throw e;
  } finally {
    clearTimeout(t);
  }
}

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : typeof v === 'number' ? String(v) : null);
const yearOf = (v: unknown): number | null => {
  const m = /(19|20)\d{2}/.exec(String(v ?? ''));
  return m ? Number(m[0]) : null;
};

// ---------- TMDB ----------
/** La llave puede ser la "API Key" (32 letras) o el "Read Access Token" (empieza con eyJ). */
function tmdbAuth(key: string): { query: string; headers: Record<string, string> } {
  return key.startsWith('eyJ') ? { query: '', headers: { Authorization: `Bearer ${key}` } } : { query: `api_key=${encodeURIComponent(key)}&`, headers: {} };
}

export async function testTmdbKey(key: string): Promise<boolean> {
  try {
    const a = tmdbAuth(key.trim());
    await getJson(`${TMDB}/configuration?${a.query}`, a.headers);
    return true;
  } catch {
    return false;
  }
}

async function tmdbTrending(kind: VodKind, key: string): Promise<MetaItem[]> {
  const a = tmdbAuth(key);
  const j = (await getJson(`${TMDB}/trending/${kind === 'movie' ? 'movie' : 'tv'}/week?${a.query}language=es-MX`, a.headers)) as { results?: Record<string, unknown>[] };
  return (j.results ?? []).map((r) => ({
    imdb: null,
    tmdb: str(r.id),
    title: str(r.title ?? r.name) ?? '',
    originalTitle: str(r.original_title ?? r.original_name),
    year: yearOf(r.release_date ?? r.first_air_date),
    poster: str(r.poster_path) ? `${TMDB_IMG}/w342${r.poster_path as string}` : null,
    backdrop: str(r.backdrop_path) ? `${TMDB_IMG}/w1280${r.backdrop_path as string}` : null,
    description: str(r.overview),
    rating: typeof r.vote_average === 'number' ? Math.round(r.vote_average * 10) / 10 : null,
  })).filter((m) => m.title);
}

// ---------- Servidores con el formato de Cinemeta (manifest.json + catalog/<tipo>/<id>.json) ----------
function addonMeta(r: Record<string, unknown>): MetaItem {
  const id = str(r.id) ?? '';
  const imdb = /^tt\d+$/.test(id) ? id : str(r.imdb_id);
  const tmdb = /^tmdb:(\d+)/.exec(id)?.[1] ?? str(r.moviedb_id);
  return {
    imdb,
    tmdb,
    title: str(r.name) ?? '',
    originalTitle: null,
    year: yearOf(r.releaseInfo ?? r.year ?? r.released),
    poster: str(r.poster),
    backdrop: str(r.background) ?? (imdb ? `https://images.metahub.space/background/medium/${imdb}/img` : null),
    description: str(r.description),
    rating: Number(r.imdbRating) || null,
  };
}


async function addonTrending(kind: VodKind, base: string): Promise<MetaItem[]> {
  const type = kind === 'movie' ? 'movie' : 'series';
  let catalog = 'top';
  if (base !== CINEMETA) {
    // Un servidor propio: se elige su lista de tendencias/populares de ese tipo.
    const man = (await getJson(`${base}/manifest.json`)) as { catalogs?: { type?: string; id?: string; name?: string; extra?: { name?: string; isRequired?: boolean }[] }[] };
    const cats = (man.catalogs ?? []).filter((c) => c.type === type && c.id && !(c.extra ?? []).some((x) => x.isRequired));
    const pick = cats.find((c) => /trend|tendenc/i.test(`${c.id} ${c.name}`)) ?? cats.find((c) => /popular|top/i.test(`${c.id} ${c.name}`)) ?? cats[0];
    if (!pick?.id) throw new Error('Tu servidor no tiene una lista de ese tipo.');
    catalog = pick.id;
  }
  const j = (await getJson(`${base}/catalog/${type}/${encodeURIComponent(catalog)}.json`)) as { metas?: Record<string, unknown>[] };
  return (j.metas ?? []).map(addonMeta).filter((m) => m.title);
}

export async function testAddon(url: string): Promise<boolean> {
  try {
    await getJson(`${addonBase(url)}/manifest.json`);
    return true;
  } catch {
    return false;
  }
}

// ---------- Filas del inicio: plataformas (solo TMDB) y géneros ----------
/** Una fila temática del inicio. Los títulos salen de TMDB (o de Cinemeta) y se cruzan con el catálogo. */
export interface MetaRow {
  id: string;
  title: string;
}

interface GenreDef {
  id: string;
  label: string;
  tmdb: string; // with_genres=… (o with_type=2 para series cortas)
  cinemeta: string | null;
}

const MOVIE_GENRES: GenreDef[] = [
  { id: 'g-accion', label: 'Acción', tmdb: 'with_genres=28', cinemeta: 'Action' },
  { id: 'g-comedia', label: 'Comedia', tmdb: 'with_genres=35', cinemeta: 'Comedy' },
  { id: 'g-suspenso', label: 'Suspenso', tmdb: 'with_genres=53', cinemeta: 'Thriller' },
  { id: 'g-drama', label: 'Drama', tmdb: 'with_genres=18', cinemeta: 'Drama' },
  { id: 'g-terror', label: 'Terror', tmdb: 'with_genres=27', cinemeta: 'Horror' },
  { id: 'g-scifi', label: 'Ciencia ficción', tmdb: 'with_genres=878', cinemeta: 'Sci-Fi' },
  { id: 'g-animacion', label: 'Animación', tmdb: 'with_genres=16', cinemeta: 'Animation' },
  { id: 'g-familia', label: 'Para toda la familia', tmdb: 'with_genres=10751', cinemeta: 'Family' },
  { id: 'g-romance', label: 'Romance', tmdb: 'with_genres=10749', cinemeta: 'Romance' },
  { id: 'g-docs', label: 'Documentales', tmdb: 'with_genres=99', cinemeta: 'Documentary' },
];
const SERIES_GENRES: GenreDef[] = [
  { id: 'g-corta', label: 'Series cortas', tmdb: 'with_type=2', cinemeta: null },
  { id: 'g-drama', label: 'Drama', tmdb: 'with_genres=18', cinemeta: 'Drama' },
  { id: 'g-comedia', label: 'Comedia', tmdb: 'with_genres=35', cinemeta: 'Comedy' },
  { id: 'g-suspenso', label: 'Misterio y suspenso', tmdb: 'with_genres=9648', cinemeta: 'Mystery' },
  { id: 'g-accion', label: 'Acción y aventura', tmdb: 'with_genres=10759', cinemeta: 'Action' },
  { id: 'g-scifi', label: 'Ciencia ficción y fantasía', tmdb: 'with_genres=10765', cinemeta: 'Sci-Fi' },
  { id: 'g-animacion', label: 'Animación', tmdb: 'with_genres=16', cinemeta: 'Animation' },
  { id: 'g-crimen', label: 'Crimen', tmdb: 'with_genres=80', cinemeta: 'Crime' },
  { id: 'g-reality', label: 'Reality', tmdb: 'with_genres=10764', cinemeta: 'Reality-TV' },
  { id: 'g-docs', label: 'Documentales', tmdb: 'with_genres=99', cinemeta: 'Documentary' },
];
const REGION = 'MX';

async function cached<T>(key: string, ms: number, get: () => Promise<T>): Promise<T> {
  try {
    const c = JSON.parse((await getSetting(key)) || 'null') as { at: number; v: T } | null;
    if (c && Date.now() - c.at < ms) return c.v;
  } catch {
    // se vuelve a pedir
  }
  const v = await get();
  await setSetting(key, JSON.stringify({ at: Date.now(), v }));
  return v;
}

function tmdbList(r: Record<string, unknown>[]): MetaItem[] {
  return r.map((x) => ({
    imdb: null,
    tmdb: str(x.id),
    title: str(x.title ?? x.name) ?? '',
    originalTitle: str(x.original_title ?? x.original_name),
    year: yearOf(x.release_date ?? x.first_air_date),
    poster: str(x.poster_path) ? `${TMDB_IMG}/w342${x.poster_path as string}` : null,
    backdrop: str(x.backdrop_path) ? `${TMDB_IMG}/w1280${x.backdrop_path as string}` : null,
    description: str(x.overview),
    rating: typeof x.vote_average === 'number' ? Math.round(x.vote_average * 10) / 10 : null,
  })).filter((m) => m.title);
}

/** Filas temáticas para el inicio: plataformas (con TMDB) y géneros. Los nombres de plataforma los da TMDB. */
export async function homeRows(kind: VodKind): Promise<MetaRow[]> {
  const p = await getMetaPrefs();
  const genres = (kind === 'movie' ? MOVIE_GENRES : SERIES_GENRES).filter((g) => p.source === 'tmdb' || g.cinemeta);
  const out: MetaRow[] = [];
  if (p.source === 'tmdb' && p.tmdbKey) {
    try {
      const provs = await cached(`metaProv:${kind}`, 7 * 86400_000, async () => {
        const a = tmdbAuth(p.tmdbKey);
        const j = (await getJson(`${TMDB}/watch/providers/${kind === 'movie' ? 'movie' : 'tv'}?${a.query}language=es-MX&watch_region=${REGION}`, a.headers)) as { results?: { provider_id: number; provider_name: string; display_priorities?: Record<string, number>; display_priority?: number }[] };
        return (j.results ?? [])
          .sort((x, y) => (x.display_priorities?.[REGION] ?? x.display_priority ?? 99) - (y.display_priorities?.[REGION] ?? y.display_priority ?? 99))
          .slice(0, 7)
          .map((x) => ({ id: x.provider_id, name: x.provider_name }));
      });
      for (const pr of provs) out.push({ id: `p-${pr.id}`, title: `En ${pr.name}` });
    } catch {
      // sin plataformas: solo géneros
    }
  }
  for (const g of genres) out.push({ id: g.id, title: g.label });
  return out;
}

/** Títulos de una fila temática (populares de esa plataforma o género), guardados 12 h. */
export async function homeRowItems(kind: VodKind, rowId: string): Promise<MetaItem[]> {
  const p = await getMetaPrefs();
  return cached(`metaRow:${kind}:${p.source}:${rowId}`, CACHE_MS, async () => {
    const g = (kind === 'movie' ? MOVIE_GENRES : SERIES_GENRES).find((x) => x.id === rowId);
    if (p.source === 'tmdb' && p.tmdbKey) {
      const a = tmdbAuth(p.tmdbKey);
      const filter = rowId.startsWith('p-') ? `with_watch_providers=${rowId.slice(2)}&watch_region=${REGION}` : g?.tmdb ?? '';
      const all: MetaItem[] = [];
      for (const page of [1, 2, 3]) {
        const j = (await getJson(`${TMDB}/discover/${kind === 'movie' ? 'movie' : 'tv'}?${a.query}language=es-MX&sort_by=popularity.desc&page=${page}&${filter}`, a.headers)) as { results?: Record<string, unknown>[] };
        all.push(...tmdbList(j.results ?? []));
      }
      return all;
    }
    if (!g?.cinemeta) return [];
    const j = (await getJson(`${CINEMETA}/catalog/${kind === 'movie' ? 'movie' : 'series'}/top/genre=${encodeURIComponent(g.cinemeta)}.json`)) as { metas?: Record<string, unknown>[] };
    return (j.metas ?? []).map(addonMeta).filter((m) => m.title);
  });
}

/** Tendencias de la semana según la fuente elegida (se guardan 12 h). */
export async function trending(kind: VodKind): Promise<MetaItem[]> {
  const p = await getMetaPrefs();
  const cacheKey = `metaTrend:${kind}`;
  try {
    const c = JSON.parse((await getSetting(cacheKey)) || 'null') as { at: number; src: string; items: MetaItem[] } | null;
    if (c && c.src === p.source && Date.now() - c.at < CACHE_MS) return c.items;
  } catch {
    // caché dañada: se vuelve a pedir
  }
  let items: MetaItem[];
  if (p.source === 'tmdb') {
    if (!p.tmdbKey) throw new Error('Falta tu llave de TMDB (Ajustes → Películas y series).');
    items = await tmdbTrending(kind, p.tmdbKey);
  } else if (p.source === 'addon') {
    if (!p.addonUrl) throw new Error('Falta la dirección de tu servidor (Ajustes → Películas y series).');
    items = await addonTrending(kind, addonBase(p.addonUrl));
  } else items = await addonTrending(kind, CINEMETA);
  await setSetting(cacheKey, JSON.stringify({ at: Date.now(), src: p.source, items: items.slice(0, 60) }));
  return items;
}

/** Títulos del catálogo (de las listas activas) para cruzar con las tendencias. */
export async function catalogRefs(kind: VodKind): Promise<CatalogRef[]> {
  const db = await getDb();
  return db.getAllAsync<CatalogRef>(
    `SELECT v.key, v.title, v.year, v.tmdb FROM vod_items v JOIN sources s ON s.id = v.source_id AND s.enabled = 1 WHERE v.kind = ?`,
    [kind],
  );
}

// Compartir la lectura simultánea de la preferencia, nunca la llave con el plugin.
let checking: Promise<boolean> | undefined;
export function hasPluginMetadataKey(): Promise<boolean> {
  checking ??= getSetting('metaTmdbKey').then(k => !!k?.trim()).finally(() => { checking = undefined; });
  return checking;
}

// Solo se invoca tras el consentimiento de la persona en la caja del plugin.
export async function pluginMetadata(path: string, params?: unknown): Promise<Record<string, unknown>> {
  const query = tmdbQuery(path, params);
  const key = await getSetting('metaTmdbKey');
  if (!key) throw Error('no_tmdb_key');
  const auth = tmdbAuth(key);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  try {
    const res = await fetch(TMDB + query.replace('?', '?' + auth.query), {
      headers: auth.headers, signal: ctrl.signal, redirect: 'error', credentials: 'omit',
    });
    if (res.status === 401 || res.status === 403) throw Error('invalid_key');
    if (res.status === 404) throw Error('not_found');
    if (res.status === 429) throw Error('rate_limited');
    if (!res.ok) throw Error('unavailable');
    const text = await res.text();
    if (text.length > 2097152 || text.includes(key)) throw Error('unavailable');
    return JSON.parse(text);
  } finally { clearTimeout(timer); }
}

export function pluginArt(path: unknown): string | undefined {
  return typeof path === 'string' && /^\/[\w.-]+$/.test(path) ? TMDB_IMG + '/w780' + path : undefined;
}
