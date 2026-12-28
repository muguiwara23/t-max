import assert from 'node:assert/strict';
import { test } from 'node:test';
import { indexMatches, indexUrl, parseIndex } from '../src/plugins/kino-index.ts';
import { parsePluginManifest } from '../../../packages/core/src/plugins.ts';

const entry = (id: string, name: string, version = '1') => ({
  repo: 'demo/' + id, raw_url: 'https://raw.githubusercontent.com/demo/' + id + '/main/kino-plugin.json',
  branch: 'main', plugin: { id, name, version, hosts: ['medio.test'], entry: 'plugin.js', apiVersion: 31, capabilities: ['home', 'resolve'] },
});
const a = entry('uno', 'Árbol');
const b = entry('dos', 'Barco');
const read = (plugins: unknown[], previous: ReturnType<typeof parseIndex> | null = null) =>
  parseIndex(JSON.stringify({ plugins }), '', previous, parsePluginManifest);

test('El primer índice sin fechas se ordena por nombre y se buscan acentos y autores', () => {
  const v = read([b, a]);
  assert.equal(v.rows[0]?.name, 'Árbol');
  assert.equal(v.rows[0]?.changed, 0);
  assert.ok(indexMatches(v.rows[0]!, 'arbol'));
  assert.ok(indexMatches(v.rows[0]!, 'demo/uno'));
});

test('Las novedades incluyen cambios de versión y altas, y se conservan al releer', () => {
  const first = read([a, b]);
  const plugins = [a, entry('dos', 'Barco', '2'), entry('tres', 'Casa')];
  const next = read(plugins, first);
  assert.deepEqual(next.rows.map(x => x.event), ['Modificado', 'Nuevo', '']);
  assert.deepEqual(read(plugins, next).rows, next.rows);
  assert.equal(read([a, { ...b, updated_at: '2025-01-01' }]).rows[0]?.name, 'Barco');
});

test('El índice no autoriza módulos, ignora origen falso y conserva entradas no admitidas', () => {
  const v = read([a, a, { ...b, raw_url: a.raw_url }, { ...b, plugin: { ...b.plugin, apiVersion: 99 } }]);
  assert.equal(v.skipped, 2);
  assert.ok(v.rows[1]?.unavailable);
  assert.throws(() => read([]));
  assert.throws(() => indexUrl('https://otro.test/demo/test/main/index.json'));
  assert.throws(() => indexUrl('https://raw.githubusercontent.com/demo/test/../index.json'));
});
