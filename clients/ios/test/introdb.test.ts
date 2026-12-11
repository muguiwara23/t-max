import assert from 'node:assert/strict';
import { test } from 'node:test';

import { activeSkip, parseSkips } from '../src/data/introdb-model.ts';

test('TheIntroDB: milisegundos a segundos, null = inicio/final, basura fuera', () => {
  const s = parseSkips({
    tvdb_id: 1, type: 'tv', season: 1, episode: 1,
    intro: [{ start_ms: null, end_ms: 14600 }],
    recap: [{ start_ms: 5000, end_ms: 4000 }],
    credits: [{ start_ms: 1267233, end_ms: null }, { start_ms: null, end_ms: null }],
    preview: [{ start_ms: 0, end_ms: 9000 }],
  });
  assert.deepEqual(s, [
    { kind: 'intro', start: 0, end: 14.6 },
    { kind: 'credits', start: 1267.233, end: null },
  ]);
  assert.deepEqual(parseSkips(null), []);
  assert.deepEqual(parseSkips({ intro: 'x' }), []);
});

test('TheIntroDB: parte activa según el segundo del video', () => {
  const s = parseSkips({ intro: [{ start_ms: 60000, end_ms: 90000 }], credits: [{ start_ms: 2700000, end_ms: null }] });
  assert.equal(activeSkip(s, 30, 2800), null);
  assert.equal(activeSkip(s, 61, 2800)?.kind, 'intro');
  assert.equal(activeSkip(s, 89.5, 2800), null); // el último segundo ya no se ofrece
  assert.equal(activeSkip(s, 2750, 2800)?.kind, 'credits');
});
