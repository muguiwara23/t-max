// El cerebro de T-Max para la PC. NO imita a las otras apps: usa su misma parte de datos (clients/ios/src/data, y las
// opciones por lista y el respaldo de la TV), sin cambiarla. Aquí solo se junta lo que cada pantalla necesita.
// Corre en el motor de JavaScript de Qt, en su propio hilo; js/piezas pone la base, la red y los relojes.
import './piezas/red.ts';
import type { ChannelItem } from '../../../clients/ios/src/data/queries.ts';
import * as Q from '../../../clients/ios/src/data/queries.ts';
import * as S from '../../../clients/ios/src/data/sources.ts';
import * as V from '../../../clients/ios/src/data/vod.ts';
import * as SV from '../../../clients/ios/src/data/stalkerVod.ts';
import * as P from '../../../clients/ios/src/data/profiles.ts';
import * as L from '../../../clients/ios/src/data/parental.ts';
import * as R from '../../../clients/ios/src/data/reminders.ts';
import * as D from '../../../clients/ios/src/data/diag.ts';
import * as F from '../../../clients/ios/src/data/fit.ts';
import * as LP from '../../../clients/tv/src/listPrefs.ts';
import { getDb, getSetting, setSetting } from '../../../clients/ios/src/data/db.ts';
import { refreshSource, setEpgReader, setEpgWindow } from '../../../clients/ios/src/data/sync.ts';
import { resolvePlayback, invalidatePlaybackCache } from '../../../clients/ios/src/data/playback.ts';
import { stalkerPlaying } from '../../../clients/ios/src/data/stalker-session.ts';
import { stalkerEpg, stalkerArchive } from '../../../clients/ios/src/data/stalkerEpg.ts';
import { canCatchup, catchupTarget, setCatchupOff } from '../../../clients/ios/src/data/catchup.ts';
import { getGlobalSubStyle, invalidatePrefs, setGlobalSubStyle, subPropsFor } from '../../../clients/ios/src/data/prefs.ts';
import { getLangs, getTolerant, invalidateLangs, mpvLangProps, mpvTolerant, setLangs, setTolerant } from '../../../clients/ios/src/data/playerPrefs.ts';
import { loadGroupSorts, groupSort, setGroupSort } from '../../../clients/ios/src/data/groupSort.ts';
import { sortChannels, type ChannelSort } from '../../../clients/ios/src/data/channelSort.ts';
import { channelNum, getListView, setDefaultSort, setNumbering, type Numbering } from '../../../clients/ios/src/data/listView.ts';
import { saveFavoriteOrder } from '../../../clients/ios/src/data/favorites.ts';
import { buildBackup, parseBackup, restoreBackup } from '../../../clients/ios/src/data/backup.ts';
import { applyBackup as aplicarDeTv, buildBackup as respaldoTv } from '../../../clients/tv/src/backup.ts';
import { needsAutoRefresh, type SourceSettings, type SubStyle } from '../../../clients/ios/src/data/settings-model.ts';
import { episodeKey, orderEpisodes, type VodKind } from '../../../clients/ios/src/data/vod-mapping.ts';
import type { GroupSortMode, ProgrammeRow } from '../../../clients/ios/src/data/mapping.ts';
import { deriveStalkerDeviceIds, redact } from '../../../packages/core/src/index.ts';
import * as JF from '../../../clients/ios/src/data/jellyfin.ts';
import * as PL from '../../../clients/ios/src/data/plugins.ts';
import * as M from '../../../clients/ios/src/data/meta.ts';
import * as T from '../../../clients/ios/src/data/trakt.ts';
import { getSkipMode, setSkipMode, type SkipMode } from '../../../clients/ios/src/data/introdb.ts';
import * as X from './plugins.ts';
import * as G from './grabar.ts';
import * as E from './extras.ts';
import { encenderCajas } from './piezas/cajas.ts';
import { lectura } from './piezas/core.ts';
import { nativo } from './piezas/nativo.ts';

const porque = (e: unknown) => redact(e instanceof Error ? e.message : String(e)).replace(/^[A-Z_0-9]+: /, '');

// ---------- Guía: la baja y la lee C++ ----------
let leyendo = ''; // de qué lista es la guía que se está bajando
setEpgWindow(24, 72);
setEpgReader((url, headers, _pedazo, progreso) => new Promise((ok, mal) => {
  const o = lectura.opciones!;
  progreso('Descargando la guía…');
  nativo.guia(leyendo, url, headers ?? {}, o.windowStartMs, o.windowEndMs, o.offsetMinutes ?? 0, (canales, error) => {
    if (error) return mal(new Error(error));
    lectura.canales = (JSON.parse(canales) as [string, string[], string][]).map(([id, displayNames, icon]) => (icon ? { id, displayNames, icon } : { id, displayNames }));
    ok();
  });
}));
setCatchupOff(LP.catchupOff);
JF.setJellyfinDevice('T-Max (computadora)', 'PC');

// ---------- Listas ----------
let actualizando = '';
const pendientes: string[] = [];

async function lista(id: string): Promise<S.Source> {
  const s = (await S.listSources()).find((x) => x.id === id);
  if (!s) throw new Error('Esa lista ya no existe.');
  return s;
}

async function listas() {
  const abierta = await getSetting('liveSource');
  const l = await S.listSources();
  const out = [];
  for (const s of l) {
    out.push({ id: s.id, tipo: s.type, nombre: s.name, activa: s.enabled, cuando: s.lastRefresh, resultado: s.lastResult, error: s.lastError, cuentas: s.stats, conexiones: s.account?.maxConnections ?? null,
      actualizando: actualizando === s.id || pendientes.includes(s.id), ajustes: S.sourceSettings(s), comparte: JF.jellyfinShares(s), opciones: await LP.getListPrefs(s.id) });
  }
  const activas = out.filter((x) => x.activa);
  return { listas: out, abierta: (activas.find((x) => x.id === abierta) ?? activas[0])?.id ?? '' };
}

async function sigue(): Promise<void> {
  if (actualizando || !pendientes.length) return;
  const id = actualizando = pendientes.shift()!;
  const avisa = (msg: string, fin = false, error = false) => nativo.avisa('progreso', JSON.stringify({ id, msg, fin, error }));
  try {
    const s = await lista(id);
    leyendo = id;
    avisa('Conectando…');
    await refreshSource(s, (m) => avisa(m));
    await LP.afterRefresh(id).catch(() => {});
    E.olvidarIndices();
    actualizando = '';
    const r = await lista(id);
    avisa(r.lastResult === 'partial' ? `Lista actualizada, pero ${r.lastError ?? 'algo faltó'}` : 'Lista actualizada', true);
  } catch (e) {
    actualizando = '';
    avisa(porque(e), true, true);
  }
  void sigue();
}

function actualizar(id: string): void {
  if (actualizando !== id && !pendientes.includes(id)) pendientes.push(id);
  void sigue();
}

interface DatosLista { id?: string; tipo: S.SourceType; nombre: string; servidor?: string; usuario?: string; clave?: string; m3u?: string; guia?: string; zona?: string; mac?: string; serie?: string; aparato1?: string; aparato2?: string; firma1?: string; firma2?: string; portalUsuario?: string; portalClave?: string; compartir?: boolean }

async function guardarLista(d: DatosLista): Promise<string> {
  if (d.tipo === 'jellyfin') return JF.saveJellyfin({ id: d.id, name: d.nombre, server: d.servidor ?? '', username: d.usuario ?? '', password: d.clave ?? '', share: d.compartir });
  const viejo = d.id ? await lista(d.id) : null;
  const secrets: S.SourceSecrets = d.tipo === 'xtream' ? { password: d.clave } : d.tipo === 'm3u' ? { m3uUrl: d.m3u, epgUrlSecret: d.guia || undefined }
    : { mac: d.mac, serialNumber: d.serie || undefined, deviceId1: d.aparato1 || undefined, deviceId2: d.aparato2 || undefined, signature: d.firma1 || undefined, signature2: d.firma2 || undefined, portalLogin: d.portalUsuario || undefined, portalPassword: d.portalClave || undefined };
  const config: S.SourceConfig = { ...(viejo?.config ?? { settings: { autoRefreshHours: 12 } }) };
  delete config.server; delete config.username; delete config.epgUrl; delete config.timezone;
  if (d.tipo !== 'm3u') config.server = d.servidor;
  if (d.tipo === 'xtream') config.username = d.usuario;
  if (d.tipo !== 'm3u' && d.guia) config.epgUrl = d.guia;
  if (d.tipo === 'stalker' && d.zona) config.timezone = d.zona;
  const id = await S.saveSource({ id: d.id, type: d.tipo, name: d.nombre, config, secrets });
  invalidatePlaybackCache();
  return id;
}

// ---------- Canales ----------
const CON_CANAL = new Map<string, ChannelItem>(); // los últimos que se mostraron: para abrirlos sin volver a preguntar
async function canal(key: string): Promise<ChannelItem> {
  const c = CON_CANAL.get(key) ?? await Q.getChannelByKey(key);
  if (!c) throw new Error('Ese canal ya no está en tu lista.');
  return c;
}
async function vestir(l: ChannelItem[], numeros: boolean) {
  const vista = await getListView();
  if (CON_CANAL.size > 20000) CON_CANAL.clear();
  return l.map((c, i) => {
    CON_CANAL.set(c.key, c);
    return { key: c.key, nombre: c.name, deLista: c.original_name, numero: numeros ? channelNum(vista, c, i) : String(c.number ?? ''), num: c.number, logo: c.logo ?? '', fuente: c.source_id, epg: c.epg_id ?? '', grupo: c.group_id, favorito: c.favorite,
      tipo: c.source_type, dias: c.catchup_days, direccion: `tmax:c:${c.key}`, bloqueado: L.isLocked('channel', c.key) };
  });
}
async function ordenDe(grupo: string): Promise<ChannelSort> {
  await loadGroupSorts();
  return groupSort(grupo) ?? (await getListView()).sort;
}
async function canales(grupo: string, l: string) {
  let r = L.visibleChannels(await Q.channelsIn(grupo, l));
  if (!grupo.startsWith('__')) r = sortChannels(r, await ordenDe(grupo));
  return vestir(r, true);
}

async function grupos(l: string, ocultos: boolean) {
  await L.loadLocks();
  const g = await Q.listGroups(l, { includeHidden: ocultos });
  const s = g.sections[0];
  const poner = (x: Q.GroupItem) => ({ id: x.id, nombre: x.name, deLista: x.original_name ?? x.name, cuantos: x.count, propio: !!x.special, sid: x.source_group_id ?? '', oculto: !!x.hidden, bloqueado: L.isLocked('group', x.id) });
  return { modo: s?.mode ?? 'provider', grupos: [...g.pinned.map(poner), ...L.visibleGroups(s?.groups ?? []).map(poner)] };
}

/** Hay que mandarle a mpv: idioma, subtítulos, formato de imagen y el modo tolerante. */
async function props(fuente: string | null, formato: string, enVivo: boolean): Promise<[string, string][]> {
  await F.loadFits();
  const langs = await getLangs();
  const l = (await mpvLangProps()).map(([k, v]): [string, string] => (k === 'sid' && enVivo && langs.subs === 'auto' ? [k, 'no'] : [k, v])); // en vivo, solo si se piden
  return [...await subPropsFor(fuente), ...l, ...F.mpvFitProps(F.fitFor(formato)), ...mpvTolerant(await getTolerant())];
}

/** Lo que va dentro de una dirección tmax:v:… */
const leerClave = (clave: string) => JSON.parse(decodeURIComponent(clave.slice(7))) as V.VodPlayItem & { canal?: string; p?: ProgrammeRow };

/** `intento` 0 = la primera vez. Igual que el iPad: en portales, del segundo en adelante se pide sesión nueva. */
async function enlace(clave: string, intento: number) {
  if (clave.startsWith('tmax:c:')) {
    const c = await canal(clave.slice(7));
    const t = await resolvePlayback(c, { forceNewToken: c.source_type === 'stalker' && intento >= 2, alternate: c.source_type !== 'stalker' && intento % 2 === 1 && intento > 1 });
    return { url: t.url, headers: t.headers ?? {}, props: await props(c.source_id, c.key, true) };
  }
  const x = leerClave(clave);
  if (x.canal) { // un programa que ya pasó
    const c = await canal(x.canal), t = await catchupTarget(c, x.p!);
    return { url: t.url, headers: t.headers ?? {}, props: await props(c.source_id, c.key, false) };
  }
  const v = await SV.resolveVod(x);
  const quiere = (await getLangs()).subs, subs = (v.subs ?? []).map((s) => ({ url: s.url, lang: s.lang ?? '', label: s.label ?? '', poner: false }));
  const el = quiere === 'es' || quiere === 'en' ? subs.find((s) => s.lang.toLowerCase().startsWith(quiere)) : undefined;
  if (el) el.poner = true;
  return { url: v.uri, headers: v.headers ?? {}, props: await props(x.sourceId, 'vod', false), subs };
}

// ---------- Películas y series ----------
const VISTOS = new Map<string, V.VodItem>();
const esStalker = async (id: string) => (await S.listSources()).find((s) => s.id === id)?.type === 'stalker';
function carteles(l: V.VodItem[]) {
  if (VISTOS.size > 20000) VISTOS.clear();
  return L.visibleVod(l).map((x) => {
    VISTOS.set(x.key, x);
    const n = Number.parseFloat((x.rating ?? '').replace(',', '.'));
    return { id: x.key, titulo: x.title, poster: x.poster ?? '', anio: x.year ?? 0, calificacion: n > 0 ? n.toFixed(1) : '', serie: x.kind === 'series', pos: x.position, dur: x.duration, visto: x.completed, favorita: x.favorite };
  });
}
async function titulo(key: string): Promise<V.VodItem> {
  const x = VISTOS.get(key) ?? await V.getVodItem(key);
  if (!x) throw new Error('Ese título ya no está en tu lista.');
  VISTOS.set(key, x);
  return x;
}

async function categorias(l: string, tipo: VodKind, ocultas: boolean) {
  if (X.esPlugin(l)) return X.categorias(l);
  const o = await LP.getListPrefs(l);
  if (tipo === 'movie' ? !o.movies : !o.series) return { modo: 'provider', categorias: [], apagadas: true, porPaginas: false };
  const st = await esStalker(l);
  const c = st ? await SV.stalkerCategories(l, tipo) : await V.listVodCategories(tipo, l);
  const r = (await LP.applyCats(l, tipo, c)).filter((x) => (ocultas || !x.hidden) && !(L.locksActive() && L.isLocked('vodcat', x.id)));
  return { modo: await LP.getCatMode(l, tipo), porPaginas: st, apagadas: false, categorias: r.map((x) => ({ id: x.id, nombre: x.name, cuantos: x.count ?? 0, oculto: x.hidden, bloqueado: L.isLocked('vodcat', x.id) })) };
}

const POR_VEZ = 300;
async function titulos(l: string, tipo: VodKind, cat: string, pagina: number) {
  if (X.esPlugin(l)) return X.titulos(l, cat, pagina);
  if (SV.isStalkerCat(cat)) { const r = await SV.stalkerItems(cat, pagina + 1); return { titulos: carteles(r.items), mas: r.more }; }
  const r = await V.listVodItems(tipo, l, cat === '__fav' ? V.VOD_FAV : cat, POR_VEZ, pagina * POR_VEZ);
  return { titulos: carteles(r), mas: r.length === POR_VEZ };
}

async function buscarVod(l: string, tipo: VodKind, texto: string) {
  if (X.esPlugin(l)) return X.buscar(l, texto);
  if (texto.trim().length < 2) return { titulos: [], mas: false };
  if (await esStalker(l)) {
    const r = (await SV.stalkerSearch(texto, tipo, new Set((await S.listSources()).filter((s) => s.id !== l).map((s) => s.id))));
    return { titulos: carteles(r), mas: false };
  }
  // LIKE no quita acentos: cada vocal busca también con acento y se confirma aquí.
  const limpio = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const palabras = limpio(texto).split(/\s+/).filter((w) => w);
  const db = await getDb();
  const filas = await db.getAllAsync<{ key: string; title: string }>(`SELECT key, title FROM vod_items WHERE source_id = ? AND kind = ? AND ${palabras.map(() => 'title LIKE ?').join(' AND ')} LIMIT 3000`,
    [l, tipo, ...palabras.map((w) => `%${w.replace(/[%_]/g, '').replace(/[aeioun]/g, '_')}%`)]);
  const si = filas.filter((f) => { const t = limpio(f.title); return palabras.every((w) => t.includes(w)); });
  si.sort((a, b) => Number(limpio(b.title).startsWith(palabras[0]!)) - Number(limpio(a.title).startsWith(palabras[0]!)));
  const claves = si.slice(0, 300).map((f) => f.key), r: V.VodItem[] = [];
  for (let i = 0; i < claves.length; i += 100) r.push(...await V.getVodItems(claves.slice(i, i + 100)));
  return { titulos: carteles(r), mas: false };
}

async function inicioVod(l: string, tipo: VodKind) {
  if (X.esPlugin(l)) return X.inicio(l);
  const st = await esStalker(l);
  const seguir = (await V.continueWatching(tipo, l)).map((u) => ({ id: u.parent_key ?? u.key, clave: u.key, titulo: u.title ?? '', sub: u.subtitle ?? '', poster: u.poster ?? '', pos: u.position, dur: u.duration, visto: false, serie: tipo === 'series' }));
  const filas: { titulo: string; lista: object[] }[] = [{ titulo: 'Continuar viendo', lista: seguir }, { titulo: 'Mi lista', lista: carteles(await V.listVodItems(tipo, l, V.VOD_FAV, 60, 0)) }];
  if (st) filas.push({ titulo: 'Agregadas recientemente', lista: carteles((await SV.stalkerItems(`stk:${l}|${tipo === 'series' ? 'series' : 'vod'}|*`, 1).catch(() => ({ items: [] as V.VodItem[] }))).items) });
  else {
    const db = await getDb();
    const fila = async (cond: string, orden: string) => carteles(await V.getVodItems((await db.getAllAsync<{ key: string }>(`SELECT key FROM vod_items WHERE source_id = ? AND kind = ? AND ${cond} ORDER BY ${orden} LIMIT 30`, [l, tipo])).map((x) => x.key)));
    filas.push({ titulo: 'Agregadas recientemente', lista: await fila('added IS NOT NULL', 'added DESC') });
    filas.push({ titulo: 'Recomendadas para ti', lista: carteles((await V.localRecommendations(tipo, 60)).filter((x) => x.source_id === l).slice(0, 20)) });
    filas.push({ titulo: 'Mejor calificadas', lista: await fila("rating IS NOT NULL AND CAST(rating AS REAL) > 0", 'CAST(rating AS REAL) DESC, year DESC') });
  }
  return filas.filter((f) => f.lista.length);
}

/** Lo que tarda porque sale de internet: llega después y se acomoda debajo. */
async function filasVod(l: string, tipo: VodKind) {
  if (X.esPlugin(l) || await esStalker(l)) return [];
  const r = [];
  for (const f of await E.filasDeInternet(l, tipo)) r.push({ titulo: f.titulo, top: f.top, lista: carteles(await V.getVodItems(f.claves)) });
  return r.filter((f) => f.lista.length);
}

const jugar = (x: V.VodPlayItem) => `tmax:v:${encodeURIComponent(JSON.stringify(x))}`;

async function ficha(key: string) {
  if (X.esPlugin(key)) return X.ficha(key, jugar);
  const x = await titulo(key), info = SV.stalkerInfo(x), stk = (await esStalker(x.source_id)) ;
  const de = !stk && x.kind === 'movie' ? await V.movieDetail(x).catch(() => null) : null; // antes que el avance: Jellyfin trae el suyo con la ficha
  const u = (await V.userVodFor([key])).get(key);
  const base = { key, titulo: x.title, poster: x.poster ?? '', anio: x.year, calificacion: x.rating, favorita: !!u?.favorite, pos: u?.position ?? 0, dur: u?.duration ?? 0, visto: !!u?.completed, serie: x.kind === 'series' };
  if (x.kind === 'movie') {
    const s = stk ? SV.stalkerMovieStream(x) : { streamId: x.source_item_id, ext: de?.containerExtension ?? x.ext };
    const durationSec = de?.durationSec ?? (info?.durationMin ? info.durationMin * 60 : null);
    return { ...base, poster: x.poster || de?.poster || '', fondo: de?.backdrop ?? '', sinopsis: de?.synopsis ?? info?.description ?? '', duracion: durationSec, generos: de?.genres ?? [], reparto: de?.cast ?? (info?.actors ?? '').split(/,\s*/).filter((a) => a), director: de?.director ?? info?.director ?? '', anio: de?.year ?? x.year, calificacion: de?.rating ?? x.rating,
      versiones: de?.versions ?? [], version: de?.versions ? await JF.getVersion(x.source_item_id) : '',
      direccion: jugar({ key, kind: 'movie', sourceId: x.source_id, ...s, title: x.title, poster: x.poster, durationSec, tmdb: x.tmdb ?? de?.tmdbId ?? null }) };
  }
  const d = stk ? await SV.stalkerSeriesDetail(x) : await V.seriesDetail(x);
  const eps = orderEpisodes(d.episodes);
  const vistos = await V.userVodFor(eps.map((e) => episodeKey(x.source_id, e.sourceItemId)));
  return { ...base, poster: x.poster || d.summary.poster || '', sinopsis: d.summary.synopsis ?? '', generos: d.summary.genres, anio: d.summary.year ?? x.year, calificacion: d.summary.rating ?? x.rating,
    episodios: eps.map((e) => {
      const k = episodeKey(x.source_id, e.sourceItemId), a = vistos.get(k);
      const s = stk ? SV.stalkerEpisodeStream(x, e) : { streamId: e.sourceItemId, ext: e.containerExtension };
      return { key: k, temporada: e.season, episodio: e.episode, titulo: e.title, duracion: e.durationSec, sinopsis: e.synopsis, pos: a?.position ?? 0, dur: a?.duration ?? 0, visto: !!a?.completed, fecha: a?.updated ?? 0,
        direccion: jugar({ key: k, kind: 'episode', sourceId: x.source_id, ...s, title: x.title, poster: x.poster, parentKey: key, durationSec: e.durationSec, season: e.season, episode: e.episode, tmdb: x.tmdb ?? d.summary.tmdbId ?? null }) };
    }) };
}

// ---------- Lo que piden las pantallas ----------
const AJUSTES = async () => ({ idiomas: await getLangs(), tolerante: await getTolerant(), formato: (await getSetting('format')) ?? 'auto', vista: await getListView(), subtitulos: await getGlobalSubStyle(), perfil: P.currentProfile(), hayPin: !!(await L.parentalPin()), abierto: L.isUnlocked(), bloqueos: L.lockCount(), preguntar: await P.askOnStart(),
  plugins: P.currentProfile().kid ? [] : await X.activos(), saltar: await getSkipMode(), fichas: await M.getMetaPrefs(), trakt: await T.traktStatus() });

const api: Record<string, (...a: never[]) => unknown> = {
  async arrancar(viejas: DatosLista[]) {
    await getDb();
    if (viejas.length && !(await S.listSources()).length) for (const v of viejas) await guardarLista(v); // las de la primera versión de prueba
    await P.loadCurrentProfile();
    await L.loadLocks();
    await R.rescheduleReminders().catch(() => {});
    void R.pruneReminders();
    encenderCajas();
    await G.encender(enlace);
    void PL.ensureProPlugins().then(() => PL.updatePlugins()).then((l) => { if (l.length) nativo.avisa('plugins', '{}'); }).catch(() => {});
    const l = await listas();
    const s = l.abierta ? await lista(l.abierta) : null;
    if (s && (!s.lastRefresh || (await LP.getListPrefs(s.id)).onStart || needsAutoRefresh(S.sourceSettings(s), s.lastRefresh, Date.now()))) actualizar(s.id);
    return { ...l, perfiles: await P.listProfiles(), ajustes: await AJUSTES() };
  },
  listas,
  /** Con contraseñas: solo para llenar el formulario al editar. */
  async datosLista(id: string): Promise<DatosLista> {
    const s = await lista(id), k = await S.getSecrets(id);
    return { id, tipo: s.type, nombre: s.name, servidor: s.config.server ?? '', usuario: s.config.username ?? '', clave: k.password ?? '', m3u: k.m3uUrl ?? '', guia: s.config.epgUrl ?? k.epgUrlSecret ?? '', zona: s.config.timezone ?? '', mac: k.mac ?? '', serie: k.serialNumber ?? '', aparato1: k.deviceId1 ?? '', aparato2: k.deviceId2 ?? '', firma1: k.signature ?? '', firma2: k.signature2 ?? '', portalUsuario: k.portalLogin ?? '', portalClave: k.portalPassword ?? '', compartir: JF.jellyfinShares(s) };
  },
  async guardarLista(d: DatosLista) {
    const id = await guardarLista(d);
    if (!d.id) await setSetting('liveSource', id);
    actualizar(id);
    return id;
  },
  async borrarLista(id: string) { await S.deleteSource(id); nativo.olvidarGuia(id); invalidatePlaybackCache(); return listas(); },
  async abrirLista(id: string) {
    await setSetting('liveSource', id);
    const s = await lista(id);
    if (!s.lastRefresh || needsAutoRefresh(S.sourceSettings(s), s.lastRefresh, Date.now())) actualizar(id);
  },
  actualizar: (id: string) => actualizar(id),
  async activarLista(id: string, si: boolean) { await S.setSourceEnabled(id, si); invalidatePlaybackCache(); return listas(); },
  async ordenarListas(ids: string[]) { const db = await getDb(); for (let i = 0; i < ids.length; i++) await db.runAsync('UPDATE sources SET sort = ? WHERE id = ?', [i, ids[i]!]); return listas(); },
  async ajustarLista(id: string, a: SourceSettings | null, o: Partial<LP.ListPrefs> | null) { if (a) await S.saveSourceSettings(id, { ...S.sourceSettings(await lista(id)), ...a }); if (o) await LP.setListPrefs(id, o); invalidatePlaybackCache(); return listas(); },
  /** Jellyfin: avance y favoritos de ida y vuelta con el servidor. */
  async compartirLista(id: string, si: boolean) { await JF.setJellyfinShare(id, si); if (si) void JF.pullJellyfin(await lista(id)); return listas(); },
  async elegirVersion(key: string, version: string) { await JF.setVersion((await titulo(key)).source_item_id, version); },
  aparatos: (mac: string) => deriveStalkerDeviceIds(mac),

  grupos, canales,
  async ocultarGrupo(l: string, sid: string, si: boolean) { await Q.setGroupHidden(l, sid, si); },
  async renombrarGrupo(l: string, sid: string, n: string) { await Q.renameGroup(l, sid, n); },
  async modoGrupos(l: string, m: GroupSortMode) { await Q.setGroupSortMode(l, m); },
  async ordenarGrupos(l: string, sids: string[]) { await Q.saveManualOrder(l, sids); await Q.setGroupSortMode(l, 'manual'); },
  async favorito(k: string, si: boolean) { await Q.toggleFavorite(k, si); const c = CON_CANAL.get(k); if (c) c.favorite = si; },
  async renombrarCanal(k: string, n: string) { await Q.renameChannel(k, n); CON_CANAL.delete(k); },
  async ocultarCanal(k: string, si: boolean) { await Q.setChannelHidden(k, si); },
  async ocultos() { return vestir(await Q.hiddenChannels(), false); },
  async visto(k: string) { await Q.markWatched(k); },
  ordenDe,
  async ordenarCanales(grupo: string, orden: ChannelSort | '') { await setGroupSort(grupo, orden || undefined); },
  async acomodarCanales(grupo: string, ks: string[]) { if (grupo === Q.FAVORITES) return saveFavoriteOrder(ks); await Q.saveChannelOrder(ks); await setGroupSort(grupo, 'manual'); },
  async bloquear(tipo: L.LockKind, id: string, si: boolean) { await L.setLocked(tipo, id, si); },
  async canal(k: string) { return (await vestir([await canal(k)], false))[0]; },
  async buscarCanales(l: string, t: string) { return vestir(L.visibleChannels(await Q.searchChannels(t, l)), false); },
  async buscarGuia(l: string, t: string) {
    if (t.trim().length < 3) return [];
    const filas = JSON.parse(nativo.buscarGuia(l, t.trim(), 60)) as [string, string, string, number, number][];
    const db = await getDb(), out = [];
    for (const [epg, titulo, descripcion, inicio, fin] of filas) {
      const k = await db.getFirstAsync<{ key: string }>('SELECT key FROM channels WHERE source_id = ? AND epg_id = ? ORDER BY sort LIMIT 1', [l, epg]);
      const c = k ? L.visibleChannels([await canal(k.key)])[0] : null;
      if (c) out.push({ canal: (await vestir([c], false))[0], titulo, descripcion, inicio, fin });
      if (out.length >= 30) break;
    }
    return out;
  },
  enlace,
  /** Qué hay en cada video, para saber si la conexión del proveedor está en uso. */
  async viendo(video: number, clave: string) {
    if (!clave.startsWith('tmax:')) return G.viendo(video, '', '');
    if (clave.startsWith('tmax:c:')) { const c = await canal(clave.slice(7)); return G.viendo(video, c.key, c.source_id); }
    const x = leerClave(clave);
    G.viendo(video, '', x.canal ? (await canal(x.canal)).source_id : x.localUrl ? '' : x.sourceId);
  },
  mirando(k: string, fuente: string) { stalkerPlaying(k, fuente || null); },
  async corta(k: string) { return (await stalkerEpg(await canal(k))).map((p) => [p.title, p.description ?? '', p.start, p.end]); },
  /** Qué programas ya pasados se pueden ver. */
  async pasados(k: string, l: { titulo: string; descripcion: string; inicio: number; fin: number }[]) {
    const c = await canal(k);
    const filas: ProgrammeRow[] = c.source_type === 'stalker' ? await stalkerArchive(c) : l.map((p) => ({ source_id: c.source_id, epg_id: c.epg_id ?? '', start: p.inicio, end: p.fin, title: p.titulo, description: p.descripcion }));
    return filas.filter((p) => canCatchup(c, p)).sort((a, b) => b.start - a.start).map((p) => ({ titulo: p.title, descripcion: p.description ?? '', inicio: p.start, fin: p.end, direccion: `tmax:v:${encodeURIComponent(JSON.stringify({ canal: k, p }))}` }));
  },
  async formato(k: string) { return F.FIT_LABEL[await F.cycleFit(k)]; },
  async propsFormato(k: string) { await F.loadFits(); return F.mpvFitProps(F.fitFor(k)); },

  categorias, titulos, buscarVod, inicioVod, filasVod, ficha,
  async ocultarCategoria(l: string, tipo: string, id: string, si: boolean) { await LP.setCatHidden(l, tipo, [id], si); },
  async modoCategorias(l: string, tipo: string, m: LP.CatMode) { await LP.setCatMode(l, tipo, m); },
  async ordenarCategorias(l: string, tipo: string, ids: string[]) { await LP.saveCatOrder(l, tipo, ids); await LP.setCatMode(l, tipo, 'manual'); },
  async miLista(key: string, si: boolean) { const x = await titulo(key); if (await esStalker(x.source_id)) await SV.rememberStalkerItem(x); await V.toggleVodFavorite(x, si); },
  async avance(p: V.ProgressInput, clave: string) {
    if (X.esPlugin(p.key)) { const x = leerClave(clave); return V.saveProgress({ ...p, extra: JSON.stringify({ plugin: x.plugin, season: x.season, episode: x.episode }) }); }
    const k = p.parentKey ?? p.key, x = VISTOS.get(k);
    if (x && await esStalker(x.source_id)) await SV.rememberStalkerItem(x); // para que siga en "Continuar viendo" al volver a abrir
    await V.saveProgress(p);
  },
  async marcarVisto(key: string, tipo: 'movie' | 'episode', si: boolean, info: { title: string; parentKey?: string; subtitle?: string; poster?: string; temporada?: number; episodio?: number }) {
    await V.setWatched(key, tipo, si, info);
    if (!X.esPlugin(key)) void E.traktVisto(key, si, info.parentKey, info.temporada, info.episodio).catch(() => {});
  },
  async olvidarAvance(key: string, serie: boolean) { if (serie) await V.forgetSeriesProgress(key); else await V.forgetProgress([key]); },

  saltos: (clave: string) => { const x = leerClave(clave); return x.canal || x.plugin || x.localUrl ? { modo: 'off', partes: [] } : E.saltos(x); },
  async trakt(que: 'start' | 'pause' | 'stop', clave: string, pct: number) { const x = leerClave(clave); if (!x.canal && !x.plugin && !x.localUrl) await E.trakt(que, x, pct); },
  async modoSaltar(m: SkipMode) { await setSkipMode(m); },
  async fichas(p: Partial<M.MetaPrefs>) {
    if (p.tmdbKey && !(await M.testTmdbKey(p.tmdbKey))) throw new Error('TMDB no aceptó esa llave.');
    if (p.addonUrl && !(await M.testAddon(p.addonUrl))) throw new Error('Ese servidor no contestó.');
    await M.setMetaPrefs(p);
  },
  async traktLlaves(id: string, secreto: string) { await T.setTraktApp(id, secreto); },
  traktConectar: E.conectarTrakt, traktDejar: E.dejarDeConectar, traktSalir: T.traktDisconnect,
  versionNueva: E.versionNueva,

  plugins: X.todos,
  async pluginVer(url: string) { const m = await PL.previewPlugin(url); return { nombre: m.name, version: m.version, autor: m.author ?? '', descripcion: m.description ?? '', sitios: m.hosts }; },
  async pluginPoner(url: string) { return (await PL.installPlugin(url)).manifest.name; },
  pluginQuitar: PL.removePlugin, pluginPrender: PL.setPluginEnabled, pluginMover: PL.movePlugin, pluginOpciones: PL.setPluginSettings,
  pluginsBuscarNuevos: () => PL.updatePlugins(true),

  grabaciones: G.lista,
  async grabarYa(k: string, titulo: string, fin: number) { return G.grabarYa(await canal(k), titulo, fin); },
  pararCanal: G.pararCanal, pararGrabacion: G.parar, grabacionAbrio: G.abrio, grabacionCerro: G.cerro, quitarGrabacion: G.quitar, carpetaGrabaciones: G.elegirCarpeta, grabacionesMarcadas: G.marcadas,
  async programarGrabacion(k: string, p: { titulo: string; descripcion: string; inicio: number; fin: number }) {
    const c = await canal(k);
    await G.programar(c, { source_id: c.source_id, epg_id: c.epg_id ?? '', start: p.inicio, end: p.fin, title: p.titulo, description: p.descripcion });
  },
  /** Una grabación, lista para el reproductor de películas. */
  verGrabacion: (r: { id: string; titulo: string; archivo: string }) => jugar({ key: `rec:${r.id}`, kind: 'movie', sourceId: 'dvr', streamId: r.id, ext: null, title: r.titulo, localUrl: r.archivo }),

  ajustes: AJUSTES,
  async idiomas(a: { audio: 'auto' | 'es' | 'en'; subs: 'off' | 'auto' | 'es' | 'en' }) { await setLangs(a); },
  async tolerante(si: boolean) { await setTolerant(si); },
  async formatoVideo(f: string) { await setSetting('format', f); },
  async numeros(n: Numbering) { await setNumbering(n); },
  async ordenGeneral(o: ChannelSort) { await setDefaultSort(o); },
  async subtitulos(s: SubStyle) { await setGlobalSubStyle(s); return subPropsFor(null); },

  perfiles: () => P.listProfiles(),
  async cambiarPerfil(id: string, pin: string) {
    const p = (await P.listProfiles()).find((x) => x.id === id);
    if (p?.pin && p.pin !== pin) throw new Error('Ese no es el PIN de este perfil.');
    if (P.currentProfile().kid && !p?.kid && await L.parentalPin() && !p?.pin && !(await L.checkParentalPin(pin))) throw new Error('Para salir de un perfil infantil hace falta el PIN de control parental.');
    await P.switchProfile(id); invalidateLangs(); invalidatePrefs();
    return AJUSTES();
  },
  async guardarPerfil(p: P.Profile) { return P.saveProfile(p.id ? p : { ...p, id: P.newProfileId() }); },
  borrarPerfil: (id: string) => P.deleteProfile(id),
  preguntarPerfil: (si: boolean) => P.setAskOnStart(si),
  async ponerPin(nuevo: string, actual: string) { if (await L.parentalPin() && !(await L.checkParentalPin(actual))) throw new Error('El PIN actual no es ese.'); await L.setParentalPin(nuevo || null); },
  async abrirBloqueos(pin: string) { if (!(await L.checkParentalPin(pin))) throw new Error('Ese no es el PIN.'); L.setUnlocked(true); },
  cerrarBloqueos: () => L.setUnlocked(false),
  async borrarBloqueos(pin: string) { if (!(await L.checkParentalPin(pin))) throw new Error('Ese no es el PIN.'); await L.clearLocks(); },

  recordatorios: () => R.listReminders(),
  async recordar(k: string, p: { titulo: string; descripcion: string; inicio: number; fin: number }) {
    const c = await canal(k);
    await R.addReminder(c, { source_id: c.source_id, epg_id: c.epg_id ?? '', start: p.inicio, end: p.fin, title: p.titulo, description: p.descripcion });
  },
  quitarRecordatorio: (id: string) => R.removeReminder(id),

  /** `para`: "tv" (T-Max TV) o "" (iPad, iPhone, Android y PC). */
  async respaldo(para: string, version: string) { return para === 'tv' ? respaldoTv() : JSON.stringify(await buildBackup(version), null, 1); },
  async restaurar(texto: string) {
    let j: { app?: string };
    try { j = JSON.parse(texto) as { app?: string }; } catch { throw new Error('Ese archivo no es un respaldo de T-Max.'); }
    const n = j.app === 'T-Max TV' ? (await aplicarDeTv(texto)).sources : (await restoreBackup(parseBackup(texto))).sources.length;
    invalidatePrefs(); invalidateLangs(); invalidatePlaybackCache();
    await P.loadCurrentProfile(); await L.reloadLocks();
    for (const s of await S.listSources()) if (s.enabled) actualizar(s.id);
    return n;
  },
  async borrarTodo() { for (const s of await S.listSources()) nativo.olvidarGuia(s.id); await S.wipeEverything(); invalidatePlaybackCache(); return listas(); },

  anotar(tipo: 'info' | 'play' | 'reconnect' | 'error', canal_: string, msg: string) { D.logEvent({ kind: tipo, channel: canal_ || undefined, msg } as never); },
  async registro() { return D.logAsText(await D.readLog()); },
  borrarRegistro: () => D.clearLog(),
};

(globalThis as unknown as { atender: (id: number, nombre: string, json: string) => void }).atender = (id, nombre, json) => {
  const f = api[nombre];
  Promise.resolve()
    .then(() => { if (!f) throw new Error(`No existe «${nombre}».`); return (f as (...a: unknown[]) => unknown)(...(JSON.parse(json || '[]') as unknown[])); })
    .then((r) => nativo.contesta(id, r === undefined ? 'null' : JSON.stringify(r), ''), (e: unknown) => nativo.contesta(id, '', porque(e)));
};
