// Idioma preferido: al abrir un video se elige sola la pista de audio y los subtítulos en el idioma
// que se puso en Ajustes. Las pistas traen el idioma como código ("es", "spa", "eng"…) o en el nombre.
import type { VideoPlayer } from 'expo-video';

import type { AudioLang, SubLang } from './tvPrefs';

const CODES: Record<'es' | 'en', string[]> = { es: ['es', 'spa', 'esp'], en: ['en', 'eng'] };
const WORDS: Record<'es' | 'en', string[]> = { es: ['spanish', 'español', 'espanol', 'castellano', 'latino'], en: ['english', 'inglés', 'ingles'] };

export function isLang(track: { language?: string | null; label?: string | null }, lang: 'es' | 'en'): boolean {
  const lng = (track.language ?? '').toLowerCase().replace('_', '-');
  if (lng && CODES[lang].includes(lng.split('-')[0]!)) return true;
  const label = (track.label ?? '').toLowerCase();
  return WORDS[lang].some((w) => label.includes(w));
}

/** Elige audio y subtítulos en ExoPlayer según el idioma preferido. Devuelve true si cambió algo. */
export function applyExoLangs(player: VideoPlayer, audio: AudioLang, subs: SubLang): boolean {
  let changed = false;
  try {
    if (audio !== 'auto') {
      const cur = player.audioTrack;
      if (!cur || !isLang(cur, audio)) {
        const t = player.availableAudioTracks.find((x) => isLang(x, audio));
        if (t) {
          player.audioTrack = t;
          changed = true;
        }
      }
    }
    if (subs !== 'off') {
      const cur = player.subtitleTrack;
      if (!cur || !isLang(cur, subs)) {
        const t = player.availableSubtitleTracks.find((x) => isLang(x, subs));
        if (t) {
          player.subtitleTrack = t;
          changed = true;
        }
      }
    }
  } catch {
    // pistas aún no listas; se vuelve a intentar con el siguiente aviso de pistas
  }
  return changed;
}

/** Lo mismo para mpv: se le dicen los idiomas y él elige al abrir. */
export function mpvLangProps(audio: AudioLang, subs: SubLang): [string, string][] {
  const out: [string, string][] = [];
  if (audio !== 'auto') out.push(['alang', CODES[audio].join(',')]);
  if (subs !== 'off') out.push(['slang', CODES[subs].join(',')]);
  return out;
}
