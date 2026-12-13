// Video de T-Max TV con dos motores:
//  - ExoPlayer (Media3, vía expo-video): decodifica con el chip de la TV y deja ajustar el buffer.
//  - mpv (el de la app del celular): respaldo para formatos que ExoPlayer no abre.
// En "Automático" se intenta ExoPlayer y, si el canal falla, se reintenta solo con mpv.
import { useVideoPlayer, VideoView, type VideoPlayer } from 'expo-video';
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { logEvent } from '@shared/data/diag';
import { resolvePlayback, swapStreamExt, type PlaybackTarget } from '@shared/data/playback';
import type { ChannelItem } from '@shared/data/queries';
import Video, { type VideoHandle } from '@shared/ui/Video';

import { TmaxTv } from '../modules/tmax-tv';
import { exoFps, setFrameRate } from './afr';
import { badgesFrom, qualityBadges } from './quality';
import { fitRatio, mpvFitProps, type Fit } from './fit';
import { applyExoLangs, mpvLangProps } from './lang';
import { exoBuffer, mpvBuffer, mpvTolerant, peekTvPrefs, type AudioLang, type BufferLevel, type Engine, type SubLang } from './tvPrefs';

export interface TvVideoStatus {
  engine: 'exo' | 'mpv';
  state: 'loading' | 'playing' | 'paused' | 'error';
  message?: string;
  info?: string;
  /** Último error de ExoPlayer en este canal (para diagnosticar, p. ej. canales HEVC). */
  exoError?: string;
  /** Insignias de calidad cuando llegan después (mpv). */
  badges?: string[];
}

export interface Track { id: string; label: string; selected: boolean }

export interface TvVideoHandle {
  togglePause(): void;
  tracks(): Promise<{ audio: Track[]; subs: Track[] }>;
  setAudio(id: string): void;
  setSub(id: string | null): void;
  target(): PlaybackTarget | null;
  /** Datos técnicos del video en este momento (motor, formato, códec, resolución). */
  info(): string | null;
  /** Insignias de calidad (Full HD, 50 fps, H.264…). Con mpv llegan un momento después de arrancar. */
  badges(): string[];
}

interface Props {
  channel: ChannelItem;
  engine: Engine;
  buffer: BufferLevel;
  style?: StyleProp<ViewStyle>;
  onStatus?: (s: TvVideoStatus) => void;
  /** Otro enlace en lugar del canal en vivo (programas pasados). Solo con ExoPlayer. */
  override?: PlaybackTarget | null;
  /** Idioma que se elige solo al abrir (Ajustes → Idioma). */
  audioLang?: AudioLang;
  subLang?: SubLang;
  /** Sin sonido (multivista: solo suena el cuadro elegido). */
  muted?: boolean;
  /** Cuadros automáticos: cambiar la frecuencia de la pantalla a la del video (solo pantalla completa). */
  afr?: boolean;
  /** Formato de imagen (Ajustar / Llenar / Estirar). */
  fit?: Fit;
  /** Pausado desde fuera (pausa en vivo): al cargar se queda en pausa. */
  paused?: boolean;
  /**
   * Audio por software. Se decide al crear el reproductor: si cambia, el padre debe volver a montar
   * este componente (key distinta).
   */
  audioSw?: boolean;
}

/** ¿Este canal tiene otro formato que probar (.ts ↔ .m3u8)? */
function hasAlternate(ch: ChannelItem): boolean {
  if (ch.source_type === 'xtream') return true;
  return ch.source_type === 'm3u' && !!swapStreamExt(ch.stream_url ?? '');
}

function codecName(mime: string | null | undefined): string {
  const m = (mime ?? '').toLowerCase();
  if (m.includes('avc') || m.includes('h264')) return 'H.264';
  if (m.includes('hevc') || m.includes('h265')) return 'HEVC';
  if (m.includes('mpeg2')) return 'MPEG-2';
  if (m.includes('av01') || m.includes('av1')) return 'AV1';
  if (m.includes('vp9')) return 'VP9';
  return m.replace('video/', '').toUpperCase();
}

function exoInfo(p: VideoPlayer, format: string): string {
  const v = p.videoTrack;
  const parts = ['ExoPlayer', format.toUpperCase()];
  if (v) {
    const c = codecName(v.mimeType);
    if (c) parts.push(c);
    if (v.size?.height) parts.push(`${v.size.width}×${v.size.height}`);
    if (v.frameRate) parts.push(`${Math.round(v.frameRate)} fps`);
  }
  return parts.join(' · ');
}

const TvVideo = forwardRef<TvVideoHandle, Props>(function TvVideo({ channel, engine: chosen, buffer, style, onStatus, override, audioLang = 'auto', subLang = 'off', muted = false, afr = false, fit = 'contain', paused = false, audioSw = false }, ref) {
  // mpv "como VLC" (Ajustes → Reproducción; encendido de fábrica). Se lee en cada dibujo: al cambiarlo, el
  // siguiente canal ya abre con lo elegido.
  const tolerant = peekTvPrefs()?.mpvTolerant !== 'off';
  const engine: Engine = override ? 'exo' : chosen;
  // Motor activo para ESTE canal (en automático puede pasar de exo a mpv).
  const [active, setActive] = useState<'exo' | 'mpv'>(engine === 'mpv' ? 'mpv' : 'exo');
  const target = useRef<PlaybackTarget | null>(null);
  const retries = useRef(0);
  const played = useRef(false);
  // Respaldo .ts ↔ .m3u8: true = ya se está usando el otro formato.
  const alt = useRef(false);
  const langs = useRef({ audioLang, subLang });
  langs.current = { audioLang, subLang };
  const seq = useRef(0);
  const mpv = useRef<VideoHandle>(null);
  const mpvPaused = useRef(false);
  // Con mpv, la calidad se pregunta (asíncrono) al arrancar y se guarda aquí para las insignias y la info.
  const mpvMedia = useRef<{ badges: string[]; info: string } | null>(null);
  const mpvFormat = useRef('');
  const statusRef = useRef(onStatus);
  statusRef.current = onStatus;

  // El modo de audio se fija antes de crear el reproductor (lo lee el parche de expo-video).
  useState(() => {
    try {
      TmaxTv?.setAudioSoftware?.(audioSw);
    } catch {
      // versión nativa anterior
    }
    return 0;
  });
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const player = useVideoPlayer(null, (p) => {
    p.loop = false;
    p.bufferOptions = exoBuffer(buffer);
  });

  useEffect(() => {
    player.bufferOptions = exoBuffer(buffer);
  }, [buffer, player]);

  useEffect(() => {
    player.muted = muted;
  }, [muted, player]);

  // Pausa controlada desde fuera (pausa en vivo).
  useEffect(() => {
    if (active === 'exo') {
      if (paused) player.pause();
      else if (!player.playing) player.play();
    } else if (paused) mpv.current?.pause();
    else mpv.current?.play();
  }, [paused]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (active !== 'mpv') return;
    for (const [k, v] of mpvFitProps(fit)) void mpv.current?.setProp(k, v).catch(() => {});
  }, [fit, active]);

  // Cuadros automáticos (solo con ExoPlayer, que informa los cuadros por segundo del video).
  const afrOwner = useRef({});
  useEffect(() => {
    if (!afr || active !== 'exo') {
      setFrameRate(afrOwner.current, 0);
      return;
    }
    const apply = () => {
      const f = exoFps(player);
      if (f) setFrameRate(afrOwner.current, f);
    };
    apply();
    const sub = player.addListener('videoTrackChange', apply);
    return () => {
      sub.remove();
      setFrameRate(afrOwner.current, 0);
    };
  }, [afr, active, player]);

  // Canal o motor elegido cambian → volver a empezar por el motor preferido.
  useEffect(() => {
    retries.current = 0;
    played.current = false;
    alt.current = false;
    setActive(engine === 'mpv' ? 'mpv' : 'exo');
  }, [channel.key, engine, override?.url]);

  // ---- ExoPlayer ----
  const loadExo = async () => {
    const my = ++seq.current;
    statusRef.current?.({ engine: 'exo', state: 'loading' });
    try {
      const t = override ?? (await resolvePlayback(channel, { forceNewToken: retries.current > 0, alternate: alt.current }));
      if (my !== seq.current) return;
      target.current = t;
      await player.replaceAsync({
        uri: t.url,
        headers: t.headers,
        contentType: t.format === 'm3u8' ? 'hls' : 'progressive',
      });
      if (my !== seq.current) return;
      if (pausedRef.current) player.pause();
      else player.play();
    } catch (e) {
      fail(e instanceof Error ? e.message : String(e));
    }
  };

  const fail = (message: string) => {
    logEvent({ kind: 'error', channel: channel.name, msg: `ExoPlayer: ${message}` });
    // Si el canal nunca arrancó, primero se prueba el otro formato (.ts ↔ .m3u8) con ExoPlayer.
    if (!played.current && !alt.current && !override && hasAlternate(channel)) {
      alt.current = true;
      const other = target.current?.format === 'm3u8' ? 'TS' : 'M3U8';
      statusRef.current?.({ engine: 'exo', state: 'loading', message: `No abrió; probando en formato ${other}…`, exoError: message });
      setTimeout(() => void loadExo(), 300);
      return;
    }
    // En automático se cambia a mpv solo si el canal nunca arrancó con ExoPlayer; si ya se estaba
    // viendo y se cortó o se congeló, se reconecta con ExoPlayer.
    if (engine === 'auto' && !played.current) {
      statusRef.current?.({ engine: 'exo', state: 'loading', message: 'ExoPlayer no pudo abrir el canal. Probando con mpv…', exoError: message });
      player.pause();
      setActive('mpv');
      return;
    }
    if (retries.current < 5) {
      retries.current += 1;
      statusRef.current?.({ engine: 'exo', state: 'loading', message: `Reconectando (${retries.current}/5)…`, exoError: message });
      setTimeout(() => void loadExo(), 1500);
      return;
    }
    statusRef.current?.({ engine: 'exo', state: 'error', message: 'No se pudo abrir el canal con ExoPlayer.', exoError: message });
  };

  useEffect(() => {
    if (active !== 'exo') {
      seq.current++;
      player.pause();
      return;
    }
    void loadExo();
    const s1 = player.addListener('statusChange', ({ status, error }) => {
      if (status === 'error') fail(error?.message ?? 'error desconocido');
      else if (status === 'loading') statusRef.current?.({ engine: 'exo', state: 'loading' });
    });
    const s2 = player.addListener('playingChange', ({ isPlaying }) => {
      if (isPlaying) {
        retries.current = 0;
        played.current = true;
      }
      statusRef.current?.({ engine: 'exo', state: isPlaying ? 'playing' : 'paused', info: exoInfo(player, target.current?.format ?? '') });
    });
    // Idioma preferido: cuando el canal avisa qué pistas trae, se elige la del idioma de Ajustes.
    const pickLangs = () => applyExoLangs(player, langs.current.audioLang, langs.current.subLang);
    const s4 = player.addListener('availableAudioTracksChange', pickLangs);
    const s5 = player.addListener('availableSubtitleTracksChange', pickLangs);
    // En vivo no hay "fin": si el servidor corta, reconectar.
    const s3 = player.addListener('playToEnd', () => {
      retries.current = Math.min(retries.current, 2);
      fail('el servidor cortó la transmisión');
    });
    return () => {
      s1.remove();
      s2.remove();
      s3.remove();
      s4.remove();
      s5.remove();
    };
  }, [active, channel.key, override?.url]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- mpv: calidad del video (insignias y línea técnica) ----
  // No depende del aviso "ya reproduce" de mpv: al usar mpv en un canal se le pregunta cada 1.5 s (hasta 10 veces)
  // qué video muestra; si no lo sabe, se toma de la pista de video. Lo que pase queda en Diagnóstico.
  useEffect(() => {
    if (active !== 'mpv') return;
    mpvMedia.current = null;
    let alive = true;
    let tries = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let lastSeen = '';
    const tick = async () => {
      if (!alive) return;
      tries++;
      let w = 0, h = 0, fps = 0, codec = '', audio = '', kbps = 0, hdr = false, hdrFmt = '';
      let how = '';
      try {
        const m = await mpv.current?.media();
        lastSeen = m ? `media ${m.width}x${m.height} ${m.videoCodec || '?'}` : 'media vacía';
        if (m && m.height > 0) {
          w = m.width; h = m.height; fps = m.fps; codec = m.videoCodec; audio = m.audioCodec;
          kbps = m.videoBitrate > 0 ? Math.round(m.videoBitrate / 1000) : 0;
          hdr = !!m.isHdr; hdrFmt = m.hdrFormat ?? '';
          how = 'media';
        }
      } catch (e) {
        lastSeen = `media error: ${e instanceof Error ? e.message : String(e)}`;
      }
      if (!h) {
        try {
          const t = await mpv.current?.tracks();
          const v = t?.find((x) => x.type === 'video' && x.selected) ?? t?.find((x) => x.type === 'video');
          lastSeen += ` · pista ${v ? `${v.width ?? 0}x${v.height ?? 0} ${v.codec}` : 'sin video'}`;
          if (v?.height) {
            w = v.width ?? 0; h = v.height; fps = v.fps ?? 0; codec = v.codec;
            audio = t?.find((x) => x.type === 'audio' && x.selected)?.codec ?? '';
            how = 'pista';
          }
        } catch (e) {
          lastSeen += ` · pista error: ${e instanceof Error ? e.message : String(e)}`;
        }
      }
      if (!alive) return;
      if (!h) {
        if (tries < 10) timer = setTimeout(() => void tick(), 1500);
        else logEvent({ kind: 'info', channel: channel.name, msg: `mpv no informó la calidad (${lastSeen})` });
        return;
      }
      const f = fps > 1 ? Math.round(fps) : 0;
      const fmt = mpvFormat.current;
      mpvMedia.current = {
        badges: badgesFrom({ width: w, height: h, fps, codec, hdr }),
        info: ['mpv' + (tolerant ? ' tolerante' : ''), fmt.toUpperCase(), codec.toUpperCase(), `${w}×${h}`,
          f ? `${f} fps` : '', audio ? audio.toUpperCase() : '', kbps ? `${(kbps / 1000).toFixed(1)} Mbps` : '',
          hdr ? `HDR ${hdrFmt}`.trim() : ''].filter(Boolean).join(' · '),
      };
      logEvent({ kind: 'info', channel: channel.name, msg: `mpv calidad (${how}, intento ${tries}): ${mpvMedia.current.badges.join(' ') || 'sin insignias'}` });
      // Se avisa a la pantalla: las insignias salen aunque la información ya estuviera a la vista.
      statusRef.current?.({ engine: 'mpv', state: 'playing', info: mpvMedia.current.info, badges: mpvMedia.current.badges });
    };
    timer = setTimeout(() => void tick(), 1000);
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
    };
  }, [active, channel.key, override?.url]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- mpv: aplicar el buffer elegido ----
  useEffect(() => {
    if (active !== 'mpv') return;
    const t = setTimeout(() => {
      for (const [k, v] of [...mpvBuffer(buffer), ...mpvLangProps(audioLang, subLang)]) void mpv.current?.setProp(k, v).catch(() => {});
    }, 50);
    return () => clearTimeout(t);
  }, [active, buffer, channel.key, audioLang, subLang]);

  useImperativeHandle(ref, () => ({
    togglePause: () => {
      if (active === 'exo') {
        if (player.playing) player.pause();
        else player.play();
      } else {
        if (mpvPaused.current) mpv.current?.play();
        else mpv.current?.pause();
      }
    },
    tracks: async () => {
      if (active === 'exo') {
        const a = player.audioTrack;
        const s = player.subtitleTrack;
        return {
          audio: player.availableAudioTracks.map((t, i) => ({ id: String(i), label: t.label || t.language || `Audio ${i + 1}`, selected: !!a && (a.id === t.id && a.language === t.language) })),
          subs: player.availableSubtitleTracks.map((t, i) => ({ id: String(i), label: t.label || t.language || `Subtítulos ${i + 1}`, selected: !!s && (s.id === t.id && s.language === t.language) })),
        };
      }
      const all = (await mpv.current?.tracks().catch(() => [])) ?? [];
      return {
        audio: all.filter((t) => t.type === 'audio').map((t) => ({ id: String(t.id), label: t.title || t.lang || `Audio ${t.id}`, selected: !!t.selected })),
        subs: all.filter((t) => t.type === 'sub').map((t) => ({ id: String(t.id), label: t.title || t.lang || `Subtítulos ${t.id}`, selected: !!t.selected })),
      };
    },
    setAudio: (id) => {
      if (active === 'exo') player.audioTrack = player.availableAudioTracks[Number(id)] ?? null;
      else mpv.current?.setAudio(Number(id));
    },
    setSub: (id) => {
      if (active === 'exo') player.subtitleTrack = id === null ? null : player.availableSubtitleTracks[Number(id)] ?? null;
      else mpv.current?.setSubtitle(id === null ? null : Number(id));
    },
    target: () => target.current,
    info: () => (active === 'exo' ? exoInfo(player, target.current?.format ?? '') : mpvMedia.current?.info ?? null),
    badges: () => (active === 'exo' ? qualityBadges(player) : mpvMedia.current?.badges ?? []),
  }), [active, player]);

  return (
    <View style={[styles.box, style]}>
      {active === 'exo' ? (
        fitRatio(fit) ? (
          // 4:3 / 16:9: caja con esa forma, centrada, y el video estirado dentro (corrige fuentes estiradas).
          <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
            <View style={{ height: '100%', aspectRatio: fitRatio(fit)!, maxWidth: '100%' }}>
              <VideoView player={player} style={StyleSheet.absoluteFill} nativeControls={false} contentFit="fill" />
            </View>
          </View>
        ) : (
          <VideoView player={player} style={StyleSheet.absoluteFill} nativeControls={false} contentFit={fit as 'contain' | 'cover' | 'fill'} />
        )
      ) : (
        <Video
          ref={mpv}
          channel={channel}
          bare
          muted={muted}
          style={StyleSheet.absoluteFill}
          onState={(s) => (mpvPaused.current = s === 'paused', statusRef.current?.({ engine: 'mpv', state: s === 'playing' ? 'playing' : s === 'paused' ? 'paused' : 'loading', info: mpvMedia.current?.info ?? 'mpv', badges: mpvMedia.current?.badges }))}
          // Modo tolerante (Ajustes → Reproducción): se pone antes de abrir cada canal; apagado, se quita.
          extraMpv={mpvTolerant(tolerant)}
          onStarted={(_ms, format) => {
            mpvFormat.current = format;
            statusRef.current?.({ engine: 'mpv', state: 'playing', info: `mpv${tolerant ? ' tolerante' : ''} · ${format.toUpperCase()}` });
          }}
          onFatal={(msg) => statusRef.current?.({ engine: 'mpv', state: 'error', message: `Tampoco abrió con mpv: ${msg}` })}
        />
      )}
    </View>
  );
});

export default TvVideo;

const styles = StyleSheet.create({
  box: { backgroundColor: '#000', overflow: 'hidden' },
});
