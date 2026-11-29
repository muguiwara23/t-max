// T-Max TV (Android TV; Apple TV más adelante). Comparte datos, reproductor y tipografía con la
// app del celular (clients/ios/src) y tiene pantallas propias pensadas para control remoto.
import { Manrope_400Regular, Manrope_500Medium, Manrope_600SemiBold, Manrope_700Bold, useFonts } from '@expo-google-fonts/manrope';
import { StatusBar } from 'expo-status-bar';
import { Component, useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, BackHandler, ScrollView, StyleSheet, Text, View } from 'react-native';

import { getDb } from '@shared/data/db';
import type { ChannelItem } from '@shared/data/queries';
import { colors } from '@shared/theme';

import { TmaxTv } from './modules/tmax-tv';
import { handlePhoneForm, makePin, startPhoneServer } from './src/phone';
import TvAddSource from './src/TvAddSource';
import TvHome from './src/TvHome';
import TvPlayer from './src/TvPlayer';
import TvSettings from './src/TvSettings';

export const TV_VERSION = '0.2.0';

type Fatal = { message: string; stack?: string };

function ErrorScreen({ f, step }: { f: Fatal; step: string }) {
  return (
    <ScrollView style={styles.root} contentContainerStyle={{ padding: 32, gap: 12 }}>
      <Text style={[styles.mono, { color: colors.danger, fontSize: 22 }]}>T-Max TV {TV_VERSION} · error en: {step}</Text>
      <Text style={[styles.mono, { color: colors.text, fontSize: 18 }]}>{f.message}</Text>
      <Text style={[styles.mono, { color: colors.textSecondary, fontSize: 13 }]}>{(f.stack ?? '').split('\n').slice(0, 14).join('\n')}</Text>
      <Text style={[styles.mono, { color: colors.textTertiary, fontSize: 14 }]}>Toma una foto de esta pantalla y mándala.</Text>
    </ScrollView>
  );
}

class Boundary extends Component<{ step: string; children: ReactNode }, { f: Fatal | null }> {
  state = { f: null as Fatal | null };
  static getDerivedStateFromError(e: unknown) {
    const err = e instanceof Error ? e : new Error(String(e));
    return { f: { message: err.message, stack: err.stack } };
  }
  render() {
    return this.state.f ? <ErrorScreen f={this.state.f} step={this.props.step} /> : this.props.children;
  }
}

export default function App() {
  const [fontsLoaded, fontError] = useFonts({ Manrope_400Regular, Manrope_500Medium, Manrope_600SemiBold, Manrope_700Bold });
  const [fontsTimeout, setFontsTimeout] = useState(false);
  const [dbReady, setDbReady] = useState(false);
  const [fatal, setFatal] = useState<Fatal | null>(null);
  const [step, setStep] = useState('arranque');
  const [player, setPlayer] = useState<{ list: ChannelItem[]; index: number } | null>(null);
  const [lastKey, setLastKey] = useState<string | null>(null);
  const [screen, setScreen] = useState<'home' | 'settings' | 'add'>('home');
  const [dataVersion, setDataVersion] = useState(0);
  const [phone, setPhone] = useState({ ok: false, ip: '', pin: '' });
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setFontsTimeout(true), 8000);
    setStep('base de datos');
    getDb()
      .then(() => setDbReady(true))
      .catch((e: unknown) => setFatal({ message: `Base de datos: ${e instanceof Error ? e.message : String(e)}`, stack: e instanceof Error ? e.stack : undefined }));
    return () => clearTimeout(t);
  }, []);

  // Página para configurar desde el celular (solo red local, con PIN).
  useEffect(() => {
    if (!dbReady) return;
    const pin = makePin();
    try {
      const r = startPhoneServer(pin);
      setPhone({ ...r, pin });
    } catch {
      setPhone({ ok: false, ip: '', pin });
    }
    const sub = TmaxTv?.addListener('onPhoneForm', (form) => {
      setNotice('Recibiendo fuente desde el celular…');
      handlePhoneForm(form, (m) => setNotice(`Desde el celular: ${m}`))
        .then((msg) => {
          setNotice(msg);
          setDataVersion((v) => v + 1);
        })
        .catch((e: unknown) => setNotice(`Desde el celular: ${e instanceof Error ? e.message : String(e)}`))
        .finally(() => setTimeout(() => setNotice(null), 6000));
    });
    return () => {
      sub?.remove();
      try {
        TmaxTv?.stopServer();
      } catch {}
    };
  }, [dbReady]);

  // Atrás en la pantalla principal: la primera vez avisa, la segunda sale.
  const lastBack = useRef(0);
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (player) return false; // lo maneja el reproductor
      if (screen === 'add') {
        setScreen('settings');
        return true;
      }
      if (screen !== 'home') return false; // lo maneja Ajustes
      const t = Date.now();
      if (t - lastBack.current < 2500) return false; // salir
      lastBack.current = t;
      setNotice('Presiona Atrás otra vez para salir');
      setTimeout(() => setNotice((n) => (n === 'Presiona Atrás otra vez para salir' ? null : n)), 2500);
      return true;
    });
    return () => sub.remove();
  }, [player, screen]);

  const fontsOk = fontsLoaded || !!fontError || fontsTimeout;

  if (fatal) return <ErrorScreen f={fatal} step={step} />;

  if (!fontsOk || !dbReady) {
    return (
      <View style={[styles.root, { alignItems: 'center', justifyContent: 'center', gap: 16 }]}>
        <ActivityIndicator color={colors.accent} size="large" />
        <Text style={{ color: colors.textSecondary, fontSize: 18 }}>
          T-Max TV {TV_VERSION} · preparando {!fontsOk ? 'letras' : 'base de datos'}…
        </Text>
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <StatusBar hidden />
      <Boundary step="inicio">
        <TvHome
          hidden={!!player || screen !== 'home'}
          focusKey={lastKey}
          extVersion={dataVersion}
          onPlay={(list, index) => { setStep('reproductor'); setPlayer({ list, index }); }}
          onSettings={() => setScreen('settings')}
        />
      </Boundary>
      {screen === 'settings' && !player && (
        <Boundary step="ajustes">
          <View style={StyleSheet.absoluteFill}>
            <TvSettings
              version={dataVersion}
              phone={phone}
              tvVersion={TV_VERSION}
              onBack={() => setScreen('home')}
              onAdd={() => setScreen('add')}
              onChanged={() => setDataVersion((v) => v + 1)}
            />
          </View>
        </Boundary>
      )}
      {screen === 'add' && !player && (
        <Boundary step="agregar fuente">
          <View style={[StyleSheet.absoluteFill, { padding: 24, backgroundColor: colors.bg }]}>
            <TvAddSource canCancel onCancel={() => setScreen('settings')} onSaved={() => { setDataVersion((v) => v + 1); setScreen('settings'); }} />
          </View>
        </Boundary>
      )}
      {notice && (
        <View style={styles.notice} pointerEvents="none">
          <Text style={{ color: colors.text, fontSize: 18, fontFamily: 'Manrope_700Bold' }}>{notice}</Text>
        </View>
      )}
      {player && (
        <Boundary step="reproductor">
          <TvPlayer
            list={player.list}
            startIndex={player.index}
            onClose={(last) => {
              setLastKey(last.key);
              setPlayer(null);
              setStep('inicio');
            }}
          />
        </Boundary>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  mono: { fontFamily: 'monospace' },
  notice: { position: 'absolute', bottom: 32, alignSelf: 'center', paddingHorizontal: 22, paddingVertical: 12, borderRadius: 999, backgroundColor: colors.overlayPanel },
});
