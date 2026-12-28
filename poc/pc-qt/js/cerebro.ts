// El cerebro de T-Max (packages/core, sin cambios) corriendo dentro del motor de JavaScript de Qt, en su propio hilo.
// Qt le presta la red (nativo.pedir) y recibe los canales por tandas (nativo.canales).
import { chooseFormat, M3uParser, m3uKind, matchEpg, splitM3u, StalkerClient, XtreamClient, type StalkerVodModule, type StalkerVodPage, type StalkerVodRef, type M3uMovie, type M3uShow, type HttpClient, type HttpResponse, type M3uEntry } from '../../../packages/core/src/index.ts';

interface Nativo {
  /** `porPedazos`: el cuerpo llega en trozos a `onPedazo` y al final `onFin` recibe un texto vacío. */
  pedir(url: string, headers: Record<string, string>, timeoutMs: number, porPedazos: boolean, onPedazo: (t: string) => void, onFin: (status: number, body: string, error: string) => void): void;
  canales(json: string): void;
  /** Categorías de "m" (películas) o "s" (series); después, sus títulos por tandas; al final vodListo. */
  categorias(tipo: string, json: string): void;
  titulos(tipo: string, json: string): void;
  vodListo(error: string): void;
  ficha(json: string): void;
  /** Una página del videoclub de un portal Stalker: {tipo, clave, n, titulos, mas, error}. */
  pagina(json: string): void;
  /** La dirección de verdad de algo que empieza con "tmax:" (los enlaces de un portal caducan). */
  enlace(clave: string, url: string, cabeceras: Record<string, string>, error: string): void;
  /** Guía corta de un canal: [[título, descripción, inicio, fin]]; `mal` si el portal no contestó. */
  corta(canal: number, json: string, mal: boolean): void;
  /** `guia`: dirección de la guía de esta lista (vacía si no trae). */
  listo(error: string, guia: string): void;
}
declare const nativo: Nativo;

export interface Fuente {
  tipo: 'm3u' | 'xtream' | 'stalker'; url: string; usuario?: string; clave?: string;
  /** Stalker: MAC y, si el portal los pide, los datos del decodificador. `zona` la pone Qt. */
  mac?: string; serie?: string; aparato1?: string; aparato2?: string; zona?: string;
  /** Guía XMLTV aparte (opcional). */
  guia?: string;
}

const http: HttpClient = {
  get: (r) => new Promise<HttpResponse>((ok, mal) => {
    nativo.pedir(r.url, r.headers ?? {}, r.timeoutMs ?? 30000, false, () => {}, (status, body, error) => {
      if (error) mal(new Error(error));
      else ok({ status, headers: {}, text: () => Promise.resolve(body) });
    });
  }),
};

/** [nombre, grupo, número, dirección, logo, clave] · la clave identifica al canal en Favoritos (sin direcciones ni contraseñas). */
type Fila = [string, string, number, string, string, string];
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
let portal: StalkerClient | null = null;

async function cargarM3u(url: string): Promise<string> {
  let n = 0;
  const vod: M3uEntry[] = [];
  const veces = new Map<string, number>(); // dos canales con el mismo nombre: el segundo lleva "#2"
  const p = new M3uParser({ onEntry: (e: M3uEntry) => {
    if (m3uKind(e) !== 'live') return void vod.push(e);
    const quien = `m:${e.attributes['tvg-id'] ?? ''}|${e.name}`, v = (veces.get(quien) ?? 0) + 1;
    veces.set(quien, v);
    poner([e.name, e.attributes['group-title'] || 'Sin grupo', Number(e.attributes['tvg-chno']) || ++n, e.url, e.attributes['tvg-logo'] ?? '', v > 1 ? `${quien}#${v}` : quien], e.attributes['tvg-id'] || null);
  } });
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
    poner([ch.name, grupos.get(ch.categoryId ?? '') ?? 'Sin grupo', ch.number ?? ++n, c.liveUrl(ch.sourceChannelId, formato), ch.logo ?? '', `x:${ch.sourceChannelId}`], ch.epgChannelId);
  }
  return c.xmltvUrl();
}

// ---------- Portales Stalker ----------
// Mismo cliente de iPad y TV (packages/core/src/stalker.ts). Aquí las direcciones son claves ("tmax:c:<canal>" o
// "tmax:v:<película>") y el enlace de verdad se pide justo antes de reproducir, porque caduca.
let canalesPortal = new Map<string, { cmd: string; fijo?: string }>();
let idsPortal: string[] = [];
let categoriasPortal: Record<'m' | 's', string[]> = { m: [], s: [] };
let titulosPortal = new Map<string, StalkerVodPage['items'][number]>();
let ultimoLatido = 0;

async function cargarStalker(f: Fuente): Promise<string> {
  const c = portal = new StalkerClient(http, { portalUrl: f.url, mac: f.mac ?? '', timezone: f.zona || 'UTC', serialNumber: f.serie, deviceId1: f.aparato1, deviceId2: f.aparato2, login: f.usuario, password: f.clave });
  const grupos = new Map((await c.genres()).map((g) => [g.id, g.name] as const));
  let n = 0;
  for (const ch of await c.channels()) {
    n++;
    canalesPortal.set(ch.sourceChannelId, { cmd: ch.stalkerCmd ?? '', fijo: ch.stalkerStaticUrl });
    idsPortal.push(ch.sourceChannelId);
    poner([ch.name, grupos.get(ch.categoryId ?? '') ?? 'Sin grupo', ch.number ?? n, `tmax:c:${ch.sourceChannelId}`, ch.logo ?? '', `s:${ch.sourceChannelId}`], ch.epgChannelId);
  }
  return f.guia ?? '';
}

/** `intento` 0 = la primera vez. A partir del tercero se inicia sesión de nuevo en el portal. */
async function enlace(clave: string, intento: number): Promise<{ url: string; headers: Record<string, string> }> {
  const c = portal;
  if (!c) throw new Error('Esa lista ya no está abierta.');
  if (intento >= 3) c.resetToken();
  if (clave.startsWith('tmax:v:')) return c.vodLink(JSON.parse(decodeURIComponent(clave.slice(7))) as StalkerVodRef);
  const ch = canalesPortal.get(clave.slice(7));
  if (!ch) throw new Error('Ese canal ya no está en el portal.');
  if (ch.fijo && intento === 0) return { url: ch.fijo, headers: c.playbackHeaders(ch.fijo) };
  return c.createLink(ch.cmd);
}
(globalThis as unknown as { enlace: (clave: string, intento: number) => void }).enlace = (clave, intento) => {
  enlace(clave, intento).then((l) => nativo.enlace(clave, l.url, l.headers, ''), (e: unknown) => nativo.enlace(clave, '', {}, porque(e)));
};

/** Señal de vida, como un decodificador de verdad. Qt llama cada 15 s mientras se ve algo del portal. */
(globalThis as unknown as { latido: () => void }).latido = () => {
  if (!portal || Date.now() - ultimoLatido < portal.watchdogSeconds * 900) return;
  ultimoLatido = Date.now();
  portal.watchdog(true).catch(() => {});
};

(globalThis as unknown as { corta: (canal: number) => void }).corta = (canal) => {
  const id = idsPortal[canal];
  if (!portal || id === undefined) return nativo.corta(canal, '[]', false);
  portal.shortEpg(id, 12).then((l) => nativo.corta(canal, JSON.stringify(l.map((p) => [p.title, p.description ?? '', p.start, p.end])), false), () => nativo.corta(canal, '[]', true));
};

/** Lo que se guarda junto al título para poder pedirlo después. El comando solo si no es una dirección (podría traer la contraseña). */
interface RefPortal { m: StalkerVodModule; c?: string; f?: boolean; t: string }

function filasPortal(modulo: StalkerVodModule, p: StalkerVodPage): FilaVod[] {
  return p.items.map((x) => {
    titulosPortal.set(`${modulo}:${x.id}`, x);
    const ref: RefPortal = { m: modulo, t: x.name, ...(x.cmd && !x.cmd.includes('://') ? { c: x.cmd } : {}), ...(x.hasFiles ? { f: true } : {}) };
    const nota = Number.parseFloat((x.rating ?? '').replace(',', '.'));
    return [x.id, x.name, x.poster ?? '', JSON.stringify(ref), modulo === 'series' || x.isSeries ? -2 : -1, x.year ?? 0, nota > 0 ? nota : 0, 0];
  });
}

/** `clave`: "r" (lo más nuevo), "c:<n>" (una categoría) o "b:<texto>" (buscar). */
async function pagina(tipo: 'm' | 's', clave: string, n: number): Promise<{ titulos: FilaVod[]; mas: boolean }> {
  const c = portal;
  if (!c) return { titulos: [], mas: false };
  const modulo: StalkerVodModule = tipo === 's' ? 'series' : 'vod';
  if (clave.startsWith('b:')) {
    const texto = clave.slice(2);
    const r = await c.vodSearch(modulo, texto, n).catch((e: unknown) => { if (tipo === 'm') throw e; return { items: [], total: 0, perPage: 14 } as StalkerVodPage; });
    const titulos = filasPortal(modulo, r);
    // Hay portales que guardan las series dentro de Películas.
    if (tipo === 's' && n === 1) titulos.push(...filasPortal('vod', await c.vodSearch('vod', texto)).filter((f) => f[4] === -2));
    return { titulos, mas: r.items.length > 0 && n * r.perPage < r.total };
  }
  const cat = clave === 'r' ? '*' : categoriasPortal[tipo][Number(clave.slice(2))];
  if (cat === undefined) return { titulos: [], mas: false };
  const r = await c.vodPage(modulo, cat, n);
  return { titulos: filasPortal(modulo, r), mas: r.items.length > 0 && n * r.perPage < r.total };
}
(globalThis as unknown as { pagina: (tipo: 'm' | 's', clave: string, n: number) => void }).pagina = (tipo, clave, n) => {
  pagina(tipo, clave, n).then((r) => nativo.pagina(JSON.stringify({ tipo, clave, n, ...r })), (e: unknown) => nativo.pagina(JSON.stringify({ tipo, clave, n, titulos: [], mas: false, error: porque(e) })));
};

async function vodDeStalker(c: StalkerClient): Promise<string> {
  const fallas: string[] = [];
  for (const [tipo, modulo, nombre] of [['m', 'vod', 'Películas'], ['s', 'series', 'Series']] as const) {
    try {
      const cats = await c.vodCategories(modulo);
      categoriasPortal[tipo] = cats.map((x) => x.id);
      nativo.categorias(tipo, JSON.stringify(cats.map((x) => x.name)));
    } catch (e) { if (tipo === 'm') fallas.push(`${nombre}: ${porque(e)}`); } // muchos portales no tienen el módulo de series
  }
  return fallas.join(' · ');
}

async function fichaDeStalker(c: StalkerClient, tipo: string, id: string, ext: string): Promise<object> {
  const ref: RefPortal = ext ? JSON.parse(ext) as RefPortal : { m: tipo === 's' ? 'series' : 'vod', t: '' };
  // Desde "Mi lista" o "Continuar viendo" puede no haberse leído en esta sesión: se busca por su nombre.
  if (!titulosPortal.has(`${ref.m}:${id}`) && ref.t) await c.vodSearch(ref.m, ref.t).then((p) => filasPortal(ref.m, p)).catch(() => {});
  const x = titulosPortal.get(`${ref.m}:${id}`);
  const cmd = x?.cmd || ref.c || '';
  const comun = x ? { sinopsis: x.description, director: x.director, reparto: (x.actors ?? '').split(/,\s*/).filter((a) => a), anio: x.year, calificacion: x.rating, duracion: x.durationMin ? x.durationMin * 60 : null } : {};
  const dir = (r: StalkerVodRef) => `tmax:v:${encodeURIComponent(JSON.stringify(r))}`;
  if (tipo === 'm') return { ...comun, direccion: dir({ movieId: id, cmd, hasFiles: x?.hasFiles ?? ref.f }) };
  const episodios: object[] = [];
  for (const t of await c.vodSeasons(ref.m, id)) {
    for (const e of t.episodes) {
      episodios.push({ id: `${id}:${t.number}:${e.number}`, temporada: t.number, episodio: e.number, titulo: e.name ?? '',
        direccion: dir({ movieId: id, cmd: e.cmd ?? t.cmd, seasonId: t.id, episodeId: e.id, ...(e.id ? {} : { series: e.number }) }) });
    }
  }
  if (!episodios.length) throw new Error('El portal no mandó los episodios de esta serie.');
  return { ...comun, duracion: null, episodios };
}

(globalThis as unknown as { cargar: (json: string) => void }).cargar = (json) => {
  const f = JSON.parse(json) as Fuente;
  tanda = [];
  paraGuia = [];
  xtream = null;
  portal = null;
  canalesPortal = new Map();
  idsPortal = [];
  categoriasPortal = { m: [], s: [] };
  titulosPortal = new Map();
  ultimoLatido = 0;
  peliculasM3u = new Map();
  seriesM3u = new Map();
  (f.tipo === 'xtream' ? cargarXtream(f) : f.tipo === 'stalker' ? cargarStalker(f) : cargarM3u(f.url)).then(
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
  if (portal) { vodDeStalker(portal).then((error) => nativo.vodListo(error), (e: unknown) => nativo.vodListo(porque(e))); return; }
  if (!xtream) { vodDeM3u(); nativo.vodListo(''); return; }
  vodDeXtream(xtream).then((error) => nativo.vodListo(error), (e: unknown) => nativo.vodListo(porque(e)));
};

/** La ficha de una película ("m") o serie ("s"), con las direcciones para reproducir. */
async function ficha(tipo: string, id: string, ext: string): Promise<object> {
  if (portal) return fichaDeStalker(portal, tipo, id, ext);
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
