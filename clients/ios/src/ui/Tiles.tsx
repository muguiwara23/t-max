// Ajustes en mosaico: cuadros con ícono, nombre y cómo está puesto hoy.
import { ScrollView, StyleSheet, View } from 'react-native';

import { colors, radius } from '../theme';
import Icon, { type IconName } from './Icon';
import { T } from './kit';
import { useIsCompact, useIsPhone } from './layout';
import Pressable from './Press';

export interface Tile<K extends string> { id: K; icon: IconName; title: string; sub: string }

export default function Tiles<K extends string>({ tiles, onOpen, cols = 4 }: { tiles: Tile<K>[]; onOpen: (id: K) => void; cols?: number }) {
  const narrow = useIsPhone();
  const small = useIsCompact() || narrow;
  const n = narrow ? 2 : cols;
  const gap = small ? 8 : 14;
  const rows = Array.from({ length: Math.ceil(tiles.length / n) }, (_, i) => tiles.slice(i * n, i * n + n));
  return (
    <ScrollView style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1, gap, padding: 4, paddingBottom: 12 }} showsVerticalScrollIndicator={false}>
      {rows.map((row, r) => (
        <View key={r} style={{ flex: 1, flexDirection: 'row', gap, minHeight: small ? 88 : 132, maxHeight: small ? 120 : 196 }}>
          {row.map((t) => (
            <Pressable key={t.id} accessibilityRole="button" accessibilityLabel={`${t.title}. ${t.sub}`} onPress={() => onOpen(t.id)}
              style={({ pressed }) => [styles.tile, small ? styles.small : null, pressed && { backgroundColor: colors.hover }]}>
              <Icon name={t.icon} size={small ? 22 : 32} color={colors.accent} />
              <View style={{ gap: small ? 0 : 3 }}>
                <T kind={small ? 'label' : 'title'} weight="bold" lines={1}>{t.title}</T>
                <T kind={small ? 'caption' : 'label'} lines={1} color={colors.textSecondary}>{t.sub}</T>
              </View>
            </Pressable>
          ))}
          {Array.from({ length: n - row.length }, (_, i) => <View key={`v${i}`} style={{ flex: 1 }} />)}
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  tile: { flex: 1, minWidth: 0, justifyContent: 'space-between', alignItems: 'flex-start', padding: 20, borderRadius: radius.lg, backgroundColor: colors.panel },
  small: { padding: 11, borderRadius: radius.md },
});
