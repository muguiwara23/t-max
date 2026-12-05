// Reproductor de películas y episodios en T-Max TV (ExoPlayer). Guarda el avance para "Continuar viendo".
// Control: OK = pausa/sigue · ← → = retroceder/adelantar (más rápido si se mantiene) · ↓ o mantener OK =
// opciones abajo (audio, subtítulos, velocidad, dormir, siguiente episodio, reproductor externo) · Atrás = salir.
import * as IntentLauncher from 'expo-intent-launcher';
import { useKeepAwake } from 'expo-keep-awake';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect, useMemo, useRef, useState } from 'react';
import { BackHandler, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { saveProgress, type VodPlayRequest } from '@shared/data/vod';
import { clock } from '@shared/data/vod-mapping';
import { colors, radius } from '@shared/theme';
import { T } from '@shared/ui/kit';

import { makeHold, setCapture, useRemote } from './remote';
import { resolveVod } from './stalkerVod';
import { TmaxTv } from '../modules/tmax-tv';
import { exoFps, setFrameRate } from './afr';
import { qualityBadges } from './quality';
import { FITS, FIT_LABEL, cycleFit, fitFor, fitRatio, loadFits, setFit } from './fit';
import { applyExoLangs } from './lang';
import { cycleSleep, sleepLabel } from './sleep';
import { exoBuffer, loadTvPrefs, peekTvPrefs } from './tvPrefs';
import { FocusTrap } from './ui';

/** label puede ser una función para que el botón muestre el valor nuevo sin cerrar las opciones. */
type Opt = { label: string | (() => string); run: () => void; on?: boolean; focus?: boolean };
const afrOwner = {};
const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];
const optLabel = (o: Opt) => (typeof o.label === 'function' ? o.label() : o.label);

export default function TvVodPlayer({ req, onClose }: { req: VodPlayRequest; onClose: () => void }) {
  useKeepAwake();
  const [index, setIndex] = useState(req.index);
  const [bar, setBar] = useState(true);
  const [opts, setOpts] = useState<{ title: string; items: Opt[]; page?: 'main' | 'image' | 'more' } | null>(null);
  // Siguiente episodio: cuenta atrás al terminar uno (null = no hay cuenta).
  const [nextIn, setNextIn] = useState<number | null>(null);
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
  const live = useRef({ pos: 0, dur: 0, item, lastSave: 0 });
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
    }).catch(() => {});
  };

  const showBar = () => {
    setBar(true);
    if (barTimer.current) clearTimeout(barTimer.current);
    barTimer.current = setTimeout(() => setBar(false), 4000);
  };

  // Cargar el elemento actual. Si el servidor responde con error (p. ej. 500 porque todavía tiene
  // abierta la conexión anterior), se pide un enlace nuevo y se reintenta hasta 2 veces, esperando un poco.
  const tries = useRef(0);
  const loadSeq = useRef(0);
  const load = (resumeAt: number | null) => {
    const seq = ++loadSeq.current;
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
        if (startAt.current) {
          player.currentTime = startAt.current;
          startAt.current = null;
        }
      } else if (status === 'loading') setMsg('Cargando…');
      else if (status === 'error') {
        const why = error?.message ?? 'error desconocido';
        if (tries.current < 2) {
          tries.current++;
          setMsg(`El servidor respondió con error (${why}). Reintentando (${tries.current} de 2)…`);
          const at = live.current.pos || startAt.current || 0;
          setTimeout(() => load(at), 2500 * tries.current);
          return;
        }
        setMsg(`No se pudo reproducir: ${why}. Presiona ↓ para abrirlo en un reproductor externo.`);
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
      setPlaying(isPlaying);
      if (!isPlaying) setBar(true);
      else showBar();
    });
    // Idioma preferido (Ajustes → Idioma).
    const pickLangs = () => {
      void loadTvPrefs().then((p) => applyExoLangs(player, p.audioLang, p.subLang)).catch(() => {});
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

  // Las flechas y OK son del reproductor, salvo con las opciones abiertas o el aviso de siguiente episodio.
  useEffect(() => {
    setCapture(opts || nextIn !== null ? 'none' : 'all');
  }, [opts, nextIn !== null]); // eslint-disable-line react-hooks/exhaustive-deps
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

  const openOptions = (page: 'main' | 'image' | 'more' = 'main') => {
    const back: Opt = { label: '‹ Volver', run: () => openOptions('main') };
    let items: Opt[];
    if (page === 'image') {
      items = [back, ...FITS.map((f) => ({ label: () => `${FIT_LABEL[f]}${fitFor('vod') === f ? '  ✓' : ''}`, run: () => void setFit('vod', f).then(() => setTick((t) => t + 1)) }))];
    } else if (page === 'more') {
      items = [
        back,
        {
          label: () => `Velocidad: ${String(player.playbackRate).replace('.', ',')}×`,
          run: () => {
            const i = SPEEDS.indexOf(player.playbackRate);
            player.playbackRate = SPEEDS[(i + 1) % SPEEDS.length] ?? 1;
            setTick((t) => t + 1);
          },
        },
        { label: sleepLabel, run: () => { cycleSleep(); setTick((t) => t + 1); } },
      ];
      if (index + 1 < req.queue.length) items.push({ label: 'Siguiente episodio', run: () => { void save(); setOpts(null); setIndex(index + 1); } });
      if (index > 0) items.push({ label: 'Episodio anterior', run: () => { void save(); setOpts(null); setIndex(index - 1); } });
      items.push({ label: 'Reproductor externo', run: () => void external() });
      items.push({ label: 'Salir', run: () => void close() });
    } else {
      items = [
        // Controles visibles: la selección empieza en Pausa/Play.
        { label: '⏪ 10 s', run: () => { player.seekBy(-10); setTick((t) => t + 1); } },
        { label: () => (player.playing ? '⏸ Pausa' : '▶ Play'), focus: true, run: () => { if (player.playing) player.pause(); else player.play(); setTimeout(() => setTick((t) => t + 1), 150); } },
        { label: '⏩ 10 s', run: () => { player.seekBy(10); setTick((t) => t + 1); } },
        { label: 'Audio', run: () => tracks('audio') },
        { label: 'Subtítulos', run: () => tracks('subs') },
        { label: () => `Imagen: ${FIT_LABEL[fitFor('vod')]} ›`, run: () => openOptions('image') },
        { label: 'Más ›', run: () => openOptions('more') },
      ];
    }
    setOpts({ title: 'Controles', items, page });
  };

  const tracks = (kind: 'audio' | 'subs') => {
    const list = kind === 'audio' ? player.availableAudioTracks : player.availableSubtitleTracks;
    const cur = kind === 'audio' ? player.audioTrack : player.subtitleTrack;
    const items: Opt[] = list.map((t, i) => ({
      label: t.label || t.language || `${kind === 'audio' ? 'Audio' : 'Subtítulos'} ${i + 1}`,
      on: !!cur && cur.id === t.id,
      run: () => {
        if (kind === 'audio') player.audioTrack = t;
        else player.subtitleTrack = t;
        setOpts(null);
      },
    }));
    if (kind === 'subs') items.unshift({ label: 'Sin subtítulos', on: !cur, run: () => { player.subtitleTrack = null; setOpts(null); } });
    if (items.length === 0) items.push({ label: 'No hay otras pistas', run: () => setOpts(null) });
    setOpts({ title: kind === 'audio' ? 'Audio' : 'Subtítulos', items });
  };

  const external = async () => {
    try {
      const u = url ?? (await resolveVod(item)).uri;
      await IntentLauncher.startActivityAsync('android.intent.action.VIEW', { data: u, type: 'video/*', extra: { title: item.title } });
    } catch {
      setMsg('No hay un reproductor externo instalado que abra este video.');
    }
  };

  const close = async () => {
    await save();
    player.pause();
    onClose();
  };

  const act = useRef({ openOptions });
  act.current.openOptions = openOptions;
  const hold = useMemo(
    () => makeHold(
      () => act.current.openOptions(), // OK = mostrar los controles
      () => act.current.openOptions(),
    ),
    [], // eslint-disable-line react-hooks/exhaustive-deps
  );

  // Los controles se esconden solos tras 8 s sin tocar nada.
  const idle = useRef<ReturnType<typeof setTimeout> | null>(null);
  const kick = () => {
    if (idle.current) clearTimeout(idle.current);
    idle.current = setTimeout(() => setOpts(null), 8000);
  };
  useEffect(() => {
    if (opts) kick();
    return () => {
      if (idle.current) clearTimeout(idle.current);
    };
  }, [opts]); // eslint-disable-line react-hooks/exhaustive-deps

  useRemote((e) => {
    if (nextIn !== null) return;
    if (opts) {
      kick();
      return; // con los controles abiertos, Android mueve la selección
    }
    if (e.key === 'select') {
      showBar();
      hold(e); // OK = pausa/sigue; mantener OK = opciones (al soltar)
      return;
    }
    if (e.action !== 'down') return;
    showBar();
    // Retroceder/adelantar: 10 s; si se mantiene la tecla, 30 s y luego 60 s por paso.
    const step = e.repeat > 12 ? 60 : e.repeat > 4 ? 30 : 10;
    if (e.key === 'left') player.seekBy(-step);
    else if (e.key === 'right') player.seekBy(step);
    else if (e.repeat === 0 && (e.key === 'down' || e.key === 'menu')) act.current.openOptions();
    else if (e.repeat === 0 && (e.key === 'playPause' || e.key === 'play' || e.key === 'pause')) {
      if (player.playing) player.pause();
      else player.play();
    }
  });

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (nextIn !== null) {
        setNextIn(null);
        return true;
      }
      if (opts) {
        if (opts.page && opts.page !== 'main') openOptions('main');
        else setOpts(null);
        return true;
      }
      void close();
      return true;
    });
    return () => sub.remove();
  }); // se vuelve a registrar para ver el estado actual

  const pct = dur > 0 ? Math.min(100, (pos / dur) * 100) : 0;

  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: '#000' }]}>
      {fitRatio(fitFor('vod')) ? (
        <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
          <View style={{ height: '100%', aspectRatio: fitRatio(fitFor('vod'))!, maxWidth: '100%' }}>
            <VideoView player={player} style={StyleSheet.absoluteFill} nativeControls={false} contentFit="fill" />
          </View>
        </View>
      ) : (
        <VideoView player={player} style={StyleSheet.absoluteFill} nativeControls={false} contentFit={fitFor('vod') as 'contain' | 'cover' | 'fill'} />
      )}
      {msg ? (
        <View style={styles.center} pointerEvents="none">
          <View style={styles.msg}><T kind="body" weight="bold" style={{ textAlign: 'center' }}>{msg}</T></View>
        </View>
      ) : null}
      {(bar || opts || !playing) && (
        <View style={[styles.bar, opts && { bottom: 78 }]} pointerEvents="none">
          <T kind="title" weight="bold" lines={1}>{item.title}</T>
          {item.subtitle ? <T kind="label" color={colors.textSecondary} lines={1}>{item.subtitle}</T> : null}
          {qualityBadges(player).length ? (
            <View style={{ flexDirection: 'row', gap: 6, marginTop: 2 }}>
              {qualityBadges(player).map((b) => <View key={b} style={styles.badge}><T kind="caption" weight="bold">{b}</T></View>)}
            </View>
          ) : null}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 4 }}>
            <T kind="caption" color={colors.textSecondary}>{clock(pos)}</T>
            <View style={styles.track}><View style={[styles.fill, { width: `${pct}%` }]} /></View>
            <T kind="caption" color={colors.textSecondary}>{dur > 0 ? `-${clock(dur - pos)}` : ''}</T>
          </View>
          {!opts ? <T kind="caption" color={colors.textTertiary} lines={1}>OK = controles (pausa, ⏪ ⏩, audio…) · ← → = retroceder / adelantar · Atrás = salir</T> : null}
        </View>
      )}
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
      {opts && (
        <FocusTrap style={styles.optBar}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.optRow}>
            <T kind="caption" weight="bold" color={colors.textSecondary} style={{ marginRight: 4 }}>{opts.title.toUpperCase()}</T>
            {opts.items.map((o, i) => (
              <Pressable key={`${opts.page ?? opts.title}-${i}`} hasTVPreferredFocus={opts.items.some((x) => x.focus) ? !!o.focus : i === 0} onPress={o.run} style={({ focused }) => [styles.chip, o.on && styles.on, focused && styles.focus]}>
                {({ focused }) => <T kind="label" weight="semibold" lines={1} color={focused ? colors.onAccent : o.on ? colors.accent : colors.text}>{optLabel(o)}{o.on ? '  ✓' : ''}</T>}
              </Pressable>
            ))}
          </ScrollView>
        </FocusTrap>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  center: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  msg: { maxWidth: 560, padding: 14, borderRadius: radius.lg, backgroundColor: colors.overlayPanel },
  bar: { position: 'absolute', left: 24, right: 24, bottom: 20, borderRadius: radius.lg, backgroundColor: colors.overlayPanel, padding: 14, gap: 3 },
  track: { flex: 1, height: 5, borderRadius: 3, backgroundColor: colors.hover, overflow: 'hidden' },
  fill: { height: 5, backgroundColor: colors.accent },
  optBar: { position: 'absolute', left: 24, right: 24, bottom: 20, height: 50, borderRadius: radius.lg, backgroundColor: colors.overlayPanel, justifyContent: 'center' },
  next: { position: 'absolute', right: 24, bottom: 24, width: 360, padding: 14, gap: 2, borderRadius: radius.lg, backgroundColor: colors.overlayPanel },
  badge: { paddingHorizontal: 7, paddingVertical: 1, borderRadius: 5, borderWidth: 1, borderColor: colors.textTertiary },
  optRow: { alignItems: 'center', gap: 8, paddingHorizontal: 10 },
  chip: { height: 34, paddingHorizontal: 14, borderRadius: radius.pill, backgroundColor: colors.raised, justifyContent: 'center' },
  on: { backgroundColor: colors.raised },
  focus: { backgroundColor: colors.accent },
});
