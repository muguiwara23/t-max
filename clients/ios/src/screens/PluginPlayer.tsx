import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { IS_PC, pc } from '../platform/pc';
import type { VodPlayRequest } from '../data/vod';
import { isPluginQueue } from '../plugins/playback-session';
import { T, Button } from '../ui/kit';
import VodPlayerScreen from './VodPlayerScreen';

// En móvil cada montaje de ExpoMpvView crea su propio reproductor nativo.
// En escritorio la frontera de aislamiento es la ventana de Tauri.
export default function PluginPlayer({ request, profile, onClose }: {
  request: VodPlayRequest; profile: string; onClose: () => void;
}) {
  const close = useRef(onClose);
  close.current = onClose;
  const [error, setError] = useState(false);
  const valid = isPluginQueue(request);
  useEffect(() => {
    if (!IS_PC || !valid) return;
    const ctrl = new AbortController();
    const bridge = pc();
    if (!bridge?.openPlugins) { setError(true); return; }
    void bridge.openPlugins(request, profile, ctrl.signal).then(() => {
      if (!ctrl.signal.aborted) close.current();
    }).catch(() => { if (!ctrl.signal.aborted) setError(true); });
    return () => ctrl.abort();
  }, [request, profile, valid]);
  if (!IS_PC && valid) return <VodPlayerScreen key={request.queue[request.index]!.plugin!.id} request={request} onClose={onClose} />;
  return <View style={[StyleSheet.absoluteFill, { backgroundColor: '#0A0B0D', alignItems: 'center', justifyContent: 'center', gap: 20 }]}>
    <T>{error || !valid ? 'No se pudo abrir el reproductor de plugins.' : 'Reproducción en la ventana de plugins'}</T>
    <Button label="Cerrar reproductor" onPress={onClose} />
  </View>;
}
