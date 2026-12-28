import assert from 'node:assert/strict';
import { test } from 'node:test';

import { APPS, buildNotices, cannotPublish, newest, notesOf, releaseBody } from './publicar.mjs';

const REPO = 'muguiwara23/t-max';
const rel = (tag, files, body = '', extra = {}) => ({
  tag_name: tag, draft: false, body, html_url: `https://github.com/${REPO}/releases/tag/${tag}`, published_at: '2026-12-28T06:00:00Z',
  assets: files.map((name) => ({ name, size: 10, browser_download_url: `https://github.com/${REPO}/releases/download/${tag}/${name}` })), ...extra,
});
// Como está hoy el repositorio: un Release con todo junto y la TV además con el suyo.
const OLD = [
  rel('v1.3.0', ['T-Max-android.apk', 'T-Max-ios.ipa', 'T-Max-Roku.zip', 'T-Max-TV.apk', 'versions.json'], 'T-Max 1.3.0 para iPhone/iPad (.ipa sin firmar) · T-Max 0.3.0 para Roku (.zip).'),
  rel('v1.2.1', ['T-Max-android.apk', 'T-Max-ios.ipa', 'T-Max-Roku.zip'], 'T-Max 0.3.0 para Roku (.zip).'),
  rel('tv-v1.13.0', ['T-Max-TV.apk', 'tv.json']), rel('tv-v1.9.1', ['T-Max-TV.apk']), rel('tv-latest', ['tv.json']),
];
const make = (list) => buildNotices(list, REPO, '30').out;

test('sin publicar nada nuevo, los avisos dicen lo mismo que hoy', () => {
  const v = make(OLD)['versions.json'];
  assert.deepEqual([v.app, v.roku, v.tv], ['1.3.0', '0.3.0', '1.13.0']);
  assert.ok(v.ios.endsWith('/v1.3.0/T-Max-ios.ipa') && v.android.endsWith('/v1.3.0/T-Max-android.apk') && v.rokuZip.endsWith('/v1.3.0/T-Max-Roku.zip'));
  assert.equal(make(OLD)['tv.json'].apk, `https://github.com/${REPO}/releases/download/tv-v1.13.0/T-Max-TV.apk`);
  assert.equal(v.apps.pc, undefined);
});

test('publicar solo iPad no anuncia nada a los Android ya instalados', () => {
  const out = make([rel('ios-v1.3.1', ['T-Max-ios.ipa'], releaseBody('ios', 'Arreglos')), ...OLD]);
  const v = out['versions.json'];
  assert.equal(v.app, '1.3.0');
  assert.equal(v.apps.ios.version, '1.3.1');
  assert.equal(v.apps.ios.notes, 'Arreglos');
  assert.equal(v.apps.android.version, '1.3.0');
  assert.equal(v.apps.tv.version, '1.13.0');
  const src = out['altstore.json'].apps[0].versions[0];
  assert.deepEqual([src.version, src.buildVersion, src.localizedDescription], ['1.3.1', '30', 'Arreglos']);
});

test('publicar solo PC no cambia lo de las demás', () => {
  const a = make(OLD);
  const b = make([rel('pc-v0.3.4', ['T-Max-PC-Windows.exe']), ...OLD]);
  assert.equal(b['versions.json'].apps.pc.version, '0.3.4');
  delete b['versions.json'].apps.pc;
  assert.deepEqual(b['versions.json'], a['versions.json']);
  assert.deepEqual(b['altstore.json'], a['altstore.json']);
  assert.deepEqual(b['tv.json'], a['tv.json']);
});

test('cuando iPad y Android llegan a la misma versión, avisa también a las apps viejas', () => {
  assert.equal(make([rel('ios-v1.3.1', ['T-Max-ios.ipa']), rel('android-v1.3.1', ['T-Max-android.apk']), ...OLD])['versions.json'].app, '1.3.1');
});

test('gana el número mayor (1.10 > 1.9); no cuentan borradores ni Releases sin su archivo', () => {
  const list = [rel('tv-v1.14.0', ['T-Max-TV.apk'], '', { draft: true }), rel('tv-v1.15.0', []), ...OLD];
  assert.equal(newest('tv', list).version, '1.13.0');
});

test('notas y versiones reales del repositorio', () => {
  assert.equal(notesOf(releaseBody('tv', ' Hola \n')), 'Hola');
  assert.equal(notesOf(releaseBody('tv', '')), '');
  for (const a of Object.values(APPS)) assert.match(a.version(), /^\d+\.\d+\.\d+$/);
});

test('si falta una app, no se tocan los avisos', () => {
  assert.throws(() => make(OLD.slice(2)), /no se tocan/);
});

test('no deja publicar dos veces la misma versión ni una más vieja', () => {
  assert.match(cannotPublish('ios', '1.3.0', OLD), /1\.3\.0/); // salió en el Release viejo, con todo junto
  assert.match(cannotPublish('tv', '1.12.9', OLD), /1\.13\.0/);
  assert.equal(cannotPublish('ios', '1.3.1', OLD), null);
  assert.equal(cannotPublish('pc', '0.3.4', OLD), null); // primera vez de PC
});
