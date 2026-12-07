// Preferencias de T-Max TV: motor de video, buffer, orden de canales y actualización automática de listas.
// Se guardan en la misma base de datos que el resto de la app (tabla de ajustes).
import { getSetting, setSetting } from '@shared/data/db';

import type { ChannelSort } from '@shared/data/channelSort';
export { SORT_LABEL, sortChannels, type ChannelSort } from '@shared/data/channelSort';

export type Engine = 'auto' | 'exo' | 'mpv';
export type BufferLevel = 'none' | 'low' | 'mid' | 'high';
/** Cada cuántas horas se actualizan solas las listas ('manual' = solo con el botón). */
export type AutoRefresh = 'manual' | '6' | '8' | '12' | '24';
/** Idioma que se elige solo al abrir un video ('auto' = el que mande el canal). */
export type AudioLang = 'auto' | 'es' | 'en';
export type SubLang = 'off' | 'es' | 'en';
/** Horas de guía que se guardan hacia atrás (programas pasados) y hacia adelante. */
export type GuideBack = '6' | '24' | '72' | '168';
export type GuideAhead = '36' | '72' | '168';
/** Minutos antes del programa en que suena el recordatorio. */
export type RemindBefore = '0' | '1' | '5' | '10';
/** Cuadros automáticos: la pantalla cambia a la frecuencia del video. */
export type Afr = 'off' | 'on';
/** Al abrir la app: entrar directo en pantalla completa al último canal. */
export type StartFull = 'off' | 'on';
/** Pausa en vivo: al pausar un canal se guarda lo que llega y se sigue desde ahí. */
export type Timeshift = 'off' | 'on';
/** Audio: lo decodifica la TV (y si no puede, la app) o siempre la app (software). */
export type DecodeAudio = 'tv' | 'sw';
/** Número de canal: el de la lista (p. ej. Dispatcharr 100.1) o 1, 2, 3… dentro de cada grupo. */
export type Numbering = 'group' | 'list';
export type FontSize = 'normal' | 'large';
/** mpv "como VLC": reconecta solo y tolera flujos dañados (ver mpvTolerant()). */
export type MpvTolerant = 'on' | 'off';
export type Accent = 'lima' | 'azul' | 'naranja' | 'rosa' | 'morado' | 'turquesa';

export interface TvPrefs {
  engine: Engine;
  buffer: BufferLevel;
  sort: ChannelSort;
  auto: AutoRefresh;
  audioLang: AudioLang;
  subLang: SubLang;
  guideBack: GuideBack;
  guideAhead: GuideAhead;
  remindBefore: RemindBefore;
  accent: Accent;
  afr: Afr;
  startFull: StartFull;
  timeshift: Timeshift;
  decode: DecodeAudio;
  numbering: Numbering;
  fontSize: FontSize;
  mpvTolerant: MpvTolerant;
}

export const ENGINE_LABEL: Record<Engine, string> = { auto: 'Automático (ExoPlayer, si falla mpv)', exo: 'ExoPlayer', mpv: 'mpv' };
export const ENGINE_SHORT: Record<Engine, string> = { auto: 'Automático', exo: 'ExoPlayer', mpv: 'mpv' };
export const BUFFER_LABEL: Record<BufferLevel, string> = { none: 'Sin buffer', low: 'Bajo', mid: 'Medio', high: 'Alto' };
export const AUTO_LABEL: Record<AutoRefresh, string> = { manual: 'Solo a mano', '6': 'Cada 6 horas', '8': 'Cada 8 horas', '12': 'Cada 12 horas', '24': 'Cada 24 horas' };
export const AUDIO_LABEL: Record<AudioLang, string> = { auto: 'El del canal', es: 'Español', en: 'Inglés' };
export const SUB_LABEL: Record<SubLang, string> = { off: 'Apagados', es: 'Español', en: 'Inglés' };
export const BACK_LABEL: Record<GuideBack, string> = { '6': '6 horas', '24': '1 día', '72': '3 días', '168': '7 días' };
export const AHEAD_LABEL: Record<GuideAhead, string> = { '36': '1 día y medio', '72': '3 días', '168': '7 días' };
export const REMIND_LABEL: Record<RemindBefore, string> = { '0': 'Al empezar', '1': '1 min antes', '5': '5 min antes', '10': '10 min antes' };
export const ACCENT_LABEL: Record<Accent, string> = { lima: 'Lima', azul: 'Azul', naranja: 'Naranja', rosa: 'Rosa', morado: 'Morado', turquesa: 'Turquesa' };
/** Color principal de cada acento (todos claros: el texto encima sigue siendo oscuro). */
export const ACCENT_HEX: Record<Accent, string> = { lima: '#D7F36A', azul: '#6CB8FF', naranja: '#FFA24C', rosa: '#FF7DB8', morado: '#B79BFF', turquesa: '#4FDCCB' };

/** Valores permitidos de cada ajuste; el primero NO es el predeterminado (ver DEFAULTS). */
const ALLOWED: { [K in keyof TvPrefs]: readonly TvPrefs[K][] } = {
  engine: ['auto', 'exo', 'mpv'],
  buffer: ['none', 'low', 'mid', 'high'],
  sort: ['list', 'name', 'number', 'manual'],
  auto: ['manual', '6', '8', '12', '24'],
  audioLang: ['auto', 'es', 'en'],
  subLang: ['off', 'es', 'en'],
  guideBack: ['6', '24', '72', '168'],
  guideAhead: ['36', '72', '168'],
  remindBefore: ['0', '1', '5', '10'],
  accent: ['lima', 'azul', 'naranja', 'rosa', 'morado', 'turquesa'],
  afr: ['off', 'on'],
  startFull: ['off', 'on'],
  timeshift: ['on', 'off'],
  decode: ['tv', 'sw'],
  numbering: ['group', 'list'],
  fontSize: ['normal', 'large'],
  mpvTolerant: ['on', 'off'],
};
export function options<K extends keyof TvPrefs>(key: K): readonly TvPrefs[K][] {
  return ALLOWED[key];
}
const KEYS: Record<keyof TvPrefs, string> = {
  engine: 'tvEngine', buffer: 'tvBuffer', sort: 'tvSort', auto: 'tvAutoRefresh',
  audioLang: 'tvAudioLang', subLang: 'tvSubLang', guideBack: 'tvGuideBack', guideAhead: 'tvGuideAhead', remindBefore: 'tvRemindBefore', accent: 'tvAccent', afr: 'tvAfr', startFull: 'tvStartFull', timeshift: 'tvTimeshift', decode: 'tvDecode', numbering: 'tvNumbering', fontSize: 'tvFontSize', mpvTolerant: 'tvMpvTolerant',
};

// Orden de la lista = el orden en que los manda el servidor (Dispatcharr ya los manda como en su pantalla).
const DEFAULTS: TvPrefs = { engine: 'auto', buffer: 'mid', sort: 'list', auto: '24', audioLang: 'auto', subLang: 'off', guideBack: '6', guideAhead: '36', remindBefore: '1', accent: 'lima', afr: 'off', startFull: 'off', timeshift: 'on', decode: 'tv', numbering: 'group', fontSize: 'normal', mpvTolerant: 'on' };
let cache: TvPrefs | null = null;
const listeners = new Set<(p: TvPrefs) => void>();

export async function loadTvPrefs(): Promise<TvPrefs> {
  if (cache) return cache;
  const names = Object.keys(KEYS) as (keyof TvPrefs)[];
  const vals = await Promise.all(names.map((k) => getSetting(KEYS[k]).catch(() => null)));
  const out = { ...DEFAULTS } as Record<keyof TvPrefs, string>;
  names.forEach((k, i) => {
    const v = vals[i];
    if (v !== null && v !== undefined && (ALLOWED[k] as readonly string[]).includes(v)) out[k] = v;
  });
  cache = out as unknown as TvPrefs;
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

/**
 * mpv "tolerante, como VLC" (receta en el proyecto: opciones estándar de mpv/FFmpeg que usan otros reproductores
 * de IPTV con mpv):
 *  · stream-lavf-o reconnect…: si el servidor corta, FFmpeg vuelve a conectar solo (también en vivo). No se
 *    reconecta ante errores 4xx: los enlaces con token vencido los vuelve a pedir la app.
 *  · demuxer-lavf-o fflags=+genpts+discardcorrupt: inventa los tiempos que faltan y tira los cuadros dañados.
 *  · audio-stream-silence: silencio en vez de chasquidos cuando el audio se queda sin datos.
 *  · demuxer-lavf-analyzeduration 1.5: arrancar antes (0 = lo normal de FFmpeg).
 * Apagado se mandan vacías, para que no se queden puestas del canal anterior (mpv las conserva).
 */
export function mpvTolerant(on: boolean): [string, string][] {
  return on
    ? [
        ['stream-lavf-o', 'reconnect=1,reconnect_streamed=1,reconnect_on_network_error=1,reconnect_delay_max=5'],
        ['demuxer-lavf-o', 'fflags=+genpts+discardcorrupt'],
        ['audio-stream-silence', 'yes'],
        // Arranque más rápido: analizar 1.5 s del canal en vez de los 5 s que FFmpeg usa con .ts (el reproductor
        // integrado de IPTVnator arranca casi al instante por lo mismo: empieza con muy poco).
        ['demuxer-lavf-analyzeduration', '1.5'],
      ]
    : [
        ['stream-lavf-o', ''],
        ['demuxer-lavf-o', ''],
        ['audio-stream-silence', 'no'],
        ['demuxer-lavf-analyzeduration', '0'],
      ];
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


/** Vuelve a leer los ajustes (al cambiar de perfil cambian idioma y otros). */
export async function reloadTvPrefs(): Promise<TvPrefs> {
  cache = null;
  const p = await loadTvPrefs();
  listeners.forEach((l) => l(p));
  return p;
}

/** Lo último cargado (sin esperar); null si todavía no se lee. */
export function peekTvPrefs(): TvPrefs | null {
  return cache;
}
