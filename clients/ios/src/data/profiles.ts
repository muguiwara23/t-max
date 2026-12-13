// Perfiles: cada persona tiene sus favoritos, sus recientes, su avance en películas/series, su último
// canal y su idioma. Lo usan T-Max TV y la app del celular/iPad. Lo que es de la lista (grupos ocultos, orden, bloqueos) es igual para todos.
//
// Cómo funciona: las tablas de siempre guardan los datos del perfil ACTIVO (así el resto del código no
// cambia). Al cambiar de perfil, lo del perfil que sale se guarda aparte (tv_profile_stash) y se pone
// lo del perfil que entra, todo en una sola transacción. Lo que ya existía queda en "Principal".
import { getDb, getSetting, setSetting } from './db';

export interface Profile {
  id: string;
  name: string;
  /** Perfil infantil: no ve nada bloqueado y no entra a Ajustes sin el PIN de control parental. */
  kid: boolean;
  /** PIN para entrar a este perfil (vacío = sin PIN). */
  pin: string;
}

const MAIN: Profile = { id: 'main', name: 'Principal', kid: false, pin: '' };
/** Ajustes que son de cada persona. */
// (tv… = T-Max TV; los demás, celular/iPad. Cada equipo solo tiene los suyos.)
const PER_PROFILE_SETTINGS = ['tvLast', 'tvAudioLang', 'tvSubLang', 'tvSubStyle', 'tvVodSub', 'tvVodAudio', 'vodAudioLast', 'audioLang', 'subLang', 'subStyle'];

/** Lo que cada app vuelve a leer al cambiar de perfil (p. ej. sus ajustes), antes de avisar. */
let reloadHook: () => Promise<unknown> = async () => {};
export function setProfileReload(fn: () => Promise<unknown>): void {
  reloadHook = fn;
}

let current: Profile = MAIN;
const listeners = new Set<(p: Profile) => void>();

export function currentProfile(): Profile {
  return current;
}

export function onProfile(l: (p: Profile) => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

export async function listProfiles(): Promise<Profile[]> {
  let list: Profile[] = [];
  try {
    list = JSON.parse((await getSetting('tvProfiles')) ?? '[]') as Profile[];
  } catch {
    list = [];
  }
  if (!list.some((p) => p.id === 'main')) list.unshift(MAIN);
  return list;
}

async function saveProfiles(list: Profile[]): Promise<void> {
  await setSetting('tvProfiles', JSON.stringify(list));
}

/** Al arrancar: cuál es el perfil activo (el último que se usó). */
export async function loadCurrentProfile(): Promise<Profile> {
  const list = await listProfiles();
  const id = (await getSetting('tvProfile')) ?? 'main';
  current = list.find((p) => p.id === id) ?? list[0] ?? MAIN;
  return current;
}

/** Al abrir la app: preguntar "¿Quién está viendo?" o entrar directo con el último perfil. */
export async function askOnStart(): Promise<boolean> {
  return ((await getSetting('tvProfileStart')) ?? 'ask') !== 'last';
}
export async function setAskOnStart(ask: boolean): Promise<void> {
  await setSetting('tvProfileStart', ask ? 'ask' : 'last');
}

export async function saveProfile(p: Profile): Promise<Profile[]> {
  const list = await listProfiles();
  const i = list.findIndex((x) => x.id === p.id);
  if (i >= 0) list[i] = p;
  else list.push(p);
  await saveProfiles(list);
  if (p.id === current.id) {
    current = p;
    listeners.forEach((l) => l(current));
  }
  return list;
}

export function newProfileId(): string {
  return `p${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
}

async function ensureStash(): Promise<void> {
  const db = await getDb();
  await db.execAsync(
    'CREATE TABLE IF NOT EXISTS tv_profile_stash (profile_id TEXT NOT NULL, kind TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY (profile_id, kind));',
  );
}

type UcRow = { key: string; favorite: number; fav_sort: number | null; last_watched: number | null };
type UvRow = Record<string, string | number | null>;

/** Cambia al perfil `id`: guarda los datos del que sale y pone los del que entra. */
export async function switchProfile(id: string): Promise<Profile> {
  const list = await listProfiles();
  const to = list.find((p) => p.id === id);
  if (!to) throw new Error('Ese perfil ya no existe');
  if (to.id === current.id) return current;
  await ensureStash();
  const db = await getDb();
  const from = current.id;
  await db.withTransactionAsync(async () => {
    // 1) Guardar lo del perfil que sale.
    const uc = await db.getAllAsync<UcRow>(
      'SELECT key, favorite, fav_sort, last_watched FROM user_channels WHERE favorite = 1 OR last_watched IS NOT NULL',
    );
    const uv = await db.getAllAsync<UvRow>('SELECT * FROM user_vod');
    const st: Record<string, string> = {};
    for (const k of PER_PROFILE_SETTINGS) {
      const r = await db.getFirstAsync<{ value: string }>('SELECT value FROM settings WHERE key = ?', [k]);
      if (r) st[k] = r.value;
    }
    const put = (kind: string, data: unknown) =>
      db.runAsync('INSERT OR REPLACE INTO tv_profile_stash (profile_id, kind, data) VALUES (?, ?, ?)', [from, kind, JSON.stringify(data)]);
    await put('uc', uc);
    await put('uv', uv);
    await put('st', st);

    // 2) Dejar las tablas limpias (lo que es de la lista, como ocultos y orden, no se toca).
    await db.runAsync('UPDATE user_channels SET favorite = 0, fav_sort = NULL, last_watched = NULL');
    await db.runAsync('DELETE FROM user_vod');
    for (const k of PER_PROFILE_SETTINGS) await db.runAsync('DELETE FROM settings WHERE key = ?', [k]);

    // 3) Poner lo del perfil que entra.
    const get = async <T>(kind: string, def: T): Promise<T> => {
      const r = await db.getFirstAsync<{ data: string }>('SELECT data FROM tv_profile_stash WHERE profile_id = ? AND kind = ?', [to.id, kind]);
      try {
        return r ? (JSON.parse(r.data) as T) : def;
      } catch {
        return def;
      }
    };
    for (const r of await get<UcRow[]>('uc', [])) {
      await db.runAsync(
        `INSERT INTO user_channels (key, favorite, fav_sort, last_watched) VALUES (?, ?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET favorite = excluded.favorite, fav_sort = excluded.fav_sort, last_watched = excluded.last_watched`,
        [r.key, r.favorite, r.fav_sort, r.last_watched],
      );
    }
    for (const r of await get<UvRow[]>('uv', [])) {
      const cols = Object.keys(r);
      if (!cols.length || cols.some((c) => !/^[a-z_]+$/.test(c))) continue;
      await db.runAsync(
        `INSERT OR REPLACE INTO user_vod (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`,
        cols.map((c) => r[c] ?? null),
      );
    }
    for (const [k, v] of Object.entries(await get<Record<string, string>>('st', {}))) {
      if (PER_PROFILE_SETTINGS.includes(k)) await db.runAsync('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', [k, v]);
    }
    await db.runAsync('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', ['tvProfile', to.id]);
  });
  current = to;
  await reloadHook().catch(() => {});
  listeners.forEach((l) => l(current));
  return current;
}

/** Borra un perfil que no está en uso (Principal no se puede borrar). */
export async function deleteProfile(id: string): Promise<Profile[]> {
  if (id === 'main' || id === current.id) throw new Error('No se puede borrar el perfil en uso ni Principal');
  await ensureStash();
  const db = await getDb();
  await db.runAsync('DELETE FROM tv_profile_stash WHERE profile_id = ?', [id]);
  const list = (await listProfiles()).filter((p) => p.id !== id);
  await saveProfiles(list);
  return list;
}
