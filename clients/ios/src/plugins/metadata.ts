// Sin credenciales ni direcciones arbitrarias. La app añade su llave después de validar.
export function tmdbQuery(path: unknown, params: unknown = {}): string {
  if (typeof path !== 'string' || path.length > 256 ||
      !/^\/(discover|trending|search|movie|tv|find|genre|configuration|person|collection)(\/[a-zA-Z0-9_-]+)*$/.test(path) ||
      !params || typeof params !== 'object' || Array.isArray(params)) throw Error('invalid_request');
  const entries = Object.entries(params);
  if (entries.length > 20) throw Error('invalid_request');
  return path + '?' + entries.map(([k, v]) => {
    if (!/^[a-zA-Z0-9_.]{1,64}$/.test(k) || /key|token|session|auth|callback/i.test(k) ||
        !['number', 'string', 'boolean'].includes(typeof v) || String(v).length > 500) throw Error('invalid_request');
    return k + '=' + encodeURIComponent(String(v));
  }).join('&');
}

type Row = Record<string, unknown>;
const norm = (v: unknown) => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

export async function lookup(query: unknown, get: (path: string, params?: Row) => Promise<Row>) {
  if (!query || typeof query !== 'object' || JSON.stringify(query).length > 4096) throw Error('invalid_request');
  const q = query as Row;
  if (q.type !== 'movie' && q.type !== 'series') throw Error('invalid_request');
  const kind = q.type === 'movie' ? 'movie' : 'tv';
  const ids = (q.ids ?? {}) as Row;
  const language = 'es-MX';
  let id = String(ids.tmdb ?? '');
  if (!id && ids.imdb) {
    if (!/^tt\d{5,12}$/.test(String(ids.imdb))) throw Error('invalid_request');
    const found = await get('/find/' + ids.imdb, { external_source: 'imdb_id' });
    const matches = found[kind + '_results'];
    if (!Array.isArray(matches) || matches.length !== 1) return null;
    id = String(matches[0].id);
  } else if (!id) {
    if (typeof q.title !== 'string' || !norm(q.title) || q.title.length > 200 ||
        (q.year != null && !/^(18[7-9]\d|19\d\d|20\d\d|2100)$/.test(String(q.year)))) throw Error('invalid_request');
    const found = await get('/search/' + kind, { language, query: q.title });
    if (!Array.isArray(found.results)) return null;
    const matches = found.results.filter((r: Row) =>
      [r.title, r.original_title, r.name, r.original_name].some(t => norm(t) === norm(q.title)) &&
      (q.year == null || String(r.release_date ?? r.first_air_date).slice(0, 4) === String(q.year)));
    if (matches.length !== 1) return null;
    id = String(matches[0].id);
  }
  if (!/^[1-9]\d{0,9}$/.test(id) || Number(id) > 2147483647) throw Error('invalid_request');
  const row = await get('/' + kind + '/' + id, { language, append_to_response: 'external_ids' });
  const ext = (row.external_ids ?? {}) as Row;
  return { ids: { tmdb: Number(id), imdb: row.imdb_id ?? ext.imdb_id, tvdb: ext.tvdb_id },
    title: row.title ?? row.name, originalTitle: row.original_title ?? row.original_name,
    year: String(row.release_date ?? row.first_air_date ?? '').slice(0, 4) || undefined,
    overview: row.overview, genres: Array.isArray(row.genres) ? row.genres.slice(0, 5).map(g => g.name) : [],
    poster: row.poster_path, backdrop: row.backdrop_path, sources: ['tmdb'] };
}

// Una cola por caja. Los títulos de una portada pueden llegar todos a la vez.
// Comparte únicamente solicitudes simultáneas, nunca respuestas entre plugins.
export class MetadataQueue {
  private active = 0;
  private waiting: (() => void)[] = [];
  private pending = new Map<string, Promise<unknown>>();

  run(key: string, work: () => Promise<unknown>): Promise<unknown> {
    const previous = this.pending.get(key);
    if (previous) return previous;
    if (this.waiting.length >= 40) return Promise.reject(Error('rate_limited'));
    const slot = new Promise<void>(resolve => {
      if (this.active < 4) {
        this.active++;
        resolve();
      } else this.waiting.push(resolve);
    });
    const result = slot.then(work).finally(() => {
      this.pending.delete(key);
      const next = this.waiting.shift();
      if (next) next();
      else this.active--;
    });
    this.pending.set(key, result);
    return result;
  }
}
