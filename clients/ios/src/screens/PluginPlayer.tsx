import { StyleSheet, View } from 'react-native';
import { IS_PC, pc } from '../platform/pc';
import type { VodPlayRequest } from '../data/vod';
import { isPluginQueue } from '../plugins/playback-session';
import { T, Button } from '../ui/kit';
import VodPlayerScreen from './VodPlayerScreen';

export default function PluginPlayer({ request, onClose }: {
  request: VodPlayRequest; onClose: () => void;
}) {
  const video = pc()?.pluginVideo;
  if (isPluginQueue(request) && (!IS_PC || video)) {
    return <VodPlayerScreen key={request.queue[request.index]!.plugin!.id} request={request} pluginVideo={video} onClose={onClose} />;
  }
  return <View style={[StyleSheet.absoluteFill, { backgroundColor: '#0A0B0D', alignItems: 'center', justifyContent: 'center', gap: 20 }]}>
    <T>No se pudo abrir el reproductor de plugins.</T>
    <Button label="Cerrar reproductor" onPress={onClose} />
  </View>;
}
