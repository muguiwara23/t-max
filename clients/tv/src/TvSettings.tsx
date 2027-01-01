// Ajustes de T-Max TV: un mosaico de cuadros; cada uno abre su propia pantalla (Atrás regresa al mismo cuadro).
import { useEffect, useState } from 'react';
import { Alert, BackHandler, Dimensions, FlatList, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { invalidatePlaybackCache } from '@shared/data/playback';
import { IS_PRO } from '@shared/edition';
import { PRO_PLUGINS } from '@shared/edition-flag';
import TvPluginSettings from './TvPluginSettings';
import { deleteSource, getSecrets, listSources, saveSource, setSourceEnabled, sourceSummary, type Source } from '@shared/data/sources';
import { refreshSource } from '@shared/data/sync';
import { hiddenChannels, listGroups, setChannelHidden, setGroupHidden, type ChannelItem, type GroupItem } from '@shared/data/queries';
import { colors, font, radius } from '@shared/theme';
import Icon from '@shared/ui/Icon';
import { T } from '@shared/ui/kit';

import { PHONE_PORT, forgetRemotes } from './phone';
import { lockCount, onLocks, parentalPin } from './parental';
import { currentProfile, onProfile } from './profiles';
import { listPlugins, onPluginsChanged } from '@shared/data/plugins';
import { displayModes } from './afr';
import PinPad from './PinPad';
import TvDiag from './TvDiag';
import TvFamily from './TvFamily';
import { FocusStart, ON_OFF, TvOptions, TvTiles, labelled, type OptionRow, type Tile } from './TvOptions';
import TvListOptions from './TvListOptions';
import TvSubSettings from './TvSubSettings';
import TvVodSettings from './TvVodSettings';
import { TmaxTv } from '../modules/tmax-tv';
import { bootAllowed, getBootLaunch, getWatchNext, homeSupported, setBootLaunch, setWatchNext } from './homeScreen';
import { FocusTrap, useFirstFocus } from './ui';
import { afterRefresh } from './listPrefs';
import { clearCache, compactData, storageInfo, type StorageInfo } from './storage';
import { ACCENT_HEX, ACCENT_LABEL, AHEAD_LABEL, AUDIO_LABEL, AUTO_LABEL, BACK_LABEL, BUFFER_LABEL, ENGINE_SHORT, REMIND_LABEL, SORT_LABEL, SUB_LABEL, loadTvPrefs, onTvPrefs, options, setTvPref, type TvPrefs } from './tvPrefs';

function ago(ms: number | null): string {
  if (!ms) return 'nunca';
  const m = Math.round((Date.now() - ms) / 60000);
  if (m < 1) return 'hace un momento';
  if (m < 60) return `hace ${m} min`;
  const h = Math.round(m / 60);
  return h < 48 ? `hace ${h} h` : `hace ${Math.round(h / 24)} días`;
}

function Opt({ label, on, onPress, first, onFocus }: { label: string; on?: boolean; onPress: () => void; first?: boolean; onFocus?: () => void }) {
  return (
    <Pressable hasTVPreferredFocus={first} onFocus={onFocus} onPress={onPress} style={({ focused }) => [styles.opt, on && styles.optOn, focused && styles.optFocus]}>
      {({ focused }) => <T weight="bold" color={focused ? colors.onAccent : on ? colors.accent : colors.text}>{label}</T>}
    </Pressable>
  );
}

type Sec = 'lists' | 'channels' | 'guide' | 'play' | 'subs' | 'vod' | 'profiles' | 'parental' | 'plugins' | 'look' | 'phone' | 'boot' | 'storage' | 'diag' | 'about';
const WITH_ROWS: Sec[] = ['channels', 'guide', 'play', 'subs', 'look', 'boot'];
/** Pantalla a la que se regresa después de salir a «Agregar lista». */
let comeBack: Sec | null = null;
const LANG_HELP = ['Al abrir un canal, película o episodio se elige solo el audio y los subtítulos en ese idioma, si los trae.', 'Siempre puedes cambiarlos en el menú del video.'];
const LOOK_HELP = ['El color y el tamaño de letra nuevos se ven completos la próxima vez que abras T-Max TV.'];

/** Quién está viendo y cuánto hay bloqueado (para los cuadros). */
function useFamily() {
  const [v, setV] = useState({ name: currentProfile().name, pin: false, locks: lockCount() });
  useEffect(() => {
    const read = () => void parentalPin().then((x) => setV({ name: currentProfile().name, pin: !!x, locks: lockCount() })).catch(() => {});
    read();
    const a = onLocks(read);
    const b = onProfile(read);
    return () => { a(); b(); };
  }, []);
  return v;
}
function usePluginCount() {
  const [n, setN] = useState(0);
  useEffect(() => {
    const read = () => void listPlugins().then((l) => setN(l.length)).catch(() => {});
    read();
    return onPluginsChanged(read);
  }, []);
  return n;
}

export default function TvSettings({ version, phone, tvVersion, onBack, onAdd, onChanged, onCheckUpdate, onPickProfile, aimUpdate, onUpdateAimed }: {
  onCheckUpdate: () => void;
  /** Regresar la selección a "Buscar actualización" (al cerrar el aviso de versión nueva). */
  aimUpdate?: boolean;
  onUpdateAimed?: () => void;
  onPickProfile: () => void;
  version: number;
  phone: { ok: boolean; ip: string; pin: string };
  tvVersion: string;
  onBack: () => void;
  onAdd: () => void;
  onChanged: () => void;
}) {
  const [prefs, setPrefs] = useState<TvPrefs | null>(null);
  const hiddenFocus = useFirstFocus();
  // Cada cuadro abre su pantalla; al regresar, la selección vuelve al mismo cuadro.
  const [sec, setSec] = useState<Sec | null>(() => (aimUpdate ? 'about' : comeBack));
  const [aim, setAim] = useState<Sec | null>(null);
  useEffect(() => { comeBack = null; }, []);
  const open = (id: Sec) => { setAim(id); setSec(id); };
  const family = useFamily();
  const plugins = usePluginCount();
  const [pad, setPad] = useState<{ title: string; hint?: string; check: (pin: string) => boolean | Promise<boolean> } | null>(null);
  const [sources, setSources] = useState<Source[]>([]);
  const [busy, setBusy] = useState<Record<string, string>>({});
  const [hiddenG, setHiddenG] = useState<GroupItem[]>([]);
  const [hiddenC, setHiddenC] = useState<ChannelItem[]>([]);
  const [optFor, setOptFor] = useState<Source | null>(null);

  const [showHiddenC, setShowHiddenC] = useState(false);
  const [store, setStore] = useState<StorageInfo | null>(null);
  const reloadStore = () => {
    storageInfo().then(setStore).catch(() => setStore({ cacheMB: 0, dataMB: 0 }));
  };
  useEffect(reloadStore, []);

  const reloadHidden = () => {
    listGroups(null, { includeHidden: true })
      .then((g) => setHiddenG(g.sections.flatMap((s) => s.groups).filter((x) => x.hidden)))
      .catch(() => {});
    hiddenChannels().then(setHiddenC).catch(() => {});
  };
  useEffect(reloadHidden, [version]);

  useEffect(() => {
    loadTvPrefs().then(setPrefs).catch(() => {});
    return onTvPrefs(setPrefs);
  }, []);
  useEffect(() => {
    listSources().then(setSources).catch(() => {});
  }, [version]);
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (showHiddenC) setShowHiddenC(false);
      else if (sec) {
        setAim(sec);
        setSec(null);
      } else onBack();
      return true;
    });
    return () => sub.remove();
  }, [onBack, showHiddenC, sec]);

  const refresh = async (s: Source) => {
    setBusy((b) => ({ ...b, [s.id]: 'Actualizando…' }));
    await refreshSource(s, (m) => setBusy((b) => ({ ...b, [s.id]: m }))).catch(() => {});
    await afterRefresh(s.id).catch(() => {});
    invalidatePlaybackCache();
    setBusy((b) => {
      const { [s.id]: _, ...rest } = b;
      return rest;
    });
    setSources(await listSources());
    onChanged();
  };

  const remove = (s: Source) =>
    Alert.alert('Borrar fuente', `¿Borrar «${s.name}» y sus canales de esta TV?`, [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Borrar', style: 'destructive', onPress: async () => { await deleteSource(s.id); invalidatePlaybackCache(); setSources(await listSources()); onChanged(); } },
    ]);

  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  const bad = sources.filter((x) => x.enabled && x.lastResult === 'error').length;
  const hidden = hiddenG.length + hiddenC.length;
  const tiles: Tile<Sec>[] = ([
    { id: 'lists', icon: 'list', title: 'Listas', sub: `${plural(sources.length, 'lista', 'listas')}${prefs ? ` · ${prefs.auto === 'manual' ? 'a mano' : `cada ${prefs.auto} h`}` : ''}` },
    { id: 'channels', icon: 'live', title: 'Canales y grupos', sub: hidden ? `Número, orden · ${plural(hidden, 'oculto', 'ocultos')}` : 'Número, orden y ocultos' },
    { id: 'guide', icon: 'guide', title: 'Guía', sub: prefs ? `${AHEAD_LABEL[prefs.guideAhead]} · aviso ${REMIND_LABEL[prefs.remindBefore].toLowerCase()}` : 'Días y recordatorios' },
    { id: 'play', icon: 'playCircle', title: 'Reproducción', sub: prefs ? `${ENGINE_SHORT[prefs.engine]} · ${prefs.buffer === 'none' ? 'sin buffer' : `buffer ${BUFFER_LABEL[prefs.buffer].toLowerCase()}`}` : 'Motor, buffer y AFR' },
    { id: 'subs', icon: 'subtitles', title: 'Subtítulos', sub: 'Idioma, tamaño y color' },
    { id: 'vod', icon: 'movies', title: 'Películas y series', sub: 'Inicio, Top 10 y Trakt' },
    { id: 'profiles', icon: 'person', title: 'Perfiles', sub: `Viendo: ${family.name}` },
    { id: 'parental', icon: 'lock', title: 'Control parental', sub: family.pin ? `PIN puesto · ${plural(family.locks, 'bloqueo', 'bloqueos')}` : 'Sin PIN' },
    { id: 'plugins', icon: 'puzzle', title: 'Plugins', sub: plugins ? plural(plugins, 'instalado', 'instalados') : 'Ninguno todavía' },
    { id: 'look', icon: 'paint', title: 'Apariencia', sub: prefs ? `${ACCENT_LABEL[prefs.accent]} · letra ${prefs.fontSize === 'large' ? 'grande' : 'normal'}` : 'Color y letra' },
    { id: 'phone', icon: 'phone', title: 'Desde el celular', sub: IS_PRO ? 'Control remoto' : 'Listas, control y respaldo' },
    { id: 'boot', icon: 'power', title: 'Al encender', sub: prefs?.startFull === 'on' ? 'Abre en el último canal' : 'Abre en la guía' },
    { id: 'storage', icon: 'box', title: 'Espacio', sub: store ? `Caché ${store.cacheMB} MB` : 'Calculando…' },
    { id: 'diag', icon: 'pulse', title: 'Diagnóstico', sub: bad ? plural(bad, 'lista con error', 'listas con error') : sources.length ? 'Las listas están bien' : 'Conexión y avisos' },
    { id: 'about', icon: 'info', title: 'Acerca de', sub: `Versión ${tvVersion}` },
  ] as Tile<Sec>[]).filter((t) => t.id !== 'plugins' || !IS_PRO || PRO_PLUGINS.length > 0);
  const tile = tiles.find((t) => t.id === sec);

  /** Una fila que guarda su preferencia. */
  const row = <K extends keyof TvPrefs>(p: TvPrefs, id: K, label: string, opts: OptionRow['options'], help: OptionRow['help'], after?: () => void): OptionRow => ({
    id, label, options: opts, value: String(p[id]), help,
    onPick: (v) => void setTvPref(id, v as TvPrefs[K]).then(() => after?.()),
  });

  const body = (id: Sec) => {
    if (id === 'profiles' || id === 'parental') return <TvFamily only={id} askPin={(title, hint, check) => setPad({ title, hint, check })} onPickProfile={onPickProfile} />;
    if (id === 'vod') return <TvVodSettings onChanged={onChanged} />;
    if (id === 'plugins') return <TvPluginSettings />;
    if (id === 'diag') return <TvDiag />;
    if (id === 'about') return (
      <View style={styles.card}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <T color={colors.textSecondary} style={{ flex: 1 }}>Versión {tvVersion}.{IS_PRO ? ' Las listas vienen incluidas.' : ' Se revisa sola una vez al día si hay una nueva.'}</T>
          {!IS_PRO && <Opt label="Buscar actualización" first={aimUpdate} onFocus={() => aimUpdate && onUpdateAimed?.()} onPress={onCheckUpdate} />}
        </View>
        <T color={colors.textSecondary}>{IS_PRO ? 'T-MaxPro TV' : 'T-Max TV'} {tvVersion} · Software libre (GPL-3.0). Todo corre en esta TV: sin cuentas ni servidores de T-Max.</T>
      </View>
    );
    if (id === 'storage') return (
      <View style={styles.card}>
        <T color={colors.textSecondary}>
          {store ? `Caché (carteles, logotipos): ${store.cacheMB} MB · Listas y guía: ${store.dataMB} MB` : 'Calculando…'}
        </T>
        <T kind="caption" color={colors.textSecondary}>La app borra sola los instaladores de actualizaciones y la guía de hace más de 7 días.</T>
        <View style={styles.rowWrap}>
          <Opt label="Vaciar caché" onPress={() => void clearCache().then(reloadStore)} />
          <Opt label="Compactar listas y guía" onPress={() => { setStore(null); void compactData().then(reloadStore); }} />
        </View>
      </View>

    );
    if (id === 'phone') return (
      <View style={styles.card}>
        {phone.ok && phone.ip ? (
          <>
            <T color={colors.textSecondary}>Con el celular en el mismo Wi-Fi que la TV, abre esta dirección en el navegador:</T>
            <T kind="display" weight="bold" color={colors.accent}>http://{phone.ip}:{PHONE_PORT}</T>
            <T kind="title" weight="bold">PIN  {phone.pin}</T>
            <T color={colors.textSecondary}>Control remoto en el celular: <T weight="bold" color={colors.accent}>http://{phone.ip}:{PHONE_PORT}/control</T></T>
            <View style={styles.rowWrap}>
              <Opt label="Olvidar celulares vinculados" onPress={() => void forgetRemotes()} />
            </View>
            <T kind="caption" color={colors.textSecondary}>Solo funciona en tu red local y mientras T-Max TV está abierta. El PIN cambia cada vez que abres la app.</T>
          </>
        ) : (
          <T color={colors.textSecondary}>No se pudo abrir la página para el celular en esta TV. Agrega fuentes con el control.</T>
        )}
      </View>

    );
    const p = prefs;
    if (!p) return null;
    if (id === 'play') return (
      <TvOptions first rows={[
        row(p, 'engine', 'Motor de video', labelled(['auto', 'exo', 'mpv'] as const, ENGINE_SHORT), [
          'Quién reproduce los canales y las películas.',
          'Automático usa ExoPlayer y, si un canal no abre, prueba con mpv y lo recuerda.',
          'ExoPlayer usa el chip de video de la TV: es el más fluido y el que menos memoria usa.',
          'mpv abre más formatos raros y aguanta mejor las señales con fallas.',
        ]),
        row(p, 'buffer', 'Buffer', labelled(['none', 'low', 'mid', 'high'] as const, BUFFER_LABEL),
          ['Más buffer = menos cortes cuando la conexión es inestable, pero tarda más en arrancar y usa más memoria.', '«Sin buffer» arranca más rápido.']),
        row(p, 'mpvTolerant', 'Tolerante a fallas (mpv)', ON_OFF,
          ['Cuando un canal va por mpv: se reconecta solo si el servidor corta, tira los cuadros dañados y corrige los tiempos que llegan mal.', 'Si notas algo raro, apágalo: el siguiente canal ya abre como antes.']),
        row(p, 'decode', 'Audio', [{ v: 'tv', label: 'Lo decodifica la TV' }, { v: 'sw', label: 'Siempre por software' }],
          ['Si un canal no suena o el audio se corta (AC3, E-AC3, DTS), prueba «por software». El video siempre lo hace el chip de la TV.', 'También se puede elegir por canal en su menú.']),
        row(p, 'timeshift', 'Pausa en vivo', [{ v: 'on', label: 'Encendida' }, { v: 'off', label: 'Apagada' }],
          ['Al pausar un canal se guarda lo que llega (USB o memoria de la TV, máx. 60 min) y al dar Play sigue donde ibas, con ⏪ ⏩ y «Volver al vivo».', 'Se borra al cambiar de canal. Solo con ExoPlayer.']),
        row(p, 'afr', 'Cuadros automáticos (AFR)', ON_OFF,
          ['En pantalla completa la TV cambia a la frecuencia del video (24, 25, 30, 50 o 60 Hz) para que no se vea a tirones; al cambiar, la pantalla parpadea un segundo.', 'Solo funciona con ExoPlayer y si la pantalla ofrece esa frecuencia.', `Frecuencias de esta pantalla: ${displayModes().join(' · ') || 'no se pudieron leer'}`]),
      ]} />
    );
    if (id === 'subs') return (
      <>
        <TvOptions first rows={[
          row(p, 'audioLang', 'Idioma del audio', labelled(options('audioLang'), AUDIO_LABEL), LANG_HELP),
          row(p, 'subLang', 'Idioma de los subtítulos', labelled(options('subLang'), SUB_LABEL), LANG_HELP),
        ]} />
        <TvSubSettings />
      </>
    );
    if (id === 'channels') return (
      <>
        <TvOptions first rows={[
          row(p, 'numbering', 'Número de canal', [{ v: 'group', label: '1, 2, 3… en cada grupo' }, { v: 'list', label: 'El de la lista' }],
            ['«1, 2, 3…» empieza de nuevo en cada grupo. «El de la lista» usa el que manda tu proveedor (p. ej. 100.1).', 'Con los números del control se salta a ese canal.']),
          row(p, 'sort', 'Orden de canales', labelled(['list', 'name', 'number', 'manual'] as const, SORT_LABEL),
            ['Para todos los grupos. Un grupo puede tener el suyo: mantén OK sobre uno de sus canales → «Ordenar este grupo».', 'Manual: mantén OK sobre un canal → «Mover».'], onChanged),
        ]} />
        <View style={styles.card}>
          <T kind="title" weight="bold">Ocultos</T>
          <T color={colors.textSecondary}>
            {hiddenG.length} {hiddenG.length === 1 ? 'grupo oculto' : 'grupos ocultos'} · {hiddenC.length} {hiddenC.length === 1 ? 'canal oculto' : 'canales ocultos'}
          </T>
          <T kind="caption" color={colors.textSecondary}>Los grupos se muestran u ocultan en Ajustes → Listas → Opciones → Manejar grupos. Para ocultar un canal, mantén OK sobre él en la guía.</T>
          {hiddenC.length > 0 ? (
            <View style={styles.rowWrap}><Opt label={`Ver canales ocultos (${hiddenC.length})`} onPress={() => setShowHiddenC(true)} /></View>
          ) : null}
        </View>

      </>
    );
    if (id === 'guide') return (
      <TvOptions first rows={[
        row(p, 'guideBack', 'Programas pasados', labelled(options('guideBack'), BACK_LABEL),
          ['Cuánto se guarda de lo que ya pasó. Para ver programas pasados (Xtream) elige los días que guarda tu proveedor.', 'Más días = más espacio en la TV.'],
          () => void compactData().then(reloadStore).catch(() => {})),
        row(p, 'guideAhead', 'Programación adelante', labelled(options('guideAhead'), AHEAD_LABEL),
          ['Cuánto se guarda de lo que viene. Más días = más espacio y la guía tarda más en actualizarse.', 'Se aplica en la próxima actualización de las listas.']),
        row(p, 'remindBefore', 'Aviso de recordatorios', labelled(options('remindBefore'), REMIND_LABEL),
          ['Con cuánto tiempo te avisa antes de un programa.', 'Para poner un recordatorio: en la guía mantén OK sobre un canal → Programación → elige un programa que no ha empezado.']),
      ]} />
    );
    if (id === 'look') return (
      <>
        <TvOptions first rows={[
          row(p, 'accent', 'Color', options('accent').map((v) => ({ v, label: ACCENT_LABEL[v], color: ACCENT_HEX[v] })), LOOK_HELP),
          row(p, 'fontSize', 'Tamaño de letra', [{ v: 'normal', label: 'Normal' }, { v: 'large', label: 'Grande' }], LOOK_HELP),
        ]} />
        <View style={styles.rowWrap}><Opt label="Cerrar la app ahora para aplicarlo" onPress={() => BackHandler.exitApp()} /></View>
      </>
    );
    if (id === 'boot') return (
      <>
        <TvOptions first rows={[
          row(p, 'startFull', 'Al abrir la app', [{ v: 'off', label: 'Mostrar la guía' }, { v: 'on', label: 'Último canal' }],
            ['«Último canal» entra directo a pantalla completa con lo último que viste.']),
        ]} />
        <HomeScreenCard />
      </>
    );
    return (
      <>
        <View style={styles.card}>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <T kind="title" weight="bold" style={{ flex: 1 }}>Tus listas</T>
            {!IS_PRO && <Opt label="Agregar con el control" onPress={() => { comeBack = 'lists'; onAdd(); }} />}
          </View>
          {sources.length === 0 && <T color={colors.textSecondary}>Todavía no hay listas.</T>}
          {sources.map((s) => (
            <View key={s.id}>
              <View style={styles.src}>
                <View style={{ flex: 1, gap: 2 }}>
                  <T weight="bold" color={s.enabled ? colors.text : colors.textTertiary}>{s.name}  {!IS_PRO && <T kind="caption" color={colors.textTertiary}>{s.type.toUpperCase()}{s.enabled ? '' : ' · DESACTIVADA'}</T>}</T>
                  <T kind="caption" color={colors.textSecondary}>
                    {busy[s.id] ?? `Actualizada ${ago(s.lastRefresh)}${s.stats ? ` · ${sourceSummary(s)}` : ''}`}
                  </T>
                  {s.lastError && !busy[s.id] ? <T kind="caption" color={s.lastResult === 'error' ? colors.danger : colors.warning}>{s.lastError}</T> : null}
                  {s.type !== 'jellyfin' && s.stats && s.stats.programmes === 0 && !busy[s.id] ? (
                    <T kind="caption" color={colors.warning}>
                      {s.type === 'stalker' ? 'Sin guía XMLTV: la TV pide al portal la guía de cada canal. Puedes poner una guía externa en Opciones.' : 'Sin guía: la lista no indicó una guía XMLTV o no se pudo descargar. Puedes poner una en Opciones.'}
                    </T>
                  ) : null}
                </View>
                {!IS_PRO && <Opt label="Opciones" onPress={() => setOptFor(s)} />}
                <Opt label="Actualizar" onPress={() => void refresh(s)} />
              </View>
            </View>
          ))}
        </View>

        <TvOptions rows={[
          row(p, 'auto', 'Actualizar listas y guía', labelled(['manual', '6', '8', '12', '24'] as const, AUTO_LABEL),
            ['Se revisa al abrir la app y mientras está abierta; solo se actualizan las listas que ya pasaron ese tiempo.']),
        ]} />
      </>
    );
  };

  return (
    <View style={{ flex: 1 }}>
    {/* Con un panel abierto, los ajustes de atrás se esconden: así el foco no se escapa ni se encima nada. */}
    <ScrollView style={[{ flex: 1 }, (showHiddenC || optFor || pad) && { display: 'none' }]} contentContainerStyle={styles.wrap}>
      {!tile ? (
        <>
          <T kind="display" weight="bold" style={styles.h1}>Ajustes</T>
          <TvTiles tiles={tiles} aim={aim} onOpen={open} />
          <T kind="caption" color={colors.textSecondary}>Flechas = moverse · OK = abrir · Atrás = salir</T>
        </>
      ) : (
        <>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Icon name={tile.icon} size={28} color={colors.accent} />
            <T kind="display" weight="bold" style={styles.h1}>{tile.title}</T>
          </View>
          <FocusStart key={tile.id}>{body(tile.id)}</FocusStart>
          {WITH_ROWS.includes(tile.id) ? <T kind="caption" color={colors.textSecondary}>← → cambia el valor y se guarda solo · Atrás = regresar a los cuadros</T> : null}
        </>
      )}
    </ScrollView>
    {showHiddenC && (
      <FocusTrap style={styles.side}>
        <T kind="title" weight="bold">Canales ocultos</T>
        <T kind="caption" color={colors.textSecondary} style={{ marginBottom: 8 }}>OK = volver a mostrar · Atrás = cerrar</T>
        <FlatList
          style={{ height: Dimensions.get('window').height - 90 }}
          data={hiddenC}
          keyExtractor={(c) => c.key}
          renderItem={({ item: c, index }) => (
            <Pressable hasTVPreferredFocus={hiddenFocus.armed && index === 0} onFocus={hiddenFocus.disarm} onPress={() => { void setChannelHidden(c.key, false).then(() => { reloadHidden(); onChanged(); }); }}
              style={({ focused }) => [styles.hRow, focused && { backgroundColor: colors.accent }]}>
              {({ focused }) => <T kind="label" weight="semibold" lines={1} color={focused ? colors.onAccent : colors.text}>{c.number ?? ''}  {c.name}</T>}
            </Pressable>
          )}
        />
      </FocusTrap>
    )}
    {optFor && (
      <TvListOptions
        key={optFor.id}
        source={optFor}
        onClose={() => setOptFor(null)}
        onChanged={() => { void listSources().then(setSources); onChanged(); }}
        askPin={(title, hint, check) => setPad({ title, hint, check })}
        onRefresh={async (src) => { const fresh = (await listSources()).find((x) => x.id === src.id); if (fresh) await refresh(fresh); }}
      />
    )}
    {pad && (
      <PinPad
        key={pad.title}
        title={pad.title}
        hint={pad.hint}
        onCancel={() => setPad(null)}
        onSubmit={async (x) => {
          const ok = await pad.check(x);
          // check puede abrir otro PIN (p. ej. "escribe el actual" → "escribe el nuevo"): solo se cierra si no lo cambió.
          if (ok) setPad((cur) => (cur === pad ? null : cur));
          return ok;
        }}
      />
    )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingHorizontal: 48, paddingVertical: 28, gap: 18 },
  h1: { fontSize: 26, lineHeight: 32 },
  card: { backgroundColor: colors.panel, borderRadius: radius.xl, padding: 20, gap: 8 },
  rowWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  opt: { height: 42, paddingHorizontal: 18, borderRadius: radius.pill, backgroundColor: colors.raised, justifyContent: 'center' },
  optOn: { backgroundColor: colors.accentSoft },
  optFocus: { backgroundColor: colors.accent, transform: [{ scale: 1.05 }] },
  opts: { gap: 8, padding: 14, marginBottom: 6, borderRadius: radius.lg, backgroundColor: colors.raised },
  input: { flex: 1, height: 40, borderRadius: radius.md, backgroundColor: colors.panel, color: colors.text, paddingHorizontal: 14, fontFamily: font.medium, fontSize: 14 },
  side: { position: 'absolute', right: 0, top: 0, bottom: 0, width: 380, backgroundColor: '#15181D', padding: 18 },
  hRow: { minHeight: 40, borderRadius: radius.sm, paddingHorizontal: 10, justifyContent: 'center', marginBottom: 2 },
  src: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, borderTopWidth: 1, borderTopColor: colors.hover },
});

/**
 * Pantalla de inicio de Android TV: "Continuar viendo" del launcher y abrir T-Max al encender.
 * Las dos apagadas por defecto. Necesitan la app nativa 1.12.0 o más nueva.
 */
function HomeScreenCard() {
  const [wn, setWn] = useState<boolean | null>(null);
  const [boot, setBoot] = useState<boolean | null>(null);
  const [allowed, setAllowed] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    void getWatchNext().then(setWn);
    void getBootLaunch().then(setBoot);
    setAllowed(bootAllowed());
  }, []);
  if (!homeSupported() || wn === null || boot === null) return null;
  const pickBoot = (on: boolean) => {
    setBoot(on);
    void setBootLaunch(on);
    setAllowed(bootAllowed());
  };
  return (
    <View style={styles.card}>
      <T kind="title" weight="bold">Pantalla de inicio de la TV</T>
      <T kind="label" color={colors.textSecondary}>«Continuar viendo» en el inicio</T>
      <T kind="caption" color={colors.textSecondary}>
        Las películas y episodios que dejes a medias aparecen en la fila «Continuar viendo» de tu launcher (si la muestra,
        como Projectivy o ATV Launcher). Al elegir uno se abre T-Max en ese título. Todo queda en la TV.
      </T>
      <View style={styles.rowWrap}>
        <Opt label="Apagado" on={!wn} onPress={() => { setWn(false); void setWatchNext(false); }} />
        <Opt label="Encendido" on={wn} onPress={() => { setWn(true); void setWatchNext(true); }} />
      </View>
      <T kind="label" color={colors.textSecondary} style={{ marginTop: 8 }}>Abrir T-Max al encender la TV</T>
      <View style={styles.rowWrap}>
        <Opt label="Apagado" on={!boot} onPress={() => pickBoot(false)} />
        <Opt label="Encendido" on={boot} onPress={() => pickBoot(true)} />
      </View>
      {boot ? (
        allowed ? (
          <T kind="caption" color={colors.textSecondary}>
            Listo. Se abre al arrancar la TV y, si T-Max quedó abierto en segundo plano, al prender la pantalla.
          </T>
        ) : (
          <>
            <T kind="caption" color={colors.warning}>
              Falta un permiso: Android solo deja que una app se abra sola si tiene «Mostrar sobre otras apps».
            </T>
            <View style={styles.rowWrap}>
              <Opt label="Dar el permiso" onPress={() => {
                if (!TmaxTv?.openOverlaySettings?.()) setNote('Esta TV no tiene esa pantalla en Ajustes. Dalo desde la computadora (abajo).');
              }} />
              <Opt label="Ya lo di" onPress={() => setAllowed(bootAllowed())} />
            </View>
            <T kind="caption" color={colors.textTertiary}>
              Si tu TV no trae esa opción, una sola vez desde la computadora (con «Depuración por red» o USB):
              adb shell appops set {IS_PRO ? 'com.muguiwara23.tmax.tv.pro' : 'com.muguiwara23.tmax.tv'} SYSTEM_ALERT_WINDOW allow
            </T>
            {note ? <T kind="caption" color={colors.accent}>{note}</T> : null}
          </>
        )
      ) : null}
    </View>
  );
}
