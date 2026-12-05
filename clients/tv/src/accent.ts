// Color de acento y tamaño de letra elegidos en Ajustes. Se aplica al arrancar, ANTES de cargar las pantallas, porque
// sus estilos toman el color una sola vez; por eso un cambio se ve al volver a abrir la app.
import { getSetting } from '@shared/data/db';
import { colors } from '@shared/theme';

import { ACCENT_HEX, type Accent } from './tvPrefs';

export function applyAccent(a: Accent): void {
  const hex = ACCENT_HEX[a] ?? ACCENT_HEX.lima;
  const c = colors as unknown as Record<string, string>;
  c.accent = hex;
  c.accentPressed = hex;
  c.accentSoft = `${hex}26`;
}

/** Lee el acento guardado (sin esperar más de 1.5 s) y lo aplica. Nunca falla. */
export async function applySavedAccent(): Promise<void> {
  try {
    const v = await Promise.race([getSetting('tvAccent'), new Promise<null>((r) => setTimeout(() => r(null), 1500))]);
    if (v && v in ACCENT_HEX) applyAccent(v as Accent);
    const f = await getSetting('tvFontSize').catch(() => null);
    (globalThis as { __tmaxLargeText?: boolean }).__tmaxLargeText = f === 'large';
  } catch {
    // se queda el color de siempre
  }
}
