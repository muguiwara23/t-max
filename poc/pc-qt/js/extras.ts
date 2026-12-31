// Lo que rodea a las películas: filas de recomendaciones, saltar intro, Trakt y el aviso de versión nueva.
// Todo sale de la parte compartida; aquí solo se arma para esta pantalla.
import * as M from '../../../clients/ios/src/data/meta.ts';
import { normTitle, type CatalogRef, type MetaItem } from '../../../clients/ios/src/data/meta-match.ts';
import { fetchSkips, getSkipMode, type SkipSeg } from '../../../clients/ios/src/data/introdb.ts';
import * as T from '../../../clients/ios/src/data/trakt.ts';
import { compareVersions, shouldCheck } from '../../../clients/ios/src/data/update-model.ts';
import { getDb, getSetting, setSetting } from '../../../clients/ios/src/data/db.ts';
import * as V from '../../../clients/ios/src/data/vod.ts';
import type { VodKind } from '../../../clients/ios/src/data/vod-mapping.ts';
import { nativo } from './piezas/nativo.ts';

// ---------- Recomendaciones ----------
// Emparejar cada fila contra todo el catálogo tarda mucho en este motor: se arma un índice una vez y a la regla
// compartida (matchTrending) se le dan solo los que se parecen.
interface Indice { tmdb: Map<string, CatalogRef>; titulo: Map<string, CatalogRef[]> }
const INDICES = new Map<string, Promise<Indice>>();
export function olvidarIndices(): void { INDICES.clear(); }
const respira = () => new Promise<void>((ok) => setTimeout(ok, 0));

function indice(l: string, tipo: VodKind): Promise<Indice> {
  const k = `${l}|${tipo}`;
  let p = INDICES.get(k);
  if (!p) {
    p = (async () => {
      const r: Indice = { tmdb: new Map(), titulo: new Map() };
      const db = await getDb(), todos = await db.getAllAsync<CatalogRef>('SELECT key, title, year, tmdb FROM vod_items WHERE source_id = ? AND kind = ?', [l, tipo]);
      for (let i = 0; i < todos.length; i++) {
        const c = todos[i]!;
        if (c.tmdb) r.tmdb.set(c.tmdb, c);
        const n = normTitle(c.title), x = n ? r.titulo.get(n) : undefined;
        if (x) x.push(c); else if (n) r.titulo.set(n, [c]);
        if (i % 500 === 499) await respira(); // mientras, se sigue atendiendo lo demás
      }
      return r;
    })();
    INDICES.set(k, p);
    p.catch(() => INDICES.delete(k));
  }
  return p;
}
function parecidos(x: Indice, metas: MetaItem[]): CatalogRef[] {
  const r = new Map<string, CatalogRef>();
  for (const m of metas) {
    const t = m.tmdb ? x.tmdb.get(m.tmdb) : undefined;
    if (t) r.set(t.key, t);
    for (const n of [m.title, m.originalTitle]) if (n) for (const c of x.titulo.get(normTitle(n)) ?? []) r.set(c.key, c);
  }
  return [...r.values()];
}
/** Las filas que dependen de internet: [{ titulo, claves }]. La primera es el Top 10 (si hay). */
export async function filasDeInternet(l: string, tipo: VodKind): Promise<{ titulo: string; top: boolean; claves: string[] }[]> {
  const x = await indice(l, tipo);
  if (!x.titulo.size) return [];
  const una = async (titulo: string, top: boolean, pide: () => Promise<MetaItem[]>) => {
    const metas = await pide().catch(() => [] as MetaItem[]);
    const claves = M.matchTrending(metas, parecidos(x, metas), top ? 10 : 20).map((y) => y[0]);
    return { titulo, top, claves: top || claves.length >= 3 ? claves : [] };
  };
  const filas = await M.homeRows(tipo).catch(() => []);
  const r = await Promise.all([una('Top 10 de la semana en tu lista', true, () => M.trending(tipo)), ...filas.map((f) => una(f.title, false, () => M.homeRowItems(tipo, f.id)))]);
  return r.filter((f) => f.claves.length);
}

// ---------- Saltar intro y Trakt ----------
const NUMEROS = new Map<string, string | null>();
async function tmdbDe(it: V.VodPlayItem): Promise<string | null> {
  if (it.tmdb) return it.tmdb;
  const k = it.parentKey ?? it.key;
  if (!NUMEROS.has(k)) NUMEROS.set(k, (await V.getVodItem(k).catch(() => null))?.tmdb ?? null);
  return NUMEROS.get(k) ?? null;
}
export async function saltos(it: V.VodPlayItem): Promise<{ modo: string; partes: SkipSeg[] }> {
  const modo = await getSkipMode();
  if (modo === 'off' || (it.kind === 'episode' && (it.season == null || it.episode == null))) return { modo, partes: [] };
  const ep = it.kind === 'episode';
  return { modo, partes: await fetchSkips({ tmdb: await tmdbDe(it), season: ep ? it.season : null, episode: ep ? it.episode : null, durationSec: it.durationSec, item: it }) };
}
export async function trakt(que: 'start' | 'pause' | 'stop', it: V.VodPlayItem, pct: number): Promise<void> {
  if ((await T.traktStatus()).connected) await T.traktScrobble(que, { kind: it.kind, tmdb: await tmdbDe(it), season: it.season, episode: it.episode }, pct);
}
export async function traktVisto(key: string, si: boolean, parentKey?: string, t?: number, e?: number): Promise<void> {
  if (!(await T.traktStatus()).connected) return;
  const tmdb = (await V.getVodItem(parentKey ?? key).catch(() => null))?.tmdb ?? null;
  await T.traktHistory(si, [parentKey ? { kind: 'episode', tmdb, season: t, episode: e } : { kind: 'movie', tmdb }]);
}
let vuelta = 0;
/** Da el código para escribir en trakt.tv/activate y se queda preguntando; al conectar (o vencer) avisa con "trakt". */
export async function conectarTrakt(): Promise<{ codigo: string; donde: string }> {
  const c = await T.traktStartConnect(), v = ++vuelta, hasta = Date.now() + c.expiresIn * 1000;
  let cada = c.interval;
  const pregunta = () => setTimeout(() => void (async () => {
    if (v !== vuelta) return;
    const r = Date.now() > hasta ? 'fail' : await T.traktPollConnect(c);
    if (r === 'slow') cada += 5;
    if (r === 'ok' || r === 'fail') nativo.avisa('trakt', JSON.stringify({ ok: r === 'ok' })); else pregunta();
  })(), cada * 1000);
  pregunta();
  return { codigo: c.userCode, donde: c.url };
}
export const dejarDeConectar = (): void => { vuelta++; };

// ---------- Versión nueva ----------
const AVISO = 'https://github.com/muguiwara23/t-max/releases/latest/download/versions.json';
/** null = no hay nada más nuevo. Se pregunta una vez al día; no se manda ningún dato. */
export async function versionNueva(actual: string, aFuerza: boolean): Promise<{ version: string; notas: string; pagina: string } | null> {
  let j = await getSetting('pcVersion');
  if (aFuerza || shouldCheck(Number((await getSetting('pcVersionCuando')) ?? 0) || null, Date.now())) {
    const r = await fetch(AVISO, { headers: { Accept: 'application/json' } });
    if (r.ok) j = JSON.stringify(((await r.json()) as { apps?: Record<string, unknown> }).apps?.pc ?? null); else if (r.status !== 404) throw new Error(`GitHub respondió ${r.status}`);
    await setSetting('pcVersionCuando', String(Date.now()));
    await setSetting('pcVersion', j ?? '');
  }
  const v = JSON.parse(j || 'null') as { version?: string; notes?: string; page?: string } | null;
  if (!v?.version || !v.page?.startsWith('https://github.com/muguiwara23/t-max/') || compareVersions(v.version, actual) <= 0) return null;
  return { version: v.version, notas: v.notes ?? '', pagina: v.page };
}
