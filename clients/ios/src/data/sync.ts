// Actualiza una fuente: descarga grupos, canales y guía directo desde el servidor del usuario
// y los guarda en SQLite. Ningún dato pasa por servidores de T-Max (no existen).
import {
  AppError,
  M3uParser,
  XmltvParser,
  XtreamClient,
  redact,
  splitM3u,
  type EpgChannel,
  type HttpClient,
  type Programme,
} from '@tmax/core';

import { IS_PRO } from '../edition-flag';
import { rebuildLineup } from './lineup';
import { fetchHttp } from '../platform/http';
import { replaceSourceContent, replaceVodContent } from './db';
import { logEvent } from './diag';
import { fillLogosFromEpg, mapM3u, mapProgrammes, mapProviderLive, resolveEpgIds, type ChannelRow, type GroupRow } from './mapping';
import { getSecrets, recordRefresh, sourceSettings, type Source } from './sources';
import { mapM3uVod, mapVod } from './vod-mapping';
import { loadJellyfin, pullJellyfin } from './jellyfin';
import { stalkerFor } from './stalker-session';
import { DEVICE } from '../platform/device';

export type Progress = (msg: string) => void;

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
    // Mensajes ya escritos para personas (p. ej. el texto del portal Stalker o los de Jellyfin): se muestran tal cual.
    if (e.detail && /^(El portal|Este portal|Jellyfin)/.test(e.detail)) return e.detail;
    const base = MESSAGES[e.code] ?? e.code;
    return e.httpStatus ? `${base} (HTTP ${e.httpStatus})` : base;
  }
  return e instanceof Error ? e.message : String(e);
}

const HOUR = 3600 * 1000;

/** Cliente HTTP que añade el User-Agent propio de la fuente (si tiene). */
function withUserAgent(ua: string | undefined): HttpClient {
  if (!ua) return fetchHttp;
  return { get: (req) => fetchHttp.get({ ...req, headers: { 'User-Agent': ua, ...(req.headers ?? {}) } }) };
}

async function fetchText(url: string, timeoutMs: number, headers?: Record<string, string>): Promise<string> {
  const res = await fetchHttp.get({ url, timeoutMs, headers });
  if (res.status < 200 || res.status >= 300) {
    throw new AppError(res.status === 401 || res.status === 403 ? 'AUTH_INVALID' : res.status >= 500 ? 'HTTP_5XX' : 'HTTP_4XX', redact(url), res.status);
  }
  return res.text();
}

/**
 * Lector de guía alternativo que una plataforma puede registrar (la TV usa uno nativo: baja la guía a un
 * archivo y la entrega por partes, descomprimiendo .gz y .xz, sin tener todo el texto en memoria).
 */
export type EpgReader = (url: string, headers: Record<string, string> | undefined, onChunk: (text: string) => Promise<void>, progress: Progress) => Promise<void>;
let epgReader: EpgReader | null = null;
/** Horas de guía que se guardan hacia atrás y hacia adelante (la TV deja elegirlas en Ajustes). */
let epgWindow = { backHours: 6, aheadHours: 36 };
export function setEpgWindow(backHours: number, aheadHours: number): void {
  epgWindow = { backHours, aheadHours };
}
export function setEpgReader(fn: EpgReader | null): void {
  epgReader = fn;
}

async function loadEpg(url: string, progress: Progress, opts: { ua?: string; offsetHours?: number } = {}): Promise<{ channels: EpgChannel[]; programmes: Programme[] }> {
  const now = Date.now();
  const p = new XmltvParser({ windowStartMs: now - epgWindow.backHours * HOUR, windowEndMs: now + epgWindow.aheadHours * HOUR, offsetMinutes: Math.round((opts.offsetHours ?? 0) * 60) });
  const headers = opts.ua ? { 'User-Agent': opts.ua } : undefined;
  if (epgReader) {
    await epgReader(url, headers, async (chunk) => {
      p.feed(chunk);
      await new Promise((r) => setTimeout(r, 0));
    }, progress);
  } else {
    progress('Descargando la guía…');
    const text = await fetchText(url, 180000, headers);
    if (text.charCodeAt(0) === 0x1f || text.startsWith('\uFFFD\uFFFD') || /^\s*\u00FD7zXZ/.test(text)) {
      throw new AppError('PROVIDER_UNEXPECTED', 'La guía viene comprimida (.gz/.xz) y este dispositivo todavía no la abre.');
    }
    progress('Procesando la guía…');
    // Por trozos para no bloquear la interfaz demasiado tiempo seguido.
    const CHUNK = 512 * 1024;
    for (let i = 0; i < text.length; i += CHUNK) {
      p.feed(text.slice(i, i + CHUNK));
      await new Promise((r) => setTimeout(r, 0));
    }
  }
  const r = p.end();
  return { channels: r.channels, programmes: r.programmes };
}

export async function refreshSource(source: Source, progress: Progress = () => {}): Promise<void> {
  const secrets = await getSecrets(source.id);
  const secretList = [secrets.password, secrets.token, secrets.mac, secrets.m3uUrl, source.config.username].filter((s): s is string => !!s);
  const own = sourceSettings(source);
  const http = withUserAgent(own.userAgent);
  try {
    let groups: GroupRow[];
    let channels: ChannelRow[];
    let epgUrl: string | null = null;
    let account: Source['account'] = null;
    let xclient: XtreamClient | null = null;
    let m3uVod: ReturnType<typeof mapM3uVod> | null = null;
    let jelly: Awaited<ReturnType<typeof loadJellyfin>> | null = null;
    let m3uVodCounts: { movies: number; series: number } | null = null;

    if (source.type === 'xtream') {
      const client = new XtreamClient(http, {
        server: source.config.server ?? '',
        username: source.config.username ?? '',
        password: secrets.password ?? '',
      });
      progress('Conectando…');
      const acc = await client.login();
      account = { allowedFormats: acc.allowedFormats, maxConnections: acc.maxConnections };
      progress('Descargando grupos y canales…');
      const [cats, live] = await Promise.all([client.liveCategories(), client.liveStreams()]);
      ({ groups, channels } = mapProviderLive(source.id, cats, live));
      epgUrl = source.config.epgUrl || client.xmltvUrl();
      xclient = client;
    } else if (source.type === 'm3u') {
      progress('Descargando la lista…');
      const text = await fetchText(secrets.m3uUrl ?? '', 120000, own.userAgent ? { 'User-Agent': own.userAgent } : undefined);
      progress('Procesando la lista…');
      const parser = new M3uParser();
      const CHUNK = 256 * 1024;
      for (let i = 0; i < text.length; i += CHUNK) {
        parser.feed(text.slice(i, i + CHUNK));
        await new Promise((r) => setTimeout(r, 0));
      }
      const parsed = parser.end();
      if (parsed.entries.length === 0) throw new AppError('PARSE_M3U_INVALID', 'La lista no tiene canales.');
      // Películas y series que vengan en la lista se apartan de TV en vivo.
      const split = splitM3u(parsed.entries);
      m3uVod = mapM3uVod(source.id, split.movies, split.shows);
      m3uVodCounts = { movies: split.movies.length, series: split.shows.length };
      ({ groups, channels } = mapM3u(source.id, split.live));
      epgUrl = source.config.epgUrl || secrets.epgUrlSecret || parsed.header['x-tvg-url'] || parsed.header['url-tvg'] || null;
      if (epgUrl && epgUrl.includes(',')) epgUrl = epgUrl.split(',')[0]!.trim();
    } else if (source.type === 'jellyfin') {
      // Solo películas y series: no trae canales ni guía. Si falla, se conserva lo que ya se tenía.
      jelly = await loadJellyfin(source, progress);
      groups = [];
      channels = [];
    } else {
      const client = stalkerFor(source, secrets);
      client.resetToken(); // token nuevo en cada actualización; reproducción usa este mismo cliente
      progress('Conectando al portal…');
      const [genres, live] = await Promise.all([client.genres(), client.channels()]);
      ({ groups, channels } = mapProviderLive(source.id, genres, live));
      // Stalker: guía XMLTV externa si la persona la puso (si no, la TV pide la guía corta al portal).
      epgUrl = source.config.epgUrl || null;
    }

    let programmes = null;
    let epgChannels = 0;
    let result: 'ok' | 'partial' = 'ok';
    let epgError: string | null = null;
    if (epgUrl) {
      try {
        const epg = await loadEpg(epgUrl, progress, { ua: own.userAgent, offsetHours: own.epgOffsetHours });
        epgChannels = resolveEpgIds(channels, epg.channels);
        // Logos de la guía para los canales que la lista manda sin logo.
        fillLogosFromEpg(channels, epg.channels);
        const wanted = new Set(channels.map((c) => c.epg_id).filter((x): x is string => !!x));
        programmes = mapProgrammes(source.id, epg.programmes, wanted);
      } catch (e) {
        result = 'partial';
        epgError = 'Guía: ' + redact(humanError(e), secretList);
      }
    }

    // Películas y series (Xtream, y las que vienen dentro de una lista M3U). Si fallan, TV en vivo se guarda igual.
    let vodCounts: { movies: number; series: number } | null = m3uVodCounts;
    let vodError: string | null = null;
    if (jelly) {
      progress('Guardando películas y series…');
      await replaceVodContent(source.id, jelly.categories, jelly.items);
      vodCounts = jelly.counts;
    }
    if (m3uVod) {
      try {
        await replaceVodContent(source.id, m3uVod.categories, m3uVod.items);
      } catch (e) {
        result = 'partial';
        vodCounts = null;
        vodError = 'Películas/series: ' + redact(humanError(e), secretList);
      }
    }
    if (xclient) {
      try {
        progress('Descargando películas y series…');
        const c = xclient;
        const [mc, mv, sc, sv] = await Promise.all([
          c.vodCategories().catch(() => []),
          c.vodStreams(),
          c.seriesCategories().catch(() => []),
          c.series(),
        ]);
        const vod = mapVod(source.id, mc, mv, sc, sv);
        progress('Guardando películas y series…');
        await replaceVodContent(source.id, vod.categories, vod.items);
        vodCounts = { movies: mv.length, series: sv.length };
      } catch (e) {
        result = 'partial';
        vodError = 'Películas/series: ' + redact(humanError(e), secretList);
      }
    }

    progress(`Guardando en el ${DEVICE}…`);
    await replaceSourceContent(source.id, groups, channels, programmes);
    await recordRefresh(source.id, {
      result,
      error: [epgError, vodError].filter(Boolean).join(' · ') || null,
      account,
      stats: {
        channels: channels.length, groups: groups.length, epgChannels, programmes: programmes?.length ?? 0,
        ...(vodCounts ?? {}),
      },
    });
    if (jelly) await pullJellyfin(source, jelly.states);
    // T-MaxPro: rehacer las secciones automáticas con los canales nuevos.
    if (IS_PRO) {
      progress('Acomodando canales…');
      await rebuildLineup().catch(() => {});
    }
    progress(result === 'ok' ? 'Listo' : epgError ? 'Listo (sin guía)' : 'Listo (sin películas/series)');
  } catch (e) {
    const msg = redact(humanError(e), secretList);
    logEvent({ kind: 'error', source: source.name, msg: `Actualizar: ${msg}` });
    await recordRefresh(source.id, { result: 'error', error: msg });
    throw new Error(msg);
  }
}
