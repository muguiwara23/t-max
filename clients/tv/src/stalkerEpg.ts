// Guía de canales Stalker sin guía XMLTV: se pide al portal la guía corta (ahora y lo que sigue) de cada
// canal cuando hace falta (al pararse sobre él o al verlo). Se guarda solo en memoria, 20 minutos.
import type { ProgrammeRow } from '@shared/data/mapping';
import type { ChannelItem } from '@shared/data/queries';
import { getSecrets, listSources } from '@shared/data/sources';
import { stalkerFor } from '@shared/data/stalker-session';

const TTL = 20 * 60000;
const cache = new Map<string, { at: number; list: ProgrammeRow[] }>();
const pending = new Map<string, Promise<ProgrammeRow[]>>();

export function cachedStalkerEpg(key: string): ProgrammeRow[] | undefined {
  const hit = cache.get(key);
  return hit && Date.now() - hit.at < TTL ? hit.list : undefined;
}

export async function stalkerEpg(ch: ChannelItem): Promise<ProgrammeRow[]> {
  if (ch.source_type !== 'stalker') return [];
  const hit = cachedStalkerEpg(ch.key);
  if (hit) return hit;
  const running = pending.get(ch.key);
  if (running) return running;
  const job = (async () => {
    try {
      const source = (await listSources()).find((s) => s.id === ch.source_id);
      if (!source) return [];
      const client = stalkerFor(source, await getSecrets(source.id));
      const items = await client.shortEpg(ch.source_channel_id, 12);
      const list: ProgrammeRow[] = items.map((p) => ({ source_id: ch.source_id, epg_id: ch.source_channel_id, start: p.start, end: p.end, title: p.title, description: p.description }));
      cache.set(ch.key, { at: Date.now(), list });
      return list;
    } catch {
      cache.set(ch.key, { at: Date.now() - TTL + 3 * 60000, list: [] }); // si falla, reintentar en 3 min
      return [];
    } finally {
      pending.delete(ch.key);
    }
  })();
  pending.set(ch.key, job);
  return job;
}

/** Programa de un portal Stalker con su id; `archive_id` solo si el portal lo tiene grabado. */
export type StalkerProgramme = ProgrammeRow & { archive_id?: string };

const dayCache = new Map<string, { at: number; list: StalkerProgramme[] }>();

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/**
 * Programas pasados de un canal Stalker con archivo (tv_archive): la guía completa de hoy y de los días
 * anteriores que guarda el portal (máximo 3). Lo grabado por el portal trae `archive_id`.
 */
export async function stalkerArchive(ch: ChannelItem): Promise<StalkerProgramme[]> {
  if (ch.source_type !== 'stalker' || ch.catchup_days <= 0) return [];
  const hit = dayCache.get(ch.key);
  if (hit && Date.now() - hit.at < 10 * 60000) return hit.list;
  const source = (await listSources()).find((s) => s.id === ch.source_id);
  if (!source) return [];
  const client = stalkerFor(source, await getSecrets(source.id));
  const days = Math.min(3, ch.catchup_days);
  const out: StalkerProgramme[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86400000);
    const items = await client.epgDay(ch.source_channel_id, ymd(d)).catch(() => []);
    for (const p of items) {
      if (out.some((o) => o.start === p.start)) continue;
      out.push({ source_id: ch.source_id, epg_id: ch.source_channel_id, start: p.start, end: p.end, title: p.title, description: p.description, ...(p.archived ? { archive_id: p.id } : {}) });
    }
  }
  out.sort((a, b) => a.start - b.start);
  dayCache.set(ch.key, { at: Date.now(), list: out });
  return out;
}

/** Enlace de un programa pasado de Stalker. */
export async function stalkerArchiveLink(ch: ChannelItem, archiveId: string) {
  const source = (await listSources()).find((s) => s.id === ch.source_id);
  if (!source) throw new Error('La lista ya no existe');
  return stalkerFor(source, await getSecrets(source.id)).archiveLink(archiveId);
}
