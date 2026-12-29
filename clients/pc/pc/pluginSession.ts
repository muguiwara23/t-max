import { invoke } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import type { PluginStream } from '@tmax/core';
import type { VodPlayRequest } from '@shared/data/vod';
import { inQueue, isPluginQueue } from '@shared/plugins/playback-session';
import { pluginResolve } from '@shared/plugins/runtime';

const player = 'plugin-player';
const win = getCurrentWindow();
export const inPlayer = win.label === player;
export const closePlayer = () => invoke<void>('close_plugin_player');
type Query = { seq: number; id: string; item: string };
type Answer = { seq: number; stream?: PluginStream; error?: string };

// Código, permisos e inicio de sesión se quedan en la ventana principal.
export async function openPlayer(request: VodPlayRequest, profile: string, signal: AbortSignal) {
  if (win.label !== 'main' || !isPluginQueue(request)) throw Error('Cola inválida');
  const off: Array<() => void> = [];
  let active = true;
  let latest = 0;
  const cancel = () => { active = false; void closePlayer().catch(() => {}); };
  try {
    let finish!: () => void;
    const closed = new Promise<void>(resolve => { finish = resolve; });
    off.push(await win.listen('plugin-player-closed', () => { active = false; finish(); }));
    off.push(await win.listen<Query>('plugin-resolve', async ({ payload }) => {
      const { id, item, seq } = payload;
      if (!active || !Number.isSafeInteger(seq) || seq <= latest || !inQueue(request, id, item)) return;
      latest = seq;
      const response: Answer = { seq };
      try { response.stream = await pluginResolve(id, item); }
      catch { response.error = 'El plugin no pudo entregar el video. Revisa Diagnóstico.'; }
      if (active && latest === seq) await win.emitTo(player, 'plugin-result', response).catch(cancel);
    }));
    if (signal.aborted) return;
    await invoke('open_plugin_player', { request: { request, profile } });
    signal.addEventListener('abort', cancel);
    if (signal.aborted) cancel();
    await closed;
  } finally {
    active = false;
    signal.removeEventListener('abort', cancel);
    for (const remove of off) remove();
  }
}

let next = 0;
export async function requestStream(id: string, item: string): Promise<PluginStream> {
  if (!inPlayer) throw Error('Ventana inválida');
  const seq = ++next;
  let done!: (a: Answer) => void;
  const result = new Promise<Answer>(resolve => { done = resolve; });
  const off = await win.listen<Answer>('plugin-result', ({ payload }) => {
    if (payload.seq === seq) done(payload);
  });
  const timer = setTimeout(() => done({ seq, error: 'Se agotó el tiempo para abrir el video.' }), 180000);
  try {
    await win.emitTo('main', 'plugin-resolve', { id, item, seq });
    const answer = await result;
    if (!answer.stream) throw Error(answer.error);
    return answer.stream;
  } finally {
    clearTimeout(timer);
    off();
  }
}
