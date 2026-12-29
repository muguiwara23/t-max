import assert from 'node:assert/strict';
import { test } from 'node:test';
import { prefixEnd, streamSummary, authorDoor, declaredRepos, providerInfo, checked, contract, destination, repoOf, RequestBudget } from '../src/plugins/protocol.ts';
import { lookup, tmdbQuery, MetadataQueue, MetadataCache } from '../src/plugins/metadata.ts';

test('Una llamada requiere alias, puerta, método y tipos compatibles', () => {
  const consumes = { cine: { repo: 'demo/test', door: 'movies', calls: ['one'] } };
  const provides = { movies: { types: { Movie: { id: 'number', name: 'string?' } },
    calls: { one: { in: { id: 'number' }, out: 'Movie[]' } } } };
  assert.equal(repoOf('https://demo.test/demo/test/main/plugin.js'), null);
  const d = destination(consumes, 'cine', 'one');
  const c = contract(provides, d.door, d.method);
  assert.equal(c.fn, 'proto_movies_one');
  assert.throws(() => destination(consumes, 'cine', 'other'));
  assert.throws(() => contract(provides, 'other', 'one'));
  assert.throws(() => checked({ id: 3, extra: 4 }, c.input, c.types, true), /bad_input/);
  assert.throws(() => checked([{ id: '3' }], c.output, c.types, false), /bad_output/);
  assert.deepEqual(checked([{ id: 3, extra: 4 }], c.output, c.types, false), [{ id: 3 }]);
  assert.throws(() => checked('x'.repeat(65537), 'string', null, true));
});

test('Los límites se recuperan y se separan por servicio', () => {
  const b = new RequestBudget();
  assert.ok(b.take('a', 1, 100, 0));
  assert.ok(!b.take('a', 1, 100, 99));
  assert.ok(b.take('b', 1, 100, 99));
  assert.ok(b.take('a', 1, 100, 100));
});

test('Metadatos restringe rutas y evita elegir entre títulos ambiguos', async () => {
  for (const path of ['//otro.test', '/movie/../account', '/account', '/movie?x=y']) assert.throws(() => tmdbQuery(path));
  assert.throws(() => tmdbQuery('/movie/1', { api_key: 'x' }));
  assert.equal(tmdbQuery('/search/movie', { query: 'a&b' }), '/search/movie?query=a%26b');
  const get = async (path: string) => path === '/search/movie'
    ? { results: [{ title: 'Día', id: 1, release_date: '1999' }, { title: 'Dia', id: 2, release_date: '2024' }] }
    : { title: 'Día', release_date: '1999' };
  const query = { type: 'movie', title: 'dia' };
  assert.equal(await lookup(query, get), null);
  assert.equal((await lookup({ ...query, year: 1999 }, get))?.ids.tmdb, 1);
});

test('Metadatos agrupa consultas simultáneas, limita la concurrencia y libera errores', async () => {
  const queue = new MetadataQueue();
  let active = 0, peak = 0, count = 0;
  const tasks = Array.from({ length: 32 }, (_, i) => queue.run(String(i % 16), async () => {
    count++;
    peak = Math.max(peak, ++active);
    await Promise.resolve();
    active--;
    return i;
  }));
  const results = await Promise.all(tasks);
  assert.equal(count, 16);
  assert.equal(peak, 4);
  assert.deepEqual(results.slice(0, 16), results.slice(16));
  await assert.rejects(queue.run('0', async () => { throw Error('sin llave'); }));
  assert.equal(await queue.run('0', async () => 'ok'), 'ok');
});

test('La portada puede consultar 21 filas y deja margen al reproducir', async () => {
  const cache = new MetadataCache();
  const load = async () => ({ title: 'Demo' });
  for (let i = 0; i < 38; i++) await cache.read('/tv/' + i, 'tmdb', false, load, 0);
  await assert.rejects(cache.read('más', 'tmdb', false, load, 0), /rate_limited/);
  await cache.read('meta:42', 'meta', true, load, 0);
  await cache.read('/tv/42', 'tmdb', true, load, 0);
  await cache.read('/tv/43', 'tmdb', true, load, 0);
  await assert.rejects(cache.read('/tv/44', 'tmdb', true, load, 0));
  await cache.read('/tv/44', 'tmdb', true, load, 250);
});

test('Caché por caja, sin fallos guardados y con caducidad', async () => {
  const cache = new MetadataCache();
  let calls = 0;
  const load = async () => ({ n: ++calls });
  assert.equal(tmdbQuery('/tv/1', { b: 2, a: 1 }), tmdbQuery('/tv/1', { a: 1, b: 2 }));
  await assert.rejects(cache.read('x', 'tmdb', false, async () => { throw Error('fallo'); }, 0));
  await Promise.all([1, 2].map(() => cache.read('x', 'tmdb', false, load, 0)));
  await cache.read('x', 'tmdb', false, load, 599999);
  assert.equal(calls, 1);
  await cache.read('x', 'tmdb', false, load, 600000);
  await new MetadataCache().read('x', 'tmdb', false, load, 600000);
  assert.equal(calls, 3);
});

test('Una puerta por autor no amplía permisos ni sustituye una llamada individual', () => {
  const group = { author: 'Demo', door: 'movies', calls: ['search'] };
  const spec = { mine: group, aux: { repo: 'Demo/test' } };
  assert.equal(authorDoor(spec, 'mine', 'search').author, 'demo');
  assert.throws(() => authorDoor(spec, 'mine', 'details'));
  assert.throws(() => authorDoor(spec, 'mine', null));
  assert.throws(() => authorDoor({ mine: { ...group, repo: 'demo/test' } }, 'mine'));
  assert.throws(() => destination(spec, 'mine', 'search'));
  assert.deepEqual(declaredRepos(spec), ['demo/test']);
  const provides = { movies: { calls: { search: { out: 'string' } } } };
  assert.ok(providerInfo(provides, 'movies', ['search']));
  assert.ok(!providerInfo(provides, 'movies', ['search', 'details']));
});

test('La prueba de video acepta solo prefijos simples y respeta el límite', () => {
  assert.equal(prefixEnd({ range: 'bytes=0-2047' }, 2048), 2047);
  assert.equal(prefixEnd({ Range: 'bytes=0-2047' }, 1), 0);
  assert.equal(prefixEnd({ RANGE: 'bytes=0-20' }, 100), 20);
  for (const range of ['bytes=0-2,5-7', 'bytes=1-7', 'bytes=0-2\r\nX: 1', 'bytes=0-', 4]) {
    assert.equal(prefixEnd({ range }, 100), null);
  }
  assert.equal(prefixEnd({ range: 'bytes=0-1', Range: 'bytes=0-2' }, 10), null);
});

test('Proveedor y plugin conservan sus formatos distintos sin filtrar valores al registro', () => {
  const types = { Source: { url: 'string', headers: 'Pair[]?' }, Pair: { name: 'string', value: 'string' } };
  const sources = { streams: [{ url: 'oculto', headers: [{ name: 'dato', value: 'privado' }] }] };
  const reply = checked(sources, { streams: 'Source[]' }, types, false);
  assert.deepEqual(reply, sources);
  assert.equal(streamSummary(reply, true), 'Proveedor · enlaces 1 · cabeceras sí · subtítulos 0');
  assert.match(streamSummary({ streams: [], error: 'privado' }, true)!, /enlaces 0 .*indicó error$/);
  assert.equal(streamSummary({ url: 'oculto', headers: { dato: 'privado' }, subtitles: [{}],
    alternatives: [{ ref: 'privado' }], audioTracks: [{}] }, false),
    'Antes de validar · enlaces 1 · cabeceras sí · subtítulos 1 · audios 1 · alternativas 1');
  assert.equal(streamSummary({ scores: [1] }, true), null);
});

test('El diagnóstico del proveedor distingue fallos conocidos sin copiar texto remoto', () => {
  assert.match(streamSummary({ streams: [], error: 'needs_browser' }, true)!, /requiere navegador/);
  assert.match(streamSummary({ streams: [], error: 'dead' }, true)!, /enlace inactivo/);
  assert.doesNotMatch(streamSummary({ streams: [], error: 'dato privado' }, true)!, /privado/);
});

test('Metadatos por TVDB conservan identificadores, créditos y duración sin aceptar resultados ambiguos', async () => {
  const q = { type: 'series', ids: { tvdb: 42 }, lang: 'en' };
  const result = await lookup(q, async (path, params) => {
    if (path === '/find/42') {
      assert.equal(params?.external_source, 'tvdb_id');
      return {tv_results:[{id:7}]};
    }
    assert.equal(path, '/tv/7');
    assert.equal(params?.language, 'en-US');
    return { name:'Demo', episode_run_time:[38], credits: {cast:[{name:'Ejemplo'}]}, vote_average:7 };
  });
  assert.equal(result?.ids.tvdb, 42);
  assert.equal(result?.runtimeMinutes, 38);
  assert.equal(result?.cast[0].name, 'Ejemplo');
  assert.equal(await lookup(q, async () => ({tv_results:[{id:1},{id:2}]})), null);
  assert.equal(await lookup({type:'movie',ids:{tmdb:42}}, async () => { throw Error('not_found'); }), null);
  await assert.rejects(lookup({type:'series',ids:{tvdb:-1}}, async () => assert.fail()), /invalid_request/);
});
