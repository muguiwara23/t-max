// Arranque de T-Max PC, antes de la app:
//  1) la red sale por Rust (sin las reglas del navegador; con el User-Agent/cookie que Stalker necesita);
//  2) carpetas de la app para la base de datos y los archivos;
//  3) el puente con lo que solo existe en la PC (pantalla completa, VLC, guardar archivos, respaldo para la TV).
import { invoke } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { ask, message, save } from '@tauri-apps/plugin-dialog';
import { fetch as tauriFetch } from '@tauri-apps/plugin-http';
import { Alert, type AlertButton } from 'react-native';
import { setProperty } from 'tauri-plugin-libmpv-api';

import { buildBackup } from '@shared/data/backup';
import { setPcBridge } from '@shared/platform/pc';
import { pcMpvExtra } from '../shims/expo-mpv';
import { setAppDirs } from '../shims/expo-file-system';
import { exportTv, importBackup } from '../src/model';
import { installPcEpgReader } from './epgReader';
import { goesThroughRust } from './net';

export const PC_VERSION = '0.3.2';

const nativeFetch = globalThis.fetch.bind(globalThis);
(globalThis as { __tmaxNativeFetch?: typeof fetch }).__tmaxNativeFetch = nativeFetch;

// Todo lo que va a otro servidor (listas, guía, TMDB, Trakt…) sale por Rust; lo interno de Tauri, nunca (ver net.ts).
globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  if (goesThroughRust(url, location.origin)) return tauriFetch(url, init);
  return nativeFetch(input, init);
}) as typeof fetch;

// En la web, Alert.alert no hace nada: aquí se muestra con el diálogo de la computadora (Sí / Cancelar o Aceptar).
Alert.alert = (title: string, msg?: string, buttons?: AlertButton[]) => {
  const text = msg ? `${msg}` : title;
  const opts = { title: msg ? title : 'T-Max', kind: 'info' as const };
  const list = buttons ?? [];
  const cancel = list.find((b) => b.style === 'cancel');
  const action = list.filter((b) => b !== cancel);
  if (action.length === 0) {
    void message(text, opts).then(() => cancel?.onPress?.());
    return;
  }
  // Varias opciones: se pregunta por la principal (la destructiva o la última).
  const main = action.find((b) => b.style === 'destructive') ?? action[action.length - 1]!;
  void ask(text, { ...opts, okLabel: main.text ?? 'Aceptar', cancelLabel: cancel?.text ?? 'Cancelar' })
    .then((yes) => (yes ? main.onPress?.() : cancel?.onPress?.()));
};

// Ventana transparente: el video (mpv) se dibuja detrás de la página.
const css = document.createElement('style');
css.textContent = 'html,body,#root{background:transparent!important;} body{overflow:hidden;}';
document.head.appendChild(css);

async function applyMpvSettings(): Promise<void> {
  const hw = localStorage.getItem('tmax.pcHwdec');
  const secs = localStorage.getItem('tmax.pcCacheSecs');
  const props: [string, string][] = [];
  if (hw) props.push(['hwdec', hw]);
  if (secs) props.push(['cache-secs', secs], ['demuxer-readahead-secs', secs]);
  props.push(...pcMpvExtra());
  for (const [k, v] of props) await setProperty(k, v).catch(() => {});
}

// La guía se lee por pedazos desde un archivo (nunca entera en la memoria).
installPcEpgReader();

export const ready: Promise<void> = (async () => {
  try {
    const d = await invoke<{ data: string; cache: string; videos: string }>('app_dirs');
    setAppDirs(d.data, d.cache);
  } catch (e) {
    console.error('Sin carpetas de la app', e);
  }
  const win = getCurrentWindow();
  setPcBridge({
    version: PC_VERSION,
    setFullscreen: (on) => win.setFullscreen(on),
    isFullscreen: () => win.isFullscreen(),
    openExternal: (player, url, userAgent, title) => invoke('open_external', { player, url, userAgent: userAgent ?? null, title: title ?? null }),
    applyMpvSettings,
    saveText: async (name, text) => {
      const ext = name.split('.').pop() ?? 'json';
      const path = await save({ defaultPath: name, filters: [{ name: ext.toUpperCase(), extensions: [ext] }] });
      if (!path) return null;
      await invoke('fs_write_text', { path, text });
      return path;
    },
    exportTv: async () => {
      // Mismo contenido que el respaldo del iPad, escrito en el formato que lee T-Max TV.
      const mobile = await buildBackup(`PC ${PC_VERSION}`);
      const { config } = importBackup(JSON.stringify(mobile));
      const d = new Date();
      const p = (n: number) => String(n).padStart(2, '0');
      const name = `T-Max-TV-config-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}.json`;
      const path = await save({ defaultPath: name, filters: [{ name: 'JSON', extensions: ['json'] }] });
      if (!path) return null;
      await invoke('fs_write_text', { path, text: exportTv(config, PC_VERSION) });
      return path;
    },
  });
})();
