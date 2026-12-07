// Resuelve la URL de reproducción de un canal, directo contra la fuente del usuario.
import { XtreamClient, chooseFormat, type FormatPreference } from '@tmax/core';

import { fetchHttp } from '../platform/http';
import { getSetting } from './db';
import { invalidatePrefs, settingsFor } from './prefs';
import type { ChannelItem } from './queries';
import { getSecrets, listSources, type Source } from './sources';
import { forgetStalker, stalkerFor } from './stalker-session';

export interface PlaybackTarget {
  url: string;
  format: string;
  /** Cabeceras para el servidor de video (Stalker: User-Agent MAG y cookie de MAC). */
  headers?: Record<string, string>;
}
let sourceCache: { at: number; list: Source[] } | null = null;

async function sourceById(id: string): Promise<Source | undefined> {
  if (!sourceCache || Date.now() - sourceCache.at > 30000) sourceCache = { at: Date.now(), list: await listSources() };
  return sourceCache.list.find((s) => s.id === id);
}

export function invalidatePlaybackCache(): void {
  sourceCache = null;
  forgetStalker();
  invalidatePrefs();
}

export async function getFormatPref(): Promise<FormatPreference> {
  const v = await getSetting('format');
  return v === 'ts' || v === 'm3u8' ? v : 'auto';
}

/** Cambia .ts ↔ .m3u8 al final de la ruta de un enlace (respaldo cuando un formato no abre). */
export function swapStreamExt(url: string): string | null {
  const m = /^([^?#]*)\.(ts|m3u8)([?#].*)?$/i.exec(url);
  if (!m) return null;
  return `${m[1]}.${m[2]!.toLowerCase() === 'ts' ? 'm3u8' : 'ts'}${m[3] ?? ''}`;
}

/**
 * `alternate`: pedir el otro formato (.ts ↔ .m3u8) cuando el de siempre no abrió. Solo aplica a
 * Xtream y a enlaces M3U que terminan en .ts o .m3u8; en los demás se devuelve el enlace normal.
 */
export async function resolvePlayback(ch: ChannelItem, opts: { forceNewToken?: boolean; alternate?: boolean } = {}): Promise<PlaybackTarget> {
  const own = await settingsFor(ch.source_id);
  const uaHeaders = own.userAgent ? { 'User-Agent': own.userAgent } : undefined;
  if (ch.source_type === 'm3u') {
    const base = ch.stream_url ?? '';
    // Formato elegido para la lista (TS u HLS): si el enlace termina en el otro, se cambia la extensión.
    const want = own.format === 'ts' || own.format === 'm3u8' ? own.format : null;
    const ext = /\.m3u8(\?|#|$)/i.test(base) ? 'm3u8' : /\.ts(\?|#|$)/i.test(base) ? 'ts' : null;
    const orig = want && ext && ext !== want ? swapStreamExt(base) ?? base : base;
    const url = (opts.alternate && swapStreamExt(orig)) || orig;
    return { url, format: /\.m3u8(\?|$)/i.test(url) ? 'm3u8' : /\.ts(\?|$)/i.test(url) ? 'ts' : 'directo', headers: uaHeaders };
  }
  const source = await sourceById(ch.source_id);
  if (!source) throw new Error('La fuente de este canal ya no existe.');
  const secrets = await getSecrets(source.id);
  if (ch.source_type === 'xtream') {
    const client = new XtreamClient(fetchHttp, {
      server: source.config.server ?? '',
      username: source.config.username ?? '',
      password: secrets.password ?? '',
    });
    // libmpv reproduce TS y HLS: el formato depende de la preferencia y de lo que permita el servidor.
    // Cada fuente puede tener su propio formato; si no, el general.
    const pref = own.format && own.format !== 'global' ? own.format : await getFormatPref();
    const chosen = chooseFormat(pref, source.account, { ts: true, hls: true }) ?? 'ts';
    const format = opts.alternate ? (chosen === 'ts' ? 'm3u8' : 'ts') : chosen;
    return { url: client.liveUrl(ch.source_channel_id, format), format, headers: uaHeaders };
  }
  const client = stalkerFor(source, secrets);
  // Enlace fijo (el portal dice que no hace falta create_link): se abre directo, una petición menos al cambiar de
  // canal (como el reproductor del propio portal; ver stalkerStaticUrl). Si falla y se reintenta con token nuevo,
  // ya se pide create_link como siempre.
  if (ch.stream_url && /^https?:\/\//i.test(ch.stream_url) && !opts.forceNewToken && !opts.alternate) {
    return { url: ch.stream_url, format: /\.m3u8/i.test(ch.stream_url) ? 'm3u8' : 'ts', headers: client.playbackHeaders(ch.stream_url) };
  }
  const link = await client.createLink(ch.cmd ?? '', { forceNewToken: opts.forceNewToken });
  return { url: link.url, format: /\.m3u8/i.test(link.url) ? 'm3u8' : 'ts', headers: link.headers };
}
