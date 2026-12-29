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
import { logEvent } from '@shared/data/diag';
import { setPcBridge } from '@shared/platform/pc';
import { setAppDirs } from '../shims/expo-file-system';
import { exportTv, importBackup } from '../src/model';
import { pcMpvExtra, selfTest, setMpvLog } from '../shims/expo-mpv';
import { installPcEpgReader } from './epgReader';
import { inPlayer, openPlayer, requestStream } from './pluginSession';
import { goesThroughRust } from './net';

export const PC_VERSION = '0.3.4';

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
css.textContent = `html,body,#root{background:transparent!important;} body{overflow:hidden;}
/* Barras de desplazamiento discretas (las de Windows salen blancas). */
::-webkit-scrollbar{width:10px;height:10px;} ::-webkit-scrollbar-track,::-webkit-scrollbar-corner{background:transparent;}
::-webkit-scrollbar-thumb{background:#FFFFFF2E;border-radius:5px;border:2px solid transparent;background-clip:content-box;} ::-webkit-scrollbar-thumb:hover{background-color:#FFFFFF59;}
/* Ratón quieto mientras se ve un video (usePcFullscreen). */
.tmax-sin-puntero,.tmax-sin-puntero *{cursor:none!important;}`;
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

/** Si la vez pasada el programa se cerró de golpe, sus últimos pasos salen en Ajustes → Diagnóstico. */
async function reportCrash(cache: string): Promise<void> {
  const c = await invoke<{ steps: string[]; mpv: string[] } | null>('session_crash');
  if (!c) return;
  for (const l of c.mpv) logEvent({ kind: 'info', msg: `mpv: ${l}` });
  for (const l of c.steps) logEvent({ kind: 'info', msg: `· ${l}` });
  logEvent({ kind: 'error', msg: `La vez pasada T-Max no se cerró normalmente. Último paso: ${c.steps[c.steps.length - 1] ?? 'ninguno'}` });
  // Solo en esta sesión, mpv lleva un registro detallado por si vuelve a pasar.
  setMpvLog(`${cache}/mpv.log`);
}

/** Prueba automática de GitHub (scripts/smoke.py): reproduce un video y deja el resultado en prueba.txt. */
async function runSelfTest(cache: string, setFullscreen: (on: boolean) => Promise<void>): Promise<void> {
  const url = await invoke<string | null>('session_test_video');
  if (!url) return;
  let text: string;
  try {
    text = `OK ${await selfTest(url, setFullscreen)}`;
  } catch (e) {
    text = `ERROR ${e instanceof Error ? e.message : String(e)}`;
  }
  await invoke('fs_write_text', { path: `${cache}/prueba.txt`, text });
}

export const ready: Promise<void> = (async () => {
  let cache = '';
  try {
    const d = await invoke<{ data: string; cache: string; videos: string }>('app_dirs');
    setAppDirs(d.data, d.cache);
    cache = d.cache;
  } catch (e) {
    console.error('Sin carpetas de la app', e);
  }
  const win = getCurrentWindow();
  setPcBridge({
    version: PC_VERSION,
    ...(inPlayer ? { pluginStream: requestStream } : { openPlugins: openPlayer }),
    setFullscreen: (on) => win.setFullscreen(on),
    isFullscreen: () => win.isFullscreen(),
    pluginRequest: (url, form, timeoutMs, maxBytes, rangeEnd) => invoke('plugin_request', { url, form, timeoutMs, maxBytes, rangeEnd }),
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
  if (cache && !inPlayer) {
    await reportCrash(cache).catch(() => {});
    setTimeout(() => void runSelfTest(cache, (on) => win.setFullscreen(on)), 4000);
  }
})();
