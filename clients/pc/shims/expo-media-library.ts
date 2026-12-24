// "Guardar en Fotos" del iPad = copiar a la carpeta Videos/T-Max en la PC.
import { invoke } from '@tauri-apps/api/core';

import { pathOf } from './expo-file-system';

export async function requestPermissionsAsync(..._a: unknown[]): Promise<{ granted: boolean; status: string }> {
  return { granted: true, status: 'granted' };
}
export const getPermissionsAsync = requestPermissionsAsync;

export async function saveToLibraryAsync(uri: string): Promise<void> {
  await invoke('copy_to_videos', { path: pathOf(uri) });
}
export const createAssetAsync = saveToLibraryAsync;
