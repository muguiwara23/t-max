import assert from 'node:assert/strict';
import { test } from 'node:test';

import { addonBase, matchTrending, normTitle, type MetaItem } from '../src/data/meta-match.ts';

const meta = (title: string, year: number | null, extra: Partial<MetaItem> = {}): MetaItem => ({
  imdb: null, tmdb: null, title, originalTitle: null, year, poster: null, backdrop: null, description: null, rating: null, ...extra,
});

test('normTitle quita prefijos de idioma, año, calidad y acentos', () => {
  assert.equal(normTitle('ES - Duna: Parte Dos (2024) [4K]'), 'duna parte dos');
  assert.equal(normTitle('|LAT| El Señor de los Anillos 1080p'), 'el senor de los anillos');
  assert.equal(normTitle('Fast & Furious'), 'fast and furious');
});

test('matchTrending: por id de TMDB, por título y año, y sin repetir', () => {
  const catalog = [
    { key: 'a:m:1', title: 'ES - Duna: Parte Dos (2024)', year: 2024, tmdb: null },
    { key: 'a:m:2', title: 'Robocop', year: 1987, tmdb: null },
    { key: 'a:m:3', title: 'Algo raro', year: 2020, tmdb: '999' },
  ];
  const got = matchTrending([
    meta('Dune: Part Two', 2024, { originalTitle: 'Duna: Parte dos' }),
    meta('RoboCop', 2014), // el remake no es la de 1987
    meta('Otro título', 2020, { tmdb: '999' }),
    meta('Duna: Parte dos', 2024),
  ], catalog);
  assert.deepEqual(got.map((x) => x[0]), ['a:m:1', 'a:m:3']);
});

test('addonBase acepta la dirección del manifest o la base', () => {
  assert.equal(addonBase('https://meta.invalid/abc/manifest.json'), 'https://meta.invalid/abc');
  assert.equal(addonBase('https://meta.invalid/abc/ '), 'https://meta.invalid/abc');
});
