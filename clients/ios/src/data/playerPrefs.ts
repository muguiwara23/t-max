// Ajustes del reproductor del celular/iPad: idioma preferido de audio y subtítulos (son de cada perfil).
// mpv elige solo la pista al abrir cada video con alang/slang.
import { getSetting, setSetting } from './db';

export type AudioLang = 'auto' | 'es' | 'en';
export type SubLang = 'off' | 'auto' | 'es' | 'en';

export const AUDIO_LABEL: Record<AudioLang, string> = { auto: 'El del canal', es: 'Español', en: 'Inglés' };
export const SUB_LABEL: Record<SubLang, string> = { off: 'Apagados', auto: 'Los del video', es: 'Español', en: 'Inglés' };

const CODES: Record<'es' | 'en', string[]> = { es: ['spa', 'es', 'esp', 'lat'], en: ['eng', 'en'] };

let cache: { audio: AudioLang; subs: SubLang } | null = null;

export async function getLangs(): Promise<{ audio: AudioLang; subs: SubLang }> {
  if (cache) return cache;
  const [a, s] = await Promise.all([getSetting('audioLang'), getSetting('subLang')]);
  cache = {
    audio: a === 'es' || a === 'en' ? a : 'auto',
    subs: s === 'es' || s === 'en' || s === 'off' ? s : 'auto',
  };
  return cache;
}

export async function setLangs(v: { audio: AudioLang; subs: SubLang }): Promise<void> {
  cache = v;
  await Promise.all([setSetting('audioLang', v.audio), setSetting('subLang', v.subs)]);
}

/** Al cambiar de perfil el idioma cambia: se vuelve a leer. */
export function invalidateLangs(): void {
  cache = null;
}

/** Propiedades de mpv para el siguiente video (también deshacen lo que se eligió a mano en el anterior). */
export async function mpvLangProps(): Promise<[string, string][]> {
  const { audio, subs } = await getLangs();
  return [
    ['alang', audio === 'auto' ? '' : CODES[audio].join(',')],
    ['slang', subs === 'es' || subs === 'en' ? CODES[subs].join(',') : ''],
    ['aid', 'auto'],
    ['sid', subs === 'off' ? 'no' : 'auto'],
  ];
}

// ---------- mpv tolerante ("como VLC") ----------
// Es del equipo (no del perfil). Encendido por defecto; se puede apagar en Ajustes si algo falla.
let tolerant: boolean | null = null;

export async function getTolerant(): Promise<boolean> {
  if (tolerant === null) tolerant = (await getSetting('mpvTolerant')) !== 'off';
  return tolerant;
}

export async function setTolerant(on: boolean): Promise<void> {
  tolerant = on;
  await setSetting('mpvTolerant', on ? 'on' : 'off');
}

/**
 * mpv "tolerante, como VLC" (receta en el proyecto: opciones estándar de mpv/FFmpeg que usan otros reproductores
 * de IPTV con mpv):
 *  · stream-lavf-o reconnect…: si el servidor corta, FFmpeg vuelve a conectar solo (también en vivo). No se
 *    reconecta ante errores 4xx: los enlaces con token vencido los vuelve a pedir la app.
 *  · demuxer-lavf-o fflags=+genpts+discardcorrupt: inventa los tiempos que faltan y tira los cuadros dañados.
 *  · audio-stream-silence: silencio en vez de chasquidos cuando el audio se queda sin datos.
 *  · demuxer-lavf-analyzeduration 1.5: arrancar antes (0 = lo normal de FFmpeg).
 * Apagado se mandan vacías, para que no se queden puestas del video anterior (mpv las conserva).
 */
export function mpvTolerant(on: boolean): [string, string][] {
  return on
    ? [
        ['stream-lavf-o', 'reconnect=1,reconnect_streamed=1,reconnect_on_network_error=1,reconnect_delay_max=5'],
        ['demuxer-lavf-o', 'fflags=+genpts+discardcorrupt'],
        ['audio-stream-silence', 'yes'],
        ['demuxer-lavf-analyzeduration', '1.5'],
      ]
    : [
        ['stream-lavf-o', ''],
        ['demuxer-lavf-o', ''],
        ['audio-stream-silence', 'no'],
        ['demuxer-lavf-analyzeduration', '0'],
      ];
}
