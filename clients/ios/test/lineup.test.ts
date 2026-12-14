import assert from 'node:assert/strict';
import { test } from 'node:test';

import { buildLineup, classify, cleanName, sectionsFor } from '../src/data/lineup-model.ts';

test('Limpia nombres con los formatos de las capturas', () => {
  assert.equal(cleanName('US | ACC Network').clean, 'ACC Network');
  assert.equal(cleanName('US | ESPN HD').clean, 'ESPN');
  assert.equal(cleanName('US | ESPN HD').quality, 1);
  assert.equal(cleanName('USA BeIN Sports 4').clean, 'BeIN Sports 4');
  assert.equal(cleanName('NY | New York | CW WPIX').clean, 'CW WPIX');
  assert.equal(cleanName('ES AXN Movies').clean, 'AXN Movies');
  assert.equal(cleanName('ES Alcarria TV (D)').clean, 'Alcarria TV');
  assert.equal(cleanName('MX: Azteca 7 FHD').clean, 'Azteca 7');
  assert.equal(cleanName('MX: Azteca 7 FHD').quality, 2);
  assert.equal(cleanName('USA Network').clean, 'USA Network');
  assert.equal(cleanName('La Red').clean, 'La Red');
  assert.equal(cleanName('Canal 5 [MX] 4K').quality, 3);
});

test('País en cualquier idioma, del nombre o del grupo', () => {
  assert.equal(classify('ESPN', 'Mexique Sports').country, 'MX');
  assert.equal(classify('Canal 5', 'MEXICAN').country, 'MX');
  assert.equal(classify('Las Estrellas', 'Mexico HD').country, 'MX');
  assert.equal(classify('MX | Canal 5', 'General').country, 'MX');
  assert.equal(classify('Telefe', 'LatinAmerica').country, 'LATAM');
  assert.equal(classify('Caracol', 'Latinoamérica').country, 'LATAM');
  assert.equal(classify('CO | Caracol', '').country, 'LATAM');
  assert.equal(classify('AR: Telefe', '').country, 'LATAM');
  assert.equal(classify('NY | New York | CW WPIX', '').country, 'US');
  assert.equal(classify('ES AXN', '').country, 'ES');
  assert.equal(classify('UK: Sky Sports Main Event', '').country, 'UK');
  assert.equal(classify('La Red', 'Varios').country, null);
  assert.equal(classify('Al Jazeera', 'News').country, null);
  assert.equal(classify('Mi Canal', '').country, null);
  assert.equal(classify('Canal 7', 'Sin país', 'MX').country, 'MX');
});

test('Deportes por nombre o grupo', () => {
  assert.equal(classify('US | ESPN NEWS', '').sports, true);
  assert.equal(classify('USA BeIN Sports 5', '').sports, true);
  assert.equal(classify('Canal 9', 'DEPORTES MX').sports, true);
  assert.equal(classify('ES AXN', '').sports, false);
  assert.equal(classify('Golden Premier', '').sports, false);
});

test('Las 4 secciones', () => {
  assert.deepEqual(sectionsFor({ country: 'MX', sports: true }), ['mx', 'sports']);
  assert.deepEqual(sectionsFor({ country: 'MX', sports: false }), ['mx', 'ent']);
  assert.deepEqual(sectionsFor({ country: 'LATAM', sports: true }), ['latam']);
  assert.deepEqual(sectionsFor({ country: 'LATAM', sports: false }), ['latam', 'ent']);
  assert.deepEqual(sectionsFor({ country: 'US', sports: true }), ['sports']);
  assert.deepEqual(sectionsFor({ country: 'US', sports: false }), []);
  assert.deepEqual(sectionsFor({ country: 'ES', sports: false }), []);
  assert.deepEqual(sectionsFor({ country: 'OTHER', sports: true }), []);
});

test('Junta duplicados y se queda la mejor calidad', () => {
  const l = buildLineup([
    { key: 'a:1', name: 'US | ESPN', group: '', sourceOrder: 0 },
    { key: 'a:2', name: 'US | ESPN HD', group: '', sourceOrder: 0 },
    { key: 'b:9', name: 'USA ESPN FHD', group: '', sourceOrder: 1 },
    { key: 'a:3', name: 'MX: TUDN', group: '', sourceOrder: 0 },
    { key: 'a:4', name: 'Las Estrellas', group: 'Mexico', sourceOrder: 0 },
    { key: 'a:5', name: 'FR: TF1', group: '', sourceOrder: 0 },
  ]);
  const sports = l.get('sports')!;
  assert.deepEqual(sports.map((e) => e.clean), ['TUDN', 'ESPN']); // México primero
  assert.equal(sports[1]!.key, 'b:9');
  assert.deepEqual(sports[1]!.alts, ['a:2', 'a:1']);
  assert.deepEqual(l.get('mx')!.map((e) => e.clean), ['Las Estrellas', 'TUDN']);
  assert.deepEqual(l.get('ent')!.map((e) => e.clean), ['Las Estrellas']);
  assert.equal(l.get('latam')!.length, 0);
});
