// Control parental: un PIN de 4 números y una lista de grupos, canales y categorías bloqueados.
// Lo bloqueado no se ve en ningún lado (guía, búsqueda, películas, series) hasta que alguien escribe el
// PIN; en un perfil infantil no se ve nunca. Todo se guarda solo en este equipo (TV, celular o iPad).
import { getDb, getSetting, setSetting } from './db';
import type { ChannelItem, GroupItem } from './queries';

import { currentProfile, onProfile } from './profiles';

export type LockKind = 'group' | 'channel' | 'vodcat';

let locks = new Set<string>();
let loaded = false;
let unlocked = false; // hasta cerrar la app (o cambiar de perfil)
let pinCache: string | null = null;
const listeners = new Set<() => void>();

onProfile(() => {
  unlocked = false;
  notify();
});

function notify() {
  listeners.forEach((l) => l());
}

export function onLocks(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

async function ensure(): Promise<void> {
  if (loaded) return;
  const db = await getDb();
  await db.execAsync('CREATE TABLE IF NOT EXISTS tv_locks (id TEXT PRIMARY KEY NOT NULL, kind TEXT NOT NULL);');
  const rows = await db.getAllAsync<{ id: string; kind: string }>('SELECT id, kind FROM tv_locks');
  locks = new Set(rows.map((r) => `${r.kind}|${r.id}`));
  pinCache = (await getSetting('tvParentalPin')) || null;
  loaded = true;
}

export async function loadLocks(): Promise<void> {
  await ensure();
}

/** Volver a leer todo (p. ej. después de restaurar un respaldo). */
export async function reloadLocks(): Promise<void> {
  loaded = false;
  unlocked = false;
  await ensure();
  notify();
}

export async function parentalPin(): Promise<string | null> {
  await ensure();
  return pinCache;
}

export async function setParentalPin(pin: string | null): Promise<void> {
  await ensure();
  await setSetting('tvParentalPin', pin ?? '');
  pinCache = pin || null;
  notify();
}

export async function checkParentalPin(pin: string): Promise<boolean> {
  await ensure();
  return !!pinCache && pin === pinCache;
}

/** ¿Lo bloqueado está escondido ahora? (En perfil infantil, siempre.) */
export function locksActive(): boolean {
  if (!loaded || locks.size === 0) return false;
  return currentProfile().kid || !unlocked;
}

export function isUnlocked(): boolean {
  return unlocked && !currentProfile().kid;
}

/** Mostrar lo bloqueado hasta cerrar la app (después de escribir el PIN). En perfil infantil no aplica. */
export function setUnlocked(v: boolean): void {
  unlocked = v && !currentProfile().kid;
  notify();
}

export function isLocked(kind: LockKind, id: string): boolean {
  return locks.has(`${kind}|${id}`);
}

export function lockCount(): number {
  return locks.size;
}

export async function setLocked(kind: LockKind, id: string, on: boolean): Promise<void> {
  await ensure();
  const db = await getDb();
  if (on) await db.runAsync('INSERT OR REPLACE INTO tv_locks (id, kind) VALUES (?, ?)', [id, kind]);
  else await db.runAsync('DELETE FROM tv_locks WHERE id = ? AND kind = ?', [id, kind]);
  if (on) locks.add(`${kind}|${id}`);
  else locks.delete(`${kind}|${id}`);
  notify();
}

export async function clearLocks(): Promise<void> {
  await ensure();
  const db = await getDb();
  await db.runAsync('DELETE FROM tv_locks');
  locks = new Set();
  notify();
}

/** Quita los grupos bloqueados (si el bloqueo está activo). */
export function visibleGroups<T extends Pick<GroupItem, 'id'>>(list: T[]): T[] {
  if (!locksActive()) return list;
  return list.filter((g) => !isLocked('group', g.id));
}

/** Quita los canales bloqueados o de un grupo bloqueado (también en Favoritos, Recientes y Buscar). */
export function visibleChannels<T extends Pick<ChannelItem, 'key' | 'group_id'>>(list: T[]): T[] {
  if (!locksActive()) return list;
  return list.filter((c) => !isLocked('channel', c.key) && !(c.group_id && isLocked('group', c.group_id)));
}

/** Quita películas y series de una categoría bloqueada. */
export function visibleVod<T extends { category_id: string | null }>(list: T[]): T[] {
  if (!locksActive()) return list;
  return list.filter((x) => !(x.category_id && isLocked('vodcat', x.category_id)));
}
