import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AppError } from '../src/errors.ts';
import { redact, redactHeaders } from '../src/redact.ts';
import { parseStalkerChannels, parseStalkerDayTable, parseStalkerEpisodes, parseStalkerSeasons, parseStalkerShortEpg, parseStalkerVodPage, resolveStalkerApi, sameStalkerHost, StalkerClient, stalkerStaticUrl, stalkerHeaders, stripCmd } from '../src/stalker.ts';
import { fakeHttp, fixtureJson, query } from './helpers.ts';

const cfg = { portalUrl: 'http://stalker.example.test/stalker_portal/c/', mac: '00:1A:79:00:00:00', timezone: 'America/Mexico_City', lang: 'es' };
const expected = fixtureJson('stalker/expected_headers.json') as { headers: Record<string, string>; redacted: Record<string, string> };

test('Stalker: ruta del API según la URL del portal', () => {
  assert.equal(resolveStalkerApi('http://stalker.example.test/stalker_portal/c/'), 'http://stalker.example.test/stalker_portal/server/load.php');
  assert.equal(resolveStalkerApi('stalker.example.test/c'), 'http://stalker.example.test/portal.php');
  assert.equal(resolveStalkerApi('http://x.test/portal.php?x=1'), 'http://x.test/portal.php');
});

test('Stalker: cabeceras exactas y su versión redactada', () => {
  const h = stalkerHeaders(cfg, 'FAKE-TOKEN-0000000000000001');
  assert.deepEqual(h, expected.headers);
  assert.deepEqual(redactHeaders(h), expected.redacted);
});

test('Stalker: canales, catch-up en días y cmd', () => {
  const ch = parseStalkerChannels(fixtureJson('stalker/get_all_channels.json'));
  assert.equal(ch.length, 2);
  assert.equal(ch[0]!.epgChannelId, 'canal1.test');
  assert.equal(ch[1]!.epgChannelId, null);
  assert.equal(ch[1]!.catchupDays, 3);
  assert.equal(ch[0]!.stalkerCmd, 'ffmpeg http://localhost/ch/101_');
  assert.equal(stripCmd('ffmpeg http://a.test/x'), 'http://a.test/x');
});

test('Stalker: handshake → token → canales → create_link', async () => {
  const http = fakeHttp((req) => {
    const q = query(req.url);
    if (q.action === 'handshake') {
      assert.equal(req.headers?.Authorization, undefined);
      return { body: fixtureJson('stalker/handshake.json') };
    }
    assert.equal(req.headers?.Authorization, 'Bearer FAKE-TOKEN-0000000000000001');
    assert.equal(req.headers?.['User-Agent'], expected.headers['User-Agent']);
    if (q.action === 'get_genres') return { body: fixtureJson('stalker/get_genres.json') };
    if (q.action === 'get_all_channels') return { body: fixtureJson('stalker/get_all_channels.json') };
    if (q.action === 'create_link') {
      assert.equal(q.cmd, 'ffmpeg http://localhost/ch/101_');
      return { body: fixtureJson('stalker/create_link.json') };
    }
    if (q.action === 'get_profile') return { body: fixtureJson('stalker/get_profile.json') };
    return undefined;
  });
  const c = new StalkerClient(http, cfg);
  // Dos peticiones en paralelo sin token → un solo handshake.
  const [genres] = await Promise.all([c.genres(), c.channels()]);
  assert.deepEqual(genres.map((g) => g.name), ['Noticias', 'Deportes']);
  const channels = await c.channels();
  const link = await c.createLink(channels[0]!.stalkerCmd!);
  assert.ok(link.url.startsWith('http://stalker.example.test/play/live.php?'));
  assert.equal(redact(link.url), 'http://stalker.example.test/play/live.php?mac=***&stream=101&extension=ts&play_token=***');
  assert.equal(http.calls.filter((r) => query(r.url).action === 'handshake').length, 1);
  assert.equal(link.headers['User-Agent'], expected.headers['User-Agent']);
  assert.ok(link.headers.Cookie?.startsWith('mac=00:1A:79'));
});

test('Stalker: token invalidado → renueva el token y reintenta create_link una vez', async () => {
  let handshakes = 0;
  const http = fakeHttp((req) => {
    const q = query(req.url);
    if (q.action === 'handshake') {
      handshakes++;
      return { body: { js: { token: `TOKEN-${handshakes}` } } };
    }
    if (q.action === 'get_profile') return { body: { js: {} } };
    if (q.action === 'create_link') {
      // El primer token ya no sirve: el portal devuelve el cmd sin resolver.
      if (req.headers?.Authorization === 'Bearer TOKEN-1') return { body: { js: { cmd: 'ffmpeg http://localhost/ch/101_' } } };
      return { body: fixtureJson('stalker/create_link.json') };
    }
    return undefined;
  });
  const c = new StalkerClient(http, cfg);
  const link = await c.createLink('ffmpeg http://localhost/ch/101_');
  assert.ok(link.url.startsWith('http://stalker.example.test/play/'));
  assert.equal(handshakes, 2);
});

test('Stalker: portal sin token = MAC no registrada', async () => {
  const c = new StalkerClient(fakeHttp(() => ({ body: { js: {} } })), cfg);
  await assert.rejects(c.genres(), (e: unknown) => e instanceof AppError && e.code === 'AUTH_INVALID');
});

test('Stalker: sesión rechazada (401) o caducada → handshake nuevo', async () => {
  let handshakes = 0;
  let rejectOnce = true;
  const http = fakeHttp((req) => {
    const q = query(req.url);
    if (q.action === 'handshake') {
      handshakes++;
      return { body: { js: { token: `TOKEN-${handshakes}` } } };
    }
    if (q.action === 'get_profile') return { body: { js: {} } };
    if (q.action === 'get_genres') {
      if (rejectOnce) {
        rejectOnce = false;
        return { status: 401, body: '' };
      }
      assert.equal(req.headers?.Authorization, `Bearer TOKEN-${handshakes}`);
      return { body: fixtureJson('stalker/get_genres.json') };
    }
    return undefined;
  });
  const c = new StalkerClient(http, cfg);
  assert.equal((await c.genres()).length, 2);
  assert.equal(handshakes, 2);
  // Pasado el tiempo de vida del token, la siguiente petición hace handshake sola.
  const realNow = Date.now;
  Date.now = () => realNow() + StalkerClient.TOKEN_TTL_MS + 1000;
  try {
    await c.genres();
  } finally {
    Date.now = realNow;
  }
  assert.equal(handshakes, 3);
});

test('Stalker: watchdog manda señal de vida con el token y no rompe si falla', async () => {
  const events: string[] = [];
  let calls = 0;
  const http = fakeHttp((req) => {
    const q = query(req.url);
    if (q.action === 'handshake') return { body: { js: { token: 'TOKEN-W' } } };
    if (q.action === 'get_profile') return { body: { js: {} } };
    if (q.type === 'watchdog') {
      calls++;
      assert.equal(q.action, 'get_events');
      assert.equal(q.cur_play_type, '1');
      assert.equal(req.headers?.Authorization, 'Bearer TOKEN-W');
      return calls === 1 ? { body: { js: { data: {} } } } : { status: 401, body: '' };
    }
    if (q.action === 'get_genres') return { body: fixtureJson('stalker/get_genres.json') };
    return undefined;
  });
  const c = new StalkerClient(http, { ...cfg, onEvent: (e) => events.push(e) });
  await c.watchdog(true); // sin token todavía: no hace nada
  assert.equal(calls, 0);
  await c.genres();
  await c.watchdog(true);
  await c.watchdog(true);
  assert.equal(calls, 2);
  assert.ok(events.includes('handshake'));
  assert.ok(events.includes('watchdog-fail'));
});

import { deriveStalkerDeviceIds, encodeStalkerCmd, sha1Hex } from '../src/index.ts';

test('Stalker: cmd viaja como lo manda un MAG (sin doble codificación)', () => {
  assert.equal(encodeStalkerCmd('ffmpeg http://localhost/ch/101_'), 'ffmpeg%20http://localhost/ch/101_');
  assert.equal(encodeStalkerCmd('ffrt http://x.test/a%3Ab?c=1&d=2#e'), 'ffrt%20http://x.test/a%3Ab?c=1%26d=2%23e');
  assert.equal(encodeStalkerCmd('canal ñ'), 'canal%20%C3%B1');
});

test('Stalker: device_id derivados de la MAC (solo para rellenar), MAC inválida = null', () => {
  const d = deriveStalkerDeviceIds('00:1a:79:00:00:00')!;
  assert.equal(d.deviceId1.length, 64);
  assert.notEqual(d.deviceId1, d.deviceId2);
  assert.equal(deriveStalkerDeviceIds('no-es-mac'), null);
});

test('Stalker: handshake con prehash, perfil MAG250 completo y watchdog del portal', async () => {
  let profileQuery: Record<string, string> = {};
  const http = fakeHttp((req) => {
    const q = query(req.url);
    if (q.action === 'handshake') {
      assert.equal(q.prehash, sha1Hex('00:1A:79:00:00:00'));
      return { body: { js: { token: 'T1', random: 'abc123' } } };
    }
    if (q.action === 'get_profile') {
      profileQuery = q;
      return { body: { js: { id: '1', status: 0, watchdog_timeout: 90 } } };
    }
    if (q.action === 'get_genres') return { body: fixtureJson('stalker/get_genres.json') };
    return undefined;
  });
  const c = new StalkerClient(http, { ...cfg, serialNumber: 'SN0000TEST', deviceId1: 'DEV1', deviceId2: 'DEV2' });
  await c.genres();
  assert.equal(profileQuery.stb_type, 'MAG250');
  assert.equal(profileQuery.sn, 'SN0000TEST');
  assert.equal(profileQuery.device_id, 'DEV1');
  assert.equal(profileQuery.device_id2, 'DEV2');
  assert.equal(JSON.parse(profileQuery.metrics!).random, 'abc123');
  assert.ok(profileQuery.ver!.includes('PORTAL version'));
  assert.equal(c.watchdogSeconds, 90);
  const h = http.calls.find((r) => query(r.url).action === 'get_genres')!.headers!;
  assert.equal(h.SN, 'SN0000TEST');
  assert.ok(h.Cookie!.includes('__cfduid='));
});

test('Stalker: portal que pide usuario (status 2) → do_auth → perfil otra vez', async () => {
  let second = '';
  const http = fakeHttp((req) => {
    const q = query(req.url);
    if (q.action === 'handshake') return { body: { js: { token: 'T1' } } };
    if (q.action === 'get_profile') {
      if (q.auth_second_step === '1') {
        second = 'ok';
        return { body: { js: { id: '1', status: 0 } } };
      }
      return { body: { js: { status: 2, msg: 'Login required' } } };
    }
    if (q.action === 'do_auth') {
      assert.equal(q.login, 'demo_user');
      return { body: { js: true } };
    }
    if (q.action === 'get_genres') return { body: fixtureJson('stalker/get_genres.json') };
    return undefined;
  });
  const c = new StalkerClient(http, { ...cfg, login: 'demo_user', password: 'demo_pass' });
  assert.equal((await c.genres()).length, 2);
  assert.equal(second, 'ok');
  // Sin usuario configurado: error claro, sin reintentos infinitos.
  const c2 = new StalkerClient(http, cfg);
  await assert.rejects(c2.genres(), (e: unknown) => e instanceof AppError && /usuario y contraseña/.test(e.message));
});

test('Stalker: bloqueo y conflicto de aparato con el texto del portal; "Authorization failed." en texto plano', async () => {
  const blocked = fakeHttp((req) => {
    const q = query(req.url);
    if (q.action === 'handshake') return { body: { js: { token: 'T1' } } };
    if (q.action === 'get_profile') return { body: { js: { status: 1, block_msg: 'Device ID mismatch.<br/> Call the provider.' } } };
    return undefined;
  });
  await assert.rejects(new StalkerClient(blocked, cfg).genres(), (e: unknown) => e instanceof AppError && /otro aparato/.test(e.message));
  const plain = fakeHttp((req) => (query(req.url).action === 'handshake' ? { body: 'Authorization failed.' } : undefined));
  await assert.rejects(new StalkerClient(plain, cfg).genres(), (e: unknown) => e instanceof AppError && e.code === 'AUTH_INVALID');
});

test('parseStalkerShortEpg: guía corta del portal (datos inventados)', () => {
  const r = parseStalkerShortEpg({
    js: [
      { id: '2', name: 'Noticias de la noche', descr: 'Resumen', start_timestamp: '1800003600', stop_timestamp: '1800007200' },
      { id: '1', name: 'Película', descr: '', start_timestamp: 1800000000, stop_timestamp: 1800003600 },
      { id: '3', name: '', start_timestamp: 1800007200, stop_timestamp: 1800010800 },
      { id: '4', name: 'Sin fin', start_timestamp: 1800010800, stop_timestamp: 0 },
    ],
  });
  assert.equal(r.length, 2);
  assert.deepEqual(r[0], { start: 1800000000000, end: 1800003600000, title: 'Película', description: null });
  assert.equal(r[1]!.title, 'Noticias de la noche');
  assert.equal(r[1]!.description, 'Resumen');
  assert.deepEqual(parseStalkerShortEpg({ js: null }), []);
});

test('Stalker VOD: página del catálogo y temporadas (datos inventados)', () => {
  const page = parseStalkerVodPage({
    js: {
      total_items: '30', max_page_items: '14', data: [
        { id: '10', name: 'Película de prueba', description: 'Una historia', year: '2021-05-01', time: '95', rating_imdb: '7.1', screenshot_uri: '/stalker_portal/screenshots/10.jpg', cmd: '/media/10.mpg', is_series: '0' },
        { id: '11', name: 'Serie de prueba', cmd: '/media/11.mpg', is_series: 1, screenshot_uri: 'http://img.example.test/11.jpg', rating_imdb: 'N/A' },
        { id: '', name: 'sin id', cmd: 'x' },
      ],
    },
  }, 'http://stalker.example.test/stalker_portal/c/');
  assert.equal(page.total, 30);
  assert.equal(page.perPage, 14);
  assert.equal(page.items.length, 2);
  assert.equal(page.items[0]!.poster, 'http://stalker.example.test/stalker_portal/screenshots/10.jpg');
  assert.equal(page.items[0]!.year, 2021);
  assert.equal(page.items[0]!.durationMin, 95);
  assert.equal(page.items[0]!.isSeries, false);
  assert.equal(page.items[1]!.isSeries, true);
  assert.equal(page.items[1]!.rating, null);

  const seasons = parseStalkerSeasons({
    js: { data: [
      { id: '11:2', name: 'Temporada 2', series: [1, 2, 3], cmd: 'eyJ0eXBlIjoic2VyaWVzIn0=' },
      { id: '11:1', name: 'Temporada 1', series: ['1', '2'], cmd: 'eyJzZWFzb24iOjF9' },
    ] },
  });
  assert.deepEqual(seasons.map((x) => x.number), [1, 2]);
  assert.deepEqual(seasons[1]!.episodes.map((e) => e.number), [1, 2, 3]);

  // Portal que no manda `cmd` en la lista y tiene los archivos aparte.
  const p2 = parseStalkerVodPage({ js: { data: [{ movie_id: 77, o_name: 'Original', cover: 'http://img.example.test/77.jpg', has_files: 1 }] } }, 'http://stalker.example.test/c/');
  assert.equal(p2.items[0]!.id, '77');
  assert.equal(p2.items[0]!.cmd, '');
  assert.equal(p2.items[0]!.hasFiles, true);
  const eps = parseStalkerEpisodes({ js: { data: [{ id: 'e2', name: 'Episodio 2', series_number: 2 }, { id: 'e1', name: 'Episodio 1', series_number: '1' }] } });
  assert.deepEqual(eps.map((e) => [e.number, e.id]), [[1, 'e1'], [2, 'e2']]);
});

test('parseStalkerDayTable lee la guía del día con su archivo', () => {
  const r = parseStalkerDayTable({
    js: {
      total_items: 2, max_page_items: 10,
      data: [
        { id: '101', name: 'Noticias', descr: 'x', start_timestamp: '1700000000', stop_timestamp: '1700003600', mark_archive: '1' },
        { id: '102', name: 'Película', start_timestamp: '1700003600', stop_timestamp: '1700010800', mark_archive: 0 },
        { id: '', name: 'Sin id', start_timestamp: '1', stop_timestamp: '2' },
      ],
    },
  });
  assert.equal(r.items.length, 2);
  assert.equal(r.items[0]!.archived, true);
  assert.equal(r.items[1]!.archived, false);
  assert.equal(r.items[0]!.start, 1700000000000);
  assert.equal(r.total, 2);
});

test('enlace fijo de Stalker: solo con las dos banderas en 0 y un http(s) que no es localhost', () => {
  assert.equal(stalkerStaticUrl({ use_http_tmp_link: '0', use_load_balancing: '0', cmd: 'ffmpeg http://cdn.test:8080/live/1.ts' }), 'http://cdn.test:8080/live/1.ts');
  assert.equal(stalkerStaticUrl({ use_http_tmp_link: 0, use_load_balancing: false, cmd: 'http://cdn.test/1.m3u8' }), 'http://cdn.test/1.m3u8');
  assert.equal(stalkerStaticUrl({ use_http_tmp_link: '1', use_load_balancing: '0', cmd: 'ffmpeg http://cdn.test/1.ts' }), null);
  assert.equal(stalkerStaticUrl({ use_http_tmp_link: '0', use_load_balancing: '1', cmd: 'ffmpeg http://cdn.test/1.ts' }), null);
  assert.equal(stalkerStaticUrl({ use_http_tmp_link: '0', use_load_balancing: '0', cmd: 'ffrt3 http://localhost/ch/1_' }), null);
  assert.equal(stalkerStaticUrl({ use_http_tmp_link: '0', use_load_balancing: '0', cmd: 'ffmpeg http://127.0.0.1/ch/1' }), null);
  assert.equal(stalkerStaticUrl({ cmd: 'ffmpeg http://cdn.test/1.ts' }), null); // sin banderas: no se asume
});

test('cookie de la MAC solo al mismo servidor del portal', () => {
  assert.equal(sameStalkerHost('http://portal.test/stalker_portal/c/', 'http://portal.test:8080/x.ts'), true);
  assert.equal(sameStalkerHost('https://portal.test/c/', 'http://portal.test/x.ts'), false);
  assert.equal(sameStalkerHost('portal.test', 'http://cdn.test/x.ts'), false);
});
