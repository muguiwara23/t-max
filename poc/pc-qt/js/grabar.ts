// Grabaciones. Las reglas (márgenes, qué toca, nombres, partes) son las de la app del iPad (data/dvr*.ts); aquí se decide
// quién graba: un mpv escondido (src/grabador.cpp) o, si el proveedor solo deja una conexión, el mismo video que se está viendo.
import * as G from '../../../clients/ios/src/data/dvr.ts';
import { dvrTick } from '../../../clients/ios/src/data/dvr-model.ts';
import { getChannelByKey, type ChannelItem } from '../../../clients/ios/src/data/queries.ts';
import { listSources } from '../../../clients/ios/src/data/sources.ts';
import { getSetting, setSetting } from '../../../clients/ios/src/data/db.ts';
import { userVodFor } from '../../../clients/ios/src/data/vod.ts';
import { carpeta, ponerCarpeta } from './piezas/archivos.ts';
import { nativo } from './piezas/nativo.ts';

interface Toma { rec: G.Recording; canal: ChannelItem; mismo: boolean; abierta: boolean; intentos: number; parando: boolean }
type Enlace = (clave: string, intento: number) => Promise<{ url: string; headers: Record<string, string>; props: [string, string][] }>;

const TOMAS = new Map<string, Toma>();
const VIENDO = new Map<number, { canal: string; fuente: string }>(); // qué hay en cada video
const avisadas = new Set<string>();
const A_LA_VEZ = 3;
let pedirEnlace: Enlace;
let ocupado = false;

export function viendo(video: number, canal: string, fuente: string): void { if (fuente) VIENDO.set(video, { canal, fuente }); else VIENDO.delete(video); }
const anunciar = () => nativo.avisa('grabando', JSON.stringify({ cuantas: TOMAS.size, canales: [...TOMAS.values()].map((t) => t.canal.key) }));

async function unaSola(fuente: string): Promise<boolean> {
  const s = (await listSources()).find((x) => x.id === fuente);
  return s?.type === 'stalker' || s?.account?.maxConnections === 1;
}
/** ¿Con qué conexión? null = ahora no se puede: el proveedor deja una sola y está en otra cosa. */
async function como(c: ChannelItem): Promise<'aparte' | 'mismo' | null> {
  if (!(await unaSola(c.source_id))) return 'aparte';
  if ([...VIENDO.values()].some((v) => v.canal === c.key)) return 'mismo';
  const otra = [...VIENDO.values()].some((v) => v.fuente === c.source_id) || [...TOMAS.values()].some((t) => t.canal.source_id === c.source_id);
  return otra ? null : 'aparte';
}

async function conectar(t: Toma): Promise<void> {
  const id = t.rec.id;
  if (t.mismo) return nativo.avisa('grabar', JSON.stringify({ id, archivo: t.rec.file, canal: t.canal.key }));
  try {
    const e = await pedirEnlace(`tmax:c:${t.canal.key}`, t.intentos);
    if (TOMAS.get(id) === t && !t.parando) nativo.avisa('grabar', JSON.stringify({ id, archivo: t.rec.file, url: e.url, headers: e.headers, props: e.props }));
  } catch (e) { await cerro(id, true, e instanceof Error ? e.message : String(e)); }
}

async function arranca(rec: G.Recording, canal: ChannelItem, mismo: boolean): Promise<void> {
  const file = rec.file ?? (await G.newRecordingFile(rec, 'mkv')).uri;
  await G.updateRecording(rec.id, { status: 'recording', file, error: null });
  const t: Toma = { rec: { ...rec, file, status: 'recording' }, canal, mismo, abierta: false, intentos: 0, parando: false };
  TOMAS.set(rec.id, t);
  anunciar();
  await conectar(t);
}

/** Grabar ya. `fin` 0 = hasta que se pare. */
export async function grabarYa(c: ChannelItem, titulo: string, fin: number): Promise<string> {
  if ([...TOMAS.values()].some((t) => t.canal.key === c.key)) throw new Error('Ese canal ya se está grabando.');
  if (TOMAS.size >= A_LA_VEZ) throw new Error(`Ya hay ${A_LA_VEZ} grabaciones a la vez.`);
  const m = await como(c);
  if (!m) throw new Error('Tu proveedor deja una sola conexión y está en uso. Pon ese canal para grabarlo.');
  const f = await G.newRecordingFile({ channel_name: c.name, title: titulo, start: Date.now() }, 'mkv');
  const id = await G.createManualRecording(c, titulo, f as never);
  if (fin > Date.now()) await G.updateRecording(id, { end: fin });
  await arranca((await G.getRecording(id))!, c, m === 'mismo');
  return id;
}

export function parar(id: string): void {
  const t = TOMAS.get(id);
  if (!t) return;
  t.parando = true;
  nativo.avisa('dejarDeGrabar', JSON.stringify({ id }));
}
export function pararCanal(k: string): boolean { const t = [...TOMAS.values()].find((x) => x.canal.key === k); if (t) parar(t.rec.id); return !!t; }
export function abrio(id: string): void { const t = TOMAS.get(id); if (t) t.abierta = true; }

/** El archivo ya se cerró: porque se paró, porque se cortó la señal o porque se cambió de canal. */
export async function cerro(id: string, cortada: boolean, motivo: string): Promise<void> {
  const t = TOMAS.get(id);
  if (!t) return;
  if (!t.abierta && G.recordingBytes(t.rec.file) > 256 * 1024) t.abierta = true; // no avisó, pero sí guardó algo
  const queda = !t.parando && t.rec.end - Date.now() > 5000;
  if (!t.abierta && cortada && queda && t.intentos < 4 && !t.mismo) { // no abrió: se intenta otra vez
    t.intentos++;
    setTimeout(() => { if (TOMAS.get(id) === t && !t.parando) void conectar(t); }, 3000 * t.intentos);
    return;
  }
  TOMAS.delete(id);
  anunciar();
  if (!t.abierta) { if (t.rec.file) nativo.archivo('borra', t.rec.file); await G.updateRecording(id, { status: t.parando ? 'cancelled' : 'failed', error: motivo || 'El canal no abrió para grabar.' }); }
  else {
    await G.finalizeRecording(id, cortada && !t.parando ? { reason: motivo || 'Se cortó la señal; lo demás va en otra parte.' } : {});
    // Grabando con el mismo video, cambiar de canal es terminar; si se cortó la señal, lo que falta va en otra parte.
    if (cortada && queda && !(t.mismo && ![...VIENDO.values()].some((v) => v.canal === t.canal.key))) await G.continueRecording(t.rec);
  }
  nativo.avisa('grabaciones', '{}');
  void tic();
}

async function tic(): Promise<void> {
  if (ocupado) return;
  ocupado = true;
  try {
    const ahora = Date.now(), { start, stop, missed } = dvrTick(await G.activeRecordings(), ahora);
    for (const r of missed) await G.updateRecording(r.id, { status: 'missed', error: 'T-Max no estaba abierta a esa hora.' });
    for (const r of stop) if (TOMAS.has(r.id)) parar(r.id); else await G.updateRecording(r.id, { status: 'failed', error: 'La grabación se interrumpió.' });
    for (const t of [...TOMAS.values()]) if (t.rec.kind === 'manual' && ahora >= t.rec.end) parar(t.rec.id);
    for (const r of start) {
      if (TOMAS.has(r.id) || TOMAS.size >= A_LA_VEZ) continue;
      const c = await getChannelByKey(r.channel_key);
      if (!c) { await G.updateRecording(r.id, { status: 'failed', error: 'Ese canal ya no está en tus listas.' }); continue; }
      const m = await como(c);
      if (m) { await arranca(r, c, m === 'mismo'); continue; }
      if (avisadas.has(r.id)) continue;
      avisadas.add(r.id);
      await G.updateRecording(r.id, { error: 'Esperando: tu proveedor deja una sola conexión y está en uso.' });
      nativo.avisa('noticia', JSON.stringify({ title: `Para grabar «${r.title}»`, body: `Tu proveedor deja una sola conexión: pon ${r.channel_name} o quita lo que estás viendo.` }));
    }
    if (missed.length || start.length) nativo.avisa('grabaciones', '{}');
  } catch { /* se vuelve a intentar en la siguiente vuelta */ } finally { ocupado = false; }
}

export async function encender(enlace: Enlace): Promise<void> {
  pedirEnlace = enlace;
  ponerCarpeta((await getSetting('carpetaGrabaciones')) ?? '');
  await G.recoverInterrupted().catch(() => {});
  setInterval(() => void tic(), 10000);
  void tic();
}
export async function programar(c: ChannelItem, p: Parameters<typeof G.scheduleRecording>[1]): Promise<void> {
  const r = await G.scheduleRecording(c, p);
  if (!r.ok) throw new Error(r.reason ?? 'No se pudo programar.');
  void tic();
}
export async function elegirCarpeta(ruta: string): Promise<void> { await setSetting('carpetaGrabaciones', ruta); ponerCarpeta(ruta); }
export async function lista() {
  const l = await G.listRecordings(), vistas = await userVodFor(l.map((r) => `rec:${r.id}`));
  return { carpeta: carpeta(), grabaciones: l.map((r) => ({ pos: vistas.get(`rec:${r.id}`)?.position ?? 0, dur: vistas.get(`rec:${r.id}`)?.duration ?? 0, id: r.id, titulo: r.title, canal: r.channel_name, clave: r.channel_key, inicio: r.start, fin: r.end, estado: r.status, archivo: r.file ?? '', bytes: r.bytes ?? (r.file && r.status === 'recording' ? G.recordingBytes(r.file) : 0), error: r.error ?? '' })) };
}
export async function quitar(id: string): Promise<void> {
  const r = await G.getRecording(id);
  if (r?.status === 'scheduled') return G.cancelRecording(id);
  if (TOMAS.has(id)) throw new Error('Todavía se está grabando.');
  return G.deleteRecording(id);
}
export const marcadas = async (): Promise<string[]> => [...(await G.scheduledKeys())];
