// "Compartir" del iPad = "Guardar como…" en la PC (para respaldos y grabaciones).
import { invoke } from '@tauri-apps/api/core';
import { save } from '@tauri-apps/plugin-dialog';

import { pathOf, pendingText } from './expo-file-system';

export async function isAvailableAsync(): Promise<boolean> {
  return true;
}

export async function shareAsync(uri: string, opts?: { dialogTitle?: string; mimeType?: string; UTI?: string }): Promise<void> {
  const src = pathOf(uri);
  const name = src.split(/[\\/]/).pop() ?? 'T-Max';
  const ext = name.includes('.') ? name.split('.').pop()! : 'json';
  const dest = await save({ title: opts?.dialogTitle, defaultPath: name, filters: [{ name: ext.toUpperCase(), extensions: [ext] }] });
  if (!dest) return;
  const text = pendingText(src);
  if (text !== undefined) await invoke('fs_write_text', { path: dest, text });
  else await invoke('fs_copy', { from: src, to: dest });
}
