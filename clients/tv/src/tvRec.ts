// Grabaciones de T-Max TV: en la memoria USB (o en la de la TV), solo mientras la app está abierta.
// Usa la misma tabla `recordings` que el iPad; el archivo lo escribe el grabador nativo (TmaxRecorder),
// que copia el flujo tal como llega a un .ts (sin recodificar, sin gastar el decodificador de video).
import { getDb, getSetting, setSetting } from '@shared/data/db';
import { dvrTick, overlaps, recordingFileName, type RecStatus } from '@shared/data/dvr-model';
import { resolvePlayback } from '@shared/data/playback';
import { getChannelByKey, type ChannelItem } from '@shared/data/queries';

import { TmaxTv } from '../modules/tmax-tv';

export interface TvRecording {
  id: string;
  channel_key: string;
  channel_name: string;
  source_id: string;
  title: string;
  start: number;
  end: number;
  status: RecStatus;
  file: string | null;
  bytes: number | null;
  error: string | null;
}

export interface Storage {
  path: string;
  removable: boolean;
  free: number;
  total: number;
}

const listeners = new Set<() => void>();
export function onRecs(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}
const notify = () => listeners.forEach((l) => l());

export function recSupported(): boolean {
  return !!TmaxTv?.recStart;
}

export function storages(): Storage[] {
  try {
    return TmaxTv?.recStorages?.() ?? [];
  } catch {
    return [];
  }
}

/** Carpeta elegida; si no hay elección (o esa memoria ya no está), la USB si hay, si no la de la TV. */
export async function recDir(): Promise<Storage | null> {
  const list = storages();
  const saved = await getSetting('tvRecPath');
  return list.find((s) => s.path === saved) ?? list.find((s) => s.removable) ?? list[0] ?? null;
}

export async function setRecDir(path: string): Promise<void> {
  await setSetting('tvRecPath', path);
  notify();
}

const newId = () => 'rec-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7);

export async function listRecs(): Promise<TvRecording[]> {
  const db = await getDb();
  return db.getAllAsync<TvRecording>(
    "SELECT id, channel_key, channel_name, source_id, title, start, end, status, file, bytes, error FROM recordings WHERE status != 'cancelled' ORDER BY start DESC",
  );
}

/** Programas que ya tienen grabación (clave canal@inicio), para marcarlos en la guía. */
export async function recKeys(): Promise<Set<string>> {
  const db = await getDb();
  const rows = await db.getAllAsync<{ channel_key: string; start: number }>("SELECT channel_key, start FROM recordings WHERE status IN ('scheduled','recording')");
  return new Set(rows.map((r) => `${r.channel_key}@${r.start}`));
}

/** Programar (o empezar ya, si el programa está en curso) la grabación de un programa. */
export async function scheduleRec(ch: ChannelItem, p: { title: string; start: number; end: number }): Promise<{ ok: boolean; reason?: string }> {
  if (!recSupported()) return { ok: false, reason: 'Esta versión no puede grabar; actualiza la app.' };
  if (p.end <= Date.now()) return { ok: false, reason: 'Ese programa ya terminó.' };
  const db = await getDb();
  const same = await db.getAllAsync<{ start: number; end: number }>(
    "SELECT start, end FROM recordings WHERE channel_key = ? AND status IN ('scheduled','recording')",
    [ch.key],
  );
  if (same.some((r) => overlaps(r, p))) return { ok: false, reason: 'Ya hay una grabación de ese canal a esa hora.' };
  await db.runAsync(
    `INSERT INTO recordings (id, channel_key, channel_name, source_id, title, start, end, kind, status, created)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'scheduled', 'scheduled', ?)`,
    [newId(), ch.key, ch.name, ch.source_id, p.title || ch.name, p.start, p.end, Date.now()],
  );
  notify();
  void recTick();
  return { ok: true };
}

/** Grabar lo que se ve ahora: hasta que acabe el programa (o 2 horas si no hay guía). */
export function recordNow(ch: ChannelItem, prog: { title: string; end: number } | null) {
  const now = Date.now();
  return scheduleRec(ch, { title: prog?.title ?? ch.name, start: now, end: prog && prog.end > now + 60000 ? prog.end : now + 2 * 3600000 });
}

async function update(id: string, patch: Partial<Pick<TvRecording, 'status' | 'file' | 'bytes' | 'error' | 'end'>>) {
  const db = await getDb();
  const keys = Object.keys(patch) as (keyof typeof patch)[];
  if (!keys.length) return;
  await db.runAsync(`UPDATE recordings SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, [...keys.map((k) => patch[k] ?? null), id]);
}

/** Termina ya una grabación en curso (lo grabado se queda). */
export async function stopRec(id: string): Promise<void> {
  TmaxTv?.recStop?.(id);
  await update(id, { end: Date.now() - 3 * 60000 });
  await recTick();
}

/** Quita la grabación programada de un programa (canal + hora de inicio). */
export async function cancelRecAt(channelKey: string, start: number): Promise<void> {
  const db = await getDb();
  const r = await db.getFirstAsync<{ id: string; status: string }>(
    "SELECT id, status FROM recordings WHERE channel_key = ? AND start = ? AND status IN ('scheduled','recording')", [channelKey, start]);
  if (!r) return;
  if (r.status === 'recording') return stopRec(r.id);
  return cancelRec(r.id);
}

/** Canales que se están grabando ahora mismo. */
export async function recordingNow(): Promise<Set<string>> {
  const db = await getDb();
  const rows = await db.getAllAsync<{ channel_key: string }>("SELECT channel_key FROM recordings WHERE status = 'recording'");
  return new Set(rows.map((r) => r.channel_key));
}

export async function cancelRec(id: string): Promise<void> {
  await update(id, { status: 'cancelled' });
  notify();
}

export async function deleteRec(r: TvRecording): Promise<void> {
  TmaxTv?.recStop?.(r.id);
  if (r.file) {
    try {
      TmaxTv?.deleteFile?.(r.file);
    } catch {
      // el archivo ya no estaba (p. ej. se quitó la USB)
    }
  }
  const db = await getDb();
  await db.runAsync('DELETE FROM recordings WHERE id = ?', [r.id]);
  notify();
}

const restarts = new Map<string, number>();
let ticking = false;

/** Arranca, sigue y termina las grabaciones según su horario. La llama la app cada 30 s. */
export async function recTick(): Promise<void> {
  if (!recSupported() || ticking) return;
  ticking = true;
  try {
    const db = await getDb();
    const list = await db.getAllAsync<TvRecording>(
      "SELECT id, channel_key, channel_name, source_id, title, start, end, status, file, bytes, error FROM recordings WHERE status IN ('scheduled','recording')",
    );
    const now = Date.now();
    const { start, stop, missed } = dvrTick(list, now);
    for (const r of missed) await update(r.id, { status: 'missed', error: 'La app no estaba abierta a esa hora.' });
    for (const r of stop) {
      TmaxTv!.recStop!(r.id);
      const info = TmaxTv!.recInfo!(r.id);
      const bytes = info.bytes ?? r.bytes ?? 0;
      await update(r.id, { status: bytes > 0 ? 'done' : 'failed', bytes, error: bytes > 0 ? null : (info.error ?? 'No se grabó nada.') });
      TmaxTv!.recForget!(r.id);
    }
    // Las que deben estar grabando: arrancar las nuevas y revivir las que se cayeron (p. ej. la app se cerró).
    const running = [...start, ...list.filter((r) => r.status === 'recording' && !stop.includes(r))];
    for (const r of running) {
      const info = TmaxTv!.recInfo!(r.id);
      if (info.state === 'recording') {
        if (info.bytes !== undefined && info.bytes !== r.bytes) await update(r.id, { bytes: info.bytes });
        continue;
      }
      const n = restarts.get(r.id) ?? 0;
      if (info.state !== 'none' && n >= 5) {
        await update(r.id, { status: (r.bytes ?? 0) > 0 ? 'done' : 'failed', error: info.error ?? 'Se perdió la conexión.' });
        TmaxTv!.recForget!(r.id);
        continue;
      }
      if (info.state !== 'none') restarts.set(r.id, n + 1);
      try {
        const ch = await getChannelByKey(r.channel_key);
        if (!ch) throw new Error('El canal ya no está en la lista');
        const dir = await recDir();
        if (!dir) throw new Error('No hay dónde guardar (¿memoria llena o USB quitada?)');
        const file = r.file ?? `${dir.path}/${recordingFileName(r, 'ts', new Date().getTimezoneOffset())}`;
        const t = await resolvePlayback(ch, { forceNewToken: true });
        const headers: Record<string, string> = { ...(t.headers ?? {}) };
        TmaxTv!.recForget!(r.id);
        TmaxTv!.recStart!(r.id, t.url, headers, file);
        await update(r.id, { status: 'recording', file, error: null });
      } catch (e) {
        await update(r.id, { status: 'failed', error: e instanceof Error ? e.message : String(e) });
      }
    }
  } finally {
    ticking = false;
    notify();
  }
}
