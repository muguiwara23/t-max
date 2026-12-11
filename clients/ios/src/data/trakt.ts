// Trakt (https://trakt.tv), OPCIONAL y apagado por defecto. Escrito para T-Max (GPL-3.0) a partir de la
// documentación pública de la API de Trakt (v2): autorización "de dispositivo" y scrobble.
//
// Como el repositorio es público, T-Max no trae una llave de Trakt: la persona crea su propia "app" gratis en
// trakt.tv/oauth/applications (redirect: urn:ietf:wg:oauth:2.0:oob) y pega su Client ID y Client Secret.
// Conectado, se manda a TU cuenta de Trakt qué película o episodio ves (por su número de TMDB) y tu avance.
// Las llaves y los tokens se guardan en el almacén seguro del equipo; nunca en el repositorio ni en el respaldo.
import * as SecureStore from 'expo-secure-store';

const API = 'https://api.trakt.tv';
const STORE = 'tmax.trakt';
const REDIRECT = 'urn:ietf:wg:oauth:2.0:oob';

interface TraktStore {
  clientId: string;
  clientSecret: string;
  accessToken?: string;
  refreshToken?: string;
  /** Segundos desde 1970 en que vence el token. */
  expiresAt?: number;
  user?: string;
}

let cache: TraktStore | null | undefined;

async function load(): Promise<TraktStore | null> {
  if (cache !== undefined) return cache;
  try {
    const raw = await SecureStore.getItemAsync(STORE);
    cache = raw ? (JSON.parse(raw) as TraktStore) : null;
  } catch {
    cache = null;
  }
  return cache;
}

async function save(s: TraktStore | null): Promise<void> {
  cache = s;
  if (s) await SecureStore.setItemAsync(STORE, JSON.stringify(s));
  else await SecureStore.deleteItemAsync(STORE).catch(() => {});
}

export interface TraktStatus {
  /** Tiene llaves de su app de Trakt. */
  hasApp: boolean;
  connected: boolean;
  user: string | null;
}

export async function traktStatus(): Promise<TraktStatus> {
  const s = await load();
  return { hasApp: !!(s?.clientId && s.clientSecret), connected: !!s?.accessToken, user: s?.user ?? null };
}

/** Guarda las llaves de la app de Trakt de la persona (borra la conexión anterior). */
export async function setTraktApp(clientId: string, clientSecret: string): Promise<void> {
  const id = clientId.trim();
  const secret = clientSecret.trim();
  await save(id && secret ? { clientId: id, clientSecret: secret } : null);
}

async function call(path: string, body: unknown, s: TraktStore, auth: boolean): Promise<Response> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 10000);
  try {
    return await fetch(API + path, {
      method: 'POST',
      signal: ctl.signal,
      headers: {
        'Content-Type': 'application/json',
        'trakt-api-version': '2',
        'trakt-api-key': s.clientId,
        ...(auth && s.accessToken ? { Authorization: `Bearer ${s.accessToken}` } : {}),
      },
      body: JSON.stringify(body),
    });
  } finally {
    clearTimeout(t);
  }
}

// ---------- conectar (código en pantalla) ----------
export interface DeviceCode {
  deviceCode: string;
  userCode: string;
  url: string;
  /** Segundos entre preguntas. */
  interval: number;
  expiresIn: number;
}

/** Paso 1: Trakt da un código corto que la persona escribe en trakt.tv/activate (desde el celular o la compu). */
export async function traktStartConnect(): Promise<DeviceCode> {
  const s = await load();
  if (!s?.clientId) throw new Error('Primero pega el Client ID y el Client Secret de tu app de Trakt.');
  const r = await call('/oauth/device/code', { client_id: s.clientId }, s, false);
  if (!r.ok) throw new Error(`Trakt no aceptó el Client ID (${r.status}).`);
  const j = (await r.json()) as { device_code: string; user_code: string; verification_url: string; interval: number; expires_in: number };
  return { deviceCode: j.device_code, userCode: j.user_code, url: j.verification_url, interval: Math.max(5, j.interval || 5), expiresIn: j.expires_in || 600 };
}

/**
 * Paso 2: se pregunta cada `interval` segundos si ya se autorizó.
 * 'ok' = conectado · 'wait' = todavía no · 'slow' = preguntar más despacio · 'fail' = venció, se negó o ya se usó.
 */
export async function traktPollConnect(code: DeviceCode): Promise<'ok' | 'wait' | 'slow' | 'fail'> {
  const s = await load();
  if (!s) return 'fail';
  const r = await call('/oauth/device/token', { code: code.deviceCode, client_id: s.clientId, client_secret: s.clientSecret }, s, false).catch(() => null);
  if (!r) return 'wait';
  if (r.status === 400) return 'wait';
  if (r.status === 429) return 'slow';
  if (!r.ok) return 'fail';
  const j = (await r.json()) as { access_token: string; refresh_token: string; expires_in: number; created_at: number };
  const next: TraktStore = { ...s, accessToken: j.access_token, refreshToken: j.refresh_token, expiresAt: (j.created_at || Date.now() / 1000) + (j.expires_in || 0) };
  // Nombre de usuario, solo para mostrar "Conectado como …".
  try {
    const me = await fetch(`${API}/users/settings`, {
      headers: { 'trakt-api-version': '2', 'trakt-api-key': s.clientId, Authorization: `Bearer ${j.access_token}` },
    });
    if (me.ok) next.user = ((await me.json()) as { user?: { username?: string } }).user?.username ?? undefined;
  } catch {
    // sin nombre, no pasa nada
  }
  await save(next);
  return 'ok';
}

export async function traktDisconnect(): Promise<void> {
  const s = await load();
  if (s?.accessToken) await call('/oauth/revoke', { token: s.accessToken, client_id: s.clientId, client_secret: s.clientSecret }, s, false).catch(() => null);
  await save(s ? { clientId: s.clientId, clientSecret: s.clientSecret } : null);
}

/** Token vigente (lo renueva si vence en menos de un día). null = no conectado. */
async function ready(): Promise<TraktStore | null> {
  const s = await load();
  if (!s?.accessToken) return null;
  if (s.expiresAt && s.refreshToken && s.expiresAt - Date.now() / 1000 < 86400) {
    const r = await call('/oauth/token', {
      refresh_token: s.refreshToken, client_id: s.clientId, client_secret: s.clientSecret, redirect_uri: REDIRECT, grant_type: 'refresh_token',
    }, s, false).catch(() => null);
    if (r?.ok) {
      const j = (await r.json()) as { access_token: string; refresh_token: string; expires_in: number; created_at: number };
      const next = { ...s, accessToken: j.access_token, refreshToken: j.refresh_token, expiresAt: (j.created_at || Date.now() / 1000) + (j.expires_in || 0) };
      await save(next);
      return next;
    }
    if (r && (r.status === 400 || r.status === 401)) {
      // La persona quitó el acceso desde Trakt: se desconecta (las llaves de su app se quedan).
      await save({ clientId: s.clientId, clientSecret: s.clientSecret });
      return null;
    }
  }
  return s;
}

// ---------- lo que se ve ----------
export interface TraktItem {
  kind: 'movie' | 'episode';
  /** Número de TMDB de la película o de la serie. */
  tmdb: string | null | undefined;
  season?: number | null;
  episode?: number | null;
}

function body(it: TraktItem): Record<string, unknown> | null {
  const id = Number(it.tmdb);
  if (!Number.isFinite(id) || id <= 0) return null;
  if (it.kind === 'movie') return { movie: { ids: { tmdb: id } } };
  if (it.season == null || it.episode == null) return null;
  return { show: { ids: { tmdb: id } }, episode: { season: it.season, number: it.episode } };
}

/**
 * Avisa a Trakt qué se está viendo: 'start' al reproducir, 'pause' al pausar, 'stop' al salir o terminar
 * (con 80 % o más, Trakt lo marca como visto). No hace nada si no está conectado o el título no trae TMDB.
 */
export async function traktScrobble(action: 'start' | 'pause' | 'stop', it: TraktItem, progressPct: number): Promise<void> {
  const b = body(it);
  if (!b) return;
  const s = await ready();
  if (!s) return;
  await call(`/scrobble/${action}`, { ...b, progress: Math.max(0, Math.min(100, Math.round(progressPct * 10) / 10)) }, s, true).catch(() => null);
}

/** Marcar visto / no visto a mano también en Trakt. */
export async function traktHistory(watched: boolean, items: TraktItem[]): Promise<void> {
  const s = await ready();
  if (!s) return;
  const movies: unknown[] = [];
  const shows = new Map<number, Map<number, number[]>>();
  for (const it of items) {
    const id = Number(it.tmdb);
    if (!Number.isFinite(id) || id <= 0) continue;
    if (it.kind === 'movie') movies.push({ ids: { tmdb: id } });
    else if (it.season != null && it.episode != null) {
      const seasons = shows.get(id) ?? new Map<number, number[]>();
      seasons.set(it.season, [...(seasons.get(it.season) ?? []), it.episode]);
      shows.set(id, seasons);
    }
  }
  if (movies.length === 0 && shows.size === 0) return;
  const showList = [...shows].map(([id, seasons]) => ({
    ids: { tmdb: id },
    seasons: [...seasons].map(([n, eps]) => ({ number: n, episodes: eps.map((e) => ({ number: e })) })),
  }));
  await call(watched ? '/sync/history' : '/sync/history/remove', { movies, shows: showList }, s, true).catch(() => null);
}
