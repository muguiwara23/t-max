// Piezas de Ajustes de la TV: los cuadros de la entrada y las filas que se cambian con ← →, con la explicación al lado.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, TVFocusGuideView, View } from 'react-native';

import { colors, radius } from '@shared/theme';
import Icon, { type IconName } from '@shared/ui/Icon';
import { T } from '@shared/ui/kit';

import { setCapture, useRemote } from './remote';

export interface Tile<K extends string> { id: K; icon: IconName; title: string; sub: string }

const COLS = 5;

/** Los cuadros. `aim` = el que recibe la selección al abrir (el último al que se entró). */
export function TvTiles<K extends string>({ tiles, aim, onOpen }: { tiles: Tile<K>[]; aim: K | null; onOpen: (id: K) => void }) {
  const at = Math.max(0, tiles.findIndex((t) => t.id === aim));
  const rows = Array.from({ length: Math.ceil(tiles.length / COLS) }, (_, i) => tiles.slice(i * COLS, i * COLS + COLS));
  return (
    <View style={{ gap: 12 }}>
      {rows.map((row, r) => (
        <View key={r} style={{ flexDirection: 'row', gap: 12 }}>
          {row.map((t, c) => (
            <Pressable key={t.id} accessibilityLabel={t.title} hasTVPreferredFocus={r * COLS + c === at} onPress={() => onOpen(t.id)}
              style={({ focused }) => [styles.tile, focused && styles.focus]}>
              {({ focused }) => (
                <>
                  <Icon name={t.icon} size={25} color={focused ? colors.onAccent : colors.accent} />
                  <View style={{ gap: 2 }}>
                    <T weight="bold" lines={1} style={styles.tileTitle} color={focused ? colors.onAccent : colors.text}>{t.title}</T>
                    <T kind="caption" lines={1} color={focused ? colors.onAccent : colors.textSecondary}>{t.sub}</T>
                  </View>
                </>
              )}
            </Pressable>
          ))}
          {Array.from({ length: COLS - row.length }, (_, i) => <View key={`v${i}`} style={{ flex: 1 }} />)}
        </View>
      ))}
    </View>
  );
}

/** Al abrir una pantalla de Ajustes, la selección cae en lo primero que se pueda tocar. */
export function FocusStart({ children }: { children: ReactNode }) {
  const ref = useRef<View>(null);
  useEffect(() => {
    const go = () => (ref.current as unknown as { requestTVFocus?: () => void } | null)?.requestTVFocus?.();
    // Algunas pantallas leen sus datos antes de dibujar sus botones: se pide otra vez (autoFocus respeta dónde estabas).
    const t = [60, 350].map((ms) => setTimeout(go, ms));
    return () => t.forEach(clearTimeout);
  }, []);
  return <TVFocusGuideView ref={ref as never} autoFocus style={{ gap: 12 }}>{children}</TVFocusGuideView>;
}

export interface OptionRow {
  id: string;
  label: string;
  options: readonly { v: string; label: string; color?: string }[];
  value: string;
  onPick: (v: string) => void;
  help: string | readonly string[];
}

/** Arma las opciones de una fila con su tabla de nombres. */
export const labelled = <K extends string>(values: readonly K[], names: Record<K, string>) => values.map((v) => ({ v, label: names[v] }));
export const ON_OFF = [{ v: 'on', label: 'Encendido' }, { v: 'off', label: 'Apagado' }] as const;

/** Filas «‹ valor ›»: ← → cambia, OK pasa al siguiente, ↑ ↓ otra fila. A la derecha, para qué sirve la que está elegida. */
export function TvOptions({ rows, first }: { rows: OptionRow[]; first?: boolean }) {
  const on = useRef<string | null>(null);
  const [cur, setCur] = useState(rows[0]?.id ?? null);
  useEffect(() => () => {
    if (on.current) setCapture('none');
  }, []);
  const change = (row: OptionRow, dir: 1 | -1, wrap?: boolean) => {
    const i = row.options.findIndex((o) => o.v === row.value);
    const n = row.options.length;
    const to = wrap ? (i + dir + n) % n : Math.min(n - 1, Math.max(0, i + dir));
    if (to !== i) row.onPick(row.options[to]!.v);
  };
  useRemote((e) => {
    const row = rows.find((x) => x.id === on.current);
    if (!row || e.action !== 'down') return;
    if (e.key === 'left') change(row, -1);
    else if (e.key === 'right') change(row, 1);
    else if (e.key === 'select' && e.repeat === 0) change(row, 1, true);
  });
  const shown = rows.find((x) => x.id === cur) ?? rows[0];
  const help = typeof shown?.help === 'string' ? [shown.help] : shown?.help ?? [];
  return (
    <View style={{ flexDirection: 'row', gap: 28, alignItems: 'flex-start' }}>
      <View style={{ width: 450, gap: 7 }}>
        {rows.map((row, i) => {
          const o = row.options.find((x) => x.v === row.value);
          return (
            <Pressable key={row.id} accessibilityLabel={`${row.label}: ${o?.label ?? ''}`} hasTVPreferredFocus={first && i === 0}
              onFocus={() => { on.current = row.id; setCur(row.id); setCapture('selectH'); }}
              onBlur={() => { if (on.current === row.id) { on.current = null; setCapture('none'); } }}
              style={({ focused }) => [styles.row, focused && styles.focus]}>
              {({ focused }) => (
                <>
                  <T weight="semibold" lines={1} style={{ flex: 1 }} color={focused ? colors.onAccent : colors.text}>{row.label}</T>
                  {o?.color ? <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: o.color, borderWidth: focused ? 1 : 0, borderColor: colors.onAccent }} /> : null}
                  <T weight={focused ? 'bold' : 'medium'} lines={1} color={focused ? colors.onAccent : colors.textSecondary}>‹  {o?.label ?? '—'}  ›</T>
                </>
              )}
            </Pressable>
          );
        })}
      </View>
      {shown ? (
        <View style={styles.help}>
          <T kind="title" weight="bold">{shown.label}</T>
          {help.map((t, i) => <T key={i} kind="label" color={colors.textSecondary} style={{ lineHeight: 18 }}>{t}</T>)}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  tile: { flex: 1, height: 122, borderRadius: 12, padding: 14, justifyContent: 'space-between', alignItems: 'flex-start', backgroundColor: colors.panel },
  tileTitle: { fontSize: 15, lineHeight: 19 },
  focus: { backgroundColor: colors.accent },
  row: { height: 44, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, borderRadius: 9, backgroundColor: colors.raised },
  help: { flex: 1, gap: 8, padding: 20, borderRadius: radius.md, backgroundColor: colors.panel },
});
