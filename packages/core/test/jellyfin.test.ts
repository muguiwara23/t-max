import assert from 'node:assert/strict';
import { test } from 'node:test';

import { AppError, JellyfinClient, findJellyfin, jellyfinAddresses, jellyfinAuth, jellyfinSignIn, mergeJellyfin, redact, type JellyfinRequest, type JellyfinSend, type JellyfinState } from '../src/index.ts';
import { query } from './helpers.ts';

const DEV = { name: 'Sala, José', id: 'aparato-1', version: '1.0' };
const INFO = { ServerName: 'Casa', Version: '12.4.0', ProductName: 'Jellyfin Server', Id: 'x' };

function server(route: (r: JellyfinRequest, path: string) => unknown): JellyfinSend & { calls: JellyfinRequest[] } {
  const calls: JellyfinRequest[] = [];
  const f = async (r: JellyfinRequest) => {
    calls.push(r);
    const body = route(r, r.url.replace(/^https?:\/\/[^/]+/, '').split('?')[0]!);
    if (typeof body === 'number') return { status: body, text: '' };
    if (body === undefined) return { status: 404, text: '' };
    return { status: 200, text: JSON.stringify(body) };
  };
  return Object.assign(f, { calls });
}
const client = (s: JellyfinSend) => new JellyfinClient(s, { server: 'http://casa.test:8096/', userId: 'u1', token: 'permiso-secreto' }, DEV);

test('direcciones: completa lo que falte y quita lo que sobra', () => {
  assert.deepEqual(jellyfinAddresses('http://casa.test:8096/web/index.html#/home'), ['http://casa.test:8096']);
  assert.deepEqual(jellyfinAddresses(' HTTPS://casa.test/jellyfin/ '), ['https://casa.test/jellyfin']);
  assert.deepEqual(jellyfinAddresses('10.0.0.5'), ['http://10.0.0.5:8096', 'http://10.0.0.5', 'https://10.0.0.5']);
  assert.deepEqual(jellyfinAddresses('casa.test')[0], 'https://casa.test');
  assert.deepEqual(jellyfinAddresses('casa:9000'), ['http://casa:9000', 'https://casa:9000']);
  assert.deepEqual(jellyfinAddresses('  '), []);
});

test('entrar: usa el inicio de sesión nuevo y no manda la contraseña en la dirección', async () => {
  const s = server((r, p) => (p === '/System/Info/Public' ? INFO : p === '/Users/AuthenticateByName' ? { AccessToken: 'tk', User: { Id: 'u1', Name: 'Ana' } } : undefined));
  const r = await jellyfinSignIn(s, 'http://casa.test:8096', 'ana', 'clave', DEV);
  assert.deepEqual(r, { server: 'http://casa.test:8096', serverName: 'Casa', userId: 'u1', userName: 'Ana', token: 'tk' });
  const post = s.calls.at(-1)!;
  assert.equal(post.method, 'POST');
  assert.deepEqual(JSON.parse(post.body!), { Username: 'ana', Pw: 'clave' });
  assert.match(post.headers.Authorization!, /^MediaBrowser Client="T-Max", Device="Sala%2C%20Jos%C3%A9"/);
  assert.ok(!post.url.includes('clave'));
  assert.ok(!jellyfinAuth(DEV).includes('Token'));
});

test('entrar: explica qué pasó', async () => {
  const con = (over: object, login: unknown = 401) => server((_r, p) => (p === '/System/Info/Public' ? { ...INFO, ...over } : login));
  const falla = async (s: JellyfinSend, re: RegExp) => assert.rejects(jellyfinSignIn(s, 'http://casa.test', 'a', 'b', DEV), (e: unknown) => e instanceof AppError && re.test(e.detail ?? ''));
  await falla(con({}), /usuario o la contraseña/);
  await falla(con({}, 403), /no deja entrar/);
  await falla(con({ Version: '10.8.13' }), /muy viejo/);
  await falla(con({ ProductName: 'Otra cosa' }), /hay otra cosa ahí/);
});

test('entrar: prueba la siguiente dirección y sigue el cambio a https', async () => {
  const s: JellyfinSend = async (r) => {
    if (r.url.startsWith('http://casa:8096')) throw new AppError('NET_OFFLINE');
    return { status: 200, url: 'https://casa/System/Info/Public', text: JSON.stringify(INFO) };
  };
  assert.equal((await findJellyfin(s, 'casa')).server, 'https://casa');
});

test('bibliotecas: solo las de video', async () => {
  const s = server(() => ({ Items: [{ Id: 'a', Name: 'Pelis', CollectionType: 'movies' }, { Id: 'b', Name: 'Series', CollectionType: 'tvshows' }, { Id: 'c', Name: 'Música', CollectionType: 'music' }, { Id: 'd', Name: 'Revuelto' }, { Id: 'e', Name: 'Tele', CollectionType: 'livetv' }] }));
  assert.deepEqual((await client(s).libraries()).map((l) => [l.category.id, l.movies, l.series]), [['a', true, false], ['b', false, true], ['d', true, true]]);
  assert.match(s.calls[0]!.headers.Authorization!, /Token="permiso-secreto"/);
});

test('títulos: junta todas las páginas, con póster, TMDB y lo que ya se vio', async () => {
  const todos = Array.from({ length: 501 }, (_, i) => ({ Id: `m${i}`, Name: `Peli ${i}`, Type: 'Movie', RunTimeTicks: 6e10, DateCreated: '2026-01-02T00:00:00.0000000Z', CommunityRating: 7.5, ProductionYear: 2020, ProviderIds: { Tmdb: String(i) }, ImageTags: i ? {} : { Primary: 'et' }, UserData: { PlaybackPositionTicks: i ? 0 : 6e8, Played: i === 1, IsFavorite: i === 2, LastPlayedDate: i < 2 ? '2026-02-01T10:00:00Z' : undefined } }));
  const s = server((r) => { const q = query(r.url), a = Number(q.startIndex); return { Items: todos.slice(a, a + Number(q.limit)), TotalRecordCount: 501 }; });
  const r = await client(s).items({ category: { id: 'lib', name: 'x' }, movies: true, series: false }, 'movie');
  assert.equal(s.calls.length, 2);
  assert.equal(r.movies.length, 501);
  assert.deepEqual(r.movies[0], { sourceItemId: 'm0', title: 'Peli 0', poster: 'http://casa.test:8096/Items/m0/Images/Primary?maxWidth=400&quality=90&tag=et', categoryId: 'lib', rating: '7.5', year: 2020, containerExtension: null, tmdbId: '0', added: 1767312000 });
  assert.equal(r.movies[1]!.poster, null);
  assert.deepEqual([r.states[0]!.positionSec, r.states[1]!.played, r.states[2]!.favorite, r.states[2]!.at], [60, true, true, 0]);
  assert.equal(r.states[0]!.at, Date.parse('2026-02-01T10:00:00Z'));
});

const PELI = {
  Id: 'm1', Name: 'Peli', Type: 'Movie', Overview: 'De qué trata', RunTimeTicks: 6e10, Genres: ['Drama'], People: [{ Name: 'Ana', Type: 'Actor' }, { Name: 'Luis', Type: 'Director' }], BackdropImageTags: ['bb'], ProviderIds: {}, UserData: {},
  MediaSources: [
    { Id: 'm1', Name: 'Peli', Bitrate: 8_000_000, MediaStreams: [{ Type: 'Video', Width: 1920, Height: 800, VideoRange: 'SDR' }, { Type: 'Subtitle', Index: 2, Codec: 'subrip', IsExternal: false, Language: 'eng' }, { Type: 'Subtitle', Index: 3, Codec: 'subrip', IsExternal: true, Language: 'spa', DisplayTitle: 'Español' }, { Type: 'Subtitle', Index: 4, Codec: 'PGSSUB', IsExternal: true }] },
    { Id: 'v4', Name: 'Peli', Bitrate: 60_000_000, MediaStreams: [{ Type: 'Video', Width: 3840, Height: 1600, VideoRange: 'HDR' }] },
  ],
};

test('ficha de película con sus versiones', async () => {
  const { detail: d } = await client(server(() => PELI)).movie('m1');
  assert.deepEqual([d.synopsis, d.durationSec, d.cast, d.director], ['De qué trata', 6000, ['Ana'], 'Luis']);
  assert.deepEqual(d.versions, [{ id: 'm1', label: '1080p' }, { id: 'v4', label: '4K HDR' }]);
  assert.match(d.backdrop!, /Images\/Backdrop\/0\?maxWidth=1280&quality=90&tag=bb$/);
});

test('reproducir: el archivo original, la versión elegida y los subtítulos aparte', async () => {
  const c = client(server(() => PELI));
  const a = await c.playback('m1');
  assert.equal(a.url, 'http://casa.test:8096/Videos/m1/stream?static=true&mediaSourceId=m1');
  assert.deepEqual(a.subs, [{ url: 'http://casa.test:8096/Videos/m1/m1/Subtitles/3/Stream.srt', lang: 'spa', label: 'Español' }]);
  assert.ok(!a.headers.Authorization!.includes(','), 'sin comas: hay reproductores que parten la cabecera');
  assert.ok(!a.url.includes('permiso-secreto'));
  assert.match((await c.playback('m1', { version: 'v4' })).url, /mediaSourceId=v4$/);
  assert.match((await c.playback('m1', { version: 'ya-no-existe' })).url, /mediaSourceId=m1$/);
});

test('reproducir con límite: solo se convierte lo que lo pasa', async () => {
  const s = server((r) => (r.method === 'POST' ? { MediaSources: [{ ...PELI.MediaSources[0], SupportsDirectPlay: false, TranscodingUrl: '/videos/m1/master.m3u8?ApiKey=permiso-secreto' }] } : PELI));
  const c = client(s);
  assert.equal((await c.playback('m1', { maxMbps: 10 })).converted, false);
  const r = await c.playback('m1', { maxMbps: 4 });
  assert.equal(r.converted, true);
  assert.equal(r.url, 'http://casa.test:8096/videos/m1/master.m3u8?ApiKey=permiso-secreto');
  assert.equal(r.subs.length, 2); // los de adentro tampoco vienen en la copia
  assert.equal((JSON.parse(s.calls.at(-1)!.body!) as { MaxStreamingBitrate: number }).MaxStreamingBitrate, 4_000_000);
  assert.ok(!redact(r.url).includes('permiso-secreto'));
});

test('serie: temporadas, especiales, episodios sin número y los que no están', async () => {
  const s = server((_r, p) => (p.endsWith('/Seasons') ? { Items: [{ IndexNumber: 0, Name: 'Specials' }, { IndexNumber: 1, Name: 'Season 1' }, { IndexNumber: 2, Name: 'El regreso' }] }
    : p.endsWith('/Episodes') ? { Items: [
      { Id: 'e1', Type: 'Episode', Name: 'Uno', ParentIndexNumber: 1, IndexNumber: 1, RunTimeTicks: 1.2e10, UserData: { Played: true, LastPlayedDate: '2026-01-01T00:00:00Z' } },
      { Id: 'e2', Type: 'Episode', Name: 'Dos', ParentIndexNumber: 1 },
      { Id: 'e3', Type: 'Episode', Name: 'Falta', ParentIndexNumber: 1, IndexNumber: 3, LocationType: 'Virtual' },
      { Id: 'e4', Type: 'Episode', Name: 'Otro', ParentIndexNumber: 2, IndexNumber: 1 },
      { Id: 'e0', Type: 'Episode', Name: 'Extra', ParentIndexNumber: 0, IndexNumber: 1 }] }
      : { Id: 's1', Name: 'Serie', Type: 'Series', UserData: { IsFavorite: true } }));
  const { detail, states } = await client(s).series('s1');
  assert.deepEqual(detail.seasons, [{ number: 0, name: 'Especiales', episodeCount: 1 }, { number: 1, name: 'Temporada 1', episodeCount: 2 }, { number: 2, name: 'El regreso', episodeCount: 1 }]);
  assert.deepEqual(detail.episodes.map((e) => [e.sourceItemId, e.season, e.episode]), [['e1', 1, 1], ['e2', 1, 2], ['e4', 2, 1], ['e0', 0, 1]]);
  assert.deepEqual([states[0]!.kind, states[0]!.favorite, states[1]!.played, states[1]!.seriesId], ['series', true, true, 's1']);
});

test('avisos al servidor', async () => {
  const s = server(() => ({}));
  const c = client(s);
  await c.setFavorite('m1', false);
  await c.setPlayed('m1', true, 0);
  await c.setPosition('m1', 90.5, 0);
  await c.setPosition('m1', 0, 0);
  assert.deepEqual(s.calls.map((x) => `${x.method} ${x.url.slice(21)}`), ['DELETE /UserFavoriteItems/m1?userId=u1', 'POST /UserPlayedItems/m1?userId=u1&datePlayed=1970-01-01T00%3A00%3A00.000Z', 'POST /UserItems/m1/UserData?userId=u1', 'POST /UserItems/m1/UserData?userId=u1']);
  assert.deepEqual(JSON.parse(s.calls[2]!.body!), { PlaybackPositionTicks: 905000000, Played: false, LastPlayedDate: '1970-01-01T00:00:00.000Z' });
  assert.deepEqual(JSON.parse(s.calls[3]!.body!), { PlaybackPositionTicks: 0 });
});

test('sesión retirada desde el servidor: se dice qué hacer', async () => {
  await assert.rejects(client(server(() => 401)).check(), (e: unknown) => e instanceof AppError && e.code === 'AUTH_EXPIRED' && /vuelve a escribir tu contraseña/.test(e.detail ?? ''));
});

test('intro y créditos del servidor', async () => {
  const s = server(() => ({ Items: [{ Type: 'Outro', StartTicks: 1e10, EndTicks: 1.2e10 }, { Type: 'Intro', StartTicks: 0, EndTicks: 9e8 }, { Type: 'Commercial', StartTicks: 0, EndTicks: 9e8 }] }));
  assert.deepEqual(await client(s).segments('e1'), [{ kind: 'intro', start: 0, end: 90 }, { kind: 'credits', start: 1000, end: 1200 }]);
});

test('emparejar: gana lo más reciente y nada se pierde al encenderlo', () => {
  const srv = (o: Partial<JellyfinState>): JellyfinState => ({ id: 'm', kind: 'movie', title: '', positionSec: 0, durationSec: 6000, played: false, favorite: false, at: 0, ...o });
  const loc = (o: object) => ({ position: 0, completed: false, favorite: false, updated: 0, ...o });
  const nada = { progress: false, favorite: false };
  // Nuevo aquí: se trae del servidor.
  assert.deepEqual(mergeJellyfin(null, srv({ positionSec: 300, at: 50, favorite: true }), 0), { save: { position: 300, completed: false, updated: 50 }, favorite: true, push: nada });
  assert.deepEqual(mergeJellyfin(null, srv({}), 0), { save: null, favorite: null, push: nada });
  // Primera vez: lo que solo está aquí se manda, no se borra.
  assert.deepEqual(mergeJellyfin(loc({ position: 900, updated: 10, favorite: true }), srv({}), 0), { save: null, favorite: null, push: { progress: true, favorite: true } });
  // Los dos cambiaron: el más nuevo.
  assert.deepEqual(mergeJellyfin(loc({ position: 900, updated: 90 }), srv({ positionSec: 300, at: 50 }), 20).push, { progress: true, favorite: false });
  assert.deepEqual(mergeJellyfin(loc({ position: 900, updated: 40 }), srv({ positionSec: 1300, at: 50 }), 20).save, { position: 1300, completed: false, updated: 50 });
  // Se desmarcó en el servidor después de estar iguales.
  assert.deepEqual(mergeJellyfin(loc({ position: 6000, completed: true, favorite: true, updated: 10 }), srv({}), 20), { save: { position: 0, completed: false, updated: 0 }, favorite: false, push: nada });
  // Quitado de "Continuar viendo" aquí: no regresa solo.
  assert.equal(mergeJellyfin(loc({ position: 300, updated: 0 }), srv({ positionSec: 302, at: 50 }), 20).save, null);
  // Vista en los dos lados.
  assert.equal(mergeJellyfin(loc({ position: 6000, completed: true, updated: 10 }), srv({ played: true, at: 9 }), 0).save, null);
});
