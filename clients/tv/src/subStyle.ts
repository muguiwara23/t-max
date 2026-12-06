// Estilo de los subtítulos de T-Max TV (Ajustes → Películas y series → Subtítulos).
// Se guarda por perfil (ajuste "tvSubStyle") y se manda a la capa nativa que dibuja los subtítulos
// (modules/tmax-tv/…/TmaxSubs.kt). Todas las medidas son fracciones de la altura del video.
import { getSetting, setSetting } from '@shared/data/db';

import { TmaxTv } from '../modules/tmax-tv';

export interface SubStyle {
  size: 'xsmall' | 'small' | 'normal' | 'large' | 'xlarge';
  /** 'medium' | 'semibold' | 'system' o el nombre de archivo de una fuente agregada. */
  font: string;
  color: 'white' | 'yellow' | 'cyan' | 'green';
  bg: 'outline' | 'box' | 'soft';
  /** Opacidad del fondo (caja o sombra suave), 0–100. */
  opacity: 25 | 50 | 75 | 100;
  pos: 'low' | 'normal' | 'high';
}

export const SUB_DEFAULT: SubStyle = { size: 'normal', font: 'medium', color: 'white', bg: 'outline', opacity: 75, pos: 'normal' };

/**
 * Tamaño de la letra = fracción del alto de la pantalla (no es fijo: en una TV de 24" o de 65" ocupa la misma
 * proporción). En 1.10 Normal era 5.5 % y se veía grande; ahora 4.4 % (≈ 48 px en 1080p), con pasos más finos.
 */
const SIZE = { xsmall: 0.034, small: 0.039, normal: 0.044, large: 0.052, xlarge: 0.062 } as const;
/** Distancia desde abajo (fracción del alto). */
const POS = { low: 0.04, normal: 0.08, high: 0.14 } as const;
/** Colores que se leen bien sobre cualquier imagen (los que permite la BBC). */
const COLOR = { white: '#FFFFFF', yellow: '#FFE14D', cyan: '#4DE1FF', green: '#6BFF6B' } as const;

export const SUB_LABEL = {
  size: { xsmall: 'Muy chico', small: 'Chico', normal: 'Normal', large: 'Grande', xlarge: 'Muy grande' },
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

const BUILT_IN_FONTS = ['medium', 'semibold', 'system'];
const NEXT: { [K in 'size' | 'color' | 'bg' | 'pos']: string[] } = {
  size: Object.keys(SUB_LABEL.size),
  color: Object.keys(SUB_LABEL.color),
  bg: Object.keys(SUB_LABEL.bg),
  pos: Object.keys(SUB_LABEL.pos),
};
/** El siguiente valor de una opción (para el menú del reproductor, donde OK avanza y al final vuelve al inicio). */
export function nextSub(s: SubStyle, key: 'size' | 'color' | 'bg' | 'pos' | 'opacity' | 'font'): SubStyle {
  const ring = (list: readonly string[], cur: string) => list[(list.indexOf(cur) + 1) % list.length]!;
  if (key === 'opacity') return { ...s, opacity: Number(ring(['25', '50', '75', '100'], String(s.opacity))) as SubStyle['opacity'] };
  if (key === 'font') return { ...s, font: ring([...BUILT_IN_FONTS, ...(TmaxTv?.subFonts?.() ?? [])], s.font) };
  return { ...s, [key]: ring(NEXT[key], s[key]) } as SubStyle;
}
