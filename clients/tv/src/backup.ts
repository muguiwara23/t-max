// Respaldo de T-Max TV al celular: listas (con sus contraseñas), favoritos, ocultos, orden, avance de
// películas, perfiles, bloqueos y ajustes. Se descarga desde la página del celular y se restaura subiendo
// el mismo archivo. No pasa por internet: va directo de la TV al celular por la red de la casa.
import { pluginsForBackup, restorePlugins, type BackupPlugin } from '@shared/data/plugins';
import { getDb } from '@shared/data/db';
import { getSecrets, listSources, saveSource, setSourceEnabled } from '@shared/data/sources';

import { TV_VERSION } from './version';

/** Tablas que se respaldan (lo que el usuario configuró; los canales y la guía se vuelven a descargar). */
const TABLES: Record<string, string> = {
  user_channels: '',
  user_groups: '',
  user_vod: '',
  tv_locks: 'CREATE TABLE IF NOT EXISTS tv_locks (id TEXT PRIMARY KEY NOT NULL, kind TEXT NOT NULL);',
  tv_profile_stash:
    'CREATE TABLE IF NOT EXISTS tv_profile_stash (profile_id TEXT NOT NULL, kind TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY (profile_id, kind));',
  tv_vod_cats: `CREATE TABLE IF NOT EXISTS tv_vod_cats (
    source_id TEXT NOT NULL, kind TEXT NOT NULL, cat_id TEXT NOT NULL, hidden INTEGER NOT NULL DEFAULT 0, manual_sort INTEGER,
    PRIMARY KEY (source_id, kind, cat_id));`,
};
/** Ajustes que no se respaldan (son de este aparato o de esta sesión). */
const SKIP_SETTINGS = new Set(['tvRemoteTokens', 'tvRecPath', 'metaTrend:movie', 'metaTrend:series']);
/** Cachés de listas públicas (tendencias, plataformas, géneros): no se respaldan, se vuelven a pedir. */
const skip = (k: string) => SKIP_SETTINGS.has(k) || k.startsWith('metaProv:') || k.startsWith('metaRow:');

type Row = Record<string, string | number | null>;

export interface Backup {
  app: 'T-Max TV';
  format: 1;
  version: string;
  at: number;
  sources: { id: string; type: string; name: string; enabled: boolean; config: unknown; secrets: unknown }[];
  tables: Record<string, Row[]>;
  settings: Row[];
  /** Plugins instalados (dirección, encendido, opciones). Opcional. */
  plugins?: BackupPlugin[];
}

export async function buildBackup(): Promise<string> {
  const db = await getDb();
  const sources = [];
  for (const s of await listSources()) {
    sources.push({ id: s.id, type: s.type, name: s.name, enabled: s.enabled, config: s.config, secrets: await getSecrets(s.id) });
  }
  const tables: Record<string, Row[]> = {};
  for (const [t, ddl] of Object.entries(TABLES)) {
    if (ddl) await db.execAsync(ddl);
    tables[t] = await db.getAllAsync<Row>(`SELECT * FROM ${t}`).catch(() => []);
  }
  const settings = (await db.getAllAsync<Row>('SELECT key, value FROM settings')).filter((r) => !skip(String(r.key)));
  const plugins = await pluginsForBackup().catch(() => []);
  const b: Backup = { app: 'T-Max TV', format: 1, version: TV_VERSION, at: Date.now(), sources, tables, settings, plugins };
  return JSON.stringify(b);
}

/** Restaura un respaldo. Las listas conservan su identificador para que favoritos y avance sigan valiendo. */
export async function applyBackup(text: string): Promise<{ sources: number }> {
  let b: Backup;
  try {
    b = JSON.parse(text) as Backup;
  } catch {
    throw new Error('El archivo no es un respaldo de T-Max TV.');
  }
  if (b.app !== 'T-Max TV' || b.format !== 1 || !Array.isArray(b.sources)) throw new Error('El archivo no es un respaldo de T-Max TV.');
  const ident = /^[a-z_]+$/;
  for (const s of b.sources) {
    if (!s.id || !s.type || !s.name) continue;
    await saveSource({ id: s.id, type: s.type as never, name: s.name, config: s.config as never, secrets: (s.secrets ?? {}) as never });
    await setSourceEnabled(s.id, s.enabled !== false);
  }
  const db = await getDb();
  await db.withTransactionAsync(async () => {
    for (const [t, rows] of Object.entries(b.tables ?? {})) {
      if (!(t in TABLES) || !Array.isArray(rows)) continue;
      if (TABLES[t]) await db.execAsync(TABLES[t]!);
      for (const r of rows) {
        const cols = Object.keys(r).filter((c) => ident.test(c));
        if (!cols.length) continue;
        await db.runAsync(`INSERT OR REPLACE INTO ${t} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`, cols.map((c) => r[c] ?? null));
      }
    }
    for (const r of b.settings ?? []) {
      if (typeof r.key !== 'string' || skip(r.key)) continue;
      await db.runAsync('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', [r.key, r.value == null ? '' : String(r.value)]);
    }
  });
  // Plugins del respaldo: se vuelven a bajar (si no hay internet, se agregan después en Ajustes → Plugins).
  await restorePlugins(b.plugins).catch(() => 0);
  return { sources: b.sources.length };
}
