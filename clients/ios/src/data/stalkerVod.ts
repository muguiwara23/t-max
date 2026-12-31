// Películas y series de listas Stalker en T-Max TV. El portal entrega el catálogo en páginas pequeñas,
// así que no se descarga completo: categorías y páginas se piden al entrar y se guardan en memoria.
// Un título que se abre se guarda en la base local (con su comando del portal) para que aparezca en
// "Continuar viendo" y Favoritos aunque se cierre la app.
import type { Episode, PluginSubtitle, SeriesDetail, StalkerVodItem, StalkerVodModule, StalkerVodPage, StalkerVodRef } from '@tmax/core';

import { getDb } from './db';
import { settingsFor } from './prefs';
import { jellyfinPlay } from './jellyfin';
import { getSecrets, listSources, type Source } from './sources';
import { stalkerFor } from './stalker-session';
import { playUrl, userVodFor, type VodCategory, type VodItem, type VodPlayItem } from './vod';
import { movieKey, seriesKey } from './vod-mapping';
import { pluginResolve } from '../plugins/runtime';

export interface StalkerInfo {
  module: StalkerVodModule;
  cmd: string;
  hasFiles?: boolean;
  description: string | null;
  director: string | null;
  actors: string | null;
  durationMin: number | null;
}

const PREFIX = 'stk:';
const info = new Map<string, StalkerInfo>();
const catCache = new Map<string, { at: number; list: VodCategory[] }>();
let stalkerIds = new Set<string>();

export async function stalkerVodSources(): Promise<Source[]> {
  const list = (await listSources()).filter((s) => s.enabled && s.type === 'stalker');
  stalkerIds = new Set(list.map((s) => s.id));
  return list;
}

async function client(sourceId: string) {
  const source = (await listSources()).find((s) => s.id === sourceId);
  if (!source || source.type !== 'stalker') throw new Error('La lista de este título ya no existe.');
  return stalkerFor(source, await getSecrets(source.id));
}

export const isStalkerCat = (id: string) => id.startsWith(PREFIX);
const catId = (sourceId: string, module: StalkerVodModule, id: string) => `${PREFIX}${sourceId}|${module}|${id}`;
function parseCat(id: string): { sourceId: string; module: StalkerVodModule; cat: string } {
  const [sourceId, module, ...rest] = id.slice(PREFIX.length).split('|');
  return { sourceId: sourceId!, module: module === 'series' ? 'series' : 'vod', cat: rest.join('|') };
}

/** Categorías de películas (módulo "vod") o de series (módulo "series", si el portal lo tiene). */
export async function stalkerCategories(sourceId: string, kind: 'movie' | 'series'): Promise<VodCategory[]> {
  const module: StalkerVodModule = kind === 'series' ? 'series' : 'vod';
  const k = `${sourceId}|${module}`;
  const hit = catCache.get(k);
  if (hit && Date.now() - hit.at < 30 * 60000) return hit.list;
  const cats = await (await client(sourceId)).vodCategories(module).catch(() => []);
  const list = cats.map((c) => ({ id: catId(sourceId, module, c.id), name: c.name, count: 0 }));
  catCache.set(k, { at: Date.now(), list });
  return list;
}

/** Una página (empieza en 1) de una categoría. */
export async function stalkerItems(category: string, page: number): Promise<{ items: VodItem[]; more: boolean }> {
  const { sourceId, module, cat } = parseCat(category);
  const res = await (await client(sourceId)).vodPage(module, cat, page);
  const items = await mapItems(sourceId, module, category, page, res);
  return { items, more: page * res.perPage < res.total && res.items.length > 0 };
}

async function mapItems(sourceId: string, module: StalkerVodModule, category: string, page: number, res: StalkerVodPage): Promise<VodItem[]> {
  const items: VodItem[] = res.items.map((x: StalkerVodItem, i) => {
    const series = module === 'series' || x.isSeries;
    const key = series ? seriesKey(sourceId, x.id) : movieKey(sourceId, x.id);
    info.set(key, { module, cmd: x.cmd, hasFiles: x.hasFiles, description: x.description, director: x.director, actors: x.actors, durationMin: x.durationMin });
    return {
      key, source_id: sourceId, kind: series ? 'series' : 'movie', source_item_id: x.id, category_id: category,
      title: x.name, poster: x.poster, rating: x.rating, year: x.year, ext: null, sort: (page - 1) * res.perPage + i,
      favorite: false, position: 0, duration: 0, completed: false,
    };
  });
  // Favoritos y avance que ya existan para estos títulos.
  const user = await userVodFor(items.map((x) => x.key)).catch(() => new Map());
  for (const it of items) {
    const u = user.get(it.key);
    if (u) Object.assign(it, { favorite: u.favorite, position: u.position, duration: u.duration, completed: u.completed });
  }
  return items;
}

/**
 * Buscar en el catálogo de los portales Stalker (también títulos que nunca se han abierto).
 * `skip` = listas con las películas o series apagadas. Un portal que falle no detiene a los demás.
 */
export async function stalkerSearch(text: string, kind: 'movie' | 'series', skip: Set<string>): Promise<VodItem[]> {
  const out: VodItem[] = [];
  for (const src of (await stalkerVodSources()).filter((x) => !skip.has(x.id))) {
    const c = await client(src.id).catch(() => null);
    if (!c) continue;
    // Las series pueden estar en su propio módulo o dentro de "vod" marcadas como serie.
    const modules: StalkerVodModule[] = kind === 'movie' ? ['vod'] : ['series', 'vod'];
    for (const m of modules) {
      const res = await c.vodSearch(m, text).catch(() => null);
      if (!res) continue;
      const items = await mapItems(src.id, m, catId(src.id, m, '*'), 1, res);
      out.push(...items.filter((x) => x.kind === kind && !out.some((o) => o.key === x.key)));
    }
  }
  return out;
}

/** ¿El título viene de una lista Stalker? */
export function isStalkerItem(item: Pick<VodItem, 'source_id'> & { extra?: string | null }): boolean {
  return stalkerIds.has(item.source_id) || !!stalkerInfo(item as VodItem);
}

export function stalkerInfo(item: VodItem & { extra?: string | null }): StalkerInfo | null {
  const hit = info.get(item.key);
  if (hit) return hit;
  try {
    const e = item.extra ? (JSON.parse(item.extra) as { stalker?: StalkerInfo }) : null;
    return e?.stalker ?? null;
  } catch {
    return null;
  }
}

/** Guarda el título en la base local (para Continuar viendo y Favoritos). */
export async function rememberStalkerItem(item: VodItem): Promise<void> {
  const i = stalkerInfo(item);
  if (!i) return;
  const db = await getDb();
  await db.runAsync(
    `INSERT OR REPLACE INTO vod_items (key, source_id, kind, source_item_id, category_id, title, poster, rating, year, ext, sort, extra)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [item.key, item.source_id, item.kind, item.source_item_id, item.category_id, item.title, item.poster, item.rating, item.year, null, 0, JSON.stringify({ stalker: i })],
  );
}

// Lo necesario para pedir al portal el enlace de cada episodio.
const epRef = new Map<string, StalkerVodRef>();

/** Temporadas y episodios de una serie Stalker, con la misma forma que las de Xtream. */
export async function stalkerSeriesDetail(item: VodItem): Promise<SeriesDetail> {
  const i = stalkerInfo(item);
  const seasons = await (await client(item.source_id)).vodSeasons(i?.module ?? 'vod', item.source_item_id);
  const episodes: Episode[] = [];
  for (const s of seasons) {
    for (const e of s.episodes) {
      epRef.set(`${item.key}|${s.number}|${e.number}`, {
        movieId: item.source_item_id, cmd: e.cmd ?? s.cmd, seasonId: s.id, episodeId: e.id, series: e.id ? undefined : e.number,
      });
      episodes.push({ sourceItemId: `${item.source_item_id}:${s.number}:${e.number}`, season: s.number, episode: e.number, title: e.name ?? `Episodio ${e.number}`, durationSec: null, containerExtension: null, synopsis: null });
    }
  }
  return {
    summary: { sourceItemId: item.source_item_id, title: item.title, poster: item.poster, categoryId: item.category_id, synopsis: i?.description ?? null, genres: [], rating: item.rating, year: item.year, tmdbId: null },
    seasons: seasons.map((s) => ({ number: s.number, name: s.name, episodeCount: s.episodes.length })),
    episodes,
  };
}

/** Lo que el reproductor necesita para un episodio Stalker (se guarda como texto en streamId). */
export function stalkerEpisodeStream(series: VodItem, e: Episode): { streamId: string; ext: string } {
  const ref = epRef.get(`${series.key}|${e.season}|${e.episode}`) ?? { movieId: series.source_item_id, cmd: stalkerInfo(series)?.cmd ?? '', series: e.episode };
  return { streamId: JSON.stringify(ref), ext: 'stk' };
}

/** Lo mismo para una película. */
export function stalkerMovieStream(item: VodItem): { streamId: string; ext: string } {
  const i = stalkerInfo(item);
  return { streamId: JSON.stringify({ movieId: item.source_item_id, cmd: i?.cmd ?? '', hasFiles: i?.hasFiles }), ext: 'stk' };
}

/** Enlace para reproducir: Stalker lo pide al portal en el momento (son temporales); Xtream es directo. */
export async function resolveVod(it: VodPlayItem): Promise<{ uri: string; headers?: Record<string, string>; subs?: PluginSubtitle[] }> {
  // Plugin: el enlace se pide al plugin en ese momento (y solo se acepta de los sitios de su manifiesto).
  if (it.plugin) {
    const s = await pluginResolve(it.plugin.id, it.plugin.item);
    return { uri: s.url, headers: s.headers, subs: s.subtitles };
  }
  // Una grabación local se abre directo, aunque venga de un canal Stalker.
  const source = it.localUrl ? undefined : (await listSources()).find((s) => s.id === it.sourceId);
  if (source?.type === 'stalker') {
    let ref: StalkerVodRef;
    try {
      ref = JSON.parse(it.streamId) as StalkerVodRef;
    } catch {
      ref = { movieId: '', cmd: it.streamId };
    }
    const link = await (await client(it.sourceId)).vodLink(ref);
    return { uri: link.url, headers: link.headers };
  }
  if (source?.type === 'jellyfin') return jellyfinPlay(source, it.streamId);
  // Xtream / M3U: se manda el User-Agent propio de la lista, si tiene (algunos servidores lo exigen).
  const uri = await playUrl(it);
  const ua = (await settingsFor(it.sourceId).catch(() => null))?.userAgent;
  const headers = { ...(ua ? { 'User-Agent': ua } : {}), ...(it.headers ?? {}) };
  return Object.keys(headers).length ? { uri, headers } : { uri };
}
