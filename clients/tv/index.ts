// Arranque con diagnóstico: el manejador de errores se instala ANTES de cargar la app, y si
// cargar el código falla se registra una pantalla que muestra el error (en vez de quedar en negro).
import { createElement, useEffect, useState } from 'react';
import { View } from 'react-native';
import { registerRootComponent } from 'expo';

import { CrashScreen, WithCrashScreen } from './src/CrashScreen';
import { applySavedAccent } from './src/accent';
import { installGlobalHandler, reportFatal } from './src/fatal';

installGlobalHandler();

// El color de acento se aplica antes de cargar las pantallas (sus estilos lo toman una sola vez).
function Root() {
  const [App, setApp] = useState<(() => ReturnType<typeof createElement>) | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    void applySavedAccent().finally(() => {
      try {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const A = require('./App').default as () => ReturnType<typeof createElement>;
        setApp(() => A);
      } catch (e) {
        reportFatal(e, 'al cargar el código');
        setFailed(true);
      }
    });
  }, []);
  if (failed) return createElement(CrashScreen, null);
  if (!App) return createElement(View, { style: { flex: 1, backgroundColor: '#0A0B0D' } });
  return createElement(WithCrashScreen, null, createElement(App));
}

registerRootComponent(Root);
