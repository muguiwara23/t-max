// "¿Quién está viendo?": se muestra al abrir (si hay varios perfiles) o desde Ajustes.
import { ScrollView, StyleSheet, View } from 'react-native';

import type { Profile } from '../data/profiles';
import { colors, radius } from '../theme';
import { T } from '../ui/kit';
import Pressable from '../ui/Press';

const TONES = ['#D7F36A', '#7DD3FC', '#F9A8D4', '#FDBA74', '#C4B5FD', '#86EFAC'];

export default function ProfilePicker({ profiles, current, onPick, onCancel }: {
  profiles: Profile[];
  current?: string;
  onPick: (p: Profile) => void;
  /** Solo cuando se abrió desde Ajustes (al arrancar hay que elegir). */
  onCancel?: () => void;
}) {
  return (
    <View style={[StyleSheet.absoluteFill, styles.root]}>
      <T kind="display" weight="bold">¿Quién está viendo?</T>
      <ScrollView horizontal contentContainerStyle={styles.row} showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }}>
        {profiles.map((p, i) => (
          <Pressable key={p.id} onPress={() => onPick(p)} style={styles.item} accessibilityLabel={p.name}>
            <View style={[styles.avatar, { backgroundColor: TONES[i % TONES.length] }, p.id === current && styles.current]}>
              <T kind="display" weight="bold" color={colors.onAccent}>{p.name.slice(0, 1).toUpperCase()}</T>
            </View>
            <T weight="semibold" lines={1}>{p.name}</T>
            <T kind="caption" color={colors.textSecondary}>{[p.kid ? 'Infantil' : null, p.pin ? 'Con PIN' : null].filter(Boolean).join(' · ') || ' '}</T>
          </Pressable>
        ))}
      </ScrollView>
      {onCancel ? (
        <Pressable onPress={onCancel} style={styles.cancel}><T weight="semibold" color={colors.textSecondary}>Cancelar</T></Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center', gap: 28, padding: 24 },
  row: { gap: 24, paddingHorizontal: 12 },
  item: { width: 120, alignItems: 'center', gap: 6 },
  avatar: { width: 96, height: 96, borderRadius: radius.lg, alignItems: 'center', justifyContent: 'center' },
  current: { borderWidth: 3, borderColor: colors.text },
  cancel: { height: 44, paddingHorizontal: 20, justifyContent: 'center' },
});
