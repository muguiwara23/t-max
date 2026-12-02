// Guía XMLTV en T-Max TV con el lector nativo: se baja a un archivo y se lee por partes de 256 KB,
// descomprimiendo .gz y .xz al vuelo. Así una guía grande no se carga entera en la memoria (menos lag).
import * as FileSystem from 'expo-file-system/legacy';

import { setEpgReader } from '@shared/data/sync';

import { TmaxTv } from '../modules/tmax-tv';

const CHUNK = 256 * 1024;

export function installNativeEpgReader(): void {
  const native = TmaxTv;
  if (!native || typeof native.epgDownload !== 'function') return; // sin módulo: lector normal
  setEpgReader(async (url, headers, onChunk, progress) => {
    progress('Descargando la guía…');
    const path = await native.epgDownload(url, headers ?? {}, 180000);
    progress('Procesando la guía…');
    const id = native.epgOpen(path);
    try {
      let chars = 0;
      let shown = 0;
      for (;;) {
        const part = await native.epgRead(id, CHUNK);
        if (part === null) break;
        await onChunk(part);
        chars += part.length;
        const mb = Math.floor(chars / 1048576);
        if (mb >= shown + 5) {
          shown = mb;
          progress(`Procesando la guía… ${mb} MB`);
        }
      }
    } finally {
      native.epgClose(id);
      // El archivo descargado ya no hace falta: fuera, para no ocupar espacio.
      await FileSystem.deleteAsync(`file://${path}`, { idempotent: true }).catch(() => {});
    }
  });
}
