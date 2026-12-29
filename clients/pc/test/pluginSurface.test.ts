import assert from 'node:assert/strict';
import { test } from 'node:test';
import { embeddedOptions } from '../src/pluginSurface.ts';

test('mpv de plugins siempre usa la superficie ya existente', () => {
  const opts = embeddedOptions('12345');
  assert.equal(opts.wid, 12345);
  assert.equal(opts['force-window'], 'no');
  assert.equal(opts['load-scripts'], 'no');
});

test('una superficie ausente, imprecisa o reservada cancela la apertura', () => {
  for (const id of ['', '0', '-1', '0x20', '12.5', '1e6', '9007199254740993', ' 12', 'undefined']) {
    assert.throws(() => embeddedOptions(id));
  }
});
