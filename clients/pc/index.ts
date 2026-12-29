// T-Max PC: primero las piezas de PC (red, carpetas, puente con la ventana), luego la app de siempre
// (clients/ios/App.tsx, la misma del iPad).
import { ready } from './pc/bootstrap';

import { registerRootComponent } from 'expo';

import { inPlayer } from './pc/pluginSession';
import PluginWindow from './pc/PluginWindow';
import App from '../ios/App';

void ready.finally(() => registerRootComponent(inPlayer ? PluginWindow : App));
