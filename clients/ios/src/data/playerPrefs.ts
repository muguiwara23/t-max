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
