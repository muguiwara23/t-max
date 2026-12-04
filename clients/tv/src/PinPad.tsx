// Teclado de PIN para el control remoto: 4 números con flechas y OK. Atrás = cancelar.
import { useEffect, useState } from 'react';
import { BackHandler, Pressable, StyleSheet, View } from 'react-native';

import { T } from '@shared/ui/kit';
import { colors } from '@shared/theme';
import { FocusTrap } from './ui';

interface Props {
  title: string;
  hint?: string;
  /** Devuelve true si el PIN sirve (se cierra) o false (se muestra error y se vuelve a pedir). */
  onSubmit: (pin: string) => boolean | Promise<boolean>;
  onCancel: () => void;
}

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'del', '0', 'x'];

export default function PinPad({ title, hint, onSubmit, onCancel }: Props) {
  const [pin, setPin] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onCancel();
      return true;
    });
    return () => sub.remove();
  }, [onCancel]);

  const press = (k: string) => {
    if (busy) return;
    if (k === 'x') return onCancel();
    if (k === 'del') return setPin((p) => p.slice(0, -1));
    const next = (pin + k).slice(0, 4);
    setPin(next);
    setErr(null);
    if (next.length < 4) return;
    setBusy(true);
    void Promise.resolve(onSubmit(next))
      .then((ok) => {
        if (!ok) {
          setErr('PIN incorrecto');
          setPin('');
        }
      })
      .catch(() => setErr('No se pudo'))
      .finally(() => setBusy(false));
  };

  return (
    <View style={styles.back}>
      <FocusTrap style={styles.box}>
        <T kind="title" weight="bold">{title}</T>
        {hint ? <T kind="caption" color={colors.textSecondary} style={{ textAlign: 'center' }}>{hint}</T> : null}
        <View style={styles.dots}>
          {[0, 1, 2, 3].map((i) => (
            <View key={i} style={[styles.dot, i < pin.length && { backgroundColor: colors.accent, borderColor: colors.accent }]} />
          ))}
        </View>
        <T kind="caption" color={colors.danger} style={{ minHeight: 18 }}>{err ?? ''}</T>
        <View style={styles.grid}>
          {KEYS.map((k, i) => (
            <Pressable key={k} hasTVPreferredFocus={i === 0} onPress={() => press(k)} style={({ focused }) => [styles.key, focused && styles.keyFocus]}>
              {({ focused }) => (
                <T weight="bold" kind={k.length === 1 ? 'title' : 'caption'} color={focused ? colors.onAccent : colors.text}>
                  {k === 'del' ? 'Borrar' : k === 'x' ? 'Cancelar' : k}
                </T>
              )}
            </Pressable>
          ))}
        </View>
      </FocusTrap>
    </View>
  );
}

const styles = StyleSheet.create({
  back: { ...StyleSheet.absoluteFill, backgroundColor: '#000000CC', alignItems: 'center', justifyContent: 'center', zIndex: 50 },
  box: { backgroundColor: '#14161A', borderRadius: 18, padding: 18, alignItems: 'center', gap: 8, width: 300 },
  dots: { flexDirection: 'row', gap: 12, marginVertical: 4 },
  dot: { width: 16, height: 16, borderRadius: 8, borderWidth: 2, borderColor: colors.textSecondary },
  grid: { flexDirection: 'row', flexWrap: 'wrap', width: 246, gap: 6 },
  key: { width: 78, height: 44, borderRadius: 12, backgroundColor: colors.raised, alignItems: 'center', justifyContent: 'center' },
  keyFocus: { backgroundColor: colors.accent },
});
