// Preferencias de T-Max TV: motor de video, tamaño del buffer y orden de canales.
// Se guardan en la misma base de datos que el resto de la app (tabla de ajustes).
import { getSetting, setSetting } from '@shared/data/db';
import type { ChannelItem } from '@shared/data/queries';

export type Engine = 'auto' | 'exo' | 'mpv';
export type BufferLevel = 'none' | 'low' | 'mid' | 'high';
export type ChannelSort = 'list' | 'name' | 'number';

export interface TvPrefs {
  engine: Engine;
  buffer: BufferLevel;
  sort: ChannelSort;
}

export const ENGINE_LABEL: Record<Engine, string> = { auto: 'Automático (ExoPlayer, si falla mpv)', exo: 'ExoPlayer', mpv: 'mpv' };
export const ENGINE_SHORT: Record<Engine, string> = { auto: 'Automático', exo: 'ExoPlayer', mpv: 'mpv' };
export const BUFFER_LABEL: Record<BufferLevel, string> = { none: 'Sin buffer', low: 'Bajo', mid: 'Medio', high: 'Alto' };
export const SORT_LABEL: Record<ChannelSort, string> = { list: 'Orden de la lista', name: 'Por nombre', number: 'Por número' };

const DEFAULTS: TvPrefs = { engine: 'auto', buffer: 'mid', sort: 'list' };
let cache: TvPrefs | null = null;
const listeners = new Set<(p: TvPrefs) => void>();

export async function loadTvPrefs(): Promise<TvPrefs> {
  if (cache) return cache;
  const [e, b, s] = await Promise.all([getSetting('tvEngine'), getSetting('tvBuffer'), getSetting('tvSort')]);
  cache = {
    engine: e === 'exo' || e === 'mpv' || e === 'auto' ? e : DEFAULTS.engine,
    buffer: b === 'none' || b === 'low' || b === 'mid' || b === 'high' ? b : DEFAULTS.buffer,
    sort: s === 'list' || s === 'name' || s === 'number' ? s : DEFAULTS.sort,
  };
  return cache;
}

export async function setTvPref<K extends keyof TvPrefs>(key: K, value: TvPrefs[K]): Promise<TvPrefs> {
  const cur = await loadTvPrefs();
  cache = { ...cur, [key]: value };
  await setSetting(key === 'engine' ? 'tvEngine' : key === 'buffer' ? 'tvBuffer' : 'tvSort', String(value));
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
  if (sort === 'name') out.sort((a, b) => a.name.localeCompare(b.name, 'es', { numeric: true, sensitivity: 'base' }));
  else out.sort((a, b) => (Number(a.number) || 1e9) - (Number(b.number) || 1e9));
  return out;
}
