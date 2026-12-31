// Reproductor de películas y episodios en T-Max TV (ExoPlayer). Guarda el avance para "Continuar viendo".
// Sin controles: ← → = retroceder/adelantar (más rápido si se mantiene) · OK o ↓ = controles · Atrás = salir.
// Controles: arriba el título; abajo la barra de tiempo (↑ para recorrerla con ← →) y los botones:
// Audio · Subtítulos | −10 s · ⏯ · +10 s | Velocidad … Más · Siguiente episodio. Cada uno abre un panel a la
// derecha; elegir algo NO cierra nada: Atrás cierra de uno en uno (panel → controles → reproductor).
import * as IntentLauncher from 'expo-intent-launcher';
import { useKeepAwake } from 'expo-keep-awake';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect, useMemo, useRef, useState } from 'react';
import { BackHandler, Pressable, StyleSheet, View } from 'react-native';

import { getVodItem, saveProgress, type VodPlayItem, type VodPlayRequest } from '@shared/data/vod';
import { clock } from '@shared/data/vod-mapping';
import { colors, radius } from '@shared/theme';
import { T } from '@shared/ui/kit';

import { makeHold, setCapture, useRemote } from './remote';
import { resolveVod } from './stalkerVod';
import { TmaxTv } from '../modules/tmax-tv';
import { exoFps, setFrameRate } from './afr';
import { qualityBadges } from './quality';
import { FITS, FIT_LABEL, fitFor, fitRatio, loadFits, setFit } from './fit';
import { getSetting, setSetting } from '@shared/data/db';
import { activeSkip, fetchSkips, getSkipMode, type SkipMode, type SkipSeg } from '@shared/data/introdb';
import { traktScrobble } from '@shared/data/trakt';

import { applyExoLangs } from './lang';
import { SUB_LABEL, fontLabel, loadSubStyle, nextSub, saveSubStyle, type SubStyle } from './subStyle';
import { cycleSleep, sleepLabel } from './sleep';
import { exoBuffer, loadTvPrefs, peekTvPrefs } from './tvPrefs';
import { syncWatchNext } from './homeScreen';
import { CtlButton, Fade, Scrubber, Sheet, SheetList, SheetRow } from './PlayerUi';
import { FocusTrap } from './ui';

const afrOwner = {};
const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];
type Track = { id: string; label: string; on: boolean; pick: () => void };

export default function TvVodPlayer({ req, onClose }: { req: VodPlayRequest; onClose: () => void }) {
  useKeepAwake();
  const [index, setIndex] = useState(req.index);
  const [bar, setBar] = useState(true);
  // Controles a la vista y panel abierto a la derecha (Audio y subtítulos · Más).
  const [ctl, setCtl] = useState(false);
  const [sheet, setSheet] = useState<'audio' | 'subs' | 'speed' | 'more' | null>(null);
  // La barra de tiempo tiene la selección: ← → recorren el video.
  const [scrub, setScrub] = useState(false);
  // Siguiente episodio: cuenta atrás al terminar uno (null = no hay cuenta).
  // Estilo de los subtítulos (se puede cambiar desde la hoja "Subtítulos").
  const [sub, setSub] = useState<SubStyle | null>(null);
  useEffect(() => {
    void loadSubStyle().then(setSub);
  }, []);
  const [nextIn, setNextIn] = useState<number | null>(null);
  // Saltar intro/créditos (TheIntroDB; apagado salvo que se encienda en Ajustes → Películas y series).
  const [skipMode, setSkipModeState] = useState<SkipMode>('off');
  const [segs, setSegs] = useState<SkipSeg[]>([]);
  const skipped = useRef<Set<SkipSeg>>(new Set());
  useEffect(() => {
    void getSkipMode().then(setSkipModeState);
  }, []);
  const [pos, setPos] = useState(0);
  const [dur, setDur] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [msg, setMsg] = useState<string | null>('Cargando…');
  const [url, setUrl] = useState<string | null>(null);
  const [, setTick] = useState(0);
  useEffect(() => {
    void loadFits().then(() => setTick((t) => t + 1));
  }, []);
  const item = req.queue[index]!;
  const startAt = useRef<number | null>(req.startAt);
  const live = useRef({ pos: 0, dur: 0, item, lastSave: 0, paused: false });
  live.current.item = item;
  const barTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Audio por software (Ajustes → Reproducción): se fija antes de crear el reproductor.
  useState(() => {
    try {
      TmaxTv?.setAudioSoftware?.(peekTvPrefs()?.decode === 'sw');
    } catch {
      // versión nativa anterior
    }
    return 0;
  });
  const player = useVideoPlayer(null, (p) => {
    p.loop = false;
    p.timeUpdateEventInterval = 1;
    p.bufferOptions = exoBuffer('mid');
  });

  const save = async (ended = false) => {
    const { pos: p, dur: d, item: it } = live.current;
    if (!ended && p < 5) return;
    live.current.lastSave = Date.now();
    await saveProgress({
      key: it.key, kind: it.kind, position: ended ? d : p, duration: d || it.durationSec || 0,
      parentKey: it.parentKey, title: it.title, subtitle: it.subtitle, poster: it.poster, ended,
      extra: it.plugin ? JSON.stringify({ plugin: it.plugin, season: it.season ?? null, episode: it.episode ?? null }) : undefined,
    }).catch(() => {});
    // Los títulos de plugins no van a "Continuar viendo" del inicio de Android TV (se reanudan desde su pestaña).
    if (!it.plugin) void syncWatchNext(it, ended ? d : p, d || it.durationSec || 0, ended).catch(() => {});
  };

  const showBar = () => {
    setBar(true);
    if (barTimer.current) clearTimeout(barTimer.current);
    barTimer.current = setTimeout(() => setBar(false), 4000);
  };

  // Cargar el elemento actual. Si el servidor responde con error (p. ej. 500 porque todavía tiene
  // abierta la conexión anterior), se pide un enlace nuevo y se reintenta hasta 2 veces, esperando un poco.
  const tries = useRef(0);
  // Posición a la que se saltó para continuar (para saber si un error vino de ese salto).
  const seekedAt = useRef<number | null>(null);
  const loadSeq = useRef(0);
  // Número de TMDB del título (para saltar intro y para Trakt). Desde "Continuar viendo" puede faltar: se busca.
  const tmdbCache = useRef(new Map<string, string | null>());
  const tmdbFor = async (it: VodPlayItem): Promise<string | null> => {
    const k = it.parentKey ?? it.key;
    if (it.tmdb) return it.tmdb;
    if (!tmdbCache.current.has(k)) tmdbCache.current.set(k, (await getVodItem(k).catch(() => null))?.tmdb ?? null);
    return tmdbCache.current.get(k) ?? null;
  };
  /** Trakt (si la persona lo conectó): qué se ve y el avance. */
  const lastScrobble = useRef({ action: '', at: 0, key: '' });
  const scrobble = (action: 'start' | 'pause' | 'stop', pct?: number) => {
    const { pos: p, dur: d, item: it } = live.current;
    // Sin repetir lo mismo ni avisar a cada rato (al cargar, el video pausa y sigue varias veces).
    const last = lastScrobble.current;
    if (last.key === it.key && last.action === action) return;
    if (action !== 'stop' && last.key === it.key && Date.now() - last.at < 5000) return;
    lastScrobble.current = { action, at: Date.now(), key: it.key };
    const progress = pct ?? (d > 0 ? (p / d) * 100 : 0);
    void tmdbFor(it)
      .then((tmdb) => traktScrobble(action, { kind: it.kind, tmdb, season: it.season, episode: it.episode }, progress))
      .catch(() => {});
  };
  useEffect(() => {
    setSegs([]);
    skipped.current = new Set();
    if (skipMode === 'off') return;
    let alive = true;
    (async () => {
      const tmdb = await tmdbFor(item);
      if (item.kind === 'episode' && (item.season == null || item.episode == null)) return;
      const list = await fetchSkips({ tmdb, season: item.kind === 'episode' ? item.season : null, episode: item.kind === 'episode' ? item.episode : null, durationSec: item.durationSec, item });
      if (alive) setSegs(list);
    })();
    return () => {
      alive = false;
    };
  }, [index, skipMode]); // eslint-disable-line react-hooks/exhaustive-deps

  // Retraso de subtítulos (ms): de cada video; se vuelve a 0 al abrir otro.
  const [subDelay, setSubDelayState] = useState(0);
  const changeDelay = (ms: number | null) => {
    const v = ms === null ? 0 : Math.max(0, Math.min(10000, subDelay + ms));
    setSubDelayState(v);
    TmaxTv?.setSubDelay?.(v);
  };
  useEffect(() => () => TmaxTv?.setSubDelay?.(0), []); // eslint-disable-line react-hooks/exhaustive-deps
  const load = (resumeAt: number | null) => {
    const seq = ++loadSeq.current;
    TmaxTv?.setSubDelay?.(0);
    setSubDelayState(0);
    resolveVod(item)
      .then(async (t) => {
        if (seq !== loadSeq.current) return;
        setUrl(t.uri);
        if (resumeAt && resumeAt > 5) startAt.current = resumeAt;
        await player.replaceAsync({ uri: t.uri, headers: t.headers });
        player.play();
      })
      .catch((e: unknown) => seq === loadSeq.current && setMsg(`No se pudo abrir: ${e instanceof Error ? e.message : String(e)}`));
  };
  useEffect(() => {
    tries.current = 0;
    setMsg('Cargando…');
    setPos(0);
    setDur(0);
    live.current.pos = 0;
    live.current.dur = 0;
    load(null);
    return () => {
      loadSeq.current++;
    };
  }, [index]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const s1 = player.addListener('statusChange', ({ status, error }) => {
      if (status === 'readyToPlay') {
        setMsg(null);
        // Subtítulos con el estilo de Ajustes: la capa de T-Max reemplaza a la de ExoPlayer (ver TmaxSubs.kt).
        TmaxTv?.subsAttach?.();
      } else if (status === 'loading') setMsg('Cargando…');
      else if (status === 'error') {
        const why = error?.message ?? 'error desconocido';
        // Falló justo al saltar a donde se quedó: algunos servidores no dejan saltar. Se empieza desde el inicio.
        if (seekedAt.current !== null && tries.current < 2) {
          tries.current++;
          const at = seekedAt.current;
          seekedAt.current = null;
          startAt.current = null;
          setMsg(`No se pudo continuar en ${clock(at)} (el servidor no deja saltar). Empezando desde el inicio…`);
          setTimeout(() => load(null), 1500);
          return;
        }
        if (tries.current < 2) {
          tries.current++;
          setMsg(`El servidor respondió con error (${why}). Reintentando (${tries.current} de 2)…`);
          const at = live.current.pos || startAt.current || 0;
          setTimeout(() => load(at), 2500 * tries.current);
          return;
        }
        setMsg(`No se pudo reproducir: ${why}. OK → Más → Abrir en reproductor externo.`);
      }
    });
    const s2 = player.addListener('timeUpdate', ({ currentTime }) => {
      live.current.pos = currentTime;
      live.current.dur = player.duration || live.current.dur;
      setPos(currentTime);
      setDur(player.duration || 0);
      if (Date.now() - live.current.lastSave > 15000) void save();
    });
    const s3 = player.addListener('playingChange', ({ isPlaying }) => {
      scrobble(isPlaying ? 'start' : 'pause');
      // Continuar donde se quedó: se salta cuando ya está reproduciendo (más seguro que antes de arrancar).
      if (isPlaying && startAt.current) {
        seekedAt.current = startAt.current;
        player.currentTime = startAt.current;
        startAt.current = null;
        setTimeout(() => {
          seekedAt.current = null;
        }, 15000);
      }
      setPlaying(isPlaying);
      if (!isPlaying) setBar(true);
      else showBar();
    });
    // Idioma preferido (Ajustes → Idioma).
    const pickLangs = () => {
      void Promise.all([loadTvPrefs(), getSetting('tvVodSub'), getSetting('tvVodAudio')]).then(([p, last, lastAudio]) => {
        // Los subtítulos que se eligieron la última vez (o "Sin subtítulos") mandan sobre el idioma de Ajustes.
        applyExoLangs(player, p.audioLang, last ? 'off' : p.subLang);
        if (last) applyLastSub(player, last);
        // El audio que se eligió la última vez (p. ej. inglés original) también manda sobre Ajustes.
        if (lastAudio) applyLastAudio(player, lastAudio);
      }).catch(() => {});
    };
    // Cuadros automáticos (Ajustes → Reproducción).
    const afrApply = () => {
      void loadTvPrefs().then((p) => {
        const f = exoFps(player);
        if (p.afr === 'on' && f) setFrameRate(afrOwner, f);
      }).catch(() => {});
    };
    const s7 = player.addListener('videoTrackChange', afrApply);
    const s5 = player.addListener('availableAudioTracksChange', pickLangs);
    const s6 = player.addListener('availableSubtitleTracksChange', pickLangs);
    const s4 = player.addListener('playToEnd', () => {
      scrobble('stop', 100);
      void save(true);
      if (index + 1 < req.queue.length) setNextIn(10); // "Siguiente en 10 s" (se puede cancelar)
      else onClose();
    });
    return () => {
      s1.remove();
      s2.remove();
      s3.remove();
      s4.remove();
      s5.remove();
      s6.remove();
      s7.remove();
      setFrameRate(afrOwner, 0);
    };
  }, [player, index]); // eslint-disable-line react-hooks/exhaustive-deps

  // Sin controles, las flechas y OK son del reproductor. Con controles, Android mueve la selección,
  // salvo en la barra de tiempo (← → recorren el video).
  useEffect(() => {
    setCapture(nextIn !== null ? 'none' : !ctl ? 'all' : scrub && !sheet ? 'selectH' : 'none');
  }, [ctl, scrub, sheet, nextIn !== null]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (nextIn === null) return;
    if (nextIn <= 0) {
      setNextIn(null);
      setIndex((i) => Math.min(i + 1, req.queue.length - 1));
      return;
    }
    const t = setTimeout(() => setNextIn((n) => (n === null ? null : n - 1)), 1000);
    return () => clearTimeout(t);
  }, [nextIn]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => setCapture('none'), []);

  const openControls = () => {
    setSheet(null);
    setScrub(false);
    setCtl(true);
  };
  const hideControls = () => {
    setCtl(false);
    setSheet(null);
    setScrub(false);
  };
  const togglePlay = () => {
    if (player.playing) player.pause();
    else player.play();
    setTimeout(() => setTick((t) => t + 1), 150);
  };
  const go = (i: number) => {
    scrobble('stop');
    void save();
    hideControls();
    setIndex(i);
  };

  const trackList = (kind: 'audio' | 'subs'): Track[] => {
    const list = kind === 'audio' ? player.availableAudioTracks : player.availableSubtitleTracks;
    const cur = kind === 'audio' ? player.audioTrack : player.subtitleTrack;
    const out: Track[] = list.map((t, i) => ({
      id: t.id ?? `${kind}-${i}`,
      label: t.label || t.language || `${kind === 'audio' ? 'Audio' : 'Subtítulos'} ${i + 1}`,
      on: !!cur && cur.id === t.id,
      pick: () => {
        if (kind === 'audio') {
          player.audioTrack = t;
          // Se recuerda el idioma para las siguientes películas y episodios (por perfil).
          void setSetting('tvVodAudio', JSON.stringify({ lang: t.language ?? '', label: t.label ?? '' }));
        } else {
          player.subtitleTrack = t;
          // Se recuerda para las siguientes películas y episodios (por perfil).
          void setSetting('tvVodSub', JSON.stringify({ lang: t.language ?? '', label: t.label ?? '' }));
        }
        setTick((x) => x + 1);
      },
    }));
    if (kind === 'subs') {
      out.unshift({
        id: 'off', label: 'Sin subtítulos', on: !cur,
        pick: () => { player.subtitleTrack = null; void setSetting('tvVodSub', 'off'); setTick((x) => x + 1); },
      });
    }
    return out;
  };

  const changeSub = (key: Parameters<typeof nextSub>[1]) => {
    if (!sub) return;
    const next = nextSub(sub, key);
    setSub(next);
    void saveSubStyle(next);
  };

  const cycle = <V,>(list: readonly V[], cur: V): V => list[(list.indexOf(cur) + 1) % list.length]!;

  const external = async () => {
    try {
      const u = url ?? (await resolveVod(item)).uri;
      await IntentLauncher.startActivityAsync('android.intent.action.VIEW', { data: u, type: 'video/*', extra: { title: item.title } });
    } catch {
      setMsg('No hay un reproductor externo instalado que abra este video.');
    }
  };

  const close = async () => {
    scrobble('stop');
    await save();
    player.pause();
    onClose();
  };

  // ---------- saltar intro / créditos ----------
  const seg = skipMode !== 'off' ? activeSkip(segs, pos, dur) : null;
  const hasNextEp = index + 1 < req.queue.length;
  const skipLabel = (x: SkipSeg) =>
    x.kind === 'intro' ? 'Saltar intro' : x.kind === 'recap' ? 'Saltar resumen' : hasNextEp ? 'Siguiente episodio' : 'Saltar créditos';
  const doSkip = (x: SkipSeg) => {
    skipped.current.add(x);
    if (x.kind === 'credits' && hasNextEp) {
      void save(true);
      go(index + 1);
      return;
    }
    // Créditos de una película (o del último episodio) hasta el final: se lleva casi al final y termina sola.
    const to = x.end ?? Math.max(0, (dur || player.duration || 0) - 2);
    if (to > 0) player.currentTime = to;
  };
  // Modo "Saltar solo": una vez por parte (si se regresa, ya no vuelve a saltar).
  useEffect(() => {
    if (skipMode === 'auto' && seg && !skipped.current.has(seg) && playing) doSkip(seg);
  }, [seg, skipMode, playing]); // eslint-disable-line react-hooks/exhaustive-deps
  const okSkip = () => {
    if (seg && !ctl) {
      doSkip(seg);
      return true;
    }
    return false;
  };

  const act = useRef({ openControls, togglePlay, okSkip });
  act.current = { openControls, togglePlay, okSkip };
  const hold = useMemo(
    () => makeHold(
      () => { if (!act.current.okSkip()) act.current.openControls(); }, // OK = saltar (si se ofrece) o mostrar los controles
      () => act.current.openControls(),
    ),
    [], // eslint-disable-line react-hooks/exhaustive-deps
  );

  // Los controles se esconden solos tras 8 s sin tocar nada. Con un panel abierto o en pausa
  // no se esconden: se cierran con Atrás.
  const idle = useRef<ReturnType<typeof setTimeout> | null>(null);
  const kick = () => {
    if (idle.current) clearTimeout(idle.current);
    if (sheet) return;
    idle.current = setTimeout(() => {
      if (live.current.paused) return;
      hideControls();
    }, 8000);
  };
  live.current.paused = !playing;
  useEffect(() => {
    if (ctl) kick();
    return () => {
      if (idle.current) clearTimeout(idle.current);
    };
  }, [ctl, sheet, playing]); // eslint-disable-line react-hooks/exhaustive-deps

  useRemote((e) => {
    if (nextIn !== null) return;
    if (ctl) {
      kick();
      // En la barra de tiempo: ← → recorren (10 s; manteniendo, 30 s y luego 60 s) y OK pausa/sigue.
      if (scrub && !sheet && e.action === 'down') {
        const step = e.repeat > 12 ? 60 : e.repeat > 4 ? 30 : 10;
        if (e.key === 'left') player.seekBy(-step);
        else if (e.key === 'right') player.seekBy(step);
        else if (e.key === 'select' && e.repeat === 0) togglePlay();
      }
      return; // lo demás: Android mueve la selección
    }
    if (e.key === 'select') {
      showBar();
      hold(e); // OK = controles
      return;
    }
    if (e.action !== 'down') return;
    showBar();
    // Retroceder/adelantar: 10 s; si se mantiene la tecla, 30 s y luego 60 s por paso.
    const step = e.repeat > 12 ? 60 : e.repeat > 4 ? 30 : 10;
    if (e.key === 'left') player.seekBy(-step);
    else if (e.key === 'right') player.seekBy(step);
    else if (e.repeat === 0 && (e.key === 'down' || e.key === 'up' || e.key === 'menu')) openControls();
    else if (e.repeat === 0 && (e.key === 'playPause' || e.key === 'play' || e.key === 'pause')) togglePlay();
  });

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (nextIn !== null) {
        setNextIn(null);
        return true;
      }
      if (sheet) {
        setSheet(null);
        return true;
      }
      if (ctl) {
        hideControls();
        return true;
      }
      void close();
      return true;
    });
    return () => sub.remove();
  }); // se vuelve a registrar para ver el estado actual

  const pct = dur > 0 ? Math.min(100, (pos / dur) * 100) : 0;
  const hasNext = index + 1 < req.queue.length;
  const badges = qualityBadges(player);
  const fit = fitFor('vod');

  // Al cambiar el formato de imagen el video se vuelve a montar: se le pone otra vez la capa de subtítulos.
  useEffect(() => {
    const t = setTimeout(() => TmaxTv?.subsAttach?.(), 400);
    return () => clearTimeout(t);
  }, [fit]);

  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: '#000' }]}>
      {fitRatio(fit) ? (
        <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
          <View style={{ height: '100%', aspectRatio: fitRatio(fit)!, maxWidth: '100%' }}>
            <VideoView player={player} style={StyleSheet.absoluteFill} nativeControls={false} contentFit="fill" />
          </View>
        </View>
      ) : (
        <VideoView player={player} style={StyleSheet.absoluteFill} nativeControls={false} contentFit={fit as 'contain' | 'cover' | 'fill'} />
      )}
      {msg ? (
        <View style={styles.center} pointerEvents="none">
          <View style={styles.msg}><T kind="body" weight="bold" style={{ textAlign: 'center' }}>{msg}</T></View>
        </View>
      ) : null}

      {/* Sin controles: al adelantar/retroceder o en pausa, solo título y barra de tiempo. */}
      {!ctl && (bar || !playing) && (
        <>
          <Fade edge="bottom" height={180} />
          <View style={styles.slim} pointerEvents="none">
            <T kind="title" weight="bold" lines={1}>{item.title}</T>
            {item.subtitle ? <T kind="label" color={colors.textSecondary} lines={1}>{item.subtitle}</T> : null}
            <Scrubber pct={pct} left={clock(pos)} right={dur > 0 ? `-${clock(dur - pos)}` : ''} />
            <T kind="caption" color={colors.textTertiary} lines={1}>{playing ? 'OK = controles · ← → retroceder / adelantar · Atrás = salir' : '⏸ En pausa · OK = controles'}</T>
          </View>
        </>
      )}

      {ctl && (
        <>
          <Fade edge="top" height={190} />
          <Fade edge="bottom" height={300} />
          <View style={styles.top} pointerEvents="none">
            <T kind="display" weight="bold" lines={1}>{item.title}</T>
            {item.subtitle ? <T kind="body" color={colors.textSecondary} lines={1}>{item.subtitle}</T> : null}
            {badges.length ? (
              <View style={{ flexDirection: 'row', gap: 6, marginTop: 6 }}>
                {badges.map((b) => <View key={b} style={styles.badge}><T kind="caption" weight="bold">{b}</T></View>)}
              </View>
            ) : null}
          </View>
          <FocusTrap style={styles.bottom}>
            <Scrubber focusable pct={pct} left={clock(pos)} right={dur > 0 ? `-${clock(dur - pos)}` : ''}
              marker={clock(pos)} onFocus={() => setScrub(true)} onBlur={() => setScrub(false)} onPress={togglePlay} />
            <View style={styles.buttons}>
              {/* Audio y subtítulos pegados a los controles de reproducción; ⏯ siempre al centro. */}
              <View style={styles.side}>
                <CtlButton icon="audio" label="Audio" active={sheet === 'audio'} onPress={() => setSheet('audio')} />
                <CtlButton icon="subtitles" label="Subtítulos" active={sheet === 'subs'} onPress={() => setSheet('subs')} />
              </View>
              <View style={styles.mid}>
                <CtlButton icon="replay" label="−10 s" onPress={() => { player.seekBy(-10); setTick((t) => t + 1); }} />
                <CtlButton big first icon={playing ? 'pause' : 'play'} label={playing ? 'Pausa' : 'Reproducir'} onPress={togglePlay} />
                <CtlButton icon="forward" label="+10 s" onPress={() => { player.seekBy(10); setTick((t) => t + 1); }} />
              </View>
              <View style={[styles.side, { justifyContent: 'flex-start' }]}>
                <CtlButton icon="speed" label={`Velocidad ${String(player.playbackRate).replace('.', ',')}×`} active={sheet === 'speed'} onPress={() => setSheet('speed')} />
                <View style={{ flex: 1 }} />
                <CtlButton icon="settings" label="Más" active={sheet === 'more'} onPress={() => setSheet('more')} />
                {hasNext ? <CtlButton icon="skipNext" label="Siguiente episodio" onPress={() => go(index + 1)} /> : null}
              </View>
            </View>
            <T kind="caption" color={colors.textTertiary} style={{ textAlign: 'center' }}>↑ barra de tiempo (← → para recorrer) · Atrás = ocultar</T>
          </FocusTrap>
        </>
      )}

      {ctl && (sheet === 'audio' || sheet === 'subs') && (
        <Sheet title={sheet === 'audio' ? 'Audio' : 'Subtítulos'} hint={sheet === 'subs' ? 'OK cambia el estilo · Atrás = cerrar' : 'Atrás = cerrar'}>
          <SheetList title={sheet === 'subs' ? 'Pista' : undefined}>
            {trackList(sheet).length === 0 ? <T kind="caption" color={colors.textSecondary}>No hay otras pistas.</T> : null}
            {trackList(sheet).map((t, i, all) => <SheetRow key={t.id} first={t.on || (i === 0 && !all.some((x) => x.on))} label={t.label} on={t.on} onPress={t.pick} />)}
          </SheetList>
          {sheet === 'subs' && sub ? (
            // El estilo se cambia aquí mismo, sin salir de la película (se guarda igual que en Ajustes).
            <SheetList title="Estilo">
              <SheetRow label="Tamaño" value={SUB_LABEL.size[sub.size]} onPress={() => changeSub('size')} />
              <SheetRow label="Fondo" value={SUB_LABEL.bg[sub.bg]} onPress={() => changeSub('bg')} />
              {sub.bg !== 'outline' ? <SheetRow label="Opacidad del fondo" value={`${sub.opacity} %`} onPress={() => changeSub('opacity')} /> : null}
              <SheetRow label="Fuente" value={fontLabel(sub.font)} onPress={() => changeSub('font')} />
              <SheetRow label="Color" value={SUB_LABEL.color[sub.color]} onPress={() => changeSub('color')} />
              <SheetRow label="Posición" value={SUB_LABEL.pos[sub.pos]} onPress={() => changeSub('pos')} />
            </SheetList>
          ) : null}
          {sheet === 'subs' && TmaxTv?.setSubDelay ? (
            // Si el texto sale antes que la voz, se retrasa. ExoPlayer no da el texto antes de tiempo: solo se puede
            // retrasar (de 0 a 10 s). Es solo para este video.
            <SheetList title={`Sincronía · retraso ${(subDelay / 1000).toFixed(1).replace('.', ',')} s`}>
              <SheetRow label="Retrasar 0,1 s" onPress={() => changeDelay(100)} />
              <SheetRow label="Retrasar 1 s" onPress={() => changeDelay(1000)} />
              <SheetRow label="Adelantar 0,1 s" onPress={() => changeDelay(-100)} />
              <SheetRow label="Sin retraso" on={subDelay === 0} onPress={() => changeDelay(null)} />
            </SheetList>
          ) : null}
        </Sheet>
      )}

      {ctl && sheet === 'speed' && (
        <Sheet title="Velocidad" hint="Atrás = cerrar">
          <SheetList>
            {SPEEDS.map((v) => (
              <SheetRow key={v} first={player.playbackRate === v} label={`${String(v).replace('.', ',')}×${v === 1 ? '  (normal)' : ''}`} on={player.playbackRate === v}
                onPress={() => { player.playbackRate = v; setTick((t) => t + 1); }} />
            ))}
          </SheetList>
        </Sheet>
      )}

      {ctl && sheet === 'more' && (
        <Sheet title="Más opciones" hint="OK cambia la opción · Atrás = cerrar">
          <SheetList>
            <SheetRow first label="Imagen" value={FIT_LABEL[fit]} onPress={() => void setFit('vod', cycle(FITS, fit)).then(() => setTick((t) => t + 1))} />
            <SheetRow label="Dormir" value={sleepLabel().replace(/^Dormir:?\s*/i, '')} onPress={() => { cycleSleep(); setTick((t) => t + 1); }} />
            {index > 0 ? <SheetRow label="Episodio anterior" onPress={() => go(index - 1)} /> : null}
            <SheetRow label="Abrir en reproductor externo" onPress={() => void external()} />
            <SheetRow danger label="Salir" onPress={() => void close()} />
          </SheetList>
        </Sheet>
      )}

      {seg && !ctl && nextIn === null && skipMode === 'button' ? (
        <View style={styles.skip} pointerEvents="none">
          <T kind="label" weight="bold" color={colors.onAccent}>{skipLabel(seg)} · OK</T>
        </View>
      ) : null}

      {nextIn !== null && req.queue[index + 1] ? (
        <FocusTrap style={styles.next}>
          <T kind="caption" weight="bold" color={colors.textSecondary}>SIGUIENTE EN {nextIn} S</T>
          <T kind="body" weight="bold" lines={1}>{req.queue[index + 1]!.subtitle ?? req.queue[index + 1]!.title}</T>
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
            <Pressable hasTVPreferredFocus onPress={() => { setNextIn(null); setIndex(index + 1); }} style={({ focused }) => [styles.chip, focused && styles.focus]}>
              {({ focused }) => <T kind="label" weight="bold" color={focused ? colors.onAccent : colors.text}>Ver ahora</T>}
            </Pressable>
            <Pressable onPress={() => { setNextIn(null); void close(); }} style={({ focused }) => [styles.chip, focused && styles.focus]}>
              {({ focused }) => <T kind="label" weight="bold" color={focused ? colors.onAccent : colors.text}>Salir</T>}
            </Pressable>
          </View>
        </FocusTrap>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  center: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  msg: { maxWidth: 560, padding: 14, borderRadius: radius.lg, backgroundColor: colors.overlayPanel },
  slim: { position: 'absolute', left: 48, right: 48, bottom: 28, gap: 4 },
  top: { position: 'absolute', left: 48, right: 48, top: 36, gap: 2 },
  bottom: { position: 'absolute', left: 48, right: 48, bottom: 22, gap: 10 },
  buttons: { flexDirection: 'row', alignItems: 'flex-start' },
  side: { flex: 1, flexDirection: 'row', justifyContent: 'flex-end', gap: 2 },
  mid: { flexDirection: 'row', gap: 4, marginHorizontal: 12 },
  skip: { position: 'absolute', right: 40, bottom: 96, paddingHorizontal: 18, paddingVertical: 10, borderRadius: radius.pill, backgroundColor: colors.accent },
  next: { position: 'absolute', right: 24, bottom: 24, width: 360, padding: 14, gap: 2, borderRadius: radius.lg, backgroundColor: colors.overlayPanel },
  badge: { paddingHorizontal: 7, paddingVertical: 1, borderRadius: 5, borderWidth: 1, borderColor: colors.textTertiary },
  chip: { height: 34, paddingHorizontal: 14, borderRadius: radius.pill, backgroundColor: colors.raised, justifyContent: 'center' },
  focus: { backgroundColor: colors.accent },
});

/** Pone el audio que se eligió la última vez: el mismo idioma (o, si la pista no dice idioma, el mismo nombre). */
function applyLastAudio(player: ReturnType<typeof useVideoPlayer>, last: string): void {
  try {
    const want = JSON.parse(last) as { lang?: string; label?: string };
    const list = player.availableAudioTracks;
    if (list.length < 2) return;
    const cur = player.audioTrack;
    const same = (t: { language?: string | null; label?: string | null }) =>
      (!!want.lang && t.language === want.lang) || (!want.lang && !!want.label && t.label === want.label);
    if (cur && same(cur)) return;
    const t = list.find(same);
    if (t) player.audioTrack = t;
  } catch {
    // pistas aún no listas: se intenta de nuevo con el siguiente aviso
  }
}

/** Pone los subtítulos que se eligieron la última vez: el mismo idioma (o el mismo nombre de pista), o ninguno. */
function applyLastSub(player: ReturnType<typeof useVideoPlayer>, last: string): void {
  try {
    if (last === 'off') {
      if (player.subtitleTrack) player.subtitleTrack = null;
      return;
    }
    const want = JSON.parse(last) as { lang?: string; label?: string };
    const list = player.availableSubtitleTracks;
    const cur = player.subtitleTrack;
    const same = (t: { language?: string | null; label?: string | null }) =>
      (!!want.lang && t.language === want.lang) || (!want.lang && !!want.label && t.label === want.label);
    if (cur && same(cur)) return;
    const t = list.find((x) => !!want.label && x.label === want.label && (!want.lang || x.language === want.lang)) ?? list.find(same);
    if (t) player.subtitleTrack = t;
  } catch {
    // pistas aún no listas: se intenta de nuevo con el siguiente aviso
  }
}
