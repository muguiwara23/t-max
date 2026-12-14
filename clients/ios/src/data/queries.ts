// Lecturas para las pantallas. Solo fuentes activas; los grupos ocultos por el usuario no aparecen.
import { IS_PRO } from '../edition-flag';
import { getDb, getSetting, setSetting } from './db';
import { SECTIONS } from './lineup-model';
import { sortGroups, type ChannelRow, type GroupSortMode, type ProgrammeRow } from './mapping';

export const FAVORITES = '__fav';
export const RECENTS = '__recent';
export const ALL = '__all';

export interface GroupItem {
  id: string;
  name: string;
  count: number;
  special?: boolean;
  source_id?: string;
  source_group_id?: string;
  hidden?: boolean;
  providerSort?: number;
  manualSort?: number | null;
  /** Nombre que trae la lista (cuando la persona le puso uno propio, `name` es el propio). */
  original_name?: string;
}

export interface SourceSection {
  sourceId: string;
  sourceName: string;
  mode: GroupSortMode;
  groups: GroupItem[];
}

export interface ChannelItem extends ChannelRow {
  favorite: boolean;
  /** Posición en el orden manual del usuario (null = sin orden manual). */
  manual_sort?: number | null;
  source_type: 'xtream' | 'm3u' | 'stalker';
  /** Nombre que trae la lista (cuando la persona le puso uno propio, `name` es el propio). */
  original_name?: string;
}

/** `null` = todas las fuentes. */
export type SourceFilter = string | null;

// T-MaxPro: las listas se ven juntas (acomodadas en secciones), así que nunca se filtra por lista.
const srcCond = (f: SourceFilter, alias = 'c') => (f && !IS_PRO ? ` AND ${alias}.source_id = ?` : '');
const srcParam = (f: SourceFilter) => (f && !IS_PRO ? [f] : []);
/** Grupos virtuales de T-MaxPro: "auto:mx", "auto:latam", "auto:sports", "auto:ent". */
export const AUTO_PREFIX = 'auto:';
/** T-MaxPro: solo los canales que entraron en alguna sección (lo demás se esconde). */
const IN_LINEUP = () => (IS_PRO ? ' AND an.key IS NOT NULL' : '');

const HIDDEN_JOIN = `LEFT JOIN groups gg ON gg.id = c.group_id
  LEFT JOIN user_groups ug ON ug.source_id = gg.source_id AND ug.source_group_id = gg.source_group_id`;
const NOT_HIDDEN = `COALESCE(ug.hidden, 0) = 0`;

export async function getGroupSortMode(sourceId: string): Promise<GroupSortMode> {
  const v = await getSetting(`groupSort:${sourceId}`);
  return v === 'name' || v === 'manual' ? v : 'provider';
}

export async function setGroupSortMode(sourceId: string, mode: GroupSortMode): Promise<void> {
  await setSetting(`groupSort:${sourceId}`, mode);
}

export async function listGroups(filter: SourceFilter, opts: { includeHidden?: boolean } = {}): Promise<{ pinned: GroupItem[]; all: GroupItem; sections: SourceSection[] }> {
  if (IS_PRO) return listAutoGroups();
  const db = await getDb();
  // El número de canales de cada grupo se guarda al actualizar la lista (ch_count): antes se contaban aquí todos
  // los canales de todas las listas (más de 50 mil) cada vez que se abría la app. Si falta (base vieja), se cuenta.
  const rows = await db.getAllAsync<{
    id: string; name: string; original_name: string; count: number; source_id: string; source_group_id: string; providerSort: number;
    hidden: number; manualSort: number | null; source_name: string; source_sort: number;
  }>(
    `SELECT g.id, COALESCE(NULLIF(ug.custom_name, ''), g.name) AS name, g.name AS original_name,
            COALESCE(g.ch_count, (SELECT COUNT(*) FROM channels c WHERE c.group_id = g.id)) AS count,
            g.source_id, g.source_group_id, g.sort AS providerSort,
            COALESCE(ug.hidden, 0) AS hidden, ug.manual_sort AS manualSort, s.name AS source_name, s.sort AS source_sort
       FROM groups g
       JOIN sources s ON s.id = g.source_id AND s.enabled = 1
       LEFT JOIN user_groups ug ON ug.source_id = g.source_id AND ug.source_group_id = g.source_group_id
      WHERE 1 = 1 ${srcCond(filter, 'g')}
      ORDER BY s.sort, g.sort`,
    srcParam(filter),
  );
  const bySource = new Map<string, SourceSection>();
  let allCount = 0;
  for (const r of rows) {
    if (!r.count) continue; // grupos sin canales no se muestran (como antes)
    let sec = bySource.get(r.source_id);
    if (!sec) {
      sec = { sourceId: r.source_id, sourceName: r.source_name, mode: await getGroupSortMode(r.source_id), groups: [] };
      bySource.set(r.source_id, sec);
    }
    if (r.hidden && !opts.includeHidden) continue;
    if (!r.hidden) allCount += r.count;
    sec.groups.push({ ...r, hidden: !!r.hidden });
  }
  const sections = [...bySource.values()].map((s) => ({ ...s, groups: sortGroups(s.groups as Required<GroupItem>[], s.mode) }));

  const fav = await db.getFirstAsync<{ n: number }>(
    `SELECT COUNT(*) AS n FROM user_channels u JOIN channels c ON c.key = u.key JOIN sources s ON s.id = c.source_id AND s.enabled = 1 WHERE u.favorite = 1 ${srcCond(filter)}`,
    srcParam(filter),
  );
  const rec = await db.getFirstAsync<{ n: number }>(
    `SELECT COUNT(*) AS n FROM user_channels u JOIN channels c ON c.key = u.key JOIN sources s ON s.id = c.source_id AND s.enabled = 1 WHERE u.last_watched IS NOT NULL ${srcCond(filter)}`,
    srcParam(filter),
  );
  // "Todos": la suma de los grupos visibles (antes era otra pasada por todos los canales).
  const all = { n: allCount };
  return {
    pinned: [
      { id: FAVORITES, name: 'Favoritos', count: fav?.n ?? 0, special: true },
      { id: RECENTS, name: 'Recientes', count: Math.min(rec?.n ?? 0, 30), special: true },
    ],
    all: { id: ALL, name: 'Todos', count: all?.n ?? 0, special: true },
    sections,
  };
}

const CHANNEL_COLS = `c.*, s.type AS source_type, COALESCE(u.favorite, 0) AS favorite, u.manual_sort AS manual_sort, u.custom_name AS custom_name, an.clean_name AS clean_name`;
/** Canales que el usuario no ocultó. */
const CH_VISIBLE = `COALESCE(u.hidden, 0) = 0`;
const CHANNEL_FROM = `FROM channels c JOIN sources s ON s.id = c.source_id AND s.enabled = 1 LEFT JOIN user_channels u ON u.key = c.key ${HIDDEN_JOIN}
  LEFT JOIN auto_names an ON an.key = c.key`;

// Nombre que se ve: el propio de la persona; si no, el limpio de T-MaxPro; si no, el de la lista.
function fix(rows: (Omit<ChannelItem, 'favorite'> & { favorite: number; custom_name?: string | null; clean_name?: string | null })[]): ChannelItem[] {
  return rows.map(({ custom_name, clean_name, ...r }) => ({ ...r, favorite: !!r.favorite, original_name: r.name, name: custom_name || clean_name || r.name }));
}

/** T-MaxPro: las 4 secciones automáticas como una sola "lista". */
async function listAutoGroups(): Promise<{ pinned: GroupItem[]; all: GroupItem; sections: SourceSection[] }> {
  const db = await getDb();
  const counts = await db.getAllAsync<{ section: string; n: number }>(
    `SELECT a.section, COUNT(*) AS n FROM auto_sections a
       JOIN channels c ON c.key = a.key JOIN sources s ON s.id = c.source_id AND s.enabled = 1
       LEFT JOIN user_channels u ON u.key = a.key
      WHERE COALESCE(u.hidden, 0) = 0 GROUP BY a.section`,
  );
  const n = new Map(counts.map((r) => [r.section, r.n]));
  const groups: GroupItem[] = SECTIONS.filter((x) => (n.get(x.id) ?? 0) > 0)
    .map((x, i) => ({ id: AUTO_PREFIX + x.id, name: x.name, count: n.get(x.id)!, providerSort: i }));
  const total = await db.getFirstAsync<{ n: number }>(
    `SELECT COUNT(*) AS n FROM auto_names an JOIN channels c ON c.key = an.key JOIN sources s ON s.id = c.source_id AND s.enabled = 1
       LEFT JOIN user_channels u ON u.key = an.key WHERE COALESCE(u.hidden, 0) = 0`,
  );
  const fav = await db.getFirstAsync<{ n: number }>(
    `SELECT COUNT(*) AS n FROM user_channels u JOIN channels c ON c.key = u.key JOIN sources s ON s.id = c.source_id AND s.enabled = 1 WHERE u.favorite = 1`,
  );
  const rec = await db.getFirstAsync<{ n: number }>(
    `SELECT COUNT(*) AS n FROM user_channels u JOIN channels c ON c.key = u.key JOIN sources s ON s.id = c.source_id AND s.enabled = 1 WHERE u.last_watched IS NOT NULL`,
  );
  return {
    pinned: [
      { id: FAVORITES, name: 'Favoritos', count: fav?.n ?? 0, special: true },
      { id: RECENTS, name: 'Recientes', count: Math.min(rec?.n ?? 0, 30), special: true },
    ],
    all: { id: ALL, name: 'Todos', count: total?.n ?? 0, special: true },
    sections: groups.length ? [{ sourceId: 'pro', sourceName: 'T-MaxPro', mode: 'provider', groups }] : [],
  };
}

export async function channelsIn(groupId: string, filter: SourceFilter): Promise<ChannelItem[]> {
  const db = await getDb();
  const p = srcParam(filter);
  if (groupId === FAVORITES) {
    return fix(await db.getAllAsync(`SELECT ${CHANNEL_COLS} ${CHANNEL_FROM} WHERE u.favorite = 1 ${srcCond(filter)} ORDER BY u.fav_sort, c.sort`, p));
  }
  if (groupId === RECENTS) {
    return fix(await db.getAllAsync(`SELECT ${CHANNEL_COLS} ${CHANNEL_FROM} WHERE u.last_watched IS NOT NULL ${srcCond(filter)} ORDER BY u.last_watched DESC LIMIT 30`, p));
  }
  if (groupId === ALL) {
    if (IS_PRO) return fix(await db.getAllAsync(`SELECT ${CHANNEL_COLS} ${CHANNEL_FROM} WHERE an.key IS NOT NULL AND ${CH_VISIBLE} ORDER BY an.clean_name LIMIT 5000`));
    return fix(await db.getAllAsync(`SELECT ${CHANNEL_COLS} ${CHANNEL_FROM} WHERE ${NOT_HIDDEN} AND ${CH_VISIBLE} ${srcCond(filter)} ORDER BY s.sort, c.sort LIMIT 5000`, p));
  }
  if (groupId.startsWith(AUTO_PREFIX)) {
    return fix(await db.getAllAsync(
      `SELECT ${CHANNEL_COLS} FROM auto_sections a JOIN channels c ON c.key = a.key JOIN sources s ON s.id = c.source_id AND s.enabled = 1
         LEFT JOIN user_channels u ON u.key = c.key LEFT JOIN auto_names an ON an.key = c.key
        WHERE a.section = ? AND ${CH_VISIBLE} ORDER BY a.sort`,
      [groupId.slice(AUTO_PREFIX.length)],
    ));
  }
  return fix(await db.getAllAsync(`SELECT ${CHANNEL_COLS} ${CHANNEL_FROM} WHERE c.group_id = ? AND ${CH_VISIBLE} ORDER BY c.sort`, [groupId]));
}

export async function searchChannels(q: string, filter: SourceFilter): Promise<ChannelItem[]> {
  const db = await getDb();
  const t = q.trim();
  if (!t) return [];
  if (/^\d+$/.test(t)) {
    return fix(await db.getAllAsync(`SELECT ${CHANNEL_COLS} ${CHANNEL_FROM} WHERE c.number = ? AND ${NOT_HIDDEN}${IN_LINEUP()} ${srcCond(filter)} ORDER BY s.sort LIMIT 50`, [Number(t), ...srcParam(filter)]));
  }
  return fix(await db.getAllAsync(`SELECT ${CHANNEL_COLS} ${CHANNEL_FROM} WHERE (c.name LIKE ? OR u.custom_name LIKE ? OR an.clean_name LIKE ?) AND ${NOT_HIDDEN}${IN_LINEUP()} ${srcCond(filter)} ORDER BY s.sort, c.sort LIMIT 200`, [`%${t}%`, `%${t}%`, `%${t}%`, ...srcParam(filter)]));
}

export async function setGroupHidden(sourceId: string, sourceGroupId: string, hidden: boolean): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `INSERT INTO user_groups (source_id, source_group_id, hidden) VALUES (?, ?, ?)
     ON CONFLICT(source_id, source_group_id) DO UPDATE SET hidden = excluded.hidden`,
    [sourceId, sourceGroupId, hidden ? 1 : 0],
  );
}

/** Guarda el orden manual completo de los grupos de una fuente. */
export async function saveManualOrder(sourceId: string, sourceGroupIds: string[]): Promise<void> {
  const db = await getDb();
  await db.withTransactionAsync(async () => {
    for (let i = 0; i < sourceGroupIds.length; i++) {
      await db.runAsync(
        `INSERT INTO user_groups (source_id, source_group_id, manual_sort) VALUES (?, ?, ?)
         ON CONFLICT(source_id, source_group_id) DO UPDATE SET manual_sort = excluded.manual_sort`,
        [sourceId, sourceGroupIds[i]!, i],
      );
    }
  });
}

/** Programas de varios canales entre `from` y `to`, agrupados por clave de canal. */
export async function programmesFor(channels: ChannelRow[], from: number, to: number): Promise<Map<string, ProgrammeRow[]>> {
  const db = await getDb();
  const out = new Map<string, ProgrammeRow[]>();
  const bySource = new Map<string, Map<string, string[]>>();
  for (const c of channels) {
    if (!c.epg_id) continue;
    let m = bySource.get(c.source_id);
    if (!m) bySource.set(c.source_id, (m = new Map()));
    const keys = m.get(c.epg_id) ?? [];
    keys.push(c.key);
    m.set(c.epg_id, keys);
  }
  for (const [sourceId, m] of bySource) {
    const ids = [...m.keys()];
    for (let i = 0; i < ids.length; i += 400) {
      const part = ids.slice(i, i + 400);
      const rows = await db.getAllAsync<ProgrammeRow>(
        // Rápido en TVs: la descripción llega recortada (la pantalla enseña 4-6 líneas) y la búsqueda usa el índice por
        // hora de inicio (programas de hasta 12 h; antes revisaba también todo lo viejo de cada canal).
        `SELECT source_id, epg_id, start, end, title, substr(description, 1, 400) AS description
           FROM programmes WHERE source_id = ? AND epg_id IN (${part.map(() => '?').join(',')}) AND start >= ? AND start < ? AND end > ?
          ORDER BY start`,
        [sourceId, ...part, from - 12 * 3600000, to, from],
      );
      for (const r of rows) {
        for (const key of m.get(r.epg_id) ?? []) {
          const list = out.get(key) ?? [];
          list.push(r);
          out.set(key, list);
        }
      }
    }
  }
  return out;
}

export async function toggleFavorite(key: string, favorite: boolean): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `INSERT INTO user_channels (key, favorite, fav_sort) VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET favorite = excluded.favorite, fav_sort = excluded.fav_sort`,
    [key, favorite ? 1 : 0, Date.now()],
  );
}

export async function markWatched(key: string): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `INSERT INTO user_channels (key, last_watched) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET last_watched = excluded.last_watched`,
    [key, Date.now()],
  );
}

/** Ocultar o volver a mostrar un canal. */
export async function setChannelHidden(key: string, hidden: boolean): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `INSERT INTO user_channels (key, hidden) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET hidden = excluded.hidden`,
    [key, hidden ? 1 : 0],
  );
}

/** Canales ocultos (para poder volver a mostrarlos). */
export async function hiddenChannels(): Promise<ChannelItem[]> {
  const db = await getDb();
  return fix(await db.getAllAsync(`SELECT ${CHANNEL_COLS} ${CHANNEL_FROM} WHERE u.hidden = 1 ORDER BY c.name LIMIT 2000`));
}

/** Guarda el orden manual de una lista de canales (posición = índice). */
export async function saveChannelOrder(keys: string[]): Promise<void> {
  const db = await getDb();
  await db.withTransactionAsync(async () => {
    for (let i = 0; i < keys.length; i++) {
      await db.runAsync(
        `INSERT INTO user_channels (key, manual_sort) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET manual_sort = excluded.manual_sort`,
        [keys[i]!, i],
      );
    }
  });
}

/** Un canal por su clave estable (para avisos de Mis programas y grabaciones). */
export async function getChannelByKey(key: string): Promise<ChannelItem | null> {
  const db = await getDb();
  const rows = fix(await db.getAllAsync(`SELECT ${CHANNEL_COLS} ${CHANNEL_FROM} WHERE c.key = ? LIMIT 1`, [key]));
  return rows[0] ?? null;
}

/** Nombre propio de un canal ('' o null = volver al de la lista). Se conserva al actualizar la lista. */
export async function renameChannel(key: string, name: string | null): Promise<void> {
  const db = await getDb();
  const v = name?.trim() || null;
  await db.runAsync(
    `INSERT INTO user_channels (key, custom_name) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET custom_name = excluded.custom_name`,
    [key, v],
  );
}

/** Nombre propio de un grupo ('' o null = volver al de la lista). */
export async function renameGroup(sourceId: string, sourceGroupId: string, name: string | null): Promise<void> {
  const db = await getDb();
  const v = name?.trim() || null;
  await db.runAsync(
    `INSERT INTO user_groups (source_id, source_group_id, custom_name) VALUES (?, ?, ?)
     ON CONFLICT(source_id, source_group_id) DO UPDATE SET custom_name = excluded.custom_name`,
    [sourceId, sourceGroupId, v],
  );
}
