// Estilo de los subtítulos de T-Max TV (Ajustes → Películas y series → Subtítulos).
// Se guarda por perfil (ajuste "tvSubStyle") y se manda a la capa nativa que dibuja los subtítulos
// (modules/tmax-tv/…/TmaxSubs.kt). Todas las medidas son fracciones de la altura del video.
import { getSetting, setSetting } from '@shared/data/db';

import { TmaxTv } from '../modules/tmax-tv';

export interface SubStyle {
  size: 'small' | 'normal' | 'large' | 'xlarge';
  /** 'medium' | 'semibold' | 'system' o el nombre de archivo de una fuente agregada. */
  font: string;
  color: 'white' | 'yellow' | 'cyan' | 'green';
  bg: 'outline' | 'box' | 'soft';
  /** Opacidad del fondo (caja o sombra suave), 0–100. */
  opacity: 25 | 50 | 75 | 100;
  pos: 'low' | 'normal' | 'high';
}

export const SUB_DEFAULT: SubStyle = { size: 'normal', font: 'medium', color: 'white', bg: 'outline', opacity: 75, pos: 'normal' };

/** Tamaño de la letra (fracción del alto del video): Normal ≈ 8 % de alto de línea, como recomiendan las guías. */
const SIZE = { small: 0.045, normal: 0.055, large: 0.065, xlarge: 0.075 } as const;
/** Distancia desde abajo (fracción del alto). */
const POS = { low: 0.04, normal: 0.08, high: 0.14 } as const;
/** Colores que se leen bien sobre cualquier imagen (los que permite la BBC). */
const COLOR = { white: '#FFFFFF', yellow: '#FFE14D', cyan: '#4DE1FF', green: '#6BFF6B' } as const;

export const SUB_LABEL = {
  size: { small: 'Chico', normal: 'Normal', large: 'Grande', xlarge: 'Muy grande' },
  color: { white: 'Blanco', yellow: 'Amarillo', cyan: 'Cian', green: 'Verde' },
  bg: { outline: 'Contorno', box: 'Caja', soft: 'Sombra suave' },
  pos: { low: 'Más abajo', normal: 'Normal', high: 'Más arriba' },
} as const;
export const SUB_FONT_LABEL: Record<string, string> = { medium: 'Noto Sans Medium', semibold: 'Noto Sans SemiBold', system: 'La del sistema' };
/** Nombre para mostrar de una fuente (las agregadas, sin la extensión). */
export const fontLabel = (f: string) => SUB_FONT_LABEL[f] ?? f.replace(/\.(ttf|otf)$/i, '');

export async function loadSubStyle(): Promise<SubStyle> {
  try {
    const v = JSON.parse((await getSetting('tvSubStyle')) || '{}') as Partial<SubStyle>;
    return { ...SUB_DEFAULT, ...v };
  } catch {
    return { ...SUB_DEFAULT };
  }
}

/** Lo que entiende la parte nativa. */
export function subStyleJson(s: SubStyle): string {
  return JSON.stringify({
    size: SIZE[s.size] ?? SIZE.normal,
    font: s.font,
    color: COLOR[s.color] ?? COLOR.white,
    bg: s.bg,
    opacity: (s.opacity ?? 75) / 100,
    bottom: POS[s.pos] ?? POS.normal,
  });
}

export async function saveSubStyle(s: SubStyle): Promise<void> {
  await setSetting('tvSubStyle', JSON.stringify(s));
  TmaxTv?.setSubStyle?.(subStyleJson(s));
}

/** Al abrir la app y al cambiar de perfil: manda el estilo guardado a la parte nativa. */
export async function applySubStyle(): Promise<void> {
  const s = await loadSubStyle();
  // Si se borró la fuente agregada que estaba elegida, se vuelve a la de siempre.
  if (!['medium', 'semibold', 'system'].includes(s.font) && !(TmaxTv?.subFonts?.() ?? []).includes(s.font)) s.font = 'medium';
  TmaxTv?.setSubStyle?.(subStyleJson(s));
}

// Aviso de "llegó una fuente desde el celular" (para que Ajustes → Subtítulos la muestre sin salir).
const fontListeners = new Set<(name: string) => void>();
export function onSubFont(l: (name: string) => void): () => void {
  fontListeners.add(l);
  return () => fontListeners.delete(l);
}
export function subFontArrived(name: string): void {
  fontListeners.forEach((l) => l(name));
}
