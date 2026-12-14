// T-MaxPro: acomodar canales solos en 4 secciones (México, Latinoamérica, Deportes, Entretenimiento MX + Latam).
// Lee el país y si es deporte en el nombre del canal (y si no, en el nombre del grupo), en cualquier idioma, limpia el
// nombre ("US | ESPN HD" → "ESPN", calidad aparte) y junta duplicados (se queda la mejor calidad).
// Código propio. La idea de leer etiquetas de país en varios formatos y de tomar el país del grupo cuando el nombre no
// lo trae viene de Lineuparr (github.com/PiratesIRC/Dispatcharr-Lineuparr-Plugin, MIT); no se copió su código.
// Puro: sin base de datos ni red (se prueba en Node).

export type Country = 'MX' | 'LATAM' | 'US' | 'ES' | 'UK' | 'OTHER';
export type SectionId = 'mx' | 'latam' | 'sports' | 'ent';

export const SECTIONS: { id: SectionId; name: string }[] = [
  { id: 'mx', name: 'México' },
  { id: 'latam', name: 'Latinoamérica' },
  { id: 'sports', name: 'Deportes' },
  { id: 'ent', name: 'Entretenimiento' },
];

export interface Classified {
  country: Country | null;
  sports: boolean;
  /** Nombre limpio para mostrar. */
  clean: string;
  /** 0 = sin dato/SD, 1 = HD, 2 = FHD, 3 = 4K/UHD. */
  quality: number;
}

/** Quita acentos y pasa a mayúsculas (para comparar). */
export function fold(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();
}

// ---- Países: palabras (se buscan como palabra completa) ----
const WORDS: [Country, string[]][] = [
  ['MX', ['MEXICO', 'MEXICAN', 'MEXICANO', 'MEXICANA', 'MEXICANOS', 'MEXICAINE', 'MEXIQUE', 'MEXIKO', 'MESSICO', 'MEX', 'MX']],
  ['LATAM', [
    'LATINO', 'LATINOS', 'LATINA', 'LATINAS', 'LATIN', 'LATAM', 'LAT', 'LATINOAMERICA', 'LATINAMERICA', 'LATIN AMERICA',
    'LATINO AMERICA', 'AMERICA LATINA', 'HISPANOAMERICA', 'SUDAMERICA', 'CENTROAMERICA',
    'ARGENTINA', 'COLOMBIA', 'CHILE', 'PERU', 'VENEZUELA', 'ECUADOR', 'URUGUAY', 'PARAGUAY', 'BOLIVIA', 'GUATEMALA',
    'HONDURAS', 'EL SALVADOR', 'NICARAGUA', 'COSTA RICA', 'PANAMA', 'DOMINICANA', 'REPUBLICA DOMINICANA', 'PUERTO RICO', 'CUBA',
  ]],
  ['US', ['USA', 'EEUU', 'EE UU', 'UNITED STATES', 'ESTADOS UNIDOS', 'ETATS UNIS']],
  ['ES', ['SPAIN', 'ESPANA', 'ESPAGNE', 'SPANIEN', 'SPAGNA', 'ESP']],
  ['UK', ['UK', 'GB', 'GBR', 'UNITED KINGDOM', 'REINO UNIDO', 'GREAT BRITAIN', 'BRITAIN', 'ENGLAND']],
  ['OTHER', ['FRANCE', 'FRANCIA', 'GERMANY', 'ALEMANIA', 'DEUTSCHLAND', 'ITALIA', 'ITALY', 'PORTUGAL', 'BRASIL', 'BRAZIL', 'CANADA', 'INDIA', 'ARABIC', 'ARAB', 'TURKEY', 'TURKIYE']],
];

// ---- Códigos cortos: solo cuentan como ETIQUETA (al inicio con separador "US |", "MX:", "[ES]", "(UK)"…) ----
const CODES: Record<string, Country> = {
  MX: 'MX', MEX: 'MX',
  LAT: 'LATAM', LATAM: 'LATAM', LATIN: 'LATAM', LATINO: 'LATAM',
  AR: 'LATAM', ARG: 'LATAM', CO: 'LATAM', COL: 'LATAM', CL: 'LATAM', CHI: 'LATAM', PE: 'LATAM', PER: 'LATAM', VE: 'LATAM', VEN: 'LATAM',
  EC: 'LATAM', ECU: 'LATAM', UY: 'LATAM', PY: 'LATAM', BO: 'LATAM', GT: 'LATAM', HN: 'LATAM', SV: 'LATAM', NI: 'LATAM', CR: 'LATAM',
  PA: 'LATAM', DO: 'LATAM', RD: 'LATAM', PR: 'LATAM', CU: 'LATAM',
  US: 'US', USA: 'US',
  ES: 'ES', ESP: 'ES', SPA: 'ES',
  UK: 'UK', GB: 'UK', GBR: 'UK',
  FR: 'OTHER', DE: 'OTHER', IT: 'OTHER', PT: 'OTHER', BR: 'OTHER', CA: 'OTHER', IN: 'OTHER', AU: 'OTHER', NL: 'OTHER', TR: 'OTHER', AL: 'OTHER',
};
// Estados de EE. UU. que no chocan con códigos de países latinos (p. ej. "NY | New York | CW").
// (Sin LA, MI, AL…: "La Red", "Mi Canal", "Al Jazeera" no son de EE. UU.)
const US_STATES = new Set(['NY', 'TX', 'FL', 'IL', 'OH', 'GA', 'NC', 'NJ', 'VA', 'WA', 'AZ', 'MA', 'TN', 'MD', 'MO', 'WI', 'MN', 'SC', 'KY', 'OK', 'CT', 'UT', 'NV', 'IA', 'KS', 'MS', 'NM', 'NE', 'WV', 'ID', 'HI', 'NH', 'RI', 'MT', 'SD', 'ND', 'AK', 'VT', 'WY', 'DC']);
// Códigos que cuentan aunque vayan solo con un espacio ("USA ACC Network", "ES AXN"), y SOLO si van en mayúsculas.
const BARE = new Set(['MX', 'MEX', 'LAT', 'LATAM', 'US', 'USA', 'ES', 'ESP', 'UK', 'GB', 'ARG', 'COL', 'CHI', 'PER', 'VEN', 'ECU']);
// Nombres de canal que empiezan con un código pero son el nombre completo.
const KEEP_NAMES = new Set(['USA NETWORK', 'USA TODAY', 'UK TV', 'UKTV']);

// ---- Deportes ----
const SPORT_WORDS = [
  'SPORT', 'SPORTS', 'DEPORTE', 'DEPORTES', 'DEPORTIVO', 'DEPORTIVA', 'ESPN', 'ESPN2', 'ESPNU', 'ESPNEWS', 'FOX SPORTS', 'FOXSPORTS', 'FS1', 'FS2',
  'TUDN', 'TDN', 'BEIN', 'DAZN', 'SKY SPORTS', 'TNT SPORTS', 'CLARO SPORTS', 'AFIZZIONADOS', 'GOLTV', 'GOL TV', 'GOL', 'WIN SPORTS', 'TYC',
  'DIRECTV SPORTS', 'DSPORTS', 'NBA', 'NFL', 'MLB', 'NHL', 'UFC', 'WWE', 'F1', 'FORMULA 1', 'NASCAR', 'GOLF', 'TENNIS', 'TENIS',
  'SPORTSNET', 'SEC NETWORK', 'SECN', 'ACC NETWORK', 'ACCN', 'BIG TEN', 'BTN', 'PAC 12', 'LALIGA', 'LA LIGA', 'LIGA MX', 'EUROSPORT',
  'PREMIER LEAGUE', 'BALLY SPORTS', 'FANDUEL', 'ALTITUDE', 'MARQUEE', 'MSG', 'YES NETWORK', 'FUTBOL', 'SOCCER', 'BOXING', 'RACING',
  'CBS SPORTS', 'NBC SPORTS', 'TSN', 'TELEMUNDO DEPORTES', 'UNIVISION DEPORTES', 'MOVISTAR DEPORTES', 'M+ DEPORTES',
  'TNT SPORT', 'CANAL DEL FUTBOL', 'CDF', 'LIGA 1', 'TELEMUNDO SPORTS', 'BUNDESLIGA', 'SERIE A', 'CHAMPIONS', 'COPA',
];

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const wordRe = (words: string[]) => new RegExp(`(^|[^A-Z0-9])(${words.map(escape).sort((a, b) => b.length - a.length).join('|')})(?=$|[^A-Z0-9])`);
const COUNTRY_RES: [Country, RegExp][] = WORDS.map(([c, w]) => [c, wordRe(w)]);
const SPORT_RE = wordRe(SPORT_WORDS);

/** Sin acentos pero conservando mayúsculas/minúsculas. */
const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');

function codeCountry(code: string): Country | null {
  const c = code.toUpperCase();
  if (CODES[c]) return CODES[c]!;
  if (US_STATES.has(c)) return 'US';
  return null;
}

/** País según una etiqueta ("US |", "MX:", "ES - ", "[ES]", "(UK)", "USA ESPN", "ESPN (MX)"). */
function tagCountry(raw: string): Country | null {
  const t = plain(raw).trim();
  const br = t.match(/^[[(]\s*([A-Za-z]{2,6})\s*[\])]/);
  if (br) return codeCountry(br[1]!);
  const sep = t.match(/^([A-Za-z]{2,6})\s*(?:[|:▎┃│¦»]|\s[-–]\s)/);
  if (sep) {
    const c = codeCountry(sep[1]!);
    if (c) return c;
  }
  const bare = t.match(/^([A-Z]{2,5})\s/);
  if (bare && BARE.has(bare[1]!)) return codeCountry(bare[1]!);
  const end = t.match(/[[(]\s*([A-Za-z]{2,6})\s*[\])]\s*$/);
  if (end) return codeCountry(end[1]!);
  return null;
}

/** País por palabra en cualquier lugar ("Mexico", "Latino", "Sports USA"…). */
function wordCountry(raw: string): Country | null {
  const f = fold(raw);
  for (const [c, re] of COUNTRY_RES) if (re.test(f)) return c;
  return null;
}

const QUALITY: [RegExp, number][] = [
  [/(^|[^A-Z0-9])(4K|UHD|2160P?)(?=$|[^A-Z0-9])/, 3],
  [/(^|[^A-Z0-9])(FHD|FULL ?HD|1080[PI]?)(?=$|[^A-Z0-9])/, 2],
  [/(^|[^A-Z0-9])(HD|720P?)(?=$|[^A-Z0-9])/, 1],
];

/** Limpia el nombre: quita etiquetas de país/ciudad, marcas como "(D)" y la calidad. */
export function cleanName(name: string): { clean: string; quality: number } {
  let s = name.replace(/\s+/g, ' ').trim();
  const f0 = fold(s);
  let quality = 0;
  for (const [re, q] of QUALITY) if (re.test(f0)) { quality = q; break; }
  if (KEEP_NAMES.has(f0)) return { clean: s, quality };

  // "NY | New York | CW WPIX" → "CW WPIX" ; "US | ESPN HD" → "ESPN HD"
  const parts = s.split(/\s*[|▎┃│¦»]\s*/).filter(Boolean);
  if (parts.length > 1) s = parts[parts.length - 1]!;
  // "MX: Canal 5", "ES - AXN"
  s = s.replace(/^\s*([A-Za-z]{2,6})\s*(?::|\s[-–])\s+/, (m, c: string) => (codeCountry(c) ? '' : m));
  // "USA ACC Network", "ES AXN" (solo códigos en mayúsculas)
  if (!KEEP_NAMES.has(fold(s))) s = s.replace(/^([A-Z]{2,5})\s+(?=\S)/, (m, c: string) => (BARE.has(c) ? '' : m));
  // Etiquetas entre paréntesis o corchetes: "(D)", "[MX]", "(US)", "(Backup)"
  s = s.replace(/\s*[[(][^\])]{0,10}[\])]\s*/g, ' ');
  // Calidad y códec sueltos
  s = s.replace(/(^|\s)(4K|UHD|2160P?|FHD|FULL ?HD|1080[PI]?|HD|720P?|SD|HEVC|H\.?265|H\.?264|60 ?FPS|50 ?FPS)(?=$|\s)/gi, ' ');
  s = s.replace(/\s+/g, ' ').replace(/^[\s|:\-–]+|[\s|:\-–]+$/g, '').trim();
  return { clean: s || name.trim(), quality };
}

/** Clasifica un canal. El país se toma del nombre; si no lo trae, del grupo; si tampoco, el de la lista. */
export function classify(name: string, group: string, defaultCountry: Country | null = null): Classified {
  const country = tagCountry(name) ?? wordCountry(name) ?? tagCountry(group) ?? wordCountry(group) ?? defaultCountry;
  const sports = SPORT_RE.test(fold(name)) || SPORT_RE.test(fold(group));
  const { clean, quality } = cleanName(name);
  return { country, sports, clean, quality };
}

/** En qué secciones va (puede ir en dos: un deporte mexicano va en México y en Deportes). */
export function sectionsFor(c: Pick<Classified, 'country' | 'sports'>): SectionId[] {
  const out: SectionId[] = [];
  if (c.country === 'MX') out.push('mx');
  if (c.country === 'LATAM') out.push('latam');
  if (c.sports && (c.country === 'US' || c.country === 'MX' || c.country === 'ES' || c.country === 'UK')) out.push('sports');
  if (!c.sports && (c.country === 'MX' || c.country === 'LATAM')) out.push('ent');
  return out;
}

export interface LineupInput {
  key: string;
  name: string;
  group: string;
  /** Posición de la lista entre las listas (la primera gana empates). */
  sourceOrder: number;
  defaultCountry?: Country | null;
}

export interface LineupEntry {
  key: string;
  clean: string;
  quality: number;
  country: Country;
  /** Otras señales del mismo canal (misma sección), de mejor a peor. */
  alts: string[];
}

const ORDER_SPORTS: Country[] = ['MX', 'US', 'ES', 'UK'];
const dedupKey = (clean: string) => fold(clean).replace(/[^A-Z0-9+]/g, '');

/** Arma las secciones: limpia, junta duplicados (mejor calidad primero) y ordena. */
export function buildLineup(rows: LineupInput[]): Map<SectionId, LineupEntry[]> {
  const buckets = new Map<SectionId, Map<string, (LineupEntry & { order: number })[]>>();
  for (const s of SECTIONS) buckets.set(s.id, new Map());
  for (const r of rows) {
    const c = classify(r.name, r.group, r.defaultCountry ?? null);
    if (!c.country) continue;
    for (const sec of sectionsFor(c)) {
      const b = buckets.get(sec)!;
      const k = dedupKey(c.clean);
      if (!k) continue;
      const list = b.get(k) ?? [];
      list.push({ key: r.key, clean: c.clean, quality: c.quality, country: c.country, alts: [], order: r.sourceOrder });
      b.set(k, list);
    }
  }
  const out = new Map<SectionId, LineupEntry[]>();
  for (const s of SECTIONS) {
    const entries: LineupEntry[] = [];
    for (const list of buckets.get(s.id)!.values()) {
      list.sort((a, b) => b.quality - a.quality || a.order - b.order);
      const best = list[0]!;
      entries.push({ key: best.key, clean: best.clean, quality: best.quality, country: best.country, alts: list.slice(1).map((x) => x.key) });
    }
    const byName = (a: LineupEntry, b: LineupEntry) => a.clean.localeCompare(b.clean, 'es', { numeric: true, sensitivity: 'base' });
    if (s.id === 'sports') {
      entries.sort((a, b) => ORDER_SPORTS.indexOf(a.country) - ORDER_SPORTS.indexOf(b.country) || byName(a, b));
    } else if (s.id === 'ent') {
      entries.sort((a, b) => (a.country === 'MX' ? 0 : 1) - (b.country === 'MX' ? 0 : 1) || byName(a, b));
    } else {
      entries.sort(byName);
    }
    out.set(s.id, entries);
  }
  return out;
}
