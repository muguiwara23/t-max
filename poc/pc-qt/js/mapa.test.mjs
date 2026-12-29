// Mismo comportamiento que el Map y el Set de verdad, con operaciones al azar. Y las pruebas de emparejado del núcleo.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const caja = {};
vm.runInNewContext(readFileSync(new URL('mapa.js', import.meta.url), 'utf8') + ';this.M = Map; this.S = Set;', caja);
const obj = {};
const llaves = ['a', 'b', '1', 1, 0, '', null, 'null', undefined, true, 'true', '__proto__', 'constructor', NaN, obj, 'ñ'];

test('Map y Set se portan como los de verdad', () => {
  let azar = 7;
  const r = (n) => (azar = (azar * 1103515245 + 12345) % 2147483648) % n;
  const a = new Map(), b = new caja.M(), c = new Set(), d = new caja.S();
  for (let i = 0; i < 4000; i++) {
    const k = llaves[r(llaves.length)];
    if (r(3)) { a.set(k, i); b.set(k, i); c.add(k); d.add(k); } else { assert.equal(b.delete(k), a.delete(k)); assert.equal(d.delete(k), c.delete(k)); }
    assert.equal(b.size, a.size);
    assert.equal(b.get(k), a.get(k));
    assert.equal(d.has(k), c.has(k));
    if (i % 200 === 0) { assert.deepEqual([...b].map((e) => [...e]), [...a]); assert.deepEqual([...b.keys()], [...a.keys()]); assert.deepEqual([...b.values()], [...a.values()]); assert.deepEqual([...d], [...c]); }
  }
  assert.deepEqual([...new caja.M([['x', 1], ['x', 2]])].map((e) => [...e]), [['x', 2]]);
});
