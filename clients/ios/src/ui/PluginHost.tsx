// Las cajas de los plugins: una WebView invisible por plugin en uso (ver plugins/runtime.ts y plugins/sandbox.ts).
// Va una sola vez en la raíz de la app. Sin plugins en uso no dibuja nada.
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';

import { activeBoxes, handleBoxMessage, onBoxes, type BoxView } from '../plugins/runtime';
import { SANDBOX_HTML } from '../plugins/sandbox';

function Box({ box }: { box: BoxView }) {
  const ref = useRef<WebView>(null);
  return (
    <WebView
      ref={ref}
      source={{ html: SANDBOX_HTML, baseUrl: 'about:blank' }}
      // El filtro de abajo decide (con una lista más corta, iOS intentaría abrir "about:blank" fuera de la app).
      originWhitelist={['*']}
      onMessage={(e) => handleBoxMessage(box.key, e.nativeEvent.data, (s) => ref.current?.postMessage(s))}
      // La caja nunca navega a otra página ni abre ventanas.
      onShouldStartLoadWithRequest={(r: { url: string }) => r.url === 'about:blank' || r.url.startsWith('data:')}
      setSupportMultipleWindows={false}
      javaScriptCanOpenWindowsAutomatically={false}
      allowFileAccess={false}
      allowFileAccessFromFileURLs={false}
      allowUniversalAccessFromFileURLs={false}
      cacheEnabled={false}
      incognito
      mediaPlaybackRequiresUserAction
      focusable={false}
      style={styles.web}
    />
  );
}

export default function PluginHost() {
  const [list, setList] = useState<BoxView[]>(activeBoxes);
  useEffect(() => onBoxes(setList), []);
  if (list.length === 0) return null;
  return (
    <View pointerEvents="none" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style={styles.hide}>
      {list.map((b) => <Box key={b.key} box={b} />)}
    </View>
  );
}

const styles = StyleSheet.create({
  hide: { position: 'absolute', left: -20, top: -20, width: 2, height: 2, opacity: 0, overflow: 'hidden' },
  web: { width: 2, height: 2, backgroundColor: 'transparent' },
});
