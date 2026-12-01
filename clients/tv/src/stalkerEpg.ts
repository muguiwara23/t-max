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
