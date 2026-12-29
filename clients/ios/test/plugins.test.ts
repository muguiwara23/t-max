// La caja de plugins y el plugin de Internet Archive, sin internet: la "red" son respuestas inventadas.
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

import { DomainPermissions, formProblem } from '../src/plugins/permissions.ts';
import { centerTab, tabOffset } from '../src/plugins/tab-scroll.ts';
import { hostAllowed, normalizeEpisodes, normalizeItems, normalizePage, normalizeRows, normalizeStream, parsePluginManifest } from '../../../packages/core/src/plugins.ts';
import { SANDBOX_HTML, SANDBOX_RUNTIME } from '../src/plugins/sandbox.ts';

const PLUGIN_DIR = new URL('../../../plugins/internet-archive/', import.meta.url);

type Reply = { status: number; body: string; binary?: boolean };

/** Arranca la caja en un contexto aislado y hace de "app": revisa sitios y contesta las peticiones. */
function boot(code: string, hosts: string[], net: (url: string, request: Record<string, unknown>) => Reply, settings: Record<string, string> = {}, engine?: 'kino', catalog = false, apiVersion = 37, store: Record<string, string> = {}, provider = false) {
  const handlers: ((e: { data: string }) => void)[] = [];
  const asked: string[] = [];
  const waits = new Map<number, (v: { ok: boolean; value?: unknown; error?: string }) => void>();
  let loaded!: (m: Record<string, unknown>) => void;
  const ready = new Promise<Record<string, unknown>>((r) => (loaded = r));
  const toBox = (m: unknown) => setTimeout(() => handlers.forEach((h) => h({ data: JSON.stringify(m) })), 0);
  const fromBox = (s: string) => {
    const m = JSON.parse(s) as Record<string, unknown>;
    if (m.t === 'ready') toBox({ t: 'load', code, engine, catalog, apiVersion, settings, store, provider, device: 'tv' });
    else if (m.t === 'store') {
      if (m.value == null) delete store[String(m.key)]; else store[String(m.key)] = String(m.value);
    }
    else if (m.t === 'loaded' || m.t === 'loadError') loaded(m);
    else if (m.t === 'fetch') {
      const url = String(m.url);
      asked.push(url);
      if (!hostAllowed(url, hosts)) return toBox({ t: 'fetched', id: m.id, ok: false, error: 'bloqueado' });
      const r = net(url, m);
      toBox({ t: 'fetched', id: m.id, ok: true, status: r.status, url, headers: {}, binary: r.binary, body: r.body });
    } else if (m.t === 'result') waits.get(Number(m.id))?.(m as never);
  };
  const win = { ReactNativeWebView: { postMessage: fromBox }, addEventListener: (_: string, h: (e: { data: string }) => void) => handlers.push(h) };
  const ctx = vm.createContext({ window: win, document: { addEventListener: () => {} }, setInterval, clearInterval, setTimeout, console, Blob, DecompressionStream, TextDecoder, TextEncoder, btoa, crypto });
  vm.runInContext(SANDBOX_RUNTIME, ctx);
  let n = 0;
  const call = (method: string, ...args: unknown[]) =>
    new Promise<unknown>((res, rej) => {
      const id = ++n;
      waits.set(id, (v) => (v.ok ? res(v.value) : rej(new Error(v.error))));
      toBox({ t: 'call', id, method, args });
    });
  return { ready, call, asked };
}

test('la página de la caja no tiene red propia (CSP sin conexiones)', () => {
  assert.match(SANDBOX_HTML, /default-src 'none'/);
  assert.doesNotMatch(SANDBOX_HTML, /connect-src/);
});

test('caja: un plugin no puede salir a sitios que no declaró', async () => {
  const code = `tmax.register({ async probar() { try { await tmax.fetch('https://otro.test/x'); return 'salió'; } catch (e) { return 'bloqueado'; } } });`;
  const box = boot(code, ['ok.test'], () => ({ status: 200, body: '' }));
  assert.equal((await box.ready).t, 'loaded');
  assert.equal(await box.call('probar'), 'bloqueado');
  assert.deepEqual(box.asked, ['https://otro.test/x']);
});

test('caja: un plugin con error de sintaxis avisa en vez de colgarse', async () => {
  const box = boot('esto no es javascript (', ['ok.test'], () => ({ status: 200, body: '' }));
  assert.equal((await box.ready).t, 'loadError');
});

// ---- Internet Archive con un archive.org inventado ----

const DOCS = [
  { identifier: 'pelicula_uno_1925', title: 'La Película Uno', year: '1925', description: '<b>Muda</b> y clásica', subject: ['Comedia'] },
  { identifier: 'caricatura_dos', title: 'Caricatura Dos', year: 1929 },
  { identifier: 'id con espacios', title: 'Inválido' },
];
const META = {
  files: [
    { name: 'Pelicula.avi', source: 'original', length: '3600' },
    { name: 'Pelicula.mp4', source: 'derivative', original: 'Pelicula.avi', format: 'h.264', length: '3601.5' },
    { name: 'Pelicula_512kb.mp4', source: 'derivative', original: 'Pelicula.avi', format: '512Kb MPEG4' },
    { name: 'Pelicula.spa.srt', source: 'original' },
    { name: 'S01E02 - Segundo.mp4', source: 'original', format: 'h.264' },
    { name: 'S01E01 - Primero.mp4', source: 'original', format: 'h.264' },
  ],
  metadata: { title: 'La Película Uno' },
};

function fakeArchive(url: string): Reply {
  if (url.startsWith('https://archive.org/advancedsearch.php')) return { status: 200, body: JSON.stringify({ response: { docs: DOCS } }) };
  if (url.endsWith('/metadata')) return { status: 200, body: JSON.stringify({ result: { title: 'La Película Uno', year: '1925', description: 'Ficha', subject: ['Comedia', 'Muda'] } }) };
  if (url.startsWith('https://archive.org/metadata/')) return { status: 200, body: JSON.stringify(META) };
  return { status: 404, body: '' };
}

async function archiveBox(settings: Record<string, string> = {}) {
  const manifest = parsePluginManifest(JSON.parse(readFileSync(new URL('manifest.json', PLUGIN_DIR), 'utf8')), 'https://plugins.ejemplo.test/internet-archive/manifest.json');
  const code = readFileSync(new URL('plugin.js', PLUGIN_DIR), 'utf8');
  const box = boot(code, manifest.hosts, fakeArchive, settings);
  assert.equal((await box.ready).t, 'loaded');
  return { box, manifest };
}

test('Internet Archive: el manifiesto es válido', () => {
  const m = parsePluginManifest(JSON.parse(readFileSync(new URL('manifest.json', PLUGIN_DIR), 'utf8')), 'https://plugins.ejemplo.test/internet-archive/manifest.json');
  assert.equal(m.id, 'internet-archive');
  assert.equal(m.entryUrl, 'https://plugins.ejemplo.test/internet-archive/plugin.js');
  assert.deepEqual(m.hosts, ['archive.org', '*.archive.org']);
});

test('Internet Archive: inicio con dos filas y "Ver más"', async () => {
  const { box } = await archiveBox();
  const rows = normalizeRows(await box.call('home'));
  assert.deepEqual(rows.map((r) => r.id), ['films', 'cartoons']);
  assert.equal(rows[0]!.items.length, 2, 'el identificador inválido se descarta');
  assert.equal(rows[0]!.items[0]!.year, 1925);
  assert.equal(rows[0]!.items[0]!.description, 'Muda y clásica');
  assert.ok(rows[0]!.more);
  const page = (await box.call('browse', 'films', null)) as { items: unknown[]; next: string | null };
  assert.equal(page.next, null);
  assert.ok(box.asked.every((u) => hostAllowed(u, ['archive.org', '*.archive.org'])));
});

test('Internet Archive: búsqueda descarta lo que no se parece', async () => {
  const { box } = await archiveBox();
  const found = (await box.call('search', 'película uno: edición especial')) as { id: string }[];
  assert.deepEqual(found.map((x) => x.id), ['pelicula_uno_1925']);
  const q = decodeURIComponent(box.asked.at(-1)!);
  assert.match(q, /title:\(película uno\)/);
});

test('Internet Archive: reproducir el mejor mp4 con sus subtítulos', async () => {
  const { box, manifest } = await archiveBox();
  const s = normalizeStream(await box.call('resolve', 'pelicula_uno_1925'), manifest.hosts);
  assert.equal(s.url, 'https://archive.org/download/pelicula_uno_1925/Pelicula.mp4');
  assert.equal(s.subtitles.length, 1);
  assert.equal(s.subtitles[0]!.lang, 'es');
  assert.equal(s.durationSec, 3602);
});

test('Internet Archive: un item de varios videos da episodios en orden', async () => {
  const { box } = await archiveBox();
  const eps = normalizeEpisodes(await box.call('episodes', 'pelicula_uno_1925'));
  assert.deepEqual(eps.map((e) => e.title), ['Pelicula', 'Primero', 'Segundo']);
  const s = await box.call('resolve', eps[2]!.id);
  assert.equal((s as { url: string }).url, 'https://archive.org/download/pelicula_uno_1925/S01E02%20-%20Segundo.mp4');
});

test('Internet Archive: una dirección propia que es un solo item sale como serie', async () => {
  const { box } = await archiveBox({ url1: 'https://archive.org/details/pelicula_uno_1925', cat1: 'Mi colección' });
  const rows = normalizeRows(await box.call('home'));
  assert.equal(rows[0]!.title, 'Mi colección');
  // El archive.org inventado contesta lo mismo a todo, así que la "colección" sí tiene cosas: salen como películas.
  assert.equal(rows[0]!.items[0]!.type, 'movie');
});

test('Internet Archive: la misma película en varias calidades → la mejor, no la primera', async () => {
  const manifest = parsePluginManifest(JSON.parse(readFileSync(new URL('manifest.json', PLUGIN_DIR), 'utf8')), 'https://plugins.ejemplo.test/m.json');
  const o = (name: string, format: string, size: number, extra = {}) => ({ name, source: 'original', format, size: String(size), length: '372', ...extra });
  const d = (name: string, original: string, size: number, extra = {}) => ({ name, source: 'derivative', original, format: '512Kb MPEG4', size: String(size), length: '372', ...extra });
  const files = [
    o('X_64k.mp4', 'MPEG4', 2_300_000), o('X_256k.mp4', 'MPEG4', 14_600_000), o('X_DVD.mpeg', 'MPEG2', 280_300_000), o('X_VCD.mpg', 'MPEG1', 62_000_000),
    d('X_64k_512kb.mp4', 'X_64k.mp4', 25_000_000, { height: '120' }), d('X_256k_512kb.mp4', 'X_256k.mp4', 25_100_000, { height: '240' }),
    d('X_DVD_512kb.mp4', 'X_DVD.mpeg', 25_800_000, { height: '480' }),
    { name: 'A_corto.mp4', source: 'original', format: 'h.264', size: '9000000', length: '60' },
  ];
  const pick = async (list: unknown[]) => {
    const box = boot(readFileSync(new URL('plugin.js', PLUGIN_DIR), 'utf8'), manifest.hosts, () => ({ status: 200, body: JSON.stringify({ files: list }) }));
    await box.ready;
    return ((await box.call('resolve', 'x')) as { url: string }).url.split('/').pop();
  };
  // "A_corto.mp4" va primero por nombre y dura otra cosa: no se mezcla con las demás.
  assert.equal(await pick(files), 'A_corto.mp4');
  assert.equal(await pick(files.slice(0, -1)), 'X_DVD_512kb.mp4');
  // Sin alturas: gana una que no sea la chiquita.
  assert.equal(await pick(files.slice(0, -1).map((f) => ({ ...f, height: undefined }))), 'X_256k.mp4');
  // Si solo existe la chiquita, se usa.
  assert.equal(await pick(files.slice(0, 1)), 'X_64k.mp4');
});

test('Kino: referencias de catálogo, búsqueda, capítulos y reproducción', async () => {
  const code = `
    const book = { kind: 'podcast', id: 'local', ref: 'libro:1', title: 'Cuentos' };
    export async function home() {
      return [{ id: 'fila', title: 'Audio', items: [book, { ...book, ref: 'disco', kind: 'music' }] }];
    }
    export async function search({ q }) { return q === book.title ? [book] : []; }
    export async function episodes(ref) {
      return { episodes: [{ ref: ref + ':2', season: 1, number: 2, title: 'Dos', durationMs: 64000 }] };
    }
    export async function resolve(ref) { return { url: 'https://medio.test/' + ref }; }
  `;
  const box = boot(code, ['medio.test'], () => assert.fail('Red inesperada'), {}, 'kino');
  assert.equal((await box.ready).t, 'loaded');
  const [row] = normalizeRows(await box.call('home'));
  assert.deepEqual(row.items.map(i => i.type), ['series', 'series']);
  assert.deepEqual(normalizeItems(await box.call('search', 'Cuentos')), [row.items[0]]);
  const [chapter] = normalizeEpisodes(await box.call('episodes', row.items[0].id));
  assert.equal(chapter.episode, 2);
  assert.equal(chapter.durationSec, 64);
  assert.equal(normalizeStream(await box.call('resolve', chapter.id), ['medio.test']).url, 'https://medio.test/libro:1:2');
});

test('Kino: película, permiso de red y rechazo de fuentes DRM', async () => {
  const box = boot(`
    export async function resolve(ref) {
      if (ref === 'protegido') return { drm: {} };
      const r = await kino.fetch('https://' + ref + '/video');
      return { url: r.url, durationMs: 90500 };
    }
  `, ['medio.test'], () => ({ status: 200, body: '' }), {}, 'kino');
  assert.equal((await box.ready).t, 'loaded');
  assert.equal(normalizeStream(await box.call('resolve', 'medio.test'), ['medio.test']).durationSec, 91);
  await assert.rejects(box.call('resolve', 'otro.test'), /bloqueado/);
  await assert.rejects(box.call('resolve', 'protegido'), /no compatible/);
});

test('Kino 35: configuración de módulo, búsqueda por autor y caché por caja', async () => {
  const code = `
    export const options = { title: 'Relatos', artist: 'María' };
    export async function search({ q }) {
      const r = await kino.fetch('https://medio.test/info');
      kino.storage.set('dato', r.json().id, { ttlMs: 60000 });
      kino.log.report('prueba');
      return kino.rank.filterRelevant([{ ...options, ref: kino.storage.get('dato') }], q, x => [x.title, x.artist]);
    }
    export function resolve() {
      const keys = kino.storage.keys();
      kino.storage.remove('dato');
      return { url: 'https://medio.test/' + keys.length };
    }
  `;
  const box = boot(code, ['medio.test'], () => ({ status: 200, body: '{"id":"uno"}' }), {}, 'kino');
  assert.equal((await box.ready).t, 'loaded');
  assert.equal(normalizeItems(await box.call('search', 'maria'))[0].id, 'uno');
  for (const n of [1, 0]) {
    assert.equal(normalizeStream(await box.call('resolve'), ['medio.test']).url, 'https://medio.test/' + n);
  }
});

test('Kino: importa gzip verificado, aísla los índices y rechaza archivos alterados', async () => {
  const data = gzipSync(JSON.stringify({ upsert: [{ id: 'uno', title: 'Animación' }], summary: { count: 1 } }));
  const digest = createHash('sha256').update(data).digest('hex');
  const code = `
    async function home() {
      const { job } = await kino.catalog.importFile({ url: 'https://medio.test/lista', gzip: true, sha256: '${digest}' });
      const status = await kino.catalog.importStatus(job);
      return [{ id: 'fila', title: String(status.result.summary.count), items: await kino.catalog.get(['uno']) }];
    }
    async function search({ q }) { return kino.catalog.search({ q, offset: 0, limit: 10 }); }
    function resolve() { return { url: 'https://medio.test/uno' }; }
    export { home, search, resolve };
  `;
  const start = (body: string) => boot(code, ['medio.test'], () => ({ status: 200, body }), {}, 'kino', true);
  const first = start(data.toString('latin1'));
  const other = start('alterado');
  for (const box of [first, other]) assert.equal((await box.ready).t, 'loaded');
  assert.equal(normalizeRows(await first.call('home'))[0].title, '1');
  assert.equal(normalizePage(await first.call('search', 'animacion')).items[0].id, 'uno');
  assert.equal(normalizePage(await other.call('search', 'animacion')).items.length, 0);
  await assert.rejects(other.call('home'), /SHA-256/);
});

test('Radio abre una estación directamente y acepta varios bloques de exportación', async () => {
  const code = `
    function label() { return 'Estación'; }
    export { label };
    export function home() {
      return [{ id: 'top', title: label(), items: [{ ref: 'st:uno', title: label(), kind: 'music' }] }];
    }
    function episodes() { return []; }
    function resolve() { return { url: 'https://medio.test/audio' }; }
    export { episodes, resolve };
  `;
  const box = boot(code, [], () => assert.fail(), {}, 'kino', false, 35);
  assert.equal((await box.ready).t, 'loaded');
  assert.equal(normalizeRows(await box.call('home'))[0].items[0].type, 'movie');
});

test('Tu servidor mantiene su sesión en memoria y admite una petición JSON', async () => {
  const code = `
    export async function resolve() {
      kino.storage.set('id', kino.crypto.uuid());
      const r = await kino.fetch('https://casa.test/auth', { method: 'POST', body: { json: {} } });
      return { url: r.json().url, id: kino.storage.get('id') };
    }
  `;
  const box = boot(code, ['casa.test'], () => ({ status: 200, body: '{"url":"https://casa.test/video"}' }), {}, 'kino', false, 7);
  assert.equal((await box.ready).t, 'loaded');
  const result = await box.call('resolve') as { id: string; url: string };
  assert.equal(result.id.length, 36);
  assert.equal(result.url, 'https://casa.test/video');
});

test('Pestañas: ambas flechas alcanzan los extremos y el cambio de tamaño conserva la selección visible', () => {
  assert.equal(tabOffset(800, 400, 0, -1), 0);
  assert.equal(tabOffset(800, 400, 0, 1), 320);
  assert.equal(tabOffset(800, 400, 320, 1), 400);
  assert.equal(tabOffset(800, 400, 400, -1), 80);
  assert.equal(centerTab(800, 400, 350, 100), 200);
  assert.equal(centerTab(800, 200, 700, 100), 600);
  assert.equal(centerTab(800, 900, 700, 100), 0);
});

for (const apiVersion of [6, 9, 13, 20, 31]) {
  test(`Kino API ${apiVersion}: catálogo, búsqueda y reproducción con dominio declarado`, async () => {
    const code = `
      const movie = { ref: 'uno', title: 'Corto ' + kino.pluginApiVersion, kind: 'movie' };
      export const home = async () => [{ id: 'fila', title: 'Cortos', items: [movie] }];
      export const search = ({ q }) => q === movie.title ? [movie] : [];
      export const resolve = (ref, options) => ({ url: 'https://medio.test/' + ref });
    `;
    const box = boot(code, ['medio.test'], () => assert.fail(), {}, 'kino', false, apiVersion);
    assert.equal((await box.ready).t, 'loaded');
    const movie = normalizeRows(await box.call('home'))[0].items[0];
    assert.equal(movie.title, 'Corto ' + apiVersion);
    assert.deepEqual(normalizeItems(await box.call('search', movie.title)), [movie]);
    assert.equal(normalizeStream(await box.call('resolve', movie.id), ['medio.test']).url, 'https://medio.test/uno');
  });
}

test('Kino: canales paginados y búsqueda sin portada propia', async () => {
  const code = `
    export function liveCategories() { return [{ id: 'live', title: 'En vivo' }]; }
    export function liveChannels({ categoryId, cursor }) {
      if (categoryId !== 'live') throw Error('Categoría equivocada');
      return { items: [{ title: 'Canal', ref: cursor || 'uno', logo: 'https://medio.test/logo' }], next: cursor ? null : 'dos' };
    }
    export function liveSearch({ query }) { return [{ title: query, ref: 'uno' }]; }
    export function resolve(ref) { return { url: 'https://medio.test/' + ref }; }
  `;
  const box = boot(code, ['medio.test'], () => assert.fail(), {}, 'kino', false, 13);
  assert.equal((await box.ready).t, 'loaded');
  const [row] = normalizeRows(await box.call('home'));
  assert.equal(row.more, true);
  assert.equal(row.items[0].poster, 'https://medio.test/logo');
  const page = normalizePage(await box.call('browse', row.id, 'dos'));
  assert.equal(page.items[0].id, 'dos');
  assert.equal(normalizeItems(await box.call('search', 'Canal'))[0].title, 'Canal');
});

test('Dominios: permitir, denegar, revocar y separar por operación y sesión', async () => {
  const a = new DomainPermissions(), b = new DomainPermissions();
  let prompts = 0;
  const yes = async () => { prompts++; return true; };
  const no = async () => { prompts++; return false; };
  const request = () => a.request('consulta', 'medio.test', yes);
  assert.deepEqual(await Promise.all([request(), request()]), [true, true]);
  assert.equal(prompts, 1);
  assert.equal(await a.request('reproducción', 'medio.test', no), false);
  assert.equal(await a.request('reproducción', 'medio.test', yes), false);
  assert.equal(await b.request('consulta', 'medio.test', no), false);
  assert.equal(prompts, 3);
  for (const d of a.list()) a.forget(d.key);
  assert.equal(await a.request('consulta', 'medio.test', no), false);
  assert.equal(await a.request('reproducción', 'medio.test', yes), true);
  assert.equal(prompts, 5);
  const pending = a.request('consulta', 'segundo.test', yes);
  a.close();
  assert.equal(await pending, false);
  assert.deepEqual(a.list(), []);
});

test('Kino separa motor y módulo, respeta el cursor y no inyecta opciones en resolve', async () => {
  const box = boot(`
    export function search({q, cursor}) {
      return { items: [{ref: cursor, title: kino.rank.shortQuery(q)}], next: 'fin' };
    }
    export function resolve(ref, opts) {
      return {url: [kino.device, kino.apiVersion, kino.pluginApiVersion, typeof opts, typeof kino.config.get('falta')].join('/')};
    }
  `, [], () => assert.fail(), {}, 'kino', false, 10);
  assert.equal((await box.ready).t, 'loaded');
  assert.deepEqual(await box.call('search', 'Título — parte', 'dos'), {
    items: [{ id: 'dos', ref: 'dos', title: 'Título', type: 'movie' }], next: 'fin',
  });
  assert.deepEqual(await box.call('resolve', 'uno'), { url: 'tv/37/10/undefined/undefined' });
});

test('Kino conserva la caducidad tras reiniciar y rechaza plazos inválidos sin borrar', async () => {
  const store: Record<string, string> = {};
  const open = () => boot(`
    export function resolve(ref) {
      if (ref === 'set') kino.storage.set('k', 'dato', { ttlMs: 60000 });
      if (ref === 'invalid') kino.storage.set('k', 'cambio', { ttlMs: -1 });
      return { url: kino.storage.get('k'), keys: kino.storage.keys() };
    }
  `, [], () => assert.fail(), {}, 'kino', false, 20, store);
  const one = open();
  await one.ready;
  await one.call('resolve', 'set');
  await assert.rejects(one.call('resolve', 'invalid'), /ttlMs/);
  const two = open();
  await two.ready;
  assert.deepEqual(await two.call('resolve', 'get'), { url: 'dato', keys: ['k'] });
  store.k = '@tmax:ttl:[1,"dato"]';
  const three = open();
  await three.ready;
  assert.deepEqual(await three.call('resolve', 'get'), { url: null, keys: [] });
});

test('Kino solo publica las funciones de protocolo del proveedor', async () => {
  const box = boot(`
    export function proto_movies_one(arg) { return arg.id; }
    export function internal() { return 2; }
  `, [], () => assert.fail(), {}, 'kino', false, 20, {}, true);
  assert.equal((await box.ready).t, 'loaded');
  assert.equal(await box.call('proto_movies_one', { id: 7 }), 7);
  await assert.rejects(box.call('internal'), /no sabe hacer/);
});

test('Kino admite alias en el bloque de exportaciones y conserva el nombre público', async () => {
  const box = boot(`
    function search2({q}) { return [{ ref: 'uno', title: q }]; }
    function play() { return {url: 'https://medio.test/demo'}; }
    export {
      search2 as search,
      play as resolve,
    }
  `, [], () => assert.fail(), {}, 'kino');
  assert.equal((await box.ready).t, 'loaded');
  assert.deepEqual(await box.call('search', 'Demo'), [{ id: 'uno', ref: 'uno', title: 'Demo', type: 'movie' }]);
  await assert.rejects(box.call('search2'), /no sabe hacer/);
});

test('Kino muestra el mensaje para la persona y evita exponer la dirección interna', async () => {
  const box = boot(`
    export function resolve() {
      throw kino.error('not_found', 'https://medio.test/video', { userMessage: 'Sin fuentes' });
    }
  `, [], () => assert.fail(), {}, 'kino');
  await box.ready;
  await assert.rejects(box.call('resolve', 'uno'), { message: 'Sin fuentes' });
});

test('Kino codifica formularios con espacios, acentos y caracteres reservados', async () => {
  const box = boot(`
    export async function home() {
      await kino.fetch('https://medio.test/catalog', { method: 'POST', body: { form: { q: 'día & sol', page: 2 } } });
      return [];
    }
    export function resolve() {}
  `, ['medio.test'], (_, request) => {
    assert.equal(request.method, 'POST');
    assert.equal(request.body, 'q=d%C3%ADa+%26+sol&page=2');
    assert.equal(formProblem(true, true, request.body, request.headers), null);
    return { status: 200, body: '' };
  }, {}, 'kino');
  await box.ready;
  await box.call('home');
  assert.equal(box.asked.length, 1);
});

test('Kino rechaza formularios sin dominio declarado, fuera de PC o inválidos', () => {
  const headers = { 'content-type': 'application/x-www-form-urlencoded; charset=UTF-8' };
  assert.equal(formProblem(true, true, 'q=a', headers), null);
  assert.ok(formProblem(false, true, 'q=a', headers));
  assert.ok(formProblem(true, false, 'q=a', headers));
  assert.ok(formProblem(true, true, 'q=a', {}));
  for (const body of ['q=a\nb', 'q=%ff%', 'a'.repeat(65537), null]) assert.ok(formProblem(true, true, body, headers));
});

test('Autorizar GET no concede permiso para enviar un formulario', async () => {
  const p = new DomainPermissions();
  assert.ok(await p.request('consulta', 'medio.test', async () => true));
  assert.equal(await p.request('envío de formulario', 'medio.test', async () => false), false);
  assert.equal(p.list().length, 2);
});

test('Kino respeta el plazo de consulta y carga exportaciones let y var', async () => {
  const box = boot(`
    export let home = async () => { await kino.fetch('https://medio.test/info', { timeoutMs: 2500 }); return []; };
    export var resolve = () => ({ url: 'https://medio.test/archivo' });
  `, ['medio.test'], (_, request) => {
    assert.equal(request.timeoutMs, 2500);
    return { status: 200, body: '' };
  }, {}, 'kino');
  assert.equal((await box.ready).t, 'loaded');
  await box.call('home');
  assert.equal(box.asked.length, 1);
});

test('Kino solicita una muestra al puente desde API 14 y distingue respuestas completas', async () => {
  const code = `export async function resolve() {
    const r = await kino.fetch('https://medio.test/sample', { maxBytes: 2048, headers: { Range: 'bytes=0-2047' } });
    return { url: r.url, flag: String(r.truncated) };
  }`;
  for (const api of [13, 14, 31]) {
    const box = boot(code, ['medio.test'], (_, request) => {
      assert.equal(request.maxBytes, api >= 14 ? 2048 : undefined);
      return { status: 206, body: 'abc' };
    }, {}, 'kino', false, api);
    assert.equal((await box.ready).t, 'loaded');
    const value = await box.call('resolve', 'item') as { flag: string };
    assert.equal(value.flag, api >= 14 ? 'false' : 'undefined');
  }
});

test('Kino admite módulos con exportación predeterminada y respeta exportaciones explícitas', async () => {
  const box = boot(`
    export function search() { return [{ref:'uno', title:'Una'}]; }
    export default { search() { return []; }, resolve(ref) { return {url:'https://medio.test/'+ref}; } };
  `, ['medio.test'], () => assert.fail(), {}, 'kino');
  assert.equal((await box.ready).t, 'loaded');
  assert.equal(normalizeItems(await box.call('search', 'Una'))[0].id, 'uno');
  assert.equal((await box.call('resolve', 'uno') as {url: string}).url, 'https://medio.test/uno');
});

test('Kino conserva bytes arbitrarios, UTF-8 y el marcador de lectura sin distinguir mayúsculas', async () => {
  const box = boot(`
    export async function resolve(ref) {
      const r = await kino.fetch('https://medio.test/' + ref, ref === 'bytes' ? {} : {stopAt: ref});
      return { url:r.url, text:r.text(), data:r.base64(), cut:r.truncated };
    }
  `, ['medio.test'], (url) => url.endsWith('/bytes')
    ? { status: 200, body: String.fromCharCode(0, 255, 128), binary: true }
    : { status: 200, body:'México</HeAd>resto' }, {}, 'kino');
  assert.equal((await box.ready).t, 'loaded');
  const r = await box.call('resolve', '</head>') as {text:string;data:string;cut:boolean};
  assert.equal(r.text, 'México</HeAd>');
  assert.equal(r.data, Buffer.from(r.text).toString('base64'));
  assert.equal(r.cut, true);
  assert.equal((await box.call('resolve', 'bytes') as {data:string}).data, 'AP+A');
  await assert.rejects(box.call('resolve', 'a'.repeat(33)), /Marcador/);
  assert.equal(box.asked.length, 2);
});

test('Kino envía HEAD y redirección manual y omite stopAt antes de API 14', async () => {
  const box = boot(`
    export async function resolve() {
      const r = await kino.fetch('https://medio.test/demo', {method:'HEAD',redirect:'manual',stopAt:'a'});
      return {url:r.url,status:r.status};
    }
  `, ['medio.test'], (_, m) => {
    assert.equal(m.method, 'HEAD');
    assert.equal(m.manual, true);
    assert.equal(m.stopAt, undefined);
    return {status:302,body:''};
  }, {}, 'kino', false, 13);
  assert.equal((await box.ready).t, 'loaded');
  assert.equal((await box.call('resolve') as {status:number}).status, 302);
});

test('Canales de varias categorías conservan las filas que sí respondieron', async () => {
  const box = boot(`
    export function liveCategories() { return ['a','b','c','c'].map(id => ({id,title:id})); }
    export function liveChannels({categoryId}) {
      if (categoryId === 'b') throw Error('No disponible');
      return [{title:'Canal',ref:categoryId}];
    }
    export function resolve() { return {url:'https://medio.test/live'}; }
  `, ['medio.test'], () => assert.fail(), {}, 'kino');
  assert.equal((await box.ready).t, 'loaded');
  assert.deepEqual(normalizeRows(await box.call('home')).map(r => r.id), ['live:a','live:c']);
});
