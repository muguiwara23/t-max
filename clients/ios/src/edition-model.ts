// T-MaxPro: versión con las listas ya puestas (las mete el Action desde el secreto TMAX_PRO_LISTAS).
// Este archivo no toca nada del aparato: solo lee y revisa la configuración (se puede probar en Node).
// En el repositorio, edition.json dice {"pro": null} → T-Max normal. Nunca se guarda una lista real aquí.

export type ProType = 'xtream' | 'm3u' | 'stalker';

export interface ProList {
  name: string;
  type: ProType;
  config: { server?: string; username?: string; epgUrl?: string; country?: string; settings?: { autoRefreshHours?: number; format?: 'auto' | 'ts' | 'm3u8' } };
  secrets: { password?: string; m3uUrl?: string; mac?: string };
}

export interface ProEdition {
  lists: ProList[];
  /** Huella de la configuración: si cambia (otro secreto), la app reemplaza las listas al abrir. */
  fingerprint: string;
}

const s = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

/** djb2 en texto: no es seguridad, solo para notar que la configuración cambió. */
export function fingerprintOf(text: string): string {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36) + '-' + text.length.toString(36);
}

/**
 * Lee el secreto (en español o en inglés). Lanza un error con un mensaje claro (SIN mostrar datos) si algo falta.
 * Formato:
 * { "listas": [ { "nombre", "tipo": "xtream|dispatcharr|m3u|stalker", ... } ], "actualizar_horas": 24 }
 */
export function parseProConfig(raw: unknown): ProEdition {
  const root = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const arr = (root.listas ?? root.lists) as unknown;
  if (!Array.isArray(arr) || arr.length === 0) throw new Error('Falta "listas" (al menos una lista).');
  const hoursRaw = Number(root.actualizar_horas ?? root.refreshHours ?? 24);
  const hours = Number.isFinite(hoursRaw) && hoursRaw >= 0 ? Math.min(168, Math.round(hoursRaw)) : 24;

  const lists = arr.map((x, i): ProList => {
    const r = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
    const n = i + 1;
    const kind = s(r.tipo ?? r.type).toLowerCase();
    const type: ProType | null = kind === 'xtream' || kind === 'dispatcharr' ? 'xtream' : kind === 'm3u' ? 'm3u' : kind === 'stalker' ? 'stalker' : null;
    if (!type) throw new Error(`Lista ${n}: "tipo" debe ser xtream, dispatcharr, m3u o stalker.`);
    const name = s(r.nombre ?? r.name) || `Lista ${n}`;
    const epg = s(r.epg ?? r.guia ?? r.epgUrl) || undefined;
    const fmt = s(r.formato ?? r.format).toLowerCase();
    const format: 'auto' | 'ts' | 'm3u8' | undefined = fmt === 'hls' || fmt === 'm3u8' ? 'm3u8' : fmt === 'ts' ? 'ts' : fmt === 'auto' ? 'auto' : undefined;
    const settings: ProList['config']['settings'] = { autoRefreshHours: hours, ...(format ? { format } : {}) };
    // País de la lista para los canales que no dicen de dónde son (MX, LATAM, US, ES, UK). Opcional.
    const country = s(r.pais ?? r['país'] ?? r.country).toUpperCase() || undefined;
    if (type === 'xtream') {
      const server = s(r.servidor ?? r.server);
      const username = s(r.usuario ?? r.username);
      const password = s(r.contrasena ?? r['contraseña'] ?? r.password);
      if (!server || !username || !password) throw new Error(`Lista ${n} (xtream): faltan "servidor", "usuario" o "contrasena".`);
      return { name, type, config: { server, username, epgUrl: epg, country, settings }, secrets: { password } };
    }
    if (type === 'm3u') {
      const url = s(r.url ?? r.m3u ?? r.m3uUrl);
      if (!url) throw new Error(`Lista ${n} (m3u): falta "url".`);
      return { name, type, config: { epgUrl: epg, country, settings }, secrets: { m3uUrl: url } };
    }
    const server = s(r.portal ?? r.servidor ?? r.server);
    const mac = s(r.mac).toUpperCase();
    if (!server || !/^([0-9A-F]{2}:){5}[0-9A-F]{2}$/.test(mac)) throw new Error(`Lista ${n} (stalker): faltan "portal" o una "mac" válida (00:1A:79:…).`);
    return { name, type, config: { server, epgUrl: epg, country, settings }, secrets: { mac } };
  });

  return { lists, fingerprint: fingerprintOf(JSON.stringify(lists)) };
}

/** Lo que trae edition.json: null en T-Max normal. Si viene mal, se trata como normal (y el Action ya avisó). */
export function readEdition(json: unknown): ProEdition | null {
  const pro = (json && typeof json === 'object' ? (json as Record<string, unknown>).pro : null) ?? null;
  if (!pro) return null;
  try {
    return parseProConfig(pro);
  } catch {
    return null;
  }
}

/** Identificador fijo por posición: así favoritos y nombres propios sobreviven a una actualización. */
export const proSourceId = (i: number) => `pro-${i}`;

/**
 * Plugins de T-MaxPro (secreto o variable TMAX_PRO_PLUGINS): direcciones de manifiestos, una por línea (o separadas
 * por comas o espacios; también vale un arreglo JSON). Se instalan solos al abrir y nadie los puede quitar.
 * Lanza un error claro si alguna no es una dirección http(s).
 */
export function parseProPlugins(raw: unknown): string[] {
  let list: unknown[] = [];
  if (Array.isArray(raw)) list = raw;
  else if (typeof raw === 'string') {
    const t = raw.trim();
    if (!t) return [];
    if (t.startsWith('[')) {
      try {
        const j = JSON.parse(t) as unknown;
        list = Array.isArray(j) ? j : [];
      } catch {
        throw new Error('TMAX_PRO_PLUGINS empieza con "[" pero no es un arreglo JSON válido.');
      }
    } else list = t.split(/[\s,]+/);
  }
  const out: string[] = [];
  for (const [i, x] of list.entries()) {
    const u = typeof x === 'string' ? x.trim() : '';
    if (!u) continue;
    if (!/^https?:\/\/[^\s/@]+\/\S*$/i.test(u)) throw new Error(`Plugin ${i + 1}: debe ser la dirección completa (https://…) de su manifiesto.`);
    if (!out.includes(u)) out.push(u);
  }
  if (out.length > 20) throw new Error('Máximo 20 plugins.');
  return out;
}

/** Plugins integrados que trae edition.json (solo en T-MaxPro; vacío en T-Max normal o si vienen mal). */
export function readProPlugins(json: unknown): string[] {
  if (!readEdition(json)) return [];
  try {
    return parseProPlugins((json as Record<string, unknown>).proPlugins ?? []);
  } catch {
    return [];
  }
}
