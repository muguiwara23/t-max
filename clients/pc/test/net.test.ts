import assert from 'node:assert/strict';
import { test } from 'node:test';

import { goesThroughRust } from '../pc/net.ts';

test('Windows: el puente de Tauri (http://ipc.localhost) nunca se desvía', () => {
  const page = 'http://tauri.localhost';
  assert.equal(goesThroughRust('http://ipc.localhost/plugin%3Ahttp%7Cfetch', page), false);
  assert.equal(goesThroughRust('https://ipc.localhost/db_open', page), false);
  assert.equal(goesThroughRust('http://asset.localhost/x', page), false);
  assert.equal(goesThroughRust('http://tauri.localhost/assets/a.ttf', page), false);
});

test('Mac y Linux: igual', () => {
  assert.equal(goesThroughRust('ipc://localhost/db_open', 'tauri://localhost'), false);
  assert.equal(goesThroughRust('tauri://localhost/index.html', 'tauri://localhost'), false);
});

test('los servidores de la persona sí salen por Rust', () => {
  const page = 'http://tauri.localhost';
  assert.equal(goesThroughRust('http://proveedor.test:8080/player_api.php', page), true);
  assert.equal(goesThroughRust('https://ipc.localhost.malo.test/x', page), true);
  assert.equal(goesThroughRust('http://localhost:9191/m3u', page), true);
  assert.equal(goesThroughRust('blob:http://tauri.localhost/1', page), false);
});
