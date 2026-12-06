// Piezas comunes de los dos reproductores de T-Max TV (canales y películas/series):
// botones redondos con su nombre al tener la selección, una barra de tiempo que se puede recorrer,
// un panel lateral a la derecha (Audio y subtítulos · Más) y el sombreado arriba/abajo.
import { Pressable, ScrollView, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { colors, radius } from '@shared/theme';
import Icon, { type IconName } from '@shared/ui/Icon';
import { T } from '@shared/ui/kit';

import { FocusTrap } from './ui';

/**
 * Sombreado hacia el borde: un degradado continuo dibujado con SVG (antes eran franjas y se notaban los
 * escalones). La curva baja rápido al principio y se desvanece suave, como en los reproductores comerciales.
 */
export function Fade({ edge, height }: { edge: 'top' | 'bottom'; height: number }) {
  const id = `fade-${edge}`;
  return (
    <View pointerEvents="none" style={[styles.fade, edge === 'top' ? { top: 0 } : { bottom: 0 }, { height }]}>
      <Svg width="100%" height="100%">
        <Defs>
          <LinearGradient id={id} x1="0" y1={edge === 'top' ? '0' : '1'} x2="0" y2={edge === 'top' ? '1' : '0'}>
            {FADE_STOPS.map(([o, a]) => <Stop key={o} offset={o} stopColor="#000" stopOpacity={a} />)}
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${id})`} />
      </Svg>
    </View>
  );
}
const FADE_STOPS: [number, number][] = [[0, 0.88], [0.2, 0.74], [0.4, 0.55], [0.6, 0.33], [0.8, 0.13], [1, 0]];

/** Botón redondo del reproductor. El nombre aparece debajo solo cuando tiene la selección. */
export function CtlButton({ icon, glyph, label, onPress, first, active, big, onFocus }: {
  icon?: IconName;
  /** Para lo que no tiene ícono (p. ej. "10"). */
  glyph?: string;
  label: string;
  onPress: () => void;
  first?: boolean;
  active?: boolean;
  big?: boolean;
  onFocus?: () => void;
}) {
  const size = big ? 50 : 40;
  return (
    <Pressable hasTVPreferredFocus={first} onPress={onPress} onFocus={onFocus} accessibilityLabel={label} style={styles.ctlWrap}>
      {({ focused }) => (
        <>
          <View style={[styles.ctl, { width: size, height: size, borderRadius: size / 2 }, active && styles.ctlActive, focused && styles.ctlFocus]}>
            {icon ? <Icon name={icon} size={big ? 24 : 19} color={focused ? colors.onAccent : active ? colors.accent : colors.text} /> : null}
            {glyph ? <T kind="label" weight="bold" color={focused ? colors.onAccent : colors.text}>{glyph}</T> : null}
          </View>
          <T kind="caption" weight="semibold" lines={1} color={focused ? colors.text : 'transparent'} style={styles.ctlLabel}>{label}</T>
        </>
      )}
    </Pressable>
  );
}

/** Barra de tiempo. Si `focusable`, se puede seleccionar (con ↑ desde los botones) y recorrer con ← →. */
export function Scrubber({ pct, left, right, focusable, onFocus, onBlur, onPress, marker }: {
  pct: number;
  left: string;
  right: string;
  focusable?: boolean;
  onFocus?: () => void;
  onBlur?: () => void;
  onPress?: () => void;
  /** Texto sobre el punto (p. ej. el tiempo al que se va a saltar). */
  marker?: string | null;
}) {
  const p = Math.max(0, Math.min(100, pct));
  return (
    <Pressable focusable={!!focusable} onFocus={onFocus} onBlur={onBlur} onPress={onPress} style={styles.scrubWrap}>
      {({ focused }) => (
        <>
          <T kind="label" color={colors.textSecondary} style={styles.time}>{left}</T>
          <View style={{ flex: 1, justifyContent: 'center', height: 34 }}>
            <View style={[styles.track, focused && { height: 8, borderRadius: 4 }]}>
              <View style={[styles.fill, { width: `${p}%` }, focused && { height: 8 }]} />
            </View>
            {focused ? <View style={[styles.knob, { left: `${p}%` }]} /> : null}
            {focused && marker ? (
              <View style={[styles.marker, { left: `${p}%` }]}><T kind="caption" weight="bold" color={colors.onAccent}>{marker}</T></View>
            ) : null}
          </View>
          <T kind="label" color={colors.textSecondary} style={[styles.time, { textAlign: 'right' }]}>{right}</T>
        </>
      )}
    </Pressable>
  );
}

/** Panel a la derecha. La selección se queda adentro hasta cerrarlo con Atrás. */
export function Sheet({ title, hint, children, width = 400, style }: {
  title: string;
  hint?: string;
  children: React.ReactNode;
  width?: number;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <FocusTrap style={[styles.sheet, { width }, style]}>
      <T kind="title" weight="bold">{title}</T>
      {hint ? <T kind="caption" color={colors.textTertiary}>{hint}</T> : null}
      <View style={{ flex: 1, marginTop: 10 }}>{children}</View>
    </FocusTrap>
  );
}

/** Fila de un panel: nombre a la izquierda y su valor a la derecha (OK cambia el valor). */
export function SheetRow({ label, value, on, onPress, first, danger }: {
  label: string;
  value?: string;
  on?: boolean;
  onPress: () => void;
  first?: boolean;
  danger?: boolean;
}) {
  return (
    <Pressable hasTVPreferredFocus={first} onPress={onPress} style={({ focused }) => [styles.row, focused && styles.rowFocus]}>
      {({ focused }) => (
        <>
          <T kind="label" weight="semibold" lines={1} style={{ flex: 1 }} color={focused ? colors.onAccent : danger ? colors.danger : on ? colors.accent : colors.text}>{label}</T>
          {value ? <T kind="label" lines={1} color={focused ? colors.onAccent : colors.textSecondary}>{value}</T> : null}
          {on ? <Icon name="check" size={16} color={focused ? colors.onAccent : colors.accent} /> : null}
        </>
      )}
    </Pressable>
  );
}

/** Columna con desplazamiento para un panel (p. ej. la lista de pistas de audio). */
export function SheetList({ title, children }: { title?: string; children: React.ReactNode }) {
  return (
    <View style={{ flex: 1 }}>
      {title ? <T kind="caption" weight="bold" color={colors.textSecondary} style={{ marginBottom: 6 }}>{title.toUpperCase()}</T> : null}
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ gap: 4, paddingBottom: 12 }}>{children}</ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  fade: { position: 'absolute', left: 0, right: 0 },
  ctlWrap: { alignItems: 'center', width: 70 },
  ctl: { alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.12)' },
  ctlActive: { borderWidth: 2, borderColor: colors.accent },
  ctlFocus: { backgroundColor: colors.accent, transform: [{ scale: 1.08 }] },
  ctlLabel: { marginTop: 5, width: 140, textAlign: 'center' },
  scrubWrap: { flexDirection: 'row', alignItems: 'center', gap: 14, borderRadius: radius.md, paddingHorizontal: 6 },
  time: { width: 76, fontVariant: ['tabular-nums'] },
  track: { height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.25)', overflow: 'hidden' },
  fill: { height: 5, backgroundColor: colors.accent },
  knob: { position: 'absolute', width: 20, height: 20, marginLeft: -10, borderRadius: 10, backgroundColor: colors.text, top: 7 },
  marker: { position: 'absolute', bottom: 30, marginLeft: -34, width: 68, alignItems: 'center', paddingVertical: 3, borderRadius: 6, backgroundColor: colors.accent },
  // Panel flotante: separado de las orillas y con esquinas redondeadas.
  sheet: { position: 'absolute', right: 20, top: 20, bottom: 20, padding: 24, paddingTop: 26, borderRadius: radius.xl, backgroundColor: 'rgba(16,18,22,0.95)' },
  row: { height: 44, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, borderRadius: radius.md },
  rowFocus: { backgroundColor: colors.accent },
});
