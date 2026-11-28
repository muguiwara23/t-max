// Pantalla de error mínima: solo usa react-native, para poder mostrarse aunque falle todo lo demás.
import { useEffect, useState } from 'react';
import { ScrollView, Text } from 'react-native';

import { currentFatal, onFatal, type Fatal } from './fatal';

export function CrashScreen({ initial }: { initial?: Fatal | null }) {
  const [f, setF] = useState<Fatal | null>(initial ?? currentFatal());
  useEffect(() => onFatal(setF), []);
  if (!f) return null;
  return (
    <ScrollView style={{ flex: 1, backgroundColor: '#0A0B0D' }} contentContainerStyle={{ padding: 32 }}>
      <Text style={{ color: '#F87171', fontSize: 22, fontFamily: 'monospace', marginBottom: 12 }}>T-Max TV · {f.where}</Text>
      <Text style={{ color: '#F4F5F7', fontSize: 18, fontFamily: 'monospace', marginBottom: 12 }}>{f.message}</Text>
      <Text style={{ color: '#A4AAB4', fontSize: 13, fontFamily: 'monospace' }}>{(f.stack ?? '').split('\n').slice(0, 16).join('\n')}</Text>
      <Text style={{ color: '#6C727C', fontSize: 14, marginTop: 16 }}>Toma una foto de esta pantalla y mándala.</Text>
    </ScrollView>
  );
}

/** Envuelve la app: si en cualquier momento hay un error fatal, lo muestra encima. */
export function WithCrashScreen({ children }: { children: React.ReactNode }) {
  const [f, setF] = useState<Fatal | null>(currentFatal());
  useEffect(() => onFatal(setF), []);
  return f ? <CrashScreen initial={f} /> : <>{children}</>;
}
