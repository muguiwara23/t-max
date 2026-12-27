// Piezas de interfaz de T-Max TV.
import { IS_PRO } from '@shared/edition';
import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, TVFocusGuideView, View, type StyleProp, type ViewStyle } from 'react-native';

import { colors, radius } from '@shared/theme';
import Icon, { type IconName } from '@shared/ui/Icon';
import { T } from '@shared/ui/kit';

import { TV } from './tvTheme';

export function TvButton({ label, onPress, primary, onFocus, first }: { label: string; onPress: () => void; primary?: boolean; onFocus?: () => void; first?: boolean }) {
  return (
    <Pressable hasTVPreferredFocus={first} onFocus={onFocus} onPress={onPress} style={({ focused }) => [styles.btn, primary && { backgroundColor: colors.accent }, focused && styles.btnFocus]}>
      {({ focused }) => <T kind="caption" weight="bold" color={focused || primary ? colors.onAccent : colors.text}>{label}</T>}
    </Pressable>
  );
}

export type Section = 'search' | 'live' | 'movies' | 'series' | 'plugins' | 'recordings';

/** Lo que la barra de íconos necesita de la app. */
export interface Nav {
  go: (s: Section) => void;
  /** Abrir un canal en TV en vivo (desde Buscar). */
  watch: (c: import('@shared/data/queries').ChannelItem) => void;
  refresh: () => void;
  add: () => void;
  settings: () => void;
  /** Multivista con este canal en el primer cuadro. */
  multi: (c: import('@shared/data/queries').ChannelItem) => void;
  /** Hay plugins encendidos: la barra muestra "Plugins". */
  hasPlugins?: boolean;
}

type RailItem = { id: Section | 'refresh' | 'add' | 'settings'; icon: IconName; label: string };
const ITEMS: RailItem[] = ([] as RailItem[]).concat([
  { id: 'search', icon: 'search', label: 'Buscar' },
  { id: 'live', icon: 'live', label: 'TV en vivo' },
  { id: 'movies', icon: 'movies', label: 'Películas' },
  { id: 'series', icon: 'series', label: 'Series' },
  { id: 'plugins', icon: 'puzzle', label: 'Plugins' },
  { id: 'recordings', icon: 'dvr', label: 'Grabaciones' },
  { id: 'refresh', icon: 'refresh', label: 'Actualizar listas' },
  { id: 'add', icon: 'plus', label: 'Agregar lista' },
  { id: 'settings', icon: 'settings', label: 'Ajustes' },
]).filter((x) => !(IS_PRO && x.id === 'add')); // T-MaxPro: no se agregan listas

/** Barra de íconos de la izquierda: todo junto arriba, para llegar rápido a cualquier sección. */
export function TvRail({ active, nav, onFocusItem }: { active: Section; nav: Nav; onFocusItem?: (label: string) => void }) {
  const run = (id: (typeof ITEMS)[number]['id']) => {
    if (id === 'refresh') nav.refresh();
    else if (id === 'add') nav.add();
    else if (id === 'settings') nav.settings();
    else if (id !== active) nav.go(id);
  };
  // Al entrar a la barra desde la derecha, la selección cae en el ícono de la sección actual.
  const [activeNode, setActiveNode] = useState<unknown>(null);
  return (
    <TrapV remember={false} target={activeNode} style={{ width: TV.railW, alignItems: 'center', gap: 6 }}>
      <T kind="body" weight="bold" color={colors.accent} style={{ marginBottom: 4 }}>T</T>
      {ITEMS.filter((it) => it.id !== 'plugins' || nav.hasPlugins).map((it) => {
        const on = it.id === active;
        return (
          <Pressable key={it.id} ref={on ? (setActiveNode as never) : undefined} accessibilityLabel={it.label} onFocus={() => onFocusItem?.(it.label)} onPress={() => run(it.id)}
            style={({ focused }) => [styles.rail, on && styles.railOn, focused && styles.btnFocus]}>
            {({ focused }) => <Icon name={it.icon} size={19} color={focused ? colors.onAccent : on ? colors.accent : colors.textSecondary} />}
          </Pressable>
        );
      })}
    </TrapV>
  );
}

const styles = StyleSheet.create({
  btn: { height: 26, paddingHorizontal: 12, borderRadius: radius.pill, backgroundColor: colors.raised, justifyContent: 'center' },
  btnFocus: { backgroundColor: colors.accent },
  rail: { width: 36, height: 36, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center' },
  railOn: { backgroundColor: colors.raised },
});

/**
 * Encierra el foco: mientras este bloque está en pantalla, las flechas no pueden sacar la selección
 * de él (se usa en menús, paneles y diálogos para que no se "escape" a lo que está detrás).
 */
export function FocusTrap({ style, children }: { style?: StyleProp<ViewStyle>; children: React.ReactNode }) {
  return (
    <TVFocusGuideView autoFocus trapFocusUp trapFocusDown trapFocusLeft trapFocusRight style={style}>
      {children}
    </TVFocusGuideView>
  );
}

/**
 * Columna con tope arriba y abajo: al llegar al final de una lista (grupos, canales, categorías,
 * pósters) la selección se queda ahí en lugar de brincar a otra parte de la pantalla. Izquierda y
 * derecha sí salen. Al volver a entrar, regresa al último elemento que tuvo la selección.
 */
export function TrapV({ style, children, remember = true, target }: {
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
  remember?: boolean;
  /** Al entrar a la columna desde un lado, la selección cae aquí (p. ej. el grupo o canal actual). */
  target?: unknown;
}) {
  return (
    <TVFocusGuideView autoFocus={remember} trapFocusUp trapFocusDown destinations={target ? ([target] as never) : undefined} style={style}>
      {children}
    </TVFocusGuideView>
  );
}

/**
 * Foco inicial de una lista, de un solo uso: se pide al abrir y se desarma en cuanto algo de la lista
 * recibe la selección. Así, si la lista se vuelve a dibujar, no se roba la selección de donde estés.
 */
export function useFirstFocus(): { armed: boolean; disarm: () => void; arm: () => void } {
  const [armed, setArmed] = useState(true);
  const disarm = useCallback(() => setArmed((a) => (a ? false : a)), []);
  const arm = useCallback(() => setArmed(true), []);
  return { armed, disarm, arm };
}
