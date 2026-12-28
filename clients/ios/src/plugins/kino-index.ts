// El índice es un directorio, nunca una autorización para ejecutar su contenido.
export type IndexRow = {
  repo: string; url: string; id: string; name: string; author: string; description: string;
  version: string; api: number; category: string; unavailable: string; signature: string;
  changed: number; event: string; dependencies: string[];
};
export type IndexSnapshot = { rows: IndexRow[]; source: string; imported: number; skipped: number };
type Dict = Record<string, unknown>;
const obj = (v: unknown): v is Dict => !!v && typeof v === 'object' && !Array.isArray(v);
const line = (v: unknown, n = 100) => typeof v === 'string' ? v.replace(/[\x00-\x1f\x7f]/g, ' ').trim().slice(0, n) : '';

export function indexUrl(value: string) {
  if (!/^https:\/\/raw\.githubusercontent\.com\/[\w-]+\/[\w.-]+\/(?:[\w.-]+\/)+[\w.-]+\.json$/i.test(value) ||
      value.length > 600 || value.split('/').some(p => p === '..' || p === '.')) throw Error('Usa una URL raw HTTPS de GitHub que termine en .json.');
  return value;
}

function date(value: unknown, now: number) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}/.test(value)) return 0;
  const n = Date.parse(value);
  return n > 0 && n <= now + 86400000 ? n : 0;
}

// La huella solo detecta cambios del manifiesto para ordenar, sin guardar sus datos privados.
function signature(raw: Dict) {
  let n = 0;
  const s = JSON.stringify(raw);
  for (let i = 0; i < s.length; i++) n = (Math.imul(n, 31) + s.charCodeAt(i)) | 0;
  return String(n);
}

function category(p: Dict, helper: boolean) {
  if (helper) return 'Auxiliares';
  if (p.appThemes) return 'Temas';
  const tags = Array.isArray(p.categories) ? p.categories.join(' ').toLowerCase() : '';
  if (/themes/.test(tags)) return 'Temas';
  if (/adult/.test(tags) || p.adult) return '18+';
  if (/deportes|sports|fútbol/i.test(line(p.name))) return 'Deportes';
  if (/anime/.test(tags)) return 'Anime';
  if (/sport|deport/.test(tags)) return 'Deportes';
  if (/music|podcast|radio/.test(tags)) return 'Audio';
  if (/live/.test(tags)) return 'En vivo';
  if (/movie|serie|tv/.test(tags)) return 'Películas y series';
  return 'Otros';
}

export function parseIndex(text: string, source: string, old: IndexSnapshot | null,
  validate: (plugin: Dict, url: string) => { id: string; engine?: string; kinoAuxiliary?: boolean },
  now = Date.now()): IndexSnapshot {
  if (text.length > 6000000) throw Error('El índice supera el límite de 6 millones de caracteres.');
  let data: unknown;
  try { data = JSON.parse(text.replace(/^\uFEFF/, '')); } catch { throw Error('El archivo no contiene JSON válido.'); }
  if (!obj(data) || !Array.isArray(data.plugins) || data.plugins.length > 2000) throw Error('Se esperaba un índice Kino de hasta 2000 entradas.');
  const previous = new Map((old?.source === source ? old.rows : []).map(r => [r.repo.toLowerCase(), r]));
  const seen = new Set<string>();
  const rows: IndexRow[] = [];
  for (const entry of data.plugins) {
    if (!obj(entry) || !obj(entry.plugin)) continue;
    const p = entry.plugin;
    const repo = line(entry.repo, 150);
    const key = repo.toLowerCase();
    if (!/^[\w-]+\/[\w.-]+$/.test(repo) || seen.has(key) || !line(p.id) || !line(p.name)) continue;
    const url = line(entry.raw_url, 600);
    try { indexUrl(url); } catch { continue; }
    if (url !== 'https://raw.githubusercontent.com/' + repo + '/' + entry.branch + '/kino-plugin.json') continue;
    seen.add(key);
    const prior = previous.get(key);
    const sig = signature(p);
    const added = previous.size > 0 && !prior;
    const updated = !!prior && prior.signature !== sig;
    const stamp = Math.max(...[entry.added_at, entry.updated_at, entry.pushed_at, entry.created_at, p.updated_at].map(v => date(v, now)));
    const changed = added || updated ? (stamp || now) : Math.max(prior?.changed ?? 0, stamp);
    let unavailable = '', helper = false, id = 'kino.' + line(p.id);
    try {
      const m = validate(p, url);
      if (m.engine !== 'kino') throw Error('Formato ajeno a Kino.');
      id = m.id;
      helper = !!m.kinoAuxiliary;
    } catch (e) {
      unavailable = p.appThemes ? 'Tema visual sin catálogo.' : e instanceof Error ? line(e.message, 150) : 'Formato no admitido.';
    }
    const dependencies = obj(p.consumes) ? Object.values(p.consumes).flatMap(d =>
      obj(d) && typeof d.repo === 'string' && /^[\w.-]+\/[\w.-]+$/.test(d.repo) ? [d.repo] : []).slice(0, 16) : [];
    rows.push({ repo, url, id, name: line(p.name), author: line(p.author), description: line(p.description, 240),
      version: line(p.version, 30), api: typeof p.apiVersion === 'number' ? p.apiVersion : 0,
      category: category(p, helper), unavailable, dependencies: [...new Set(dependencies)], signature: sig, changed,
      event: added ? 'Nuevo' : updated ? 'Modificado' : stamp ? 'Fecha del índice' : prior?.event ?? '' });
  }
  if (!rows.length) throw Error('No hay entradas válidas. Se conservó el índice anterior.');
  rows.sort((a, b) => b.changed - a.changed || a.name.localeCompare(b.name, 'es'));
  return { rows, imported: now, source, skipped: data.plugins.length - rows.length };
}

export function indexMatches(r: IndexRow, search: string) {
  const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  return norm([r.name, r.author, r.repo, r.id].join(' ')).includes(norm(search.trim()));
}
