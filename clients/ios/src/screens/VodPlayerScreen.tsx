// Reproductor de películas y episodios: barra de tiempo, saltos, pistas, siguiente episodio y avance guardado en el iPad.
import { logEvent } from '../data/diag';
import { pluginResolve, type PlaybackSource } from '../plugins/runtime';
import { PlaybackChoices } from '../plugins/playback-session';
import { PluginPlaybackMeter } from '../plugins/playback-meter';
import { ExpoMpvView, type ExpoMpvViewRef, type PlaybackState, type TrackInfo } from 'expo-mpv';
import { useKeepAwake } from 'expo-keep-awake';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PanResponder, Platform, ScrollView, StyleSheet, View, type LayoutChangeEvent } from 'react-native';

import { usePcKeys } from '../platform/usePcKeys';
import { PC_VIDEO_BG, usePcFullscreen } from '../platform/usePcFullscreen';
import Scrim from '../ui/Scrim';
import Pressable from '../ui/Press';
import { redact } from '@tmax/core';

import { FIT_LABEL, FITS, fitFor, loadFits, mpvFitProps, setFit, type Fit } from '../data/fit';
import { getTolerant, mpvLangProps, mpvTolerant } from '../data/playerPrefs';
import { saveSubStyleFor, settingsFor, subPropsFor, subStyleFor } from '../data/prefs';
import { subStyleToMpv, type SubStyle } from '../data/settings-model';
import { SubStyleEditor } from './SourceSettings';
import { setSleep, sleepUntil } from '../data/sleep';
import { resolveVod } from '../data/stalkerVod';
import { getVodItem, saveProgress, userVodFor, type VodPlayItem, type VodPlayRequest } from '../data/vod';
import { activeSkip, fetchSkips, getSkipMode, type SkipMode, type SkipSeg } from '../data/introdb';
import { traktScrobble } from '../data/trakt';
import { getSetting, setSetting } from '../data/db';
import { clock, resumeFrom } from '../data/vod-mapping';
import { colors, radius } from '../theme';
import Icon, { type IconName } from '../ui/Icon';
import { Button, Chip, T } from '../ui/kit';
import StreamInfo, { useStreamFacts } from '../ui/StreamInfo';
import { useBack } from '../ui/back';
import { useIsCompact } from '../ui/layout';

interface Props {
  request: VodPlayRequest;
  pluginVideo?: typeof ExpoMpvView;
  onClose: () => void;
}

const SAVE_EVERY_MS = 10000;

/**
 * Ajustes de mpv para películas/series por HTTP:
 * - hr-seek=no: saltar al cuadro clave más cercano (mucho más rápido que el salto exacto por red).
 * - caché grande hacia adelante y algo hacia atrás: los saltos cortos caen dentro de lo ya descargado.
 * - cache-pause-wait: cuando se vacía, juntar unos segundos antes de seguir (menos cortes seguidos).
 * - reconnect: si el servidor corta la conexión, ffmpeg la reabre en el mismo punto.
 */
const VOD_MPV_OPTIONS: [string, string][] = [
  ['network-timeout', '30'],
  ['user-agent', 'libmpv'],
  ['hr-seek', 'no'],
  ['cache', 'yes'],
  ['demuxer-max-bytes', '256MiB'],
  ['demuxer-max-back-bytes', '64MiB'],
  ['demuxer-readahead-secs', '300'],
  ['cache-pause-wait', '4'],
  ['stream-lavf-o', 'reconnect=1,reconnect_streamed=1,reconnect_on_network_error=1,reconnect_delay_max=5'],
];

export default function VodPlayerScreen({ request, onClose, pluginVideo }: Props) {
  useKeepAwake();
  const compact = useIsCompact();
  const mpv = useRef<ExpoMpvViewRef>(null);
  const meter = useRef<PluginPlaybackMeter | null>(null);
  const [index, setIndex] = useState(request.index);
  const [url, setUrl] = useState<string | undefined>(undefined);
  const [start, setStart] = useState<number | undefined>(request.startAt ?? undefined);
  const [state, setState] = useState<PlaybackState>('idle');
  const [pos, setPos] = useState(0);
  const [dur, setDur] = useState(0);
  const [buffered, setBuffered] = useState(0);
  const [bufPct, setBufPct] = useState(100);
  const [error, setError] = useState<string | null>(null);
  const [overlay, setOverlay] = useState(true);
  const [panel, setPanel] = useState<'none' | 'audio' | 'subs' | 'more'>('none');
  const [fit, setFitState] = useState<Fit>('contain');
  const [speed, setSpeedState] = useState(1);
  // Siguiente episodio: cuenta regresiva al final (se puede cancelar para este episodio).
  const [noAutoNext, setNoAutoNext] = useState<string | null>(null);
  const [tracks, setTracks] = useState<TrackInfo[]>([]);
  // Subtítulos desde el reproductor: retraso (solo este video) y estilo (se guarda para los siguientes).
  const [subDelay, setSubDelay] = useState(0);
  const [subLook, setSubLook] = useState<SubStyle | null>(null);
  const [lookOpen, setLookOpen] = useState(false);
  const [scrub, setScrub] = useState<number | null>(null);
  const [attempt, setAttempt] = useState(0);
  const item = request.queue[index]!;
  const VideoView = item.plugin && pluginVideo ? pluginVideo : ExpoMpvView;
  const next = request.queue[index + 1];
  const choices = useMemo(() => new PlaybackChoices<PlaybackSource>(), [item.key, index]);
  const extraAudio = useRef<string[]>([]);
  const [format, setFormat] = useState<string>();
  const resumePlugin = useRef<{ key: string; at: number } | null>(null);

  // Valores vivos para guardar sin depender de cierres viejos.
  const live = useRef({ pos: 0, dur: 0, item, lastSave: 0 });
  // Subtítulos que trae un plugin: se agregan a mpv cuando el video ya empezó (mpv los pide con el archivo abierto).
  const extSubs = useRef<{ key: string; list: { url: string; lang: string | null; label: string | null }[]; done: boolean }>({ key: '', list: [], done: true });
  live.current.item = item;

  // Número de TMDB del título (saltar intro y Trakt). Desde "Continuar viendo" puede faltar: se busca en el catálogo.
  const tmdbCache = useRef(new Map<string, string | null>());
  const tmdbFor = async (it: VodPlayItem): Promise<string | null> => {
    if (it.tmdb) return it.tmdb;
    const k = it.parentKey ?? it.key;
    if (!tmdbCache.current.has(k)) tmdbCache.current.set(k, (await getVodItem(k).catch(() => null))?.tmdb ?? null);
    return tmdbCache.current.get(k) ?? null;
  };
  /** Trakt (si se conectó en Ajustes): qué se ve y el avance. Sin repetir lo mismo ni avisar a cada rato. */
  const lastScrobble = useRef({ action: '', at: 0, key: '' });
  const scrobble = (action: 'start' | 'pause' | 'stop', pct?: number) => {
    const { pos: p, dur: d, item: it } = live.current;
    if (it.key.startsWith('cu:')) return;
    const last = lastScrobble.current;
    if (last.key === it.key && last.action === action) return;
    if (action !== 'stop' && last.key === it.key && Date.now() - last.at < 5000) return;
    lastScrobble.current = { action, at: Date.now(), key: it.key };
    const progress = pct ?? (d > 0 ? (p / d) * 100 : 0);
    void tmdbFor(it)
      .then((tmdb) => traktScrobble(action, { kind: it.kind, tmdb, season: it.season, episode: it.episode }, progress))
      .catch(() => {});
  };

  // Saltar intro / créditos (TheIntroDB; apagado salvo que se encienda en Ajustes → Películas y series).
  const [skipMode, setSkipModeState] = useState<SkipMode>('off');
  const [segs, setSegs] = useState<SkipSeg[]>([]);
  const skipped = useRef<Set<SkipSeg>>(new Set());
  useEffect(() => {
    void getSkipMode().then(setSkipModeState);
  }, []);
  useEffect(() => {
    setSegs([]);
    skipped.current = new Set();
    if (skipMode === 'off' || item.key.startsWith('cu:')) return;
    let alive = true;
    (async () => {
      const tmdb = await tmdbFor(item);
      if (item.kind === 'episode' && (item.season == null || item.episode == null)) return;
      const list = await fetchSkips({ tmdb, season: item.kind === 'episode' ? item.season : null, episode: item.kind === 'episode' ? item.episode : null, durationSec: item.durationSec });
      if (alive) setSegs(list);
    })();
    return () => {
      alive = false;
    };
  }, [index, skipMode]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = useCallback(async (ended = false) => {
    const { pos: p, dur: d, item: it } = live.current;
    // Los programas pasados no se guardan en "Continuar viendo".
    if (it.key.startsWith('cu:')) return;
    if (!ended && p < 5) return;
    live.current.lastSave = Date.now();
    await saveProgress({
      key: it.key,
      kind: it.kind,
      position: ended ? d : p,
      duration: d || it.durationSec || 0,
      parentKey: it.parentKey,
      title: it.title,
      subtitle: it.subtitle,
      poster: it.poster,
      // Plugins: lo necesario para reanudar desde su "Continuar viendo".
      extra: it.plugin ? JSON.stringify({ plugin: it.plugin, season: it.season ?? null, episode: it.episode ?? null }) : undefined,
      ended,
    }).catch(() => {});
  }, []);

  const changeServer = (manual = false) => {
    if (!item.plugin || !choices.advance(manual)) return false;
    resumePlugin.current = { key: item.key, at: live.current.pos || start || 0 };
    setPanel('none');
    setUrl(undefined);
    setAttempt(n => n + 1);
    return true;
  };

  // Cargar el elemento actual: URL directa al servidor del usuario y, si es otro episodio, su avance previo.
  useEffect(() => {
    let alive = true;
    setUrl(undefined);
    setError(null);
    setPos(0);
    setDur(0);
    setTracks([]);
    live.current.pos = 0;
    live.current.dur = 0;
    (async () => {
      // Stalker pide el enlace al portal en el momento (con sus cabeceras); Xtream y M3U son directos.
      const plugin = item.plugin;
      const source = plugin ? await choices.open(() => pluginResolve(plugin.id, plugin.item)) : undefined;
      if (!alive || (plugin && !source)) return;
      const r = source ? { uri: source.url, headers: source.headers, subs: source.subtitles } : await resolveVod(item);
      if (!alive) return;
      extraAudio.current = source?.audioUrls ?? [];
      setFormat(source?.mime);
      const u = r.uri;
      extSubs.current = { key: item.key, list: r.subs ?? [], done: !r.subs?.length };
      let from: number | undefined = undefined;
      if (plugin && resumePlugin.current?.key === item.key) {
        from = resumePlugin.current.at;
        resumePlugin.current = null;
      } else if (index === request.index && attempt === 0) from = request.startAt ?? undefined;
      else if (attempt > 0) from = live.current.pos > 5 ? live.current.pos : start;
      else {
        const prev = (await userVodFor([item.key])).get(item.key);
        from = resumeFrom(prev?.position, prev?.duration) ?? undefined;
      }
      if (!alive) return;
      const m = mpv.current;
      for (const [k, v] of VOD_MPV_OPTIONS) await m?.setPropertyString(k, v).catch(() => {});
      for (const [k, v] of await subPropsFor(item.sourceId).catch(() => [])) await m?.setPropertyString(k, v).catch(() => {});
      // El retraso de subtítulos es de cada video: mpv lo conservaría del anterior.
      await m?.setPropertyString('sub-delay', '0').catch(() => {});
      setSubDelay(0);
      // Idioma preferido del perfil y formato de imagen de películas/series.
      // El idioma de audio que se eligió la última vez (por perfil) va primero; luego el de Ajustes.
      const lastAudio = await getSetting('vodAudioLast').catch(() => null);
      for (const [k, v] of await mpvLangProps().catch(() => [] as [string, string][])) {
        const val = k === 'alang' && lastAudio ? [lastAudio, ...v.split(',').filter((x) => x && x !== lastAudio)].join(',') : v;
        await m?.setPropertyString(k, val).catch(() => {});
      }
      // mpv tolerante (Ajustes → Reproductor): reconecta solo si el servidor corta.
      for (const [k, v] of mpvTolerant(await getTolerant().catch(() => true))) await m?.setPropertyString(k, v).catch(() => {});
      await loadFits().catch(() => {});
      const f = fitFor('vod');
      setFitState(f);
      for (const [k, v] of mpvFitProps(f)) await m?.setPropertyString(k, v).catch(() => {});
      const ua = (await settingsFor(item.sourceId).catch(() => ({ userAgent: '' }))).userAgent;
      if (ua) await m?.setPropertyString('user-agent', ua).catch(() => {});
      const extra = Object.entries(r.headers ?? {}).filter(([k]) => k.toLowerCase() !== 'user-agent');
      const hua = Object.entries(r.headers ?? {}).find(([k]) => k.toLowerCase() === 'user-agent')?.[1];
      if (hua) await m?.setPropertyString('user-agent', hua).catch(() => {});
      // mpv separa las cabeceras con comas: las comas dentro de un valor se escapan.
      await m?.setPropertyString('http-header-fields', extra.map(([k, v]) => `${k}: ${v.replace(/,/g, '\\,')}`).join(',')).catch(() => {});
      if (alive && item.plugin && Platform.OS === 'web') {
        meter.current = new PluginPlaybackMeter(msg => logEvent({ kind: 'info', source: 'Video de plugin', msg }));
      }
      if (!alive) return;
      setStart(from);
      setUrl(u);
    })().catch((e) => alive && setError(redact(e instanceof Error ? e.message : String(e))));
    return () => {
      alive = false;
      choices.cancel();
      meter.current?.close();
      meter.current = null;
    };
  }, [item.key, attempt]); // eslint-disable-line react-hooks/exhaustive-deps

  // Guardar al salir.
  useEffect(() => () => void save(), [save]);

  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const poke = useCallback(() => {
    setOverlay(true);
    if (hideTimer.current) clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => {
      setOverlay(false);
      setPanel('none');
    }, 5000);
  }, []);
  useEffect(() => {
    poke();
    return () => {
      if (hideTimer.current) clearTimeout(hideTimer.current);
    };
  }, [poke]);

  const close = async () => {
    scrobble('stop');
    await save();
    onClose();
  };

  // ---------- saltar intro / créditos ----------
  const seg = skipMode !== 'off' ? activeSkip(segs, pos, dur) : null;
  const skipLabel = (x: SkipSeg) =>
    x.kind === 'intro' ? 'Saltar intro' : x.kind === 'recap' ? 'Saltar resumen' : next ? 'Siguiente episodio' : 'Saltar créditos';
  const doSkip = (x: SkipSeg) => {
    skipped.current.add(x);
    if (x.kind === 'credits' && next) {
      void goNext();
      return;
    }
    const to = x.end ?? Math.max(0, (dur || item.durationSec || 0) - 2);
    if (to > 0) meter.current?.seek();
    if (to > 0) mpv.current?.seekTo(to).catch(() => {});
  };
  // "Saltar solo": una vez por parte (si se regresa, ya no vuelve a saltar).
  useEffect(() => {
    if (skipMode === 'auto' && seg && !skipped.current.has(seg) && state === 'playing') doSkip(seg);
  }, [seg, skipMode, state]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (panel !== 'none') {
      if (hideTimer.current) clearTimeout(hideTimer.current);
    } else if (overlay) poke();
  }, [panel]); // eslint-disable-line react-hooks/exhaustive-deps

  useBack(true, () => {
    if (panel !== 'none') setPanel('none');
    else void close();
  });

  const goNext = async () => {
    if (!next) return;
    scrobble('stop');
    await save();
    setAttempt(0);
    setIndex((i) => i + 1);
    poke();
  };

  const chooseFit = async (f: Fit) => {
    setFitState(f);
    await setFit('vod', f).catch(() => {});
    for (const [k, v] of mpvFitProps(f)) await mpv.current?.setPropertyString(k, v).catch(() => {});
  };
  const chooseSpeed = (v: number) => {
    setSpeedState(v);
    void mpv.current?.setSpeed(v).catch(() => {});
  };
  const [, setSleepTick] = useState(0);
  const sleepLeft = () => {
    const u = sleepUntil();
    return u ? Math.max(1, Math.ceil((u - Date.now()) / 60000)) : 0;
  };

  const seekTo = (sec: number) => {
    const d = live.current.dur;
    const t = Math.max(0, d > 0 ? Math.min(d - 2, sec) : sec);
    meter.current?.seek();
    mpv.current?.seekTo(t).catch(() => {});
    setPos(t);
    live.current.pos = t;
    poke();
  };
  const seekBy = (delta: number) => seekTo(live.current.pos + delta);
  // T-Max PC: atajos de teclado (se cambian en Ajustes → Computadora).
  usePcKeys({
    fullscreen: () => pcFull?.toggle(),
    playPause: () => { state === 'paused' ? mpv.current?.play() : mpv.current?.pause(); poke(); },
    seekBack: () => { seekBy(-10); poke(); },
    seekForward: () => { seekBy(10); poke(); },
    back: () => onClose(),
    info: () => (overlay ? setOverlay(false) : poke()),
    mute: () => void mpv.current?.setMuted(!vodMuted.current).then(() => { vodMuted.current = !vodMuted.current; }),
  });
  const vodMuted = useRef(false);
  // T-Max PC: pantalla completa del monitor (sola al abrir, botón, doble clic o tecla F).
  const pcFull = usePcFullscreen(poke);

  const openTracks = async (kind: 'audio' | 'subs') => {
    poke();
    if (kind === 'subs') subStyleFor(item.sourceId).then((r) => setSubLook(r.style)).catch(() => {});
    setTracks((await mpv.current?.getTrackList()) ?? []);
    setPanel((p) => (p === kind ? 'none' : kind));
  };
  const changeDelay = (d: number) => {
    const v = d === 0 ? 0 : Math.round((subDelay + d) * 10) / 10;
    setSubDelay(v);
    mpv.current?.setPropertyString('sub-delay', String(v)).catch(() => {});
  };
  /** El estilo se ve al momento (mpv lo cambia en vivo) y se guarda para los siguientes videos. */
  const changeLook = (st: SubStyle) => {
    setSubLook(st);
    for (const [k, v] of subStyleToMpv(st)) mpv.current?.setPropertyString(k, v).catch(() => {});
    saveSubStyleFor(item.sourceId, st).catch(() => {});
  };
  const audio = tracks.filter((t) => t.type === 'audio');
  const subs = tracks.filter((t) => t.type === 'sub');
  const label = (t: TrackInfo) => [t.title, t.lang, t.codec, t.channelCount ? `${t.channelCount}ch` : ''].filter(Boolean).join(' · ') || `Pista ${t.id}`;

  // Barra de tiempo: tocar o arrastrar.
  const barWidth = useRef(1);
  const barX = (x: number) => Math.max(0, Math.min(1, x / barWidth.current)) * live.current.dur;
  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => live.current.dur > 0,
      onMoveShouldSetPanResponder: () => live.current.dur > 0,
      onPanResponderGrant: (e) => {
        if (hideTimer.current) clearTimeout(hideTimer.current);
        setScrub(barX(e.nativeEvent.locationX));
      },
      onPanResponderMove: (e) => setScrub(barX(e.nativeEvent.locationX)),
      onPanResponderRelease: (e) => {
        const t = barX(e.nativeEvent.locationX);
        setScrub(null);
        seekTo(t);
      },
      onPanResponderTerminate: () => setScrub(null),
    }),
  ).current;

  const { facts, onProgress: factsProgress } = useStreamFacts({
    active: overlay,
    playing: state === 'playing' || state === 'paused' || state === 'buffering',
    key: `${item.key}#${attempt}`,
    media: async () => (await mpv.current?.getMediaInfo().catch(() => null)) ?? null,
    tracks: async () => (await mpv.current?.getTrackList().catch(() => [])) ?? [],
  });

  const shown = scrub ?? pos;
  const pct = dur > 0 ? (shown / dur) * 100 : 0;
  const busy = !error && (state === 'loading' || state === 'buffering' || state === 'idle');
  const left = dur > 0 ? dur - pos : Infinity;
  const countdown = next && noAutoNext !== item.key && state === 'playing' && left <= 20 ? Math.max(0, Math.ceil(left)) : null;

  return (
    <View style={styles.root}>
      <StatusBar hidden />
      <VideoView
        key={`${item.key}#${attempt}`}
        ref={mpv}
        style={StyleSheet.absoluteFill}
        source={url}
        startPosition={start}
        pictureInPictureEnabled={Platform.OS === 'android'}
        metadata={{ title: item.subtitle ? `${item.title} · ${item.subtitle}` : item.title, artwork: item.poster ?? undefined }}
        onPlaybackStateChange={({ nativeEvent }) => {
          meter.current?.state(nativeEvent.state);
          setState(nativeEvent.state);
          if (nativeEvent.state === 'playing' && item.plugin && extraAudio.current.length) {
            const tracks = extraAudio.current;
            extraAudio.current = [];
            for (const track of tracks) {
              const player = mpv.current as (ExpoMpvViewRef & { addAudio(path: string, flag: string): Promise<void> }) | null;
              void player?.addAudio(track, 'auto').catch(() => {});
            }
          }
          if (nativeEvent.state === 'playing' && !extSubs.current.done && extSubs.current.key === item.key) {
            extSubs.current.done = true;
            for (const x of extSubs.current.list) void mpv.current?.addSubtitle(x.url, 'auto', x.label ?? x.lang ?? 'Subtítulos', x.lang ?? '').catch(() => {});
          }
          if (nativeEvent.state === 'paused') void save();
          if (nativeEvent.state === 'playing') scrobble('start');
          else if (nativeEvent.state === 'paused') scrobble('pause');
          if (nativeEvent.state === 'paused' || nativeEvent.state === 'ended') setOverlay(true);
        }}
        onProgress={({ nativeEvent }) => {
          meter.current?.progress(nativeEvent.bufferedPosition - nativeEvent.position);
          factsProgress(nativeEvent);
          live.current.pos = nativeEvent.position;
          if (nativeEvent.duration > 0) live.current.dur = nativeEvent.duration;
          setPos(nativeEvent.position);
          setBuffered(nativeEvent.bufferedPosition || 0);
          setBufPct(nativeEvent.bufferingPercent ?? 100);
          if (nativeEvent.duration > 0) setDur(nativeEvent.duration);
          if (Date.now() - live.current.lastSave > SAVE_EVERY_MS) void save();
        }}
        onEnd={({ nativeEvent }) => {
          if (nativeEvent.reason !== 'ended') return;
          scrobble('stop', 100);
          void save(true).then(() => {
            if (next && noAutoNext !== item.key) {
              setAttempt(0);
              setIndex((i) => i + 1);
            } else if (!next) onClose();
            else setOverlay(true);
          });
        }}
        onError={({ nativeEvent }) => {
          if (changeServer()) return;
          const code = /-?\d+/.exec(nativeEvent.error)?.[0];
          setError(`No se pudo abrir el video.${code ? ` (mpv ${code})` : ''}`);
          setOverlay(true);
        }}
      />
      <Pressable nativeID={PC_VIDEO_BG} style={StyleSheet.absoluteFill} onPress={() => (overlay ? (setOverlay(false), setPanel('none')) : poke())} />

      {seg && skipMode === 'button' && panel === 'none' ? (
        <Pressable onPress={() => doSkip(seg)} style={styles.skip} accessibilityLabel={skipLabel(seg)}>
          <T weight="bold" color={colors.onAccent}>{skipLabel(seg)}</T>
        </Pressable>
      ) : null}

      {(busy || error) && (
        <View style={styles.center} pointerEvents="box-none">
          <T weight="semibold" color={error ? colors.danger : colors.textSecondary}>{error ?? (state === 'buffering' ? `Cargando…${bufPct < 100 ? ` ${Math.round(bufPct)} %` : ''}` : 'Conectando…')}</T>
          {error && (
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
              <Button variant="primary" icon="refresh" label="Reintentar" onPress={() => setAttempt((a) => a + 1)} />
              <Button label="Cerrar" onPress={onClose} />
            </View>
          )}
        </View>
      )}

      {countdown !== null && next && (
        <View style={[styles.upNext, compact && { right: 8, bottom: 8 }, overlay && { bottom: compact ? 150 : 210 }]}>
          <T kind="caption" color={colors.textSecondary}>Siguiente episodio en {countdown} s</T>
          <T weight="bold" lines={1}>{next.subtitle ?? next.title}</T>
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
            <Button compact variant="primary" icon="skipNext" label="Ver ahora" onPress={() => void goNext()} />
            <Button compact label="Cancelar" onPress={() => setNoAutoNext(item.key)} />
          </View>
        </View>
      )}

      {overlay && (
        <>
          <Scrim edge="top" strength={0.75} style={{ top: 0, height: 150 }} />
          <Scrim edge="bottom" style={{ bottom: 0, height: compact ? '75%' : '50%' }} />
          <View style={styles.top} pointerEvents="box-none">
            <Pressable accessibilityLabel="Volver" onPress={close} style={styles.round}><Icon name="back" size={20} /></Pressable>
            <View style={{ flex: 1, marginLeft: 12 }}>
              <T kind="title" weight="bold" lines={1}>{item.title}</T>
              {item.subtitle ? <T kind="label" color={colors.textSecondary} lines={1}>{item.subtitle}</T> : null}
              <StreamInfo facts={{ ...facts, format: format ?? (item.ext && item.ext !== 'stk' && !/^https?:/i.test(item.ext) ? item.ext : null) ?? (item.localUrl ? item.localUrl.split('.').pop() : undefined) }} />
            </View>
          </View>

          {panel === 'more' && (
            <View style={[styles.tracks, compact && styles.tracksCompact]}>
              <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 6 }}>
                <T kind="label" weight="bold" color={colors.textSecondary} style={{ flex: 1 }}>MÁS OPCIONES</T>
                <Pressable accessibilityLabel="Cerrar" onPress={() => setPanel('none')} hitSlop={10}><Icon name="close" size={18} /></Pressable>
              </View>
              <ScrollView style={{ flexGrow: 0, flexShrink: 1 }} contentContainerStyle={{ gap: 8 }}>
                {item.plugin && choices.hasNext && <Button label="Cambiar servidor" onPress={() => changeServer(true)} />}
                <T kind="label" weight="semibold">Imagen</T>
                <View style={styles.chips}>{FITS.map((f) => <Chip key={f} label={FIT_LABEL[f]} active={fit === f} onPress={() => void chooseFit(f)} />)}</View>
                <T kind="label" weight="semibold">Velocidad</T>
                <View style={styles.chips}>{[0.75, 1, 1.25, 1.5, 2].map((v) => <Chip key={v} label={`${v}×`} active={speed === v} onPress={() => chooseSpeed(v)} />)}</View>
                <T kind="label" weight="semibold">Dormir{sleepLeft() ? ` · faltan ${sleepLeft()} min` : ''}</T>
                <View style={styles.chips}>{[0, 30, 60, 90, 120].map((m) => <Chip key={m} label={m ? `${m} min` : 'No'} active={m === 0 ? !sleepUntil() : false} onPress={() => { setSleep(m); setSleepTick((x) => x + 1); }} />)}</View>
              </ScrollView>
            </View>
          )}

          {(panel === 'audio' || panel === 'subs') && (
            <View style={[styles.tracks, compact && styles.tracksCompact]}>
              <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 6 }}>
                <T kind="label" weight="bold" color={colors.textSecondary} style={{ flex: 1 }}>{panel === 'audio' ? 'AUDIO' : 'SUBTÍTULOS'}</T>
                <Pressable accessibilityLabel="Cerrar" onPress={() => setPanel('none')} hitSlop={10}><Icon name="close" size={18} /></Pressable>
              </View>
              <ScrollView style={{ flexGrow: 0, flexShrink: 1 }} showsVerticalScrollIndicator>
              {panel === 'subs' && (
                <Pressable style={styles.trackRow} onPress={() => { mpv.current?.setPropertyString('sid', 'no'); setPanel('none'); }}>
                  <T weight={subs.some((s) => s.selected) ? 'medium' : 'bold'}>Ninguno</T>
                </Pressable>
              )}
              {(panel === 'audio' ? audio : subs).map((t) => (
                <Pressable key={t.id} style={styles.trackRow} onPress={() => {
                  if (panel === 'audio') {
                    mpv.current?.setAudioTrack(t.id);
                    // Se recuerda el idioma para las siguientes películas y episodios (por perfil).
                    if (t.lang) void setSetting('vodAudioLast', t.lang);
                  } else mpv.current?.setSubtitleTrack(t.id);
                  setPanel('none');
                }}>
                  <T weight={t.selected ? 'bold' : 'medium'} color={t.selected ? colors.accent : colors.text}>{label(t)}</T>
                </Pressable>
              ))}
              {(panel === 'audio' ? audio : subs).length === 0 && <T color={colors.textSecondary}>Este video no tiene {panel === 'audio' ? 'otras pistas de audio' : 'subtítulos'}.</T>}
              {panel === 'subs' && (
                <View style={{ gap: 8, marginTop: 10 }}>
                  <T kind="label" weight="semibold">Retraso{subDelay ? ` · ${subDelay > 0 ? '+' : ''}${subDelay.toFixed(1)} s` : ''}</T>
                  <T kind="caption" color={colors.textSecondary}>Si el texto sale antes que la voz, dale «+»; si sale después, «−». Solo para este video.</T>
                  <View style={styles.chips}>
                    <Chip label="−0.5" onPress={() => changeDelay(-0.5)} />
                    <Chip label="−0.1" onPress={() => changeDelay(-0.1)} />
                    <Chip label="0" active={subDelay === 0} onPress={() => changeDelay(0)} />
                    <Chip label="+0.1" onPress={() => changeDelay(0.1)} />
                    <Chip label="+0.5" onPress={() => changeDelay(0.5)} />
                  </View>
                  <Pressable onPress={() => { poke(); setLookOpen((o) => !o); }} style={[styles.trackRow, { flexDirection: 'row', alignItems: 'center' }]}>
                    <T kind="label" weight="semibold" style={{ flex: 1 }}>Estilo</T>
                    <Icon name={lookOpen ? 'chevronDown' : 'chevron'} size={16} />
                  </Pressable>
                  {lookOpen && subLook && <SubStyleEditor value={subLook} onChange={(st) => { poke(); changeLook(st); }} inPlayer />}
                </View>
              )}
              </ScrollView>
            </View>
          )}

          <View style={[styles.bottom, compact && styles.bottomCompact]}>
            <View style={styles.timeRow}>
              <T kind="label" weight="semibold" style={styles.time}>{clock(shown)}</T>
              <View
                style={styles.barHit}
                onLayout={(e: LayoutChangeEvent) => (barWidth.current = Math.max(1, e.nativeEvent.layout.width))}
                {...pan.panHandlers}
              >
                <View style={styles.bar} pointerEvents="none">
                  {dur > 0 && buffered > 0 ? <View style={[styles.barBuf, { width: `${Math.min(100, (buffered / dur) * 100)}%` }]} /> : null}
                  <View style={[styles.barFill, { width: `${pct}%` }]} />
                </View>
                <View style={[styles.knob, { left: `${pct}%` }]} pointerEvents="none" />
              </View>
              <T kind="label" weight="semibold" style={styles.time}>{dur > 0 ? `-${clock(dur - shown)}` : '--:--'}</T>
            </View>
            <View style={styles.controls}>
              <Ctl compact={compact} icon="subtitles" label="Subtítulos" onPress={() => openTracks('subs')} />
              <Ctl compact={compact} icon="audio" label="Audio" onPress={() => openTracks('audio')} />
              <Ctl compact={compact} icon="settings" label="Más opciones" onPress={() => { poke(); setPanel((p) => (p === 'more' ? 'none' : 'more')); }} />
              <View style={{ width: 16 }} />
              <Ctl compact={compact} icon="replay" label="Atrás 10 segundos" caption="10" big onPress={() => seekBy(-10)} />
              <Pressable accessibilityLabel={state === 'paused' ? 'Reproducir' : 'Pausa'} style={[styles.playBtn, compact && styles.playBtnCompact]}
                onPress={() => { state === 'paused' ? mpv.current?.play() : mpv.current?.pause(); poke(); }}>
                <Icon name={state === 'paused' ? 'play' : 'pause'} size={28} color={colors.onAccent} />
              </Pressable>
              <Ctl compact={compact} icon="forward" label="Adelante 30 segundos" caption="30" big onPress={() => seekBy(30)} />
              {pcFull && <Ctl compact={compact} icon={pcFull.full ? 'collapse' : 'expand'} label={pcFull.full ? 'Salir de pantalla completa' : 'Pantalla completa'} onPress={() => { pcFull.toggle(); poke(); }} />}
              {Platform.OS === 'android' && <Ctl compact={compact} icon="expand" label="Imagen en imagen" onPress={() => void mpv.current?.enterPictureInPicture().catch(() => {})} />}
              <View style={{ width: 16 }} />
              {next ? (
                <Pressable accessibilityLabel="Siguiente episodio" onPress={goNext} style={styles.nextBtn}>
                  <Icon name="skipNext" size={18} />
                  <View>
                    <T kind="caption" color={colors.textSecondary}>Siguiente</T>
                    <T kind="label" weight="bold" lines={1} style={{ maxWidth: 160 }}>{next.subtitle ?? next.title}</T>
                  </View>
                </Pressable>
              ) : (
                <View style={{ width: 104 }} />
              )}
            </View>
          </View>
        </>
      )}
    </View>
  );
}

function Ctl({ compact, icon, label, onPress, big, caption }: { compact?: boolean; icon: IconName; label: string; onPress: () => void; big?: boolean; caption?: string }) {
  const s = compact ? (big ? 46 : 40) : big ? 60 : 52;
  return (
    <Pressable accessibilityLabel={label} onPress={onPress} style={[styles.ctl, { width: s, height: s, borderRadius: s / 2 }]}>
      <Icon name={icon} size={big ? 26 : 22} />
      {caption ? <T kind="caption" weight="bold" style={styles.ctlCaption}>{caption}</T> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  skip: { position: 'absolute', right: 24, bottom: 120, paddingHorizontal: 18, paddingVertical: 12, borderRadius: radius.pill, backgroundColor: colors.accent },
  // En T-Max PC el video se dibuja detrás de la página: el fondo tiene que ser transparente.
  root: { ...StyleSheet.absoluteFill, backgroundColor: Platform.OS === 'web' ? 'transparent' : '#000' },
  center: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', padding: 24 },
  top: { position: 'absolute', left: 12, right: 12, top: 12, flexDirection: 'row', alignItems: 'center', gap: 10 },
  round: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.overlayPanel, alignItems: 'center', justifyContent: 'center' },
  tracks: { position: 'absolute', zIndex: 20, elevation: 20, maxHeight: '60%', right: 24, bottom: 200, width: 360, maxWidth: '85%', borderRadius: radius.xl, backgroundColor: colors.overlayPanel, padding: 16, gap: 4 },
  trackRow: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 6, borderRadius: radius.sm },
  // Sin caja: los textos van directo sobre el degradado (Scrim).
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 36, paddingTop: 18, paddingBottom: 24, gap: 14 },
  timeRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  time: { width: 72, textAlign: 'center', fontVariant: ['tabular-nums'] },
  barHit: { flex: 1, height: 36, justifyContent: 'center' },
  bar: { height: 6, borderRadius: 3, backgroundColor: '#34394399', overflow: 'hidden' },
  barFill: { position: 'absolute', left: 0, top: 0, height: 6, backgroundColor: colors.accent },
  barBuf: { position: 'absolute', left: 0, top: 0, height: 6, backgroundColor: '#A4AAB466' },
  knob: { position: 'absolute', width: 18, height: 18, borderRadius: 9, marginLeft: -9, backgroundColor: colors.accent, top: 9 },
  controls: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: 12 },
  ctl: { backgroundColor: '#FFFFFF14', alignItems: 'center', justifyContent: 'center' },
  ctlCaption: { position: 'absolute', bottom: 6, fontSize: 9, lineHeight: 10 },
  sideCompact: { top: 8, bottom: 8, left: 8 },
  tracksCompact: { top: 8, bottom: undefined, right: 8, maxHeight: '94%', padding: 12 },
  playBtnCompact: { width: 56, height: 56, borderRadius: 28 },
  bottomCompact: { paddingTop: 10, paddingBottom: 10, paddingHorizontal: 20, gap: 8 },
  playBtn: { width: 76, height: 76, borderRadius: 38, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  upNext: { position: 'absolute', zIndex: 30, elevation: 30, right: 24, bottom: 24, width: 300, maxWidth: '80%', borderRadius: radius.lg, backgroundColor: colors.overlayPanel, padding: 14, gap: 2 },
  nextBtn: { height: 52, paddingHorizontal: 16, borderRadius: radius.pill, backgroundColor: '#FFFFFF14', flexDirection: 'row', alignItems: 'center', gap: 10 },
});
