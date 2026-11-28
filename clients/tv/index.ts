// Arranque con diagnóstico: el manejador de errores se instala ANTES de cargar la app, y si
// cargar el código falla se registra una pantalla que muestra el error (en vez de quedar en negro).
import { createElement } from 'react';
import { registerRootComponent } from 'expo';

import { CrashScreen, WithCrashScreen } from './src/CrashScreen';
import { installGlobalHandler, reportFatal } from './src/fatal';

installGlobalHandler();

let Root: () => ReturnType<typeof createElement>;
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const App = require('./App').default as () => ReturnType<typeof createElement>;
  Root = () => createElement(WithCrashScreen, null, createElement(App));
} catch (e) {
  reportFatal(e, 'al cargar el código');
  Root = () => createElement(CrashScreen, null);
}

registerRootComponent(Root);
