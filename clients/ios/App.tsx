// T-Max para iPhone/iPad. Todo corre en el dispositivo: sin cuentas, sin servidores de T-Max.
import { Manrope_400Regular, Manrope_500Medium, Manrope_600SemiBold, Manrope_700Bold, useFonts } from '@expo-google-fonts/manrope';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { ActivityIndicator, AppState, StyleSheet, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';

import { getDb } from './src/data/db';
import { loadLocks, onLocks } from './src/data/parental';
import { invalidateLangs } from './src/data/playerPrefs';
import { invalidatePrefs } from './src/data/prefs';
import { askOnStart, listProfiles, loadCurrentProfile, onProfile, setProfileReload, type Profile } from './src/data/profiles';
import { onSleep, setSleep, sleepUntil } from './src/data/sleep';
import { invalidatePlaybackCache } from './src/data/playback';
import { getChannelByKey, type ChannelItem } from './src/data/queries';
import { needsAutoRefresh } from './src/data/settings-model';
import { ensureProSources } from './src/edition';
import { ensureProPlugins, listPlugins, onPluginsChanged, updatePlugins } from './src/data/plugins';
import { currentProfile } from './src/data/profiles';
import { listSources, sourceSettings } from './src/data/sources';
import { refreshSource } from './src/data/sync';
import type { VodPlayRequest } from './src/data/vod';
import DvrEngine from './src/dvr/DvrEngine';
import { onNotificationTap } from './src/platform/notify';
import DvrScreen from './src/screens/DvrScreen';
import LiveScreen from './src/screens/LiveScreen';
import MultiScreen from './src/screens/MultiScreen';
import MyProgramsScreen from './src/screens/MyProgramsScreen';
import PluginPlayer from './src/screens/PluginPlayer';
import PluginsScreen from './src/screens/PluginsScreen';
import PluginHost from './src/ui/PluginHost';
import PlayerScreen from './src/screens/PlayerScreen';
import { IS_PC } from './src/platform/pc';
import { VideoStageHost } from './src/ui/VideoStage';
import ProfilePicker from './src/screens/ProfilePicker';
import SettingsScreen from './src/screens/SettingsScreen';
import VodPlayerScreen from './src/screens/VodPlayerScreen';
import VodScreen from './src/screens/VodScreen';
import { colors } from './src/theme';
import Rail, { type Section } from './src/ui/Rail';
import { useIsCompact, useIsPhone } from './src/ui/layout';
import { useBack } from './src/ui/back';
import { Button, T } from './src/ui/kit';

// Al cambiar de perfil cambia el idioma preferido: se vuelve a leer.
// El idioma y el estilo de subtítulos son de cada perfil: se vuelven a leer al cambiar.
setProfileReload(async () => {
  invalidateLangs();
  invalidatePrefs();
});
import UpdateBanner from './src/ui/UpdateBanner';
import PinHost from './src/ui/PinHost';
import { enterProfile, guardKid } from './src/ui/family';


export default function App() {
  const phone = useIsPhone();
  const compact = useIsCompact();
  const [fontsLoaded] = useFonts({ Manrope_400Regular, Manrope_500Medium, Manrope_600SemiBold, Manrope_700Bold });
  const [ready, setReady] = useState(false);
  const [section, setSection] = useState<Section>('live');
  const [dataVersion, setDataVersion] = useState(0);
  const [player, setPlayer] = useState<{ list: ChannelItem[]; index: number; autoRecord?: { until: number | null } } | null>(null);
  const [firstRun, setFirstRun] = useState(false);
  const [vodPlayer, setVodPlayer] = useState<VodPlayRequest | null>(null);
  // iPad: dos canales a la vez.
  const [multi, setMulti] = useState<{ first: ChannelItem; list: ChannelItem[] } | null>(null);
  // Android: Atrás fuera de TV en vivo regresa a TV en vivo (las pantallas internas responden antes).
  useBack(section !== 'live', () => setSection('live'));
  const [progressVersion, setProgressVersion] = useState(0);
  const [liveFocus, setLiveFocus] = useState<{ channel: ChannelItem; n: number } | null>(null);
  const [dvrVersion, setDvrVersion] = useState(0);
  // Perfiles: "¿Quién está viendo?" al abrir (o desde Ajustes).
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [profileId, setProfileId] = useState('main');
  const [picking, setPicking] = useState<'start' | 'settings' | null>(null);

  // Cambiar de perfil o de bloqueos: todo se vuelve a leer (favoritos, avance, lo que se ve).
  useEffect(() => {
    const a = onProfile((p) => {
      setProfileId(p.id);
      setDataVersion((v) => v + 1);
      setProgressVersion((v) => v + 1);
    });
    const b = onLocks(() => setDataVersion((v) => v + 1));
    return () => {
      a();
      b();
    };
  }, []);

  // Dormir: aviso un minuto antes; al llegar la hora se cierra el video y la pantalla queda en negro.
  const [asleep, setAsleep] = useState(false);
  const [sleepWarn, setSleepWarn] = useState(false);
  useEffect(() => {
    const check = () => {
      const u = sleepUntil();
      if (!u) return setSleepWarn(false);
      const left = u - Date.now();
      if (left > 0) return setSleepWarn(left <= 60000);
      setSleep(0);
      setSleepWarn(false);
      setPlayer(null);
      setVodPlayer(null);
      setMulti(null);
      setAsleep(true);
    };
    const t = setInterval(check, 5000);
    const off = onSleep(check);
    return () => {
      clearInterval(t);
      off();
    };
  }, []);

  const openPicker = (why: 'start' | 'settings') => {
    listProfiles().then((l) => {
      setProfiles(l);
      setPicking(why);
    }).catch(() => {});
  };
  const pickProfile = async (p: Profile) => {
    try {
      if (!(await enterProfile(p))) return;
    } catch {
      return;
    }
    setPicking(null);
    setPlayer(null);
    setVodPlayer(null);
    setMulti(null);
    setSection('live');
  };
  /** En perfil infantil, Ajustes pide el PIN de control parental. */
  const changeSection = async (s: Section) => {
    if (s === 'settings' && s !== section && !(await guardKid('Ajustes está protegido en el perfil infantil'))) return;
    setSection(s);
  };

  // Fuentes con "Actualizar sola": al abrir T-Max o al volver a ella, si ya toca.
  useEffect(() => {
    if (!ready) return;
    let running = false;
    const run = async () => {
      if (running) return;
      running = true;
      try {
        const due = (await listSources()).filter((s) => s.enabled && needsAutoRefresh(sourceSettings(s), s.lastRefresh, Date.now()));
        for (const s of due) await refreshSource(s).catch(() => {});
        if (due.length) {
          invalidatePlaybackCache();
          setDataVersion((v) => v + 1);
        }
      } finally {
        running = false;
      }
    };
    run();
    const sub = AppState.addEventListener('change', (st) => st === 'active' && void run());
    return () => sub.remove();
  }, [ready]);

  // Tocar un aviso de Mis programas (o de una grabación) abre ese canal.
  useEffect(() => {
    if (!ready) return;
    return onNotificationTap((d) => {
      getChannelByKey(d.channelKey).then((c) => {
        if (!c) return;
        setVodPlayer(null);
        setSection('live');
        setPlayer({ list: [c], index: 0 });
      }).catch(() => {});
    });
  }, [ready]);
  // Películas, Series y Plugins se montan la primera vez que se abren y luego conservan su estado.
  const [visited, setVisited] = useState<{ movies: boolean; series: boolean; plugins: boolean }>({ movies: false, series: false, plugins: false });

  useEffect(() => {
    if ((section === 'movies' || section === 'series' || section === 'plugins') && !visited[section]) setVisited((v) => ({ ...v, [section]: true }));
  }, [section, visited]);

  // Pestaña Plugins: solo si hay alguno encendido (y nunca en el perfil infantil: su contenido no tiene clasificación).
  const [hasPlugins, setHasPlugins] = useState(false);
  useEffect(() => {
    const check = () => void listPlugins().then((l) => setHasPlugins(l.some((p) => p.enabled) && !currentProfile().kid)).catch(() => {});
    check();
    return onPluginsChanged(check);
  }, [profileId]);
  useEffect(() => {
    if (section === 'plugins' && !hasPlugins) setSection('live');
  }, [section, hasPlugins]);
  // T-MaxPro deja puestos sus plugins; luego, una vez al día, se buscan versiones nuevas. Sin internet no pasa nada.
  useEffect(() => {
    if (!ready) return;
    void ensureProPlugins().catch(() => {}).then(() => updatePlugins()).catch(() => {});
  }, [ready]);

  useEffect(() => {
    (async () => {
      await getDb();
      // T-MaxPro: deja las listas integradas en su lugar antes de ver si hay fuentes.
      await ensureProSources().catch(() => {});
      const prof = await loadCurrentProfile().catch(() => null);
      if (prof) setProfileId(prof.id);
      await loadLocks().catch(() => {});
      const plist = await listProfiles().catch(() => []);
      // Con varios perfiles se pregunta al abrir, salvo que se eligió "entrar con el último"
      // (aun así se pregunta si ese perfil tiene PIN, para no saltarse el PIN).
      if (plist.length > 1 && ((await askOnStart().catch(() => true)) || !!prof?.pin)) {
        setProfiles(plist);
        setPicking('start');
      }
      const sources = await listSources();
      if (sources.length === 0) {
        setFirstRun(true);
        setSection('settings');
      }
      setReady(true);
    })().catch(() => setReady(true));
  }, []);

  if (!fontsLoaded || !ready) {
    return (
      <View style={[styles.root, { alignItems: 'center', justifyContent: 'center' }]}>
        <ActivityIndicator color={colors.accent} />
      </View>
    );
  }

  const bump = () => setDataVersion((v) => v + 1);

  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      {/* nativeID: en T-Max PC el video (mpv) va detrás de la página y aquí se abre el hueco para verlo. */}
      <SafeAreaView nativeID="tmax-main" style={styles.root} edges={['top', 'bottom', 'left', 'right']}>
        <View style={[styles.shell, compact && styles.shellCompact, phone && styles.shellPhone]}>
          {phone ? <Rail horizontal plugins={hasPlugins} section={section} onChange={(s) => void changeSection(s)} /> : <Rail compact={compact} plugins={hasPlugins} section={section} onChange={(s) => void changeSection(s)} />}
          <View style={{ flex: 1 }}>
            <View style={[styles.fill, section !== 'live' && styles.hidden]}>
              <LiveScreen
                dataVersion={dataVersion}
                previewEnabled={section === 'live' && !player && !multi && !asleep && !picking}
                onFullscreen={(list, index, opts) => setPlayer({ list, index, autoRecord: opts?.autoRecord })}
                onOpenSettings={() => setSection('settings')}
                focus={liveFocus}
                onDataChanged={bump}
                onPlayVod={setVodPlayer}
              />
            </View>
            {visited.movies && (
              <View style={[styles.fill, section !== 'movies' && styles.hidden]}>
                <VodScreen kind="movie" dataVersion={dataVersion} progressVersion={progressVersion} onPlay={setVodPlayer} onOpenSettings={() => setSection('settings')} />
              </View>
            )}
            {visited.series && (
              <View style={[styles.fill, section !== 'series' && styles.hidden]}>
                <VodScreen kind="series" dataVersion={dataVersion} progressVersion={progressVersion} onPlay={setVodPlayer} onOpenSettings={() => setSection('settings')} />
              </View>
            )}
            {visited.plugins && hasPlugins && (
              <View style={[styles.fill, section !== 'plugins' && styles.hidden]}>
                <PluginsScreen progressVersion={progressVersion} onPlay={setVodPlayer} />
              </View>
            )}
            {section === 'settings' && <SettingsScreen key={profileId} onDataChanged={() => { setFirstRun(false); bump(); }} startWithAdd={firstRun} onPickProfile={() => openPicker('settings')} />}
            {section === 'my' && <MyProgramsScreen dataVersion={dataVersion + dvrVersion} onWatch={(c) => setPlayer({ list: [c], index: 0 })} />}
            {section === 'dvr' && <DvrScreen dataVersion={dataVersion + dvrVersion} onPlay={setVodPlayer} />}
          </View>
        </View>
      </SafeAreaView>
      {/* Reproductor único de TV en vivo: la ventanita y la pantalla completa son el mismo (no recarga al agrandar). */}
      <VideoStageHost />
      <DvrEngine onChange={() => setDvrVersion((v) => v + 1)} />
      {/* Cajas invisibles donde corre el código de los plugins (solo mientras se usan). */}
      <PluginHost />
      <UpdateBanner hidden={!!player || !!vodPlayer || !!multi || !!picking} />
      {vodPlayer?.queue.some(it => !!it.plugin) ? (
        <PluginPlayer request={vodPlayer} profile={profileId} onClose={() => { setVodPlayer(null); setProgressVersion(v => v + 1); }} />
      ) : vodPlayer && <VodPlayerScreen request={vodPlayer} onClose={() => { setVodPlayer(null); setProgressVersion((v) => v + 1); }} />}
      {picking && (
        <ProfilePicker profiles={profiles} current={profileId} onPick={(p) => void pickProfile(p)} onCancel={picking === 'settings' ? () => setPicking(null) : undefined} />
      )}
      {multi && (
        <MultiScreen first={multi.first} list={multi.list} onClose={(keep) => {
          const list = multi.list;
          setMulti(null);
          const i = list.findIndex((c) => c.key === keep.key);
          setPlayer(i >= 0 ? { list, index: i } : { list: [keep], index: 0 });
        }} />
      )}
      {player && <PlayerScreen list={player.list} startIndex={player.index} autoRecord={player.autoRecord}
        onMulti={phone || IS_PC ? undefined : (c) => { const list = player.list; setPlayer(null); setMulti({ first: c, list }); }} onClose={(last) => { setPlayer(null); setLiveFocus({ channel: last, n: Date.now() }); bump(); }} />}
      {sleepWarn && !asleep && (
        <View style={styles.sleepWarn}>
          <T weight="semibold" style={{ flex: 1 }}>T-Max se va a dormir en 1 minuto.</T>
          <Button compact variant="primary" label="Seguir viendo" onPress={() => setSleep(0)} />
        </View>
      )}
      {asleep && (
        <View style={[StyleSheet.absoluteFill, styles.asleep]}>
          <T color="#6C727C">T-Max se durmió.</T>
          <Button label="Seguir viendo" onPress={() => setAsleep(false)} />
        </View>
      )}
      <PinHost />
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  shell: { flex: 1, flexDirection: 'row', gap: 12, padding: 16 },
  shellCompact: { padding: 6, gap: 6 },
  shellPhone: { flexDirection: 'column-reverse', padding: 8, gap: 8 },
  fill: { flex: 1 },
  hidden: { display: 'none' },
  asleep: { backgroundColor: '#000', alignItems: 'center', justifyContent: 'center', gap: 16 },
  sleepWarn: { position: 'absolute', top: 24, alignSelf: 'center', width: 420, maxWidth: '92%', flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 16, backgroundColor: colors.overlayPanel },
});
