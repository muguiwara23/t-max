// Pantalla de inicio de Android TV: "Continuar viendo" (fila del sistema que leen los launchers) y "Abrir T-Max al
// encender". Las dos están APAGADAS por defecto (Ajustes → General). Todo queda en la TV.
import { getSetting, setSetting } from '@shared/data/db';
import type { VodPlayItem } from '@shared/data/vod';

import { TmaxTv } from '../modules/tmax-tv';

let watchNext: boolean | null = null;

export function homeSupported(): boolean {
  return !!TmaxTv?.watchNextUpsert;
}

export async function getWatchNext(): Promise<boolean> {
  if (watchNext === null) watchNext = (await getSetting('tvWatchNext').catch(() => null)) === 'on';
  return watchNext;
}

export async function setWatchNext(on: boolean): Promise<void> {
  watchNext = on;
  await setSetting('tvWatchNext', on ? 'on' : 'off');
  // Apagado: se quita todo lo que T-Max puso en la fila.
  if (!on) TmaxTv?.watchNextClear?.();
}

/**
 * Después de guardar el avance de una película o episodio: se pone (o se quita) de "Continuar viendo".
 * Terminado, recién empezado (menos de 1 min) o casi al final = se quita.
 */
export async function syncWatchNext(it: VodPlayItem, posSec: number, durSec: number, ended: boolean): Promise<void> {
  if (!TmaxTv?.watchNextUpsert || !(await getWatchNext())) return;
  if (it.localUrl) return; // grabaciones y programas pasados: no
  const done = ended || (durSec > 0 && posSec / durSec > 0.94);
  if (done || posSec < 60) {
    TmaxTv.watchNextRemove?.(it.key);
    return;
  }
  TmaxTv.watchNextUpsert(
    JSON.stringify({
      id: it.key,
      kind: it.kind,
      title: it.title,
      episodeTitle: it.kind === 'episode' ? (it.subtitle ?? '').replace(/^S\d+\s*E\d+\s*·\s*/i, '') : '',
      season: it.kind === 'episode' ? it.season ?? null : null,
      episode: it.kind === 'episode' ? it.episode ?? null : null,
      poster: it.poster ?? '',
      positionMs: Math.round(posSec * 1000),
      durationMs: Math.round(durSec * 1000),
    }),
  );
}

/** Quitar de la fila (p. ej. al quitarlo de "Continuar viendo" dentro de T-Max). */
export function forgetWatchNext(keys: string[]): void {
  for (const k of keys) TmaxTv?.watchNextRemove?.(k);
}

// ---------- abrir al encender ----------
export async function getBootLaunch(): Promise<boolean> {
  return (await getSetting('tvBootLaunch').catch(() => null)) === 'on';
}

export async function setBootLaunch(on: boolean): Promise<void> {
  await setSetting('tvBootLaunch', on ? 'on' : 'off');
  TmaxTv?.setBootLaunch?.(on);
}

/** Si Android deja que T-Max se abra solo (permiso "Mostrar sobre otras apps"). */
export function bootAllowed(): boolean {
  return !!TmaxTv?.bootLaunchAllowed?.();
}
