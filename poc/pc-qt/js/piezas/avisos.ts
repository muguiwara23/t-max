// Avisos de "Mis programas" mientras T-Max está abierta (en la PC no hay quien los dé con la app cerrada).
import { nativo } from './nativo.ts';
export type NotifData = { type: 'reminder'; channelKey: string } | { type: 'recording'; recordingId: string; channelKey: string };
export const ensureNotifyPermission = (): Promise<boolean> => Promise.resolve(true);
export function notifyAt(at: number, title: string, body: string, data: NotifData): Promise<string | null> {
  const falta = at - Date.now();
  if (falta <= 2000 || falta > 24 * 86400000) return Promise.resolve(null);
  return Promise.resolve(String(nativo.despues(falta, () => nativo.avisa('recordatorio', JSON.stringify({ title, body: body.replace(' · deja T-Max abierto para que grabe', ''), ...data })))));
}
export const notifyNow = (title: string, body: string): Promise<void> => { nativo.avisa('noticia', JSON.stringify({ title, body: body.replace('T-Max → DVR', 'Grabaciones') })); return Promise.resolve(); };
export const cancelNotify = (id: string | null | undefined): Promise<void> => { if (id) nativo.cancelar(Number(id)); return Promise.resolve(); };
export const onNotificationTap = (): (() => void) => () => {};
