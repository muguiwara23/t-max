// Los plugins vistos como si fueran una lista más: las mismas pantallas de Películas y Series los muestran sin saberlo.
// La "lista" se llama plugin.<id>; sus categorías son las filas que tienen "ver más".
import type { PluginEpisode, PluginItem } from '../../../packages/core/src/index.ts';
import * as PL from '../../../clients/ios/src/data/plugins.ts';
import * as PV from '../../../clients/ios/src/data/plugin-vod.ts';
import * as V from '../../../clients/ios/src/data/vod.ts';
import * as RT from '../../../clients/ios/src/plugins/runtime.ts';

export const esPlugin = (l: string): boolean => l.startsWith('plugin.');
const idDe = (l: string) => l.slice(7);
const falla = (e: unknown): never => { throw new Error(RT.pluginErrorText(e)); };
const TITULOS = new Map<string, PluginItem>();
const HOJAS = new Map<string, (string | null)[]>(); // plugin|fila → por dónde seguir en cada página

export async function activos() { return (await PL.listPlugins()).filter((p) => p.enabled).map((p) => ({ id: `plugin.${p.id}`, nombre: p.manifest.name, icono: p.manifest.iconUrl ?? '' })); }
export async function todos() {
  return (await PL.listPlugins()).map((p) => ({ id: p.id, nombre: p.manifest.name, version: p.manifest.version, descripcion: p.manifest.description ?? '', autor: p.manifest.author ?? '', sitios: p.manifest.hosts, activo: p.enabled, fijo: p.pro,
    campos: p.manifest.settings.map((s) => ({ clave: s.key, nombre: s.label, ayuda: s.hint ?? '', valor: p.settings[s.key] ?? '' })) }));
}

const clave = (pid: string, x: PluginItem) => (x.type === 'series' ? PV.pluginSeriesKey(pid, x.id) : PV.pluginMovieKey(pid, x.id));
function carteles(pid: string, l: PluginItem[]) {
  if (TITULOS.size > 5000) TITULOS.clear();
  return l.map((x) => { const id = clave(pid, x); TITULOS.set(id, x); return { id, titulo: x.title, poster: x.poster ?? '', anio: x.year ?? 0, calificacion: '', serie: x.type === 'series', pos: 0, dur: 0, visto: false, favorita: false }; });
}

const INICIO = new Map<string, { cuando: number; filas: ReturnType<typeof RT.pluginHome> }>();
function filas(pid: string) { // categorías e inicio salen de lo mismo: se pide una vez
  const c = INICIO.get(pid);
  if (c && Date.now() - c.cuando < 10 * 60000) return c.filas;
  const f = RT.pluginHome(pid);
  INICIO.set(pid, { cuando: Date.now(), filas: f });
  return f.catch((e: unknown) => { INICIO.delete(pid); return falla(e); });
}
PL.onPluginCodeChanged((id) => INICIO.delete(id));

export async function categorias(l: string) {
  return { modo: 'provider', porPaginas: true, apagadas: false, categorias: (await filas(idDe(l))).filter((f) => f.more).map((f) => ({ id: f.id, nombre: f.title, cuantos: 0, oculto: false, bloqueado: false })) };
}
export async function inicio(l: string) {
  const pid = idDe(l);
  const seguir = (await PV.pluginContinue(pid)).map(({ play: p, position, duration }) => {
    const id = p.parentKey ?? p.key;
    if (!TITULOS.has(id)) TITULOS.set(id, { id: id.slice(id.indexOf(':') + 3), type: p.parentKey ? 'series' : 'movie', title: p.title, poster: p.poster ?? null, backdrop: null, year: null, description: null, genres: [] });
    return { id, titulo: p.title, sub: p.subtitle ?? '', poster: p.poster ?? '', pos: position, dur: duration, visto: false, serie: !!p.parentKey };
  });
  const r: { titulo: string; lista: object[] }[] = seguir.length ? [{ titulo: 'Continuar viendo', lista: seguir }] : [];
  for (const f of await filas(pid)) if (f.items.length) r.push({ titulo: f.title, lista: carteles(pid, f.items) });
  return r;
}
export async function titulos(l: string, fila: string, pagina: number) {
  const pid = idDe(l), k = `${pid}|${fila}`, h = pagina ? HOJAS.get(k) ?? [null] : [null];
  const r = await RT.pluginBrowse(pid, fila, h[pagina] ?? null).catch(falla);
  h[pagina + 1] = r.next;
  HOJAS.set(k, h);
  return { titulos: carteles(pid, r.items), mas: !!r.next };
}
export async function buscar(l: string, texto: string) { return texto.trim().length < 2 ? { titulos: [], mas: false } : { titulos: carteles(idDe(l), await RT.pluginSearch(idDe(l), texto).catch(falla)), mas: false }; }

export async function ficha(k: string, jugar: (x: V.VodPlayItem) => string) {
  const m = /^plugin\.([^:]+):([ms]):([\s\S]*)$/.exec(k);
  if (!m) throw new Error('Ese título ya no está.');
  const pid = m[1]!, id = m[3]!, serie = m[2] === 's';
  const x: PluginItem = { ...(TITULOS.get(k) ?? { id, type: serie ? 'series' as const : 'movie' as const, title: '', poster: null, backdrop: null, year: null, description: null, genres: [] }) };
  const d = await RT.pluginDetails(pid, id);
  if (d) for (const [c, v] of Object.entries(d)) if (v !== null && v !== undefined && !(Array.isArray(v) && !v.length)) (x as unknown as Record<string, unknown>)[c] = v;
  const base = { key: k, plugin: true, titulo: x.title, poster: x.poster ?? '', fondo: x.backdrop ?? '', anio: x.year ?? 0, sinopsis: x.description ?? '', generos: x.genres ?? [], favorita: false, serie };
  if (!serie) { const u = (await V.userVodFor([k])).get(k); return { ...base, pos: u?.position ?? 0, dur: u?.duration ?? 0, visto: !!u?.completed, direccion: jugar(PV.moviePlayItem(pid, x)) }; }
  const eps: PluginEpisode[] = await RT.pluginEpisodes(pid, id).catch(falla);
  const vistos = await V.userVodFor(eps.map((e) => PV.pluginEpisodeKey(pid, e.id)));
  return { ...base, episodios: eps.map((e) => { const c = PV.pluginEpisodeKey(pid, e.id), a = vistos.get(c); return { key: c, temporada: e.season, episodio: e.episode, titulo: e.title, duracion: e.durationSec, sinopsis: e.description, pos: a?.position ?? 0, dur: a?.duration ?? 0, visto: !!a?.completed, fecha: a?.updated ?? 0, direccion: jugar(PV.episodePlayItem(pid, x, e)) }; }) };
}
