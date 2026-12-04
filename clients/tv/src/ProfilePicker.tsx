// "¿Quién está viendo?": aparece al abrir la app cuando hay más de un perfil, y desde Ajustes.
import { Pressable, StyleSheet, View } from 'react-native';

import { T } from '@shared/ui/kit';
import { colors } from '@shared/theme';

import type { Profile } from './profiles';

interface Props {
  profiles: Profile[];
  current: string;
  onPick: (p: Profile) => void;
}

export default function ProfilePicker({ profiles, current, onPick }: Props) {
  const first = Math.max(0, profiles.findIndex((p) => p.id === current));
  return (
    <View style={styles.root}>
      <T kind="display" weight="bold">¿Quién está viendo?</T>
      <View style={styles.row}>
        {profiles.map((p, i) => (
          <Pressable key={p.id} hasTVPreferredFocus={i === first} onPress={() => onPick(p)} style={({ focused }) => [styles.card, focused && styles.cardFocus]}>
            {({ focused }) => (
              <>
                <View style={[styles.avatar, { backgroundColor: p.kid ? '#FFB84C' : colors.accent }]}>
                  <T kind="display" weight="bold" color={colors.onAccent}>{(p.name.trim()[0] ?? '?').toUpperCase()}</T>
                </View>
                <T weight="bold" lines={1} color={focused ? colors.onAccent : colors.text}>{p.name}</T>
                <T kind="caption" color={focused ? colors.onAccent : colors.textSecondary}>
                  {[p.kid ? 'Infantil' : null, p.pin ? 'Con PIN' : null, p.id === current ? 'Actual' : null].filter(Boolean).join(' · ') || ' '}
                </T>
              </>
            )}
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { ...StyleSheet.absoluteFill, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center', gap: 28, zIndex: 40 },
  row: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 18, maxWidth: 860 },
  card: { width: 150, padding: 14, borderRadius: 18, backgroundColor: colors.panel, alignItems: 'center', gap: 8 },
  cardFocus: { backgroundColor: colors.accent },
  avatar: { width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center' },
});
