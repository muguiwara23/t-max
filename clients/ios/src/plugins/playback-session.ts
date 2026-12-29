import type { VodPlayRequest } from '../data/vod';

// Solo referencias del mismo catálogo. Una lista, DVR o ruta local nunca cruza esta frontera.
export function isPluginQueue(request: VodPlayRequest): boolean {
  if (!request || !Array.isArray(request.queue) || !Number.isInteger(request.index)) return false;
  const pid = request.queue[request.index]?.plugin?.id;
  return typeof pid === 'string' && !!pid && request.queue.every(item =>
    !!item && item.plugin?.id === pid && typeof item.plugin.item === 'string' && !!item.plugin.item &&
    item.sourceId === 'plugin.' + pid && item.streamId === item.plugin.item &&
    typeof item.key === 'string' && item.key.startsWith(item.sourceId + ':') &&
    item.ext == null && item.localUrl == null && item.headers == null);
}

export function inQueue(request: VodPlayRequest, id: string, item: string) {
  return request.queue.some(entry => entry.plugin?.id === id && entry.plugin.item === item);
}

// Solo datos públicos de presentación. Nunca cookies, credenciales o rutas con parámetros.
// Los recursos derivados del video también pueden recibir estos valores.
export function publicVideoHeaders(raw: unknown) {
  const headers: Record<string, string> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return headers;
  const keys = new Set<string>();
  for (const [name, value] of Object.entries(raw)) {
    const k = name.toLowerCase();
    if (keys.has(k)) return {};
    keys.add(k);
    if (typeof value !== 'string' || !/^[ -~]{1,512}$/.test(value)) continue;
    if (k === 'user-agent' && /^[a-z0-9][a-z0-9 ()+._;/,:-]*$/i.test(value)) headers['User-Agent'] = value;
    if ((k === 'referer' || k === 'origin') && /^https:\/\/(?:[a-z0-9-]+\.)+[a-z]{2,63}(?::443)?\/?$/i.test(value)) {
      headers[k === 'origin' ? 'Origin' : 'Referer'] = value;
    }
  }
  return headers;
}
