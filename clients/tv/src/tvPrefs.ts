// Preferencias de T-Max TV: motor de video, buffer, orden de canales y actualización automática de listas.
// Se guardan en la misma base de datos que el resto de la app (tabla de ajustes).
import { getSetting, setSetting } from '@shared/data/db';
import type { ChannelItem } from '@shared/data/queries';

export type Engine = 'auto' | 'exo' | 'mpv';
export type BufferLevel = 'none' | 'low' | 'mid' | 'high';
export type ChannelSort = 'list' | 'name' | 'number' | 'manual';
/** Cada cuántas horas se actualizan solas las listas ('manual' = solo con el botón). */
export type AutoRefresh = 'manual' | '6' | '8' | '12' | '24';

export interface TvPrefs {
  engine: Engine;
  buffer: BufferLevel;
  sort: ChannelSort;
  auto: AutoRefresh;
}

export const ENGINE_LABEL: Record<Engine, string> = { auto: 'Automático (ExoPlayer, si falla mpv)', exo: 'ExoPlayer', mpv: 'mpv' };
export const ENGINE_SHORT: Record<Engine, string> = { auto: 'Automático', exo: 'ExoPlayer', mpv: 'mpv' };
export const BUFFER_LABEL: Record<BufferLevel, string> = { none: 'Sin buffer', low: 'Bajo', mid: 'Medio', high: 'Alto' };
export const SORT_LABEL: Record<ChannelSort, string> = { list: 'Orden de la lista', name: 'Por nombre', number: 'Por número', manual: 'Manual' };
export const AUTO_LABEL: Record<AutoRefresh, string> = { manual: 'Solo a mano', '6': 'Cada 6 horas', '8': 'Cada 8 horas', '12': 'Cada 12 horas', '24': 'Cada 24 horas' };
const KEYS: Record<keyof TvPrefs, string> = { engine: 'tvEngine', buffer: 'tvBuffer', sort: 'tvSort', auto: 'tvAutoRefresh' };

const DEFAULTS: TvPrefs = { engine: 'auto', buffer: 'mid', sort: 'list', auto: '24' };
let cache: TvPrefs | null = null;
const listeners = new Set<(p: TvPrefs) => void>();

export async function loadTvPrefs(): Promise<TvPrefs> {
  if (cache) return cache;
  const [e, b, s, a] = await Promise.all([getSetting('tvEngine'), getSetting('tvBuffer'), getSetting('tvSort'), getSetting('tvAutoRefresh')]);
  cache = {
    engine: e === 'exo' || e === 'mpv' || e === 'auto' ? e : DEFAULTS.engine,
    buffer: b === 'none' || b === 'low' || b === 'mid' || b === 'high' ? b : DEFAULTS.buffer,
    sort: s === 'list' || s === 'name' || s === 'number' || s === 'manual' ? s : DEFAULTS.sort,
    auto: a === 'manual' || a === '6' || a === '8' || a === '12' || a === '24' ? a : DEFAULTS.auto,
  };
  return cache;
}

export async function setTvPref<K extends keyof TvPrefs>(key: K, value: TvPrefs[K]): Promise<TvPrefs> {
  const cur = await loadTvPrefs();
  cache = { ...cur, [key]: value };
  await setSetting(KEYS[key], String(value));
  listeners.forEach((l) => l(cache!));
  return cache;
}

export function onTvPrefs(l: (p: TvPrefs) => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function cycle<T extends string>(values: readonly T[], cur: T): T {
  return values[(values.indexOf(cur) + 1) % values.length]!;
}

/** Buffer de ExoPlayer (segundos y bytes) pensado para TVs con poca memoria. */
export function exoBuffer(level: BufferLevel) {
  // Valores para TVs con poca memoria, según lo medido por ARVIO (Apache-2.0): un canal en vivo
  // solo necesita ~30 s de colchón; más que eso llena la memoria de la app y la puede cerrar.
  // "prioritizeTimeOverSizeThreshold" siempre en false para que el tope en MB se respete.
  const MB = 1024 * 1024;
  switch (level) {
    case 'none':
      return { preferredForwardBufferDuration: 4, minBufferForPlayback: 0.5, maxBufferBytes: 12 * MB, prioritizeTimeOverSizeThreshold: false };
    case 'low':
      return { preferredForwardBufferDuration: 12, minBufferForPlayback: 1, maxBufferBytes: 24 * MB, prioritizeTimeOverSizeThreshold: false };
    case 'high':
      return { preferredForwardBufferDuration: 40, minBufferForPlayback: 2.5, maxBufferBytes: 48 * MB, prioritizeTimeOverSizeThreshold: false };
    default:
      return { preferredForwardBufferDuration: 30, minBufferForPlayback: 1, maxBufferBytes: 32 * MB, prioritizeTimeOverSizeThreshold: false };
  }
}

/** Lo mismo para mpv (motor de respaldo). */
export function mpvBuffer(level: BufferLevel): [string, string][] {
  const t = level === 'none' ? [2, 8] : level === 'low' ? [8, 16] : level === 'high' ? [45, 64] : [20, 32];
  return [
    ['cache-secs', String(t[0])],
    ['demuxer-readahead-secs', String(t[0])],
    ['demuxer-max-bytes', `${t[1]}MiB`],
    ['demuxer-max-back-bytes', `${Math.max(4, Math.round(t[1] / 4))}MiB`],
  ];
}

export function sortChannels(list: ChannelItem[], sort: ChannelSort): ChannelItem[] {
  if (sort === 'list') return list;
  const out = list.slice();
  if (sort === 'manual') {
    // Primero los que tienen posición manual; los demás después, en el orden de la lista.
    const pos = new Map(list.map((c, i) => [c.key, i]));
    out.sort((a, b) => (a.manual_sort ?? 1e9 + pos.get(a.key)!) - (b.manual_sort ?? 1e9 + pos.get(b.key)!));
  } else if (sort === 'name') out.sort((a, b) => a.name.localeCompare(b.name, 'es', { numeric: true, sensitivity: 'base' }));
  else out.sort((a, b) => (Number(a.number) || 1e9) - (Number(b.number) || 1e9));
  return out;
}
