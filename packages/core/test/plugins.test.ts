// Plugins: manifiesto, sitios permitidos y limpieza de respuestas. Datos inventados (dominios .test).
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  hostAllowed,
  kinoAudioHost,
  kinoConfig,
  kinoPermissionHost,
  kinoModuleWarnings,
  kinoServerMatches,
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
  for (const apiVersion of [6, 8, 9, 13, 20, 31, 35, 37]) {
    const m = parsePluginManifest({ ...kino, apiVersion }, MANIFEST_URL);
    assert.equal(m.apiVersion, apiVersion);
    assert.equal(m.engine, 'kino');
    assert.equal(m.id, 'kino.demo');
  }
  const native = parsePluginManifest({ ...kino, tmaxPlugin: 1, apiVersion: 8 }, MANIFEST_URL);
  assert.equal(native.id, 'demo');
  assert.equal(native.engine, undefined);
});

test('Kino rechaza versiones desconocidas, permisos inválidos y código sin HTTPS', () => {
  for (const apiVersion of [0, -1, 7.5, 38, '8', null]) {
    assert.throws(() => parsePluginManifest({ ...kino, apiVersion }, MANIFEST_URL), /API de Kino/);
  }
  for (const apiVersion of [6, 8, 9, 13, 20, 31, 35, 37]) {
    for (const extra of [{ hosts: [] }, { hosts: ['localhost'] }, { capabilities: [] },
      { fetchHosts: true }, { streamHosts: '*' }, { liveStreamHosts: 'any' }, { entry: 'http://medio.test/a.js' }]) {
      assert.throws(() => parsePluginManifest({ ...kino, apiVersion, ...extra }, MANIFEST_URL));
    }
  }
});

test('Kino solo activa el catálogo local si se declara', () => {
  const m = { ...kino, apiVersion: 37 };
  assert.equal(parsePluginManifest(m, MANIFEST_URL).kinoCatalog, false);
  assert.equal(parsePluginManifest({ ...m, capabilities: ['resolve', 'catalog'] }, MANIFEST_URL).kinoCatalog, true);
});

test('Kino limita los permisos de audio a perfiles conocidos y conserva los sitios del directorio', () => {
  const radio = { ...kino, id: 'kino-radio', apiVersion: 35, streamHosts: 'any' };
  const podcast = { ...radio, id: 'kino-podcast', fetchHosts: 'any' };
  assert.equal(parsePluginManifest(radio, MANIFEST_URL).kinoAccess, 'radio');
  const m = parsePluginManifest(podcast, MANIFEST_URL);
  assert.equal(m.kinoAccess, 'podcast');
  assert.equal(hostAllowed('https://audio.test/video', m.hosts), false);
  const other = parsePluginManifest({ ...podcast, id: 'otro' }, MANIFEST_URL);
  assert.equal(other.kinoAccess, undefined);
  assert.deepEqual(other.kinoNetwork, { fetch: true, stream: true });
  assert.equal(kinoPermissionHost(other, 'https://localhost/video', 'reproducción'), null);
  for (const invalid of [{ ...radio, fetchHosts: 'any' }, { ...radio, apiVersion: 37 }]) {
    assert.throws(() => parsePluginManifest(invalid, MANIFEST_URL));
  }
});

test('Kino exige dominios HTTPS para el audio externo', () => {
  assert.equal(kinoAudioHost('https://cdn.audio.test:443/a.mp3'), 'cdn.audio.test');
  for (const url of ['http://audio.test/a', 'https://localhost/', 'https://127.0.0.1/', 'https://[::1]/',
    'https://audio.test:8181/x', 'https://red.local/', 'https://audio.test@otro.test/', 'https://audio.test/x\\y']) {
    assert.equal(kinoAudioHost(url), null);
  }
});

test('Tu servidor solo usa el origen elegido y no hereda hosts del manifiesto', () => {
  const data = { ...kino, apiVersion: 7, id: 'own-server', hosts: [] };
  const m = parsePluginManifest(data, MANIFEST_URL);
  assert.equal(m.kinoAccess, 'server');
  assert.deepEqual(m.hosts, []);
  assert.throws(() => parsePluginManifest({ ...data, hosts: ['otro.test'] }, MANIFEST_URL));
  const server = 'https://casa.test:8443';
  assert.ok(kinoServerMatches(server, server + '/items'));
  for (const url of ['https://casa.test/', 'http://casa.test:8443/', 'https://casa.test.otro.test:8443/']) {
    assert.equal(kinoServerMatches(server, url), false);
  }
});

test('Las versiones de catálogo no habilitan secretos ni DRM', () => {
  for (let apiVersion = 6; apiVersion <= 37; apiVersion++) {
    assert.throws(() => parsePluginManifest({ ...kino, apiVersion, secrets: {} }, MANIFEST_URL), /secretos/);
    assert.throws(() => parsePluginManifest({ ...kino, apiVersion, capabilities: ['resolve', 'drm'] }, MANIFEST_URL), /DRM/);
  }
});

test('Permisos Kino por operación, sin conceder comodines ni ampliar el formato nativo', () => {
  for (let apiVersion = 6; apiVersion <= 37; apiVersion++) {
    for (const fetch of [false, true]) for (const stream of [false, true]) {
      const m = parsePluginManifest({ ...kino, apiVersion, fetchHosts: fetch ? 'any' : undefined, streamHosts: stream ? 'any' : undefined }, MANIFEST_URL);
      const outside = 'https://otro.test/ruta';
      assert.equal(hostAllowed(outside, m.hosts), false);
      assert.equal(kinoPermissionHost(m, outside, 'consulta'), fetch ? 'otro.test' : null);
      assert.equal(kinoPermissionHost(m, outside, 'reproducción'), stream ? 'otro.test' : null);
      assert.equal(kinoPermissionHost(m, 'http://medio.test/', 'consulta'), null);
      assert.equal(kinoPermissionHost(m, 'https://127.0.0.1/', 'reproducción'), null);
    }
  }
  for (const apiVersion of [1, 2, 3, 4, 5]) {
    assert.throws(() => parsePluginManifest({ ...kino, apiVersion, fetchHosts: 'any' }, MANIFEST_URL));
    assert.throws(() => parsePluginManifest({ ...kino, apiVersion, streamHosts: 'any' }, MANIFEST_URL));
  }
  const hosts = Array.from({ length: 122 }, (_, i) => 'sitio' + i + '.test');
  const m = parsePluginManifest({ ...kino, apiVersion: 6, hosts }, MANIFEST_URL);
  assert.equal(m.hosts.length, 122);
  assert.equal(kinoPermissionHost(m, 'https://sitio121.test/', 'consulta'), 'sitio121.test');
  assert.throws(() => parsePluginManifest({ ...kino, tmaxPlugin: 1, hosts }, MANIFEST_URL), /20/);
  assert.throws(() => parsePluginManifest({ ...kino, apiVersion: 6, hosts: [...hosts, 'localhost'] }, MANIFEST_URL));
});

test('Kino sin portada ni sitios fijos exige permiso de consulta y avisa de funciones ausentes', () => {
  const m = parsePluginManifest({ ...kino, apiVersion: 20, hosts: [], fetchHosts: 'any', capabilities: ['resolve', 'search'] }, MANIFEST_URL);
  assert.deepEqual(m.hosts, []);
  assert.match(m.kinoWarnings?.join(' ') ?? '', /buscador/);
  assert.equal(kinoPermissionHost(m, 'https://otro.test/', 'reproducción'), null);
  assert.match(kinoModuleWarnings('export default {}; kino.cookies.clear()').join(' '), /cookies/);
});

test('Kino conserva el contrato base de 1 a 37 y solo aplica mejoras conocidas', () => {
  for (let apiVersion = 1; apiVersion <= 37; apiVersion++) {
    assert.equal(parsePluginManifest({ ...kino, apiVersion }, MANIFEST_URL).kinoVersion, apiVersion);
  }
  const manifest = parsePluginManifest({ ...kino, apiVersion: 9, enhancements: {
    20: { consumes: { demo: {} } }, 31: { hosts: ['otro.test'] }, 38: { settings: [] },
  } }, MANIFEST_URL);
  assert.equal(manifest.apiVersion, 9);
  assert.equal(manifest.kinoVersion, 20);
  assert.deepEqual(manifest.hosts, kino.hosts);
  assert.deepEqual(manifest.kinoProtocol?.consumes, { demo: {} });
});

test('Kino convierte opciones, valida listas e ignora valores que no declaró', () => {
  const m = parsePluginManifest({ ...kino, apiVersion: 13, settings: [
    { key: 'auto', type: 'toggle', default: true },
    { key: 'mode', type: 'select', options: [{ value: 'a' }, { value: 'b' }], default: 'b' },
    { key: 'rows', type: 'list' }, { key: 'name', type: 'text', required: true }
  ] }, MANIFEST_URL);
  assert.deepEqual(kinoConfig(m.settings, { other: 'x', rows: '[{"n":1}]' }), { auto: true, mode: 'b', rows: [{ n: 1 }] });
  assert.throws(() => kinoConfig(m.settings, { name: 'x', rows: '[1]' }, true));
  assert.throws(() => kinoConfig(m.settings, {}, true));
  assert.deepEqual(kinoConfig(m.settings, { auto: 'false', mode: 'a', name: 'ok' }, true), { auto: false, mode: 'a', name: 'ok' });
});

test('Kino distingue auxiliares de catálogos y advierte sobre funciones parciales', () => {
  const m = { ...kino, apiVersion: 31, provides: { demo: {} } };
  assert.equal(parsePluginManifest(m, MANIFEST_URL).kinoAuxiliary, false);
  assert.equal(parsePluginManifest({ ...m, capabilities: ['search', 'resolve'] }, MANIFEST_URL).kinoAuxiliary, true);
  assert.match(kinoModuleWarnings('kino2.browser.capture()').join(), /browser/);
  assert.match(kinoModuleWarnings('kino.crypto.hash()').join(), /UUID/);
});
