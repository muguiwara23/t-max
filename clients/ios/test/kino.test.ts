import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checked, contract, destination, repoOf, RequestBudget } from '../src/plugins/protocol.ts';
import { lookup, tmdbQuery, MetadataQueue } from '../src/plugins/metadata.ts';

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
