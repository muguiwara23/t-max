import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inQueue, isPluginQueue, publicVideoHeaders } from '../src/plugins/playback-session.ts';
import { DomainPermissions } from '../src/plugins/permissions.ts';

const sample = {
  key: 'plugin.demo:m:one', kind: 'movie' as const, title: 'Prueba', sourceId: 'plugin.demo',
  streamId: 'one', ext: null, plugin: { id: 'demo', item: 'one' },
};
const request = { queue: [sample], index: 0, startAt: null };

test('La segunda ventana solo puede resolver títulos de la cola de un plugin', () => {
  assert.ok(isPluginQueue(JSON.parse(JSON.stringify(request))));
  assert.ok(inQueue(request, 'demo', 'one'));
  assert.ok(!inQueue(request, 'otro', 'one'));
  assert.ok(!inQueue(request, 'demo', 'two'));
  assert.ok(!isPluginQueue({ ...request, index: -1 }));
  assert.ok(!isPluginQueue({ ...request, queue: [] }));
  for (const change of [{ sourceId: 'tv' }, { plugin: null }, { key: 'tv' }, { streamId: 'two' },
    { localUrl: '/local' }, { ext: 'm3u8' }, { headers: {} }, { plugin: { id: 'otro', item: 'one' } }]) {
    assert.ok(!isPluginQueue({ ...request, queue: [sample, { ...sample, ...change }] }));
  }
});

test('Solo se ofrecen cabeceras simples sin rutas, consultas, cookies ni inyección de opciones', () => {
  assert.deepEqual(publicVideoHeaders({ 'user-agent': 'Demo/1.0 (Video)', Origin: 'https://media.test',
    referer: 'https://media.test/', Cookie: 'privado', Authorization: 'privado', Host: 'otro.test' }),
  { 'User-Agent': 'Demo/1.0 (Video)', Origin: 'https://media.test', Referer: 'https://media.test/' });
  for (const referer of ['https://medio.test/a', 'https://medio.test/?v=1', 'http://medio.test', 'https://localhost', 'https://medio.test/,X: 1']) {
    assert.deepEqual(publicVideoHeaders({ referer }), {});
  }
  assert.deepEqual(publicVideoHeaders({ 'User-Agent': 'Demo\r\nX: Y' }), {});
  assert.deepEqual(publicVideoHeaders({ 'User-Agent': 'A', 'user-agent': 'B' }), {});
  assert.deepEqual(publicVideoHeaders(null), {});
});

test('Autorizar un video no autoriza cabeceras y los permisos no pasan a otra instancia', async () => {
  const a = new DomainPermissions(), b = new DomainPermissions();
  assert.ok(await a.request('reproducción', 'medio.test', async () => true));
  assert.ok(!await a.request('cabeceras de video', 'medio.test', async () => false));
  assert.ok(await b.request('cabeceras de video', 'medio.test', async () => true));
  b.close();
  assert.ok(!await b.request('cabeceras de video', 'medio.test', async () => true));
});
