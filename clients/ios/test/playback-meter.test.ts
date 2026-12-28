import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PluginPlaybackMeter } from '../src/plugins/playback-meter.ts';

test('Mide una sola espera con la lectura previa, sin contar la carga inicial', () => {
  const events: string[] = [];
  const m = new PluginPlaybackMeter(s => events.push(s));
  m.state('buffering', 0);
  m.state('playing', 1000);
  m.progress(0.2, 1500);
  m.state('buffering', 1800);
  m.progress(4, 3300);
  m.state('buffering', 3500);
  m.state('playing', 4300);
  m.close(4500);
  assert.deepEqual(events, ['Espera 2.50 s · 0.2 s precargados al inicio']);
});

test('Ignora saltos y pausas manuales. No inventa lecturas al cerrar', () => {
  const events: string[] = [];
  const m = new PluginPlaybackMeter(s => events.push(s));
  m.state('playing', 0);
  m.seek(500);
  m.state('buffering', 600);
  m.state('playing', 5000);
  m.state('paused', 6000);
  m.state('buffering', 6500);
  m.state('playing', 9000);
  m.progress(20, 9100);
  m.state('buffering', 12000);
  m.close(14000);
  m.close(15000);
  assert.deepEqual(events, ['Espera interrumpida tras 2.00 s · sin lectura reciente al inicio']);
});
