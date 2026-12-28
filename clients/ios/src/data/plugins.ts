// Plugins instalados: se guardan en la base de datos (manifiesto + código), así abren aunque no haya internet.
// Se instalan desde la dirección de su manifiesto (Ajustes → Plugins). En T-MaxPro vienen puestos desde el
// secreto TMAX_PRO_PLUGINS y no se pueden quitar. Una vez al día se busca si hay versión nueva.
import { kinoConfig, kinoModuleWarnings, kinoServerMatches, parsePluginManifest, isNewerVersion, PluginError, type PluginManifest } from '@tmax/core';

import { PRO_PLUGINS } from '../edition-flag';
import { fetchHttp } from '../platform/http';
import { getDb, getSetting, setSetting } from './db';

export interface PluginInfo {
  id: string;
  manifest: PluginManifest;
  enabled: boolean;
  sort: number;
  settings: Record<string, string>;
  /** Viene integrado en T-MaxPro (no se puede quitar ni cambiar). */
  pro: boolean;
  installed: number;
  updated: number;
}

interface PluginDb {
  id: string;
  manifest_url: string;
  manifest: string;
  enabled: number;
  sort: number;
  settings: string | null;
  pro: number;
  installed: number;
  updated: number;
}

const MAX_MANIFEST = 64 * 1024;
const MAX_CODE = 2 * 1024 * 1024;
const MAX_STORE_KEYS = 300;
const MAX_STORE_VALUE = 200 * 1024;

function fromDb(r: PluginDb): PluginInfo | null {
  try {
    const manifest = JSON.parse(r.manifest) as PluginManifest;
    let settings: Record<string, string> = {};
    try {
      settings = JSON.parse(r.settings ?? '{}') as Record<string, string>;
    } catch {
      settings = {};
    }
    if (manifest.engine === 'kino') {
      for (const field of manifest.settings) if (field.type === 'password') delete settings[field.key];
    }
    return { id: r.id, manifest, enabled: !!r.enabled, sort: r.sort, settings, pro: !!r.pro, installed: r.installed, updated: r.updated };
  } catch {
    return null;
  }
}

// ---- avisos de cambios (la pestaña Plugins aparece o desaparece) ----

const listeners = new Set<() => void>();
export function onPluginsChanged(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}
function changed(): void {
  for (const l of listeners) l();
}

// ---- lectura ----

export async function listPlugins(): Promise<PluginInfo[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<PluginDb>('SELECT id, manifest_url, manifest, enabled, sort, settings, pro, installed, updated FROM plugins ORDER BY sort, installed');
  return rows.map(fromDb).filter((x): x is PluginInfo => !!x);
}

export async function getPlugin(id: string): Promise<PluginInfo | null> {
  const db = await getDb();
  const r = await db.getFirstAsync<PluginDb>('SELECT id, manifest_url, manifest, enabled, sort, settings, pro, installed, updated FROM plugins WHERE id = ?', [id]);
  return r ? fromDb(r) : null;
}

export async function getPluginCode(id: string): Promise<string | null> {
  const db = await getDb();
  return (await db.getFirstAsync<{ code: string }>('SELECT code FROM plugins WHERE id = ?', [id]))?.code ?? null;
}

// ---- descargar e instalar ----

async function download(url: string, max: number, what: string): Promise<string> {
  let res;
  try {
    res = await fetchHttp.get({ url, timeoutMs: 20000 });
  } catch {
    throw new PluginError(`No se pudo descargar ${what}. Revisa la dirección y tu conexión.`);
  }
  if (res.status < 200 || res.status >= 300) throw new PluginError(`No se pudo descargar ${what} (el servidor respondió ${res.status}).`);
  const text = await res.text();
  if (text.length > max) throw new PluginError(`${what[0]!.toUpperCase()}${what.slice(1)} es demasiado grande.`);
  return text;
}

/** Lee y revisa un manifiesto sin instalar nada (para mostrar nombre y sitios antes de confirmar). */
export async function previewPlugin(manifestUrl: string): Promise<PluginManifest> {
  const url = manifestUrl.trim();
  const text = await download(url, MAX_MANIFEST, 'el manifiesto');
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new PluginError('Esa dirección no tiene un manifiesto JSON válido.');
  }
  return parsePluginManifest(json, url);
}

/** Instala (o actualiza) un plugin desde su manifiesto. Conserva sus ajustes y su lugar si ya estaba. */
export async function installPlugin(manifestUrl: string, opts: { pro?: boolean; manifest?: PluginManifest } = {}): Promise<PluginInfo> {
  const manifest = { ...(opts.manifest ?? (await previewPlugin(manifestUrl))) };
  const code = await download(manifest.entryUrl, MAX_CODE, 'el código del plugin');
  if (manifest.engine === 'kino') {
    manifest.kinoWarnings = [...(manifest.kinoWarnings ?? []), ...kinoModuleWarnings(code)];
  }
  const db = await getDb();
  const prev = await db.getFirstAsync<{ pro: number; manifest_url: string }>('SELECT pro, manifest_url FROM plugins WHERE id = ?', [manifest.id]);
  if (prev?.pro && !opts.pro) throw new PluginError('Ese plugin ya viene integrado en esta app.');
  if (prev && manifest.engine === 'kino' && prev.manifest_url !== manifest.manifestUrl) {
    throw new PluginError('Otro origen ya usa este identificador. Se conservó la instalación actual.');
  }
  if (prev && manifest.engine === 'kino') {
    const before = await getPlugin(manifest.id);
    if (before?.manifest.kinoTabExplicit) {
      manifest.kinoTabExplicit = true;
      manifest.kinoAuxiliary = before.manifest.kinoAuxiliary;
    }
  }
  const now = Date.now();
  const sort = (await db.getFirstAsync<{ n: number }>('SELECT COALESCE(MAX(sort), -1) + 1 AS n FROM plugins'))?.n ?? 0;
  const saved = await db.runAsync(
    `INSERT INTO plugins (id, manifest_url, manifest, code, enabled, sort, settings, pro, installed, updated, last_check)
     VALUES (?, ?, ?, ?, 1, ?, NULL, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET manifest_url = excluded.manifest_url, manifest = excluded.manifest, code = excluded.code,
       pro = excluded.pro, updated = excluded.updated, last_check = excluded.last_check
       WHERE excluded.id NOT LIKE 'kino.%' OR plugins.manifest_url = excluded.manifest_url`,
    [manifest.id, manifest.manifestUrl, JSON.stringify(manifest), code, sort, opts.pro ? 1 : 0, now, now, now],
  );
  if (!saved.changes) throw new PluginError('No se reemplazó un plugin de otro origen.');
  changed();
  const info = await getPlugin(manifest.id);
  if (!info) throw new PluginError('No se pudo guardar el plugin.');
  pluginCodeChanged(info.id);
  return info;
}

export async function removePlugin(id: string): Promise<void> {
  const db = await getDb();
  const r = await db.runAsync('DELETE FROM plugins WHERE id = ? AND pro = 0', [id]);
  if (!r.changes) return;
  await writes.get(id)?.catch(() => {});
  await db.runAsync('DELETE FROM plugin_store WHERE plugin_id = ?', [id]);
  await db.runAsync("DELETE FROM user_vod WHERE key LIKE ? ESCAPE '\\'", [`${pluginKeyPrefix(id).replace(/[%_\\]/g, '\\$&')}%`]);
  pluginCodeChanged(id);
  changed();
}

// Ocultar una pestaña no desactiva al proveedor ni detiene sus servicios.
export async function setPluginTab(id: string, show: boolean) {
  const p = await getPlugin(id);
  if (!p || p.pro || p.manifest.engine !== 'kino') return;
  const db = await getDb();
  const manifest = { ...p.manifest, kinoAuxiliary: !show, kinoTabExplicit: true };
  await db.runAsync('UPDATE plugins SET manifest = ? WHERE id = ? AND updated = ?', [JSON.stringify(manifest), id, p.updated]);
  changed();
}

export async function setPluginEnabled(id: string, on: boolean): Promise<void> {
  const db = await getDb();
  await db.runAsync('UPDATE plugins SET enabled = ? WHERE id = ?', [on ? 1 : 0, id]);
  if (!on) pluginCodeChanged(id);
  changed();
}

// Solo en memoria, fuera de PluginInfo, SQLite y los respaldos.
const sessions = new Map<string, { server: string; user: string; password: string }>();
const privateOptions = new Map<string, Record<string, string>>();
export function pluginOptions(info: PluginInfo) {
  return info.manifest.engine === 'kino'
    ? kinoConfig(info.manifest.settings, { ...info.settings, ...privateOptions.get(info.id) })
    : info.settings;
}

export function pluginSession(id: string) { return sessions.get(id); }

export async function setPluginSettings(id: string, values: Record<string, string>): Promise<void> {
  const db = await getDb();
  const info = await getPlugin(id);
  if (!info) throw new PluginError('Ese plugin ya no está instalado.');
  if (info.manifest.kinoAccess === 'server') {
    const server = (values.server || '').trim().replace(/\/+$/, '');
    if (!kinoServerMatches(server, server) || !values.user || !values.password) {
      throw new PluginError('Escribe el origen HTTPS sin ruta, el usuario y la contraseña.');
    }
    pluginCodeChanged(id);
    sessions.set(id, { server, user: values.user, password: values.password });
    changed();
    return;
  }
  const clean: Record<string, string> = {};
  const hidden: Record<string, string> = { ...privateOptions.get(id) };
  if (info.manifest.engine === 'kino') {
    for (const f of info.manifest.settings) {
      const value = values[f.key];
      if (typeof value !== 'string') continue;
      if (value.length > (f.type === 'list' ? 32768 : 2000)) throw new PluginError('Ajuste demasiado largo.');
      if (f.type === 'password') hidden[f.key] = value;
      else clean[f.key] = value;
    }
    kinoConfig(info.manifest.settings, { ...clean, ...hidden }, true);
  } else {
    for (const [k, v] of Object.entries(values)) if (typeof v === 'string') clean[k] = v.slice(0, 2000);
  }
  await db.runAsync('UPDATE plugins SET settings = ? WHERE id = ?', [JSON.stringify(clean), id]);
  // El plugin vuelve a arrancar con los ajustes nuevos.
  pluginCodeChanged(id);
  if (Object.keys(hidden).length) privateOptions.set(id, hidden);
  changed();
}

export async function movePlugin(id: string, dir: -1 | 1): Promise<void> {
  const list = await listPlugins();
  const i = list.findIndex((p) => p.id === id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= list.length) return;
  [list[i], list[j]] = [list[j]!, list[i]!];
  const db = await getDb();
  for (const [n, p] of list.entries()) await db.runAsync('UPDATE plugins SET sort = ? WHERE id = ?', [n, p.id]);
  changed();
}

// ---- lo que cada plugin guarda para sí (tmax.storage) ----

export async function getPluginStore(id: string): Promise<Record<string, string>> {
  await writes.get(id)?.catch(() => {});
  const db = await getDb();
  const rows = await db.getAllAsync<{ key: string; value: string }>('SELECT key, value FROM plugin_store WHERE plugin_id = ?', [id]);
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
}

const writes = new Map<string, Promise<void>>();
export function setPluginStore(id: string, key: string, value: string | null, manifest?: PluginManifest): Promise<void> {
  const pending = writes.get(id) ?? Promise.resolve();
  const task = pending.catch(() => {}).then(() => writeStore(id, key, value, manifest));
  writes.set(id, task);
  return task.finally(() => { if (writes.get(id) === task) writes.delete(id); });
}

async function writeStore(id: string, key: string, value: string | null, manifest?: PluginManifest): Promise<void> {
  const db = await getDb();
  if (value == null) {
    await db.runAsync('DELETE FROM plugin_store WHERE plugin_id = ? AND key = ?', [id, key]);
    return;
  }
  if (key.length > (manifest?.engine === 'kino' ? 256 : 200) || key in Object.prototype) return;
  if (manifest?.engine === 'kino') {
    const limit = manifest.kinoLarge ? 16 * 1024 * 1024 : 256 * 1024;
    const used = await db.getFirstAsync<{ n: number }>(
      'SELECT COALESCE(SUM(length(CAST(value AS BLOB))), 0) AS n FROM plugin_store WHERE plugin_id = ? AND key <> ?', [id, key]);
    if (value.length > 2097152 || (used?.n ?? 0) + encodeURIComponent(value).replace(/%../g, '.').length > limit) return;
  } else if (value.length > MAX_STORE_VALUE) return;
  const n = (await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM plugin_store WHERE plugin_id = ?', [id]))?.n ?? 0;
  const exists = await db.getFirstAsync('SELECT 1 FROM plugin_store WHERE plugin_id = ? AND key = ?', [id, key]);
  if (!exists && n >= (manifest?.kinoLarge ? 1000 : MAX_STORE_KEYS)) return;
  await db.runAsync('INSERT OR REPLACE INTO plugin_store (plugin_id, key, value) VALUES (?, ?, ?)', [id, key, value]);
}

// ---- claves de avance ("Continuar viendo") de los títulos de un plugin ----

/** Las claves empiezan con "plugin.<id>:" (no es una fuente: "Continuar viendo" de Películas/Series no los mezcla). */
export const pluginKeyPrefix = (id: string) => `plugin.${id}:`;

// ---- aviso a la caja del plugin (runtime.ts se suscribe) ----

const codeListeners = new Set<(id: string) => void>();
export function onPluginCodeChanged(l: (id: string) => void): () => void {
  codeListeners.add(l);
  return () => codeListeners.delete(l);
}
function pluginCodeChanged(id: string): void {
  sessions.delete(id);
  privateOptions.delete(id);
  for (const l of codeListeners) l(id);
}

// ---- actualizaciones y T-MaxPro ----

const DAY = 24 * 3600 * 1000;

/** Una vez al día (o a la fuerza): si el manifiesto dice una versión más nueva, se baja. Devuelve los actualizados. */
export async function updatePlugins(force = false): Promise<string[]> {
  if (!force) {
    const last = Number((await getSetting('pluginsLastCheck')) ?? 0);
    if (Date.now() - last < DAY) return [];
  }
  await setSetting('pluginsLastCheck', String(Date.now()));
  const done: string[] = [];
  for (const p of await listPlugins()) {
    try {
      const m = await previewPlugin(p.manifest.manifestUrl);
      if (m.id !== p.id || !isNewerVersion(p.manifest.version, m.version)) continue;
      await installPlugin(p.manifest.manifestUrl, { pro: p.pro, manifest: m });
      done.push(m.name);
    } catch {
      // Sin internet o el manifiesto falló: se intenta otro día; el plugin instalado sigue funcionando.
    }
  }
  return done;
}

/**
 * T-MaxPro: deja instalados los plugins del secreto y quita los integrados que ya no están en él.
 * En T-Max normal no hace nada. Si no hay internet, se intenta la próxima vez que se abra la app.
 */
export async function ensureProPlugins(): Promise<void> {
  const db = await getDb();
  const rows = await db.getAllAsync<{ id: string; manifest_url: string; pro: number }>('SELECT id, manifest_url, pro FROM plugins');
  for (const r of rows) {
    if (r.pro && !PRO_PLUGINS.includes(r.manifest_url)) {
      await db.runAsync('UPDATE plugins SET pro = 0 WHERE id = ?', [r.id]);
      await removePlugin(r.id);
    }
  }
  for (const url of PRO_PLUGINS) {
    const have = rows.find((r) => r.manifest_url === url);
    if (have?.pro) continue;
    await installPlugin(url, { pro: true }).catch(() => {});
  }
}

// ---- respaldos (celular, TV y "Exportar para la TV" de la PC) ----

/** Lo que va en un respaldo: solo la dirección, si está encendido y sus opciones (el código se vuelve a bajar). */
export interface BackupPlugin {
  url: string;
  enabled: boolean;
  settings: Record<string, string>;
}

export async function pluginsForBackup(): Promise<BackupPlugin[]> {
  return (await listPlugins()).filter((p) => !p.pro).map((p) => ({ url: p.manifest.manifestUrl, enabled: p.enabled, settings: p.settings }));
}

/** Vuelve a instalar los plugins de un respaldo (necesita internet). Devuelve cuántos quedaron. */
export async function restorePlugins(raw: unknown): Promise<number> {
  if (PRO_PLUGINS.length || !Array.isArray(raw)) return 0;
  let n = 0;
  for (const x of raw.slice(0, 30)) {
    const r = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
    if (typeof r.url !== 'string' || !/^https?:\/\//i.test(r.url)) continue;
    try {
      const p = await installPlugin(r.url);
      if (p.manifest.kinoAccess !== 'server' && r.settings && typeof r.settings === 'object') await setPluginSettings(p.id, r.settings as Record<string, string>);
      if (r.enabled === false) await setPluginEnabled(p.id, false);
      n++;
    } catch {
      // Sin internet o el plugin ya no existe: se sigue con los demás.
    }
  }
  return n;
}
