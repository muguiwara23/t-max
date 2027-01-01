// Ajustes: Fuentes (cada una con sus propios ajustes), Reproductor y subtítulos, Respaldo y Acerca de.
import { useEffect, useState } from 'react';
import { Alert, Keyboard, KeyboardAvoidingView, Linking, Modal, Platform, ScrollView, Share, StyleSheet, TextInput, View } from 'react-native';

import Pressable from '../ui/Press';

import { SORT_LABEL } from '../data/channelSort';
import { getSetting, setSetting } from '../data/db';
import { getListView, setDefaultSort, setNumbering, type ListView } from '../data/listView';
import * as Clipboard from 'expo-clipboard';
import { SKIP_LABEL, getSkipMode, setSkipMode, type SkipMode } from '../data/introdb';
import { setTraktApp, traktDisconnect, traktPollConnect, traktStartConnect, traktStatus, type DeviceCode, type TraktStatus } from '../data/trakt';
import { META_LABEL, getMetaPrefs, setMetaPrefs, testAddon, testTmdbKey, type MetaPrefs, type MetaSource } from '../data/meta';
import { AUDIO_LABEL, SUB_LABEL, getLangs, getTolerant, setLangs, setTolerant, type AudioLang, type SubLang } from '../data/playerPrefs';
import { deriveStalkerDeviceIds } from '@tmax/core';

import { IS_PC, PC_ACTIONS, keyLabel, pc, pcGet, pcKeys, pcSet, type PcAction } from '../platform/pc';
import { IS_PRO } from '../edition';
import { PRO_PLUGINS } from '../edition-flag';
import PluginSettings from './PluginSettings';
import { exportBackup, pickBackup, restoreBackup } from '../data/backup';
import { clearLog, logAsText, readLog, type DiagEvent } from '../data/diag';
import { invalidatePlaybackCache } from '../data/playback';
import { getGlobalSubStyle, setGlobalSubStyle } from '../data/prefs';
import { DEFAULT_SUB_STYLE, isStale, type SubStyle } from '../data/settings-model';
import {
  deleteSource,
  getSecrets,
  listSources,
  saveSource,
  setSourceEnabled,
  wipeEverything,
  type Source,
  type SourceType,
  sourceSummary,
} from '../data/sources';
import { refreshSource } from '../data/sync';
import { jellyfinShares, saveJellyfin } from '../data/jellyfin';
import { colors, font, radius } from '../theme';
import { Button, Chip, Switch, T } from '../ui/kit';
import Icon from '../ui/Icon';
import Tiles, { type Tile } from '../ui/Tiles';
import { useBack } from '../ui/back';
import { listPlugins, onPluginsChanged } from '../data/plugins';
import { lockCount, onLocks, parentalPin } from '../data/parental';
import { currentProfile, onProfile } from '../data/profiles';
import FamilySettings from './FamilySettings';
import { SourceSettingsModal, SubStyleEditor } from './SourceSettings';
import { useIsCompact, useIsPhone } from '../ui/layout';
import { cachedUpdate, checkForUpdate, getRokuTarget, hasAppUpdate, installAndroidUpdate, pushToRoku } from '../data/updates';
import type { UpdateInfo } from '../data/update-model';
import { APP_VERSION } from '../version';
import { DEVICE, SECURE_STORE } from '../platform/device';



type Cat = 'sources' | 'pc' | 'channels' | 'player' | 'subs' | 'vod' | 'profiles' | 'parental' | 'plugins' | 'backup' | 'updates' | 'diag' | 'about';
// T-MaxPro: las listas vienen puestas; no se pueden ver ni cambiar, ni respaldar, ni actualizar la app desde aquí.
// Plugins: en Pro solo se ve si trae alguno integrado. T-Max PC: su propia sección y sin "Actualizaciones" del celular.
const HIDDEN = new Set<Cat>([
  ...(IS_PRO ? ['sources', 'backup', 'updates'] as const : []),
  ...(IS_PRO && !PRO_PLUGINS.length ? ['plugins'] as const : []),
  ...(IS_PC ? ['updates'] as const : ['pc'] as const),
]);

function ago(ms: number | null): string {
  if (!ms) return 'nunca';
  const m = Math.round((Date.now() - ms) / 60000);
  if (m < 1) return 'hace un momento';
  if (m < 60) return `hace ${m} min`;
  const h = Math.round(m / 60);
  if (h < 48) return `hace ${h} h`;
  return `hace ${Math.round(h / 24)} días`;
}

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

export default function SettingsScreen({ onDataChanged, startWithAdd, onPickProfile }: { onDataChanged: () => void; startWithAdd?: boolean; onPickProfile: () => void }) {
  const isPhone = useIsPhone();
  const isCompact = useIsCompact();
  const phone = isPhone || isCompact;
  // null = los cuadros. Cada cuadro abre su propia pantalla.
  const [cat, setCat] = useState<Cat | null>(startWithAdd && !IS_PRO ? 'sources' : null);
  useBack(cat !== null, () => setCat(null));
  const family = useFamily();
  const plugins = usePluginCount();
  const [sources, setSources] = useState<Source[]>([]);
  const [busy, setBusy] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState<Source | 'new' | null>(startWithAdd ? 'new' : null);
  const [format, setFormat] = useState('auto');
  const [listView, setListView] = useState<ListView | null>(null);
  const [langs, setLangsState] = useState<{ audio: AudioLang; subs: SubLang } | null>(null);
  useEffect(() => {
    getListView().then(setListView).catch(() => {});
    getLangs().then(setLangsState).catch(() => {});
    getTolerant().then(setTolerantState).catch(() => {});
  }, []);
  const [tolerant, setTolerantState] = useState(true);
  const changeLangs = (v: { audio: AudioLang; subs: SubLang }) => {
    setLangsState(v);
    setLangs(v).catch(() => {});
  };
  const [tuning, setTuning] = useState<Source | null>(null);
  const [subs, setSubs] = useState<SubStyle>(DEFAULT_SUB_STYLE);
  const [backupBusy, setBackupBusy] = useState<string | null>(null);
  const [log, setLog] = useState<DiagEvent[]>([]);
  const [upd, setUpd] = useState<UpdateInfo | null>(null);
  const [updMsg, setUpdMsg] = useState<string | null>(null);
  const [rokuIp, setRokuIp] = useState('');
  const [rokuPass, setRokuPass] = useState('');
  const [rokuMsg, setRokuMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [rokuBusy, setRokuBusy] = useState(false);
  useEffect(() => {
    if (cat !== 'updates') return;
    cachedUpdate().then(setUpd).catch(() => {});
    getRokuTarget().then((t) => { setRokuIp(t.ip); setRokuPass(t.password); }).catch(() => {});
  }, [cat]);
  const checkNow = async () => {
    setUpdMsg('Buscando…');
    try {
      const i = await checkForUpdate(true);
      setUpd(i);
      setUpdMsg(i && hasAppUpdate(i) ? null : i ? 'Estás al día.' : 'Todavía no hay versiones publicadas.');
    } catch (e) {
      setUpdMsg(e instanceof Error ? `No se pudo revisar: ${e.message}` : 'No se pudo revisar.');
    }
  };
  const installNow = async () => {
    if (!upd) return;
    if (Platform.OS !== 'android') return void Linking.openURL(upd.page || upd.ios).catch(() => {});
    try {
      await installAndroidUpdate(upd, (p) => setUpdMsg(`Descargando ${p}%…`));
      setUpdMsg(null);
    } catch (e) {
      setUpdMsg(e instanceof Error ? e.message : 'No se pudo descargar.');
    }
  };
  const sendRoku = async () => {
    setRokuBusy(true);
    setRokuMsg(null);
    try {
      setRokuMsg(await pushToRoku(rokuIp, rokuPass, (t) => setRokuMsg({ ok: true, text: t })));
    } catch (e) {
      setRokuMsg({ ok: false, text: e instanceof Error ? e.message : 'No se pudo enviar.' });
    } finally {
      setRokuBusy(false);
    }
  };
  useEffect(() => {
    if (cat === 'diag') readLog().then(setLog).catch(() => setLog([]));
  }, [cat]);

  const reload = () => listSources().then(setSources).catch(() => {});
  useEffect(() => {
    reload();
    getSetting('format').then((v) => setFormat(v ?? 'auto')).catch(() => {});
    getGlobalSubStyle().then(setSubs).catch(() => {});
  }, []);

  const doExport = async () => {
    setBackupBusy('Preparando…');
    try {
      await exportBackup(APP_VERSION);
    } catch (e) {
      Alert.alert('No se pudo exportar', e instanceof Error ? e.message : String(e));
    } finally {
      setBackupBusy(null);
    }
  };

  const doImport = async () => {
    try {
      const b = await pickBackup();
      if (!b) return;
      Alert.alert(
        'Importar respaldo',
        `${b.app} · ${new Date(b.exportedAt).toLocaleString('es-MX')}\n${b.sources.length} fuentes.\n\nSe reemplazará todo lo de este ${DEVICE} (las grabaciones ya hechas se conservan). Luego se actualizan las fuentes.`,
        [
          { text: 'Cancelar', style: 'cancel' },
          {
            text: 'Importar',
            style: 'destructive',
            onPress: async () => {
              setBackupBusy('Importando…');
              try {
                await restoreBackup(b);
                invalidatePlaybackCache();
                const list = await listSources();
                setSources(list);
                getSetting('format').then((v) => setFormat(v ?? 'auto')).catch(() => {});
                getGlobalSubStyle().then(setSubs).catch(() => {});
                onDataChanged();
                setBackupBusy(null);
                setCat('sources');
                for (const s of list.filter((x) => x.enabled)) await refresh(s);
              } catch (e) {
                setBackupBusy(null);
                Alert.alert('No se pudo importar', e instanceof Error ? e.message : String(e));
              }
            },
          },
        ],
      );
    } catch (e) {
      Alert.alert('No se pudo leer el archivo', e instanceof Error ? e.message : String(e));
    }
  };

  const refresh = async (s: Source) => {
    setBusy((b) => ({ ...b, [s.id]: 'Iniciando…' }));
    try {
      await refreshSource(s, (msg) => setBusy((b) => ({ ...b, [s.id]: msg })));
    } catch {
      // el error queda guardado en la fuente y se muestra en la tarjeta
    } finally {
      setBusy((b) => {
        const { [s.id]: _done, ...rest } = b;
        return rest;
      });
      invalidatePlaybackCache();
      await reload();
      onDataChanged();
    }
  };

  const remove = (s: Source) =>
    Alert.alert('Borrar fuente', `Se borrará "${s.name}" con sus canales, guía y favoritos de este ${DEVICE}.`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Borrar',
        style: 'destructive',
        onPress: async () => {
          await deleteSource(s.id);
          invalidatePlaybackCache();
          await reload();
          onDataChanged();
        },
      },
    ]);

  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  const bad = sources.filter((x) => x.enabled && x.lastResult === 'error').length;
  const tiles: Tile<Cat>[] = ([
    { id: 'sources', icon: 'list', title: 'Fuentes', sub: sources.length ? plural(sources.length, 'lista', 'listas') : 'Agrega tu lista' },
    { id: 'pc', icon: 'keyboard', title: 'Computadora', sub: 'Motor, teclado y pasar a la TV' },
    { id: 'channels', icon: 'live', title: 'Canales', sub: listView ? `${listView.numbering === 'group' ? 'Por grupo' : 'Número de la lista'} · ${SORT_LABEL[listView.sort].toLowerCase()}` : 'Número y orden' },
    { id: 'player', icon: 'playCircle', title: 'Reproductor', sub: langs ? `Audio: ${AUDIO_LABEL[langs.audio].toLowerCase()}` : 'Formato y audio' },
    { id: 'subs', icon: 'subtitles', title: 'Subtítulos', sub: langs ? `${SUB_LABEL[langs.subs]} · tamaño y color` : 'Tamaño, color y fondo' },
    { id: 'vod', icon: 'movies', title: 'Películas y series', sub: 'Top 10, Trakt y saltar intro' },
    { id: 'profiles', icon: 'person', title: 'Perfiles', sub: `Viendo: ${family.name}` },
    { id: 'parental', icon: 'lock', title: 'Control parental', sub: family.pin ? `PIN puesto · ${plural(family.locks, 'bloqueo', 'bloqueos')}` : 'Sin PIN' },
    { id: 'plugins', icon: 'puzzle', title: 'Plugins', sub: plugins ? plural(plugins, 'instalado', 'instalados') : 'Ninguno todavía' },
    { id: 'backup', icon: 'backup', title: 'Respaldo', sub: 'Guardar y restaurar' },
    { id: 'updates', icon: 'send', title: 'Actualizaciones', sub: 'Esta app y tu Roku' },
    { id: 'diag', icon: 'pulse', title: 'Diagnóstico', sub: bad ? plural(bad, 'lista con error', 'listas con error') : 'Registro de lo que pasó' },
    { id: 'about', icon: 'info', title: 'Acerca de', sub: `Versión ${APP_VERSION}` },
  ] as Tile<Cat>[]).filter((t) => !HIDDEN.has(t.id));
  const tile = tiles.find((t) => t.id === cat);

  return (
    <View style={{ flex: 1, gap: phone ? 6 : 12 }}>
      <View style={[styles.header, phone && { height: 44 }]}>
        {tile ? <Button compact={phone} icon="back" onPress={() => setCat(null)} style={styles.round} /> : null}
        {tile ? <Icon name={tile.icon} size={phone ? 22 : 28} color={colors.accent} /> : null}
        <T kind="display" weight="bold" lines={1}>{tile?.title ?? 'Ajustes'}</T>
      </View>
      {!tile ? <Tiles tiles={tiles} onOpen={setCat} /> : (
        <ScrollView key={tile.id} style={[styles.panel, { flex: 1 }]} contentContainerStyle={{ padding: phone ? 12 : 20, gap: 14 }}>
          {cat === 'sources' && !IS_PRO && (
            <>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <T kind="title" weight="bold" style={{ flex: 1 }}>{sources.length ? 'Tus listas' : ''}</T>
                {sources.length > 1 && (
                  <Button icon="refresh" label="Actualizar todas" busy={Object.keys(busy).length > 0} style={{ marginRight: 10 }}
                    onPress={async () => { for (const x of sources.filter((y) => y.enabled)) await refresh(x); }} />
                )}
                <Button variant="primary" icon="plus" label="Agregar fuente" onPress={() => setEditing('new')} />
              </View>
              {sources.length === 0 && <T color={colors.textSecondary}>Todavía no hay fuentes. Agrega tu servidor Xtream, una lista M3U, un portal Stalker o tu Jellyfin.</T>}
              {sources.map((s) => (
                <View key={s.id} style={[styles.card, phone && { flexWrap: 'wrap' }]}>
                  <View style={styles.type}><T kind="caption" weight="bold" color={s.enabled ? colors.accent : colors.textTertiary}>{s.type.toUpperCase()}</T></View>
                  <View style={{ flex: 1, gap: 3 }}>
                    <T weight="bold" color={s.enabled ? colors.text : colors.textSecondary}>{s.name}</T>
                    <T kind="caption" color={colors.textSecondary}>
                      {busy[s.id]
                        ? busy[s.id]
                        : `Actualizada ${ago(s.lastRefresh)}${s.stats ? ` · ${sourceSummary(s)}` : ''}`}
                    </T>
                    {s.lastError && !busy[s.id] ? <T kind="caption" color={s.lastResult === 'error' ? colors.danger : colors.warning}>{s.lastError}</T> : null}
                    {s.enabled && !busy[s.id] && isStale(s.lastRefresh, Date.now()) ? <T kind="caption" color={colors.warning}>Lleva más de 1 día sin actualizarse.</T> : null}
                  </View>
                  <Switch label="Fuente activa" value={s.enabled} onChange={async (v) => { await setSourceEnabled(s.id, v); await reload(); onDataChanged(); }} />
                  <Button compact icon="refresh" label="Actualizar" busy={!!busy[s.id]} onPress={() => refresh(s)} />
                  <Button compact icon="settings" onPress={() => setTuning(s)} />
                  <Button compact icon="edit" onPress={() => setEditing(s)} />
                  <Button compact icon="trash" variant="danger" onPress={() => remove(s)} />
                </View>
              ))}
              <T kind="caption" color={colors.textSecondary}>
                {IS_PC ? 'Las contraseñas y MAC se guardan solo en esta computadora (sin cifrar, igual que en el respaldo).' : `Las contraseñas y MAC se guardan cifradas en ${SECURE_STORE} de este ${DEVICE}.`} T-Max no tiene servidores ni cuentas: el {DEVICE} habla directo con tus fuentes.
              </T>
            </>
          )}

          {(cat === 'profiles' || cat === 'parental') && <FamilySettings only={cat} onPickProfile={onPickProfile} />}

          {cat === 'channels' && listView && (
            <>
              <View style={styles.card}>
                <View style={{ flex: 1, gap: 3 }}>
                  <T weight="bold">Numeración</T>
                  <T kind="caption" color={colors.textSecondary}>«Por grupo» empieza cada grupo en 1. «De la lista» muestra el número que manda tu proveedor.</T>
                </View>
                <Chip label="Por grupo" active={listView.numbering === 'group'} onPress={async () => { await setNumbering('group'); setListView({ ...listView, numbering: 'group' }); onDataChanged(); }} />
                <Chip label="De la lista" active={listView.numbering === 'list'} onPress={async () => { await setNumbering('list'); setListView({ ...listView, numbering: 'list' }); onDataChanged(); }} />
              </View>
              <View style={[styles.card, { flexWrap: 'wrap' }]}>
                <View style={{ flex: 1, minWidth: 220, gap: 3 }}>
                  <T weight="bold">Orden de los canales</T>
                  <T kind="caption" color={colors.textSecondary}>Para todos los grupos. Cada grupo puede tener el suyo con su botón «Orden».</T>
                </View>
                {(['list', 'number', 'name', 'manual'] as const).map((v) => (
                  <Chip key={v} label={SORT_LABEL[v]} active={listView.sort === v} onPress={async () => { await setDefaultSort(v); setListView({ ...listView, sort: v }); onDataChanged(); }} />
                ))}
              </View>
              <T kind="caption" color={colors.textSecondary}>«Orden de la lista» respeta el orden de tu proveedor (en Dispatcharr, el mismo que ves ahí). Si cambió algo, actualiza la fuente una vez.</T>
            </>
          )}

          {cat === 'player' && (
            <>
              <View style={styles.card}>
                <View style={{ flex: 1, gap: 3 }}>
                  <T weight="bold">Formato de canales en vivo (Xtream)</T>
                  <T kind="caption" color={colors.textSecondary}>Automático usa TS si el servidor lo permite (arranca más rápido); si no, M3U8.</T>
                </View>
                {(['auto', 'ts', 'm3u8'] as const).map((f) => (
                  <Chip key={f} label={f === 'auto' ? 'Auto' : f.toUpperCase()} active={format === f} onPress={async () => { setFormat(f); await setSetting('format', f); invalidatePlaybackCache(); }} />
                ))}
              </View>
              <T kind="caption" color={colors.textSecondary}>Cada fuente puede tener su propio formato en su botón de ajustes (⚙) en Fuentes.</T>
              <View style={[styles.card, { flexWrap: 'wrap' }]}>
                <View style={{ flex: 1, minWidth: 200, gap: 3 }}>
                  <T weight="bold">mpv tolerante</T>
                  <T kind="caption" color={colors.textSecondary}>Como VLC: si el servidor corta vuelve a conectar solo y salta los cuadros dañados. Apágalo solo si algún canal se ve peor.</T>
                </View>
                <Chip label="Encendido" active={tolerant} onPress={() => { setTolerantState(true); setTolerant(true).catch(() => {}); }} />
                <Chip label="Apagado" active={!tolerant} onPress={() => { setTolerantState(false); setTolerant(false).catch(() => {}); }} />
              </View>
              {langs && (
                <>
                  <View style={[styles.card, { flexWrap: 'wrap' }]}>
                    <View style={{ flex: 1, minWidth: 200, gap: 3 }}>
                      <T weight="bold">Idioma del audio</T>
                      <T kind="caption" color={colors.textSecondary}>Si el video lo trae, se elige solo al abrirlo.</T>
                    </View>
                    {(['auto', 'es', 'en'] as const).map((v) => <Chip key={v} label={AUDIO_LABEL[v]} active={langs.audio === v} onPress={() => changeLangs({ ...langs, audio: v })} />)}
                  </View>
                  <T kind="caption" color={colors.textSecondary}>El idioma es de cada perfil. Se aplica al abrir el siguiente video; dentro del reproductor puedes cambiar de pista.</T>
                </>
              )}
            </>
          )}

          {cat === 'subs' && (
            <>
              {langs && (
                <View style={[styles.card, { flexWrap: 'wrap' }]}>
                  <View style={{ flex: 1, minWidth: 200, gap: 3 }}>
                    <T weight="bold">Idioma de los subtítulos</T>
                    <T kind="caption" color={colors.textSecondary}>«Los del video» muestra los que vengan marcados para verse.</T>
                  </View>
                  {(['off', 'auto', 'es', 'en'] as const).map((v) => <Chip key={v} label={SUB_LABEL[v]} active={langs.subs === v} onPress={() => changeLangs({ ...langs, subs: v })} />)}
                </View>
              )}
              <T kind="title" weight="bold" style={{ marginTop: 8 }}>Cómo se ven</T>
              <View style={[styles.card, { flexDirection: 'column', alignItems: 'stretch' }]}>
                <SubStyleEditor value={subs} onChange={(v) => { setSubs(v); setGlobalSubStyle(v).catch(() => {}); invalidatePlaybackCache(); }} />
              </View>
              <T kind="caption" color={colors.textSecondary}>Es el estilo general. Una fuente puede tener el suyo en su botón de ajustes (⚙). Se aplica al abrir el siguiente video.</T>
            </>
          )}

          {cat === 'vod' && (
            <>
              <MetaSettings />
              <SkipSettings />
              <TraktSettings />
            </>
          )}

          {cat === 'backup' && !IS_PRO && (
            <>
              <T color={colors.textSecondary}>
                Guarda en un archivo todo lo que configuraste: fuentes, ajustes de cada fuente, grupos ocultos y su orden, favoritos, avance de películas y series, Mis programas, grabaciones programadas y estilo de subtítulos. Sirve para pasarlo a otro equipo (iPhone, iPad o Android) o como copia de seguridad.
              </T>
              <View style={[styles.card, { borderColor: colors.warning, borderWidth: 1 }]}>
                <T kind="label" color={colors.warning} style={{ flex: 1 }}>
                  El archivo incluye tus contraseñas y MAC en texto normal. Guárdalo en un lugar privado y no lo compartas.
                </T>
              </View>
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <Button variant="primary" icon="expand" label="Exportar respaldo" busy={backupBusy === 'Preparando…'} onPress={doExport} />
                <Button icon="plus" label="Importar respaldo" busy={backupBusy === 'Importando…'} onPress={doImport} />
              </View>
              <T kind="caption" color={colors.textSecondary}>No incluye canales, guía ni catálogos: se vuelven a descargar solos al importar. Las grabaciones están en Fotos.</T>
            </>
          )}

          {cat === 'diag' && (
            <>
              <T kind="label" color={colors.textSecondary}>
                Lo que pasó al reproducir: arranques, cortes, reconexiones y sesiones de Stalker. Se guarda solo en este {DEVICE}, sin contraseñas ni MAC. Si algo falla "cada tanto", comparte este registro.
              </T>
              <T kind="caption" color={colors.textTertiary}>
                {Platform.OS === 'ios' ? `${(Platform.constants as { interfaceIdiom?: string }).interfaceIdiom === 'pad' ? 'iPad' : 'iPhone'} · iOS ${Platform.Version}` : Platform.OS} · T-Max {APP_VERSION}
              </T>
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <Button icon="expand" label={IS_PC ? 'Guardar registro' : 'Compartir registro'} onPress={() => IS_PC ? void pc()?.saveText('T-Max-registro.txt', `T-Max PC ${pc()?.version}\n\n${logAsText(log)}`).catch(() => {}) : void Share.share({ message: `T-Max ${APP_VERSION} · iOS ${Platform.Version}\n\n${logAsText(log)}` }).catch(() => {})} />
                <Button icon="refresh" label="Actualizar" onPress={() => readLog().then(setLog)} />
                <Button icon="trash" variant="danger" label="Borrar" onPress={() => clearLog().then(() => setLog([]))} />
              </View>
              {log.length === 0 && <T color={colors.textSecondary}>Sin eventos todavía.</T>}
              {log.slice(0, 150).map((e, i) => (
                <View key={i} style={{ flexDirection: 'row', gap: 10 }}>
                  <T kind="caption" color={colors.textTertiary} style={{ width: 118, fontVariant: ['tabular-nums'] }}>
                    {new Date(e.at).toLocaleString('es-MX', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                  </T>
                  <T kind="caption" weight="bold" style={{ width: 70 }}
                    color={e.kind === 'error' ? colors.danger : e.kind === 'reconnect' ? colors.warning : e.kind === 'stalker' ? colors.accent : colors.textSecondary}>
                    {e.kind}
                  </T>
                  <T kind="caption" color={colors.textSecondary} style={{ flex: 1 }}>
                    {[e.source, e.channel].filter(Boolean).join(' · ')}{e.source || e.channel ? ' — ' : ''}{e.msg}
                  </T>
                </View>
              ))}
            </>
          )}

          {cat === 'updates' && !IS_PRO && (
            <>
              <T>Tienes T-Max {APP_VERSION}.</T>
              {upd && hasAppUpdate(upd) ? (
                <View style={{ gap: 8 }}>
                  <T weight="bold" color={colors.accent}>Ya salió T-Max {upd.app}{upd.date ? ` · ${upd.date}` : ''}</T>
                  {upd.notes ? <T kind="label" color={colors.textSecondary}>{upd.notes}</T> : null}
                  <Button variant="primary" icon="refresh" style={{ alignSelf: 'flex-start' }}
                    label={Platform.OS === 'android' ? 'Descargar e instalar' : 'Abrir la descarga'} onPress={() => void installNow()} />
                </View>
              ) : null}
              {updMsg ? <T kind="label" color={colors.textSecondary}>{updMsg}</T> : null}
              <Button icon="refresh" label="Buscar ahora" style={{ alignSelf: 'flex-start' }} onPress={() => void checkNow()} />
              <T kind="caption" color={colors.textSecondary}>
                T-Max revisa sola una vez al día si se publicó una versión nueva. Solo consulta el repositorio en GitHub; no envía ningún dato tuyo.
                {Platform.OS === 'android' ? ' En Android baja el archivo y abre el instalador: solo toca "Instalar".' : ' En iPhone/iPad avisa y abre la descarga para firmarla como siempre.'}
              </T>

              <View style={{ height: 1, backgroundColor: colors.hover, marginVertical: 6 }} />
              <T kind="title" weight="bold">Enviar actualización a un Roku</T>
              <T kind="label" color={colors.textSecondary}>
                Con el celular en el mismo Wi-Fi que el Roku: baja la versión más reciente de T-Max para Roku y la instala, sin computadora.
                Una sola vez en el Roku: activa el modo desarrollador (en el control: Inicio ×3, Arriba ×2, Derecha, Izquierda, Derecha, Izquierda, Derecha) y anota la IP y la contraseña que elijas.
              </T>
              <View style={{ flexDirection: phone ? 'column' : 'row', gap: 12 }}>
                <View style={{ flex: 1, gap: 6 }}>
                  <T kind="label" color={colors.textSecondary}>IP del Roku</T>
                  <TextInput value={rokuIp} onChangeText={setRokuIp} placeholder="192.168.1.40" placeholderTextColor={colors.textTertiary}
                    keyboardType="numbers-and-punctuation" autoCapitalize="none" autoCorrect={false} style={styles.input} />
                </View>
                <View style={{ flex: 1, gap: 6 }}>
                  <T kind="label" color={colors.textSecondary}>Contraseña de desarrollador</T>
                  <TextInput value={rokuPass} onChangeText={setRokuPass} secureTextEntry autoCapitalize="none" autoCorrect={false} style={styles.input} />
                </View>
              </View>
              <Button variant="primary" icon="refresh" label={rokuBusy ? 'Enviando…' : 'Enviar al Roku'} disabled={rokuBusy} style={{ alignSelf: 'flex-start' }} onPress={() => void sendRoku()} />
              {rokuMsg ? <T kind="label" color={rokuMsg.ok ? colors.textSecondary : colors.danger}>{rokuMsg.text}</T> : null}
              <T kind="caption" color={colors.textSecondary}>La IP y la contraseña se guardan cifradas solo en este aparato.</T>
            </>
          )}

          {cat === 'pc' && IS_PC && <PcSettings />}
          {cat === 'plugins' && <PluginSettings />}
          {cat === 'about' && (
            <>
              <T weight="bold">T-Max {APP_VERSION}</T>
              <T kind="label" color={colors.textSecondary}>Software libre · GPL-3.0 · github.com/muguiwara23/t-max</T>
              <T kind="label" color={colors.textSecondary}>
                Todo corre en este {DEVICE}: sin cuentas, sin servidores de T-Max y sin telemetría. Reproducción con libmpv (MPVKit).
              </T>
              <T kind="label" color={colors.textSecondary}>T-Max es solo un reproductor: no incluye canales ni contenido. Usa únicamente fuentes que tengas derecho a ver.</T>
              <Button variant="danger" icon="trash" label="Borrar todos los datos y credenciales" style={{ alignSelf: 'flex-start' }}
                onPress={() => Alert.alert('Borrar todo', `Se borrarán fuentes, contraseñas, favoritos y guía de este ${DEVICE}.`, [
                  { text: 'Cancelar', style: 'cancel' },
                  { text: 'Borrar todo', style: 'destructive', onPress: async () => { await wipeEverything(); invalidatePlaybackCache(); await reload(); onDataChanged(); } },
                ])} />
            </>
          )}
        </ScrollView>
      )}

      <SourceSettingsModal source={tuning} onClose={() => setTuning(null)} onSaved={async () => { setTuning(null); await reload(); onDataChanged(); }} />
      <SourceForm
        visible={editing !== null}
        source={editing === 'new' ? null : editing}
        onClose={() => setEditing(null)}
        onSaved={async (id) => {
          setEditing(null);
          const list = await listSources();
          setSources(list);
          const s = list.find((x) => x.id === id);
          if (s) await refresh(s);
        }}
      />
    </View>
  );
}

function Field({ label, value, onChange, placeholder, secure, keyboard }: {
  label: string; value: string; onChange: (v: string) => void; placeholder?: string; secure?: boolean; keyboard?: 'url' | 'default';
}) {
  return (
    <View style={{ gap: 6 }}>
      <T kind="label" color={colors.textSecondary}>{label}</T>
      <TextInput value={value} onChangeText={onChange} placeholder={placeholder} placeholderTextColor={colors.textTertiary}
        secureTextEntry={secure} autoCapitalize="none" autoCorrect={false} keyboardType={keyboard === 'url' ? 'url' : 'default'}
        returnKeyType="done" submitBehavior="blurAndSubmit" onSubmitEditing={() => Keyboard.dismiss()} style={styles.input} />
    </View>
  );
}

function SourceForm({ visible, source, onClose, onSaved }: { visible: boolean; source: Source | null; onClose: () => void; onSaved: (id: string) => void }) {
  const [type, setType] = useState<SourceType>('xtream');
  const [name, setName] = useState('');
  const [server, setServer] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [m3uUrl, setM3uUrl] = useState('');
  const [epgUrl, setEpgUrl] = useState('');
  const [mac, setMac] = useState('');
  const [adv, setAdv] = useState(false);
  const [sn, setSn] = useState('');
  const [dev1, setDev1] = useState('');
  const [dev2, setDev2] = useState('');
  const [sig, setSig] = useState('');
  const [sig2, setSig2] = useState('');
  const [pLogin, setPLogin] = useState('');
  const [pPass, setPPass] = useState('');
  const [share, setShare] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const compact = useIsCompact() || useIsPhone();

  useEffect(() => {
    if (!visible) return;
    setError(null);
    setBusy(false);
    setShare(!!source && jellyfinShares(source));
    if (source) {
      setType(source.type);
      setName(source.name);
      setServer(source.config.server ?? '');
      setUsername(source.config.username ?? '');
      setEpgUrl(source.config.epgUrl ?? '');
      getSecrets(source.id).then((s) => {
        setPassword(s.password ?? '');
        setM3uUrl(s.m3uUrl ?? '');
        setMac(s.mac ?? '');
        setSn(s.serialNumber ?? '');
        setDev1(s.deviceId1 ?? '');
        setDev2(s.deviceId2 ?? '');
        setSig(s.signature ?? '');
        setSig2(s.signature2 ?? '');
        setPLogin(s.portalLogin ?? '');
        setPPass(s.portalPassword ?? '');
        setAdv(!!(s.serialNumber || s.deviceId1 || s.portalLogin || s.signature));
      });
    } else {
      setType('xtream');
      setName('');
      setServer('');
      setUsername('');
      setPassword('');
      setM3uUrl('');
      setEpgUrl('');
      setMac('');
      setAdv(false);
      setSn(''); setDev1(''); setDev2(''); setSig(''); setSig2(''); setPLogin(''); setPPass('');
    }
  }, [visible, source]);

  const save = async () => {
    Keyboard.dismiss();
    if (type === 'jellyfin') {
      if (busy) return;
      setBusy(true);
      setError(null);
      try {
        onSaved(await saveJellyfin({ id: source?.id, name, server, username, password, share }));
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        setBusy(false);
      }
      return;
    }
    const macOk = /^([0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}$/.test(mac.trim());
    if (type === 'xtream' && (!server.trim() || !username.trim() || !password)) return setError('Llena servidor, usuario y contraseña.');
    if (type === 'm3u' && !/^https?:\/\//i.test(m3uUrl.trim())) return setError('La URL de la lista debe empezar con http:// o https://');
    if (type === 'stalker' && (!server.trim() || !macOk)) return setError('Llena la URL del portal y una MAC con formato 00:1A:79:XX:XX:XX.');
    const finalName = name.trim() || (type === 'xtream' ? 'Xtream' : type === 'm3u' ? 'Lista M3U' : 'Portal Stalker');
    const id = await saveSource({
      id: source?.id,
      type,
      name: finalName,
      config: { ...(source?.config ?? {}), server: server.trim() || undefined, username: username.trim() || undefined, epgUrl: epgUrl.trim() || undefined },
      secrets: {
        password: password || undefined,
        m3uUrl: m3uUrl.trim() || undefined,
        mac: mac.trim().toUpperCase() || undefined,
        ...(type === 'stalker'
          ? {
              serialNumber: sn.trim() || undefined,
              deviceId1: dev1.trim() || undefined,
              deviceId2: dev2.trim() || undefined,
              signature: sig.trim() || undefined,
              signature2: sig2.trim() || undefined,
              portalLogin: pLogin.trim() || undefined,
              portalPassword: pPass || undefined,
            }
          : {}),
      },
    });
    onSaved(id);
  };

  return (
    <Modal visible={visible} transparent animationType="fade" supportedOrientations={['landscape', 'portrait']} onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={[styles.modalBack, compact && { padding: 8 }]}>
        <Pressable focusable={false} style={StyleSheet.absoluteFill} onPress={() => Keyboard.dismiss()} />
        <View style={[styles.modal, compact && { padding: 14, gap: 10 }]}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <T kind="title" weight="bold" style={{ flex: 1 }} lines={1}>{source ? 'Editar fuente' : 'Agregar fuente'}</T>
            {compact && <Button compact variant="primary" icon="check" label="Guardar" busy={busy} onPress={save} />}
            <Button compact icon="close" onPress={() => { Keyboard.dismiss(); onClose(); }} />
          </View>
          {compact && error && <T kind="label" color={colors.danger}>{error}</T>}
          <ScrollView style={{ flexGrow: 0, flexShrink: 1 }} contentContainerStyle={{ gap: compact ? 10 : 14, paddingBottom: 4 }}
            keyboardShouldPersistTaps="handled" keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}>
          {!source && (
            <View style={{ flexDirection: 'row' }}>
              <Chip label="Xtream" active={type === 'xtream'} onPress={() => setType('xtream')} />
              <Chip label="Lista M3U" active={type === 'm3u'} onPress={() => setType('m3u')} />
              <Chip label="Stalker" active={type === 'stalker'} onPress={() => setType('stalker')} />
              <Chip label="Jellyfin" active={type === 'jellyfin'} onPress={() => setType('jellyfin')} />
            </View>
          )}
          <Field label="Nombre" value={name} onChange={setName} placeholder="Ej. Mi servidor" />
          {type === 'jellyfin' && (
            <>
              <Field label="Servidor" value={server} onChange={setServer} placeholder="http://tu-servidor:8096" keyboard="url" />
              <View style={{ flexDirection: 'row', gap: 12 }}>
                <View style={{ flex: 1 }}><Field label="Usuario" value={username} onChange={setUsername} /></View>
                <View style={{ flex: 1 }}><Field label={source ? 'Contraseña (vacía = la misma)' : 'Contraseña'} value={password} onChange={setPassword} secure /></View>
              </View>
              <T kind="caption" color={colors.textSecondary}>Tus películas y series aparecen en sus secciones. La contraseña se usa una vez para entrar y no se guarda; el permiso se puede quitar desde tu servidor (Panel → Dispositivos).</T>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <Switch label="Compartir lo visto con Jellyfin" value={share} onChange={setShare} />
                <View style={{ flex: 1 }}>
                  <T kind="label" weight="bold">Compartir lo visto con Jellyfin</T>
                  <T kind="caption" color={colors.textSecondary}>Lo que veas, dónde te quedaste y tus favoritos se mandan a tu servidor, y se traen los de tus otros aparatos. Solo con el perfil que usas ahora.</T>
                </View>
              </View>
            </>
          )}
          {type === 'xtream' && (
            <>
              <Field label="Servidor" value={server} onChange={setServer} placeholder="http://servidor:puerto" keyboard="url" />
              <View style={{ flexDirection: 'row', gap: 12 }}>
                <View style={{ flex: 1 }}><Field label="Usuario" value={username} onChange={setUsername} /></View>
                <View style={{ flex: 1 }}><Field label="Contraseña" value={password} onChange={setPassword} secure /></View>
              </View>
            </>
          )}
          {type === 'm3u' && <Field label="URL de la lista" value={m3uUrl} onChange={setM3uUrl} placeholder="https://…/lista.m3u" keyboard="url" />}
          {type === 'stalker' && (
            <>
              <Field label="URL del portal" value={server} onChange={setServer} placeholder="http://portal/stalker_portal/c/" keyboard="url" />
              <Field label="MAC" value={mac} onChange={setMac} placeholder="00:1A:79:XX:XX:XX" />
              <Pressable onPress={() => setAdv((v) => !v)} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <T kind="label" weight="bold" color={colors.accent}>{adv ? '▾' : '▸'} Avanzado (solo si tu portal lo pide)</T>
              </Pressable>
              {adv && (
                <View style={{ gap: 10 }}>
                  <T kind="caption" color={colors.textSecondary}>
                    Algunos portales atan la MAC a un aparato. Copia estos datos de tu decodificador MAG original (o de la app que ya usabas). Una vez que el portal los acepta, no los cambies.
                  </T>
                  <Field label="Número de serie (SN)" value={sn} onChange={setSn} />
                  <View style={{ flexDirection: 'row', gap: 12 }}>
                    <View style={{ flex: 1 }}><Field label="Device ID 1" value={dev1} onChange={setDev1} /></View>
                    <View style={{ flex: 1 }}><Field label="Device ID 2" value={dev2} onChange={setDev2} /></View>
                  </View>
                  <Button compact icon="refresh" label="Generar Device ID desde la MAC" style={{ alignSelf: 'flex-start' }}
                    onPress={() => {
                      const d = deriveStalkerDeviceIds(mac);
                      if (!d) return setError('Escribe primero una MAC válida.');
                      Alert.alert('Generar Device ID', 'Úsalo solo si tu portal nunca ha visto otros Device ID con esta MAC: el portal liga el primero que recibe y después rechaza cualquier otro.', [
                        { text: 'Cancelar', style: 'cancel' },
                        { text: 'Generar', onPress: () => { setDev1(d.deviceId1); setDev2(d.deviceId2); } },
                      ]);
                    }} />
                  <View style={{ flexDirection: 'row', gap: 12 }}>
                    <View style={{ flex: 1 }}><Field label="Firma (signature)" value={sig} onChange={setSig} /></View>
                    <View style={{ flex: 1 }}><Field label="Firma 2" value={sig2} onChange={setSig2} /></View>
                  </View>
                  <View style={{ flexDirection: 'row', gap: 12 }}>
                    <View style={{ flex: 1 }}><Field label="Usuario del portal" value={pLogin} onChange={setPLogin} /></View>
                    <View style={{ flex: 1 }}><Field label="Contraseña del portal" value={pPass} onChange={setPPass} secure /></View>
                  </View>
                </View>
              )}
            </>
          )}
          {type !== 'stalker' && type !== 'jellyfin' && (
            <Field label="Guía XMLTV (opcional)" value={epgUrl} onChange={setEpgUrl} placeholder={type === 'xtream' ? 'Vacío = la guía del propio servidor' : 'Vacío = la que indique la lista'} keyboard="url" />
          )}
          {error && <T kind="label" color={colors.danger}>{error}</T>}
          <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 10 }}>
            <Button label="Cancelar" onPress={() => { Keyboard.dismiss(); onClose(); }} />
            <Button variant="primary" label={busy ? 'Entrando…' : 'Guardar y actualizar'} busy={busy} onPress={save} />
          </View>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  header: { height: 56, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 4 },
  round: { borderRadius: 999 },
  panel: { backgroundColor: colors.panel, borderRadius: radius.lg },
  card: { backgroundColor: colors.raised, borderRadius: radius.md, padding: 14, flexDirection: 'row', alignItems: 'center', gap: 12 },
  type: { minWidth: 84, height: 28, borderRadius: 8, backgroundColor: colors.hover, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
  input: { height: 46, borderRadius: 12, backgroundColor: colors.hover, color: colors.text, paddingHorizontal: 14, fontFamily: font.medium, fontSize: 16 },
  modalBack: { flex: 1, backgroundColor: '#000000B3', alignItems: 'center', justifyContent: 'center', padding: 24 },
  modal: { width: 620, maxWidth: '100%', maxHeight: '100%', backgroundColor: colors.panel, borderRadius: radius.xl, padding: 24, gap: 14 },
});

/**
 * De dónde salen el Top 10 y las filas por plataforma/género del inicio de Películas y Series:
 * Cinemeta (sin llave), TMDB (llave gratuita de la persona) o un servidor de metadatos propio.
 */
function MetaSettings() {
  const [p, setP] = useState<MetaPrefs | null>(null);
  const [key, setKey] = useState('');
  const [url, setUrl] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    void getMetaPrefs().then((m) => {
      setP(m);
      setKey(m.tmdbKey);
      setUrl(m.addonUrl);
    });
  }, []);
  if (!p) return null;
  const pick = async (source: MetaSource) => {
    if (source === 'tmdb' && !p.tmdbKey) return setMsg('Primero pega tu llave de TMDB abajo y toca «Probar y guardar».');
    if (source === 'addon' && !p.addonUrl) return setMsg('Primero escribe la dirección de tu servidor abajo y toca «Probar y guardar».');
    await setMetaPrefs({ source });
    setP({ ...p, source });
    setMsg(null);
  };
  const saveKey = async () => {
    Keyboard.dismiss();
    setMsg('Probando la llave…');
    if (!(await testTmdbKey(key))) return setMsg('TMDB no aceptó la llave. Revisa que la copiaste completa.');
    await setMetaPrefs({ tmdbKey: key, source: 'tmdb' });
    setP({ ...p, tmdbKey: key.trim(), source: 'tmdb' });
    setMsg('Llave guardada. El Top 10 y las filas ya salen de TMDB, en español.');
  };
  const saveUrl = async () => {
    Keyboard.dismiss();
    setMsg('Probando tu servidor…');
    if (!(await testAddon(url))) return setMsg('No se pudo leer el manifest.json de esa dirección.');
    await setMetaPrefs({ addonUrl: url, source: 'addon' });
    setP({ ...p, addonUrl: url.trim(), source: 'addon' });
    setMsg('Servidor guardado. El Top 10 ya sale de tu servidor.');
  };
  return (
    <>
      <T kind="title" weight="bold">Inicio de Películas y Series</T>
      <T color={colors.textSecondary}>
        El Top 10 de la semana y las filas por plataforma y género se arman con listas públicas de popularidad, cruzadas en este equipo con lo que tiene tu proveedor. No se manda qué ves ni tu lista.
      </T>
      <View style={[styles.card, { flexWrap: 'wrap' }]}>
        <T weight="bold" style={{ flex: 1, minWidth: 160 }}>Fuente</T>
        {(['cinemeta', 'tmdb', 'addon'] as const).map((m) => <Chip key={m} label={META_LABEL[m]} active={p.source === m} onPress={() => void pick(m)} />)}
      </View>
      <View style={[styles.card, { flexDirection: 'column', alignItems: 'stretch', gap: 8 }]}>
        <T weight="bold">Llave de TMDB</T>
        <T kind="caption" color={colors.textSecondary}>
          Gratuita: themoviedb.org → Ajustes → API (la «API Key» o el «Read Access Token»). Con TMDB las filas por plataforma (Netflix, Max…) salen en español y por región. Se guarda solo en este equipo.
        </T>
        <TextInput value={key} onChangeText={setKey} placeholder="Pega aquí tu llave" placeholderTextColor={colors.textTertiary}
          autoCapitalize="none" autoCorrect={false} secureTextEntry style={styles.input} />
        <Button variant="primary" label="Probar y guardar" onPress={() => void saveKey()} />
      </View>
      <View style={[styles.card, { flexDirection: 'column', alignItems: 'stretch', gap: 8 }]}>
        <T weight="bold">Mi servidor (opcional)</T>
        <T kind="caption" color={colors.textSecondary}>Dirección de un servidor de metadatos compatible (la que termina en manifest.json).</T>
        <TextInput value={url} onChangeText={setUrl} placeholder="https://…/manifest.json" placeholderTextColor={colors.textTertiary}
          autoCapitalize="none" autoCorrect={false} keyboardType="url" style={styles.input} />
        <Button label="Probar y guardar" onPress={() => void saveUrl()} />
      </View>
      {msg ? <T kind="label" color={colors.accent}>{msg}</T> : null}
      <T kind="caption" color={colors.textTertiary}>Se aplica al volver a abrir Películas o Series.</T>
      <T kind="caption" color={colors.textTertiary}>This product uses the TMDB API but is not endorsed or certified by TMDB.</T>
    </>
  );
}

/** Saltar intro, resumen y créditos con TheIntroDB. Apagado por defecto: encendido, manda qué título ves. */
/** T-Max PC: lo que solo existe en la computadora (todo se guarda en esta PC, no en el respaldo). */
function PcSettings() {
  const [engine, setEngine] = useState(pcGet('pcEngine', 'mpv'));
  const [hw, setHw] = useState(pcGet('pcHwdec', 'auto-safe'));
  const [secs, setSecs] = useState(pcGet('pcCacheSecs', ''));
  const [extra, setExtra] = useState(pcGet('pcMpvExtra', ''));
  const [full, setFull] = useState(pcGet('pcAutoFull', '1') === '1');
  const [keys, setKeys] = useState(pcKeys());
  const [waiting, setWaiting] = useState<PcAction | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!waiting) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      const next = { ...keys, [waiting]: e.key };
      setKeys(next);
      pcSet('pcKeys', JSON.stringify(next));
      setWaiting(null);
    };
    window.addEventListener('keydown', onKey, { once: true });
    return () => window.removeEventListener('keydown', onKey);
  }, [waiting, keys]);

  const applyMpv = () => void pc()?.applyMpvSettings().then(() => setMsg('Ajustes de mpv aplicados.'));

  return (
    <>
      <T kind="title" weight="bold">Motor de video</T>
      <T color={colors.textSecondary}>
        mpv va dentro de la ventana (el mismo motor del iPad). Si un canal no abre, prueba con VLC o con mpv en su propia
        ventana: tienen que estar instalados en esta computadora.
      </T>
      <View style={[styles.card, { flexWrap: 'wrap' }]}>
        {([['mpv', 'mpv (dentro de T-Max)'], ['vlc', 'VLC (ventana aparte)'], ['mpv-ext', 'mpv (ventana aparte)']] as const).map(([v, l]) => (
          <Chip key={v} label={l} active={engine === v} onPress={() => { setEngine(v); pcSet('pcEngine', v); }} />
        ))}
      </View>

      <T kind="title" weight="bold" style={{ marginTop: 12 }}>Opciones de mpv</T>
      <T color={colors.textSecondary}>Decodificación por hardware:</T>
      <View style={[styles.card, { flexWrap: 'wrap' }]}>
        {([['auto-safe', 'Automática'], ['no', 'Apagada (CPU)'], ['d3d11va', 'D3D11 (Windows)'], ['nvdec', 'NVIDIA'], ['vaapi', 'VA-API (Linux)'], ['videotoolbox', 'Mac']] as const).map(([v, l]) => (
          <Chip key={v} label={l} active={hw === v} onPress={() => { setHw(v); pcSet('pcHwdec', v); applyMpv(); }} />
        ))}
      </View>
      <View style={{ gap: 6 }}>
        <T color={colors.textSecondary}>Segundos de buffer (vacío = el normal):</T>
        <TextInput value={secs} onChangeText={(v) => { const n = v.replace(/[^0-9]/g, ''); setSecs(n); pcSet('pcCacheSecs', n); }} onBlur={applyMpv}
          placeholder="Por ejemplo 20" placeholderTextColor={colors.textTertiary} style={[styles.input, { maxWidth: 240 }]} />
      </View>
      <View style={{ gap: 6, marginTop: 8 }}>
        <T color={colors.textSecondary}>Opciones extra de mpv, una por línea (nombre=valor). Para quien sabe lo que hace:</T>
        <TextInput value={extra} onChangeText={(v) => { setExtra(v); pcSet('pcMpvExtra', v); }} onBlur={applyMpv} multiline
          placeholder={'demuxer-lavf-o=reconnect=1\nvolume-max=150'} placeholderTextColor={colors.textTertiary}
          style={[styles.input, { height: 120, paddingTop: 10, textAlignVertical: 'top' }]} />
      </View>
      {msg && <T color={colors.textSecondary}>{msg}</T>}

      <T kind="title" weight="bold" style={{ marginTop: 12 }}>Pantalla</T>
      <View style={[styles.card, { flexWrap: 'wrap' }]}>
        <Chip label={full ? 'Llenar todo el monitor al abrir un video: sí' : 'Llenar todo el monitor al abrir un video: no'} active={full}
          onPress={() => { setFull(!full); pcSet('pcAutoFull', full ? '0' : '1'); }} />
      </View>

      <T kind="title" weight="bold" style={{ marginTop: 12 }}>Atajos de teclado</T>
      <T color={colors.textSecondary}>Toca un atajo y luego presiona la tecla que quieras.</T>
      <View style={{ gap: 6 }}>
        {PC_ACTIONS.map((a) => (
          <View key={a.id} style={styles.card}>
            <T style={{ flex: 1 }}>{a.label}</T>
            <Chip label={waiting === a.id ? 'Presiona una tecla…' : keyLabel(keys[a.id])} active={waiting === a.id} onPress={() => setWaiting(a.id)} />
          </View>
        ))}
        <Button label="Volver a los atajos de fábrica" style={{ alignSelf: 'flex-start' }} onPress={() => { pcSet('pcKeys', '{}'); setKeys(pcKeys()); }} />
      </View>

      <T kind="title" weight="bold" style={{ marginTop: 12 }}>Pasar la configuración a otros aparatos</T>
      <T color={colors.textSecondary}>
        Guarda un archivo con tus listas, grupos, canales, favoritos y ajustes. En la TV: abre en esta PC la página de
        "Desde el celular" de la TV (en sus Ajustes) y usa Restaurar. En iPhone, iPad o Android: Ajustes → Respaldo → Restaurar
        (el archivo de "Respaldo" de aquí mismo).
      </T>
      <View style={[styles.card, { flexWrap: 'wrap' }]}>
        <Button variant="primary" label="Exportar para la TV…" onPress={() => void pc()?.exportTv().then((p) => p && setMsg(`Guardado: ${p}`)).catch((e) => setMsg(String(e)))} />
      </View>
      <T color={colors.textTertiary}>T-Max PC {pc()?.version ?? ''}</T>
    </>
  );
}

function SkipSettings() {
  const [m, setM] = useState<SkipMode | null>(null);
  useEffect(() => {
    void getSkipMode().then(setM);
  }, []);
  if (!m) return null;
  return (
    <>
      <T kind="title" weight="bold" style={{ marginTop: 12 }}>Saltar intro y créditos</T>
      <T color={colors.textSecondary}>
        Usa TheIntroDB, una base de datos gratuita que arma la comunidad. Encendido, al abrir una película o un episodio se
        le pide a theintrodb.org dónde empieza y termina la intro: para eso se manda el número de TMDB del título (y la
        temporada y el episodio). TheIntroDB ve eso y la IP de tu casa. Solo funciona con títulos que traen su número de TMDB.
      </T>
      <View style={[styles.card, { flexWrap: 'wrap' }]}>
        {(['off', 'button', 'auto'] as const).map((v) => (
          <Chip key={v} label={SKIP_LABEL[v]} active={m === v} onPress={() => { setM(v); void setSkipMode(v); }} />
        ))}
      </View>
    </>
  );
}

/**
 * Trakt (opcional) en el celular: sin QR, con un link que abre la página de activación en el navegador (el código se
 * copia solo para pegarlo). T-Max no trae llave (repositorio público): se usa la de tu propia app de Trakt.
 */
function TraktSettings() {
  const [st, setSt] = useState<TraktStatus | null>(null);
  const [id, setId] = useState('');
  const [secret, setSecret] = useState('');
  const [code, setCode] = useState<DeviceCode | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const reload = () => void traktStatus().then(setSt);
  useEffect(reload, []);
  useEffect(() => {
    if (!code) return;
    let alive = true;
    let wait = code.interval * 1000;
    const until = Date.now() + code.expiresIn * 1000;
    let t: ReturnType<typeof setTimeout>;
    const tick = async () => {
      if (!alive) return;
      if (Date.now() > until) {
        setCode(null);
        setMsg('El código venció. Vuelve a tocar «Conectar».');
        return;
      }
      const r = await traktPollConnect(code);
      if (!alive) return;
      if (r === 'ok') {
        setCode(null);
        setMsg('¡Conectado!');
        reload();
        return;
      }
      if (r === 'fail') {
        setCode(null);
        setMsg('Trakt no autorizó la conexión. Vuelve a intentarlo.');
        return;
      }
      if (r === 'slow') wait += 2000;
      t = setTimeout(() => void tick(), wait);
    };
    t = setTimeout(() => void tick(), wait);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [code]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!st) return null;
  const openLink = async (c: DeviceCode) => {
    await Clipboard.setStringAsync(c.userCode).catch(() => false);
    await Linking.openURL(`${c.url}?code=${encodeURIComponent(c.userCode)}`).catch(() => {});
  };
  const connect = async () => {
    Keyboard.dismiss();
    try {
      setMsg('Pidiendo el código a Trakt…');
      if (id.trim() && secret.trim()) await setTraktApp(id, secret);
      const c = await traktStartConnect();
      setCode(c);
      setMsg(null);
      await openLink(c);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <>
      <T kind="title" weight="bold" style={{ marginTop: 12 }}>Trakt (opcional)</T>
      <T color={colors.textSecondary}>
        Conectado, T-Max avisa a tu cuenta de Trakt qué película o episodio ves (por su número de TMDB) y hasta dónde
        llegaste; al terminar lo marca como visto. Solo se manda a tu cuenta.
      </T>
      {st.connected ? (
        <View style={[styles.card, { flexWrap: 'wrap' }]}>
          <T weight="bold" color={colors.accent} style={{ flex: 1, minWidth: 160 }}>Conectado{st.user ? ` como ${st.user}` : ''}</T>
          <Button label="Desconectar" onPress={() => void traktDisconnect().then(() => { setMsg('Desconectado.'); reload(); })} />
        </View>
      ) : code ? (
        <View style={[styles.card, { flexDirection: 'column', alignItems: 'stretch', gap: 8 }]}>
          <T>Se abrió la página de Trakt y el código ya está copiado: pégalo ahí y acepta.</T>
          <T kind="display" weight="bold" color={colors.accent} style={{ textAlign: 'center' }}>{code.userCode}</T>
          <Button variant="primary" label="Abrir trakt.tv/activate" onPress={() => void openLink(code)} />
          <T kind="caption" color={colors.textSecondary}>Esperando a que lo autorices… (también puedes hacerlo desde otro equipo)</T>
          <Button label="Cancelar" onPress={() => setCode(null)} />
        </View>
      ) : (
        <View style={[styles.card, { flexDirection: 'column', alignItems: 'stretch', gap: 8 }]}>
          <T kind="caption" color={colors.textSecondary}>
            1) En trakt.tv → Settings → Your API Apps → New Application (Redirect uri: urn:ietf:wg:oauth:2.0:oob).
            2) Pega aquí su Client ID y Client Secret. 3) Conectar. Se guardan solo en este equipo.
          </T>
          <TextInput value={id} onChangeText={setId} placeholder={st.hasApp ? 'Client ID (ya guardado)' : 'Client ID'} placeholderTextColor={colors.textTertiary}
            autoCapitalize="none" autoCorrect={false} style={styles.input} />
          <TextInput value={secret} onChangeText={setSecret} placeholder={st.hasApp ? 'Client Secret (ya guardado)' : 'Client Secret'} placeholderTextColor={colors.textTertiary}
            autoCapitalize="none" autoCorrect={false} secureTextEntry style={styles.input} />
          <Button variant="primary" label="Conectar" onPress={() => void connect()} />
        </View>
      )}
      {msg ? <T kind="label" color={colors.accent}>{msg}</T> : null}
    </>
  );
}
