// Cuadros automáticos (AFR): con la opción encendida, al ver algo en pantalla completa la TV cambia a la
// frecuencia del video (una película de 24 cuadros se ve sin tirones a 24 Hz). Solo si la pantalla
// ofrece esa frecuencia en la misma resolución; si no, no pasa nada. Al salir vuelve a la normal.
import type { VideoPlayer } from 'expo-video';

import { TmaxTv } from '../modules/tmax-tv';

let owner: object | null = null;

export function displayModes(): string[] {
  try {
    return TmaxTv?.displayModes?.() ?? [];
  } catch {
    return [];
  }
}

/** Pide la frecuencia para `fps` (0 = volver a la normal). `who` evita que un reproductor quite la de otro. */
export function setFrameRate(who: object, fps: number): void {
  if (fps <= 0 && owner !== who) return;
  owner = fps > 0 ? who : null;
  try {
    TmaxTv?.setFrameRate?.(fps > 0 ? fps : 0);
  } catch {
    // versión nativa sin AFR
  }
}

/** Lee los cuadros por segundo del video que suena en ExoPlayer (null si el canal no los informa). */
export function exoFps(player: VideoPlayer): number | null {
  try {
    const f = player.videoTrack?.frameRate;
    return f && f > 1 && f < 121 ? f : null;
  } catch {
    return null;
  }
}
