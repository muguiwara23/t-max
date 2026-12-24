// Baja grupos y canales de una lista con el MISMO código que la TV y los celulares (núcleo + mapping.ts),
// para que los identificadores de grupo y de canal coincidan exactamente al exportar.
// Solo TV en vivo (canales); películas, series y guía no hacen falta para configurar.
import { AppError, M3uParser, StalkerClient, XtreamClient, redact, splitM3u, type HttpClient } from '@tmax/core';
import { mapM3u, mapProviderLive, type ChannelRow, type GroupRow } from '@shared/data/mapping';

import type { PcSource } from './model';
import { withUserAgent } from './http';

export interface Loaded {
  groups: GroupRow[];
  channels: ChannelRow[];
  /** Canales sin grupo (las apps los muestran en "Todos"). */
  orphans: number;
  at: number;
}

const MESSAGES: Partial<Record<string, string>> = {
  AUTH_INVALID: 'Usuario, contraseña o MAC incorrectos.',
  AUTH_EXPIRED: 'La cuenta está vencida.',
  NET_TIMEOUT: 'El servidor no respondió a tiempo.',
  NET_OFFLINE: 'No se pudo conectar con el servidor. Revisa la dirección y tu conexión.',
  HTTP_4XX: 'El servidor respondió con un error.',
  HTTP_5XX: 'El servidor tuvo un error interno.',
  PROVIDER_UNEXPECTED: 'El servidor respondió algo inesperado.',
  PARSE_M3U_INVALID: 'La lista no tiene canales válidos.',
};

export function humanError(e: unknown): string {
  if (e instanceof AppError) {
    if (e.detail && /^(El portal|Este portal)/.test(e.detail)) return e.detail;
    const base = MESSAGES[e.code] ?? e.code;
    return e.httpStatus ? `${base} (HTTP ${e.httpStatus})` : base;
  }
  return e instanceof Error ? e.message : String(e);
}

function timezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

const tick = () => new Promise((r) => setTimeout(r, 0));

export async function loadSource(src: PcSource, base: HttpClient, progress: (m: string) => void = () => {}): Promise<Loaded> {
  const ua = typeof src.config.settings?.userAgent === 'string' ? (src.config.settings.userAgent as string).trim() : '';
  const http = withUserAgent(base, ua || undefined);
  let out: { groups: GroupRow[]; channels: ChannelRow[] };
  if (src.type === 'xtream') {
    const client = new XtreamClient(http, { server: src.config.server ?? '', username: src.config.username ?? '', password: src.secrets.password ?? '' });
    progress('Conectando…');
    await client.login();
    progress('Descargando grupos y canales…');
    const [cats, live] = await Promise.all([client.liveCategories(), client.liveStreams()]);
    out = mapProviderLive(src.id, cats, live);
  } else if (src.type === 'm3u') {
    progress('Descargando la lista…');
    const url = src.secrets.m3uUrl ?? '';
    const res = await http.get({ url, timeoutMs: 120000 });
    if (res.status < 200 || res.status >= 300) {
      throw new AppError(res.status === 401 || res.status === 403 ? 'AUTH_INVALID' : res.status >= 500 ? 'HTTP_5XX' : 'HTTP_4XX', redact(url), res.status);
    }
    const text = await res.text();
    progress('Procesando la lista…');
    const parser = new M3uParser();
    const CHUNK = 256 * 1024;
    for (let i = 0; i < text.length; i += CHUNK) {
      parser.feed(text.slice(i, i + CHUNK));
      await tick();
    }
    const parsed = parser.end();
    if (parsed.entries.length === 0) throw new AppError('PARSE_M3U_INVALID', 'La lista no tiene canales.');
    // Películas y series que vengan en la lista se apartan, igual que en las apps.
    out = mapM3u(src.id, splitM3u(parsed.entries).live);
  } else {
    const client = new StalkerClient(http, {
      portalUrl: src.config.server ?? '',
      mac: src.secrets.mac ?? '',
      timezone: src.config.timezone || timezone(),
      serialNumber: src.secrets.serialNumber,
      deviceId1: src.secrets.deviceId1,
      deviceId2: src.secrets.deviceId2,
      signature: src.secrets.signature,
      signature2: src.secrets.signature2,
      login: src.secrets.portalLogin,
      password: src.secrets.portalPassword,
    });
    progress('Conectando al portal…');
    const [genres, live] = await Promise.all([client.genres(), client.channels()]);
    out = mapProviderLive(src.id, genres, live);
  }
  return { ...out, orphans: out.channels.filter((c) => !c.group_id).length, at: Date.now() };
}
