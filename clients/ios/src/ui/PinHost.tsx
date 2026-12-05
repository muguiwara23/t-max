// Pedir un PIN de 4 números desde cualquier pantalla: `askPin(...)` devuelve true si se escribió uno
// válido (según `check`) y false si se canceló. <PinHost /> se monta una sola vez en App.
import { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, StyleSheet, TextInput, View } from 'react-native';

import { colors, font, radius } from '../theme';
import { Button, T } from './kit';

interface Ask {
  title: string;
  hint?: string;
  check: (pin: string) => boolean | Promise<boolean>;
  done: (ok: boolean) => void;
}

let show: ((a: Ask | null) => void) | null = null;

export function askPin(title: string, hint: string | undefined, check: (pin: string) => boolean | Promise<boolean>): Promise<boolean> {
  return new Promise((resolve) => {
    if (!show) return resolve(false);
    show({ title, hint, check, done: resolve });
  });
}

export default function PinHost() {
  const [ask, setAsk] = useState<Ask | null>(null);
  const [pin, setPin] = useState('');
  const [wrong, setWrong] = useState(false);
  const input = useRef<TextInput>(null);

  useEffect(() => {
    show = (a) => {
      setPin('');
      setWrong(false);
      setAsk(a);
    };
    return () => {
      show = null;
    };
  }, []);

  const close = (ok: boolean) => {
    const a = ask;
    setAsk(null);
    a?.done(ok);
  };

  const submit = async (value: string) => {
    if (!ask || value.length !== 4) return;
    if (await ask.check(value)) close(true);
    else {
      setWrong(true);
      setPin('');
    }
  };

  return (
    <Modal visible={!!ask} transparent animationType="fade" onRequestClose={() => close(false)} onShow={() => setTimeout(() => input.current?.focus(), 150)}
      supportedOrientations={['landscape', 'portrait']}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.backdrop}>
        <View style={styles.card}>
          <T kind="title" weight="bold">{ask?.title ?? ''}</T>
          {ask?.hint ? <T kind="label" color={colors.textSecondary}>{ask.hint}</T> : null}
          <TextInput
            ref={input}
            value={pin}
            onChangeText={(v) => {
              const d = v.replace(/\D/g, '').slice(0, 4);
              setPin(d);
              setWrong(false);
              if (d.length === 4) void submit(d);
            }}
            keyboardType="number-pad"
            secureTextEntry
            maxLength={4}
            placeholder="••••"
            placeholderTextColor={colors.textTertiary}
            style={styles.input}
            accessibilityLabel="PIN de 4 números"
          />
          <T kind="label" color={wrong ? colors.danger : colors.textTertiary}>{wrong ? 'PIN incorrecto. Intenta de nuevo.' : '4 números'}</T>
          <View style={{ flexDirection: 'row', gap: 10, justifyContent: 'flex-end' }}>
            <Button compact label="Cancelar" onPress={() => close(false)} />
            <Button compact variant="primary" label="Aceptar" disabled={pin.length !== 4} onPress={() => void submit(pin)} />
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: '#000000B3', alignItems: 'center', justifyContent: 'center', padding: 20 },
  card: { width: '100%', maxWidth: 360, backgroundColor: colors.panel, borderRadius: radius.lg, padding: 20, gap: 10 },
  input: { height: 56, borderRadius: radius.md, backgroundColor: colors.raised, color: colors.text, fontFamily: font.bold, fontSize: 28, letterSpacing: 12, textAlign: 'center' },
});
