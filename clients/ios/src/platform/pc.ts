// Puente con T-Max PC (Windows, Mac, Linux). En iPad/iPhone/Android no hay puente (null) y nada de esto se usa.
// La versión de PC (clients/pc/pc/bootstrap.ts) lo llena al arrancar: así el código compartido no depende de Tauri.
import { Platform } from 'react-native';

export interface PcBridge {
  version: string;
  openPlugins?: (request: import('../data/vod').VodPlayRequest, profile: string, signal: AbortSignal) => Promise<void>;
  pluginStream?: (id: string, item: string) => Promise<import('@tmax/core').PluginStream>;
  pluginRequest: (url: string, form: string | null, timeoutMs: number, maxBytes: number | null, rangeEnd: number | null) => Promise<{ status: number; body: string; url: string; truncated: boolean; headers: Record<string, string> }>;
  setFullscreen: (on: boolean) => Promise<void>;
  isFullscreen: () => Promise<boolean>;
  /** Abre una dirección en VLC o en mpv aparte. */
  openExternal: (player: 'vlc' | 'mpv', url: string, userAgent?: string, title?: string) => Promise<void>;
  /** Aplica ya los ajustes de mpv (decodificación, buffer, opciones extra). */
  applyMpvSettings: () => Promise<void>;
  /** Guarda un archivo de texto con "Guardar como…". Devuelve dónde (o null si se canceló). */
  saveText: (name: string, text: string) => Promise<string | null>;
  /** Respaldo en el formato de T-Max TV (para restaurarlo en la tele). Devuelve dónde se guardó. */
  exportTv: () => Promise<string | null>;
}

let bridge: PcBridge | null = null;

export const IS_PC = Platform.OS === 'web';
export function setPcBridge(b: PcBridge): void {
  bridge = b;
}
export function pc(): PcBridge | null {
  return bridge;
}

/** Preferencias de la PC (en el almacenamiento de la ventana; son de esta computadora, no del respaldo). */
export function pcGet(key: string, fallback = ''): string {
  try {
    return globalThis.localStorage?.getItem('tmax.' + key) ?? fallback;
  } catch {
    return fallback;
  }
}
export function pcSet(key: string, value: string): void {
  try {
    globalThis.localStorage?.setItem('tmax.' + key, value);
  } catch {
    /* sin espacio */
  }
}

// ---- Atajos de teclado (configurables) ----
export type PcAction = 'channelUp' | 'channelDown' | 'back' | 'fullscreen' | 'mute' | 'playPause' | 'seekBack' | 'seekForward' | 'info' | 'guide';

export const PC_ACTIONS: { id: PcAction; label: string; def: string }[] = [
  { id: 'channelUp', label: 'Canal anterior', def: 'ArrowUp' },
  { id: 'channelDown', label: 'Canal siguiente', def: 'ArrowDown' },
  { id: 'back', label: 'Salir / regresar', def: 'Escape' },
  { id: 'fullscreen', label: 'Pantalla completa', def: 'f' },
  { id: 'mute', label: 'Silenciar', def: 'm' },
  { id: 'playPause', label: 'Pausa / seguir', def: ' ' },
  { id: 'seekBack', label: 'Atrasar 10 s (películas y series)', def: 'ArrowLeft' },
  { id: 'seekForward', label: 'Adelantar 10 s (películas y series)', def: 'ArrowRight' },
  { id: 'info', label: 'Mostrar/ocultar controles', def: 'i' },
  { id: 'guide', label: 'Lista de canales (pantalla completa)', def: 'l' },
];

export function pcKeys(): Record<PcAction, string> {
  let saved: Partial<Record<PcAction, string>> = {};
  try {
    saved = JSON.parse(pcGet('pcKeys', '{}')) as Partial<Record<PcAction, string>>;
  } catch {
    saved = {};
  }
  return Object.fromEntries(PC_ACTIONS.map((a) => [a.id, saved[a.id] ?? a.def])) as Record<PcAction, string>;
}

export const keyLabel = (k: string) => (k === ' ' ? 'Espacio' : k.length === 1 ? k.toUpperCase() : k.replace(/^Arrow/, 'Flecha '));
