// TV en vivo de T-Max TV: guía con vista previa y reproductor a pantalla completa en una sola pantalla.
//
// Disposición (casi todo a la izquierda, como las apps de TV conocidas; diseño y código propios de T-Max):
//  barra de íconos · listas y grupos (cada fuente por separado, se abre y se cierra) · vista previa + programa
//  arriba y guía por horas abajo. Los menús y paneles salen del lado izquierdo.
//
// Control remoto:
//  Guía: OK en un canal = se ve en la vista previa; OK otra vez = pantalla completa.
//        Mantener OK o Menú = menú del canal. CH± = cambiar el canal de la vista previa. Atrás dos veces = salir.
//  Pantalla completa (el mismo video crece, no se vuelve a cargar):
//   - OK (o Menú) = información del programa y ajustes del canal
//   - ← = lista de canales, ← otra vez = grupos · → = detalle del programa y del video
//   - ↑/↓ y CH± = cambiar canal · números = ir al canal
//   - Atrás = cerrar lo abierto; sin nada abierto, vuelve a la guía y el video sigue en la vista previa.
import * as IntentLauncher from 'expo-intent-launcher';
import { useKeepAwake } from 'expo-keep-awake';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BackHandler, Dimensions, FlatList, Image, Pressable, StyleSheet, TextInput, View } from 'react-native';

import { getSetting, setSetting } from '@shared/data/db';
import { hhmm, type ProgrammeRow } from '@shared/data/mapping';
import { resolvePlayback, type PlaybackTarget } from '@shared/data/playback';
import { addReminder, reminderId, reminderKeys, removeReminder } from '@shared/data/reminders';
import { FAVORITES, RECENTS, channelsIn, listGroups, markWatched, programmesFor, renameChannel, renameGroup, saveChannelOrder, saveManualOrder, setChannelHidden, setGroupHidden, setGroupSortMode, toggleFavorite, type ChannelItem, type GroupItem, type SourceSection } from '@shared/data/queries';
import { listSources, type Source } from '@shared/data/sources';
import { colors, radius } from '@shared/theme';
import Icon from '@shared/ui/Icon';
import { T } from '@shared/ui/kit';

import { TmaxTv } from '../modules/tmax-tv';
import { canCatchup, catchupTarget } from './catchup';
import { cachedStalkerEpg, stalkerArchive, stalkerEpg } from './stalkerEpg';
import { lastKey, makeHold, setCapture, useBackHold, useRemote, type RemoteEvent } from './remote';
import { TV } from './tvTheme';
import { CtlButton, Fade, Sheet, SheetList, SheetRow } from './PlayerUi';
import { FocusTrap, TrapV, TvRail, useFirstFocus, type Nav } from './ui';
import TvVideo, { type Track, type TvVideoHandle, type TvVideoStatus } from './TvVideo';
import { markTime } from '@shared/data/diag';
import { isLocked, onLocks, parentalPin, setLocked, visibleChannels, visibleGroups } from './parental';
import { cancelRecAt, recDir, listRecs, onRecs, recKeys, recordNow, recordingNow, recSupported, scheduleRec, stopRec } from './tvRec';
import { FITS, FIT_LABEL, cycleFit, fitFor, loadFits, setFit } from './fit';
import { DECODE_LABEL, chanPref, cycleOpt, engineFor, learnEngine, loadChannelPrefs, onChannelPrefs, setChanPref } from './channelPrefs';
import { PHONE_PORT } from './phone';
import { saveFavoriteOrder } from './favorites';
import { groupSort, loadGroupSorts, setGroupSort } from './groupSort';
import { cycleSleep, onSleep, sleepLabel } from './sleep';
import { BUFFER_LABEL, ENGINE_LABEL, ENGINE_SHORT, cycle, loadTvPrefs, onTvPrefs, setTvPref, sortChannels, type TvPrefs, SORT_LABEL } from './tvPrefs';

type Layer = 'none' | 'info' | 'list' | 'groups' | 'details' | 'menu';
interface Playing { list: ChannelItem[]; index: number; groupId: string | null }
type GroupEntry =
  | { kind: 'group'; g: GroupItem; indent: boolean }
  | { kind: 'source'; id: string; name: string; open: boolean };

const MIN = 60000;
const HALF = 30 * MIN;
const ROW_LAYOUT = (_d: unknown, i: number) => ({ length: TV.rowH, offset: TV.rowH * i, index: i });
const LIST_LAYOUT = (_d: unknown, i: number) => ({ length: 44, offset: 44 * i, index: i });
// Grupos en pantalla completa: filas de altura fija para poder abrir la lista ya colocada en el grupo.
const SIDE_ROW = 40;
const SIDE_LAYOUT = (_d: unknown, i: number) => ({ length: SIDE_ROW, offset: SIDE_ROW * i, index: i });
const chKey = (c: ChannelItem) => c.key;
const VIEWABILITY = { itemVisiblePercentThreshold: 50, minimumViewTime: 400 };

// ---------- fila de la guía (memorizada: solo se vuelve a dibujar si cambian sus datos) ----------
const GuideRow = memo(function GuideRow(p: {
  item: ChannelItem; index: number; ps: ProgrammeRow[] | undefined; on: boolean; fav: boolean; preferred: boolean;
  now: number; winStart: number; lineW: number;
  onFocusRow: (c: ChannelItem) => void; onPressRow: (c: ChannelItem, i: number) => void;
  /** Número que se muestra (el de la lista o 1, 2, 3… en el grupo). */
  num: string;
  /** Solo la fila "de regreso": al volver a la guía desde los grupos, la selección cae aquí. */
  anchor?: (node: unknown) => void;
  /** Recorriendo la programación (→): hora del programa elegido en esta fila. */
  sel?: number | null;
}) {
  const { item, ps, on, now, winStart, lineW } = p;
  return (
    <Pressable
      ref={p.anchor as never}
      hasTVPreferredFocus={p.preferred}
      onFocus={() => p.onFocusRow(item)}
      // Con el módulo nativo, OK / mantener OK en un canal se manejan en useRemote.
      onPress={() => { if (!TmaxTv) p.onPressRow(item, p.index); }}
      style={styles.gridRow}>
      {({ focused: f }) => (
        <>
          <View style={[styles.chCell, f && styles.focus, !f && on && styles.on]}>
            <T kind="caption" color={f ? colors.onAccent : colors.textSecondary} style={{ width: 28, textAlign: 'right' }}>{p.num}</T>
            {item.logo ? <Image source={{ uri: item.logo }} style={styles.logo} resizeMode="contain" /> : <View style={styles.logo} />}
            <T kind="label" weight="semibold" lines={1} style={{ flex: 1 }} color={f ? colors.onAccent : on ? colors.accent : colors.text}>{p.fav ? '★ ' : ''}{item.name}</T>
          </View>
          <View style={{ width: lineW, overflow: 'hidden' }}>
            {!ps || ps.length === 0 ? (
              <View style={[styles.cell, { left: 0, width: lineW - 4 }, f && p.sel == null && styles.cellFocus]}>
                <T kind="caption" color={colors.textTertiary} lines={1}>Sin información</T>
              </View>
            ) : (
              ps.map((x) => {
                const l = Math.max(0, ((x.start - winStart) / MIN) * TV.pxPerMin);
                const r = Math.min(lineW, ((x.end - winStart) / MIN) * TV.pxPerMin);
                if (r - l < 6) return null;
                const live = x.start <= now && x.end > now;
                const picked = p.sel != null ? f && x.start <= p.sel && x.end > p.sel : f && live;
                return (
                  <View key={x.start} style={[styles.cell, { left: l, width: r - l - 3 }, live && styles.cellLive, picked && styles.cellFocus]}>
                    <T kind="caption" weight={live || picked ? 'semibold' : 'medium'} lines={1} color={live || picked ? colors.text : colors.textSecondary}>{x.title}</T>
                  </View>
                );
              })
            )}
          </View>
        </>
      )}
    </Pressable>
  );
});

export default function TvLive({ extVersion, nav, phone, busy, watch, onWatched }: {
  watch: ChannelItem | null;
  onWatched: () => void;
  extVersion: number;
  nav: Nav;
  phone: { ok: boolean; ip: string; pin: string };
  busy: string | null;
}) {
  useKeepAwake();
  const { width: W, height: H } = Dimensions.get('window');
  const rightW = W - TV.pad * 2 - TV.railW - TV.groupsW - TV.gap * 2;
  const lineW = rightW - TV.chanW;

  const [version, setVersion] = useState(0);
  const [sources, setSources] = useState<Source[] | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const [pinned, setPinned] = useState<GroupItem[]>([]);
  const [sections, setSections] = useState<SourceSection[]>([]);
  const [openSrc, setOpenSrc] = useState<Record<string, boolean>>({});
  const [group, setGroup] = useState<GroupItem | null>(null);
  const [channels, setChannels] = useState<ChannelItem[]>([]);
  const [sortV, setSortV] = useState(0); // cambia al elegir el orden de un grupo
  const [progs, setProgs] = useState<Map<string, ProgrammeRow[]>>(new Map());
  // Guía corta pedida al portal para canales Stalker sin guía XMLTV (se llena al ir viéndolos).
  const [extra, setExtra] = useState<Map<string, ProgrammeRow[]>>(new Map());
  const [focused, setFocused] = useState<ChannelItem | null>(null);
  const [focusKey, setFocusKey] = useState<string | null>(null);
  // La guía solo "jala" la selección hacia un canal cuando lo pedimos (al abrir, al salir de pantalla
  // completa, al dar OK en un grupo…). Después se desarma: así, si la lista se vuelve a dibujar mientras
  // estás en los íconos o en los grupos, la selección ya no salta sola a la guía.
  const [armed, setArmed] = useState(true);
  // Solo audio: la imagen se tapa (pantalla negra) y sigue el sonido.
  const [audioOnly, setAudioOnly] = useState(false);
  // Menú de pantalla completa por páginas: principal · Imagen · Ajustes del canal · Más.
  // Controles de pantalla completa: panel abierto a la derecha (Audio y subtítulos · Más).
  const [sheet, setSheet] = useState<'image' | 'more' | null>(null);
  // Pausa en vivo: al pausar se graba lo que llega y se ve desde el archivo (servido por la propia TV).
  const [badges, setBadges] = useState<string[]>([]);
  const [ts, setTs] = useState<{ id: string; file: string; start: number; behind: number; pausedAt: number | null; from: number } | null>(null);
  const [livePaused, setLivePaused] = useState(false);
  // Foco inicial de un solo uso en las listas de pantalla completa y en Programación (ver useFirstFocus).
  const sideFocus = useFirstFocus();
  // Listas circulares: a qué fila saltar y en cuál está la selección.
  const [sideAim, setSideAim] = useState<number | null>(null);
  const sideIdx = useRef(-1);
  const sideList = useRef<FlatList<never>>(null);
  const [groupAim, setGroupAim] = useState<string | null>(null);
  const groupsList = useRef<FlatList<GroupEntry>>(null);
  // Navegación por niveles: íconos → (→) grupos → (→) canales; ← regresa al nivel anterior y la selección
  // cae en el grupo / canal donde estabas (no en el más cercano), así nada cambia solo.
  const [rowNode, setRowNode] = useState<unknown>(null);
  const [groupNode, setGroupNode] = useState<unknown>(null);
  const groupFocus = useRef<GroupItem | null>(null);
  const groupRef = useRef<GroupItem | null>(null);
  // Grupo al que se pidió entrar (OK o →): la selección se mueve al primer canal cuando sus canales ya están.
  const pendingEnter = useRef<string | null>(null);
  groupRef.current = group;
  const channelsRef = useRef<ChannelItem[]>([]);
  channelsRef.current = channels;
  const progFocus = useFirstFocus();
  const aimRow = (key: string | null) => {
    setFocusKey(key);
    // Se desarma y se vuelve a armar en el siguiente cuadro: así la fila recibe el "pedido de foco" aunque
    // ya estuviera marcada como la preferida.
    setArmed(false);
    requestAnimationFrame(() => setArmed(true));
  };
  const [now, setNow] = useState(Date.now());
  const [prefs, setPrefs] = useState<TvPrefs | null>(null);
  /** Número que se ve: 1, 2, 3… dentro del grupo o el que trae la lista (Ajustes). */
  const numOf = (c: ChannelItem, i: number) => (prefs?.numbering === 'list' ? String(c.number ?? '') : String(i + 1));
  /** Orden de los canales de un grupo: Favoritos y Recientes tienen el suyo; los demás, el de Ajustes. */
  const ordered = (groupId: string | null | undefined, list: ChannelItem[]) =>
    groupId === FAVORITES || groupId === RECENTS ? list : sortChannels(list, groupSort(groupId) ?? prefs?.sort ?? 'list');

  const [playing, setPlaying] = useState<Playing | null>(null);
  const [full, setFull] = useState(false);
  const [layer, setLayer] = useState<Layer>('none');
  const [guideMenu, setGuideMenu] = useState<ChannelItem | null>(null);
  const [groupMenu, setGroupMenu] = useState<GroupItem | null>(null);
  // Modo "Mover": el canal o grupo elegido se lleva con ↑ ↓ y se suelta con OK (o Atrás).
  type Moving = { kind: 'channel'; key: string; name: string } | { kind: 'group'; id: string; name: string };
  const [moving, setMoving] = useState<Moving | null>(null);
  const movingRef = useRef<Moving | null>(null);
  movingRef.current = moving;
  // Renombrar un canal o un grupo (nombre propio; se conserva al actualizar la lista).
  const [renaming, setRenaming] = useState<{ kind: 'channel'; c: ChannelItem } | { kind: 'group'; g: GroupItem } | null>(null);
  const [newName, setNewName] = useState('');
  // Programación de un canal (→ en la guía): pasados (si el canal los guarda), ahora y lo que sigue.
  const [progCh, setProgCh] = useState<ChannelItem | null>(null);
  const [progList, setProgList] = useState<ProgrammeRow[] | null>(null);
  const [remKeys, setRemKeys] = useState<Set<string>>(new Set());
  // Grabaciones: programas ya programados (canal@inicio) y canales que se graban ahora.
  const [recSet, setRecSet] = useState<Set<string>>(new Set());
  const [recLive, setRecLive] = useState<Set<string>>(new Set());
  useEffect(() => {
    const load = () => {
      void recKeys().then(setRecSet).catch(() => {});
      void recordingNow().then(setRecLive).catch(() => {});
    };
    load();
    return onRecs(load);
  }, []);
  const [catchup, setCatchup] = useState<{ key: string; p: ProgrammeRow; target: PlaybackTarget } | null>(null);
  const [status, setStatus] = useState<TvVideoStatus | null>(null);
  const [exoErr, setExoErr] = useState<string | null>(null);
  const [tech, setTech] = useState<string | null>(null);
  const [curProgs, setCurProgs] = useState<ProgrammeRow[]>([]);
  const [listChannels, setListChannels] = useState<ChannelItem[]>([]);
  const [listGroupId, setListGroupId] = useState<string | null>(null);
  const [listProgs, setListProgs] = useState<Map<string, ProgrammeRow[]>>(new Map());
  const [avTracks, setAvTracks] = useState<{ audio: Track[]; subs: Track[] } | null>(null);
  const [favs, setFavs] = useState<Record<string, boolean>>({});
  const [num, setNum] = useState('');
  const [toast, setToast] = useState<string | null>(null);

  const video = useRef<TvVideoHandle>(null);
  const grid = useRef<FlatList<ChannelItem>>(null);
  const groupTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const infoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const numTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const backAt = useRef(0);
  // Dónde está la selección en la guía: un canal, un grupo (se puede ocultar/mover) u otra cosa.
  const onRow = useRef(false);
  const onGroup = useRef<GroupItem | null>(null);
  const prevIndex = useRef<number | null>(null);
  const restored = useRef(false);
  const last = useRef<{ groupId: string | null; key: string } | null>(null);

  const channel = playing ? playing.list[playing.index] ?? null : null;
  const isFav = (c: ChannelItem) => favs[c.key] ?? c.favorite;
  const allGroups = useMemo(() => [...pinned, ...sections.flatMap((s) => s.groups)], [pinned, sections]);

  // ---------- qué teclas son solo de la app ----------
  //  pantalla completa sin listas ni menús: flechas y OK · guía con un canal seleccionado: solo OK
  //  (para distinguir OK de "mantener OK") · lo demás (íconos, grupos, listas, menús): las maneja Android.
  // Recorrer la programación en la guía: → avanza de programa en la fila (toda la guía se desplaza en el
  // tiempo; los nombres de canal se quedan fijos), ← regresa y, pasando el programa actual, vuelve al canal.
  const [cursorT, setCursorT] = useState<number | null>(null);
  const [winShift, setWinShift] = useState(0);
  const cursorRef = useRef<number | null>(null);
  const st = useRef({ full, layer, guideMenu, groupMenu, progCh, moving, renaming });
  st.current = { full, layer, guideMenu, groupMenu, progCh, moving, renaming };
  const applyCapture = useCallback(() => {
    const s = st.current;
    if (s.moving) setCapture('all');
    else if (s.renaming) setCapture('none');
    else if (s.full) setCapture(!s.progCh && (s.layer === 'none' || s.layer === 'info' || s.layer === 'details') ? 'all' : 'none');
    else if ((onRow.current || onGroup.current) && !s.guideMenu && !s.groupMenu && !s.progCh) setCapture(onRow.current && cursorRef.current !== null ? 'selectH' : 'select');
    else setCapture('none');
  }, []);
  useEffect(applyCapture, [full, layer, guideMenu, groupMenu, progCh, moving, renaming, applyCapture]);
  useEffect(() => {
    cursorRef.current = cursorT;
    applyCapture();
  }, [cursorT, applyCapture]);
  // Al ir a pantalla completa o cambiar de grupo, la guía vuelve a la hora actual.
  useEffect(() => {
    setCursorT(null);
    setWinShift(0);
  }, [full, group?.id]);
  useEffect(() => {
    sideFocus.arm();
    setSideAim(null);
    sideIdx.current = -1;
  }, [layer]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => progFocus.arm(), [progCh?.key, progList]); // eslint-disable-line react-hooks/exhaustive-deps
  // Al cerrar un menú de la guía, la selección vuelve al canal (si no, Android la deja en cualquier lado,
  // por ejemplo en los íconos, y OK haría algo que no se ve).
  const menuOpen = !!(guideMenu || groupMenu || progCh || renaming);
  const wasOpen = useRef(false);
  useEffect(() => {
    if (wasOpen.current && !menuOpen && !full) {
      onRow.current = true;
      onGroup.current = null;
      if (focused) setFocusKey(focused.key);
      setArmed(true);
      applyCapture();
    }
    wasOpen.current = menuOpen;
  }, [menuOpen]); // eslint-disable-line react-hooks/exhaustive-deps
  const leaveRows = useCallback(() => {
    onRow.current = false;
    onGroup.current = null;
    // Al salir de la guía se deja de recorrer la programación.
    cursorRef.current = null;
    setCursorT(null);
    setWinShift(0);
    applyCapture();
  }, [applyCapture]);
  const railFocus = (l: string) => {
    leaveRows();
    groupFocus.current = null;
    setHint(l);
  };

  // ---------- datos ----------
  useEffect(() => {
    loadTvPrefs().then(setPrefs).catch(() => {});
    const off = onTvPrefs(setPrefs);
    void loadFits();
    void loadGroupSorts().then(() => setSortV((v) => v + 1));
    void loadChannelPrefs().then(() => setNow(Date.now()));
    const offCp = onChannelPrefs(() => setNow(Date.now()));
    const offSleep = onSleep(() => setNow(Date.now())); // para que el botón "Dormir" muestre lo nuevo
    const t = setInterval(() => setNow(Date.now()), 30000);
    getSetting('tvLast')
      .then((v) => {
        last.current = v ? (JSON.parse(v) as { groupId: string | null; key: string }) : null;
        // Los canales del último grupo empiezan a cargar ya, sin esperar a que lleguen todos los grupos.
        const gid = last.current?.groupId;
        if (gid && !isLocked('group', gid)) {
          markTime('canales: inicio (último grupo)');
          setGroup((g) => g ?? { id: gid, name: '', count: 0 });
        }
      })
      .catch(() => {});
    return () => {
      offCp();
      offSleep();
      off();
      clearInterval(t);
      setCapture('none');
    };
  }, []);

  useEffect(() => {
    if (extVersion) setVersion((v) => v + 1);
  }, [extVersion]);
  // Al bloquear/desbloquear algo, se recarga la guía.
  useEffect(() => onLocks(() => setVersion((v) => v + 1)), []);

  useEffect(() => {
    (async () => {
      markTime('grupos: inicio');
      const src = (await listSources()).filter((x) => x.type !== 'jellyfin'); // Jellyfin no tiene canales
      setSources(src);
      const g0 = await listGroups(null);
      markTime(`grupos: listos (${g0.sections.reduce((n, x) => n + x.groups.length, 0)})`);
      // Control parental: los grupos bloqueados no aparecen (salvo que se haya escrito el PIN).
      const g = { ...g0, sections: g0.sections.map((x) => ({ ...x, groups: visibleGroups(x.groups) })) };
      // Sin "Todos los canales": con listas grandes no servía (se cortaba en 5 000) y nadie lo recorría.
      const pin = g.pinned.filter((x) => x.count > 0 || x.special);
      setPinned(pin);
      setSections(g.sections);
      const flat = [...pin, ...g.sections.flatMap((s) => s.groups)];
      let cur = group ? flat.find((x) => x.id === group.id) : undefined;
      if (!cur) {
        const saved = last.current?.groupId ? flat.find((x) => x.id === last.current!.groupId) : undefined;
        cur = saved ?? g.sections[0]?.groups[0] ?? pin[0];
        setGroup(cur ?? null);
      }
      // Se abre la fuente del grupo actual; las demás quedan cerradas.
      const sid = cur?.source_id;
      if (sid) setOpenSrc((o) => (sid in o ? o : { ...o, [sid]: true }));
    })().catch(() => setSources([]));
  }, [version]); // eslint-disable-line react-hooks/exhaustive-deps

  const winStart = Math.floor(now / HALF) * HALF + winShift;
  const winEnd = winStart + (lineW / TV.pxPerMin) * MIN;

  const progsFor = useRef<string | null>(null);
  useEffect(() => {
    if (!group) return;
    let alive = true;
    const t0 = Date.now();
    channelsIn(group.id, null)
      .then((all) => {
        if (!alive) return;
        markTime(`canales: ${all.length} en ${Date.now() - t0} ms`);
        const chs = visibleChannels(all);
        const sorted = ordered(group.id, chs);
        setChannels(sorted);
        // Otro grupo: se limpia la guía. Misma lista actualizada en segundo plano: se conserva lo que se ve.
        const switched = progsFor.current !== null && progsFor.current !== group.id;
        if (progsFor.current !== group.id) setProgs(new Map());
        progsFor.current = group.id;
        // Otro grupo: la lista empieza arriba. Si se quedaba donde iba el grupo anterior (p. ej. hasta abajo), su
        // primer canal no estaba dibujado y → desde los grupos no tenía a dónde entrar (solo OK funcionaba).
        if (switched) setTimeout(() => grid.current?.scrollToOffset({ offset: 0, animated: false }), 0);
        // Se pidió entrar a este grupo (OK o →) antes de que llegaran sus canales: ahora sí, al primero.
        if (pendingEnter.current === group.id) {
          pendingEnter.current = null;
          if (sorted[0]) {
            aimRow(sorted[0].key);
            setTimeout(() => grid.current?.scrollToOffset({ offset: 0, animated: false }), 0);
          }
        }
        // Al abrir la app: el último canal visto vuelve a la vista previa.
        if (!restored.current && last.current) {
          restored.current = true;
          const i = sorted.findIndex((c) => c.key === last.current!.key);
          if (i >= 0) {
            setPlaying({ list: sorted, index: i, groupId: group.id });
            setFocusKey(sorted[i]!.key);
            // Opción "Abrir directo en el canal": entra en pantalla completa.
            void loadTvPrefs().then((p) => {
              if (p.startFull === 'on') setFull(true);
            });
          }
        }
      })
      .catch(() => setChannels([]));
    return () => {
      alive = false;
    };
  }, [group?.id, version, prefs?.sort, sortV]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    let alive = true;
    // Un momento de espera: si se pasa rápido por los grupos no se consulta la guía de cada uno.
    const t = setTimeout(() => {
      programmesFor(channels.slice(0, 600), winStart, winEnd)
        .then((m) => alive && setProgs(m))
        .catch(() => {});
    }, 300);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [channels, winStart, winEnd]);

  // Canal que se reproduce: guardar, marcar como visto y traer su programación.
  useEffect(() => {
    if (!channel || !playing) return;
    setExoErr(null);
    markWatched(channel.key).catch(() => {});
    setSetting('tvLast', JSON.stringify({ groupId: playing.groupId, key: channel.key })).catch(() => {});
    last.current = { groupId: playing.groupId, key: channel.key };
    const t = Date.now();
    programmesFor([channel], t - 4 * 3600000, t + 8 * 3600000)
      .then(async (m) => {
        const l = m.get(channel.key) ?? [];
        setCurProgs(l.length || channel.source_type !== 'stalker' ? l : await stalkerEpg(channel));
      })
      .catch(() => setCurProgs([]));
    if (full) showInfo();
  }, [channel?.key]); // eslint-disable-line react-hooks/exhaustive-deps

  // Cambiar de canal regresa al vivo.
  useEffect(() => {
    if (catchup && catchup.key !== channel?.key) setCatchup(null);
  }, [channel?.key]); // eslint-disable-line react-hooks/exhaustive-deps

  // Un canal elegido en Buscar: se abre directo a pantalla completa.
  useEffect(() => {
    if (!watch) return;
    restored.current = true;
    play([watch], 0, watch.group_id);
    enterFull();
    onWatched();
    // Con su grupo completo, para poder cambiar de canal con ↑/↓.
    if (watch.group_id) {
      channelsIn(watch.group_id, null)
        .then((all) => {
          const l = visibleChannels(all);
          const sorted = ordered(watch.group_id, l);
          const i = sorted.findIndex((c) => c.key === watch.key);
          if (i >= 0) setPlaying({ list: sorted, index: i, groupId: watch.group_id });
        })
        .catch(() => {});
    }
  }, [watch]); // eslint-disable-line react-hooks/exhaustive-deps

  // Programación de la lista abierta en pantalla completa.
  useEffect(() => {
    if (!full || (layer !== 'list' && layer !== 'groups')) return;
    const t = Date.now();
    programmesFor(listChannels.slice(0, 600), t - 4 * 3600000, t + 3600000).then(setListProgs).catch(() => {});
  }, [full, layer === 'list' || layer === 'groups', listChannels]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- acciones ----------
  const flash = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((t) => (t === msg ? null : t)), 2500);
  };
  /** Multivista: se abre con este canal en el primer cuadro. */
  const openMulti = (c: ChannelItem) => {
    setLayer('none');
    nav.multi(c);
  };

  /** Audio por software para este canal (o el general de Ajustes). */
  const audioSwFor = (c: ChannelItem) => (chanPref(c.key).decode ?? prefs?.decode ?? 'tv') === 'sw';

  // ---------- pausa en vivo ----------
  const tsRef = useRef(ts);
  tsRef.current = ts;
  const stopTs = () => {
    const t = tsRef.current;
    if (!t) return;
    try {
      TmaxTv?.recStop?.(t.id);
      setTimeout(() => {
        TmaxTv?.recForget?.(t.id);
        TmaxTv?.deleteFile?.(t.file);
      }, 3000);
    } catch {
      // versión nativa anterior
    }
    setTs(null);
  };
  /** Pausa / Play. En vivo con ExoPlayer, la primera pausa empieza a guardar lo que llega. */
  const pauseToggle = async (c: ChannelItem) => {
    if (catchup) return video.current?.togglePause();
    const t = tsRef.current;
    if (t) {
      const now = Date.now();
      setTs(t.pausedAt ? { ...t, behind: t.behind + (now - t.pausedAt), pausedAt: null } : { ...t, pausedAt: now });
      return;
    }
    if (livePaused) return setLivePaused(false);
    const canTs = prefs?.timeshift === 'on' && recSupported() && phone.ok && engineFor(c.key, prefs?.engine ?? 'auto') !== 'mpv';
    if (!canTs) return setLivePaused(true);
    try {
      const dir = await recDir();
      if (!dir) throw new Error('sin espacio');
      const id = `pausa-${Date.now().toString(36)}`;
      const file = `${dir.path}/${id}.ts`;
      const target = await resolvePlayback(c, { forceNewToken: true });
      TmaxTv!.recStart!(id, target.url, target.headers ?? {}, file);
      const now = Date.now();
      setTs({ id, file, start: now, behind: 0, pausedAt: now, from: 0 });
      flash('En pausa · se guarda lo que llega (máx. 60 min)');
    } catch {
      setLivePaused(true);
    }
  };
  /** ⏪ / ⏩ dentro de lo guardado (se calcula la posición en el archivo por el ritmo de bytes). */
  const tsSeek = (sec: number) => {
    const t = tsRef.current;
    if (!t) return;
    const now = Date.now();
    const behindNow = t.behind + (t.pausedAt ? now - t.pausedAt : 0);
    const elapsed = now - t.start;
    const want = Math.min(elapsed - 1000, Math.max(0, behindNow - sec * 1000));
    if (want < 3000) {
      stopTs();
      flash('En vivo');
      return;
    }
    const bytes = TmaxTv?.recInfo?.(t.id)?.bytes ?? 0;
    const rate = elapsed > 0 ? bytes / elapsed : 0;
    const from = Math.max(0, Math.floor((elapsed - want) * rate));
    setTs({ ...t, behind: want, pausedAt: null, from });
  };
  // Se deja de guardar al cambiar de canal, al volver a la guía o a los 60 minutos.
  useEffect(() => {
    stopTs();
    setLivePaused(false);
  }, [channel?.key, full]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => stopTs(), []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!ts) return;
    const left = ts.start + 60 * 60000 - Date.now();
    const timer = setTimeout(() => TmaxTv?.recStop?.(ts.id), Math.max(0, left));
    return () => clearTimeout(timer);
  }, [ts?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Grabar lo que pasa ahora en el canal (hasta que acabe el programa) o detener la grabación. */
  const recToggle = async (c: ChannelItem, p: ProgrammeRow | null) => {
    if (!recSupported()) return flash('Esta versión no puede grabar; actualiza la app');
    if (recLive.has(c.key)) {
      const db = (await listRecs()).find((r) => r.channel_key === c.key && r.status === 'recording');
      if (db) await stopRec(db.id);
      return flash('Grabación detenida; está en Grabaciones');
    }
    const r = await recordNow(c, p ? { title: p.title, end: p.end } : null);
    flash(r.ok ? `Grabando ${p?.title ?? c.name}. Queda en Grabaciones` : (r.reason ?? 'No se pudo grabar'));
  };

  // Bloquear necesita que exista el PIN de control parental (Ajustes). Quitar el bloqueo solo se puede
  // ver si ya se escribió el PIN (si no, lo bloqueado ni aparece).
  const toggleLock = async (kind: 'group' | 'channel', id: string) => {
    if (!(await parentalPin())) {
      flash('Primero crea un PIN en Ajustes → Control parental');
      return;
    }
    const on = !isLocked(kind, id);
    await setLocked(kind, id, on);
    setGuideMenu(null);
    setGroupMenu(null);
    flash(on ? 'Bloqueado: se esconde hasta escribir el PIN' : 'Bloqueo quitado');
  };

  const showInfo = () => {
    setLayer('info');
    setTimeout(() => setBadges(video.current?.badges() ?? []), 1500);
    // Con mpv la calidad llega un poco después: se vuelve a leer.
    setTimeout(() => setBadges(video.current?.badges() ?? []), 3500);
    if (infoTimer.current) clearTimeout(infoTimer.current);
    infoTimer.current = setTimeout(() => setLayer((l) => (l === 'info' ? 'none' : l)), 5000);
  };

  const play = (list: ChannelItem[], index: number, groupId: string | null) => {
    if (playing) prevIndex.current = playing.index;
    setPlaying({ list, index, groupId });
  };

  const zap = (d: number) => {
    if (!playing || playing.list.length === 0) return;
    prevIndex.current = playing.index;
    setPlaying({ ...playing, index: (playing.index + d + playing.list.length) % playing.list.length });
  };

  const enterFull = () => {
    setGuideMenu(null);
    setFull(true);
    showInfo();
  };

  const exitFull = () => {
    setFull(false);
    setLayer('none');
    if (!playing || !channel) return;
    // La guía vuelve al grupo y al canal que se está viendo.
    if (playing.groupId && playing.groupId !== group?.id) {
      const g = allGroups.find((x) => x.id === playing.groupId);
      if (g) setGroup(g);
    }
    aimRow(channel.key);
    const i = channels.findIndex((c) => c.key === channel.key);
    if (i >= 0) setTimeout(() => grid.current?.scrollToIndex({ index: i, viewPosition: 0.4, animated: false }), 50);
  };

  const openList = () => {
    if (!playing) return;
    setListChannels(playing.list);
    setListGroupId(playing.groupId);
    setLayer('list');
  };

  const pickListGroup = async (g: GroupItem) => {
    const chs = ordered(g.id, visibleChannels(await channelsIn(g.id, null).catch(() => [])));
    setListChannels(chs);
    setListGroupId(g.id);
    setLayer('list');
  };

  /** Entrar a un grupo: si ya está abierto, al primer canal ya; si no, se abre y se entra al llegar sus canales. */
  const enterGroup = (g: GroupItem) => {
    if (groupTimer.current) clearTimeout(groupTimer.current);
    const list = channelsRef.current;
    if (groupRef.current?.id === g.id && list.length > 0) {
      aimRow(list[0]!.key);
      grid.current?.scrollToOffset({ offset: 0, animated: false });
      return;
    }
    pendingEnter.current = g.id;
    setGroup(g);
  };

  const pickGuideGroup = (g: GroupItem) => {
    if (groupTimer.current) clearTimeout(groupTimer.current);
    groupTimer.current = setTimeout(() => setGroup(g), 400);
  };

  const onRowPress = (item: ChannelItem, i: number) => {
    if (channel && channel.key === item.key) enterFull();
    else play(channels, i, group?.id ?? null);
  };

  const toggleFav = async (c: ChannelItem) => {
    const v = !isFav(c);
    setFavs((f) => ({ ...f, [c.key]: v }));
    await toggleFavorite(c.key, v).catch(() => {});
    flash(v ? `${c.name}: agregado a Favoritos` : `${c.name}: quitado de Favoritos`);
  };

  /** Pistas de audio y subtítulos del canal (para "Idioma" y "Subtítulos" en Más). */
  const loadTracks = async () => {
    const t = await video.current?.tracks().catch(() => null);
    setAvTracks({ audio: t?.audio ?? [], subs: t?.subs ?? [] });
  };
  /** OK en "Idioma"/"Subtítulos": pasa a la siguiente pista (los subtítulos incluyen "no"). */
  const nextTrack = (kind: 'audio' | 'subs') => {
    const list = kind === 'audio' ? avTracks?.audio ?? [] : avTracks?.subs ?? [];
    if (list.length === 0) return;
    const cur = list.findIndex((t) => t.selected);
    if (kind === 'audio') video.current?.setAudio(list[(cur + 1) % list.length]!.id);
    else video.current?.setSub(cur === list.length - 1 ? null : list[cur + 1]!.id);
    setTimeout(() => void loadTracks(), 300);
  };

  const external = async (c: ChannelItem) => {
    try {
      const t = c.key === channel?.key ? video.current?.target() ?? (await resolvePlayback(c)) : await resolvePlayback(c);
      await IntentLauncher.startActivityAsync('android.intent.action.VIEW', { data: t.url, type: 'video/*', extra: { title: c.name } });
    } catch {
      flash('No hay un reproductor externo instalado que abra este canal.');
    }
  };

  // ---------- guía corta de Stalker (de uno en uno, para no saturar el portal) ----------
  const epgQueue = useRef<ChannelItem[]>([]);
  const epgBusy = useRef(false);
  const wantEpg = useCallback((list: ChannelItem[]) => {
    for (const c of list) {
      if (c.source_type !== 'stalker' || cachedStalkerEpg(c.key) || epgQueue.current.some((x) => x.key === c.key)) continue;
      epgQueue.current.push(c);
    }
    epgQueue.current = epgQueue.current.slice(-20); // solo lo que se está viendo
    const run = async () => {
      if (epgBusy.current) return;
      epgBusy.current = true;
      while (epgQueue.current.length) {
        const c = epgQueue.current.pop()!;
        const l = await stalkerEpg(c);
        if (l.length) setExtra((m) => new Map(m).set(c.key, l));
      }
      epgBusy.current = false;
    };
    void run();
  }, []);
  const onViewable = useRef(({ viewableItems }: { viewableItems: { item: ChannelItem }[] }) => {
    wantEpg(viewableItems.map((v) => v.item));
  }).current;

  // ---------- programación, recordatorios y programas pasados ----------
  const openProgs = async (c: ChannelItem) => {
    setGuideMenu(null);
    setProgCh(c);
    setProgList(null);
    const t = Date.now();
    const back = Math.max(2 * 3600000, (c.catchup_days || 0) * 86400000);
    const [m, keys] = await Promise.all([programmesFor([c], t - back, t + 24 * 3600000).catch(() => new Map()), reminderKeys().catch(() => new Set<string>())]);
    let list: ProgrammeRow[] = m.get(c.key) ?? [];
    // Stalker con archivo: la guía del día (y días anteriores) del portal, con lo que tiene grabado.
    if (c.source_type === 'stalker' && c.catchup_days > 0) {
      const arch = await stalkerArchive(c).catch(() => []);
      if (arch.length) list = arch;
    }
    if (list.length === 0 && c.source_type === 'stalker') list = await stalkerEpg(c);
    setProgList(list);
    setRemKeys(keys);
  };

  const onProg = async (c: ChannelItem, p: ProgrammeRow) => {
    const t = Date.now();
    if (p.start > t) {
      // OK en un programa que no ha empezado: nada → aviso → grabar → nada.
      const id = reminderId(c.key, p.start);
      if (recSet.has(`${c.key}@${p.start}`)) {
        await cancelRecAt(c.key, p.start).catch(() => {});
        flash('Grabación quitada');
      } else if (remKeys.has(id)) {
        await removeReminder(id).catch(() => {});
        setRemKeys((k) => new Set([...k].filter((x) => x !== id)));
        if (recSupported()) {
          const r = await scheduleRec(c, p);
          flash(r.ok ? `Se grabará: ${p.title} (deja T-Max abierta)` : (r.reason ?? 'No se pudo programar'));
        } else flash('Recordatorio quitado');
      } else {
        await addReminder(c, p).catch(() => {});
        setRemKeys((k) => new Set([...k, id]));
        flash(`Te aviso cuando empiece: ${p.title}`);
      }
      return;
    }
    const i = channels.findIndex((x) => x.key === c.key);
    if (p.end > t) {
      // Lo que pasa ahora: verlo.
      setProgCh(null);
      setCatchup(null);
      if (full) return; // en pantalla completa ya se está viendo ese canal
      if (i >= 0) play(channels, i, group?.id ?? null);
      enterFull();
      return;
    }
    if (!canCatchup(c, p, t)) {
      flash(c.catchup_days > 0 ? 'Ese programa ya no está guardado en el servidor' : 'Este canal no guarda programas pasados');
      return;
    }
    flash('Abriendo programa pasado…');
    try {
      const target = await catchupTarget(c, p);
      setProgCh(null);
      if (i >= 0) play(channels, i, group?.id ?? null);
      setCatchup({ key: c.key, p, target });
      enterFull();
    } catch (e: unknown) {
      flash(e instanceof Error ? e.message : String(e));
    }
  };

  // ---------- ocultar y ordenar ----------
  /** Orden de este grupo: como Ajustes → orden de la lista → por número → por nombre → manual → … */
  const cycleGroupSort = async () => {
    if (!group) return;
    const opts = ['list', 'number', 'name', 'manual'] as const;
    const cur = groupSort(group.id);
    const next = cur === undefined ? opts[0] : opts[opts.indexOf(cur) + 1];
    await setGroupSort(group.id, next);
    setSortV((v) => v + 1);
    flash(`Orden del grupo: ${next ? SORT_LABEL[next] : 'como Ajustes'}`);
  };
  const hideChannel = async (c: ChannelItem) => {
    setGuideMenu(null);
    await setChannelHidden(c.key, true).catch(() => {});
    setChannels((l) => l.filter((x) => x.key !== c.key));
    flash(`${c.name} oculto · se vuelve a mostrar en Ajustes → Canales y grupos`);
  };

  // ---------- modo Mover ----------
  const startMove = (m: Moving) => {
    setGuideMenu(null);
    setGroupMenu(null);
    setMoving(m);
  };
  /** Un paso del canal que se está moviendo (sin guardar todavía: se guarda al soltar). */
  const stepChannel = (key: string, d: number) => {
    setChannels((cur) => {
      const i = cur.findIndex((x) => x.key === key);
      const j = i + d;
      if (i < 0 || j < 0 || j >= cur.length) return cur;
      const list = cur.slice();
      [list[i], list[j]] = [list[j]!, list[i]!];
      grid.current?.scrollToIndex({ index: j, viewPosition: 0.4, animated: false });
      return list;
    });
    aimRow(key);
  };
  const stepGroup = (id: string, d: number) => {
    setSections((all) => all.map((sec) => {
      const i = sec.groups.findIndex((x) => x.id === id);
      const j = i + d;
      if (i < 0 || j < 0 || j >= sec.groups.length) return sec;
      const groups = sec.groups.slice();
      [groups[i], groups[j]] = [groups[j]!, groups[i]!];
      return { ...sec, groups };
    }));
    setGroupAim(id);
  };
  /** Soltar: se guarda el orden nuevo (y ese grupo, o esa lista de grupos, queda en orden manual). */
  const finishMove = async () => {
    const m = movingRef.current;
    setMoving(null);
    if (!m) return;
    if (m.kind === 'channel') {
      if (group?.id === FAVORITES) {
        await saveFavoriteOrder(channels.map((x) => x.key)).catch(() => {});
      } else {
        setChannels((l) => l.map((x, k) => ({ ...x, manual_sort: k })));
        await saveChannelOrder(channels.map((x) => x.key)).catch(() => {});
        if (group && (groupSort(group.id) ?? prefs?.sort) !== 'manual') await setGroupSort(group.id, 'manual');
      }
      aimRow(m.key);
      flash(`${m.name}: listo`);
    } else {
      const sec = sections.find((x) => x.groups.some((g) => g.id === m.id));
      if (sec) {
        await saveManualOrder(sec.sourceId, sec.groups.map((g) => g.source_group_id!)).catch(() => {});
        await setGroupSortMode(sec.sourceId, 'manual').catch(() => {});
      }
      setGroupAim(m.id);
      flash(`${m.name}: listo`);
    }
  };

  // ---------- renombrar ----------
  const startRename = (r: { kind: 'channel'; c: ChannelItem } | { kind: 'group'; g: GroupItem }) => {
    setGuideMenu(null);
    setGroupMenu(null);
    setNewName(r.kind === 'channel' ? r.c.name : r.g.name);
    setRenaming(r);
  };
  const saveRename = async (name: string | null) => {
    const r = renaming;
    setRenaming(null);
    if (!r) return;
    if (r.kind === 'channel') {
      await renameChannel(r.c.key, name).catch(() => {});
      const shownName = name?.trim() || r.c.original_name || r.c.name;
      setChannels((l) => l.map((x) => (x.key === r.c.key ? { ...x, name: shownName } : x)));
      aimRow(r.c.key);
    } else {
      await renameGroup(r.g.source_id!, r.g.source_group_id!, name).catch(() => {});
      setGroupAim(r.g.id);
      setVersion((v) => v + 1);
    }
    flash(name?.trim() ? 'Nombre guardado' : 'Se usa otra vez el nombre de la lista');
  };

  const hideGroup = async (g: GroupItem) => {
    setGroupMenu(null);
    await setGroupHidden(g.source_id!, g.source_group_id!, true).catch(() => {});
    flash(`Grupo ${g.name} oculto · se vuelve a mostrar en Ajustes → Canales y grupos`);
    setVersion((v) => v + 1);
  };

  const goNumber = (n: string) => {
    const list = full && playing ? playing.list : channels;
    const i = prefs?.numbering === 'list' ? list.findIndex((c) => String(c.number ?? '') === n) : Number(n) - 1 < list.length ? Number(n) - 1 : -1;
    if (i < 0) {
      flash(`No hay canal ${n} en esta lista`);
      return;
    }
    if (full && playing) {
      prevIndex.current = playing.index;
      setPlaying({ ...playing, index: i });
    } else {
      play(channels, i, group?.id ?? null);
      aimRow(channels[i]!.key);
      grid.current?.scrollToIndex({ index: i, viewPosition: 0.4, animated: false });
    }
  };

  // ---------- control remoto ----------
  const act = useRef({ fullOk: () => {}, guideOk: () => {}, guideLong: () => {}, rowPress: (_c: ChannelItem, _i: number) => {} });
  act.current.fullOk = () => {
    setTech(video.current?.info() ?? null);
    setBadges(video.current?.badges() ?? []);
    setSheet(null);
    setLayer('menu');
  };
  act.current.guideOk = () => {
    if (onGroup.current) {
      enterGroup(onGroup.current);
      return;
    }
    if (!focused) return;
    // Recorriendo la programación: OK actúa sobre el programa elegido (ahora = ver; después = aviso/grabar).
    if (cursorRef.current !== null) {
      const t = cursorRef.current;
      const p = (progs.get(focused.key) ?? extra.get(focused.key) ?? []).find((x) => x.start <= t && x.end > t);
      if (p) {
        void onProg(focused, p);
        return;
      }
    }
    const i = channels.findIndex((c) => c.key === focused.key);
    if (i >= 0) onRowPress(focused, i);
  };
  act.current.guideLong = () => {
    if (onGroup.current) setGroupMenu(onGroup.current);
    else if (focused) setGuideMenu(focused);
  };
  act.current.rowPress = onRowPress;
  // OK y "mantener OK" se deciden al soltar la tecla.
  // En pantalla completa, menús y listas se esconden solos tras 8 s sin tocar el control.
  const lastKeyAt = useRef(Date.now());
  useEffect(() => {
    if (!full || !progCh) return;
    lastKeyAt.current = Date.now();
    const t = setInterval(() => {
      if (Date.now() - lastKeyAt.current > 8000) setProgCh(null);
    }, 1000);
    return () => clearInterval(t);
  }, [full, progCh]);
  useEffect(() => {
    if (!full || layer === 'none' || layer === 'info') return;
    lastKeyAt.current = Date.now();
    // Con un panel abierto no se esconde nada: se cierra con Atrás, de uno en uno.
    if (sheet) return;
    const t = setInterval(() => {
      if (Date.now() - lastKeyAt.current > 8000) {
        setSheet(null);
        setLayer('none');
      }
    }, 1000);
    return () => clearInterval(t);
  }, [full, layer, sheet]);
  const holdFull = useMemo(() => makeHold(() => act.current.fullOk(), () => act.current.fullOk()), []);
  const holdGuide = useMemo(() => makeHold(() => act.current.guideOk(), () => act.current.guideLong()), []);

  useRemote((e: RemoteEvent) => {
    lastKeyAt.current = Date.now();
    const first = e.action === 'down' && e.repeat === 0;
    const mv = movingRef.current;
    if (mv) {
      if (e.action !== 'down') return;
      if (e.key === 'up' || e.key === 'down') {
        const d = e.key === 'up' ? -1 : 1;
        if (mv.kind === 'channel') stepChannel(mv.key, d);
        else stepGroup(mv.id, d);
      } else if (e.key === 'select' && first) void finishMove();
      return;
    }
    if (/^[0-9]$/.test(e.key)) {
      if (!first) return;
      setNum((n) => (n + e.key).slice(-4));
      if (numTimer.current) clearTimeout(numTimer.current);
      numTimer.current = setTimeout(() => {
        setNum((n) => {
          if (n) setTimeout(() => goNumber(n), 0);
          return '';
        });
      }, 1300);
      return;
    }

    if (!full) {
      if (guideMenu || groupMenu || progCh) return;
      if (e.key === 'select') {
        if (onRow.current || onGroup.current) holdGuide(e); // en íconos y encabezados, OK lo maneja Android
        return;
      }
      if (!first) return;
      // → / ← sobre un canal: recorrer su programación ahí mismo (sin abrir otro cuadro).
      if ((e.key === 'right' || e.key === 'left') && onRow.current && focused) {
        const ps = (progs.get(focused.key) ?? extra.get(focused.key) ?? []).slice().sort((a, b) => a.start - b.start);
        const t = Date.now();
        const span = winEnd - winStart;
        const base = Math.floor(t / HALF) * HALF;
        const moveTo = (T: number) => {
          setCursorT(T);
          cursorRef.current = T;
          applyCapture();
          if (T > winStart + span - 20 * MIN || T < winStart) setWinShift(Math.max(0, Math.floor((T - 30 * MIN) / HALF) * HALF - base));
        };
        if (e.key === 'right') {
          if (ps.length === 0) return;
          const from = cursorT ?? t;
          const cur = ps.find((x) => x.start <= from && x.end > from);
          moveTo((cur ? cur.end : from + 30 * MIN) + 1000);
        } else if (cursorT !== null) {
          const cur = ps.find((x) => x.start <= cursorT && x.end > cursorT);
          if (!cur || cur.start <= t) {
            // Ya estaba en lo que pasa ahora: se vuelve al canal (otra ← = grupos).
            setCursorT(null);
            cursorRef.current = null;
            setWinShift(0);
            applyCapture();
          } else moveTo(Math.max(t, cur.start - 1000));
        }
        return;
      }
      // Listas circulares: abajo en el último vuelve al primero, arriba en el primero va al último.
      if ((e.key === 'down' || e.key === 'up') && onRow.current && focused && channels.length > 1) {
        const i = channels.findIndex((c) => c.key === focused.key);
        const j = e.key === 'down' && i === channels.length - 1 ? 0 : e.key === 'up' && i === 0 ? channels.length - 1 : -1;
        if (j >= 0) {
          aimRow(channels[j]!.key);
          grid.current?.scrollToIndex({ index: j, viewPosition: j === 0 ? 0 : 1, animated: false });
          return;
        }
      }
      if ((e.key === 'down' || e.key === 'up') && groupFocus.current) {
        // Lista circular, contando TODO lo que hay en la columna (también el nombre de una lista cerrada): antes
        // solo contaba grupos, así que ↓ en "Recientes" con la lista cerrada debajo saltaba a "Favoritos" y la
        // lista ya no se podía volver a abrir. Solo se da la vuelta si de verdad es la primera o la última fila.
        const all = groupEntries;
        const i = all.findIndex((x) => x.kind === 'group' && x.g.id === groupFocus.current!.id);
        const first = all[0];
        const last = all[all.length - 1];
        const to = e.key === 'down' && i === all.length - 1 ? first : e.key === 'up' && i === 0 ? last : undefined;
        if (to && to.kind === 'group' && all.length > 1) {
          const j = to === first ? 0 : 1;
          const target = to.g.id;
          setGroupAim(target);
          // Sin medidas fijas en esta lista: al principio o al final se llega desplazando todo.
          if (j === 0) groupsList.current?.scrollToOffset({ offset: 0, animated: false });
          else groupsList.current?.scrollToEnd({ animated: false });
          return;
        }
      }
      if (e.key === 'menu' && onGroup.current) setGroupMenu(onGroup.current);
      else if (e.key === 'menu' && focused && onRow.current) setGuideMenu(focused);
      else if (e.key === 'chUp') zap(1);
      else if (e.key === 'chDown') zap(-1);
      else if (e.key === 'playPause' || e.key === 'play' || e.key === 'pause') video.current?.togglePause();
      return;
    }

    if (progCh) return; // con la programación abierta, las flechas y OK son de Android
    const free = layer === 'none' || layer === 'info';
    if (free && e.key === 'select') {
      holdFull(e);
      return;
    }
    if (!first) return;
    if (e.key === 'chUp') return zap(1);
    if (e.key === 'chDown') return zap(-1);
    if (e.key === 'playPause' || e.key === 'play' || e.key === 'pause') return void (channel && pauseToggle(channel));
    if (e.key === 'guide') return exitFull();
    if (e.key === 'menu' && layer !== 'menu') return act.current.fullOk();

    if ((layer === 'list' || layer === 'groups') && (e.key === 'down' || e.key === 'up')) {
      const n = layer === 'list' ? listChannels.length : groupEntries.length;
      const i = sideIdx.current;
      const j = e.key === 'down' && i === n - 1 ? 0 : e.key === 'up' && i === 0 ? n - 1 : -1;
      if (j >= 0 && n > 1) {
        setSideAim(j);
        sideFocus.arm();
        if (j === 0) sideList.current?.scrollToOffset({ offset: 0, animated: false });
        else sideList.current?.scrollToEnd({ animated: false });
        return;
      }
    }
    if (free) {
      if (e.key === 'up') zap(-1);
      else if (e.key === 'down') zap(1);
      // ← = lista de canales (izquierda) · → = programación del canal (EPG, a la derecha).
      else if (e.key === 'left') openList();
      else if (e.key === 'right' && channel) {
        setLayer('none');
        void openProgs(channel);
      }
      else if (e.key === 'info') showInfo();
      else if (e.key === 'last' && prevIndex.current !== null && playing) {
        const p = prevIndex.current;
        prevIndex.current = playing.index;
        setPlaying({ ...playing, index: p });
      }
    } else if (layer === 'details') {
      if (e.key === 'left' || e.key === 'select' || e.key === 'info') setLayer('none');
      else if (e.key === 'up') zap(-1);
      else if (e.key === 'down') zap(1);
    } else if (layer === 'list' && e.key === 'left') {
      // La lista del grupo del que sales se abre, para que la selección caiga en ese grupo.
      const sid = allGroups.find((g) => g.id === listGroupId)?.source_id;
      if (sid) setOpenSrc((o) => (o[sid] ? o : { ...o, [sid]: true }));
      setLayer('groups');
    } else if (layer === 'groups' && e.key === 'right') {
      setLayer('list');
    }
  });

  // ---------- Atrás ----------
  // Mantener Atrás en la guía = el canal que suena, a pantalla completa.
  const backHold = useBackHold(() => {
    if (full || guideMenu || groupMenu || progCh || !channel) return;
    enterFull();
  });
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      // El "soltar" de mantener Atrás no cuenta como Atrás.
      if (Date.now() - backHold.lastAt.current < 2000) return true;
      if (movingRef.current) {
        void finishMove();
        return true;
      }
      if (renaming) {
        setRenaming(null);
        return true;
      }
      if (guideMenu || groupMenu || progCh) {
        setGuideMenu(null);
        setGroupMenu(null);
        setProgCh(null);
        return true;
      }
      if (!full) {
        // En la guía: Atrás dos veces seguidas = salir de la app.
        const t = Date.now();
        if (t - backAt.current < 2500) return false;
        backAt.current = t;
        flash('Presiona Atrás otra vez para salir');
        return true;
      }
      if (layer === 'menu' && sheet) setSheet(null);
      else if (layer === 'groups') setLayer('list');
      else if (layer === 'list' || layer === 'details' || layer === 'menu') setLayer('none');
      else if (catchup) {
        setCatchup(null);
        flash('De vuelta al vivo');
      } else exitFull();
      return true;
    });
    return () => sub.remove();
  });

  // ---------- lista de la guía (callbacks estables para que mover la selección no redibuje todo) ----------
  const onFocusRow = useCallback(
    (c: ChannelItem) => {
      // Si la selección llega desde un grupo (→), ese grupo se abre y la selección entra a su primer canal.
      const g = groupFocus.current;
      groupFocus.current = null;
      const opening = !!g && g.id !== groupRef.current?.id;
      if (groupTimer.current) clearTimeout(groupTimer.current);
      if (opening) {
        pendingEnter.current = g.id;
        setGroup(g);
      }
      setFocused(c);
      setHint(null);
      if (!opening) setArmed(false);
      if (!onRow.current) {
        onRow.current = true;
        onGroup.current = null;
        applyCapture();
      }
    },
    [applyCapture],
  );
  const onPressRow = useCallback((c: ChannelItem, i: number) => act.current.rowPress(c, i), []);
  const playingKey = channel?.key ?? null;
  // Al entrar a los canales desde los grupos (→), la selección cae siempre en el primer canal del grupo.
  const homeKey = channels[0]?.key ?? null;
  const renderRow = useCallback(
    ({ item, index }: { item: ChannelItem; index: number }) => (
      <GuideRow item={item} index={index} ps={progs.get(item.key) ?? extra.get(item.key)} on={item.key === playingKey} fav={favs[item.key] ?? item.favorite}
        preferred={armed && (focusKey ? item.key === focusKey : index === 0)} now={now} winStart={winStart} lineW={lineW}
        sel={item.key === focused?.key ? cursorT : null}
        onFocusRow={onFocusRow} onPressRow={onPressRow} num={numOf(item, index)} anchor={item.key === homeKey ? setRowNode : undefined} />
    ),
    [progs, extra, playingKey, favs, focusKey, armed, now, winStart, lineW, onFocusRow, onPressRow, homeKey, prefs?.numbering, cursorT, focused?.key],
  );

  const groupEntries = useMemo<GroupEntry[]>(() => {
    const out: GroupEntry[] = pinned.map((g) => ({ kind: 'group', g, indent: false }));
    for (const s of sections) {
      const open = !!openSrc[s.sourceId];
      out.push({ kind: 'source', id: s.sourceId, name: s.sourceName, open });
      if (open) for (const g of s.groups) out.push({ kind: 'group', g, indent: true });
    }
    return out;
  }, [pinned, sections, openSrc]);

  // Fila de la columna de grupos (memorizada: mover la selección en la guía no la vuelve a dibujar).
  const curGroupId = group?.id;
  const renderGroup = useCallback(
    ({ item: e }: { item: GroupEntry }) =>
              e.kind === 'source' ? (
                <Pressable onFocus={() => railFocus(e.open ? 'OK = cerrar esta lista' : 'OK = ver los grupos de esta lista')}
                  onPress={() => setOpenSrc((o) => ({ ...o, [e.id]: !o[e.id] }))}
                  style={({ focused: f }) => [styles.gRow, { marginTop: 6 }, f && styles.focus]}>
                  {({ focused: f }) => (
                    <>
                      <T kind="label" weight="bold" lines={1} style={{ flex: 1 }} color={f ? colors.onAccent : colors.text}>{e.name}</T>
                      <Icon name={e.open ? 'chevronDown' : 'chevron'} size={14} color={f ? colors.onAccent : colors.textSecondary} />
                    </>
                  )}
                </Pressable>
              ) : (
                <Pressable
                  ref={e.g.id === curGroupId ? (setGroupNode as never) : undefined}
                  hasTVPreferredFocus={groupAim === e.g.id}
                  onFocus={() => {
                    if (groupAim) setGroupAim(null);
                    leaveRows();
                    groupFocus.current = e.g;
                    // Pasar por un grupo lo abre (al detenerse un momento en él).
                    if (e.g.id !== curGroupId) pickGuideGroup(e.g);
                    // Los grupos de una lista se pueden ocultar y mover (mantener OK); Favoritos/Recientes/Todos no.
                    if (!e.g.special && e.g.source_id) {
                      onGroup.current = e.g;
                      applyCapture();
                      setHint('→ u OK = entrar a los canales · Mantener OK = ocultar o mover');
                    } else setHint('→ u OK = entrar a los canales');
                  }}
                  onPress={() => enterGroup(e.g)}
                  style={({ focused: f }) => [styles.gRow, e.indent && { paddingLeft: 14 }, f && styles.focus, !f && curGroupId === e.g.id && styles.on]}>
                  {({ focused: f }) => (
                    <>
                      <T kind="label" weight="semibold" lines={1} style={{ flex: 1 }} color={f ? colors.onAccent : colors.text}>{e.g.name}</T>
                      <T kind="caption" color={f ? colors.onAccent : colors.textTertiary}>{e.g.count}</T>
                    </>
                  )}
                </Pressable>
              ),
    [curGroupId, groupAim], // eslint-disable-line react-hooks/exhaustive-deps
  );

  // ---------- pantalla ----------
  if (sources === null) return null;

  const nowOf = (list: ProgrammeRow[]) => list.find((p) => p.start <= now && p.end > now);
  const shown = focused ?? channel;
  const shownProgs = shown && channel && shown.key === channel.key && curProgs.length ? curProgs : shown ? progs.get(shown.key) ?? extra.get(shown.key) ?? [] : [];
  const shownCur = cursorT !== null && focused && shown?.key === focused.key ? (shownProgs.find((p) => p.start <= cursorT && p.end > cursorT) ?? null) : nowOf(shownProgs);
  const shownNext = shownProgs.filter((p) => p.start >= (shownCur?.end ?? now)).slice(0, 2);
  const cur = nowOf(curProgs);
  const next = curProgs.filter((p) => p.start >= (cur?.end ?? now)).slice(0, 3);
  const pct = (p?: ProgrammeRow) => (p ? Math.min(100, Math.max(0, ((now - p.start) / (p.end - p.start)) * 100)) : 0);
  const listIdx = channel ? listChannels.findIndex((c) => c.key === channel.key) : -1;
  const focusIdx = focusKey ? channels.findIndex((c) => c.key === focusKey) : -1;
  const sideStart = Math.max(0, groupEntries.findIndex((e) => e.kind === 'group' && e.g.id === listGroupId));
  const nowX = TV.chanW + ((now - winStart) / MIN) * TV.pxPerMin;
  const marks: number[] = [];
  for (let t = winStart; t < winEnd; t += HALF) marks.push(t);
  const groupSource = group?.source_id ? sections.find((s) => s.sourceId === group.source_id)?.sourceName : null;

  const previewRect = {
    left: TV.pad + TV.railW + TV.gap + TV.groupsW + TV.gap,
    top: TV.pad + TV.headerH + TV.gap,
    width: TV.previewW,
    height: TV.previewH,
  };

  const pausedNow = !!ts?.pausedAt || livePaused;
  const motorLabel = (c: ChannelItem) => {
    const p = chanPref(c.key);
    if (p.engine) return ENGINE_SHORT[p.engine];
    if (prefs?.engine === 'auto' && p.learned === 'mpv') return 'Auto (aprendió mpv)';
    return 'como Ajustes';
  };

  // Menú de un canal en la guía (mantener OK).
  const menuItems = (c: ChannelItem): { label: string; run: () => void }[] =>
    [
          { label: 'Ver en pantalla completa', run: () => { const i = channels.findIndex((x) => x.key === c.key); if (i >= 0) play(channels, i, group?.id ?? null); enterFull(); } },
          { label: isFav(c) ? '★ Quitar de Favoritos' : '☆ Agregar a Favoritos', run: () => void toggleFav(c).then(() => setGuideMenu(null)) },
          { label: 'Programación (→)', run: () => void openProgs(c) },
          { label: recLive.has(c.key) ? '⏺ Detener grabación' : '⏺ Grabar ahora', run: () => { setGuideMenu(null); void recToggle(c, nowOf(progs.get(c.key) ?? extra.get(c.key) ?? []) ?? null); } },
          ...(group && group.id !== FAVORITES && group.id !== RECENTS
            ? [{ label: `Ordenar este grupo: ${groupSort(group.id) ? SORT_LABEL[groupSort(group.id)!] : `como Ajustes (${SORT_LABEL[prefs?.sort ?? 'list']})`}`, run: () => void cycleGroupSort() }]
            : []),
          { label: 'Mover… (↑ ↓ y OK)', run: () => startMove({ kind: 'channel', key: c.key, name: c.name }) },
          { label: 'Cambiar nombre', run: () => startRename({ kind: 'channel', c }) },
          { label: 'Ocultar canal', run: () => void hideChannel(c) },
          { label: isLocked('channel', c.key) ? 'Quitar bloqueo' : 'Bloquear con PIN', run: () => void toggleLock('channel', c.key) },
          { label: 'Abrir en reproductor externo', run: () => { setGuideMenu(null); void external(c); } },
        ];


  return (
    <View style={{ flex: 1 }}>
      {/* ===== Guía ===== */}
      <View style={[StyleSheet.absoluteFill, { padding: TV.pad, flexDirection: 'row', gap: TV.gap }, full && { display: 'none' }]}>
        {/* Barra de íconos: TV en vivo, Películas, Series, Actualizar, Agregar lista y Ajustes, todos juntos */}
        <TvRail active="live" nav={nav} onFocusItem={railFocus} />

        {/* Listas y grupos: cada fuente por separado */}
        <TrapV target={groupNode} style={[styles.panel, { width: TV.groupsW }]}>
          <FlatList
            ref={groupsList}
            data={groupEntries}
            onScrollToIndexFailed={() => {}}
            keyExtractor={(e) => (e.kind === 'source' ? `s:${e.id}` : e.g.id)}
            renderItem={renderGroup}
          />
        </TrapV>

        <View style={{ width: rightW }}>
          <View style={[styles.header, { height: TV.headerH }]}>
            <T kind="label" weight="semibold" color={colors.accent} lines={1} style={{ flex: 1 }}>
              {busy ?? hint ?? `${groupSource ? `${groupSource} · ` : ''}${group?.name ?? ''}`}
            </T>
            <T kind="title" weight="semibold" style={{ fontVariant: ['tabular-nums'] }}>{hhmm(now)}</T>
          </View>

          {/* Vista previa (el video se dibuja encima, en la misma posición) + datos del programa */}
          <View style={{ height: TV.previewH, flexDirection: 'row', gap: TV.gap, marginTop: TV.gap }}>
            <View style={[styles.preview, { width: TV.previewW, height: TV.previewH }]}>
              {!channel && <T kind="caption" color={colors.textTertiary} style={{ textAlign: 'center', padding: 12 }}>Elige un canal y presiona OK.{'\n'}OK otra vez = pantalla completa.</T>}
            </View>
            <View style={{ flex: 1, gap: 3, paddingTop: 2, overflow: 'hidden' }}>
              {shown ? (
                <>
                  <T kind="title" weight="bold" lines={1}>{numOf(shown, Math.max(0, channels.findIndex((c) => c.key === shown.key)))}  {shown.name}{isFav(shown) ? '  ★' : ''}</T>
                  {shownCur ? (
                    <>
                      <T kind="body" weight="semibold" lines={1}>{shownCur.title}</T>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                        <T kind="caption" color={colors.textSecondary}>{hhmm(shownCur.start)} – {hhmm(shownCur.end)}</T>
                        <View style={[styles.bar, { width: 90 }]}><View style={[styles.barFill, { width: `${pct(shownCur)}%` }]} /></View>
                        <T kind="caption" color={colors.textSecondary}>{Math.max(0, Math.round((shownCur.end - now) / MIN))} min</T>
                      </View>
                      {shownCur.description ? <T kind="caption" color={colors.textSecondary} lines={4}>{shownCur.description}</T> : null}
                    </>
                  ) : (
                    <T kind="caption" color={colors.textSecondary}>Sin información de guía.</T>
                  )}
                  {shownNext[0] ? <T kind="caption" color={colors.textTertiary} lines={1}>Después · {hhmm(shownNext[0].start)}  {shownNext[0].title}</T> : null}
                  <T kind="caption" color={colors.textTertiary} lines={1} style={{ marginTop: 'auto' }}>
                    {cursorT !== null
                      ? 'OK = ver ahora / aviso / grabar · → ← recorrer · ← al principio = volver al canal'
                      : channel && shown.key === channel.key
                        ? 'OK = pantalla completa · → recorrer la programación · Mantener OK = menú'
                        : 'OK = seleccionar canal · → recorrer la programación · Mantener OK = menú'}
                  </T>
                </>
              ) : null}
            </View>
          </View>

          {/* Guía por horas */}
          <View style={{ flex: 1, marginTop: TV.gap }}>
            <View style={{ height: TV.timeH, flexDirection: 'row' }}>
              {marks.map((t) => (
                <T key={t} kind="caption" color={colors.textSecondary} style={{ position: 'absolute', left: TV.chanW + ((t - winStart) / MIN) * TV.pxPerMin + 4 }}>{hhmm(t)}</T>
              ))}
            </View>
            <TrapV target={rowNode} style={{ flex: 1 }}>
            <FlatList
              ref={grid}
              data={channels}
              keyExtractor={chKey}
              renderItem={renderRow}
              getItemLayout={ROW_LAYOUT}
              initialScrollIndex={focusIdx > 2 ? focusIdx - 2 : undefined}
              onScrollToIndexFailed={() => {}}
              initialNumToRender={12}
              maxToRenderPerBatch={8}
              windowSize={5}
              onViewableItemsChanged={onViewable}
              viewabilityConfig={VIEWABILITY}
              ListEmptyComponent={sources.length === 0 ? (
                <View style={styles.welcome}>
                  <T kind="title" weight="bold">Todavía no hay listas con canales</T>
                  <T kind="label" color={colors.textSecondary}>Agrega una lista Xtream, M3U o Stalker cuando quieras:</T>
                  {phone.ok && phone.ip ? (
                    <T kind="label" color={colors.textSecondary}>
                      Desde el celular (mismo Wi-Fi): abre <T kind="label" weight="bold" color={colors.accent}>http://{phone.ip}:8888</T>  ·  PIN <T kind="label" weight="bold" color={colors.text}>{phone.pin}</T>
                    </T>
                  ) : null}
                  <View style={{ flexDirection: 'row', gap: 10, marginTop: 6 }}>
                    <Pressable hasTVPreferredFocus onFocus={() => railFocus('Agregar lista con el control')} onPress={nav.add} style={({ focused: f }) => [styles.wBtn, f && styles.focus]}>
                      {({ focused: f }) => <T kind="label" weight="bold" color={f ? colors.onAccent : colors.text}>Agregar con el control</T>}
                    </Pressable>
                    <Pressable onFocus={() => railFocus('Ajustes')} onPress={nav.settings} style={({ focused: f }) => [styles.wBtn, f && styles.focus]}>
                      {({ focused: f }) => <T kind="label" weight="bold" color={f ? colors.onAccent : colors.text}>Ajustes</T>}
                    </Pressable>
                  </View>
                </View>
              ) : EMPTY}
            />
            </TrapV>
            {nowX > TV.chanW && <View pointerEvents="none" style={[styles.nowLine, { left: nowX, top: TV.timeH - 4 }]} />}
          </View>
        </View>
      </View>

      {/* ===== Video: el mismo en la vista previa y en pantalla completa ===== */}
      {channel && prefs && (
        <View style={full ? StyleSheet.absoluteFill : [styles.previewVideo, previewRect]} pointerEvents="none">
          <TvVideo ref={video} key={audioSwFor(channel) ? 'sw' : 'hw'} audioSw={audioSwFor(channel)} channel={channel}
            engine={engineFor(channel.key, prefs.engine)} buffer={chanPref(channel.key).buffer ?? prefs.buffer}
            audioLang={prefs.audioLang} subLang={prefs.subLang} afr={prefs.afr === 'on' && full} fit={fitFor(channel.key)}
            paused={!!ts?.pausedAt || livePaused} style={StyleSheet.absoluteFill}
            override={ts ? { url: `http://127.0.0.1:${PHONE_PORT}/ts?id=${ts.id}&from=${ts.from}`, format: 'ts' } : (catchup?.target ?? null)}
            onStatus={(s) => {
              setStatus(s);
              if (s.exoError) setExoErr(s.exoError);
              // mpv: la calidad llega un momento después de arrancar.
              if (s.badges) {
                setBadges(s.badges);
                if (s.info) setTech(s.info);
              }
              // Automático: si este canal solo abrió con mpv, se recuerda para abrirlo directo la próxima vez.
              if (s.engine === 'mpv' && s.state === 'playing' && prefs.engine === 'auto' && !chanPref(channel.key).engine) void learnEngine(channel.key, 'mpv');
              if (ts && s.state === 'error') {
                stopTs();
                flash('La pausa en vivo se perdió; de vuelta al vivo');
              }
            }} />
          {status && (status.state === 'loading' || status.state === 'error') && (
            <View style={styles.center}>
              <View style={[styles.msg, !full && { padding: 8, maxWidth: TV.previewW - 16 }]}>
                <T kind={full ? 'body' : 'caption'} weight="bold" style={{ textAlign: 'center' }}>{status.message ?? `${channel.name} · conectando…`}</T>
                {full && status.state === 'error' ? <T kind="caption" color={colors.textSecondary} style={{ textAlign: 'center', marginTop: 4 }}>OK = cambiar de motor o abrir en un reproductor externo · → = ver el motivo</T> : null}
              </View>
            </View>
          )}
        </View>
      )}
      {/* Esquinas: EN VIVO a la izquierda y la hora a la derecha (con la información o los controles abiertos). */}
      {full && channel && (layer === 'info' || layer === 'menu') ? (
        <>
          {!ts && !livePaused ? (
            <View style={[styles.corner, { left: 24 }]} pointerEvents="none">
              {catchup ? <T kind="label" weight="bold" color={colors.accent}>PROGRAMA PASADO</T> : <View style={styles.live}><View style={styles.dot} /><T kind="caption" weight="bold">EN VIVO</T></View>}
            </View>
          ) : null}
          <View style={[styles.corner, { right: 24 }]} pointerEvents="none">
            <T kind="title" weight="bold" style={{ fontVariant: ['tabular-nums'] }}>{hhmm(now)}</T>
          </View>
        </>
      ) : null}
      {full && (ts || livePaused) ? (
        <View style={styles.tsBadge} pointerEvents="none">
          <T kind="label" weight="bold">
            {pausedNow ? '⏸ En pausa' : '▶ Atrasado'}
            {ts ? ` · ${Math.max(0, Math.round((ts.behind + (ts.pausedAt ? Date.now() - ts.pausedAt : 0)) / 60000))} min` : ''}
          </T>
          <T kind="caption" color={colors.textSecondary}>{ts ? 'OK = controles (⏪ ⏩ · Volver al vivo)' : 'OK = controles'}</T>
        </View>
      ) : null}
      {full && audioOnly && channel ? (
        <View style={[StyleSheet.absoluteFill, { backgroundColor: '#000', alignItems: 'center', justifyContent: 'center', gap: 6 }]} pointerEvents="none">
          <T kind="title" weight="bold">🔊 Solo audio · {channel.name}</T>
          <T kind="caption" color={colors.textSecondary}>Mantén OK → "Mostrar imagen"</T>
        </View>
      ) : null}

      {/* ===== Pantalla completa: información del canal abajo y, con OK, los controles ===== */}
      {full && channel && (layer === 'info' || layer === 'details' || layer === 'menu') && (
        <>
          <Fade edge="bottom" height={layer === 'menu' ? 250 : 200} />
          <View style={[styles.banner, layer === 'menu' && { bottom: 112 }]} pointerEvents="none">
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            {channel.logo ? <Image source={{ uri: channel.logo }} style={styles.bannerLogo} resizeMode="contain" /> : null}
            <T kind="body" weight="bold" style={{ flex: 1 }} lines={1}>{playing ? numOf(channel, playing.index) : ''}  {channel.name}{isFav(channel) ? '  ★' : ''}</T>
          </View>
          {catchup ? (
            <T kind="label" weight="bold" color={colors.accent} lines={1}>PROGRAMA PASADO · {hhmm(catchup.p.start)} – {hhmm(catchup.p.end)}  {catchup.p.title}  ·  Atrás = volver al vivo</T>
          ) : null}
          {cur && !catchup ? (
            <>
              <T kind="label" weight="bold" lines={1}>{cur.title}</T>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <T kind="caption" color={colors.textSecondary}>{hhmm(cur.start)} – {hhmm(cur.end)}</T>
                <View style={[styles.bar, { flex: 1 }]}><View style={[styles.barFill, { width: `${pct(cur)}%` }]} /></View>
                <T kind="caption" color={colors.textSecondary}>{Math.max(0, Math.round((cur.end - now) / MIN))} min</T>
              </View>
            </>
          ) : (
            <T kind="caption" color={colors.textSecondary}>Sin información de guía</T>
          )}
          {next[0] ? <T kind="caption" color={colors.textSecondary} lines={1}>Después · {hhmm(next[0].start)}  {next[0].title}</T> : null}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 }}>
            {badges.map((b) => (
              <View key={b} style={styles.badge}><T kind="caption" weight="bold">{b}</T></View>
            ))}
            <T kind="caption" color={colors.textTertiary} lines={1} style={{ flex: 1 }}>
              {layer === 'menu' ? `Motor: ${ENGINE_SHORT[engineFor(channel.key, prefs?.engine ?? 'auto')]} · Atrás = ocultar` : 'OK = controles · ← canales · → programación · Atrás = guía'}
            </T>
          </View>
        </View>
        </>
      )}

      {/* Controles: pocos botones; lo demás en "Más" (panel a la derecha). El nombre sale al seleccionarlos. */}
      {full && channel && layer === 'menu' && (
        <FocusTrap style={styles.ctlRow}>
          {ts ? <CtlButton icon="replay" label="−10 s" onPress={() => tsSeek(-10)} /> : null}
          <CtlButton big first icon={pausedNow ? 'play' : 'pause'} label={pausedNow ? 'Reproducir' : 'Pausa'} onPress={() => void pauseToggle(channel)} />
          {ts ? <CtlButton icon="forward" label="+10 s" onPress={() => tsSeek(10)} /> : null}
          {ts ? <CtlButton icon="live" label="Volver al vivo" onPress={() => { stopTs(); flash('En vivo'); }} /> : null}
          <View style={{ width: 28 }} />
          <CtlButton icon={isFav(channel) ? 'starFilled' : 'star'} label={isFav(channel) ? 'Quitar de favoritos' : 'Favorito'} active={isFav(channel)} onPress={() => void toggleFav(channel)} />
          <CtlButton icon="dvr" label={recLive.has(channel.key) ? 'Detener grabación' : 'Grabar'} active={recLive.has(channel.key)} onPress={() => void recToggle(channel, cur ?? null)} />
          <CtlButton icon="multi" label="Multivista" onPress={() => openMulti(channel)} />
          <CtlButton icon="aspect" label={`Imagen: ${FIT_LABEL[fitFor(channel.key)]}`} active={sheet === 'image'} onPress={() => setSheet('image')} />
          <CtlButton icon="settings" label="Más" active={sheet === 'more'} onPress={() => { void loadTracks(); setSheet('more'); }} />
        </FocusTrap>
      )}

      {full && channel && layer === 'menu' && sheet === 'image' && (
        <Sheet title="Imagen" hint="Se recuerda para este canal · Atrás = cerrar">
          <SheetList>
            {FITS.map((f) => (
              <SheetRow key={f} first={fitFor(channel.key) === f} label={FIT_LABEL[f]} on={fitFor(channel.key) === f} onPress={() => void setFit(channel.key, f).then(() => setNow(Date.now()))} />
            ))}
          </SheetList>
        </Sheet>
      )}

      {full && channel && layer === 'menu' && sheet === 'more' && prefs && (
        <Sheet title="Más opciones" hint="OK cambia la opción · Atrás = cerrar">
          <SheetList>
            <SheetRow first label="Idioma" value={avTracks?.audio.find((t) => t.selected)?.label ?? (avTracks?.audio.length ? '—' : 'solo uno')} onPress={() => nextTrack('audio')} />
            <SheetRow label="Subtítulos" value={avTracks?.subs.find((t) => t.selected)?.label ?? (avTracks?.subs.length ? 'no' : 'no hay')} onPress={() => nextTrack('subs')} />
            <SheetRow label="Solo audio" value={audioOnly ? 'sí' : 'no'} onPress={() => { setAudioOnly(!audioOnly); setNow(Date.now()); }} />
            <SheetRow label="Abrir en reproductor externo" onPress={() => void external(channel)} />
            <T kind="caption" weight="bold" color={colors.textSecondary} style={{ marginTop: 12, marginBottom: 4 }}>ESTE CANAL</T>
            <SheetRow label="Motor" value={motorLabel(channel)} onPress={() => void setChanPref(channel.key, { engine: cycleOpt(['auto', 'exo', 'mpv'] as const, chanPref(channel.key).engine), learned: undefined }).then(() => setNow(Date.now()))} />
            <SheetRow label="Buffer" value={chanPref(channel.key).buffer ? BUFFER_LABEL[chanPref(channel.key).buffer!] : 'como Ajustes'} onPress={() => void setChanPref(channel.key, { buffer: cycleOpt(['none', 'low', 'mid', 'high'] as const, chanPref(channel.key).buffer) }).then(() => setNow(Date.now()))} />
            <SheetRow label="Audio por" value={chanPref(channel.key).decode ? DECODE_LABEL[chanPref(channel.key).decode!] : 'como Ajustes'} onPress={() => void setChanPref(channel.key, { decode: cycleOpt(['tv', 'sw'] as const, chanPref(channel.key).decode) }).then(() => setNow(Date.now()))} />
            <T kind="caption" weight="bold" color={colors.textSecondary} style={{ marginTop: 12, marginBottom: 4 }}>OTROS</T>
            <SheetRow label="Dormir" value={sleepLabel().replace(/^Dormir:?\s*/i, '')} onPress={() => { cycleSleep(); setNow(Date.now()); }} />
            <SheetRow label="Información técnica" onPress={() => { setSheet(null); setLayer('details'); }} />
          </SheetList>
        </Sheet>
      )}

      {full && channel && layer === 'details' && (
        <View style={[styles.leftPanel, { maxHeight: 380, overflow: 'hidden' }]}>
          <T kind="caption" color={colors.textSecondary} lines={1}>{playing ? numOf(channel, playing.index) : ''} · {channel.name}</T>
          {cur ? (
            <>
              <T kind="caption" weight="bold" color={colors.accent}>AHORA · {hhmm(cur.start)} – {hhmm(cur.end)}</T>
              <T kind="body" weight="bold" lines={2}>{cur.title}</T>
              {cur.description ? <T kind="caption" color={colors.textSecondary} lines={6}>{cur.description}</T> : null}
            </>
          ) : (
            <T kind="caption" color={colors.textSecondary}>Sin información de guía.</T>
          )}
          {next.map((p) => <T key={p.start} kind="caption" lines={1}>{hhmm(p.start)}  {p.title}</T>)}
          <View style={{ height: 1, backgroundColor: colors.hover, marginVertical: 6 }} />
          <T kind="caption" color={colors.textSecondary}>{status?.info ?? 'Cargando datos del video…'}</T>
          {prefs ? <T kind="caption" color={colors.textSecondary}>Motor: {ENGINE_LABEL[prefs.engine]} · Buffer: {BUFFER_LABEL[prefs.buffer]}</T> : null}
          {exoErr ? <T kind="caption" color={colors.warning} lines={5}>ExoPlayer: {exoErr}</T> : null}
          <T kind="caption" color={colors.textTertiary}>Última tecla: {lastKey || '—'}</T>
        </View>
      )}

      {full && (layer === 'list' || layer === 'groups') && (
        <FocusTrap style={styles.side}>
          {layer === 'groups' && (
            <View style={styles.col}>
              <T kind="caption" weight="bold" color={colors.textSecondary} style={styles.colHead}>GRUPOS · → canales · Atrás = cerrar</T>
              <FlatList
                ref={sideList as never}
                style={{ height: H - 44 - 48 }} // altura fija: con flex la lista no se dibujaba en la TV
                // Igual que en la guía: cada lista con su encabezado (OK = abrir/cerrar) y sus grupos debajo.
                data={groupEntries}
                keyExtractor={(e) => (e.kind === 'source' ? `s:${e.id}` : e.g.id)}
                getItemLayout={SIDE_LAYOUT}
                // Se abre ya colocada en el grupo del que saliste (si no, esa fila aún no existe y la
                // selección se iba a la primera).
                initialScrollIndex={sideStart > 3 ? sideStart - 3 : undefined}
                onScrollToIndexFailed={() => {}}
                renderItem={({ item: e, index: i }) => {
                  const aimed = sideFocus.armed && (sideAim !== null ? i === sideAim : i === sideStart);
                  const onFocus = () => { sideFocus.disarm(); sideIdx.current = i; };
                  return e.kind === 'source' ? (
                    <Pressable hasTVPreferredFocus={aimed} onFocus={onFocus} onPress={() => setOpenSrc((o) => ({ ...o, [e.id]: !o[e.id] }))}
                      style={({ focused: f }) => [styles.sRow, f && styles.focus]}>
                      {({ focused: f }) => (
                        <>
                          <T kind="label" weight="bold" lines={1} style={{ flex: 1 }} color={f ? colors.onAccent : colors.text}>{e.name}</T>
                          <Icon name={e.open ? 'chevronDown' : 'chevron'} size={14} color={f ? colors.onAccent : colors.textSecondary} />
                        </>
                      )}
                    </Pressable>
                  ) : (
                    <Pressable hasTVPreferredFocus={aimed} onFocus={onFocus} onPress={() => void pickListGroup(e.g)}
                      style={({ focused: f }) => [styles.sRow, e.indent && { paddingLeft: 18 }, f && styles.focus, !f && e.g.id === listGroupId && styles.on]}>
                      {({ focused: f }) => (
                        <>
                          <T kind="label" weight="semibold" lines={1} style={{ flex: 1 }} color={f ? colors.onAccent : colors.text}>{e.g.name}</T>
                          <T kind="caption" color={f ? colors.onAccent : colors.textTertiary}>{e.g.count}</T>
                        </>
                      )}
                    </Pressable>
                  );
                }}
              />
            </View>
          )}
          {layer === 'list' && (<View style={styles.col}>
            <T kind="caption" weight="bold" color={colors.textSecondary} style={styles.colHead} lines={1}>
              {(allGroups.find((g) => g.id === listGroupId)?.name ?? 'CANALES').toUpperCase()} · ← grupos
            </T>
            <FlatList
              ref={sideList as never}
              style={{ height: H - 44 - 48 }} // altura fija: con flex la lista no se dibujaba en la TV
              data={listChannels}
              keyExtractor={chKey}
              initialScrollIndex={listIdx > 3 ? listIdx - 3 : undefined}
              getItemLayout={LIST_LAYOUT}
              onScrollToIndexFailed={() => {}}
              extraData={[listProgs, extra]}
              onViewableItemsChanged={onViewable}
              viewabilityConfig={VIEWABILITY}
              windowSize={5}
              renderItem={({ item, index: i }) => {
                const p = nowOf(listProgs.get(item.key) ?? extra.get(item.key) ?? []);
                const on = item.key === channel?.key;
                return (
                  <Pressable focusable={layer === 'list'} hasTVPreferredFocus={sideFocus.armed && layer === 'list' && (sideAim !== null ? i === sideAim : listIdx >= 0 ? i === listIdx : i === 0)} onFocus={() => { sideFocus.disarm(); sideIdx.current = i; }}
                    onPress={() => { play(listChannels, i, listGroupId); showInfo(); }}
                    style={({ focused: f }) => [styles.lRow, f && styles.focus]}>
                    {({ focused: f }) => (
                      <>
                        <T kind="caption" color={f ? colors.onAccent : colors.textSecondary} style={{ width: 30, textAlign: 'right' }}>{numOf(item, i)}</T>
                        {/* Logo del canal (de la lista o, si no trae, de la guía), igual que en la guía. */}
                        {item.logo ? <Image source={{ uri: item.logo }} style={styles.logo} resizeMode="contain" /> : <View style={styles.logo} />}
                        <View style={{ flex: 1 }}>
                          <T kind="label" weight="bold" lines={1} color={f ? colors.onAccent : on ? colors.accent : colors.text}>{item.name}</T>
                          <T kind="caption" lines={1} color={f ? colors.onAccent : colors.textSecondary}>{p ? `${hhmm(p.start)} · ${p.title}` : 'Sin guía'}</T>
                        </View>
                      </>
                    )}
                  </Pressable>
                );
              }}
            />
          </View>)}
        </FocusTrap>
      )}

      {/* ===== Menú del canal en la guía ===== */}
      {(progCh || (!full && (groupMenu || guideMenu))) ? <View style={styles.backdrop} pointerEvents="none" /> : null}
      {progCh && (
        <FocusTrap style={styles.sheet}>
          <T kind="body" weight="bold" lines={1}>{progCh.number ?? ''}  {progCh.name}</T>
          <T kind="caption" color={colors.textSecondary} style={{ marginBottom: 6 }}>
            OK: ahora = ver · después = recordatorio{progCh.catchup_days > 0 && progCh.source_type === 'xtream' ? ` · antes = ver programa pasado (${progCh.catchup_days} días)` : ''}
          </T>
          {progList === null ? <T kind="caption" color={colors.textSecondary}>Cargando…</T> : progList.length === 0 ? (
            <T kind="caption" color={colors.textSecondary}>Este canal no tiene guía.</T>
          ) : (
            <FlatList
              style={{ height: H - 100 - 40 }}
              data={progList}
              keyExtractor={(p) => String(p.start)}
              initialScrollIndex={Math.max(0, progList.findIndex((p) => p.end > now) - 2)}
              getItemLayout={(_d, i) => ({ length: 46, offset: 46 * i, index: i })}
              onScrollToIndexFailed={() => {}}
              renderItem={({ item: p, index: i }) => {
                const liveP = p.start <= now && p.end > now;
                const past = p.end <= now;
                const rem = remKeys.has(reminderId(progCh.key, p.start));
                const cu = past && canCatchup(progCh, p, now);
                const firstLive = progList.findIndex((x) => x.end > now);
                const day = new Date(p.start).toLocaleDateString('es-MX', { weekday: 'short', day: 'numeric' });
                return (
                  <Pressable hasTVPreferredFocus={progFocus.armed && i === firstLive} onFocus={progFocus.disarm} onPress={() => void onProg(progCh, p)} style={({ focused: f }) => [styles.pRow, f && styles.focus]}>
                    {({ focused: f }) => (
                      <>
                        <View style={{ width: 62 }}>
                          <T kind="caption" color={f ? colors.onAccent : colors.textTertiary}>{day}</T>
                          <T kind="label" weight="bold" color={f ? colors.onAccent : past && !cu ? colors.textTertiary : colors.text}>{hhmm(p.start)}</T>
                        </View>
                        <T kind="label" weight={liveP ? 'bold' : 'semibold'} lines={2} style={{ flex: 1 }} color={f ? colors.onAccent : past && !cu ? colors.textTertiary : colors.text}>{p.title}</T>
                        {liveP ? <T kind="caption" weight="bold" color={f ? colors.onAccent : colors.live}>AHORA</T> : null}
                        {cu ? <T kind="caption" weight="bold" color={f ? colors.onAccent : colors.accent}>VER</T> : null}
                        {rem ? <T kind="caption" weight="bold" color={f ? colors.onAccent : colors.accent}>AVISO</T> : null}
                        {recSet.has(`${progCh.key}@${p.start}`) ? <T kind="caption" weight="bold" color={f ? colors.onAccent : colors.live}>⏺ GRABAR</T> : null}
                      </>
                    )}
                  </Pressable>
                );
              }}
            />
          )}
        </FocusTrap>
      )}

      {!full && groupMenu && (
        <FocusTrap style={styles.sheet}>
          <T kind="body" weight="bold" lines={2} style={{ marginBottom: 6 }}>Grupo: {groupMenu.name}</T>
          <MenuRow first label="Mover… (↑ ↓ y OK)" run={() => startMove({ kind: 'group', id: groupMenu.id, name: groupMenu.name })} />
          <MenuRow label="Cambiar nombre" run={() => startRename({ kind: 'group', g: groupMenu })} />
          <MenuRow label="Ocultar grupo" run={() => void hideGroup(groupMenu)} />
          <MenuRow label={isLocked('group', groupMenu.id) ? 'Quitar bloqueo' : 'Bloquear con PIN'} run={() => void toggleLock('group', groupMenu.id)} />
        </FocusTrap>
      )}

      {!full && guideMenu && (
        <FocusTrap style={styles.sheet}>
          <T kind="body" weight="bold" lines={2} style={{ marginBottom: 6 }}>{guideMenu.name}</T>
          {menuItems(guideMenu).map((m, i) => <MenuRow key={i} label={m.label} run={m.run} first={i === 0} />)}
        </FocusTrap>
      )}

      {!full && renaming && (
        <FocusTrap style={styles.sheet}>
          <T kind="body" weight="bold" lines={2} style={{ marginBottom: 6 }}>Cambiar nombre</T>
          <T kind="caption" color={colors.textSecondary}>
            En la lista se llama: {renaming.kind === 'channel' ? renaming.c.original_name ?? renaming.c.name : renaming.g.original_name ?? renaming.g.name}
          </T>
          <TextInput value={newName} onChangeText={setNewName} autoFocus maxLength={60} selectTextOnFocus
            onSubmitEditing={() => void saveRename(newName)} placeholderTextColor={colors.textSecondary} style={styles.renameInput} />
          <MenuRow label="Guardar" run={() => void saveRename(newName)} />
          <MenuRow label="Usar el nombre de la lista" run={() => void saveRename(null)} />
          <MenuRow label="Cancelar" run={() => setRenaming(null)} />
        </FocusTrap>
      )}

      {moving ? (
        <View style={styles.moveHint} pointerEvents="none">
          <T kind="label" weight="bold" color={colors.onAccent} style={{ textAlign: 'center' }}>Moviendo «{moving.name}» · ↑ ↓ para moverlo · OK para dejarlo aquí</T>
        </View>
      ) : null}

      {num ? <View style={styles.num} pointerEvents="none"><T kind="display" weight="bold">{num}</T></View> : null}
      {toast ? <View style={styles.toast} pointerEvents="none"><T kind="label" weight="bold" style={{ textAlign: 'center' }}>{toast}</T></View> : null}
    </View>
  );
}

function MenuRow({ label, run, first, color }: { label: string; run: () => void; first?: boolean; color?: string }) {
  return (
    <Pressable hasTVPreferredFocus={first} onPress={run} style={({ focused: f }) => [styles.mRow, f && styles.focus]}>
      {({ focused: f }) => <T kind="label" weight="semibold" color={f ? colors.onAccent : color ?? colors.text}>{label}</T>}
    </Pressable>
  );
}

const EMPTY = <T kind="label" color={colors.textSecondary} style={{ padding: 12 }}>Este grupo no tiene canales.</T>;

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  panel: { backgroundColor: colors.panel, borderRadius: radius.md, padding: 4 },
  rail: { width: 36, height: 36, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center' },
  railOn: { backgroundColor: colors.raised },
  gRow: { minHeight: 32, borderRadius: radius.sm, paddingHorizontal: 10, paddingVertical: 4, flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 1 },
  sRow: { height: SIDE_ROW - 2, borderRadius: radius.sm, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 2 },
  lRow: { height: 42, borderRadius: radius.sm, paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 2 },
  pRow: { height: 44, borderRadius: radius.sm, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 2 },
  mRow: { minHeight: 34, borderRadius: radius.sm, paddingHorizontal: 12, paddingVertical: 6, justifyContent: 'center', marginBottom: 1 },
  focus: { backgroundColor: colors.accent },
  on: { backgroundColor: colors.raised },
  preview: { backgroundColor: '#000', borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  previewVideo: { position: 'absolute', borderRadius: radius.md, overflow: 'hidden', backgroundColor: '#000' },
  gridRow: { height: TV.rowH, flexDirection: 'row', paddingVertical: 2 },
  chCell: { width: TV.chanW - 4, height: '100%', borderRadius: radius.sm, flexDirection: 'row', alignItems: 'center', gap: 6, paddingRight: 6, backgroundColor: colors.panel, marginRight: 4 },
  logo: { width: 30, height: 22 },
  bannerLogo: { width: 64, height: 40 },
  cell: { position: 'absolute', top: 0, bottom: 0, borderRadius: 3, backgroundColor: colors.panel, justifyContent: 'center', paddingHorizontal: 6 },
  cellLive: { backgroundColor: colors.raised },
  cellFocus: { borderWidth: 1.5, borderColor: colors.accent },
  nowLine: { position: 'absolute', bottom: 0, width: 2, backgroundColor: colors.accent, opacity: 0.8 },
  center: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  msg: { maxWidth: 560, padding: 14, borderRadius: radius.lg, backgroundColor: colors.overlayPanel },
  banner: { position: 'absolute', left: 48, width: 560, bottom: 24, gap: 3 },
  ctlRow: { position: 'absolute', left: 48, right: 48, bottom: 18, flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'center', gap: 4 },
  welcome: { margin: 8, padding: 18, gap: 6, borderRadius: radius.lg, backgroundColor: colors.panel },
  wBtn: { height: 32, paddingHorizontal: 14, borderRadius: radius.pill, backgroundColor: colors.raised, justifyContent: 'center' },
  chip: { height: 34, paddingHorizontal: 14, borderRadius: radius.pill, backgroundColor: colors.raised, justifyContent: 'center' },
  leftPanel: { position: 'absolute', left: 18, top: 18, width: 300, borderRadius: radius.lg, backgroundColor: '#0D0F12F2', padding: 12, gap: 2 },
  // Menús de la guía: panel a la derecha, de arriba abajo, con lo de atrás oscurecido.
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: '#00000066' },
  // Paneles flotantes (como antes): separados de las orillas y redondeados.
  sheet: { position: 'absolute', right: 16, top: 16, bottom: 16, width: 380, borderRadius: radius.xl, backgroundColor: '#14171CF2', paddingHorizontal: 16, paddingVertical: 14, gap: 2 },
  // Pantalla completa: una sola columna a la izquierda (grupos o canales, nunca las dos encimadas).
  side: { position: 'absolute', left: 16, top: 16, bottom: 16, width: 380, borderRadius: radius.xl, backgroundColor: '#0B0D10F2', paddingTop: 12, paddingBottom: 12, paddingHorizontal: 10 },
  col: { flex: 1 },
  colHead: { marginLeft: 8, marginBottom: 4 },
  live: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 8, height: 20, borderRadius: radius.pill, backgroundColor: '#FF5A4E33' },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.live },
  bar: { height: 4, borderRadius: 2, backgroundColor: colors.hover, overflow: 'hidden' },
  barFill: { height: 4, backgroundColor: colors.accent },
  num: { position: 'absolute', top: 20, right: 28, paddingHorizontal: 18, paddingVertical: 6, borderRadius: radius.md, backgroundColor: colors.overlayPanel },
  corner: { position: 'absolute', top: 20, paddingHorizontal: 12, paddingVertical: 6, borderRadius: radius.md, backgroundColor: colors.overlayPanel },
  badge: { paddingHorizontal: 7, paddingVertical: 1, borderRadius: 5, borderWidth: 1, borderColor: colors.textTertiary },
  tsBadge: { position: 'absolute', top: 20, left: 24, paddingHorizontal: 14, paddingVertical: 8, borderRadius: radius.md, backgroundColor: colors.overlayPanel },
  toast: { position: 'absolute', top: 20, alignSelf: 'center', maxWidth: 600, paddingHorizontal: 16, paddingVertical: 8, borderRadius: radius.pill, backgroundColor: colors.overlayPanel },
  moveHint: { position: 'absolute', bottom: 24, alignSelf: 'center', maxWidth: 760, paddingHorizontal: 18, paddingVertical: 10, borderRadius: radius.pill, backgroundColor: colors.accent },
  renameInput: { height: 44, borderRadius: radius.sm, backgroundColor: colors.raised, color: colors.text, paddingHorizontal: 12, fontSize: 16, marginVertical: 8 },
});
