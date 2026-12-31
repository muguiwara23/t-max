// Listas de TV en vivo dibujadas por Android (Kotlin y Compose). La selección se mueve allá mismo, sin esperar a
// JavaScript; aquí llegan solo los avisos: dónde quedó y qué se pidió (OK, mantener OK, entrar).
import { requireNativeViewManager } from 'expo-modules-core';
import { useCallback, useRef, type ComponentType } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';

import { colors, type } from '@shared/theme';

import { TV } from './tvTheme';

/** Pedido para llevar la selección a una fila. `seq` nuevo = pedido nuevo; `list` vacío = la que esté; `id` vacío = la primera. */
export interface ListAim { seq: number; list: string; id: string }
export const nextAim = (a: ListAim | null, id = '', list = ''): ListAim => ({ seq: (a?.seq ?? 0) + 1, list, id });

export interface ListAction {
  list: string;
  id: string;
  /** focus = la selección llegó aquí · press = OK · longPress = mantener OK · enter = → sobre un grupo. */
  kind: 'focus' | 'press' | 'longPress' | 'enter';
  /** Hora del programa que se recorre en la guía, o null. */
  t: number | null;
}

interface NativeProps {
  kind: string;
  look: string;
  listId: string;
  rows: string;
  progs: string;
  activeId: string;
  aim: string;
  style?: StyleProp<ViewStyle>;
  onAction: (e: { nativeEvent: { list: string; id: string; kind: ListAction['kind']; t: number } }) => void;
  onVisible: (e: { nativeEvent: { list: string; first: number; last: number } }) => void;
  onCursor: (e: { nativeEvent: { list: string; t: number; shift: number } }) => void;
}
const Native: ComponentType<NativeProps> = requireNativeViewManager('TmaxLists');

// Mismas medidas, letras y colores que el resto de la TV (se leen una vez: el tema se aplica antes de abrir esta pantalla).
const LOOK = JSON.stringify({
  rowH: TV.rowH, chanW: TV.chanW, timeH: TV.timeH, pxPerMin: TV.pxPerMin, label: type.label[0], caption: type.caption[0],
  accent: colors.accent, onAccent: colors.onAccent, panel: colors.panel, raised: colors.raised,
  text: colors.text, textSecondary: colors.textSecondary, textTertiary: colors.textTertiary,
});
const at = (t: number) => (t >= 0 ? t : null);

export default function NativeList(p: {
  kind: 'guide' | 'groups' | 'sideGroups' | 'sideChannels';
  listId: string;
  rows: string;
  progs?: string;
  activeId?: string | null;
  aim?: ListAim | null;
  style?: StyleProp<ViewStyle>;
  onAction: (e: ListAction) => void;
  /** Filas a la vista cuando la lista se detiene un momento. */
  onVisible?: (list: string, first: number, last: number) => void;
  onCursor?: (t: number | null, shift: number) => void;
}) {
  const last = useRef(p);
  last.current = p;
  const onAction = useCallback<NativeProps['onAction']>(({ nativeEvent: e }) => last.current.onAction({ list: e.list, id: e.id, kind: e.kind, t: at(e.t) }), []);
  const onVisible = useCallback<NativeProps['onVisible']>(({ nativeEvent: e }) => last.current.onVisible?.(e.list, e.first, e.last), []);
  const onCursor = useCallback<NativeProps['onCursor']>(({ nativeEvent: e }) => last.current.onCursor?.(at(e.t), e.shift), []);
  return (
    <Native kind={p.kind} look={LOOK} listId={p.listId} rows={p.rows} progs={p.progs ?? ''} activeId={p.activeId ?? ''}
      aim={p.aim ? [p.aim.seq, p.aim.list, p.aim.id].join('\u001f') : ''} style={p.style} onAction={onAction} onVisible={onVisible} onCursor={onCursor} />
  );
}
