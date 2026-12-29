import { test } from 'node:test';
import assert from 'node:assert/strict';
import { backupSources, expiry, inQueue, isPluginQueue, PlaybackChoices, publicVideoHeaders, trackUrls } from '../src/plugins/playback-session.ts';
import { DomainPermissions } from '../src/plugins/permissions.ts';

const sample = {
  key: 'plugin.demo:m:one', kind: 'movie' as const, title: 'Prueba', sourceId: 'plugin.demo',
  streamId: 'one', ext: null, plugin: { id: 'demo', item: 'one' },
};
const request = { queue: [sample], index: 0, startAt: null };

test('La segunda ventana solo puede resolver títulos de la cola de un plugin', () => {
  assert.ok(isPluginQueue(JSON.parse(JSON.stringify(request))));
  assert.ok(inQueue(request, 'demo', 'one'));
  assert.ok(!inQueue(request, 'otro', 'one'));
  assert.ok(!inQueue(request, 'demo', 'two'));
  assert.ok(!isPluginQueue({ ...request, index: -1 }));
  assert.ok(!isPluginQueue({ ...request, queue: [] }));
  for (const change of [{ sourceId: 'tv' }, { plugin: null }, { key: 'tv' }, { streamId: 'two' },
    { localUrl: '/local' }, { ext: 'm3u8' }, { headers: {} }, { plugin: { id: 'otro', item: 'one' } }]) {
    assert.ok(!isPluginQueue({ ...request, queue: [sample, { ...sample, ...change }] }));
  }
});

test('Solo se ofrecen cabeceras simples sin rutas, consultas, cookies ni inyección de opciones', () => {
  assert.deepEqual(publicVideoHeaders({ 'user-agent': 'Demo/1.0 (Video)', Origin: 'https://media.test',
    referer: 'https://media.test/', Cookie: 'privado', Authorization: 'privado', Host: 'otro.test' }),
  { 'User-Agent': 'Demo/1.0 (Video)', Origin: 'https://media.test', Referer: 'https://media.test/' });
  for (const referer of ['https://medio.test/a', 'https://medio.test/?v=1', 'http://medio.test', 'https://localhost', 'https://medio.test/,X: 1']) {
    assert.deepEqual(publicVideoHeaders({ referer }), {});
  }
  assert.deepEqual(publicVideoHeaders({ 'User-Agent': 'Demo\r\nX: Y' }), {});
  assert.deepEqual(publicVideoHeaders({ 'User-Agent': 'A', 'user-agent': 'B' }), {});
  assert.deepEqual(publicVideoHeaders(null), {});
});

test('Autorizar un video no autoriza cabeceras y los permisos no pasan a otra instancia', async () => {
  const a = new DomainPermissions(), b = new DomainPermissions();
  assert.ok(await a.request('reproducción', 'medio.test', async () => true));
  assert.ok(!await a.request('cabeceras de video', 'medio.test', async () => false));
  assert.ok(await b.request('cabeceras de video', 'medio.test', async () => true));
  b.close();
  assert.ok(!await b.request('cabeceras de video', 'medio.test', async () => true));
});

test('Las cabeceras en pares pasan por la misma validación', () => {
  assert.deepEqual(publicVideoHeaders([{name: 'user-agent', value: 'Demo/1.0'}, {name: 'cookie', value: 'x'}]), { 'User-Agent': 'Demo/1.0' });
  assert.deepEqual(publicVideoHeaders([{ name: 'Origin', value: 'https://medio.test' }, { name: 'origin', value: 'https://otro.test' }]), {});
});

test('Copias sin bucles, sin heredar cabeceras y sin opciones incompatibles', () => {
  const url = 'https://medio.test/video';
  const other = 'https://otro.test/video';
  const list = backupSources({ url, headers: { Origin: 'https://medio.test' }, alternatives: [
    { ref: 'a' }, { ref: 'b' }, { ref: 'b' }, { url }, { url: other }, { url: other },
    { url: 'file:///video' }, { ref: 'c', drm: true }, { ref: 'fuera' },
  ] }, 'a');
  assert.deepEqual(list[0], { ref: 'b' });
  assert.equal(list.length, 2);
  const second = list[1]!;
  assert.ok('stream' in second && second.stream.url === other && second.stream.headers === undefined);
  assert.deepEqual(backupSources({ signing: {}, alternatives: [{ ref: 'x' }] }, 'a'), []);
  assert.deepEqual(trackUrls([{ url }, { url }, { url: other }, { url, headers: {} }], v => v === url), [url]);
});

test('Cambiar de servidor una vez incluso con dos eventos y cancelar una resolución pendiente', async () => {
  type Item = { n: number; nextSource?: () => Promise<Item> };
  const c = new PlaybackChoices<Item>();
  const first = async () => ({ n: 1, nextSource: async () => ({ n: 2 }) });
  assert.equal((await c.open(first))?.n, 1);
  assert.ok(c.advance());
  assert.ok(!c.advance());
  c.cancel();
  assert.equal((await c.open(first))?.n, 2);
  assert.ok(!c.advance());
  const pending = c.open(first);
  c.cancel();
  assert.equal(await pending, undefined);
});

test('La caducidad permite una sola renovación automática', async () => {
  assert.equal(expiry(10, 1000), 11000);
  assert.equal(expiry(-1, 1000), undefined);
  const c = new PlaybackChoices<{expiresAt: number}>();
  let count = 0;
  const open = () => c.open(async () => ({ expiresAt: ++count * 10 }), () => 0);
  await open();
  assert.ok(c.advance(false, 10));
  await open();
  assert.ok(!c.advance(false, 20));
  assert.equal(count, 2);
});

test('Consultas y video separan cabeceras y reducen la referencia a su origen público', () => {
  const host = (url: string) => url.startsWith('https://medio.test/') ? 'medio.test' : null;
  const fields = [['Referer', 'https://medio.test/pagina?q=dato'], ['Origin', 'https://medio.test/a'],
    ['Accept', 'text/html,*/*;q=0.8'], ['Accept-Language', 'es-MX,es;q=0.9'], ['Cookie', 'dato'],
    ['User-Agent', 'Demo/1.0'], ['Host', 'otro.test'], ['Range', 'bytes=2-9']];
  const video = { Referer: 'https://medio.test/', 'User-Agent': 'Demo/1.0' };
  assert.deepEqual(publicVideoHeaders(fields, 'video', host), video);
  assert.deepEqual(publicVideoHeaders(fields, 'query', host), {
    ...video, Accept: 'text/html,*/*;q=0.8', 'Accept-Language': 'es-MX,es;q=0.9',
  });
  assert.deepEqual(publicVideoHeaders({ Referer: 'https://a.local/', Accept: 'a\r\nb' }, 'query', host), {});
  assert.deepEqual(publicVideoHeaders([...fields, ['accept', 'otro']], 'query', host).Accept, undefined);
});

test('Un error sin alternativas permite una sola renovación automática, incluso si llegan dos eventos', async () => {
  type Item = { n: number; retrySource?: () => Promise<Item> };
  const choices = new PlaybackChoices<Item>();
  let calls = 0;
  const load = async (): Promise<Item> => ({ n: ++calls, retrySource: load });
  await choices.open(load);
  assert.ok(!choices.hasNext && !choices.advance(true));
  assert.ok(choices.advance());
  assert.ok(!choices.advance());
  choices.cancel();
  assert.equal((await choices.open(load))?.n, 2);
  assert.ok(!choices.advance());
  assert.equal(calls, 2);
});

test('La inactividad conserva lecturas por sitio, permite revocar y descarta permisos sensibles y pendientes', async () => {
  const a = new DomainPermissions();
  const yes = async () => true;
  await a.request('consulta', 'uno.test', yes);
  await a.request('consulta', 'dos.test', async () => false);
  await a.request('comunicación', 'otro', yes);
  await a.request('envío de formulario', 'uno.test', yes);
  const pending = a.request('consulta', 'tres.test', yes);
  const b = a.suspend();
  assert.equal(await pending, false);
  assert.equal(a.list().length, 0);
  assert.equal(b.list().length, 2);
  const unexpected = async () => { throw Error('Aviso repetido'); };
  assert.ok(await b.request('consulta', 'uno.test', unexpected));
  assert.equal(await b.request('consulta', 'dos.test', yes), false);
  b.forget('consulta:dos.test');
  assert.ok(await b.request('consulta', 'dos.test', yes));
  b.close();
  assert.equal(await b.request('consulta', 'uno.test', yes), false);
});

test('Las alternativas conservan sus propias pistas sin copiar cabeceras de otra fuente', () => {
  const tracks = [{url:'https://dos.test/audio'}];
  const subs = [{url:'https://dos.test/sub'}];
  const [backup] = backupSources({ url:'https://uno.test/video', headers:{Origin:'https://uno.test'},
    audioTracks:[], subtitles:[], alternatives:[{url:'https://dos.test/video', audioTracks:tracks, subtitles:subs}] }, 'id');
  assert.ok(backup && 'stream' in backup);
  assert.deepEqual(backup.stream.audioTracks, tracks);
  assert.deepEqual(backup.stream.subtitles, subs);
  assert.equal(backup.stream.headers, undefined);
});
