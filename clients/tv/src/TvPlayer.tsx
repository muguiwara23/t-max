// Reproductor de T-Max TV con los atajos del control:
//  OK = lista de canales · Izquierda = lista, otra vez = grupos · Derecha = info del programa
//  Mantener OK / Menú = menú rápido · Arriba/Abajo y CH± = cambiar canal · Números = ir al canal
//  Atrás = cerrar lo abierto; sin nada abierto muestra la lista; con la lista abierta, salir.
import * as IntentLauncher from 'expo-intent-launcher';
import { useKeepAwake } from 'expo-keep-awake';
import { useEffect, useRef, useState } from 'react';
import { BackHandler, FlatList, Pressable, StyleSheet, useTVEventHandler, View } from 'react-native';

import { hhmm, type ProgrammeRow } from '@shared/data/mapping';
import { resolvePlayback } from '@shared/data/playback';
import { channelsIn, listGroups, markWatched, programmesFor, toggleFavorite, type ChannelItem, type GroupItem } from '@shared/data/queries';
import { colors, radius } from '@shared/theme';
import { T } from '@shared/ui/kit';

import { TmaxTv } from '../modules/tmax-tv';
import TvVideo, { type Track, type TvVideoHandle, type TvVideoStatus } from './TvVideo';
import { BUFFER_LABEL, ENGINE_LABEL, cycle, loadTvPrefs, onTvPrefs, setTvPref, sortChannels, type TvPrefs } from './tvPrefs';

type Layer = 'none' | 'info' | 'list' | 'groups' | 'menu' | 'tracks' | 'details';

export default function TvPlayer({ list, startIndex, onClose }: { list: ChannelItem[]; startIndex: number; onClose: (last: ChannelItem) => void }) {
  useKeepAwake();
  const [playList, setPlayList] = useState(list);
  const [index, setIndex] = useState(startIndex);
  const [layer, setLayer] = useState<Layer>('info');
  const [prefs, setPrefs] = useState<TvPrefs | null>(null);
  const [status, setStatus] = useState<TvVideoStatus | null>(null);
  const [progs, setProgs] = useState<ProgrammeRow[]>([]);
  const [listChannels, setListChannels] = useState(list);
  const [listProgs, setListProgs] = useState<Map<string, ProgrammeRow[]>>(new Map());
  const [groups, setGroups] = useState<GroupItem[]>([]);
  const [tracks, setTracks] = useState<{ kind: 'audio' | 'subs'; items: Track[] } | null>(null);
  const [favs, setFavs] = useState<Record<string, boolean>>({});
  const [num, setNum] = useState('');
  const [now, setNow] = useState(Date.now());
  const [toast, setToast] = useState<string | null>(null);
  const video = useRef<TvVideoHandle>(null);
  const infoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const numTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const okDown = useRef<{ at: number; long: boolean; timer: ReturnType<typeof setTimeout> | null } | null>(null);
  const channel = playList[index]!;
  const layerRef = useRef(layer);
  layerRef.current = layer;

  const isFav = (c: ChannelItem) => favs[c.key] ?? c.favorite;

  useEffect(() => {
    loadTvPrefs().then(setPrefs).catch(() => {});
    const off = onTvPrefs(setPrefs);
    const t = setInterval(() => setNow(Date.now()), 30000);
    return () => {
      off();
      clearInterval(t);
    };
  }, []);

  const showInfo = () => {
    setLayer('info');
    if (infoTimer.current) clearTimeout(infoTimer.current);
    infoTimer.current = setTimeout(() => setLayer((l) => (l === 'info' ? 'none' : l)), 5000);
  };
  const flash = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((t) => (t === msg ? null : t)), 2500);
  };

  useEffect(() => {
    showInfo();
    markWatched(channel.key).catch(() => {});
    const t = Date.now();
    programmesFor([channel], t - 4 * 3600000, t + 8 * 3600000).then((m) => setProgs(m.get(channel.key) ?? [])).catch(() => setProgs([]));
  }, [channel.key]); // eslint-disable-line react-hooks/exhaustive-deps

  // Lo que pasa ahora en cada canal de la lista abierta.
  useEffect(() => {
    if (layer !== 'list' && layer !== 'groups') return;
    const t = Date.now();
    programmesFor(listChannels.slice(0, 1500), t - 4 * 3600000, t + 3600000).then(setListProgs).catch(() => {});
  }, [layer === 'list' || layer === 'groups', listChannels]); // eslint-disable-line react-hooks/exhaustive-deps

  const zap = (d: number) => {
    setIndex((i) => (i + d + playList.length) % playList.length);
  };

  const playFrom = (chs: ChannelItem[], i: number) => {
    setPlayList(chs);
    setIndex(i);
    setLayer('info');
    showInfo();
  };

  const openList = () => {
    setListChannels(playList);
    setLayer('list');
  };

  const openGroups = () => {
    setLayer('groups');
    if (!groups.length) {
      listGroups(null)
        .then((g) => setGroups([...g.pinned, g.all, ...g.sections.flatMap((s) => s.groups)].filter((x) => x.count > 0 || x.special)))
        .catch(() => {});
    }
  };

  const pickGroup = async (g: GroupItem) => {
    const chs = sortChannels(await channelsIn(g.id, null).catch(() => []), prefs?.sort ?? 'list');
    setListChannels(chs);
    setLayer('list');
  };

  const openTracks = async (kind: 'audio' | 'subs') => {
    const t = await video.current?.tracks().catch(() => null);
    setTracks({ kind, items: t ? (kind === 'audio' ? t.audio : t.subs) : [] });
    setLayer('tracks');
  };

  const toggleFav = async () => {
    const v = !isFav(channel);
    setFavs((f) => ({ ...f, [channel.key]: v }));
    await toggleFavorite(channel.key, v).catch(() => {});
    flash(v ? 'Agregado a Favoritos' : 'Quitado de Favoritos');
  };

  const external = async () => {
    try {
      const t = video.current?.target() ?? (await resolvePlayback(channel));
      await IntentLauncher.startActivityAsync('android.intent.action.VIEW', { data: t.url, type: 'video/*' });
    } catch {
      flash('No hay un reproductor externo instalado que abra este canal.');
    }
  };

  // ---- números del control ----
  useEffect(() => {
    const sub = TmaxTv?.addListener('onDigit', ({ digit }) => {
      setNum((n) => (n + String(digit)).slice(-4));
      if (numTimer.current) clearTimeout(numTimer.current);
      numTimer.current = setTimeout(() => {
        setNum((n) => {
          if (n) {
            const i = playList.findIndex((c) => String(c.number ?? '') === n);
            if (i >= 0) setIndex(i);
            else flash(`No hay canal ${n} en esta lista`);
          }
          return '';
        });
      }, 1500);
    });
    return () => sub?.remove();
  }, [playList]);

  // ---- Atrás ----
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      const l = layerRef.current;
      if (l === 'none' || l === 'info') openList();
      else if (l === 'list') onClose({ ...channel, favorite: isFav(channel) });
      else if (l === 'groups') setLayer('list');
      else if (l === 'tracks') setLayer('menu');
      else setLayer('none');
      return true;
    });
    return () => sub.remove();
  }); // se vuelve a registrar en cada render para ver el estado actual

  // ---- control remoto ----
  useTVEventHandler((e) => {
    const action = (e as { eventKeyAction?: number }).eventKeyAction ?? -1;
    const type = e.eventType;
    const l = layerRef.current;
    const free = l === 'none' || l === 'info';

    if (type === 'select') {
      if (!free) return; // en listas y menús, OK lo maneja el elemento enfocado
      if (action === 0 || action === -1) {
        if (!okDown.current) {
          const st = { at: Date.now(), long: false, timer: null as ReturnType<typeof setTimeout> | null };
          st.timer = setTimeout(() => {
            st.long = true;
            setLayer('menu');
          }, 650);
          okDown.current = st;
        }
        if (action === -1) {
          // sin información de soltar: tomarlo como pulsación corta
          if (okDown.current?.timer) clearTimeout(okDown.current.timer);
          okDown.current = null;
          openList();
        }
      } else if (action === 1 && okDown.current) {
        if (okDown.current.timer) clearTimeout(okDown.current.timer);
        if (!okDown.current.long) openList();
        okDown.current = null;
      }
      return;
    }
    if (action === 1) return; // del resto solo nos importa al presionar

    if (type === 'menu' || type === 'longSelect') {
      setLayer('menu');
    } else if (type === 'playPause' || type === 'play' || type === 'pause') {
      video.current?.togglePause();
    } else if (type === 'channelUp' || type === 'next') {
      zap(-1);
    } else if (type === 'channelDown' || type === 'previous') {
      zap(1);
    } else if (free) {
      if (type === 'up') zap(-1);
      else if (type === 'down') zap(1);
      else if (type === 'left') openList();
      else if (type === 'right') setLayer('details');
      else if (type === 'info') showInfo();
    } else if (l === 'list' && type === 'left') {
      openGroups();
    } else if (l === 'groups' && type === 'right') {
      setLayer('list');
    } else if (l === 'details' && type === 'left') {
      setLayer('none');
    }
  });

  const cur = progs.find((p) => p.start <= now && p.end > now);
  const next = progs.filter((p) => p.start >= (cur?.end ?? now)).slice(0, 3);
  const pct = cur ? Math.min(100, Math.max(0, ((now - cur.start) / (cur.end - cur.start)) * 100)) : 0;
  const nowOf = (key: string) => (listProgs.get(key) ?? []).find((p) => p.start <= now && p.end > now);
  const listIdx = listChannels.findIndex((c) => c.key === channel.key);

  const menu: { label: string; run: () => void }[] = prefs
    ? [
        { label: isFav(channel) ? '★ Quitar de Favoritos' : '☆ Agregar a Favoritos', run: () => void toggleFav().then(() => setLayer('none')) },
        { label: 'Audio', run: () => void openTracks('audio') },
        { label: 'Subtítulos', run: () => void openTracks('subs') },
        { label: `Motor: ${ENGINE_LABEL[prefs.engine]}`, run: () => void setTvPref('engine', cycle(['auto', 'exo', 'mpv'] as const, prefs.engine)) },
        { label: `Buffer: ${BUFFER_LABEL[prefs.buffer]}`, run: () => void setTvPref('buffer', cycle(['none', 'low', 'mid', 'high'] as const, prefs.buffer)) },
        { label: 'Abrir en reproductor externo', run: () => void external() },
        { label: 'Información del programa y del video', run: () => setLayer('details') },
      ]
    : [];

  return (
    <View style={StyleSheet.absoluteFill}>
      {prefs && (
        <TvVideo ref={video} channel={channel} engine={prefs.engine} buffer={prefs.buffer} style={StyleSheet.absoluteFill}
          onStatus={(s) => setStatus(s)} />
      )}

      {status && (status.state === 'loading' || status.state === 'error') && (
        <View style={styles.center} pointerEvents="none">
          <View style={styles.msg}>
            <T weight="bold" style={{ textAlign: 'center' }}>{status.message ?? `${channel.name} · conectando…`}</T>
            {status.state === 'error' ? <T kind="label" color={colors.textSecondary} style={{ textAlign: 'center', marginTop: 6 }}>Mantén OK para cambiar de motor o abrir en un reproductor externo.</T> : null}
          </View>
        </View>
      )}

      {num ? <View style={styles.num} pointerEvents="none"><T kind="display" weight="bold">{num}</T></View> : null}
      {toast ? <View style={styles.toast} pointerEvents="none"><T weight="bold">{toast}</T></View> : null}

      {(layer === 'info' || layer === 'details') && (
        <View style={styles.bottom} pointerEvents="none">
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <T kind="title" weight="bold" style={{ flex: 1 }} lines={1}>{channel.number ?? ''} · {channel.name}{isFav(channel) ? '  ★' : ''}</T>
            <View style={styles.live}><View style={styles.dot} /><T kind="caption" weight="bold">EN VIVO</T></View>
            <T kind="title" weight="semibold">{hhmm(now)}</T>
          </View>
          {cur ? (
            <>
              <T kind="label" color={colors.textSecondary}>AHORA · {hhmm(cur.start)} – {hhmm(cur.end)}</T>
              <T kind="title" weight="bold" lines={1}>{cur.title}</T>
              <View style={styles.bar}><View style={[styles.barFill, { width: `${pct}%` }]} /></View>
            </>
          ) : (
            <T color={colors.textSecondary}>Sin información de guía</T>
          )}
          {next[0] ? <T kind="label" color={colors.textSecondary} lines={1}>Después · {hhmm(next[0].start)}  {next[0].title}</T> : null}
          <T kind="caption" color={colors.textTertiary}>{status?.info ?? ''}   ·   OK = canales · Mantener OK = menú · ← grupos · → info</T>
        </View>
      )}

      {layer === 'details' && (
        <View style={styles.right}>
          <T kind="label" color={colors.textSecondary}>{channel.number ?? ''} · {channel.name}</T>
          {cur ? (
            <>
              <T kind="caption" weight="bold" color={colors.accent}>AHORA · {hhmm(cur.start)} – {hhmm(cur.end)}</T>
              <T kind="title" weight="bold">{cur.title}</T>
              {cur.description ? <T kind="label" color={colors.textSecondary} lines={8}>{cur.description}</T> : null}
            </>
          ) : (
            <T color={colors.textSecondary}>Sin información de guía.</T>
          )}
          {next.map((p) => (
            <T key={p.start} kind="label" lines={1}>{hhmm(p.start)}  {p.title}</T>
          ))}
          <View style={{ height: 1, backgroundColor: colors.hover, marginVertical: 8 }} />
          <T kind="caption" color={colors.textSecondary}>{status?.info ?? 'Cargando datos del video…'}</T>
          {prefs ? <T kind="caption" color={colors.textSecondary}>Motor: {ENGINE_LABEL[prefs.engine]} · Buffer: {BUFFER_LABEL[prefs.buffer]}</T> : null}
          <T kind="caption" color={colors.textTertiary} style={{ marginTop: 'auto' }}>← o Atrás = cerrar</T>
        </View>
      )}

      {(layer === 'list' || layer === 'groups') && (
        <View style={styles.side}>
          {layer === 'groups' && (
            <View style={[styles.col, { width: 260 }]}>
              <T kind="label" weight="bold" color={colors.textSecondary} style={styles.colHead}>GRUPOS</T>
              <FlatList
                data={groups}
                keyExtractor={(g) => g.id}
                renderItem={({ item, index: i }) => (
                  <Pressable hasTVPreferredFocus={i === 0} onPress={() => void pickGroup(item)} style={({ focused }) => [styles.row, focused && styles.rowFocus]}>
                    {({ focused }) => (
                      <>
                        <T weight="semibold" lines={1} style={{ flex: 1 }} color={focused ? colors.onAccent : colors.text}>{item.name}</T>
                        <T kind="caption" color={focused ? colors.onAccent : colors.textTertiary}>{item.count}</T>
                      </>
                    )}
                  </Pressable>
                )}
              />
            </View>
          )}
          <View style={[styles.col, { width: 420 }]}>
            <T kind="label" weight="bold" color={colors.textSecondary} style={styles.colHead}>CANALES · ← grupos</T>
            <FlatList
              data={listChannels}
              keyExtractor={(c) => c.key}
              initialScrollIndex={listIdx > 3 ? listIdx - 3 : undefined}
              getItemLayout={(_d, i) => ({ length: 60, offset: 60 * i, index: i })}
              extraData={listProgs}
              renderItem={({ item, index: i }) => {
                const p = nowOf(item.key);
                const on = item.key === channel.key;
                return (
                  <Pressable focusable={layer === 'list'} hasTVPreferredFocus={layer === 'list' && (listIdx >= 0 ? i === listIdx : i === 0)}
                    onPress={() => playFrom(listChannels, i)} style={({ focused }) => [styles.chRow, focused && styles.rowFocus]}>
                    {({ focused }) => (
                      <>
                        <T kind="label" color={focused ? colors.onAccent : colors.textSecondary} style={{ width: 44, textAlign: 'right' }}>{item.number ?? ''}</T>
                        <View style={{ flex: 1 }}>
                          <T weight="bold" lines={1} color={focused ? colors.onAccent : on ? colors.accent : colors.text}>{item.name}</T>
                          <T kind="caption" lines={1} color={focused ? colors.onAccent : colors.textSecondary}>{p ? `${hhmm(p.start)} · ${p.title}` : 'Sin guía'}</T>
                        </View>
                      </>
                    )}
                  </Pressable>
                );
              }}
            />
          </View>
        </View>
      )}

      {layer === 'menu' && (
        <View style={styles.menu}>
          <T kind="title" weight="bold" style={{ marginBottom: 8 }}>{channel.name}</T>
          {menu.map((m, i) => (
            <Pressable key={m.label} hasTVPreferredFocus={i === 0} onPress={m.run} style={({ focused }) => [styles.row, focused && styles.rowFocus]}>
              {({ focused }) => <T weight="semibold" color={focused ? colors.onAccent : colors.text}>{m.label}</T>}
            </Pressable>
          ))}
        </View>
      )}

      {layer === 'tracks' && tracks && (
        <View style={styles.menu}>
          <T kind="title" weight="bold" style={{ marginBottom: 8 }}>{tracks.kind === 'audio' ? 'Audio' : 'Subtítulos'}</T>
          {tracks.kind === 'subs' && (
            <Pressable hasTVPreferredFocus onPress={() => { video.current?.setSub(null); setLayer('none'); }} style={({ focused }) => [styles.row, focused && styles.rowFocus]}>
              {({ focused }) => <T weight="semibold" color={focused ? colors.onAccent : colors.text}>Sin subtítulos</T>}
            </Pressable>
          )}
          {tracks.items.map((t, i) => (
            <Pressable key={t.id} hasTVPreferredFocus={tracks.kind === 'audio' && i === 0}
              onPress={() => { if (tracks.kind === 'audio') video.current?.setAudio(t.id); else video.current?.setSub(t.id); setLayer('none'); }}
              style={({ focused }) => [styles.row, focused && styles.rowFocus]}>
              {({ focused }) => <T weight="semibold" color={focused ? colors.onAccent : t.selected ? colors.accent : colors.text}>{t.label}{t.selected ? '  ✓' : ''}</T>}
            </Pressable>
          ))}
          {tracks.items.length === 0 && <T color={colors.textSecondary}>Este canal no tiene {tracks.kind === 'audio' ? 'otras pistas de audio' : 'subtítulos'}.</T>}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  center: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  msg: { maxWidth: 640, padding: 20, borderRadius: radius.xl, backgroundColor: colors.overlayPanel },
  num: { position: 'absolute', top: 32, right: 40, paddingHorizontal: 24, paddingVertical: 8, borderRadius: radius.lg, backgroundColor: colors.overlayPanel },
  toast: { position: 'absolute', top: 32, alignSelf: 'center', paddingHorizontal: 20, paddingVertical: 10, borderRadius: radius.pill, backgroundColor: colors.overlayPanel },
  bottom: { position: 'absolute', left: 32, right: 32, bottom: 28, borderRadius: radius.xl, backgroundColor: colors.overlayPanel, padding: 20, gap: 6 },
  right: { position: 'absolute', right: 32, top: 32, bottom: 200, width: 380, borderRadius: radius.xl, backgroundColor: colors.overlayPanel, padding: 20, gap: 6 },
  side: { position: 'absolute', left: 24, top: 24, bottom: 24, flexDirection: 'row', gap: 12 },
  col: { borderRadius: radius.xl, backgroundColor: colors.overlayPanel, padding: 10 },
  colHead: { marginLeft: 10, marginBottom: 6 },
  row: { height: 46, borderRadius: radius.md, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 2 },
  chRow: { height: 58, borderRadius: radius.md, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 2 },
  rowFocus: { backgroundColor: colors.accent },
  menu: { position: 'absolute', right: 32, top: 32, width: 420, borderRadius: radius.xl, backgroundColor: colors.overlayPanel, padding: 18, gap: 2 },
  live: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, height: 28, borderRadius: radius.pill, backgroundColor: '#FF5A4E33' },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.live },
  bar: { height: 5, borderRadius: 3, backgroundColor: colors.hover, overflow: 'hidden' },
  barFill: { height: 5, backgroundColor: colors.accent },
});
