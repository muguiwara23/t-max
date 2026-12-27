// T-Max PC = la misma app del iPad (clients/ios), dibujada con react-native-web dentro de Tauri.
// Todo módulo se resuelve desde clients/pc/node_modules (una sola copia de React), y las piezas nativas del
// iPad/Android se cambian por su versión de PC (carpeta shims/), solo al compilar para web.
const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');

const projectRoot = __dirname;
const iosRoot = path.resolve(projectRoot, '../ios');
const coreRoot = path.resolve(projectRoot, '../../packages/core');

const config = getDefaultConfig(projectRoot);
config.watchFolders = [iosRoot, coreRoot];
config.resolver.nodeModulesPaths = [path.resolve(projectRoot, 'node_modules')];
const iosModules = path.resolve(iosRoot, 'node_modules').replace(/[\\/]/g, '[\\\\/]');
config.resolver.blockList = [].concat(config.resolver.blockList || [], [new RegExp(`^${iosModules}[\\\\/].*`)]);
config.resolver.unstable_enableSymlinks = true;

const SHIMS = {
  'expo-sqlite': 'expo-sqlite.ts',
  'expo-secure-store': 'expo-secure-store.ts',
  'expo-file-system': 'expo-file-system.ts',
  'expo-sharing': 'expo-sharing.ts',
  'expo-notifications': 'expo-notifications.ts',
  'expo-media-library': 'expo-media-library.ts',
  'expo-media-library/legacy': 'expo-media-library.ts',
  'expo-intent-launcher': 'expo-intent-launcher.ts',
  'expo-build-properties': 'empty.ts',
  'expo-mpv': 'expo-mpv/index.tsx',
  // Caja de los plugins: un iframe sin permisos.
  'react-native-webview': 'react-native-webview.tsx',
};
const baseResolve = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (SHIMS[moduleName]) return { type: 'sourceFile', filePath: path.join(projectRoot, 'shims', SHIMS[moduleName]) };
  if (moduleName.startsWith('@shared/')) {
    return context.resolveRequest(context, path.join(iosRoot, 'src', moduleName.slice('@shared/'.length)), platform);
  }
  return (baseResolve ?? context.resolveRequest)(context, moduleName, platform);
};

module.exports = config;
