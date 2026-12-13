// Cambiar el nombre de un canal o un grupo (se conserva al actualizar la lista; vacío = el de la lista).
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, StyleSheet, TextInput, View } from 'react-native';

import { colors, radius } from '../theme';
import { Button, T } from './kit';

export default function RenameModal({ visible, current, original, onSave, onClose }: {
  visible: boolean;
  /** Nombre que se ve ahora (propio o de la lista). */
  current: string;
  /** Nombre que trae la lista. */
  original: string;
  /** null = volver al nombre de la lista. */
  onSave: (name: string | null) => void;
  onClose: () => void;
}) {
  const [v, setV] = useState(current);
  useEffect(() => {
    if (visible) setV(current);
  }, [visible, current]);
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.back}>
        <View style={styles.card}>
          <T kind="title" weight="bold">Cambiar nombre</T>
          <T kind="caption" color={colors.textSecondary}>En la lista se llama: {original}</T>
          <TextInput value={v} onChangeText={setV} autoFocus maxLength={60} selectTextOnFocus placeholderTextColor={colors.textTertiary}
            onSubmitEditing={() => onSave(v)} style={styles.input} />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            <Button variant="primary" label="Guardar" onPress={() => onSave(v)} />
            <Button label="Usar el de la lista" onPress={() => onSave(null)} />
            <Button label="Cancelar" onPress={onClose} />
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  back: { flex: 1, backgroundColor: '#000000AA', alignItems: 'center', justifyContent: 'center', padding: 20 },
  card: { width: '100%', maxWidth: 460, backgroundColor: colors.raised, borderRadius: radius.lg, padding: 18, gap: 10 },
  input: { height: 46, borderRadius: radius.sm, backgroundColor: colors.bg, color: colors.text, paddingHorizontal: 12, fontSize: 16 },
});
