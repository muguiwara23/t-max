// Sin credenciales ni direcciones arbitrarias. La app añade su llave después de validar.
export function tmdbQuery(path: unknown, params: unknown = {}): string {
  if (typeof path !== 'string' || path.length > 256 ||
      !/^\/(discover|trending|search|movie|tv|find|genre|configuration|person|collection)(\/[a-zA-Z0-9_-]+)*$/.test(path) ||
      !params || typeof params !== 'object' || Array.isArray(params)) throw Error('invalid_request');
  const entries = Object.entries(params).sort(([a], [b]) => a.localeCompare(b));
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
  const language = q.lang === 'en' || q.lang === 'en-US' ? 'en-US' : 'es-MX';
  let id = String(ids.tmdb ?? '');
  if (!id && !ids.imdb && ids.tvdb != null) {
    if (!/^[1-9]\d{0,9}$/.test(String(ids.tvdb)) || Number(ids.tvdb) > 2147483647) throw Error('invalid_request');
    const found = await get('/find/' + ids.tvdb, { external_source: 'tvdb_id' });
    const matches = found[kind + '_results'];
    if (!Array.isArray(matches) || matches.length !== 1) return null;
    id = String(matches[0].id);
  } else if (!id && ids.imdb) {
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
  let row: Row;
  try {
    row = await get('/' + kind + '/' + id, { language, append_to_response: 'external_ids,credits' });
  } catch (error) {
    if (error instanceof Error && error.message === 'not_found') return null;
    throw error;
  }
  const credits = (row.credits ?? {}) as Row;
  const cast = Array.isArray(credits.cast) ? credits.cast.filter(p => typeof p?.name === 'string').slice(0, 20) : [];
  const crew = Array.isArray(credits.crew) ? credits.crew.filter(p => p?.job === 'Director' && typeof p.name === 'string') : [];
  const runtime = row.runtime ?? (Array.isArray(row.episode_run_time) ? row.episode_run_time[0] : undefined);
  const ext = (row.external_ids ?? {}) as Row;
  return { ids: { tmdb: Number(id), imdb: row.imdb_id ?? ext.imdb_id ?? ids.imdb, tvdb: ext.tvdb_id ?? ids.tvdb },
    title: row.title ?? row.name, originalTitle: row.original_title ?? row.original_name,
    year: String(row.release_date ?? row.first_air_date ?? '').slice(0, 4) || undefined,
    tagline: row.tagline || undefined, runtimeMinutes: typeof runtime === 'number' && runtime > 0 ? runtime : undefined,
    cast: cast.map(p => ({ name: p.name, character: p.character })), directors: crew.map(p => p.name),
    ratings: typeof row.vote_average === 'number' && row.vote_average > 0 ? [{ source: 'tmdb', value: row.vote_average }] : [],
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

// El usuario puede cambiar la llave sin reiniciar la caja. Las respuestas se
// separan por revisión de la configuración, no por el valor de la credencial.
export class MetadataCache {
  private rows = new Map<string, { until: number; value: Row | null; size: number }>();
  private size = 0;
  private requests = new Map<string, Promise<Row | null>>();
  private tokens = new Map<string, { at: number; left: number }>();

  async read(key: string, kind: 'meta' | 'tmdb', playback: boolean, load: () => Promise<Row | null>, now = Date.now()) {
    const old = this.rows.get(key);
    if (old && old.until > now) return old.value;
    const pending = this.requests.get(key);
    if (pending) return pending;
    const max = kind === 'meta' ? 30 : 40;
    const period = kind === 'meta' ? 60000 : 10000;
    const prior = this.tokens.get(kind);
    const available = prior ? Math.min(max, prior.left + Math.max(0, now - prior.at) * max / period) : max;
    // No dejar que la portada consuma las últimas dos consultas.
    if (available < (playback ? 1 : 3)) throw Error('rate_limited');
    this.tokens.set(kind, { at: now, left: available - 1 });
    const task = Promise.resolve().then(load).then(value => {
      const size = key.length + JSON.stringify(value).length;
      if (size > 1024 * 1024) return value;
      if (old) this.size -= old.size;
      this.rows.delete(key);
      const ttl = value == null ? 30000 : kind === 'meta' ? 1800000 : 600000;
      this.rows.set(key, { value, size, until: now + ttl });
      this.size += size;
      while (this.rows.size > 128 || this.size > 2097152) {
        const first = this.rows.keys().next().value;
        if (first === undefined) break;
        this.size -= this.rows.get(first)!.size;
        this.rows.delete(first);
      }
      return value;
    }).finally(() => this.requests.delete(key));
    this.requests.set(key, task);
    return task;
  }
}
