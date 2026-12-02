// Opciones de cada lista en T-Max TV (además de las de la parte compartida: User-Agent, guía, horas):
// actualizar al abrir, programas pasados, mostrar grupos nuevos, y grupos de Películas/Series
// (ocultar, orden). Todo se guarda solo en esta TV.
import { getDb, getSetting, setSetting } from '@shared/data/db';
import { listGroups, setGroupHidden } from '@shared/data/queries';
import { listSources } from '@shared/data/sources';

export interface ListPrefs {
  /** Actualizar esta lista cada vez que se abre la app. */
  onStart: boolean;
  /** Ofrecer programas pasados (catch-up) en esta lista. */
  catchup: boolean;
  /** Mostrar los grupos nuevos que aparezcan al actualizar (si no, llegan ocultos). */
  showNew: boolean;
  /** Mostrar las películas y las series de esta lista (se pueden apagar por separado). */
  movies: boolean;
  series: boolean;
}

const DEF: ListPrefs = { onStart: false, catchup: true, showNew: true, movies: true, series: true };
const cache = new Map<string, ListPrefs>();

export async function getListPrefs(id: string): Promise<ListPrefs> {
  const hit = cache.get(id);
  if (hit) return hit;
  let p = DEF;
  try {
    p = { ...DEF, ...(JSON.parse((await getSetting(`tvList:${id}`)) ?? '{}') as Partial<ListPrefs>) };
  } catch {
    // ajustes dañados: valores por omisión
  }
  cache.set(id, p);
  return p;
}

export async function setListPrefs(id: string, patch: Partial<ListPrefs>): Promise<ListPrefs> {
  const p = { ...(await getListPrefs(id)), ...patch };
  cache.set(id, p);
  await setSetting(`tvList:${id}`, JSON.stringify(p));
  return p;
}

/** Listas que tienen apagadas sus películas (kind 'movie') o sus series. */
export async function vodHiddenSources(kind: 'movie' | 'series'): Promise<Set<string>> {
  const out = new Set<string>();
  for (const x of await listSources().catch(() => [])) {
    const p = await getListPrefs(x.id);
    if (kind === 'movie' ? !p.movies : !p.series) out.add(x.id);
  }
  return out;
}

/** Para saber al instante (sin esperar a la base) si una lista tiene apagados los programas pasados. */
export function catchupOff(sourceId: string): boolean {
  return cache.get(sourceId)?.catchup === false;
}

// ---------- grupos de TV: los nuevos llegan ocultos si así se eligió ----------

/** Después de actualizar una lista: oculta los grupos nuevos (si la lista lo pide) y recuerda todos. */
export async function afterRefresh(sourceId: string): Promise<void> {
  const prefs = await getListPrefs(sourceId);
  const db = await getDb();
  const g = await listGroups(sourceId, { includeHidden: true });
  const known = new Set(
    (await db.getAllAsync<{ source_group_id: string }>('SELECT source_group_id FROM user_groups WHERE source_id = ?', [sourceId])).map((r) => r.source_group_id),
  );
  const firstTime = known.size === 0;
  for (const x of g.sections.flatMap((s) => s.groups)) {
    const sg = x.source_group_id!;
    if (known.has(sg)) continue;
    if (!prefs.showNew && !firstTime) await setGroupHidden(sourceId, sg, true);
    else await db.runAsync('INSERT OR IGNORE INTO user_groups (source_id, source_group_id, hidden) VALUES (?, ?, 0)', [sourceId, sg]);
  }
}

// ---------- categorías de Películas y Series: ocultar y ordenar ----------

export type CatMode = 'provider' | 'name' | 'manual';
export const CAT_MODE_LABEL: Record<CatMode, string> = { provider: 'Orden de la lista', name: 'Por nombre', manual: 'Manual' };

let ready: Promise<void> | null = null;
async function table() {
  if (!ready) {
    ready = getDb().then((db) =>
      db.execAsync(`CREATE TABLE IF NOT EXISTS tv_vod_cats (
        source_id TEXT NOT NULL, kind TEXT NOT NULL, cat_id TEXT NOT NULL, hidden INTEGER NOT NULL DEFAULT 0, manual_sort INTEGER,
        PRIMARY KEY (source_id, kind, cat_id));`),
    );
  }
  await ready;
  return getDb();
}

export async function getCatMode(sourceId: string, kind: string): Promise<CatMode> {
  const v = await getSetting(`tvCatMode:${sourceId}:${kind}`);
  return v === 'name' || v === 'manual' ? v : 'provider';
}

export async function setCatMode(sourceId: string, kind: string, mode: CatMode): Promise<void> {
  await setSetting(`tvCatMode:${sourceId}:${kind}`, mode);
}

export interface Cat {
  id: string;
  name: string;
  count: number | null;
}

/**
 * Aplica lo que eligió la persona a las categorías de una lista: orden y cuáles están ocultas.
 * Las que nunca se habían visto se registran (ocultas si la lista no muestra grupos nuevos).
 */
export async function applyCats(sourceId: string, kind: string, cats: Cat[]): Promise<(Cat & { hidden: boolean })[]> {
  const db = await table();
  const rows = await db.getAllAsync<{ cat_id: string; hidden: number; manual_sort: number | null }>(
    'SELECT cat_id, hidden, manual_sort FROM tv_vod_cats WHERE source_id = ? AND kind = ?',
    [sourceId, kind],
  );
  const known = new Map(rows.map((r) => [r.cat_id, r]));
  const showNew = (await getListPrefs(sourceId)).showNew || known.size === 0;
  const out = cats.map((c, i) => {
    let r = known.get(c.id);
    if (!r) {
      r = { cat_id: c.id, hidden: showNew ? 0 : 1, manual_sort: null };
      void db.runAsync('INSERT OR IGNORE INTO tv_vod_cats (source_id, kind, cat_id, hidden) VALUES (?, ?, ?, ?)', [sourceId, kind, c.id, r.hidden]);
    }
    return { ...c, hidden: !!r.hidden, pos: r.manual_sort ?? 1e6 + i, i };
  });
  const mode = await getCatMode(sourceId, kind);
  if (mode === 'name') out.sort((a, b) => a.name.localeCompare(b.name, 'es', { numeric: true, sensitivity: 'base' }));
  else if (mode === 'manual') out.sort((a, b) => a.pos - b.pos);
  return out.map(({ pos: _p, i: _i, ...c }) => c);
}

export async function setCatHidden(sourceId: string, kind: string, catIds: string[], hidden: boolean): Promise<void> {
  const db = await table();
  for (const id of catIds) {
    await db.runAsync(
      `INSERT INTO tv_vod_cats (source_id, kind, cat_id, hidden) VALUES (?, ?, ?, ?)
       ON CONFLICT(source_id, kind, cat_id) DO UPDATE SET hidden = excluded.hidden`,
      [sourceId, kind, id, hidden ? 1 : 0],
    );
  }
}

export async function saveCatOrder(sourceId: string, kind: string, catIds: string[]): Promise<void> {
  const db = await table();
  for (let i = 0; i < catIds.length; i++) {
    await db.runAsync(
      `INSERT INTO tv_vod_cats (source_id, kind, cat_id, manual_sort) VALUES (?, ?, ?, ?)
       ON CONFLICT(source_id, kind, cat_id) DO UPDATE SET manual_sort = excluded.manual_sort`,
      [sourceId, kind, catIds[i]!, i],
    );
  }
}
