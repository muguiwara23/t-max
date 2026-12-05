// Ajustes por canal: motor, buffer y decodificación de audio. Lo que no se elige en el canal usa lo
// general de Ajustes. Además, en modo Automático la app aprende: si un canal no abre con ExoPlayer y sí
// con mpv, la próxima vez lo abre directo con mpv (se olvida si eliges el motor a mano).
import { getSetting, setSetting } from '@shared/data/db';

import type { BufferLevel, Engine } from './tvPrefs';

export type Decode = 'tv' | 'sw';
export const DECODE_LABEL: Record<Decode, string> = { tv: 'De la TV', sw: 'Software' };

export interface ChannelPref {
  engine?: Engine;
  buffer?: BufferLevel;
  decode?: Decode;
  /** Motor que funcionó la última vez en Automático. */
  learned?: 'exo' | 'mpv';
}

let map: Record<string, ChannelPref> | null = null;
const listeners = new Set<() => void>();

export async function loadChannelPrefs(): Promise<void> {
  if (map) return;
  try {
    map = JSON.parse((await getSetting('tvChanPrefs')) ?? '{}') as Record<string, ChannelPref>;
  } catch {
    map = {};
  }
}

export function chanPref(key: string): ChannelPref {
  return map?.[key] ?? {};
}

export function onChannelPrefs(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

async function save() {
  // Se guardan como máximo 500 canales con ajustes propios.
  const entries = Object.entries(map ?? {}).filter(([, v]) => Object.keys(v).length > 0).slice(-500);
  map = Object.fromEntries(entries);
  await setSetting('tvChanPrefs', JSON.stringify(map));
  listeners.forEach((l) => l());
}

export async function setChanPref(key: string, patch: Partial<ChannelPref>): Promise<void> {
  await loadChannelPrefs();
  const cur = { ...(map![key] ?? {}), ...patch };
  for (const k of Object.keys(cur) as (keyof ChannelPref)[]) if (cur[k] === undefined) delete cur[k];
  map![key] = cur;
  await save();
}

/** Guarda el motor que sí funcionó en Automático (solo si cambió, para no escribir de más). */
export async function learnEngine(key: string, engine: 'exo' | 'mpv'): Promise<void> {
  await loadChannelPrefs();
  if ((map![key]?.learned ?? 'exo') === engine) return;
  await setChanPref(key, { learned: engine === 'exo' ? undefined : engine });
}

/** Motor con el que abre este canal: el elegido en el canal, si no el aprendido, si no el general. */
export function engineFor(key: string, general: Engine): Engine {
  const p = chanPref(key);
  if (p.engine) return p.engine;
  if (general === 'auto' && p.learned === 'mpv') return 'mpv';
  return general;
}

/** Siguiente valor de una lista donde `undefined` = "como en Ajustes". */
export function cycleOpt<T extends string>(opts: readonly T[], cur: T | undefined): T | undefined {
  if (cur === undefined) return opts[0];
  const i = opts.indexOf(cur);
  return i < 0 || i === opts.length - 1 ? undefined : opts[i + 1];
}
