// Saltar intro, resumen y créditos con TheIntroDB (https://theintrodb.org, base de datos comunitaria y gratuita).
// APAGADO por defecto. Encendido, al abrir una película o un episodio se pide a api.theintrodb.org solo el número de
// TMDB del título (y temporada/episodio y duración): TheIntroDB ve eso y la IP de la casa. Nada más sale del equipo.
// API pública v4 (lectura sin llave): GET /v4/media?tmdb_id=…[&season=…&episode=…][&duration_ms=…]
//   → { intro: [{ start_ms, end_ms }], recap: [...], credits: [...], preview: [...] }  (null = desde el inicio / hasta el final)
import { getSetting, setSetting } from './db';

export type SkipMode = 'off' | 'button' | 'auto';
export const SKIP_LABEL: Record<SkipMode, string> = { off: 'Apagado', button: 'Botón para saltar', auto: 'Saltar solo' };

export async function getSkipMode(): Promise<SkipMode> {
  const v = await getSetting('skipMode').catch(() => null);
  return v === 'button' || v === 'auto' ? v : 'off';
}

export async function setSkipMode(m: SkipMode): Promise<void> {
  await setSetting('skipMode', m);
}

import { parseSkips, type SkipSeg } from './introdb-model';

import { jellyfinSkips } from './jellyfin';

export { activeSkip, parseSkips, type SkipSeg } from './introdb-model';

const cache = new Map<string, SkipSeg[]>();

/** Partes que se pueden saltar de una película (sin temporada) o de un episodio. Vacío si no hay datos o falla. */
export async function fetchSkips(q: { tmdb: string | null | undefined; season?: number | null; episode?: number | null; durationSec?: number | null; item?: { sourceId: string; streamId: string } }): Promise<SkipSeg[]> {
  // Jellyfin puede tener la intro y los créditos ya marcados: se le pregunta primero a tu servidor.
  const own = q.item ? await jellyfinSkips(q.item.sourceId, q.item.streamId).catch(() => null) : null;
  if (own) return own;
  const tmdb = String(q.tmdb ?? '').trim();
  if (!/^\d+$/.test(tmdb)) return [];
  const tv = q.season != null && q.episode != null;
  let url = `https://api.theintrodb.org/v4/media?tmdb_id=${tmdb}`;
  if (tv) url += `&season=${q.season}&episode=${q.episode}`;
  if (q.durationSec && q.durationSec > 60) url += `&duration_ms=${Math.round(q.durationSec * 1000)}`;
  const hit = cache.get(url);
  if (hit) return hit;
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 6000);
  try {
    const res = await fetch(url, { signal: ctl.signal, headers: { Accept: 'application/json' } });
    if (!res.ok) return [];
    const out = parseSkips(await res.json());
    cache.set(url, out);
    return out;
  } catch {
    return [];
  } finally {
    clearTimeout(t);
  }
}
