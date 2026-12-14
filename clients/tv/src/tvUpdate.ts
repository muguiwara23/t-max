// Actualizar T-Max TV desde la propia TV, sin servidor propio: el flujo "App Android TV (T-Max TV)"
// publica en el repositorio público un aviso (tv.json, en el Release "tv-latest") y el .apk firmado
// con la llave de T-Max. La TV solo lee ese aviso (una vez al día o al pedirlo) — no envía ningún dato.
import { IS_PRO } from '@shared/edition';
import * as FileSystem from 'expo-file-system/legacy';
import * as IntentLauncher from 'expo-intent-launcher';

import { getSetting, setSetting } from '@shared/data/db';
import { compareVersions } from '@shared/data/update-model';

import { TV_VERSION } from './version';

const LATEST = 'https://github.com/muguiwara23/t-max/releases/download/tv-latest/tv.json';
const DAY = 24 * 3600000;

export interface TvUpdate {
  version: string;
  apk: string;
  date: string | null;
}

function parse(raw: unknown): TvUpdate | null {
  const o = raw as { tv?: unknown; apk?: unknown; date?: unknown } | null;
  if (!o || typeof o.tv !== 'string' || typeof o.apk !== 'string') return null;
  if (!/^https:\/\/github\.com\/muguiwara23\/t-max\/releases\/download\//.test(o.apk)) return null; // solo del repositorio de T-Max
  return { version: o.tv, apk: o.apk, date: typeof o.date === 'string' ? o.date : null };
}

/** Devuelve la versión nueva si la hay (null si ya está al día). Sin `force`, revisa máx. una vez al día. */
export async function checkTvUpdate(force = false): Promise<TvUpdate | null> {
  if (IS_PRO) return null; // T-MaxPro no se actualiza desde los Releases públicos (sería la app normal).
  const last = Number((await getSetting('tvUpdateCheck')) ?? 0);
  let info: TvUpdate | null = null;
  if (force || Date.now() - last > DAY) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 15000);
    try {
      const r = await fetch(LATEST, { headers: { Accept: 'application/json' }, cache: 'no-store', signal: ctrl.signal });
      await setSetting('tvUpdateCheck', String(Date.now()));
      if (r.status === 404) return null; // todavía no hay nada publicado
      if (!r.ok) throw new Error(`GitHub respondió ${r.status}`);
      info = parse(await r.json());
      await setSetting('tvUpdateInfo', info ? JSON.stringify(info) : '');
    } finally {
      clearTimeout(t);
    }
  } else {
    const raw = await getSetting('tvUpdateInfo');
    info = raw ? parse(JSON.parse(raw)) : null;
  }
  return info && compareVersions(info.version, TV_VERSION) > 0 ? info : null;
}

/** Baja el .apk y abre el instalador de Android (la persona solo confirma "Instalar"). */
export async function installTvUpdate(info: TvUpdate, onProgress: (pct: number) => void): Promise<void> {
  const dest = `${FileSystem.cacheDirectory}T-Max-TV-${info.version}.apk`;
  await FileSystem.deleteAsync(dest, { idempotent: true });
  const dl = FileSystem.createDownloadResumable(info.apk, dest, {}, (p) => {
    if (p.totalBytesExpectedToWrite > 0) onProgress(Math.round((p.totalBytesWritten / p.totalBytesExpectedToWrite) * 100));
  });
  const res = await dl.downloadAsync();
  if (!res || res.status !== 200) throw new Error('No se pudo descargar la actualización.');
  const uri = await FileSystem.getContentUriAsync(res.uri);
  await IntentLauncher.startActivityAsync('android.intent.action.VIEW', {
    data: uri,
    type: 'application/vnd.android.package-archive',
    flags: 1, // FLAG_GRANT_READ_URI_PERMISSION
  });
}
