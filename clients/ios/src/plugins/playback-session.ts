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
export function publicVideoHeaders(raw: unknown, mode?: 'video' | 'query', publicHost?: (url: string) => string | null) {
  const headers: Record<string, string> = {};
  if (!raw || typeof raw !== 'object') return headers;
  const pairs: [string, unknown][] = [];
  if (Array.isArray(raw)) {
    for (const pair of raw.slice(0, 20)) {
      if (Array.isArray(pair) && typeof pair[0] === 'string') pairs.push([pair[0], pair[1]]);
      else if (pair && typeof pair.name === 'string') pairs.push([pair.name, pair.value]);
    }
  } else pairs.push(...Object.entries(raw).slice(0, 20));
  const keys = new Set<string>();
  for (const [name, value] of pairs) {
    const k = name.toLowerCase();
    if (!['user-agent', 'referer', 'origin', 'accept', 'accept-language'].includes(k)) continue;
    if (keys.has(k)) {
      for (const key of Object.keys(headers)) if (key.toLowerCase() === k) delete headers[key];
      continue;
    }
    keys.add(k);
    if (typeof value !== 'string' || !/^[ -~]{1,512}$/.test(value)) continue;
    if (k === 'user-agent' && /^[a-z0-9][a-z0-9 ()+._;/,:-]*$/i.test(value)) headers['User-Agent'] = value;
    if (mode === 'query' && /^[a-z0-9*+.,;/= _-]+$/i.test(value)) {
      if (k === 'accept') headers.Accept = value;
      if (k === 'accept-language') headers['Accept-Language'] = value;
    }
    if (mode && (k === 'referer' || k === 'origin')) {
      // Solo el origen público. La ruta puede contener identificadores o firmas.
      const host = publicHost?.(value);
      if (host && k === 'referer') headers.Referer = 'https://' + host + '/';
      if (host && k === 'origin' && /^https:\/\/[^/?#]+\/?$/i.test(value)) headers.Origin = 'https://' + host;
      continue;
    }
    if ((k === 'referer' || k === 'origin') && /^https:\/\/(?:[a-z0-9-]+\.)+[a-z]{2,63}(?::443)?\/?$/i.test(value)) {
      headers[k === 'origin' ? 'Origin' : 'Referer'] = value;
    }
  }
  return headers;
}

type Source = Record<string, unknown>;
export type Backup = { ref: string } | { stream: Source };
export function supportedSource(value: unknown): value is Source {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const v = value as Source;
  return !v.drm && !v.signing && !v.signContext && !v.bytes && !v.external;
}

// Sin recursión. Una referencia se resuelve en su propia caja solo si hace falta.
export function backupSources(value: unknown, original: string): Backup[] {
  if (!supportedSource(value) || !Array.isArray(value.alternatives)) return [];
  const urls = new Set([value.url]);
  const refs = new Set([original]);
  const list: Backup[] = [];
  for (const alt of value.alternatives.slice(0, 8)) {
    if (!supportedSource(alt)) continue;
    const { ref, url } = alt;
    if (typeof ref === 'string' && !url && ref.trim() && ref.length <= 4096 && !refs.has(ref)) {
      refs.add(ref);
      list.push({ ref });
    } else if (!ref && typeof url === 'string' && url.startsWith('https://') && url.length <= 8192 && !urls.has(url)) {
      urls.add(url);
      // Nunca heredar cabeceras de un servidor distinto.
      list.push({ stream: { url, mime: alt.mime, headers: alt.headers, durationSec: value.durationSec,
        subtitles: alt.subtitles ?? value.subtitles, audioTracks: alt.audioTracks ?? value.audioTracks, expiresInSeconds: alt.expiresInSeconds } });
    }
  }
  return list;
}

export function expiry(value: unknown, now: number) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? now + Math.min(value, 86400 * 365) * 1000 : undefined;
}

export function trackUrls(raw: unknown, allowed: (url: string) => boolean) {
  const urls = new Set<string>();
  if (Array.isArray(raw)) for (const track of raw.slice(0, 12)) {
    if (supportedSource(track) && !track.headers && typeof track.url === 'string' &&
        track.url.length <= 8192 && allowed(track.url)) urls.add(track.url);
  }
  return [...urls];
}

// Una cola por título. No repetir la misma alternativa por eventos de error duplicados.
export class PlaybackChoices<T extends { retrySource?: () => Promise<T>; nextSource?: () => Promise<T>; expiresAt?: number }> {
  private current?: T;
  private pending?: () => Promise<T>;
  private generation = 0;
  private refreshed = false;
  get hasNext() { return !!this.current?.nextSource; }
  async open(first: () => Promise<T>, now = Date.now) {
    const generation = ++this.generation;
    const load = this.pending ?? first;
    this.pending = undefined;
    this.current = undefined;
    let source = await load();
    if (generation !== this.generation) return;
    if (source.expiresAt && source.expiresAt <= now()) {
      if (this.refreshed) throw Error('El enlace del plugin caducó.');
      this.refreshed = true;
      source = await first();
      if (generation !== this.generation) return;
      if (source.expiresAt && source.expiresAt <= now()) throw Error('El enlace del plugin caducó.');
    }
    this.current = source;
    return source;
  }
  advance(manual = false, now = Date.now()) {
    if (!this.current) return false;
    if (!manual && !this.refreshed && this.current.expiresAt && this.current.expiresAt <= now) {
      this.refreshed = true;
      this.pending = undefined;
    } else {
      const next = this.current.nextSource ?? (!manual && !this.refreshed ? this.current.retrySource : undefined);
      if (!next) return false;
      if (!this.current.nextSource) this.refreshed = true;
      this.pending = next;
    }
    this.current = undefined;
    return true;
  }
  cancel() { this.generation++; this.current = undefined; }
}
