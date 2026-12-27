import assert from 'node:assert/strict';
import { test } from 'node:test';

import { editGroup, emptyConfig, exportMobile, exportTv, importBackup, removeSource, setChannelOrder, toggleFavorite, type PcConfig } from '../src/model.ts';

const base = (): PcConfig => {
  const c = emptyConfig();
  c.sources.push({ id: 'src-a', type: 'xtream', name: 'Casa', enabled: true, sort: 0, config: { server: 'https://iptv.example.test', username: 'u', settings: { format: 'm3u8' } }, account: null, secrets: { password: 'x' } });
  c.sources.push({ id: 'src-b', type: 'stalker', name: 'Portal', enabled: false, sort: 1, config: { server: 'http://portal.example.test/c/' }, account: null, secrets: { mac: '00:1A:79:00:00:01' } });
  c.settings['groupSort:src-a'] = 'manual';
  c.settings.tvRemoteTokens = 'no-debe-salir';
  return c;
};

test('Exporta para la TV con el formato que lee T-Max TV', () => {
  let c = editGroup(base(), 'src-a', '12', { hidden: 1, custom_name: 'Deportes MX' });
  c = toggleFavorite(c, 'src-a:100');
  c = setChannelOrder(c, ['src-a:7', 'src-a:3']);
  const b = JSON.parse(exportTv(c, '0.1.0', 1000));
  assert.equal(b.app, 'T-Max TV');
  assert.equal(b.format, 1);
  assert.equal(b.sources.length, 2);
  assert.equal(b.sources[1].enabled, false);
  assert.deepEqual(b.sources[0].config.settings, { format: 'm3u8' });
  assert.deepEqual(b.tables.user_groups, [{ source_id: 'src-a', source_group_id: '12', hidden: 1, manual_sort: null, custom_name: 'Deportes MX' }]);
  const fav = b.tables.user_channels.find((r: { key: string }) => r.key === 'src-a:100');
  assert.equal(fav.favorite, 1);
  assert.equal(fav.hidden, 0);
  assert.equal(b.tables.user_channels.find((r: { key: string }) => r.key === 'src-a:3').manual_sort, 1);
  assert.ok(!b.settings.some((r: { key: string }) => r.key === 'tvRemoteTokens'));
});

test('Exporta para celulares con el formato que lee T-Max (iPhone/iPad/Android)', () => {
  const b = JSON.parse(exportMobile(base(), '0.1.0', 0));
  assert.equal(b.format, 'tmax-backup');
  assert.equal(b.version, 1);
  assert.equal(typeof b.sources[0].config, 'string');
  assert.equal(JSON.parse(b.sources[0].config).server, 'https://iptv.example.test');
  assert.equal(b.sources[1].enabled, 0);
  assert.deepEqual(b.sources[1].secrets, { mac: '00:1A:79:00:00:01' });
  for (const k of ['settings', 'user_groups', 'user_channels', 'user_vod', 'reminders', 'recordings']) assert.ok(Array.isArray(b[k]), k);
});

test('Ida y vuelta: lo exportado se vuelve a leer igual (de los dos formatos)', () => {
  let c = editGroup(base(), 'src-a', '12', { manual_sort: 3 });
  c = toggleFavorite(c, 'src-a:1');
  for (const text of [exportTv(c, '0.1.0'), exportMobile(c, '0.1.0')]) {
    const r = importBackup(text).config;
    assert.equal(r.sources.length, 2);
    assert.equal(r.sources[0]!.config.server, 'https://iptv.example.test');
    assert.equal(r.sources[1]!.enabled, false);
    assert.equal(r.groups['src-a\u001f12']!.manual_sort, 3);
    assert.equal(r.channels['src-a:1']!.favorite, 1);
    assert.equal(r.settings['groupSort:src-a'], 'manual');
  }
});

test('Quitar una lista borra lo editado de ella', () => {
  let c = toggleFavorite(base(), 'src-b:9');
  c = editGroup(c, 'src-b', '1', { hidden: 1 });
  c.settings['groupSort:src-b'] = 'name';
  c = removeSource(c, 'src-b');
  assert.equal(c.sources.length, 1);
  assert.equal(c.channels['src-b:9'], undefined);
  assert.equal(Object.keys(c.groups).length, 0);
  assert.equal(c.settings['groupSort:src-b'], undefined);
});

test('Archivos que no son de T-Max dan un error claro', () => {
  assert.throws(() => importBackup('hola'), /no es JSON/);
  assert.throws(() => importBackup('{"x":1}'), /no es un respaldo/);
});

test('los plugins pasan del respaldo del iPad a "Exportar para la TV"', () => {
  const mobile = JSON.stringify({ format: 'tmax-backup', version: 1, sources: [], settings: [], plugins: [{ url: 'https://plugins.ejemplo.test/a/manifest.json', enabled: true, settings: { url1: 'x' } }] });
  const { config } = importBackup(mobile);
  const tv = JSON.parse(exportTv(config, '0.3.0')) as { plugins: { url: string }[] };
  assert.equal(tv.plugins[0]!.url, 'https://plugins.ejemplo.test/a/manifest.json');
  const back = importBackup(JSON.stringify(tv));
  assert.equal(back.config.extra.plugins.length, 1);
});
