import { useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { View, Text, Pressable } from 'react-native';
import { Manrope_400Regular, Manrope_500Medium, Manrope_600SemiBold, Manrope_700Bold, useFonts } from '@expo-google-fonts/manrope';
import { loadCurrentProfile } from '@shared/data/profiles';
import type { VodPlayRequest } from '@shared/data/vod';
import { isPluginQueue } from '@shared/plugins/playback-session';
import VodPlayerScreen from '@shared/screens/VodPlayerScreen';
import { pcEngine } from '../shims/expo-mpv';
import { closePlayer } from './pluginSession';

export default function PluginWindow() {
  const [fonts, fontError] = useFonts({ Manrope_400Regular, Manrope_500Medium, Manrope_600SemiBold, Manrope_700Bold });
  const [play, setPlay] = useState<VodPlayRequest>();
  const [error, setError] = useState('');
  useEffect(() => {
    if (pcEngine() !== 'mpv') {
      setError('Selecciona mpv interno en Ajustes → Computadora para reproducir plugins.');
      return;
    }
    void invoke<{ request: VodPlayRequest; profile: string }>('take_plugin_queue').then(async ({ request, profile }) => {
      if (!isPluginQueue(request) || (await loadCurrentProfile()).id !== profile) throw Error();
      setPlay(request);
    }).catch(() => setError('No se pudo iniciar la sesión de video.'));
  }, []);
  return <SafeAreaProvider>
    <View nativeID="tmax-main" style={{ flex: 1, backgroundColor: '#0A0B0D', justifyContent: 'center', alignItems: 'center' }}>
      <Text style={{ color: 'white' }}>{error || 'Abriendo reproductor de plugins…'}</Text>
      <Pressable onPress={() => void closePlayer()}><Text style={{ padding: 20, color: '#DCF66A' }}>Cerrar</Text></Pressable>
    </View>
    {play && (fonts || fontError) ? <VodPlayerScreen request={play} onClose={() => void closePlayer()} /> : null}
  </SafeAreaProvider>;
}
