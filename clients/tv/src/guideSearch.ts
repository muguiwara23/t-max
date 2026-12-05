// Buscar en la guía: ¿en qué canal y a qué hora pasan un programa? (solo la guía guardada en la TV:
// XMLTV y Xtream; la guía corta de Stalker se pide canal por canal y no entra aquí).
import { getDb } from '@shared/data/db';
import type { ProgrammeRow } from '@shared/data/mapping';
import { getChannelByKey, type ChannelItem } from '@shared/data/queries';

import { visibleChannels } from './parental';

export interface GuideHit {
  ch: ChannelItem;
  p: ProgrammeRow;
}

export async function searchGuide(text: string, limit = 30): Promise<GuideHit[]> {
  const t = text.trim();
  if (t.length < 3) return [];
  const db = await getDb();
  const rows = await db.getAllAsync<ProgrammeRow & { ck: string }>(
    `SELECT p.source_id, p.epg_id, p.start, p.end, p.title, p.description, c.key AS ck
       FROM programmes p JOIN channels c ON c.source_id = p.source_id AND c.epg_id = p.epg_id
      WHERE p.title LIKE ? AND p.end > ?
      ORDER BY p.start LIMIT 200`,
    [`%${t.replace(/[%_]/g, '')}%`, Date.now()],
  );
  const chans = new Map<string, ChannelItem | null>();
  const out: GuideHit[] = [];
  for (const r of rows) {
    if (!chans.has(r.ck)) chans.set(r.ck, await getChannelByKey(r.ck).catch(() => null));
    const ch = chans.get(r.ck);
    if (!ch || visibleChannels([ch]).length === 0) continue;
    // El mismo programa a la misma hora en canales repetidos de otra lista: se muestra una vez.
    if (out.some((o) => o.p.start === r.start && o.p.title === r.title && o.ch.name === ch.name)) continue;
    out.push({ ch, p: { source_id: r.source_id, epg_id: r.epg_id, start: r.start, end: r.end, title: r.title, description: r.description } });
    if (out.length >= limit) break;
  }
  return out;
}
