// Lector de guía de la PC: Rust la baja a un archivo temporal (src-tauri/src/epg.rs) y aquí se lee por pedazos.
// Nunca está entera en la memoria: con guías de cientos de MB la ventana se cerraba ("Out of Memory").
import { AppError, redact } from '@tmax/core';
import { invoke } from '@tauri-apps/api/core';

import { setEpgReader } from '@shared/data/sync';

const CHUNK = 2 * 1024 * 1024;

function toAppError(e: unknown, url: string): Error {
  const m = String(e);
  const http = /^HTTP (\d+)/.exec(m);
  if (http) {
    const s = Number(http[1]);
    return new AppError(s === 401 || s === 403 ? 'AUTH_INVALID' : s >= 500 ? 'HTTP_5XX' : 'HTTP_4XX', redact(url), s);
  }
  if (m.startsWith('TIMEOUT')) return new AppError('NET_TIMEOUT', 'El servidor no respondió a tiempo.');
  if (m.startsWith('OFFLINE')) return new AppError('NET_OFFLINE', 'No se pudo conectar con el servidor.');
  return new Error(`No se pudo leer la guía en esta computadora (${m.slice(0, 120)}).`);
}

// Una guía a la vez, aunque se actualicen varias listas juntas: así no se suman en la memoria.
let queue: Promise<unknown> = Promise.resolve();

export function installPcEpgReader(): void {
  setEpgReader((url, headers, onChunk, progress) => {
    const job = queue.then(async () => {
      progress('Descargando la guía…');
      let id: number;
      try {
        id = await invoke<number>('epg_open', { url, headers: headers ?? {} });
      } catch (e) {
        throw toAppError(e, url);
      }
      try {
        progress('Procesando la guía…');
        // stream: una letra con acento puede quedar partida entre dos pedazos.
        const dec = new TextDecoder('utf-8');
        let bytes = 0;
        let shown = 0;
        for (;;) {
          const part = await invoke<ArrayBuffer>('epg_read', { id, max: CHUNK });
          if (part.byteLength === 0) break;
          await onChunk(dec.decode(part, { stream: true }));
          bytes += part.byteLength;
          const mb = Math.floor(bytes / 1048576);
          if (mb >= shown + 10) {
            shown = mb;
            progress(`Procesando la guía… ${mb} MB`);
          }
        }
        const rest = dec.decode();
        if (rest) await onChunk(rest);
      } catch (e) {
        throw e instanceof Error ? e : toAppError(e, url);
      } finally {
        await invoke('epg_close', { id }).catch(() => {});
      }
    });
    queue = job.catch(() => {});
    return job;
  });
}
