// Piezas de interfaz de T-Max TV.
import { Pressable, StyleSheet } from 'react-native';

import { colors, radius } from '@shared/theme';
import { T } from '@shared/ui/kit';

export function TvButton({ label, onPress, primary }: { label: string; onPress: () => void; primary?: boolean }) {
  return (
    <Pressable onPress={onPress} style={({ focused }) => [styles.btn, primary && { backgroundColor: colors.accent }, focused && styles.btnFocus]}>
      {({ focused }) => <T kind="caption" weight="bold" color={focused || primary ? colors.onAccent : colors.text}>{label}</T>}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  btn: { height: 26, paddingHorizontal: 12, borderRadius: radius.pill, backgroundColor: colors.raised, justifyContent: 'center' },
  btnFocus: { backgroundColor: colors.accent, transform: [{ scale: 1.05 }] },
});
