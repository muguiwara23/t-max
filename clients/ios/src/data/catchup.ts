// Programas pasados (catch-up) en T-Max TV y en el celular/iPad.
//  - Xtream: el servidor guarda unos días de los canales que lo permiten (catchup_days > 0) y los entrega
//    con un enlace "timeshift".
//  - Stalker (experimental): el portal marca qué programas tiene grabados (tv_archive) y da un enlace por id.
import { XtreamClient } from '@tmax/core';

import type { ProgrammeRow } from './mapping';
import type { PlaybackTarget } from './playback';
import type { ChannelItem } from './queries';
import { getSecrets, listSources, sourceSettings } from './sources';
import { fetchHttp } from '../platform/http';

import { stalkerArchiveLink, type StalkerProgramme } from './stalkerEpg';

/** Listas con los programas pasados apagados (en la TV se eligen por lista; en el celular, ninguna). */
let catchupOff: (sourceId: string) => boolean = () => false;
export function setCatchupOff(fn: (sourceId: string) => boolean): void {
  catchupOff = fn;
}

/** ¿Se puede ver este programa ya pasado? */
export function canCatchup(ch: ChannelItem, p: ProgrammeRow, now = Date.now()): boolean {
  if (ch.source_type === 'stalker') return !catchupOff(ch.source_id) && !!(p as StalkerProgramme).archive_id && p.end <= now + 60000;
  return ch.source_type === 'xtream' && !catchupOff(ch.source_id) && ch.catchup_days > 0 && p.end <= now + 60000 && p.start >= now - ch.catchup_days * 86400000;
}

const tzCache = new Map<string, string | null>();

/** Fecha y hora de `ms` en la zona horaria del servidor (o UTC si no se sabe). */
function partsIn(ms: number, tz: string | null) {
  if (tz) {
    try {
      const f = new Intl.DateTimeFormat('en-US', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
      const o: Record<string, number> = {};
      for (const x of f.formatToParts(new Date(ms))) if (x.type !== 'literal') o[x.type] = Number(x.value);
      if (o.year && o.month && o.day) return { y: o.year, mo: o.month, d: o.day, h: (o.hour ?? 0) % 24, mi: o.minute ?? 0 };
    } catch {
      // zona desconocida para el teléfono/TV: se usa UTC
    }
  }
  const d = new Date(ms);
  return { y: d.getUTCFullYear(), mo: d.getUTCMonth() + 1, d: d.getUTCDate(), h: d.getUTCHours(), mi: d.getUTCMinutes() };
}

export async function catchupTarget(ch: ChannelItem, p: ProgrammeRow): Promise<PlaybackTarget> {
  const archiveId = (p as StalkerProgramme).archive_id;
  if (ch.source_type === 'stalker' && archiveId) {
    const link = await stalkerArchiveLink(ch, archiveId);
    return { url: link.url, format: 'ts', headers: link.headers };
  }
  const source = (await listSources()).find((s) => s.id === ch.source_id);
  if (!source || source.type !== 'xtream') throw new Error('Los programas pasados solo están disponibles en listas Xtream por ahora.');
  const secrets = await getSecrets(source.id);
  const ua = sourceSettings(source).userAgent;
  const http = ua ? { get: (req: Parameters<typeof fetchHttp.get>[0]) => fetchHttp.get({ ...req, headers: { 'User-Agent': ua, ...(req.headers ?? {}) } }) } : fetchHttp;
  const client = new XtreamClient(http, { server: source.config.server ?? '', username: source.config.username ?? '', password: secrets.password ?? '' });
  if (!tzCache.has(source.id)) {
    const acc = await client.login().catch(() => null);
    tzCache.set(source.id, acc?.serverTimezone ?? null);
  }
  const minutes = Math.max(1, Math.ceil((p.end - p.start) / 60000));
  const url = client.timeshiftUrl(ch.source_channel_id, partsIn(p.start, tzCache.get(source.id) ?? null), minutes, 'ts');
  return { url, format: 'ts', headers: ua ? { 'User-Agent': ua } : undefined };
}
