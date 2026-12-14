// T-MaxPro: guarda las secciones automáticas (ver lineup-model.ts). Se rehace después de actualizar cualquier lista.
import { IS_PRO } from '../edition-flag';
import { getDb, insertMany } from './db';
import { buildLineup, type Country } from './lineup-model';

const COUNTRY_OF: Record<string, Country> = {
  MX: 'MX', MEXICO: 'MX', 'MÉXICO': 'MX', LATAM: 'LATAM', LATINO: 'LATAM', LATINOAMERICA: 'LATAM', 'LATINOAMÉRICA': 'LATAM',
  US: 'US', USA: 'US', ES: 'ES', 'ESPAÑA': 'ES', ESPANA: 'ES', UK: 'UK',
};

export async function rebuildLineup(): Promise<void> {
  if (!IS_PRO) return;
  const db = await getDb();
  const rows = await db.getAllAsync<{ key: string; name: string; gname: string | null; ssort: number; config: string }>(
    `SELECT c.key, c.name, g.name AS gname, s.sort AS ssort, s.config
       FROM channels c JOIN sources s ON s.id = c.source_id AND s.enabled = 1
       LEFT JOIN groups g ON g.id = c.group_id`,
  );
  const countryBySort = new Map<string, Country | null>();
  const lineup = buildLineup(rows.map((r) => {
    let def = countryBySort.get(r.config);
    if (def === undefined) {
      let c: string | undefined;
      try {
        c = (JSON.parse(r.config || '{}') as { country?: string }).country;
      } catch {
        c = undefined;
      }
      def = c ? COUNTRY_OF[c.trim().toUpperCase()] ?? null : null;
      countryBySort.set(r.config, def);
    }
    return { key: r.key, name: r.name, group: r.gname ?? '', sourceOrder: r.ssort, defaultCountry: def };
  }));

  const sections: { section: string; key: string; sort: number }[] = [];
  const names = new Map<string, { key: string; clean_name: string; quality: number; alts: string | null }>();
  for (const [section, entries] of lineup) {
    entries.forEach((e, i) => {
      sections.push({ section, key: e.key, sort: i });
      if (!names.has(e.key)) names.set(e.key, { key: e.key, clean_name: e.clean, quality: e.quality, alts: e.alts.length ? JSON.stringify(e.alts) : null });
    });
  }
  await db.withTransactionAsync(async () => {
    await db.runAsync('DELETE FROM auto_sections');
    await db.runAsync('DELETE FROM auto_names');
    await insertMany(db, 'auto_sections', ['section', 'key', 'sort'], sections);
    await insertMany(db, 'auto_names', ['key', 'clean_name', 'quality', 'alts'], [...names.values()]);
  });
}
