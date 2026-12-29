// Listas de Jellyfin: entrar, bajar las bibliotecas, reproducir y compartir lo visto con el servidor de la persona.
// Las fichas y el avance se guardan en las mismas tablas que las demás listas, así que "Continuar viendo", favoritos,
// recomendaciones y respaldos funcionan igual. Las rutas del servidor están en packages/core/src/jellyfin.ts.
//
// Compartir lo visto (los favoritos y el avance, de ida y vuelta) está APAGADO por defecto: se enciende por lista y vale
// para el perfil que estaba en uso al encenderlo, porque una lista de Jellyfin entra con un solo usuario.
import * as SecureStore from 'expo-secure-store';
import {
  AppError, JellyfinClient, findJellyfin, jellyfinSignIn, mergeJellyfin,
  type Category, type JellyfinDevice, type JellyfinSend, type JellyfinState, type JellyfinSubtitle, type SeriesDetail, type SeriesSummary, type VodMovie, type VodMovieDetail,
} from '@tmax/core';

import { DEVICE } from '../platform/device';
import { APP_VERSION } from '../version';
import { getDb, getSetting, setSetting } from './db';
import type { SkipSeg } from './introdb-model';
import { currentProfile } from './profiles';
import { getSecrets, listSources, saveSource, saveSourceSettings, sourceSettings, type Source } from './sources';
import { episodeKey, episodeLabel, mapVod, movieKey, seriesKey, type VodCategoryRow, type VodItemRow } from './vod-mapping';

// ---------- Red y aparato ----------

const send: JellyfinSend = async (r) => {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), r.timeoutMs ?? 30000);
  try {
    const res = await fetch(r.url, { method: r.method, headers: r.headers, body: r.body, signal: ctl.signal });
    return { status: res.status, url: res.url, text: await res.text() };
  } catch (e) {
    if (e instanceof Error && e.name === 'AbortError') throw new AppError('NET_TIMEOUT', 'El servidor no respondió a tiempo.');
    throw new AppError('NET_OFFLINE', 'No se pudo conectar con el servidor.');
  } finally {
    clearTimeout(t);
  }
};

const random = () => Math.random().toString(36).slice(2, 12).padEnd(10, '0');
let self = { name: `T-Max (${DEVICE})`, version: APP_VERSION };
/** Cómo se llama este aparato en el panel de Jellyfin (la TV y la PC ponen el suyo). */
export function setJellyfinDevice(name: string, version: string): void {
  self = { name, version };
}
let install: Promise<string> | null = null;
/** Un número al azar por instalación. No va en los respaldos: dos aparatos no deben ser el mismo para el servidor. */
function device(): Promise<JellyfinDevice> {
  install ??= (async () => {
    const saved = await SecureStore.getItemAsync('tmax.jellyfin.aparato').catch(() => null);
    if (saved) return saved;
    const id = random() + random();
    await SecureStore.setItemAsync('tmax.jellyfin.aparato', id).catch(() => {});
    return id;
  })();
  return install.then((id) => ({ ...self, id }));
}

async function clientOf(source: Source): Promise<JellyfinClient> {
  const k = await getSecrets(source.id);
  if (!k.token || !k.userId) throw new AppError('AUTH_EXPIRED', 'Jellyfin necesita que entres otra vez. Edita la lista y escribe tu contraseña.');
  return new JellyfinClient(send, { server: source.config.server ?? '', userId: k.userId, token: k.token }, await device());
}

const find = async (id: string) => (await listSources()).find((s) => s.id === id && s.type === 'jellyfin') ?? null;
async function need(id: string): Promise<Source> {
  const s = await find(id);
  if (!s) throw new Error('La lista de este título ya no existe.');
  return s;
}

// ---------- Agregar o editar la lista ----------

export interface JellyfinForm {
  id?: string;
  name: string;
  server: string;
  username: string;
  /** Vacía al editar = seguir con el permiso que ya se tiene. */
  password: string;
  /** Compartir lo visto y los favoritos con el servidor. Sin decir = como estaba (apagado si es nueva). */
  share?: boolean;
}

/** Los errores del servidor ya vienen escritos para personas: se muestran sin su código. */
const clear = async <T>(p: Promise<T>): Promise<T> => {
  try {
    return await p;
  } catch (e) {
    throw e instanceof AppError && e.detail ? new Error(e.detail) : e;
  }
};

/** Entra al servidor y guarda la lista. Falla (sin guardar nada) si no se puede entrar. */
export const saveJellyfin = (f: JellyfinForm): Promise<string> => clear(save(f));
async function save(f: JellyfinForm): Promise<string> {
  const old = f.id ? await need(f.id) : null;
  const user = f.username.trim();
  if (!f.server.trim()) throw new Error('Falta la dirección de tu servidor Jellyfin.');
  if (!user) throw new Error('Falta el usuario.');
  const dev = await device();
  const secrets = old ? await getSecrets(old.id) : {};
  let server = old?.config.server ?? '';
  let name = f.name.trim();
  // Una contraseña vacía es válida en Jellyfin; al editar significa "la misma".
  if (!old || f.password || user !== old.config.username || !secrets.token) {
    // Cada vez que se entra es un permiso aparte: así no se cierra el de otro aparato que venga de un respaldo.
    const s = await jellyfinSignIn(send, f.server, user, f.password, { ...dev, id: `${dev.id}-${random()}` });
    if (old && s.userId !== secrets.userId) await startOver(old.id);
    server = s.server;
    name ||= s.serverName;
    secrets.token = s.token;
    secrets.userId = s.userId;
  } else if (f.server.trim() !== server) {
    server = (await findJellyfin(send, f.server)).server;
    await new JellyfinClient(send, { server, userId: secrets.userId ?? '', token: secrets.token }, dev).check();
  }
  const settings = { ...(old?.config.settings ?? { autoRefreshHours: 12 }) };
  if (f.share !== undefined && (!old || f.share !== jellyfinShares(old))) {
    if (old) await startOver(old.id);
    settings.syncProfile = f.share ? currentProfile().id : '';
  }
  return saveSource({ id: old?.id, type: 'jellyfin', name: name || old?.name || 'Jellyfin', config: { ...(old?.config ?? {}), server, username: user, settings }, secrets: { token: secrets.token, userId: secrets.userId } });
}

// ---------- Actualizar ----------

export async function loadJellyfin(source: Source, progress: (msg: string) => void): Promise<{ categories: VodCategoryRow[]; items: VodItemRow[]; counts: { movies: number; series: number }; states: JellyfinState[] }> {
  const c = await clientOf(source);
  progress('Conectando con Jellyfin…');
  const libs = await c.libraries();
  const movies: VodMovie[] = [];
  const series: SeriesSummary[] = [];
  const states: JellyfinState[] = [];
  const movieCats: Category[] = [];
  const seriesCats: Category[] = [];
  for (const lib of libs) {
    for (const kind of ['movie', 'series'] as const) {
      if (!(kind === 'movie' ? lib.movies : lib.series)) continue;
      const r = await c.items(lib, kind, (n, total) => progress(`Descargando ${lib.category.name} (${n} de ${total})…`));
      if (!r.states.length) continue;
      (kind === 'movie' ? movieCats : seriesCats).push(lib.category);
      for (const m of r.movies) movies.push(m);
      for (const s of r.series) series.push(s);
      for (const s of r.states) states.push(s);
    }
  }
  const v = mapVod(source.id, movieCats, movies, seriesCats, series);
  return { ...v, counts: { movies: movies.length, series: series.length }, states };
}

// ---------- Fichas y video ----------

export async function jellyfinMovie(sourceId: string, id: string): Promise<VodMovieDetail> {
  const s = await need(sourceId);
  const r = await clear(clientOf(s).then((c) => c.movie(id)));
  await apply(s, [r.state]).catch(() => {});
  return r.detail;
}

export async function jellyfinSeries(sourceId: string, id: string): Promise<SeriesDetail> {
  const s = await need(sourceId);
  const r = await clear(clientOf(s).then((c) => c.series(id)));
  await apply(s, r.states).catch(() => {});
  return r.detail;
}

/** La versión que eligió la persona para un título que tiene varias ('' = la principal). */
export const getVersion = async (itemId: string): Promise<string> => (await getSetting(`jfVer:${itemId}`)) ?? '';
export const setVersion = (itemId: string, versionId: string): Promise<void> => setSetting(`jfVer:${itemId}`, versionId);

export async function jellyfinPlay(source: Source, itemId: string): Promise<{ uri: string; headers: Record<string, string>; subs: JellyfinSubtitle[] }> {
  const own = sourceSettings(source);
  const version = await getVersion(itemId);
  const r = await clear(clientOf(source).then((c) => c.playback(itemId, { version, maxMbps: own.maxMbps })));
  return { uri: r.url, headers: own.userAgent ? { 'User-Agent': own.userAgent, ...r.headers } : r.headers, subs: r.subs };
}

/** Intro y créditos que el propio servidor tiene marcados. null = no es de Jellyfin o no los tiene. */
export async function jellyfinSkips(sourceId: string, itemId: string): Promise<SkipSeg[] | null> {
  const s = await find(sourceId);
  if (!s) return null;
  const l = await (await clientOf(s)).segments(itemId).catch(() => []);
  return l.length ? l : null;
}

// ---------- Compartir lo visto con el servidor ----------

/** ¿Se comparte lo de esta lista con el perfil que está en uso? */
export const jellyfinShares = (s: Source): boolean => s.type === 'jellyfin' && !!sourceSettings(s).syncProfile && sourceSettings(s).syncProfile === currentProfile().id;

/** Encender o apagar desde las opciones de la lista. */
export async function setJellyfinShare(id: string, on: boolean): Promise<void> {
  const s = await need(id);
  await startOver(id);
  await saveSourceSettings(id, { ...sourceSettings(s), syncProfile: on ? currentProfile().id : '' });
}

/** La próxima vez se compara todo desde cero (y así no se borra nada de lo que cambió mientras tanto). */
async function startOver(id: string): Promise<void> {
  queues.delete(id);
  saved.delete(id);
  finished.clear();
  pulled.delete(syncKey(id));
  await setSetting(syncKey(id), '');
  await setSetting(`jfPend:${id}`, '');
}

const syncKey = (id: string) => `jfSync:${id}:${currentProfile().id}`;
const lastSync = async (id: string) => Number((await getSetting(syncKey(id))) ?? 0) || 0;

/** Lo que falta por avisar. `played` y `pos` no van juntos: manda lo último que pasó. */
interface Op {
  fav?: boolean;
  played?: boolean;
  pos?: number;
  at: number;
}
const queues = new Map<string, Promise<Map<string, Op>>>();
const saved = new Set<string>(); // colas que quedaron escritas en la base porque no había conexión
const sending = new Map<string, Promise<boolean>>();
const finished = new Set<string>(); // ya avisadas como vistas en esta sesión: el reproductor guarda varias veces al final

function queueOf(id: string): Promise<Map<string, Op>> {
  let q = queues.get(id);
  if (!q) {
    q = getSetting(`jfPend:${id}`).then((raw) => {
      const m = new Map<string, Op>();
      try {
        for (const [k, v] of Object.entries(JSON.parse(raw || '{}') as Record<string, Op>)) m.set(k, v);
      } catch {
        // dañada: se empieza de cero
      }
      if (m.size) saved.add(id);
      return m;
    });
    queues.set(id, q);
  }
  return q;
}

async function put(id: string, item: string, op: Op): Promise<void> {
  const q = await queueOf(id);
  const next: Op = { ...q.get(item), ...op };
  if (op.pos !== undefined) delete next.played;
  if (op.played !== undefined) delete next.pos;
  q.set(item, next);
}

/** Manda lo pendiente, en orden. false = algo quedó sin mandar (sin conexión); se intenta la próxima vez. */
function flush(source: Source): Promise<boolean> {
  const id = source.id;
  let p = sending.get(id);
  if (!p) {
    p = (async () => {
      const q = await queueOf(id);
      if (!q.size) return true;
      const c = await clientOf(source);
      let ok = true;
      let at = 0;
      while (ok && q.size) {
        const [item, op] = q.entries().next().value as [string, Op];
        q.delete(item);
        try {
          if (op.fav !== undefined) await c.setFavorite(item, op.fav);
          if (op.played !== undefined) await c.setPlayed(item, op.played, op.at);
          if (op.pos !== undefined) await c.setPosition(item, op.pos, op.at);
          at = Math.max(at, op.at);
        } catch (e) {
          // Un título que ya no existe o sin permiso no se vuelve a intentar.
          if (e instanceof AppError && (e.httpStatus === 404 || e.httpStatus === 403)) continue;
          const newer = q.get(item);
          q.delete(item);
          await put(id, item, op);
          if (newer) await put(id, item, newer);
          ok = false;
        }
      }
      if (q.size) {
        await setSetting(`jfPend:${id}`, JSON.stringify(Object.fromEntries(q)));
        saved.add(id);
      } else {
        if (saved.delete(id)) await setSetting(`jfPend:${id}`, '');
        // Todo quedó igual en los dos lados hasta aquí.
        const was = await lastSync(id);
        if (was && at > was) await setSetting(syncKey(id), String(at));
      }
      return ok;
    })().catch(() => false).finally(() => sending.delete(id));
    sending.set(id, p);
  }
  return p;
}

/** Algo cambió aquí en estos títulos. No hace nada si no son de Jellyfin o no se comparte. */
export async function jellyfinNote(keys: string[], what: Omit<Op, 'at'>): Promise<void> {
  const id = keys[0]?.split(':')[0];
  const s = id ? await find(id) : null;
  if (!s || !jellyfinShares(s)) return;
  for (const k of keys) {
    const item = k.split(':').slice(2).join(':');
    if (!item) continue;
    if (what.played && finished.has(k)) continue;
    if (what.played) finished.add(k);
    else if (what.played === false || what.pos !== undefined) finished.delete(k);
    await put(s.id, item, { ...what, at: Date.now() });
  }
  await flush(s);
}

type Row = { key: string; position: number; completed: number; favorite: number; updated: number };
const keyOf = (id: string, s: JellyfinState) => (s.kind === 'movie' ? movieKey : s.kind === 'series' ? seriesKey : episodeKey)(id, s.id);

/** Empareja lo del servidor con lo de aquí. Solo toca títulos que el servidor sí contestó. */
async function apply(source: Source, list: JellyfinState[]): Promise<void> {
  if (!jellyfinShares(source) || !list.length) return;
  const db = await getDb();
  const id = source.id;
  const since = await lastSync(id);
  const waiting = await queueOf(id);
  const rows = async <T>(sql: string, keys: string[]): Promise<T[]> => {
    const out: T[] = [];
    for (let i = 0; i < keys.length; i += 400) {
      const part = keys.slice(i, i + 400);
      out.push(...(await db.getAllAsync<T>(`${sql} (${part.map(() => '?').join(',')})`, part)));
    }
    return out;
  };
  const local = new Map((await rows<Row>('SELECT key, position, completed, favorite, updated FROM user_vod WHERE key IN', list.map((s) => keyOf(id, s)))).map((r) => [r.key, r]));
  const parents = [...new Set(list.map((s) => (s.kind === 'episode' ? seriesKey(id, s.seriesId ?? '') : keyOf(id, s))))];
  const known = new Map((await rows<{ key: string; title: string; poster: string | null }>('SELECT key, title, poster FROM vod_items WHERE key IN', parents)).map((r) => [r.key, r]));
  const todo: { sql: string; args: (string | number | null)[] }[] = [];
  let pushes = 0;
  for (const s of list) {
    const key = keyOf(id, s);
    const own = known.get(s.kind === 'episode' ? seriesKey(id, s.seriesId ?? '') : key);
    if (!own || waiting.has(s.id)) continue;
    const l = local.get(key);
    const m = mergeJellyfin(l ? { position: l.position, completed: !!l.completed, favorite: !!l.favorite, updated: l.updated } : null, s, since);
    if (m.push.progress && l) {
      await put(id, s.id, l.completed ? { played: true, at: l.updated } : { pos: l.position, at: l.updated });
      pushes++;
    }
    if (m.push.favorite) {
      await put(id, s.id, { fav: true, at: Date.now() });
      pushes++;
    }
    if (!m.save && m.favorite === null) continue;
    const p = m.save ?? { position: l?.position ?? 0, completed: !!l?.completed, updated: l?.updated ?? 0 };
    const ep = s.kind === 'episode';
    todo.push({
      sql: `INSERT INTO user_vod (key, kind, position, duration, completed, favorite, updated, parent_key, title, subtitle, poster) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(key) DO UPDATE SET position = excluded.position, duration = CASE WHEN excluded.duration > 0 THEN excluded.duration ELSE user_vod.duration END,
        completed = excluded.completed, favorite = excluded.favorite, updated = excluded.updated`,
      args: [key, s.kind, p.position, s.durationSec, p.completed ? 1 : 0, (m.favorite ?? !!l?.favorite) ? 1 : 0, p.updated, ep ? own.key : null, own.title,
        ep ? `${episodeLabel({ season: s.season ?? 1, episode: s.episode ?? 0 })} · ${s.title}` : null, own.poster],
    });
  }
  if (todo.length) await db.withTransactionAsync(async () => {
    for (const t of todo) await db.runAsync(t.sql, t.args);
  });
  if (pushes) void flush(source);
}

const pulled = new Map<string, number>();
const pulling = new Map<string, Promise<void>>();

/** Trae lo último que se vio en otros aparatos. `states` = lo que ya se bajó al actualizar la lista. */
export function pullJellyfin(source: Source, states: JellyfinState[] = []): Promise<void> {
  if (!jellyfinShares(source)) return Promise.resolve();
  const k = syncKey(source.id);
  let p = pulling.get(k);
  if (!p) {
    p = (async () => {
      const at = Date.now();
      pulled.set(k, at);
      // Primero lo de aquí: si no se puede mandar, tampoco se trae nada que lo pise.
      if (!(await flush(source))) return;
      const c = await clientOf(source);
      const all = new Map(states.map((s) => [s.id, s]));
      for (const s of await c.recent()) all.set(s.id, s);
      if (!(await lastSync(source.id))) {
        // La primera vez también se compara lo que ya se había visto aquí, para no perder nada.
        const db = await getDb();
        const mine = await db.getAllAsync<{ key: string }>("SELECT key FROM user_vod WHERE key LIKE ? AND (position > 0 OR completed = 1 OR favorite = 1)", [`${source.id}:%`]);
        const missing = mine.map((r) => r.key.split(':').slice(2).join(':')).filter((x) => x && !all.has(x));
        for (const s of await c.states(missing)) all.set(s.id, s);
      }
      if (syncKey(source.id) !== k) return; // cambió de perfil mientras tanto
      await apply(source, [...all.values()]);
      if (await flush(source)) await setSetting(k, String(at));
    })().catch(() => {}).finally(() => pulling.delete(k));
    pulling.set(k, p);
  }
  return p;
}

/** Antes de mostrar "Continuar viendo": trae lo de otros aparatos, sin hacer esperar más de 2 segundos ni repetir a cada rato. */
export async function freshJellyfin(sources: Source[]): Promise<void> {
  const due = sources.filter((s) => s.enabled && s.lastRefresh && jellyfinShares(s) && Date.now() - (pulled.get(syncKey(s.id)) ?? 0) > 60000);
  if (!due.length) return;
  await Promise.race([Promise.all(due.map((s) => pullJellyfin(s))), new Promise((r) => setTimeout(r, 2000))]);
}
