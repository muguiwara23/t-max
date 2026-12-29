// Ajustes por fuente y estilo de subtítulos: tipos, valores por omisión y traducción a mpv.
// Sin dependencias de React Native: se prueba en Node (test/settings.test.ts).

export type SubSize = 'xsmall' | 'small' | 'medium' | 'large' | 'xlarge';
export type SubColor = 'white' | 'yellow' | 'cyan' | 'green';
/** soft = "sombra suave": una caja difuminada detrás del texto (bordes degradados, no duros). */
export type SubBackground = 'outline' | 'box' | 'soft' | 'none';
export type SubOpacity = 25 | 50 | 75 | 100;

export interface SubStyle {
  size: SubSize;
  color: SubColor;
  background: SubBackground;
  /** Posición vertical: 100 = pegado abajo. */
  position: number;
  bold: boolean;
  /** Opacidad del fondo (caja o sombra suave), en %. */
  opacity: SubOpacity;
}

export const DEFAULT_SUB_STYLE: SubStyle = { size: 'medium', color: 'white', background: 'outline', position: 95, bold: false, opacity: 75 };
export const SUB_SIZES: SubSize[] = ['xsmall', 'small', 'medium', 'large', 'xlarge'];
export const SUB_SIZE_LABEL: Record<SubSize, string> = { xsmall: 'Muy chico', small: 'Chico', medium: 'Normal', large: 'Grande', xlarge: 'Muy grande' };
export const SUB_COLOR_LABEL: Record<SubColor, string> = { white: 'Blanco', yellow: 'Amarillo', cyan: 'Celeste', green: 'Verde' };
export const SUB_BG_LABEL: Record<SubBackground, string> = { outline: 'Contorno', box: 'Caja oscura', soft: 'Sombra suave', none: 'Nada' };
export const SUB_OPACITIES: SubOpacity[] = [25, 50, 75, 100];

export interface SourceSettings {
  /** 'global' = usar el ajuste general del reproductor. */
  format?: 'global' | 'auto' | 'ts' | 'm3u8';
  /** User-Agent propio para esta fuente (vacío = el de siempre). */
  userAgent?: string;
  /** Corrección manual de la guía en horas (p. ej. -1, +2). */
  epgOffsetHours?: number;
  /** Actualizar sola cada N horas al abrir la app (0 = nunca). */
  autoRefreshHours?: number;
  /** Estilo de subtítulos solo para esta fuente (null = el general). */
  subStyle?: SubStyle | null;
  /** Jellyfin: perfil de T-Max que comparte favoritos y avance con el servidor ('' = apagado). */
  syncProfile?: string;
  /** Jellyfin: calidad máxima en Mbps; lo que la pase lo convierte el servidor (0 = siempre el original). */
  maxMbps?: number;
}

export const JELLYFIN_LIMITS = [0, 40, 20, 10, 6, 3];
export const limitLabel = (mbps: number | undefined): string => (mbps ? `Hasta ${mbps} Mbps` : 'Original, sin convertir');

// Tamaño de letra de mpv (relativo a una imagen de 720 de alto: crece o se achica con la pantalla).
const SIZE: Record<SubSize, number> = { xsmall: 28, small: 34, medium: 44, large: 56, xlarge: 70 };
export const SUB_COLOR: Record<SubColor, string> = { white: '#FFFFFF', yellow: '#FFE45C', cyan: '#4DE1FF', green: '#6BFF6B' };
const COLOR = SUB_COLOR;
/** Opacidad → los dos dígitos de transparencia de mpv (#AARRGGBB). */
const alpha = (o: SubOpacity) => Math.round((o / 100) * 255).toString(16).toUpperCase().padStart(2, '0');

export function normalizeSubStyle(raw: unknown): SubStyle {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<SubStyle>;
  return {
    size: r.size && r.size in SIZE ? r.size : DEFAULT_SUB_STYLE.size,
    color: r.color && r.color in COLOR ? r.color : DEFAULT_SUB_STYLE.color,
    background: r.background === 'box' || r.background === 'soft' || r.background === 'none' || r.background === 'outline' ? r.background : DEFAULT_SUB_STYLE.background,
    position: typeof r.position === 'number' && r.position >= 70 && r.position <= 100 ? Math.round(r.position) : DEFAULT_SUB_STYLE.position,
    bold: !!r.bold,
    opacity: r.opacity === 25 || r.opacity === 50 || r.opacity === 75 || r.opacity === 100 ? r.opacity : DEFAULT_SUB_STYLE.opacity,
  };
}

/** Propiedades de mpv para un estilo (texto plano: SRT/VTT; los ASS conservan su propio estilo). */
export function subStyleToMpv(style: SubStyle): [string, string][] {
  const s = normalizeSubStyle(style);
  const box = s.background === 'box';
  const soft = s.background === 'soft';
  const a = alpha(s.opacity);
  return [
    ['sub-font-size', String(SIZE[s.size])],
    ['sub-color', COLOR[s.color]],
    ['sub-bold', s.bold ? 'yes' : 'no'],
    ['sub-pos', String(s.position)],
    // Caja: una sola caja detrás de todo el subtítulo. Sombra suave: libass dibuja una caja ajustada a cada
    // línea (opaque-box, con el color del contorno) y la difumina (sub-blur): bordes degradados, no duros.
    ['sub-border-style', box ? 'background-box' : soft ? 'opaque-box' : 'outline-and-shadow'],
    // Formato de mpv con transparencia: #AARRGGBB.
    ['sub-back-color', box ? `#${a}000000` : '#00000000'],
    ['sub-outline-size', s.background === 'outline' ? '2.5' : soft ? '8' : '0'],
    ['sub-outline-color', soft ? `#${a}000000` : '#FF000000'],
    ['sub-shadow-offset', s.background === 'outline' ? '1' : '0'],
    ['sub-blur', soft ? '7' : '0'],
  ];
}

export function normalizeSourceSettings(raw: unknown): SourceSettings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as SourceSettings;
  const fmt = r.format === 'auto' || r.format === 'ts' || r.format === 'm3u8' ? r.format : 'global';
  const off = Number(r.epgOffsetHours);
  const auto = Number(r.autoRefreshHours);
  const max = Number(r.maxMbps);
  return {
    format: fmt,
    userAgent: typeof r.userAgent === 'string' ? r.userAgent.trim().slice(0, 300) : '',
    epgOffsetHours: Number.isFinite(off) ? Math.max(-12, Math.min(14, Math.round(off * 2) / 2)) : 0,
    autoRefreshHours: Number.isFinite(auto) && auto > 0 ? Math.min(168, Math.round(auto)) : 0,
    subStyle: r.subStyle ? normalizeSubStyle(r.subStyle) : null,
    ...(typeof r.syncProfile === 'string' && r.syncProfile ? { syncProfile: r.syncProfile.slice(0, 60) } : {}),
    ...(Number.isFinite(max) && max > 0 ? { maxMbps: Math.min(200, Math.round(max)) } : {}),
  };
}

/** ¿Toca actualizar sola esta fuente? */
/** Una lista que lleva más de 1 día sin actualizarse con éxito merece un aviso. */
export const STALE_MS = 24 * 3600000;
export function isStale(lastRefresh: number | null, now: number): boolean {
  return !lastRefresh || now - lastRefresh > STALE_MS;
}

export function needsAutoRefresh(settings: SourceSettings, lastRefresh: number | null, now: number): boolean {
  const h = settings.autoRefreshHours ?? 0;
  if (h <= 0) return false;
  return !lastRefresh || now - lastRefresh >= h * 3600000;
}
