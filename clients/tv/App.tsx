// T-Max TV (Android TV; Apple TV más adelante). Comparte datos, reproductor y tipografía con la
// app del celular (clients/ios/src) y tiene pantallas propias pensadas para control remoto.
import './src/tvTheme'; // tamaños de letra de TV, antes de dibujar nada
import { Manrope_400Regular, Manrope_500Medium, Manrope_600SemiBold, Manrope_700Bold, useFonts } from '@expo-google-fonts/manrope';
import { StatusBar } from 'expo-status-bar';
import { Component, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, BackHandler, ScrollView, StyleSheet, Text, View } from 'react-native';

import { getDb } from '@shared/data/db';
import { colors } from '@shared/theme';

import { TmaxTv } from './modules/tmax-tv';
import { userVodFor, type UserVod } from '@shared/data/vod';
import { applyBackup, buildBackup } from './src/backup';
import { addRemoteToken, handlePhoneForm, makePin, startPhoneServer } from './src/phone';
import { applySubStyle, fontLabel, subFontArrived } from './src/subStyle';
import TvAddSource from './src/TvAddSource';
import TvLive from './src/TvLive';
import TvVod from './src/TvVod';
import TvPlugins from './src/TvPlugins';
import PluginHost from '@shared/ui/PluginHost';
import { ensureProPlugins, listPlugins, onPluginsChanged, updatePlugins } from '@shared/data/plugins';
import TvSearch from './src/TvSearch';
import { getChannelByKey, type ChannelItem } from '@shared/data/queries';
import { listReminders, type Reminder } from '@shared/data/reminders';
import { loadTvPrefs, onTvPrefs } from './src/tvPrefs';
import type { Nav, Section } from './src/ui';
import { invalidatePlaybackCache } from '@shared/data/playback';
import { IS_PRO, ensureProSources } from '@shared/edition';
import { listSources, sourceSettings } from '@shared/data/sources';
import { afterRefresh, getListPrefs } from './src/listPrefs';
import { cleanupOnStart } from './src/storage';
import { installNativeEpgReader } from './src/epgNative';

// Guías XMLTV: lector nativo por partes (.gz y .xz incluidos).
installNativeEpgReader();
import { refreshSource, setEpgWindow } from '@shared/data/sync';
import TvSettings from './src/TvSettings';

import { TV_VERSION } from './src/version';
import { setJellyfinDevice } from '@shared/data/jellyfin';
import { checkTvUpdate, installTvUpdate, type TvUpdate } from './src/tvUpdate';
import { setCapture } from './src/remote';
import { onSleep, setSleep, sleepUntil } from './src/sleep';
import { loadLocks, parentalPin } from './src/parental';
import PinPad from './src/PinPad';
import TvMulti from './src/TvMulti';
import TvRecordings from './src/TvRecordings';
import { recTick } from './src/tvRec';
import ProfilePicker from './src/ProfilePicker';
import { askOnStart, listProfiles, loadCurrentProfile, onProfile, switchProfile, type Profile } from './src/profiles';
import { Pressable } from 'react-native';
import { FocusTrap } from './src/ui';

export { TV_VERSION };

setJellyfinDevice('T-Max (TV)', TV_VERSION);

type Fatal = { message: string; stack?: string };

function ErrorScreen({ f, step }: { f: Fatal; step: string }) {
  return (
    <ScrollView style={styles.root} contentContainerStyle={{ padding: 32, gap: 12 }}>
      <Text style={[styles.mono, { color: colors.danger, fontSize: 22 }]}>T-Max TV {TV_VERSION} · error en: {step}</Text>
      <Text style={[styles.mono, { color: colors.text, fontSize: 18 }]}>{f.message}</Text>
      <Text style={[styles.mono, { color: colors.textSecondary, fontSize: 13 }]}>{(f.stack ?? '').split('\n').slice(0, 14).join('\n')}</Text>
      <Text style={[styles.mono, { color: colors.textTertiary, fontSize: 14 }]}>Toma una foto de esta pantalla y mándala.</Text>
    </ScrollView>
  );
}

class Boundary extends Component<{ step: string; children: ReactNode }, { f: Fatal | null }> {
  state = { f: null as Fatal | null };
  static getDerivedStateFromError(e: unknown) {
    const err = e instanceof Error ? e : new Error(String(e));
    return { f: { message: err.message, stack: err.stack } };
  }
  render() {
    return this.state.f ? <ErrorScreen f={this.state.f} step={this.props.step} /> : this.props.children;
  }
}

export default function App() {
  const [fontsLoaded, fontError] = useFonts({ Manrope_400Regular, Manrope_500Medium, Manrope_600SemiBold, Manrope_700Bold });
  const [fontsTimeout, setFontsTimeout] = useState(false);
  const [dbReady, setDbReady] = useState(false);
  const [fatal, setFatal] = useState<Fatal | null>(null);
  const [step, setStep] = useState('arranque');
  const [screen, setScreen] = useState<Section | 'settings' | 'add' | 'multi'>('live');
  const [multiCh, setMultiCh] = useState<ChannelItem | null>(null);
  const section = useRef<Section>('live'); // a dónde regresar desde Ajustes o "agregar lista"
  const [busy, setBusy] = useState<string | null>(null);
  const [watch, setWatch] = useState<ChannelItem | null>(null);
  const [alarm, setAlarm] = useState<Reminder | null>(null);
  const [dataVersion, setDataVersion] = useState(0);
  const [phone, setPhone] = useState({ ok: false, ip: '', pin: '' });
  const [notice, setNotice] = useState<string | null>(null);
  const [update, setUpdate] = useState<TvUpdate | null>(null);
  const [updPct, setUpdPct] = useState<number | null>(null);
  // Al cerrar el aviso de actualización, la selección regresa a "Buscar actualización" (en Ajustes).
  const [aimUpd, setAimUpd] = useState(false);
  const onScreen = useRef(screen);
  onScreen.current = screen;
  // Solo si se está en Ajustes (si el aviso salió en otra pantalla, ahí no hay a dónde regresar).
  const aimUpdate = () => {
    if (onScreen.current === 'settings') setAimUpd(true);
  };
  // Temporizador para dormir: aviso el último minuto y, al terminar, pantalla negra sin video.
  const [searchText, setSearchText] = useState<{ text: string; n: number } | null>(null);
  const [asleep, setAsleep] = useState(false);
  // Perfiles y control parental: hasta saber el perfil activo no se muestra nada (para no enseñar lo bloqueado).
  const [profile, setProfile] = useState<Profile | null>(null);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [picking, setPicking] = useState(false);
  const [pinAsk, setPinAsk] = useState<{ title: string; hint?: string; check: (pin: string) => boolean | Promise<boolean>; then: () => void } | null>(null);
  const [sleepWarn, setSleepWarn] = useState(false);
  // Título elegido en "Continuar viendo" de la pantalla de inicio de la TV (se abre en Películas o Series).
  const [contKey, setContKey] = useState<string | null>(null);
  const openLaunchCont = async (key: string) => {
    const u = (await userVodFor([key]).catch(() => new Map<string, UserVod>())).get(key);
    if (!u) return;
    const s = u.kind === 'movie' ? 'movies' : 'series';
    section.current = s;
    setScreen(s);
    setContKey(key);
  };
  useEffect(() => {
    const sub = TmaxTv?.addListener?.('onCont', (e) => void openLaunchCont(e.key));
    return () => sub?.remove();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    // Ya con perfil elegido (y su PIN, si tiene): si T-Max se abrió desde la fila del launcher, a ese título.
    if (!profile || picking) return;
    const k = TmaxTv?.takeLaunchCont?.();
    if (k) void openLaunchCont(k);
  }, [profile?.id, picking]); // eslint-disable-line react-hooks/exhaustive-deps

  // Pestaña Plugins: solo con alguno encendido y nunca en el perfil infantil (su contenido no tiene clasificación).
  const [hasPlugins, setHasPlugins] = useState(false);
  useEffect(() => {
    if (!dbReady) return;
    const check = () => void listPlugins().then((l) => setHasPlugins(l.some((p) => p.enabled) && !profile?.kid)).catch(() => {});
    check();
    return onPluginsChanged(check);
  }, [dbReady, profile?.id, profile?.kid]);
  useEffect(() => {
    if (screen === 'plugins' && !hasPlugins) {
      section.current = 'live';
      setScreen('live');
    }
  }, [screen, hasPlugins]);
  // T-MaxPro deja puestos sus plugins; una vez al día se buscan versiones nuevas. Sin internet no pasa nada.
  useEffect(() => {
    if (dbReady) void ensureProPlugins().catch(() => {}).then(() => updatePlugins()).catch(() => {});
  }, [dbReady]);

  useEffect(() => {
    const t = setTimeout(() => setFontsTimeout(true), 8000);
    setStep('base de datos');
    getDb()
      // T-MaxPro: deja las listas integradas en su lugar antes de mostrar nada.
      .then(() => ensureProSources().catch(() => false))
      .then(() => setDbReady(true))
      .catch((e: unknown) => setFatal({ message: `Base de datos: ${e instanceof Error ? e.message : String(e)}`, stack: e instanceof Error ? e.stack : undefined }));
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    if (!dbReady) return;
    (async () => {
      const p = await loadCurrentProfile().catch(() => null);
      await loadLocks().catch(() => {});
      const list = await listProfiles().catch(() => []);
      setProfiles(list);
      // Con varios perfiles se pregunta al abrir, salvo que se eligió "entrar con el último"
      // (aun así se pregunta si ese perfil tiene PIN, para no saltarse el PIN).
      if (list.length > 1 && ((await askOnStart().catch(() => true)) || !!p?.pin)) setPicking(true);
      setProfile(p ?? { id: 'main', name: 'Principal', kid: false, pin: '' });
    })();
    return onProfile(setProfile);
  }, [dbReady]);

  /** Pide un PIN y, si es correcto, sigue. */
  const askPin = (title: string, hint: string | undefined, check: (pin: string) => boolean | Promise<boolean>, then: () => void) => {
    setCapture('none');
    setPinAsk({ title, hint, check, then });
  };

  /** Entrar a un perfil: su PIN si tiene; si se sale de uno infantil, el PIN de control parental. */
  const pickProfile = async (p: Profile) => {
    const cur = profile;
    const go = () => {
      void switchProfile(p.id)
        .then((np) => {
          setProfile(np);
          setPicking(false);
          section.current = 'live';
          setScreen('live');
        })
        .catch((e: unknown) => setNotice(`No se pudo cambiar de perfil: ${e instanceof Error ? e.message : String(e)}`));
    };
    if (cur && p.id === cur.id) return setPicking(false);
    if (p.pin) return askPin(`PIN de ${p.name}`, undefined, (x) => x === p.pin, go);
    const parental = await parentalPin();
    if (cur?.kid && !p.kid && parental) return askPin('PIN de control parental', 'Para salir del perfil infantil', (x) => x === parental, go);
    go();
  };

  /** En perfil infantil, Ajustes y Agregar piden el PIN de control parental. */
  const guarded = (open: () => void) => {
    if (!profile?.kid) return open();
    void parentalPin().then((pp) => {
      if (!pp) return open();
      askPin('PIN de control parental', 'Ajustes está protegido en el perfil infantil', (x) => x === pp, open);
    });
  };

  // Página para configurar desde el celular (solo red local, con PIN).
  useEffect(() => {
    if (!dbReady) return;
    const pin = makePin();
    try {
      const r = startPhoneServer(pin);
      setPhone({ ...r, pin });
    } catch {
      setPhone({ ok: false, ip: '', pin });
    }
    const sub = TmaxTv?.addListener('onPhoneForm', (form) => {
      // T-MaxPro: desde el celular solo control remoto, texto y fuentes de subtítulos (nada de listas ni respaldos).
      if (IS_PRO && form.action !== 'pair' && form.action !== 'font' && form.action !== 'text') {
        setNotice('En T-MaxPro las listas ya vienen puestas.');
        setTimeout(() => setNotice(null), 4000);
        return;
      }
      if (form.action === 'backup') {
        void buildBackup()
          .then((j) => {
            TmaxTv?.setBackup?.(j);
            setNotice('Respaldo enviado al celular');
          })
          .catch((e: unknown) => setNotice(`No se pudo armar el respaldo: ${e instanceof Error ? e.message : String(e)}`))
          .finally(() => setTimeout(() => setNotice(null), 4000));
        return;
      }
      if (form.action === 'restore') {
        setNotice('Restaurando respaldo…');
        void applyBackup(form.data ?? '')
          .then((r) => {
            // Lo más seguro es volver a abrir la app (perfiles, bloqueos y ajustes se leen al arrancar).
            setNotice(`Respaldo restaurado (${r.sources} listas). T-Max se cerrará en 5 segundos; ábrela de nuevo.`);
            setTimeout(() => BackHandler.exitApp(), 5000);
          })
          .catch((e: unknown) => {
            setNotice(`No se pudo restaurar: ${e instanceof Error ? e.message : String(e)}`);
            setTimeout(() => setNotice(null), 6000);
          });
        return;
      }
      if (form.action === 'pair') {
        void addRemoteToken(form.token ?? '');
        setNotice('Celular vinculado como control remoto');
        setTimeout(() => setNotice(null), 4000);
        return;
      }
      // Fuente para los subtítulos enviada desde el celular (ya quedó guardada en la TV).
      if (form.action === 'font') {
        subFontArrived(form.name ?? '');
        setNotice(`Fuente agregada para los subtítulos: ${fontLabel(form.name ?? '')}`);
        setTimeout(() => setNotice(null), 5000);
        return;
      }
      // Texto escrito en el control del celular → se abre el buscador con ese texto.
      if (form.action === 'text') {
        setSearchText({ text: (form.text ?? '').slice(0, 80), n: Date.now() });
        section.current = 'search';
        setScreen('search');
        return;
      }
      setNotice('Recibiendo fuente desde el celular…');
      handlePhoneForm(form, (m) => setNotice(`Desde el celular: ${m}`))
        .then((msg) => {
          setNotice(msg);
          setDataVersion((v) => v + 1);
        })
        .catch((e: unknown) => setNotice(`Desde el celular: ${e instanceof Error ? e.message : String(e)}`))
        .finally(() => setTimeout(() => setNotice(null), 6000));
    });
    return () => {
      sub?.remove();
      try {
        TmaxTv?.stopServer();
      } catch {}
    };
  }, [dbReady]);

  // Atrás en "agregar lista" regresa a donde estabas (Ajustes y las secciones manejan su propio Atrás).
  const addFrom = useRef<Section | 'settings'>('live');
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (update && updPct === null) {
        setUpdate(null);
        return true;
      }
      if (screen === 'add') {
        setScreen(addFrom.current);
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [screen, update, updPct]);

  // Al abrir: borrar instaladores de actualizaciones ya instaladas y, una vez al día, la guía vieja.
  useEffect(() => {
    if (!dbReady) return;
    // Grabaciones: revisar cada 30 s qué empezar, seguir o terminar (también las que se cortaron al cerrar la app).
    const r0 = setTimeout(() => void recTick().catch(() => {}), 5000);
    const ri = setInterval(() => void recTick().catch(() => {}), 30000);
    const t = setTimeout(() => void cleanupOnStart().catch(() => {}), 15000);
    return () => {
      clearTimeout(t);
      clearTimeout(r0);
      clearInterval(ri);
    };
  }, [dbReady]);

  // Al abrir: revisar (máx. una vez al día) si hay una versión nueva de T-Max TV publicada.
  useEffect(() => {
    if (!dbReady) return;
    const t = setTimeout(() => {
      checkTvUpdate(false).then((u) => u && setUpdate(u)).catch(() => {});
    }, 6000);
    return () => clearTimeout(t);
  }, [dbReady]);
  useEffect(() => {
    if (update) setCapture('none'); // que OK llegue a los botones del aviso
  }, [update]);

  // Estilo de los subtítulos (por perfil): se manda a la parte nativa al abrir la app.
  useEffect(() => {
    if (dbReady) void applySubStyle().catch(() => {});
  }, [dbReady]);

  // Horas de guía a guardar (Ajustes → Guía): se le dicen a la parte compartida que lee la guía.
  useEffect(() => {
    const apply = (p: { guideBack: string; guideAhead: string }) => setEpgWindow(Number(p.guideBack) || 6, Number(p.guideAhead) || 36);
    loadTvPrefs().then(apply).catch(() => {});
    return onTvPrefs(apply);
  }, []);

  useEffect(() => {
    const check = () => {
      const u = sleepUntil();
      if (!u) return setSleepWarn(false);
      const left = u - Date.now();
      if (left > 0) return setSleepWarn(left <= 60000);
      setSleep(0);
      setSleepWarn(false);
      setCapture('none');
      setAsleep(true);
    };
    const every = setInterval(check, 5000);
    const off = onSleep(check);
    return () => {
      clearInterval(every);
      off();
    };
  }, []);

  // Recordatorios de la guía: la TV avisa al empezar el programa o unos minutos antes (Ajustes).
  useEffect(() => {
    if (!dbReady) return;
    const shown = new Set<string>();
    const tick = async () => {
      const t = Date.now();
      const before = Number((await loadTvPrefs()).remindBefore) * 60000;
      const due = (await listReminders(false)).find((x) => x.start <= t + before + 30000 && x.start > t - 10 * 60000 && !shown.has(x.id));
      if (due) {
        shown.add(due.id);
        setCapture('none');
        setAlarm(due);
      }
    };
    void tick().catch(() => {});
    const every = setInterval(() => void tick().catch(() => {}), 30000);
    return () => clearInterval(every);
  }, [dbReady]);

  const watchAlarm = async () => {
    const a = alarm;
    setAlarm(null);
    if (!a) return;
    const ch = await getChannelByKey(a.channel_key).catch(() => null);
    if (ch) nav.watch(ch);
    else setNotice('Ese canal ya no está en tus listas.');
  };

  const checkNow = async () => {
    setNotice('Buscando actualización…');
    try {
      const u = await checkTvUpdate(true);
      if (u) {
        setNotice(null);
        setUpdate(u);
      } else setNotice(`Ya tienes la última versión (${TV_VERSION}).`);
    } catch (e: unknown) {
      setNotice(`No se pudo revisar: ${e instanceof Error ? e.message : String(e)}`);
    }
    setTimeout(() => setNotice(null), 5000);
  };

  const install = async () => {
    if (!update) return;
    setUpdPct(0);
    try {
      await installTvUpdate(update, setUpdPct);
      setUpdate(null);
      aimUpdate();
    } catch (e: unknown) {
      setNotice(`No se pudo actualizar: ${e instanceof Error ? e.message : String(e)}`);
      setTimeout(() => setNotice(null), 6000);
    }
    setUpdPct(null);
    aimUpdate();
  };

  // Listas: se actualizan solas según Ajustes (cada 6/8/12/24 h, o solo a mano). Se revisa al abrir
  // la app y cada 10 minutos mientras está abierta; solo se actualizan las que ya "vencieron".
  const busyRef = useRef(false);
  useEffect(() => {
    if (!dbReady) return;
    // Cada lista puede tener su propio intervalo (Opciones de la lista) o usar el general, y
    // "actualizar al abrir la app".
    let opening = true;
    const tick = async () => {
      if (busyRef.current) return;
      const p = await loadTvPrefs();
      const general = p.auto === 'manual' ? 0 : Number(p.auto);
      const ids: string[] = [];
      for (const x of await listSources()) {
        if (!x.enabled) continue;
        const lp = await getListPrefs(x.id); // también deja en memoria las opciones de la lista
        const own = sourceSettings(x).autoRefreshHours;
        const hours = own !== undefined ? own : general;
        const stale = hours > 0 && (!x.lastRefresh || Date.now() - x.lastRefresh > hours * 3600000);
        if (stale || (opening && lp.onStart)) ids.push(x.id);
      }
      opening = false;
      if (ids.length) await refreshAll(ids);
    };
    const first = setTimeout(() => void tick().catch(() => {}), 4000);
    const every = setInterval(() => void tick().catch(() => {}), 10 * 60000);
    return () => {
      clearTimeout(first);
      clearInterval(every);
    };
  }, [dbReady]); // eslint-disable-line react-hooks/exhaustive-deps

  const refreshAll = async (only?: string[]) => {
    if (busyRef.current) return;
    busyRef.current = true;
    for (const s of await listSources()) {
      if (!s.enabled || (only && !only.includes(s.id))) continue;
      setBusy(`Actualizando ${s.name}…`);
      await refreshSource(s, (m) => setBusy(`${s.name}: ${m}`)).catch(() => {});
      await afterRefresh(s.id).catch(() => {});
    }
    invalidatePlaybackCache();
    setBusy(null);
    busyRef.current = false;
    setDataVersion((v) => v + 1);
  };

  const nav: Nav = useMemo(
    () => ({
      go: (s) => {
        section.current = s;
        setScreen(s);
      },
      watch: (c) => {
        setWatch(c);
        section.current = 'live';
        setScreen('live');
      },
      refresh: () => void refreshAll(),
      add: () =>
        IS_PRO ? undefined : guarded(() => {
          addFrom.current = section.current;
          setScreen('add');
        }),
      settings: () => guarded(() => setScreen('settings')),
      multi: (c) => {
        setMultiCh(c);
        setScreen('multi');
      },
      hasPlugins,
    }),
    [busy, profile, hasPlugins], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const fontsOk = fontsLoaded || !!fontError || fontsTimeout;

  if (fatal) return <ErrorScreen f={fatal} step={step} />;

  // Mientras se elige perfil o se pide un PIN, las pantallas no están (no reciben teclas del control).
  const blocked = asleep || picking || !!pinAsk;

  if (!fontsOk || !dbReady || !profile) {
    return (
      <View style={[styles.root, { alignItems: 'center', justifyContent: 'center', gap: 16 }]}>
        <ActivityIndicator color={colors.accent} size="large" />
        <Text style={{ color: colors.textSecondary, fontSize: 18 }}>
          T-Max TV {TV_VERSION} · preparando {!fontsOk ? 'letras' : !dbReady ? 'base de datos' : 'perfil'}…
        </Text>
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <StatusBar hidden />
      {asleep && (
        <View style={[styles.root, { alignItems: 'center', justifyContent: 'center', gap: 14, backgroundColor: '#000' }]}>
          <Text style={{ color: colors.textSecondary, fontSize: 16, fontFamily: 'Manrope_600SemiBold' }}>El temporizador detuvo el video.</Text>
          <Pressable hasTVPreferredFocus onPress={() => setAsleep(false)} style={({ focused }) => [styles.dBtn, focused && styles.dBtnFocus]}>
            {({ focused }) => <Text style={{ color: focused ? colors.onAccent : colors.text, fontSize: 14, fontFamily: 'Manrope_700Bold' }}>Seguir viendo</Text>}
          </Pressable>
        </View>
      )}
      {!blocked && screen === 'live' && (
        <Boundary step="TV en vivo">
          <TvLive key={profile.id} extVersion={dataVersion} phone={phone} nav={nav} busy={busy} watch={watch} onWatched={() => setWatch(null)} />
        </Boundary>
      )}
      {!blocked && screen === 'search' && (
        <Boundary step="Buscar">
          <TvSearch key={profile.id} nav={nav} initial={searchText} />
        </Boundary>
      )}
      {!blocked && (screen === 'movies' || screen === 'series') && (
        <Boundary step={screen === 'movies' ? 'Películas' : 'Series'}>
          <TvVod key={`${screen}-${profile.id}`} kind={screen === 'movies' ? 'movie' : 'series'} nav={nav} extVersion={dataVersion}
            contKey={contKey} onContDone={() => setContKey(null)} />
        </Boundary>
      )}
      {!blocked && screen === 'plugins' && hasPlugins && (
        <Boundary step="Plugins">
          <TvPlugins key={profile.id} nav={nav} extVersion={dataVersion} />
        </Boundary>
      )}
      {!blocked && screen === 'recordings' && (
        <Boundary step="grabaciones">
          <TvRecordings key={profile.id} nav={nav} />
        </Boundary>
      )}
      {!blocked && screen === 'multi' && multiCh && (
        <Boundary step="multivista">
          <TvMulti
            initial={multiCh}
            onExit={() => setScreen('live')}
            onFull={(c) => nav.watch(c)}
          />
        </Boundary>
      )}
      {!blocked && screen === 'settings' && (
        <Boundary step="ajustes">
          <View style={StyleSheet.absoluteFill}>
            <TvSettings
              version={dataVersion}
              phone={phone}
              tvVersion={TV_VERSION}
              onBack={() => setScreen(section.current)}
              onAdd={() => { addFrom.current = 'settings'; setScreen('add'); }}
              onChanged={() => setDataVersion((v) => v + 1)}
              onCheckUpdate={() => void checkNow()}
              aimUpdate={aimUpd && !update}
              onUpdateAimed={() => setAimUpd(false)}
              onPickProfile={() => {
                void listProfiles().then((l) => {
                  setProfiles(l);
                  setCapture('none');
                  setPicking(true);
                });
              }}
            />
          </View>
        </Boundary>
      )}
      {!blocked && screen === 'add' && (
        <Boundary step="agregar fuente">
          <View style={[StyleSheet.absoluteFill, { padding: 24, backgroundColor: colors.bg }]}>
            <TvAddSource canCancel onCancel={() => setScreen(addFrom.current)} onSaved={() => { setDataVersion((v) => v + 1); setScreen(addFrom.current); }} />
          </View>
        </Boundary>
      )}
      {busy && screen !== 'live' && (
        <View style={styles.notice} pointerEvents="none">
          <Text style={{ color: colors.text, fontSize: 14, fontFamily: 'Manrope_600SemiBold' }}>{busy}</Text>
        </View>
      )}
      {alarm && (
        <View style={styles.dialogWrap}>
          <FocusTrap style={styles.dialog}>
            <Text style={{ color: colors.accent, fontSize: 14, fontFamily: 'Manrope_700Bold' }}>RECORDATORIO</Text>
            <Text style={{ color: colors.text, fontSize: 20, fontFamily: 'Manrope_700Bold' }}>{alarm.title}</Text>
            <Text style={{ color: colors.textSecondary, fontSize: 14, fontFamily: 'Manrope_500Medium' }}>
              {alarm.start > Date.now() + 90000 ? `Empieza en ${Math.round((alarm.start - Date.now()) / 60000)} min` : alarm.start > Date.now() ? 'Está por empezar' : 'Ya empezó'} en {alarm.channel_name}.
            </Text>
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 6 }}>
              <Pressable hasTVPreferredFocus onPress={() => void watchAlarm()} style={({ focused }) => [styles.dBtn, focused && styles.dBtnFocus]}>
                {({ focused }) => <Text style={{ color: focused ? colors.onAccent : colors.text, fontSize: 14, fontFamily: 'Manrope_700Bold' }}>Verlo ahora</Text>}
              </Pressable>
              <Pressable onPress={() => setAlarm(null)} style={({ focused }) => [styles.dBtn, focused && styles.dBtnFocus]}>
                {({ focused }) => <Text style={{ color: focused ? colors.onAccent : colors.text, fontSize: 14, fontFamily: 'Manrope_700Bold' }}>Cerrar</Text>}
              </Pressable>
            </View>
          </FocusTrap>
        </View>
      )}
      {update && (
        <View style={styles.dialogWrap}>
          <FocusTrap style={styles.dialog}>
            <Text style={{ color: colors.text, fontSize: 20, fontFamily: 'Manrope_700Bold' }}>Hay una versión nueva de T-Max TV</Text>
            <Text style={{ color: colors.textSecondary, fontSize: 14, fontFamily: 'Manrope_500Medium' }}>
              Tienes la {TV_VERSION}; ya salió la {update.version}{update.date ? ` (${update.date})` : ''}. Se descarga aquí mismo y Android te pide confirmar la instalación. La primera vez te pedirá permitir que T-Max TV instale apps.
            </Text>
            {updPct !== null ? (
              // Se puede seleccionar a propósito: si los botones desaparecieran sin nada que recibiera la
              // selección, Android la mandaría a lo más cercano de la pantalla de atrás.
              <Pressable hasTVPreferredFocus onPress={() => {}} style={({ focused }) => [styles.dBtn, focused && styles.dBtnFocus, { alignSelf: 'flex-start', marginTop: 6 }]}>
                {({ focused }) => <Text style={{ color: focused ? colors.onAccent : colors.accent, fontSize: 15, fontFamily: 'Manrope_700Bold' }}>Descargando… {updPct}%</Text>}
              </Pressable>
            ) : (
              <View style={{ flexDirection: 'row', gap: 10, marginTop: 6 }}>
                <Pressable hasTVPreferredFocus onPress={() => void install()} style={({ focused }) => [styles.dBtn, focused && styles.dBtnFocus]}>
                  {({ focused }) => <Text style={{ color: focused ? colors.onAccent : colors.text, fontSize: 14, fontFamily: 'Manrope_700Bold' }}>Actualizar ahora</Text>}
                </Pressable>
                <Pressable onPress={() => { setUpdate(null); aimUpdate(); }} style={({ focused }) => [styles.dBtn, focused && styles.dBtnFocus]}>
                  {({ focused }) => <Text style={{ color: focused ? colors.onAccent : colors.text, fontSize: 14, fontFamily: 'Manrope_700Bold' }}>Después</Text>}
                </Pressable>
              </View>
            )}
          </FocusTrap>
        </View>
      )}
      {/* Cajas invisibles donde corre el código de los plugins (solo mientras se usan). */}
      <PluginHost />
      {picking && !pinAsk && <ProfilePicker profiles={profiles} current={profile.id} onPick={(p) => void pickProfile(p)} />}
      {pinAsk && (
        <PinPad
          key={pinAsk.title}
          title={pinAsk.title}
          hint={pinAsk.hint}
          onCancel={() => setPinAsk(null)}
          onSubmit={async (x) => {
            if (!(await pinAsk.check(x))) return false;
            const then = pinAsk.then;
            setPinAsk(null);
            then();
            return true;
          }}
        />
      )}
      {sleepWarn && !asleep && (
        <View style={styles.notice} pointerEvents="none">
          <Text style={{ color: colors.text, fontSize: 16, fontFamily: 'Manrope_700Bold' }}>El temporizador detiene el video en menos de 1 minuto</Text>
        </View>
      )}
      {notice && (
        <View style={styles.notice} pointerEvents="none">
          <Text style={{ color: colors.text, fontSize: 18, fontFamily: 'Manrope_700Bold' }}>{notice}</Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  mono: { fontFamily: 'monospace' },
  dialogWrap: { ...StyleSheet.absoluteFill, backgroundColor: '#000000AA', alignItems: 'center', justifyContent: 'center' },
  dialog: { width: 520, padding: 24, gap: 10, borderRadius: 20, backgroundColor: colors.panel },
  dBtn: { height: 36, paddingHorizontal: 18, borderRadius: 999, backgroundColor: colors.raised, justifyContent: 'center' },
  dBtnFocus: { backgroundColor: colors.accent },
  notice: { position: 'absolute', bottom: 32, alignSelf: 'center', paddingHorizontal: 22, paddingVertical: 12, borderRadius: 999, backgroundColor: colors.overlayPanel },
});
