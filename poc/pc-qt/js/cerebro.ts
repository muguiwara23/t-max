// El cerebro de T-Max (packages/core, sin cambios) corriendo dentro del motor de JavaScript de Qt, en su propio hilo.
// Qt le presta la red (nativo.pedir) y recibe los canales por tandas (nativo.canales).
import { chooseFormat, M3uParser, m3uKind, matchEpg, splitM3u, XtreamClient, type M3uMovie, type M3uShow, type HttpClient, type HttpResponse, type M3uEntry } from '../../../packages/core/src/index.ts';

interface Nativo {
  /** `porPedazos`: el cuerpo llega en trozos a `onPedazo` y al final `onFin` recibe un texto vacío. */
  pedir(url: string, headers: Record<string, string>, timeoutMs: number, porPedazos: boolean, onPedazo: (t: string) => void, onFin: (status: number, body: string, error: string) => void): void;
  canales(json: string): void;
  /** Categorías de "m" (películas) o "s" (series); después, sus títulos por tandas; al final vodListo. */
  categorias(tipo: string, json: string): void;
  titulos(tipo: string, json: string): void;
  vodListo(error: string): void;
  ficha(json: string): void;
  /** `guia`: dirección de la guía de esta lista (vacía si no trae). */
  listo(error: string, guia: string): void;
}
declare const nativo: Nativo;

export interface Fuente { tipo: 'm3u' | 'xtream'; url: string; usuario?: string; clave?: string }

const http: HttpClient = {
  get: (r) => new Promise<HttpResponse>((ok, mal) => {
    nativo.pedir(r.url, r.headers ?? {}, r.timeoutMs ?? 30000, false, () => {}, (status, body, error) => {
      if (error) mal(new Error(error));
      else ok({ status, headers: {}, text: () => Promise.resolve(body) });
    });
  }),
};

/** [nombre, grupo, número, dirección, logo] */
type Fila = [string, string, number, string, string];
let tanda: Fila[] = [];
const soltar = () => { if (tanda.length) nativo.canales(JSON.stringify(tanda)); tanda = []; };
/** Para emparejar con la guía, en el mismo orden en que se mandan los canales. */
let paraGuia: { key: string; epgId: string | null; name: string }[] = [];
const poner = (f: Fila, epgId: string | null) => {
  paraGuia.push({ key: String(paraGuia.length), epgId, name: f[0] });
  tanda.push(f); if (tanda.length >= 1000) soltar(); };

/** Las películas y series que venían dentro de una lista M3U, por su id. */
let peliculasM3u = new Map<string, M3uMovie>();
let seriesM3u = new Map<string, M3uShow>();
let xtream: XtreamClient | null = null;

async function cargarM3u(url: string): Promise<string> {
  let n = 0;
  const vod: M3uEntry[] = [];
  const p = new M3uParser({ onEntry: (e: M3uEntry) => m3uKind(e) !== 'live' ? void vod.push(e) : poner([e.name, e.attributes['group-title'] || 'Sin grupo', Number(e.attributes['tvg-chno']) || ++n, e.url, e.attributes['tvg-logo'] ?? ''], e.attributes['tvg-id'] || null) });
  await new Promise<void>((ok, mal) => nativo.pedir(url, {}, 90000, true, (t) => p.feed(t), (status, _b, error) => {
    if (error) mal(new Error(error));
    else if (status >= 400) mal(new Error(`El servidor respondió ${status}.`));
    else ok();
  }));
  const cabeza = p.end().header;
  const { movies, shows } = splitM3u(vod);
  peliculasM3u = new Map(movies.map((m) => [m.id, m] as const));
  seriesM3u = new Map(shows.map((s) => [s.id, s] as const));
  // Puede traer varias separadas por comas: se usa la primera.
  return (cabeza['url-tvg'] || cabeza['x-tvg-url'] || '').split(',')[0]!.trim();
}

async function cargarXtream(f: Fuente): Promise<string> {
  const c = xtream = new XtreamClient(http, { server: f.url, username: f.usuario ?? '', password: f.clave ?? '' });
  const cuenta = await c.login();
  const formato = chooseFormat('auto', cuenta, { ts: true, hls: true }) ?? 'ts';
  const grupos = new Map((await c.liveCategories()).map((g) => [g.id, g.name] as const));
  let n = 0;
  for (const ch of await c.liveStreams()) {
    poner([ch.name, grupos.get(ch.categoryId ?? '') ?? 'Sin grupo', ch.number ?? ++n, c.liveUrl(ch.sourceChannelId, formato), ch.logo ?? ''], ch.epgChannelId);
  }
  return c.xmltvUrl();
}

(globalThis as unknown as { cargar: (json: string) => void }).cargar = (json) => {
  const f = JSON.parse(json) as Fuente;
  tanda = [];
  paraGuia = [];
  xtream = null;
  peliculasM3u = new Map();
  seriesM3u = new Map();
  (f.tipo === 'xtream' ? cargarXtream(f) : cargarM3u(f.url)).then(
    (guia) => { soltar(); nativo.listo('', guia); },
    (e: unknown) => nativo.listo((e instanceof Error ? e.message : String(e)).replace(/^[A-Z_]+: /, ''), ''),
  );
};

// ---------- Películas y series ----------
/** Lo que se manda de cada título: [id, título, póster, ext, categoría, año, calificación, agregado]. */
type FilaVod = [string, string, string, string, number, number, number, number];

function mandarVod(tipo: 'm' | 's', categorias: { id: string; name: string }[], titulos: { id: string; titulo: string; poster: string | null; ext: string | null; categoria: string | null; anio: number | null; calificacion: string | null; agregado: number | null }[]): void {
  const lugar = new Map(categorias.map((c, i) => [c.id, i] as const));
  const nombres = categorias.map((c) => c.name);
  let sin = -1;
  const vistos = new Set<string>();
  const filas: FilaVod[] = [];
  for (const t of titulos) {
    if (vistos.has(t.id)) continue;
    vistos.add(t.id);
    let c = lugar.get(t.categoria ?? '') ?? -1;
    if (c < 0) c = sin < 0 ? (sin = nombres.push('Sin categoría') - 1) : sin;
    const nota = Number.parseFloat((t.calificacion ?? '').replace(',', '.'));
    filas.push([t.id, t.titulo, t.poster ?? '', t.ext ?? '', c, t.anio ?? 0, nota > 0 ? nota : 0, t.agregado ?? 0]);
  }
  nativo.categorias(tipo, JSON.stringify(nombres));
  for (let i = 0; i < filas.length; i += 2000) nativo.titulos(tipo, JSON.stringify(filas.slice(i, i + 2000)));
}

function vodDeM3u(): void {
  const cats = (l: { group: string | null }[]) => [...new Set(l.map((x) => x.group ?? ''))].filter((g) => g).map((g) => ({ id: g, name: g }));
  const pelis = [...peliculasM3u.values()], series = [...seriesM3u.values()];
  mandarVod('m', cats(pelis), pelis.map((m) => ({ id: m.id, titulo: m.title, poster: m.poster, ext: null, categoria: m.group, anio: m.year, calificacion: null, agregado: null })));
  mandarVod('s', cats(series), series.map((s) => ({ id: s.id, titulo: s.title, poster: s.poster, ext: null, categoria: s.group, anio: null, calificacion: null, agregado: null })));
}

async function vodDeXtream(c: XtreamClient): Promise<string> {
  const fallas: string[] = [];
  // Si el proveedor falla en una de las dos, la otra se muestra igual.
  try {
    const cats = await c.vodCategories();
    mandarVod('m', cats, (await c.vodStreams()).map((m) => ({ id: m.sourceItemId, titulo: m.title, poster: m.poster, ext: m.containerExtension, categoria: m.categoryId, anio: m.year, calificacion: m.rating, agregado: m.added ?? null })));
  } catch (e) { fallas.push(`Películas: ${porque(e)}`); }
  try {
    const cats = await c.seriesCategories();
    mandarVod('s', cats, (await c.series()).map((s) => ({ id: s.sourceItemId, titulo: s.title, poster: s.poster, ext: null, categoria: s.categoryId, anio: s.year, calificacion: s.rating, agregado: s.added ?? null })));
  } catch (e) { fallas.push(`Series: ${porque(e)}`); }
  return fallas.join(' · ');
}

const porque = (e: unknown) => (e instanceof Error ? e.message : String(e)).replace(/^[A-Z_]+: /, '');

(globalThis as unknown as { cargarVod: () => void }).cargarVod = () => {
  if (!xtream) { vodDeM3u(); nativo.vodListo(''); return; }
  vodDeXtream(xtream).then((error) => nativo.vodListo(error), (e: unknown) => nativo.vodListo(porque(e)));
};

/** La ficha de una película ("m") o serie ("s"), con las direcciones para reproducir. */
async function ficha(tipo: string, id: string, ext: string): Promise<object> {
  if (tipo === 'm') {
    const local = peliculasM3u.get(id);
    if (local) return { titulo: local.title, poster: local.poster, anio: local.year, direccion: local.url };
    if (!xtream) throw new Error('Esa película ya no está en tu lista.');
    const direccion = xtream.movieUrl(id, ext || null);
    // Muchos servidores no traen la ficha completa: con el nombre y la dirección ya se puede ver.
    const d = await xtream.vodInfo(id).catch(() => null);
    return d ? { titulo: d.title, poster: d.poster, fondo: d.backdrop, sinopsis: d.synopsis, duracion: d.durationSec, generos: d.genres, reparto: d.cast, director: d.director, anio: d.year, calificacion: d.rating,
      direccion: d.containerExtension ? xtream.movieUrl(id, d.containerExtension) : direccion } : { direccion };
  }
  const local = seriesM3u.get(id);
  if (local) return { titulo: local.title, poster: local.poster, episodios: local.episodes.map((e) => ({ id: e.id, temporada: e.season, episodio: e.episode, titulo: e.title, direccion: e.url })) };
  if (!xtream) throw new Error('Esa serie ya no está en tu lista.');
  const c = xtream, d = await c.seriesInfo(id);
  return { titulo: d.summary.title, poster: d.summary.poster, sinopsis: d.summary.synopsis, generos: d.summary.genres, anio: d.summary.year, calificacion: d.summary.rating,
    episodios: d.episodes.map((e) => ({ id: e.sourceItemId, temporada: e.season, episodio: e.episode, titulo: e.title, duracion: e.durationSec, sinopsis: e.synopsis, direccion: c.episodeUrl(e.sourceItemId, e.containerExtension) })) };
}
(globalThis as unknown as { ficha: (tipo: string, id: string, ext: string) => void }).ficha = (tipo, id, ext) => {
  ficha(tipo, id, ext).then((f) => nativo.ficha(JSON.stringify({ tipo, id, ...f })), (e: unknown) => nativo.ficha(JSON.stringify({ tipo, id, error: porque(e) })));
};

/** Canales de la guía [{id, nombres}] → para cada canal de la lista, cuál le toca (−1 = ninguno). */
(globalThis as unknown as { emparejar: (json: string) => string }).emparejar = (json) => {
  const guia = (JSON.parse(json) as [string, string[]][]).map(([id, displayNames]) => ({ id, displayNames }));
  const lugar = new Map(guia.map((g, i) => [g.id, i] as const));
  const r = matchEpg(paraGuia, guia);
  return JSON.stringify(paraGuia.map((c) => lugar.get(r.get(c.key)?.epgChannelId ?? '') ?? -1));
};
