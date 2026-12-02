// Espacio que ocupa T-Max TV en la TV. Las TVs tienen poco almacenamiento, así que:
//  - el instalador de cada actualización (.apk) se borra en cuanto ya no hace falta;
//  - la guía vieja se borra (se guarda solo lo elegido en Ajustes → Guía);
//  - la caché (carteles, logotipos) se puede vaciar desde Ajustes.
import * as FileSystem from 'expo-file-system/legacy';

import { getDb, getSetting, setSetting } from '@shared/data/db';

import { loadTvPrefs } from './tvPrefs';

const DAY = 86400000;

/** Al abrir la app: borra instaladores viejos y, una vez al día, la guía vieja. */
export async function cleanupOnStart(): Promise<void> {
  const dir = FileSystem.cacheDirectory;
  if (dir) {
    const names = await FileSystem.readDirectoryAsync(dir).catch(() => [] as string[]);
    for (const n of names) {
      if (/^T-Max-TV-.*\.apk$/i.test(n)) await FileSystem.deleteAsync(dir + n, { idempotent: true }).catch(() => {});
    }
  }
  const last = Number((await getSetting('tvCleanup')) ?? 0);
  if (Date.now() - last < DAY) return;
  await setSetting('tvCleanup', String(Date.now()));
  await compactData().catch(() => {});
}

/** Borra la guía vieja y compacta la base de datos (recupera el espacio en disco). */
export async function compactData(): Promise<void> {
  const db = await getDb();
  // Guía pasada que se guarda (Ajustes → Guía): lo que ya quedó más atrás se borra.
  const backHours = Number((await loadTvPrefs()).guideBack) || 6;
  await db.runAsync('DELETE FROM programmes WHERE end < ?', [Date.now() - backHours * 3600000]);
  await db.execAsync('VACUUM;');
}

async function sizeOf(uri: string | null): Promise<number> {
  if (!uri) return 0;
  const info = await FileSystem.getInfoAsync(uri, { size: true } as never).catch(() => null);
  return info && info.exists && 'size' in info ? (info.size as number) ?? 0 : 0;
}

export interface StorageInfo {
  cacheMB: number;
  dataMB: number;
}

export async function storageInfo(): Promise<StorageInfo> {
  const mb = (b: number) => Math.round((b / 1048576) * 10) / 10;
  const doc = FileSystem.documentDirectory;
  const [cache, data] = await Promise.all([sizeOf(FileSystem.cacheDirectory), sizeOf(doc ? `${doc}SQLite` : null)]);
  return { cacheMB: mb(cache), dataMB: mb(data) };
}

/** Vacía la caché (carteles, logotipos, instaladores). Se vuelve a llenar sola con lo que se use. */
export async function clearCache(): Promise<void> {
  const dir = FileSystem.cacheDirectory;
  if (!dir) return;
  for (const n of await FileSystem.readDirectoryAsync(dir).catch(() => [] as string[])) {
    await FileSystem.deleteAsync(dir + n, { idempotent: true }).catch(() => {});
  }
}
