// Ajustes de T-Max TV: reproducción (motor, buffer, orden), fuentes con su estado, configurar desde
// el celular y acerca de.
import { useEffect, useState } from 'react';
import { Alert, BackHandler, Dimensions, FlatList, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { invalidatePlaybackCache } from '@shared/data/playback';
import { IS_PRO } from '@shared/edition';
import { PRO_PLUGINS } from '@shared/edition-flag';
import TvPluginSettings from './TvPluginSettings';
import { deleteSource, getSecrets, listSources, saveSource, setSourceEnabled, type Source } from '@shared/data/sources';
import { refreshSource } from '@shared/data/sync';
import { hiddenChannels, listGroups, setChannelHidden, setGroupHidden, type ChannelItem, type GroupItem } from '@shared/data/queries';
import { colors, font, radius } from '@shared/theme';
import { T } from '@shared/ui/kit';

import { PHONE_PORT, forgetRemotes } from './phone';
import { displayModes } from './afr';
import PinPad from './PinPad';
import TvDiag from './TvDiag';
import TvFamily from './TvFamily';
import TvListOptions from './TvListOptions';
import TvVodSettings from './TvVodSettings';
import { TmaxTv } from '../modules/tmax-tv';
import { bootAllowed, getBootLaunch, getWatchNext, homeSupported, setBootLaunch, setWatchNext } from './homeScreen';
import { FocusTrap, useFirstFocus } from './ui';
import { afterRefresh } from './listPrefs';
import { clearCache, compactData, storageInfo, type StorageInfo } from './storage';
import { ACCENT_HEX, ACCENT_LABEL, AHEAD_LABEL, AUDIO_LABEL, AUTO_LABEL, BACK_LABEL, BUFFER_LABEL, ENGINE_LABEL, ENGINE_SHORT, REMIND_LABEL, SORT_LABEL, SUB_LABEL, loadTvPrefs, onTvPrefs, options, setTvPref, type TvPrefs } from './tvPrefs';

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
  // Ajustes por secciones: solo una abierta a la vez; se abren con OK.
  const [sec, setSec] = useState<'family' | 'play' | 'vod' | 'plugins' | 'lists' | 'diag' | null>(null);
  const [headAim, setHeadAim] = useState<string | null>(null);
  const toggle = (x: 'family' | 'play' | 'vod' | 'plugins' | 'lists' | 'diag') => setSec((c) => (c === x ? null : x));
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
        // Atrás con una sección abierta: se cierra y la selección vuelve a su encabezado.
        setHeadAim(sec);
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

  return (
    <View style={{ flex: 1 }}>
    {/* Con un panel abierto, los ajustes de atrás se esconden: así el foco no se escapa ni se encima nada. */}
    <ScrollView style={[{ flex: 1 }, (showHiddenC || optFor || pad) && { display: 'none' }]} contentContainerStyle={styles.wrap}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <T kind="display" weight="bold" style={{ flex: 1 }}>Ajustes</T>
        <Opt label="← Volver" onPress={onBack} />
      </View>

      <Section first title="Perfiles y control parental" summary="Quién está viendo, PIN y bloqueos" open={sec === 'family'} onToggle={() => toggle('family')} aim={headAim === 'family'} onAimed={() => setHeadAim(null)}>
        <TvFamily askPin={(title, hint, check) => setPad({ title, hint, check })} onPickProfile={onPickProfile} />
      </Section>

      {prefs && (
        <Section title="Reproducción, idioma y AFR" summary={`${ENGINE_SHORT[prefs.engine]} · buffer ${BUFFER_LABEL[prefs.buffer].toLowerCase()} · audio ${AUDIO_LABEL[prefs.audioLang].toLowerCase()} · AFR ${prefs.afr === 'on' ? 'encendido' : 'apagado'}`} open={sec === 'play'} onToggle={() => toggle('play')} aim={headAim === 'play'} onAimed={() => setHeadAim(null)}>
        <View style={styles.card}>
          <T kind="title" weight="bold">Reproducción</T>
          <T kind="label" color={colors.textSecondary}>Motor de video</T>
          <View style={styles.rowWrap}>
            {(['auto', 'exo', 'mpv'] as const).map((e) => <Opt key={e} label={ENGINE_LABEL[e]} on={prefs.engine === e} onPress={() => void setTvPref('engine', e)} />)}
          </View>
          <T kind="caption" color={colors.textSecondary}>ExoPlayer usa el chip de video de la TV (más fluido y con menos memoria). mpv abre más formatos raros. En Automático se intenta ExoPlayer y, si un canal no abre, mpv.</T>
          <T kind="label" color={colors.textSecondary} style={{ marginTop: 8 }}>mpv tolerante</T>
          <View style={styles.rowWrap}>
            <Opt label="Encendido" on={prefs.mpvTolerant !== 'off'} onPress={() => void setTvPref('mpvTolerant', 'on')} />
            <Opt label="Apagado" on={prefs.mpvTolerant === 'off'} onPress={() => void setTvPref('mpvTolerant', 'off')} />
          </View>
          <T kind="caption" color={colors.textSecondary}>Cuando un canal va por mpv: se reconecta solo si el servidor corta, tira los cuadros dañados y corrige los tiempos que llegan mal (como hace VLC). Si notas algo raro, apágalo: el siguiente canal ya abre como antes.</T>
          <T kind="label" color={colors.textSecondary} style={{ marginTop: 8 }}>Buffer</T>
          <View style={styles.rowWrap}>
            {(['none', 'low', 'mid', 'high'] as const).map((b) => <Opt key={b} label={BUFFER_LABEL[b]} on={prefs.buffer === b} onPress={() => void setTvPref('buffer', b)} />)}
          </View>
          <T kind="caption" color={colors.textSecondary}>Más buffer = menos cortes cuando la conexión es inestable, pero tarda más en arrancar y usa más memoria. "Sin buffer" arranca más rápido.</T>
          <T kind="label" color={colors.textSecondary} style={{ marginTop: 8 }}>Audio</T>
          <View style={styles.rowWrap}>
            <Opt label="Lo decodifica la TV" on={prefs.decode === 'tv'} onPress={() => void setTvPref('decode', 'tv')} />
            <Opt label="Siempre por software" on={prefs.decode === 'sw'} onPress={() => void setTvPref('decode', 'sw')} />
          </View>
          <T kind="caption" color={colors.textSecondary}>Si un canal no suena o el audio se corta (AC3, E-AC3, DTS), prueba "por software". El video siempre lo hace el chip de la TV. También se puede elegir por canal en su menú.</T>
          <T kind="label" color={colors.textSecondary} style={{ marginTop: 8 }}>Pausa en vivo</T>
          <View style={styles.rowWrap}>
            <Opt label="Encendida" on={prefs.timeshift === 'on'} onPress={() => void setTvPref('timeshift', 'on')} />
            <Opt label="Apagada" on={prefs.timeshift === 'off'} onPress={() => void setTvPref('timeshift', 'off')} />
          </View>
          <T kind="caption" color={colors.textSecondary}>Al pausar un canal se guarda lo que llega (USB o memoria de la TV, máx. 60 min) y al dar Play sigue donde ibas, con ⏪ ⏩ y "Volver al vivo". Se borra al cambiar de canal. Solo con ExoPlayer.</T>
        </View>

        <View style={styles.card}>
          <T kind="title" weight="bold">Idioma</T>
          <T kind="label" color={colors.textSecondary}>Audio</T>
          <View style={styles.rowWrap}>
            {options('audioLang').map((a) => <Opt key={a} label={AUDIO_LABEL[a]} on={prefs.audioLang === a} onPress={() => void setTvPref('audioLang', a)} />)}
          </View>
          <T kind="label" color={colors.textSecondary} style={{ marginTop: 8 }}>Subtítulos</T>
          <View style={styles.rowWrap}>
            {options('subLang').map((a) => <Opt key={a} label={SUB_LABEL[a]} on={prefs.subLang === a} onPress={() => void setTvPref('subLang', a)} />)}
          </View>
          <T kind="caption" color={colors.textSecondary}>Al abrir un canal, película o episodio se elige solo el audio y los subtítulos en ese idioma, si los trae. Siempre puedes cambiarlos en el menú del video.</T>
        </View>

        <View style={styles.card}>
          <T kind="title" weight="bold">Cuadros automáticos (AFR)</T>
          <View style={styles.rowWrap}>
            <Opt label="Apagado" on={prefs.afr === 'off'} onPress={() => void setTvPref('afr', 'off')} />
            <Opt label="Encendido" on={prefs.afr === 'on'} onPress={() => void setTvPref('afr', 'on')} />
          </View>
          <T kind="caption" color={colors.textSecondary}>
            En pantalla completa la TV cambia a la frecuencia del video (24, 25, 30, 50 o 60 Hz) para que no se vea a tirones; al cambiar, la pantalla parpadea un segundo. Solo funciona con ExoPlayer y si la pantalla ofrece esa frecuencia.
          </T>
          <T kind="caption" color={colors.textSecondary}>Frecuencias de esta pantalla: {displayModes().join(' · ') || 'no se pudieron leer'}</T>
        </View>
        </Section>
      )}

      <Section title="Películas y series" summary="Inicio nuevo o clásico · de dónde salen el Top 10 y los fondos (Cinemeta, TMDB o tu servidor)" open={sec === 'vod'} onToggle={() => toggle('vod')} aim={headAim === 'vod'} onAimed={() => setHeadAim(null)}>
        <TvVodSettings onChanged={onChanged} />
      </Section>

      {(!IS_PRO || PRO_PLUGINS.length > 0) && (
        <Section title="Plugins" summary={IS_PRO ? 'Integrados en esta app' : 'Agregar con la dirección del manifiesto · encender, apagar o quitar'} open={sec === 'plugins'} onToggle={() => toggle('plugins')} aim={headAim === 'plugins'} onAimed={() => setHeadAim(null)}>
          <TvPluginSettings />
        </Section>
      )}

      {prefs && (
        <Section title="Listas y app" summary={`${sources.length} ${sources.length === 1 ? 'lista' : 'listas'} · al abrir: ${prefs.startFull === 'on' ? 'último canal' : 'guía'} · guía, almacenamiento, celular, colores`} open={sec === 'lists'} onToggle={() => toggle('lists')} aim={headAim === 'lists'} onAimed={() => setHeadAim(null)}>
        <View style={styles.card}>
          <T kind="title" weight="bold">Al abrir la app</T>
          <View style={styles.rowWrap}>
            <Opt label="Mostrar la guía" on={prefs.startFull === 'off'} onPress={() => void setTvPref('startFull', 'off')} />
            <Opt label="Último canal en pantalla completa" on={prefs.startFull === 'on'} onPress={() => void setTvPref('startFull', 'on')} />
          </View>
        </View>

        <HomeScreenCard />

      <View style={styles.card}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <T kind="title" weight="bold" style={{ flex: 1 }}>{IS_PRO ? 'Listas' : 'Fuentes'}</T>
          {!IS_PRO && <Opt label="Agregar con el control" onPress={onAdd} />}
        </View>
        {sources.length === 0 && <T color={colors.textSecondary}>Todavía no hay fuentes.</T>}
        {sources.map((s) => (
          <View key={s.id}>
            <View style={styles.src}>
              <View style={{ flex: 1, gap: 2 }}>
                <T weight="bold" color={s.enabled ? colors.text : colors.textTertiary}>{s.name}  {!IS_PRO && <T kind="caption" color={colors.textTertiary}>{s.type.toUpperCase()}{s.enabled ? '' : ' · DESACTIVADA'}</T>}</T>
                <T kind="caption" color={colors.textSecondary}>
                  {busy[s.id] ?? `Actualizada ${ago(s.lastRefresh)}${s.stats ? ` · ${s.stats.channels} canales · ${s.stats.groups} grupos · guía: ${s.stats.programmes} programas` : ''}`}
                </T>
                {s.lastError && !busy[s.id] ? <T kind="caption" color={s.lastResult === 'error' ? colors.danger : colors.warning}>{s.lastError}</T> : null}
                {s.stats && s.stats.programmes === 0 && !busy[s.id] ? (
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

        <View style={styles.card}>
          <T kind="title" weight="bold">Canales y actualización</T>
          <T kind="label" color={colors.textSecondary}>Número de canal</T>
          <View style={styles.rowWrap}>
            <Opt label="1, 2, 3… en cada grupo" on={prefs.numbering === 'group'} onPress={() => void setTvPref('numbering', 'group')} />
            <Opt label="El de la lista (p. ej. 100.1)" on={prefs.numbering === 'list'} onPress={() => void setTvPref('numbering', 'list')} />
          </View>
          <T kind="label" color={colors.textSecondary} style={{ marginTop: 8 }}>Orden de canales</T>
          <View style={styles.rowWrap}>
            {(['list', 'name', 'number', 'manual'] as const).map((s) => <Opt key={s} label={SORT_LABEL[s]} on={prefs.sort === s} onPress={() => { void setTvPref('sort', s); onChanged(); }} />)}
          </View>
          <T kind="caption" color={colors.textSecondary}>Manual: en la guía mantén OK sobre un canal y usa "Mover arriba / abajo".</T>
          <T kind="label" color={colors.textSecondary} style={{ marginTop: 8 }}>Actualizar listas y guía automáticamente</T>
          <View style={styles.rowWrap}>
            {(['manual', '6', '8', '12', '24'] as const).map((a) => <Opt key={a} label={AUTO_LABEL[a]} on={prefs.auto === a} onPress={() => void setTvPref('auto', a)} />)}
          </View>
          <T kind="caption" color={colors.textSecondary}>Se revisa al abrir la app y mientras está abierta; solo se actualizan las listas que ya pasaron ese tiempo.</T>
        </View>

        <View style={styles.card}>
          <T kind="title" weight="bold">Guía</T>
          <T kind="label" color={colors.textSecondary}>Guardar programas pasados</T>
          <View style={styles.rowWrap}>
            {options('guideBack').map((k) => <Opt key={k} label={BACK_LABEL[k]} on={prefs.guideBack === k} onPress={() => { void setTvPref('guideBack', k).then(() => compactData()).then(reloadStore).catch(() => {}); }} />)}
          </View>
          <T kind="label" color={colors.textSecondary} style={{ marginTop: 8 }}>Guardar programación hacia adelante</T>
          <View style={styles.rowWrap}>
            {options('guideAhead').map((k) => <Opt key={k} label={AHEAD_LABEL[k]} on={prefs.guideAhead === k} onPress={() => void setTvPref('guideAhead', k)} />)}
          </View>
          <T kind="caption" color={colors.textSecondary}>Más días = más espacio en la TV y la guía tarda más en actualizarse. Para ver programas pasados (Xtream) elige los días que guarda tu proveedor. Se aplica en la próxima actualización de las listas.</T>
          <T kind="label" color={colors.textSecondary} style={{ marginTop: 8 }}>Aviso de recordatorios</T>
          <View style={styles.rowWrap}>
            {options('remindBefore').map((r) => <Opt key={r} label={REMIND_LABEL[r]} on={prefs.remindBefore === r} onPress={() => void setTvPref('remindBefore', r)} />)}
          </View>
          <T kind="caption" color={colors.textSecondary}>Para poner un recordatorio: en la guía mantén OK sobre un canal → Programación → elige un programa que no ha empezado.</T>
        </View>

        <View style={styles.card}>
          <T kind="title" weight="bold">Ocultos</T>
          <T color={colors.textSecondary}>
            {hiddenG.length} {hiddenG.length === 1 ? 'grupo oculto' : 'grupos ocultos'} · {hiddenC.length} {hiddenC.length === 1 ? 'canal oculto' : 'canales ocultos'}
          </T>
          <T kind="caption" color={colors.textSecondary}>Los grupos se muestran u ocultan en Fuentes → Opciones → Manejar grupos. Para ocultar un canal, mantén OK sobre él en la guía.</T>
          {hiddenC.length > 0 ? (
            <View style={styles.rowWrap}><Opt label={`Ver canales ocultos (${hiddenC.length})`} onPress={() => setShowHiddenC(true)} /></View>
          ) : null}
        </View>

        <View style={styles.card}>
          <T kind="title" weight="bold">Almacenamiento</T>
          <T color={colors.textSecondary}>
            {store ? `Caché (carteles, logotipos): ${store.cacheMB} MB · Listas y guía: ${store.dataMB} MB` : 'Calculando…'}
          </T>
          <T kind="caption" color={colors.textSecondary}>La app borra sola los instaladores de actualizaciones y la guía de hace más de 7 días.</T>
          <View style={styles.rowWrap}>
            <Opt label="Vaciar caché" onPress={() => void clearCache().then(reloadStore)} />
            <Opt label="Compactar listas y guía" onPress={() => { setStore(null); void compactData().then(reloadStore); }} />
          </View>
        </View>

      <View style={styles.card}>
        <T kind="title" weight="bold">Configurar desde el celular</T>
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

        <View style={styles.card}>
          <T kind="title" weight="bold">Colores y letra</T>
          <T kind="label" color={colors.textSecondary}>Tamaño de letra</T>
          <View style={styles.rowWrap}>
            <Opt label="Normal" on={prefs.fontSize === 'normal'} onPress={() => void setTvPref('fontSize', 'normal')} />
            <Opt label="Grande" on={prefs.fontSize === 'large'} onPress={() => void setTvPref('fontSize', 'large')} />
          </View>
          <T kind="label" color={colors.textSecondary}>Color</T>
          <View style={styles.rowWrap}>
            {options('accent').map((a) => (
              <Pressable key={a} onPress={() => void setTvPref('accent', a)} style={({ focused }) => [styles.opt, { flexDirection: 'row', alignItems: 'center', gap: 8 }, focused && { backgroundColor: colors.hover, borderColor: ACCENT_HEX[a], borderWidth: 2 }]}>
                <View style={{ width: 16, height: 16, borderRadius: 8, backgroundColor: ACCENT_HEX[a] }} />
                <T weight="bold" color={prefs.accent === a ? ACCENT_HEX[a] : colors.text}>{ACCENT_LABEL[a]}{prefs.accent === a ? '  ✓' : ''}</T>
              </Pressable>
            ))}
          </View>
          <T kind="caption" color={colors.textSecondary}>El color y el tamaño de letra nuevos se ven completos la próxima vez que abras T-Max TV.</T>
          <View style={styles.rowWrap}>
            <Opt label="Cerrar la app ahora para aplicarlo" onPress={() => BackHandler.exitApp()} />
          </View>
        </View>
        </Section>
      )}

      <Section title="Diagnóstico" summary="Estado de las listas, si responde el servidor y últimos errores" open={sec === 'diag'} onToggle={() => toggle('diag')} aim={headAim === 'diag'} onAimed={() => setHeadAim(null)}>
        <TvDiag />
      </Section>

      <View style={styles.card}>
        <T kind="title" weight="bold">Acerca de</T>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <T color={colors.textSecondary} style={{ flex: 1 }}>Versión {tvVersion}.{IS_PRO ? ' Las listas vienen incluidas.' : ' Se revisa sola una vez al día si hay una nueva.'}</T>
          {!IS_PRO && <Opt label="Buscar actualización" first={aimUpdate} onFocus={() => aimUpdate && onUpdateAimed?.()} onPress={onCheckUpdate} />}
        </View>
        <T color={colors.textSecondary}>{IS_PRO ? 'T-MaxPro TV' : 'T-Max TV'} {tvVersion} · Software libre (GPL-3.0). Todo corre en esta TV: sin cuentas ni servidores de T-Max.</T>
      </View>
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

/** Encabezado de sección que se abre y cierra con OK (lo de adentro no estorba mientras está cerrado). */
function Section({ title, summary, open, onToggle, first, aim, onAimed, children }: { title: string; summary: string; open: boolean; onToggle: () => void; first?: boolean; aim?: boolean; onAimed?: () => void; children: React.ReactNode }) {
  return (
    <View style={styles.sect}>
      <Pressable hasTVPreferredFocus={first || aim} onFocus={onAimed} onPress={onToggle} style={({ focused }) => [styles.sHead, open && styles.sHeadOpen, focused && styles.optFocus]}>
        {({ focused }) => (
          <>
            <View style={{ flex: 1, gap: 2 }}>
              <T kind="title" weight="bold" color={focused ? colors.onAccent : colors.text}>{title}</T>
              <T kind="caption" lines={1} color={focused ? colors.onAccent : colors.textSecondary}>{summary}</T>
            </View>
            <T kind="title" weight="bold" color={focused ? colors.onAccent : colors.textSecondary}>{open ? '▴' : '▾'}</T>
          </>
        )}
      </Pressable>
      {open ? <View style={{ gap: 12 }}>{children}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  sect: { gap: 10 },
  sHead: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingHorizontal: 18, borderRadius: radius.lg, backgroundColor: colors.panel },
  sHeadOpen: { borderWidth: 1, borderColor: colors.accent },
  wrap: { padding: 32, gap: 16, maxWidth: 1100, width: '100%', alignSelf: 'center' },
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
