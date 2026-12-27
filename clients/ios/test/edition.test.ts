import assert from 'node:assert/strict';
import { test } from 'node:test';

import { parseProConfig, proSourceId, readEdition } from '../src/edition-model.ts';

const ok = {
  listas: [
    { nombre: 'Casa', tipo: 'dispatcharr', servidor: 'https://iptv.example.test', usuario: 'familia', contrasena: 'x', formato: 'hls' },
    { tipo: 'm3u', url: 'https://lista.example.test/a.m3u', epg: 'https://guia.example.test/g.xml' },
    { tipo: 'stalker', portal: 'http://portal.example.test/c/', mac: '00:1a:79:00:00:01' },
  ],
  actualizar_horas: 12,
};

test('T-MaxPro: lee las tres clases de lista (Dispatcharr = Xtream)', () => {
  const p = parseProConfig(ok);
  assert.deepEqual(p.lists.map((l) => l.type), ['xtream', 'm3u', 'stalker']);
  assert.equal(p.lists[0]!.name, 'Casa');
  assert.equal(p.lists[0]!.config.settings?.format, 'm3u8');
  assert.equal(p.lists[1]!.name, 'Lista 2');
  assert.equal(p.lists[1]!.secrets.m3uUrl, 'https://lista.example.test/a.m3u');
  assert.equal(p.lists[2]!.secrets.mac, '00:1A:79:00:00:01');
  assert.equal(p.lists[2]!.config.settings?.autoRefreshHours, 12);
  assert.equal(proSourceId(0), 'pro-0');
});

test('T-MaxPro: la huella cambia si cambia la lista', () => {
  const a = parseProConfig(ok).fingerprint;
  const b = parseProConfig({ ...ok, listas: [{ ...ok.listas[0], contrasena: 'y' }, ok.listas[1], ok.listas[2]] }).fingerprint;
  assert.notEqual(a, b);
  assert.equal(a, parseProConfig(ok).fingerprint);
});

test('T-MaxPro: errores claros sin mostrar datos', () => {
  assert.throws(() => parseProConfig({}), /listas/);
  assert.throws(() => parseProConfig({ listas: [{ tipo: 'xtream', servidor: 'a' }] }), /Lista 1 \(xtream\)/);
  assert.throws(() => parseProConfig({ listas: [{ tipo: 'stalker', portal: 'p', mac: 'nope' }] }), /mac/);
  assert.throws(() => parseProConfig({ listas: [{ tipo: 'otra' }] }), /tipo/);
});

test('T-Max normal: edition.json con pro null (o mal escrito) no activa nada', () => {
  assert.equal(readEdition({ pro: null }), null);
  assert.equal(readEdition({ pro: { listas: [] } }), null);
  assert.notEqual(readEdition({ pro: ok }), null);
});

test('El repositorio nunca guarda listas: edition.json dice pro null', async () => {
  const { readFileSync } = await import('node:fs');
  const json = JSON.parse(readFileSync(new URL('../src/edition.json', import.meta.url), 'utf8'));
  assert.equal(json.pro, null);
});

test('T-MaxPro: plugins integrados desde TMAX_PRO_PLUGINS', async () => {
  const { parseProPlugins, readProPlugins } = await import('../src/edition-model.ts');
  assert.deepEqual(parseProPlugins('https://a.test/m.json\n https://b.test/x/manifest.json, https://a.test/m.json'), ['https://a.test/m.json', 'https://b.test/x/manifest.json']);
  assert.deepEqual(parseProPlugins('["https://a.test/m.json"]'), ['https://a.test/m.json']);
  assert.deepEqual(parseProPlugins(''), []);
  assert.throws(() => parseProPlugins('a.test/m.json'), /Plugin 1/);
  const pro = { listas: [{ tipo: 'm3u', url: 'https://lista.test/a.m3u' }] };
  assert.deepEqual(readProPlugins({ pro, proPlugins: ['https://a.test/m.json'] }), ['https://a.test/m.json']);
  assert.deepEqual(readProPlugins({ pro: null, proPlugins: ['https://a.test/m.json'] }), [], 'T-Max normal nunca instala plugins integrados');
});
