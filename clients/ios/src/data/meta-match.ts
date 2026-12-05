// Partes de las fichas que no tocan la red ni la base (se prueban sin la app).

export interface MetaItem {
  imdb: string | null;
  tmdb: string | null;
  title: string;
  originalTitle: string | null;
  year: number | null;
  poster: string | null;
  backdrop: string | null;
  description: string | null;
  rating: number | null;
}

/** Dirección base de un complemento: acepta la del manifest.json o la base, con o sin "/" al final. */
export function addonBase(url: string): string {
  return url.trim().replace(/\/manifest\.json$/i, '').replace(/\/+$/, '');
}

// ---------- Cruce con el catálogo de la lista ----------
/** Título comparable: sin acentos, prefijos de idioma ("ES - "), año, calidad ni signos. */
export function normTitle(t: string): string {
  return t
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/^\s*[a-z]{2,3}\s*[-|:]\s+/, '')
    .replace(/\|[^|]*\|/g, ' ')
    .replace(/[([{][^)\]}]*[)\]}]/g, ' ')
    .replace(/\b(4k|uhd|fhd|hd|sd|1080p|720p|2160p|hdr|latino|lat|castellano|subtitulado|sub|dual|esp|multi)\b/g, ' ')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export interface CatalogRef {
  key: string;
  title: string;
  year: number | null;
  tmdb: string | null;
}

/**
 * De las tendencias, las que SÍ están en el catálogo (por id de TMDB o por título y año), en el orden
 * de la tendencia. Devuelve pares [clave del catálogo, ficha].
 */
export function matchTrending(metas: MetaItem[], catalog: CatalogRef[], max = 10): [string, MetaItem][] {
  const byTmdb = new Map<string, CatalogRef>();
  const byTitle = new Map<string, CatalogRef[]>();
  for (const c of catalog) {
    if (c.tmdb) byTmdb.set(c.tmdb, c);
    const n = normTitle(c.title);
    if (!n) continue;
    const l = byTitle.get(n);
    if (l) l.push(c);
    else byTitle.set(n, [c]);
  }
  const out: [string, MetaItem][] = [];
  const used = new Set<string>();
  for (const m of metas) {
    let hit = m.tmdb ? byTmdb.get(m.tmdb) : undefined;
    if (!hit) {
      for (const t of [m.title, m.originalTitle]) {
        if (!t) continue;
        const list = byTitle.get(normTitle(t)) ?? [];
        // El año ayuda a separar remakes; si una de las dos partes no lo tiene, basta el título.
        hit = list.find((c) => !c.year || !m.year || Math.abs(c.year - m.year) <= 1);
        if (hit) break;
      }
    }
    if (hit && !used.has(hit.key)) {
      used.add(hit.key);
      out.push([hit.key, m]);
      if (out.length >= max) break;
    }
  }
  return out;
}

