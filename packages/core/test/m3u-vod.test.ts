import assert from 'node:assert/strict';
import { test } from 'node:test';
import { m3uKind, parseEpisode, splitM3u, stableId } from '../src/m3u-vod.ts';
import type { M3uEntry } from '../src/models.ts';

const e = (name: string, url: string, attributes: Record<string, string> = {}): M3uEntry => ({ name, url, durationSec: -1, attributes, extraTags: [], lineNumber: 1 });

test('m3uKind: ruta, extensión y tvg-type', () => {
  assert.equal(m3uKind(e('Canal 1', 'http://tv.invalid/u/p/101')), 'live');
  assert.equal(m3uKind(e('Canal HLS', 'http://tv.invalid/live/u/p/101.m3u8')), 'live');
  assert.equal(m3uKind(e('Película', 'http://tv.invalid/movie/u/p/55.mkv')), 'movie');
  assert.equal(m3uKind(e('Serie S01E01', 'http://tv.invalid/series/u/p/77.mp4')), 'series');
  assert.equal(m3uKind(e('Otra película (2020)', 'https://cdn.invalid/files/otra.mp4?t=1')), 'movie');
  assert.equal(m3uKind(e('Show 2x05', 'https://cdn.invalid/files/show.mkv')), 'series');
  assert.equal(m3uKind(e('Raro', 'http://tv.invalid/u/p/9', { 'tvg-type': 'movie' })), 'movie');
});

test('parseEpisode reconoce formatos comunes', () => {
  assert.deepEqual(parseEpisode('La Serie S01 E02'), { show: 'La Serie', season: 1, episode: 2 });
  assert.deepEqual(parseEpisode('La.Serie.s2e10'), { show: 'La Serie', season: 2, episode: 10 });
  assert.deepEqual(parseEpisode('La Serie - 3x04'), { show: 'La Serie', season: 3, episode: 4 });
  assert.equal(parseEpisode('Película sin episodio'), null);
  assert.equal(parseEpisode('S01E01'), null);
});

test('splitM3u separa y agrupa episodios en orden', () => {
  const r = splitM3u([
    e('Canal 1', 'http://tv.invalid/u/p/1', { 'group-title': 'Noticias' }),
    e('Película A (2019)', 'http://tv.invalid/movie/u/p/2.mp4', { 'group-title': 'Cine' }),
    e('Película A (2019)', 'http://tv.invalid/movie/u/p/2.mp4', { 'group-title': 'Cine' }),
    e('Show S01E02', 'http://tv.invalid/series/u/p/4.mkv', { 'group-title': 'Series' }),
    e('Show S01E01', 'http://tv.invalid/series/u/p/3.mkv', { 'group-title': 'Series', 'tvg-logo': 'http://img.invalid/s.png' }),
  ]);
  assert.equal(r.live.length, 1);
  assert.equal(r.movies.length, 1);
  assert.equal(r.movies[0]!.year, 2019);
  assert.equal(r.shows.length, 1);
  assert.equal(r.shows[0]!.title, 'Show');
  assert.equal(r.shows[0]!.poster, 'http://img.invalid/s.png');
  assert.deepEqual(r.shows[0]!.episodes.map((x) => x.episode), [1, 2]);
  assert.equal(stableId('abc'), stableId('abc'));
  assert.notEqual(stableId('abc'), stableId('abd'));
});
