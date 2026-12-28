// Plugins: manifiesto, sitios permitidos y limpieza de respuestas. Datos inventados (dominios .test).
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  hostAllowed,
  isNewerVersion,
  normalizeEpisodes,
  normalizeItems,
  normalizePage,
  normalizeRows,
  normalizeStream,
  parsePluginManifest,
  resolveUrl,
} from '../src/plugins.ts';

const MANIFEST_URL = 'https://plugins.ejemplo.test/archivo/manifest.json';

test('manifiesto válido: resuelve el código y el ícono junto al manifiesto', () => {
  const m = parsePluginManifest(
    { tmaxPlugin: 1, id: 'Archivo-Test', name: 'Archivo', version: '1.0.2', entry: 'plugin.js', icon: './icon.png', hosts: ['videos.ejemplo.test', '*.videos.ejemplo.test'], settings: [{ key: 'url1', label: 'Dirección 1', type: 'url' }, { key: 'bad key', label: 'x' }] },
    MANIFEST_URL,
  );
  assert.equal(m.id, 'archivo-test');
  assert.equal(m.entryUrl, 'https://plugins.ejemplo.test/archivo/plugin.js');
  assert.equal(m.iconUrl, 'https://plugins.ejemplo.test/archivo/icon.png');
  assert.deepEqual(m.hosts, ['videos.ejemplo.test', '*.videos.ejemplo.test']);
  assert.deepEqual(m.settings.map((s) => s.key), ['url1']);
});

test('manifiesto inválido: mensajes claros', () => {
  assert.throws(() => parsePluginManifest({ id: 'x1', name: 'X', entry: 'a.js', hosts: ['a.test'] }, MANIFEST_URL), /tmaxPlugin/);
  assert.throws(() => parsePluginManifest({ tmaxPlugin: 99, id: 'x1', name: 'X', entry: 'a.js', hosts: ['a.test'] }, MANIFEST_URL), /más nueva/);
  assert.throws(() => parsePluginManifest({ tmaxPlugin: 1, id: 'x1', name: 'X', entry: 'a.js', hosts: [] }, MANIFEST_URL), /hosts/);
  assert.throws(() => parsePluginManifest({ tmaxPlugin: 1, id: 'x1', name: 'X', entry: 'a.js', hosts: ['*'] }, MANIFEST_URL), /no válido/);
  assert.throws(() => parsePluginManifest({ tmaxPlugin: 1, id: 'x1', name: 'X', entry: 'a.js', hosts: ['a.test'] }, 'ftp://a.test/m.json'), /http/);
});

test('sitios permitidos: exacto y subdominios, sin usuario ni otros esquemas', () => {
  const hosts = ['videos.ejemplo.test', '*.cdn.ejemplo.test'];
  assert.ok(hostAllowed('https://videos.ejemplo.test/a.mp4', hosts));
  assert.ok(hostAllowed('http://n1.cdn.ejemplo.test:8080/a.mp4', hosts));
  assert.ok(!hostAllowed('https://cdn.ejemplo.test/a.mp4', hosts));
  assert.ok(!hostAllowed('https://malo.test/videos.ejemplo.test', hosts));
  assert.ok(!hostAllowed('https://videos.ejemplo.test.malo.test/', hosts));
  assert.ok(!hostAllowed('https://user:pass@videos.ejemplo.test/', hosts));
  assert.ok(!hostAllowed('file:///etc/passwd', hosts));
  assert.ok(!hostAllowed('https://xcdn.ejemplo.test/', hosts));
});

test('direcciones relativas', () => {
  assert.equal(resolveUrl('../x/p.js?v=2', 'https://a.test/u/v/m.json'), 'https://a.test/u/x/p.js?v=2');
  assert.equal(resolveUrl('/raiz.js', 'https://a.test/u/v/m.json'), 'https://a.test/raiz.js');
  assert.equal(resolveUrl('https://b.test/p.js', 'https://a.test/m.json'), 'https://b.test/p.js');
  assert.equal(resolveUrl('javascript:alert(1)', 'https://a.test/m.json'), null);
});

test('versiones', () => {
  assert.ok(isNewerVersion('1.2.9', '1.2.10'));
  assert.ok(!isNewerVersion('1.3.0', '1.2.10'));
  assert.ok(!isNewerVersion('1.0', '1.0.0'));
});

test('respuestas: se descarta lo inválido, no la lista', () => {
  const items = normalizeItems([
    { id: 'a', title: 'Uno', poster: 'https://img.test/a.jpg', year: '1931', type: 'series' },
    { id: 'a', title: 'Repetido' },
    { id: 'b' },
    { id: 'c', title: 'Tres', poster: 'javascript:alert(1)', year: 99999 },
    null,
  ]);
  assert.deepEqual(items.map((i) => i.id), ['a', 'c']);
  assert.equal(items[0]!.type, 'series');
  assert.equal(items[0]!.year, 1931);
  assert.equal(items[1]!.poster, null);
  assert.equal(items[1]!.year, null);
  const rows = normalizeRows([{ id: 'r', title: 'Fila', items: [{ id: 'x', title: 'X' }], more: true }, { id: 'v', title: 'Vacía', items: [] }]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0]!.more, true);
  assert.deepEqual(normalizePage({ items: [{ id: 'x', title: 'X' }], next: 2 }), { items: [normalizeItems([{ id: 'x', title: 'X' }])[0]!], next: '2' });
  const eps = normalizeEpisodes([{ id: 'e2', season: 1, episode: 2, title: 'Dos' }, { id: 'e1', season: 1, episode: 1 }, { id: 'e3' }]);
  assert.deepEqual(eps.map((e) => e.id), ['e1', 'e2', 'e3']);
  assert.equal(eps[0]!.title, 'Episodio 1');
});

test('enlace a reproducir: solo de sitios declarados, cabeceras limpias', () => {
  const hosts = ['*.videos.ejemplo.test'];
  const s = normalizeStream(
    { url: 'https://n1.videos.ejemplo.test/a.mp4', headers: { Referer: 'https://n1.videos.ejemplo.test/', Host: 'otro.test', 'X-Bad': 'a\r\nb' }, subtitles: [{ url: 'https://n1.videos.ejemplo.test/a.srt', lang: 'es' }, { url: 'https://otro.test/a.srt' }] },
    hosts,
  );
  assert.deepEqual(Object.keys(s.headers), ['Referer']);
  assert.equal(s.subtitles.length, 1);
  assert.throws(() => normalizeStream({ url: 'https://otro.test/a.mp4' }, hosts), /no declaró/);
  assert.throws(() => normalizeStream({}, hosts), /enlace/);
});

const kino = { id: 'demo', name: 'Demo', entry: 'plugin.js', hosts: ['medio.test'], capabilities: ['home', 'resolve'] };

test('Kino conserva la versión y separa los identificadores del formato nativo', () => {
  for (const apiVersion of [8, 35, 37]) {
    const m = parsePluginManifest({ ...kino, apiVersion }, MANIFEST_URL);
    assert.equal(m.apiVersion, apiVersion);
    assert.equal(m.engine, 'kino');
    assert.equal(m.id, 'kino.demo');
  }
  const native = parsePluginManifest({ ...kino, tmaxPlugin: 1, apiVersion: 8 }, MANIFEST_URL);
  assert.equal(native.id, 'demo');
  assert.equal(native.engine, undefined);
});

test('Kino rechaza versiones desconocidas, permisos abiertos y código sin HTTPS', () => {
  for (const apiVersion of [7, 9, 38, '8', null]) {
    assert.throws(() => parsePluginManifest({ ...kino, apiVersion }, MANIFEST_URL), /API de Kino/);
  }
  for (const apiVersion of [8, 35, 37]) {
    for (const extra of [{ hosts: [] }, { hosts: ['localhost'] }, { capabilities: [] },
      { fetchHosts: 'any' }, { streamHosts: 'any' }, { liveStreamHosts: 'any' }, { entry: 'http://medio.test/a.js' }]) {
      assert.throws(() => parsePluginManifest({ ...kino, apiVersion, ...extra }, MANIFEST_URL));
    }
  }
});

test('Kino solo activa el catálogo local si se declara', () => {
  const m = { ...kino, apiVersion: 37 };
  assert.equal(parsePluginManifest(m, MANIFEST_URL).kinoCatalog, false);
  assert.equal(parsePluginManifest({ ...m, capabilities: ['resolve', 'catalog'] }, MANIFEST_URL).kinoCatalog, true);
});
