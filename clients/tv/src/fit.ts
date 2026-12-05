// Formato de imagen por canal: Ajustar (se ve completo, con franjas), Llenar (recorta los bordes) o
// Estirar (deforma para ocupar toda la pantalla). Se recuerda por canal (y uno general para películas).
import { getSetting, setSetting } from '@shared/data/db';

// 4:3 y 16:9 fuerzan la forma de la imagen (para fuentes que mandan el video estirado).
export type Fit = 'contain' | 'cover' | 'fill' | '4:3' | '16:9';
export const FIT_LABEL: Record<Fit, string> = { contain: 'Ajustar', cover: 'Llenar', fill: 'Estirar', '4:3': '4:3', '16:9': '16:9' };
export const FITS: Fit[] = ['contain', 'cover', 'fill', '4:3', '16:9'];
const ORDER = FITS;

/** Proporción forzada (ancho / alto) o null si el formato no fuerza ninguna. */
export function fitRatio(f: Fit): number | null {
  return f === '4:3' ? 4 / 3 : f === '16:9' ? 16 / 9 : null;
}

let map: Record<string, Fit> | null = null;
const listeners = new Set<() => void>();

export async function loadFits(): Promise<void> {
  if (map) return;
  try {
    map = JSON.parse((await getSetting('tvFit')) ?? '{}') as Record<string, Fit>;
  } catch {
    map = {};
  }
}

export function fitFor(key: string): Fit {
  return map?.[key] ?? 'contain';
}

export function onFit(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** Pasa al siguiente formato para este canal (o 'vod' para películas y series). */
export async function cycleFit(key: string): Promise<Fit> {
  await loadFits();
  return setFit(key, ORDER[(ORDER.indexOf(fitFor(key)) + 1) % ORDER.length]!);
}

export async function setFit(key: string, next: Fit): Promise<Fit> {
  await loadFits();
  if (next === 'contain') delete map![key];
  else map![key] = next;
  // Solo se guardan los que no son "Ajustar"; con muchos, se queda con los últimos 300.
  const entries = Object.entries(map!).slice(-300);
  map = Object.fromEntries(entries);
  await setSetting('tvFit', JSON.stringify(map));
  listeners.forEach((l) => l());
  return next;
}

/** Lo mismo para mpv. */
export function mpvFitProps(f: Fit): [string, string][] {
  if (f === 'cover') return [['keepaspect', 'yes'], ['panscan', '1.0'], ['video-aspect-override', '-1']];
  if (f === 'fill') return [['keepaspect', 'no'], ['panscan', '0'], ['video-aspect-override', '-1']];
  if (f === '4:3' || f === '16:9') return [['keepaspect', 'yes'], ['panscan', '0'], ['video-aspect-override', f]];
  return [['keepaspect', 'yes'], ['panscan', '0'], ['video-aspect-override', '-1']];
}
