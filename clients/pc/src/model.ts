// La configuración que se edita en la PC y los dos formatos de respaldo que ya leen las apps:
//  - TV (T-Max TV):            { app: 'T-Max TV', format: 1, sources, tables: {...}, settings }
//  - iPhone/iPad/Android:      { format: 'tmax-backup', version: 1, sources, settings, user_groups, user_channels, ... }
// Se lee cualquiera de los dos y se exporta en el que toque, sin cambiar nada en las apps.
// Puro (sin Tauri ni React): se prueba en Node (test/model.test.ts).

export type SourceType = 'xtream' | 'm3u' | 'stalker';

export interface PcSecrets {
  password?: string;
  m3uUrl?: string;
  epgUrlSecret?: string;
  mac?: string;
  serialNumber?: string;
  deviceId1?: string;
  deviceId2?: string;
  signature?: string;
  signature2?: string;
  portalLogin?: string;
  portalPassword?: string;
}

export interface PcSourceConfig {
  server?: string;
  username?: string;
  epgUrl?: string;
  timezone?: string;
  settings?: Record<string, unknown>;
  [k: string]: unknown;
}

export interface PcSource {
  id: string;
  type: SourceType;
  name: string;
  enabled: boolean;
  sort: number;
  config: PcSourceConfig;
  account: unknown;
  secrets: PcSecrets;
}

export interface UserGroup {
  hidden: number;
  manual_sort: number | null;
  custom_name: string | null;
}

export interface UserChannel {
  favorite: number;
  fav_sort: number | null;
  last_watched: number | null;
  hidden: number;
  manual_sort: number | null;
  custom_name: string | null;
}

type Row = Record<string, unknown>;

export interface PcConfig {
  sources: PcSource[];
  /** Ajustes generales (clave → valor), p. ej. groupSort:<lista>, estilo de subtítulos… */
  settings: Record<string, string>;
  /** Grupos editados, por gkey(lista, grupo). */
  groups: Record<string, UserGroup>;
  /** Canales editados, por la clave del canal (lista:canal). */
  channels: Record<string, UserChannel>;
  /** Lo que la PC no edita pero conserva tal cual al exportar (avance de películas, perfiles, bloqueos…). */
  extra: { user_vod: Row[]; reminders: Row[]; recordings: Row[]; profile_stash: Row[]; locks: Row[]; tv_vod_cats: Row[]; plugins: Row[] };
}

export const gkey = (sourceId: string, sourceGroupId: string) => `${sourceId}\u001f${sourceGroupId}`;
export const splitGkey = (k: string): [string, string] => {
  const i = k.indexOf('\u001f');
  return [k.slice(0, i), k.slice(i + 1)];
};

export function emptyConfig(): PcConfig {
  return { sources: [], settings: {}, groups: {}, channels: {}, extra: { user_vod: [], reminders: [], recordings: [], profile_stash: [], locks: [], tv_vod_cats: [], plugins: [] } };
}

export function newSourceId(): string {
  return 'src-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
}

// ---- Ajustes que no se pasan de un aparato a otro (son de ese aparato o se vuelven a pedir solos) ----
const DEVICE_ONLY = new Set(['tvRemoteTokens', 'tvRecPath', 'proFingerprint']);
const skipSetting = (k: string) => DEVICE_ONLY.has(k) || /^meta(Prov|Row|Trend):/.test(k);

const num = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : d);
const numOrNull = (v: unknown) => (v === null || v === undefined || v === '' ? null : Number.isFinite(Number(v)) ? Number(v) : null);
const strOrNull = (v: unknown) => (typeof v === 'string' && v.trim() !== '' ? v : null);
const arr = (v: unknown): Row[] => (Array.isArray(v) ? (v.filter((x) => x && typeof x === 'object') as Row[]) : []);
const obj = (v: unknown): Record<string, unknown> => {
  if (typeof v === 'string') {
    try {
      const j = JSON.parse(v);
      return j && typeof j === 'object' ? j : {};
    } catch {
      return {};
    }
  }
  return v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
};

function readSource(r: Row, i: number): PcSource | null {
  const type = r.type;
  if (typeof r.id !== 'string' || !r.id || (type !== 'xtream' && type !== 'm3u' && type !== 'stalker')) return null;
  const account = typeof r.account === 'string' ? (r.account ? obj(r.account) : null) : r.account ?? null;
  return {
    id: r.id,
    type,
    name: typeof r.name === 'string' && r.name ? r.name : `Lista ${i + 1}`,
    enabled: r.enabled === undefined ? true : r.enabled === true || r.enabled === 1 || r.enabled === '1',
    sort: num(r.sort, i),
    config: obj(r.config) as PcSourceConfig,
    account,
    secrets: obj(r.secrets) as PcSecrets,
  };
}

function readGroups(rows: Row[], into: PcConfig) {
  for (const r of rows) {
    if (typeof r.source_id !== 'string' || r.source_group_id === undefined || r.source_group_id === null) continue;
    into.groups[gkey(r.source_id, String(r.source_group_id))] = {
      hidden: num(r.hidden) ? 1 : 0,
      manual_sort: numOrNull(r.manual_sort),
      custom_name: strOrNull(r.custom_name),
    };
  }
}

function readChannels(rows: Row[], into: PcConfig) {
  for (const r of rows) {
    if (typeof r.key !== 'string' || !r.key) continue;
    into.channels[r.key] = {
      favorite: num(r.favorite) ? 1 : 0,
      fav_sort: numOrNull(r.fav_sort),
      last_watched: numOrNull(r.last_watched),
      hidden: num(r.hidden) ? 1 : 0,
      manual_sort: numOrNull(r.manual_sort),
      custom_name: strOrNull(r.custom_name),
    };
  }
}

function readSettings(rows: Row[], into: PcConfig) {
  for (const r of rows) {
    if (typeof r.key !== 'string' || skipSetting(r.key)) continue;
    into.settings[r.key] = r.value === null || r.value === undefined ? '' : String(r.value);
  }
}

/** Lee un respaldo de la TV o de un celular/iPad. Lanza un error en español si no es de T-Max. */
export function importBackup(text: string): { config: PcConfig; from: 'tv' | 'mobile' } {
  let j: Row;
  try {
    j = JSON.parse(text) as Row;
  } catch {
    throw new Error('El archivo no es un respaldo de T-Max (no es JSON válido).');
  }
  const c = emptyConfig();
  if (j && j.app === 'T-Max TV' && j.format === 1 && Array.isArray(j.sources)) {
    arr(j.sources).forEach((r, i) => {
      const s = readSource(r, i);
      if (s) c.sources.push(s);
    });
    const t = obj(j.tables);
    readGroups(arr(t.user_groups), c);
    readChannels(arr(t.user_channels), c);
    readSettings(arr(j.settings), c);
    c.extra.user_vod = arr(t.user_vod);
    c.extra.profile_stash = arr(t.tv_profile_stash);
    c.extra.locks = arr(t.tv_locks);
    c.extra.tv_vod_cats = arr(t.tv_vod_cats);
    c.extra.plugins = arr(j.plugins);
    return { config: c, from: 'tv' };
  }
  if (j && j.format === 'tmax-backup' && typeof j.version === 'number') {
    if (j.version > 1) throw new Error('Este respaldo es de una versión más nueva de T-Max. Actualiza T-Max PC.');
    arr(j.sources).forEach((r, i) => {
      const s = readSource(r, i);
      if (s) c.sources.push(s);
    });
    readGroups(arr(j.user_groups), c);
    readChannels(arr(j.user_channels), c);
    readSettings(arr(j.settings), c);
    c.extra.user_vod = arr(j.user_vod);
    c.extra.reminders = arr(j.reminders);
    c.extra.recordings = arr(j.recordings);
    c.extra.profile_stash = arr(j.profile_stash);
    c.extra.locks = arr(j.locks);
    c.extra.plugins = arr(j.plugins);
    return { config: c, from: 'mobile' };
  }
  throw new Error('El archivo no es un respaldo de T-Max.');
}

// ---- Exportar ----

const ordered = (c: PcConfig) => [...c.sources].sort((a, b) => a.sort - b.sort);

/** Solo filas que cambian algo (lo que está "como viene" no hace falta mandarlo). */
function groupRows(c: PcConfig) {
  const ids = new Set(c.sources.map((s) => s.id));
  return Object.entries(c.groups)
    .map(([k, g]) => {
      const [source_id, source_group_id] = splitGkey(k);
      return { source_id, source_group_id, hidden: g.hidden ? 1 : 0, manual_sort: g.manual_sort, custom_name: g.custom_name };
    })
    .filter((r) => ids.has(r.source_id) && (r.hidden || r.manual_sort !== null || r.custom_name));
}

function channelRows(c: PcConfig) {
  const ids = new Set(c.sources.map((s) => s.id));
  return Object.entries(c.channels)
    .map(([key, u]) => ({ key, favorite: u.favorite ? 1 : 0, fav_sort: u.fav_sort, last_watched: u.last_watched, hidden: u.hidden ? 1 : 0, manual_sort: u.manual_sort, custom_name: u.custom_name }))
    .filter((r) => ids.has(r.key.slice(0, r.key.indexOf(':'))) && (r.favorite || r.hidden || r.manual_sort !== null || r.custom_name || r.last_watched !== null));
}

function settingRows(c: PcConfig) {
  return Object.entries(c.settings).filter(([k]) => !skipSetting(k)).map(([key, value]) => ({ key, value }));
}

/** Respaldo para T-Max TV (Android TV). Se restaura desde "Configurar desde el celular" de la TV. */
export function exportTv(c: PcConfig, appVersion: string, now = Date.now()): string {
  const b = {
    app: 'T-Max TV',
    format: 1,
    version: `PC ${appVersion}`,
    at: now,
    sources: ordered(c).map((s) => ({ id: s.id, type: s.type, name: s.name, enabled: s.enabled, config: s.config, secrets: s.secrets })),
    tables: {
      user_channels: channelRows(c),
      user_groups: groupRows(c),
      user_vod: c.extra.user_vod,
      tv_locks: c.extra.locks,
      tv_profile_stash: c.extra.profile_stash,
      tv_vod_cats: c.extra.tv_vod_cats,
    },
    settings: settingRows(c),
    plugins: c.extra.plugins,
  };
  return JSON.stringify(b);
}

/** Respaldo para T-Max en iPhone, iPad y Android (Ajustes → Respaldo → Restaurar). */
export function exportMobile(c: PcConfig, appVersion: string, now = Date.now()): string {
  const b = {
    format: 'tmax-backup',
    version: 1,
    exportedAt: new Date(now).toISOString(),
    app: `T-Max PC ${appVersion}`,
    sources: ordered(c).map((s, i) => ({
      id: s.id,
      type: s.type,
      name: s.name,
      enabled: s.enabled ? 1 : 0,
      sort: i,
      config: JSON.stringify(s.config ?? {}),
      account: s.account ? JSON.stringify(s.account) : null,
      secrets: s.secrets,
    })),
    settings: settingRows(c),
    user_groups: groupRows(c),
    user_channels: channelRows(c),
    user_vod: c.extra.user_vod,
    reminders: c.extra.reminders,
    recordings: c.extra.recordings,
    profile_stash: c.extra.profile_stash,
    locks: c.extra.locks,
    plugins: c.extra.plugins,
  };
  return JSON.stringify(b, null, 1);
}

// ---- Ayudantes de edición (devuelven una configuración nueva; no modifican la que reciben) ----

const defGroup = (): UserGroup => ({ hidden: 0, manual_sort: null, custom_name: null });
const defChannel = (): UserChannel => ({ favorite: 0, fav_sort: null, last_watched: null, hidden: 0, manual_sort: null, custom_name: null });

export function editGroup(c: PcConfig, sourceId: string, groupId: string, patch: Partial<UserGroup>): PcConfig {
  const k = gkey(sourceId, groupId);
  return { ...c, groups: { ...c.groups, [k]: { ...(c.groups[k] ?? defGroup()), ...patch } } };
}

export function editChannel(c: PcConfig, key: string, patch: Partial<UserChannel>): PcConfig {
  return { ...c, channels: { ...c.channels, [key]: { ...(c.channels[key] ?? defChannel()), ...patch } } };
}

/** Orden manual de grupos: posición = índice (igual que en las apps). */
export function setGroupOrder(c: PcConfig, sourceId: string, groupIds: string[]): PcConfig {
  let out = c;
  groupIds.forEach((g, i) => {
    out = editGroup(out, sourceId, g, { manual_sort: i });
  });
  return out;
}

/** Orden manual de canales de un grupo: posición = índice (igual que saveChannelOrder de las apps). */
export function setChannelOrder(c: PcConfig, keys: string[]): PcConfig {
  let out = c;
  keys.forEach((k, i) => {
    out = editChannel(out, k, { manual_sort: i });
  });
  return out;
}

/** Marca o quita favorito; los nuevos van al final de Favoritos. */
export function toggleFavorite(c: PcConfig, key: string): PcConfig {
  const cur = c.channels[key];
  if (cur?.favorite) return editChannel(c, key, { favorite: 0, fav_sort: null });
  const max = Math.max(-1, ...Object.values(c.channels).filter((u) => u.favorite).map((u) => u.fav_sort ?? 0));
  return editChannel(c, key, { favorite: 1, fav_sort: max + 1 });
}

/** Quita una lista y todo lo editado de ella. */
export function removeSource(c: PcConfig, id: string): PcConfig {
  const groups = Object.fromEntries(Object.entries(c.groups).filter(([k]) => splitGkey(k)[0] !== id));
  const channels = Object.fromEntries(Object.entries(c.channels).filter(([k]) => !k.startsWith(id + ':')));
  const settings = Object.fromEntries(Object.entries(c.settings).filter(([k]) => !k.endsWith(':' + id)));
  return { ...c, sources: c.sources.filter((s) => s.id !== id), groups, channels, settings };
}

export type GroupSortMode = 'provider' | 'name' | 'manual';
export const groupSortKey = (sourceId: string) => `groupSort:${sourceId}`;
export function groupSortMode(c: PcConfig, sourceId: string): GroupSortMode {
  const v = c.settings[groupSortKey(sourceId)];
  return v === 'name' || v === 'manual' ? v : 'provider';
}
