// El cerebro de T-Max (packages/core, sin cambios) corriendo dentro del motor de JavaScript de Qt, en su propio hilo.
// Qt le presta la red (nativo.pedir) y recibe los canales por tandas (nativo.canales).
import { chooseFormat, M3uParser, XtreamClient, type HttpClient, type HttpResponse, type M3uEntry } from '../../../packages/core/src/index.ts';

interface Nativo {
  /** `porPedazos`: el cuerpo llega en trozos a `onPedazo` y al final `onFin` recibe un texto vacío. */
  pedir(url: string, headers: Record<string, string>, timeoutMs: number, porPedazos: boolean, onPedazo: (t: string) => void, onFin: (status: number, body: string, error: string) => void): void;
  canales(json: string): void;
  listo(error: string): void;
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
const poner = (f: Fila) => { tanda.push(f); if (tanda.length >= 1000) soltar(); };

async function cargarM3u(url: string): Promise<void> {
  let n = 0;
  const p = new M3uParser({ onEntry: (e: M3uEntry) => poner([e.name, e.attributes['group-title'] || 'Sin grupo', Number(e.attributes['tvg-chno']) || ++n, e.url, e.attributes['tvg-logo'] ?? '']) });
  await new Promise<void>((ok, mal) => nativo.pedir(url, {}, 90000, true, (t) => p.feed(t), (status, _b, error) => {
    if (error) mal(new Error(error));
    else if (status >= 400) mal(new Error(`El servidor respondió ${status}.`));
    else ok();
  }));
  p.end();
}

async function cargarXtream(f: Fuente): Promise<void> {
  const c = new XtreamClient(http, { server: f.url, username: f.usuario ?? '', password: f.clave ?? '' });
  const cuenta = await c.login();
  const formato = chooseFormat('auto', cuenta, { ts: true, hls: true }) ?? 'ts';
  const grupos = new Map((await c.liveCategories()).map((g) => [g.id, g.name] as const));
  let n = 0;
  for (const ch of await c.liveStreams()) {
    poner([ch.name, grupos.get(ch.categoryId ?? '') ?? 'Sin grupo', ch.number ?? ++n, c.liveUrl(ch.sourceChannelId, formato), ch.logo ?? '']);
  }
}

(globalThis as unknown as { cargar: (json: string) => void }).cargar = (json) => {
  const f = JSON.parse(json) as Fuente;
  tanda = [];
  (f.tipo === 'xtream' ? cargarXtream(f) : cargarM3u(f.url)).then(
    () => { soltar(); nativo.listo(''); },
    (e: unknown) => nativo.listo((e instanceof Error ? e.message : String(e)).replace(/^[A-Z_]+: /, '')),
  );
};
