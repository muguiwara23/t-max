// Títulos de plugins en el reproductor y en "Continuar viendo". Comparte la tabla de avance (user_vod) con
// Películas/Series, pero con claves propias ("plugin.<id>:…"), así no se mezclan con las de las fuentes.
import type { PluginEpisode, PluginItem } from '@tmax/core';

import { getDb } from './db';
import { pluginKeyPrefix } from './plugins';
import type { VodPlayItem } from './vod';

export const pluginMovieKey = (pid: string, itemId: string) => `${pluginKeyPrefix(pid)}m:${itemId}`;
export const pluginSeriesKey = (pid: string, itemId: string) => `${pluginKeyPrefix(pid)}s:${itemId}`;
export const pluginEpisodeKey = (pid: string, epId: string) => `${pluginKeyPrefix(pid)}e:${epId}`;

export function moviePlayItem(pid: string, it: PluginItem): VodPlayItem {
  return {
    key: pluginMovieKey(pid, it.id),
    kind: 'movie',
    sourceId: `plugin.${pid}`,
    streamId: it.id,
    ext: null,
    title: it.title,
    poster: it.poster,
    plugin: { id: pid, item: it.id },
  };
}

export function episodePlayItem(pid: string, series: PluginItem, e: PluginEpisode): VodPlayItem {
  return {
    key: pluginEpisodeKey(pid, e.id),
    kind: 'episode',
    sourceId: `plugin.${pid}`,
    streamId: e.id,
    ext: null,
    title: series.title,
    subtitle: `T${e.season} · E${e.episode} · ${e.title}`,
    poster: series.poster,
    parentKey: pluginSeriesKey(pid, series.id),
    durationSec: e.durationSec,
    season: e.season,
    episode: e.episode,
    plugin: { id: pid, item: e.id },
  };
}

export interface PluginContinue {
  play: VodPlayItem;
  position: number;
  duration: number;
}

/** "Continuar viendo" de un plugin: lo que quedó a medias, lo más reciente primero (una entrada por serie). */
export async function pluginContinue(pid: string, max = 20): Promise<PluginContinue[]> {
  const db = await getDb();
  const prefix = pluginKeyPrefix(pid).replace(/[%_\\]/g, '\\$&');
  const rows = await db.getAllAsync<{ key: string; kind: 'movie' | 'episode'; position: number; duration: number; completed: number; parent_key: string | null; title: string | null; subtitle: string | null; poster: string | null; extra: string | null }>(
    `SELECT key, kind, position, duration, completed, parent_key, title, subtitle, poster, extra FROM user_vod
      WHERE key LIKE ? ESCAPE '\\' AND updated > 0 AND kind IN ('movie', 'episode') ORDER BY updated DESC LIMIT 200`,
    [`${prefix}%`],
  );
  const out: PluginContinue[] = [];
  const seen = new Set<string>();
  for (const r of rows) {
    if (r.completed || r.position < 30) continue;
    const group = r.parent_key ?? r.key;
    if (seen.has(group)) continue;
    seen.add(group);
    let x: { plugin?: { id: string; item: string }; season?: number | null; episode?: number | null } = {};
    try {
      x = JSON.parse(r.extra ?? '{}') as typeof x;
    } catch {
      x = {};
    }
    if (!x.plugin || x.plugin.id !== pid) continue;
    out.push({
      play: {
        key: r.key, kind: r.kind, sourceId: `plugin.${pid}`, streamId: x.plugin.item, ext: null, title: r.title ?? '', subtitle: r.subtitle,
        poster: r.poster, parentKey: r.parent_key, season: x.season ?? null, episode: x.episode ?? null, plugin: x.plugin,
      },
      position: r.position,
      duration: r.duration,
    });
    if (out.length >= max) break;
  }
  return out;
}

/** Quitar algo de "Continuar viendo" de un plugin (la serie entera si es un episodio). */
export async function forgetPluginProgress(it: VodPlayItem): Promise<void> {
  const db = await getDb();
  if (it.parentKey) await db.runAsync('UPDATE user_vod SET updated = 0 WHERE parent_key = ?', [it.parentKey]);
  await db.runAsync('UPDATE user_vod SET updated = 0 WHERE key = ?', [it.key]);
}
