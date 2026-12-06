// Ajustes → Películas y series → Subtítulos: tamaño, fuente, color, fondo, opacidad y posición, con vista
// previa dibujada por el mismo pintor nativo que usa el reproductor (así se ve exactamente igual).
// Cada fila se cambia con ← → (como en el diseño); ↑ ↓ pasan de una fila a otra.
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { colors, radius } from '@shared/theme';
import { T } from '@shared/ui/kit';

import { SubPreviewView, TmaxTv } from '../modules/tmax-tv';
import { PHONE_PORT } from './phone';
import { setCapture, useRemote } from './remote';
import { SUB_DEFAULT, SUB_LABEL, fontLabel, loadSubStyle, onSubFont, saveSubStyle, subStyleJson, type SubStyle } from './subStyle';

type RowId = 'size' | 'font' | 'color' | 'bg' | 'opacity' | 'pos';
const BUILT_IN = ['medium', 'semibold', 'system'];
const OPACITY = [25, 50, 75, 100] as const;

export default function TvSubSettings() {
  const [s, setS] = useState<SubStyle | null>(null);
  const [fonts, setFonts] = useState<string[]>([]);
  const [howTo, setHowTo] = useState(false);
  const on = useRef<RowId | null>(null);

  const readFonts = () => setFonts(TmaxTv?.subFonts?.() ?? []);
  useEffect(() => {
    void loadSubStyle().then(setS);
    readFonts();
    // Una fuente que llega desde el celular aparece de inmediato (y queda elegida).
    return onSubFont((name) => {
      readFonts();
      setS((cur) => {
        if (!cur || !name) return cur;
        const next = { ...cur, font: name };
        void saveSubStyle(next);
        return next;
      });
    });
  }, []);
  useEffect(() => () => {
    if (on.current) setCapture('none');
  }, []);

  const options = (id: RowId): string[] => {
    switch (id) {
      case 'size': return Object.keys(SUB_LABEL.size);
      case 'font': return [...BUILT_IN, ...fonts];
      case 'color': return Object.keys(SUB_LABEL.color);
      case 'bg': return Object.keys(SUB_LABEL.bg);
      case 'opacity': return OPACITY.map(String);
      case 'pos': return ['low', 'normal', 'high'];
    }
  };
  const change = (id: RowId, dir: 1 | -1) => {
    if (!s) return;
    const list = options(id);
    const cur = String(s[id]);
    const i = Math.max(0, list.indexOf(cur));
    const v = list[Math.min(list.length - 1, Math.max(0, i + dir))]!;
    if (v === cur) return;
    const next = { ...s, [id]: id === 'opacity' ? Number(v) : v } as SubStyle;
    setS(next);
    void saveSubStyle(next);
  };
  useRemote((e) => {
    const id = on.current;
    if (!id || e.action !== 'down') return;
    if (e.key === 'left') change(id, -1);
    else if (e.key === 'right') change(id, 1);
  });

  if (!s) return null;
  const value = (id: RowId): string => {
    switch (id) {
      case 'size': return SUB_LABEL.size[s.size];
      case 'font': return fontLabel(s.font);
      case 'color': return SUB_LABEL.color[s.color];
      case 'bg': return SUB_LABEL.bg[s.bg];
      case 'opacity': return `${s.opacity} %`;
      case 'pos': return SUB_LABEL.pos[s.pos];
    }
  };
  const row = (id: RowId, label: string) => (
    <Pressable
      key={id}
      onFocus={() => { on.current = id; setCapture('selectH'); }}
      onBlur={() => { if (on.current === id) { on.current = null; setCapture('none'); } }}
      style={({ focused }) => [styles.row, focused && styles.rowFocus]}>
      {({ focused }) => (
        <>
          <T kind="label" weight="semibold" style={{ flex: 1 }} color={focused ? colors.onAccent : colors.text}>{label}</T>
          <T kind="label" weight={focused ? 'bold' : 'medium'} lines={1} color={focused ? colors.onAccent : colors.textSecondary}>‹  {value(id)}  ›</T>
        </>
      )}
    </Pressable>
  );
  const custom = !BUILT_IN.includes(s.font);
  const ip = TmaxTv?.localIp?.() ?? '';

  return (
    <View style={styles.card}>
      <T kind="title" weight="bold">Subtítulos</T>
      <T kind="caption" color={colors.textSecondary}>
        Se guardan para este perfil. ← → cambia el valor; la vista previa se ve igual que en las películas.
      </T>
      <View style={styles.cols}>
        <View style={styles.list}>
          {row('size', 'Tamaño')}
          {row('font', 'Fuente')}
          <Pressable onPress={() => setHowTo((v) => !v)} style={({ focused }) => [styles.add, focused && styles.rowFocus]}>
            {({ focused }) => <T kind="label" weight="semibold" color={focused ? colors.onAccent : colors.textSecondary}>＋  Agregar fuente…</T>}
          </Pressable>
          {howTo ? (
            <T kind="caption" color={colors.textSecondary} style={{ paddingHorizontal: 6 }}>
              En tu celular abre {ip ? `http://${ip}:${PHONE_PORT}/control` : 'la página del control remoto'} (Ajustes → Configurar desde el celular)
              y toca «Enviar fuente para subtítulos». Elige un archivo .ttf u .otf: llega a la TV y queda elegida.
            </T>
          ) : null}
          {row('color', 'Color')}
          {row('bg', 'Fondo')}
          {s.bg !== 'outline' ? row('opacity', 'Opacidad del fondo') : null}
          {row('pos', 'Posición')}
          {custom ? (
            <Pressable
              onPress={() => {
                TmaxTv?.deleteSubFont?.(s.font);
                readFonts();
                const next = { ...s, font: 'medium' };
                setS(next);
                void saveSubStyle(next);
              }}
              style={({ focused }) => [styles.add, focused && styles.rowFocus]}>
              {({ focused }) => <T kind="label" weight="semibold" color={focused ? colors.onAccent : colors.textSecondary}>Quitar la fuente «{fontLabel(s.font)}»</T>}
            </Pressable>
          ) : null}
          <Pressable
            onPress={() => {
              const next = { ...SUB_DEFAULT };
              setS(next);
              void saveSubStyle(next);
            }}
            style={({ focused }) => [styles.add, focused && styles.rowFocus]}>
            {({ focused }) => <T kind="label" weight="semibold" color={focused ? colors.onAccent : colors.textSecondary}>Restablecer valores</T>}
          </Pressable>
        </View>
        <View style={styles.preview}>
          {/* Escena de ejemplo: un fondo claro, que es donde peor se leen los subtítulos. */}
          <Svg width="100%" height="100%" style={StyleSheet.absoluteFill}>
            <Defs>
              <LinearGradient id="scene" x1="0" y1="0" x2="1" y2="1">
                <Stop offset="0" stopColor="#5E7A8C" />
                <Stop offset="0.45" stopColor="#C9B48A" />
                <Stop offset="0.6" stopColor="#E8E2D0" />
                <Stop offset="1" stopColor="#3B4A57" />
              </LinearGradient>
            </Defs>
            <Rect x="0" y="0" width="100%" height="100%" fill="url(#scene)" />
          </Svg>
          {SubPreviewView ? (
            <SubPreviewView styleJson={subStyleJson(s)} style={StyleSheet.absoluteFill} />
          ) : (
            <T kind="caption" color={colors.text} style={{ margin: 12 }}>Actualiza la app para ver la vista previa.</T>
          )}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.panel, borderRadius: radius.xl, padding: 20, gap: 8 },
  cols: { flexDirection: 'row', gap: 20, alignItems: 'flex-start' },
  list: { width: 380, gap: 6 },
  row: { height: 42, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, borderRadius: radius.md, backgroundColor: colors.raised },
  rowFocus: { backgroundColor: colors.accent },
  add: { minHeight: 36, justifyContent: 'center', paddingHorizontal: 14, borderRadius: radius.md },
  // Sin overflow:hidden (en esta TV da problemas); el fondo y la vista previa ya miden lo mismo que el cuadro.
  preview: { width: 400, height: 225, backgroundColor: '#5E7A8C' },
});
