// La caja de plugins con un plugin inventado (fixtures/plugin), sin internet: la "red" son respuestas inventadas.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

import { hostAllowed, normalizeEpisodes, normalizeRows, normalizeStream, parsePluginManifest } from '../../../packages/core/src/plugins.ts';
import { SANDBOX_HTML, SANDBOX_RUNTIME } from '../src/plugins/sandbox.ts';

const PLUGIN_DIR = new URL('./fixtures/plugin/', import.meta.url);

type Reply = { status: number; body: string };

/** Arranca la caja en un contexto aislado y hace de "app": revisa sitios y contesta las peticiones. */
function boot(code: string, hosts: string[], net: (url: string) => Reply, settings: Record<string, string> = {}) {
  const handlers: ((e: { data: string }) => void)[] = [];
  const asked: string[] = [];
  const waits = new Map<number, (v: { ok: boolean; value?: unknown; error?: string }) => void>();
  let loaded!: (m: Record<string, unknown>) => void;
  const ready = new Promise<Record<string, unknown>>((r) => (loaded = r));
  const toBox = (m: unknown) => setTimeout(() => handlers.forEach((h) => h({ data: JSON.stringify(m) })), 0);
  const fromBox = (s: string) => {
    const m = JSON.parse(s) as Record<string, unknown>;
    if (m.t === 'ready') toBox({ t: 'load', code, settings, store: {} });
    else if (m.t === 'loaded' || m.t === 'loadError') loaded(m);
    else if (m.t === 'fetch') {
      const url = String(m.url);
      asked.push(url);
      if (!hostAllowed(url, hosts)) return toBox({ t: 'fetched', id: m.id, ok: false, error: 'bloqueado' });
      const r = net(url);
      toBox({ t: 'fetched', id: m.id, ok: true, status: r.status, url, headers: {}, body: r.body });
    } else if (m.t === 'result') waits.get(Number(m.id))?.(m as never);
  };
  const win = { ReactNativeWebView: { postMessage: fromBox }, addEventListener: (_: string, h: (e: { data: string }) => void) => handlers.push(h) };
  const ctx = vm.createContext({ window: win, document: { addEventListener: () => {} }, setInterval, clearInterval, setTimeout, console });
  vm.runInContext(SANDBOX_RUNTIME, ctx);
  let n = 0;
  const call = (method: string, ...args: unknown[]) =>
    new Promise<unknown>((res, rej) => {
      const id = ++n;
      waits.set(id, (v) => (v.ok ? res(v.value) : rej(new Error(v.error))));
      toBox({ t: 'call', id, method, args });
    });
  return { ready, call, asked };
}

test('la página de la caja no tiene red propia (CSP sin conexiones)', () => {
  assert.match(SANDBOX_HTML, /default-src 'none'/);
  assert.doesNotMatch(SANDBOX_HTML, /connect-src/);
});

test('caja: un plugin no puede salir a sitios que no declaró', async () => {
  const code = `tmax.register({ async probar() { try { await tmax.fetch('https://otro.test/x'); return 'salió'; } catch (e) { return 'bloqueado'; } } });`;
  const box = boot(code, ['ok.test'], () => ({ status: 200, body: '' }));
  assert.equal((await box.ready).t, 'loaded');
  assert.equal(await box.call('probar'), 'bloqueado');
  assert.deepEqual(box.asked, ['https://otro.test/x']);
});

test('caja: un plugin con error de sintaxis avisa en vez de colgarse', async () => {
  const box = boot('esto no es javascript (', ['ok.test'], () => ({ status: 200, body: '' }));
  assert.equal((await box.ready).t, 'loadError');
});

// ---- Un plugin completo, con un sitio inventado ----

const LISTA = [{ id: 'uno', nombre: 'Película Uno', anio: 1925 }, { id: 'dos', nombre: 'Serie Dos', partes: 2 }];
function sitio(url: string): Reply {
  if (url.includes('/partes')) return { status: 200, body: '[1,2]' };
  if (url.includes('/lista')) return { status: 200, body: JSON.stringify(LISTA) };
  return { status: 404, body: '' };
}

async function pluginBox(settings: Record<string, string> = {}, net = sitio) {
  const manifest = parsePluginManifest(JSON.parse(readFileSync(new URL('manifest.json', PLUGIN_DIR), 'utf8')), 'https://plugins.ejemplo.test/ejemplo/manifest.json');
  const box = boot(readFileSync(new URL('plugin.js', PLUGIN_DIR), 'utf8'), manifest.hosts, net, settings);
  assert.equal((await box.ready).t, 'loaded');
  return { box, manifest };
}

test('plugin: el manifiesto dice de dónde sale el código y a qué sitios va', async () => {
  const { manifest } = await pluginBox();
  assert.equal(manifest.id, 'ejemplo');
  assert.equal(manifest.entryUrl, 'https://plugins.ejemplo.test/ejemplo/plugin.js');
  assert.deepEqual(manifest.hosts, ['ejemplo.test', '*.ejemplo.test']);
});

test('plugin: inicio, sus opciones y "Ver más"', async () => {
  const { box, manifest } = await pluginBox({ titulo: 'Mi fila' });
  const rows = normalizeRows(await box.call('home'));
  assert.deepEqual(rows.map((r) => [r.id, r.title, r.more]), [['todo', 'Mi fila', true]]);
  assert.deepEqual(rows[0]!.items.map((x) => [x.id, x.type, x.year]), [['uno', 'movie', 1925], ['dos', 'series', null]]);
  assert.equal(((await box.call('browse', 'todo', null)) as { next: string | null }).next, '1');
  assert.equal(((await box.call('browse', 'todo', '1')) as { next: string | null }).next, null);
  assert.ok(box.asked.every((u) => hostAllowed(u, manifest.hosts)));
});

test('plugin: buscar, episodios y reproducir con subtítulos', async () => {
  const { box, manifest } = await pluginBox();
  assert.deepEqual(((await box.call('search', 'uno')) as { id: string }[]).map((x) => x.id), ['uno']);
  const eps = normalizeEpisodes(await box.call('episodes', 'dos'));
  assert.deepEqual(eps.map((e) => [e.id, e.episode, e.title]), [['dos/1', 1, 'Parte 1'], ['dos/2', 2, 'Parte 2']]);
  const s = normalizeStream(await box.call('resolve', 'uno'), manifest.hosts);
  assert.equal(s.url, 'https://video.ejemplo.test/uno.mp4');
  assert.deepEqual(s.subtitles.map((x) => x.lang), ['es']);
  assert.equal(s.durationSec, 60);
});

test('plugin: si el sitio falla, el error llega con su texto', async () => {
  const { box } = await pluginBox({}, () => ({ status: 503, body: '' }));
  await assert.rejects(box.call('home'), /El sitio respondió 503/);
});
