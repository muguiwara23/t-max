// Ajustes de T-Max TV: reproducción (motor, buffer, orden), fuentes con su estado, configurar desde
// el celular y acerca de.
import { useEffect, useState } from 'react';
import { Alert, BackHandler, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { invalidatePlaybackCache } from '@shared/data/playback';
import { deleteSource, getSecrets, listSources, saveSource, setSourceEnabled, type Source } from '@shared/data/sources';
import { refreshSource } from '@shared/data/sync';
import { hiddenChannels, listGroups, setChannelHidden, setGroupHidden, type ChannelItem, type GroupItem } from '@shared/data/queries';
import { colors, font, radius } from '@shared/theme';
import { T } from '@shared/ui/kit';

import { PHONE_PORT } from './phone';
import { AUTO_LABEL, BUFFER_LABEL, ENGINE_LABEL, SORT_LABEL, loadTvPrefs, onTvPrefs, setTvPref, type TvPrefs } from './tvPrefs';

function ago(ms: number | null): string {
  if (!ms) return 'nunca';
  const m = Math.round((Date.now() - ms) / 60000);
  if (m < 1) return 'hace un momento';
  if (m < 60) return `hace ${m} min`;
  const h = Math.round(m / 60);
  return h < 48 ? `hace ${h} h` : `hace ${Math.round(h / 24)} días`;
}

function Opt({ label, on, onPress, first }: { label: string; on?: boolean; onPress: () => void; first?: boolean }) {
  return (
    <Pressable hasTVPreferredFocus={first} onPress={onPress} style={({ focused }) => [styles.opt, on && styles.optOn, focused && styles.optFocus]}>
      {({ focused }) => <T weight="bold" color={focused ? colors.onAccent : on ? colors.accent : colors.text}>{label}</T>}
    </Pressable>
  );
}

export default function TvSettings({ version, phone, tvVersion, onBack, onAdd, onChanged, onCheckUpdate }: {
  onCheckUpdate: () => void;
  version: number;
  phone: { ok: boolean; ip: string; pin: string };
  tvVersion: string;
  onBack: () => void;
  onAdd: () => void;
  onChanged: () => void;
}) {
  const [prefs, setPrefs] = useState<TvPrefs | null>(null);
  const [sources, setSources] = useState<Source[]>([]);
  const [busy, setBusy] = useState<Record<string, string>>({});
  const [hiddenG, setHiddenG] = useState<GroupItem[]>([]);
  const [hiddenC, setHiddenC] = useState<ChannelItem[]>([]);
  const [opened, setOpened] = useState<string | null>(null);
  const [epgDraft, setEpgDraft] = useState('');
  const [srcGroups, setSrcGroups] = useState<GroupItem[] | null>(null);

  const openOptions = (s: Source) => {
    if (opened === s.id) {
      setOpened(null);
      return;
    }
    setOpened(s.id);
    setEpgDraft(s.config.epgUrl ?? '');
    setSrcGroups(null);
    listGroups(s.id, { includeHidden: true })
      .then((g) => setSrcGroups(g.sections.flatMap((x) => x.groups)))
      .catch(() => setSrcGroups([]));
  };

  const toggleEnabled = async (s: Source) => {
    await setSourceEnabled(s.id, !s.enabled);
    invalidatePlaybackCache();
    setSources(await listSources());
    onChanged();
  };

  const saveEpg = async (s: Source) => {
    const url = epgDraft.trim();
    if (url && !/^https?:\/\//i.test(url)) {
      Alert.alert('Guía externa', 'La dirección debe empezar con http:// o https://');
      return;
    }
    await saveSource({ id: s.id, type: s.type, name: s.name, config: { ...s.config, epgUrl: url || undefined }, secrets: await getSecrets(s.id) });
    const fresh = (await listSources()).find((x) => x.id === s.id);
    if (fresh) await refresh(fresh);
  };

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
      onBack();
      return true;
    });
    return () => sub.remove();
  }, [onBack]);

  const refresh = async (s: Source) => {
    setBusy((b) => ({ ...b, [s.id]: 'Actualizando…' }));
    await refreshSource(s, (m) => setBusy((b) => ({ ...b, [s.id]: m }))).catch(() => {});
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
    <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.wrap}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <T kind="display" weight="bold" style={{ flex: 1 }}>Ajustes</T>
        <Opt label="← Volver" onPress={onBack} />
      </View>

      {prefs && (
        <>
        <View style={styles.card}>
          <T kind="title" weight="bold">Reproducción</T>
          <T kind="label" color={colors.textSecondary}>Motor de video</T>
          <View style={styles.rowWrap}>
            {(['auto', 'exo', 'mpv'] as const).map((e, i) => <Opt key={e} first={i === 0} label={ENGINE_LABEL[e]} on={prefs.engine === e} onPress={() => void setTvPref('engine', e)} />)}
          </View>
          <T kind="caption" color={colors.textSecondary}>ExoPlayer usa el chip de video de la TV (más fluido y con menos memoria). mpv abre más formatos raros. En Automático se intenta ExoPlayer y, si un canal no abre, mpv.</T>
          <T kind="label" color={colors.textSecondary} style={{ marginTop: 8 }}>Buffer</T>
          <View style={styles.rowWrap}>
            {(['none', 'low', 'mid', 'high'] as const).map((b) => <Opt key={b} label={BUFFER_LABEL[b]} on={prefs.buffer === b} onPress={() => void setTvPref('buffer', b)} />)}
          </View>
          <T kind="caption" color={colors.textSecondary}>Más buffer = menos cortes cuando la conexión es inestable, pero tarda más en arrancar y usa más memoria. "Sin buffer" arranca más rápido.</T>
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
          <T kind="title" weight="bold">Ocultos</T>
          {hiddenG.length === 0 && hiddenC.length === 0 ? (
            <T color={colors.textSecondary}>No hay grupos ni canales ocultos. Para ocultar uno, mantén OK sobre él en la guía.</T>
          ) : null}
          {hiddenG.length > 0 ? <T kind="label" color={colors.textSecondary}>Grupos ocultos (OK = volver a mostrar)</T> : null}
          <View style={styles.rowWrap}>
            {hiddenG.map((g) => (
              <Opt key={g.id} label={`${g.name}`} onPress={() => { void setGroupHidden(g.source_id!, g.source_group_id!, false).then(() => { reloadHidden(); onChanged(); }); }} />
            ))}
          </View>
          {hiddenC.length > 0 ? <T kind="label" color={colors.textSecondary}>Canales ocultos (OK = volver a mostrar)</T> : null}
          <View style={styles.rowWrap}>
            {hiddenC.map((c) => (
              <Opt key={c.key} label={c.name} onPress={() => { void setChannelHidden(c.key, false).then(() => { reloadHidden(); onChanged(); }); }} />
            ))}
          </View>
        </View>
        </>
      )}

      <View style={styles.card}>
        <T kind="title" weight="bold">Configurar desde el celular</T>
        {phone.ok && phone.ip ? (
          <>
            <T color={colors.textSecondary}>Con el celular en el mismo Wi-Fi que la TV, abre esta dirección en el navegador:</T>
            <T kind="display" weight="bold" color={colors.accent}>http://{phone.ip}:{PHONE_PORT}</T>
            <T kind="title" weight="bold">PIN  {phone.pin}</T>
            <T kind="caption" color={colors.textSecondary}>Solo funciona en tu red local y mientras T-Max TV está abierta. El PIN cambia cada vez que abres la app.</T>
          </>
        ) : (
          <T color={colors.textSecondary}>No se pudo abrir la página para el celular en esta TV. Agrega fuentes con el control.</T>
        )}
      </View>

      <View style={styles.card}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <T kind="title" weight="bold" style={{ flex: 1 }}>Fuentes</T>
          <Opt label="Agregar con el control" onPress={onAdd} />
        </View>
        {sources.length === 0 && <T color={colors.textSecondary}>Todavía no hay fuentes.</T>}
        {sources.map((s) => (
          <View key={s.id}>
            <View style={styles.src}>
              <View style={{ flex: 1, gap: 2 }}>
                <T weight="bold" color={s.enabled ? colors.text : colors.textTertiary}>{s.name}  <T kind="caption" color={colors.textTertiary}>{s.type.toUpperCase()}{s.enabled ? '' : ' · DESACTIVADA'}</T></T>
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
              <Opt label={opened === s.id ? 'Cerrar' : 'Opciones'} onPress={() => openOptions(s)} />
              <Opt label="Actualizar" onPress={() => void refresh(s)} />
            </View>
            {opened === s.id && (
              <View style={styles.opts}>
                <View style={styles.rowWrap}>
                  <Opt label={s.enabled ? 'Desactivar lista' : 'Activar lista'} onPress={() => void toggleEnabled(s)} />
                  <Opt label="Borrar lista" onPress={() => remove(s)} />
                </View>
                <T kind="label" color={colors.textSecondary}>Guía externa (dirección XMLTV, opcional)</T>
                <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
                  <TextInput value={epgDraft} onChangeText={setEpgDraft} placeholder="https://…/guia.xml (vacío = la de la lista)"
                    placeholderTextColor={colors.textTertiary} autoCapitalize="none" autoCorrect={false} style={styles.input} />
                  <Opt label="Guardar y actualizar" onPress={() => void saveEpg(s)} />
                </View>
                <T kind="label" color={colors.textSecondary}>Grupos de esta lista (OK = mostrar u ocultar)</T>
                {srcGroups === null ? <T kind="caption" color={colors.textSecondary}>Cargando grupos…</T> : (
                  <View style={styles.rowWrap}>
                    {srcGroups.map((g) => (
                      <Opt key={g.id} label={`${g.hidden ? '○' : '●'} ${g.name}`} on={!g.hidden}
                        onPress={() => void setGroupHidden(s.id, g.source_group_id!, !g.hidden).then(() => { setSrcGroups((l) => l?.map((x) => (x.id === g.id ? { ...x, hidden: !g.hidden } : x)) ?? null); onChanged(); })} />
                    ))}
                  </View>
                )}
              </View>
            )}
          </View>
        ))}
      </View>

      <View style={styles.card}>
        <T kind="title" weight="bold">Acerca de</T>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <T color={colors.textSecondary} style={{ flex: 1 }}>Versión {tvVersion}. Se revisa sola una vez al día si hay una nueva.</T>
          <Opt label="Buscar actualización" onPress={onCheckUpdate} />
        </View>
        <T color={colors.textSecondary}>T-Max TV {tvVersion} · Software libre (GPL-3.0). Todo corre en esta TV: sin cuentas ni servidores de T-Max.</T>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  wrap: { padding: 32, gap: 16, maxWidth: 1100, width: '100%', alignSelf: 'center' },
  card: { backgroundColor: colors.panel, borderRadius: radius.xl, padding: 20, gap: 8 },
  rowWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  opt: { height: 42, paddingHorizontal: 18, borderRadius: radius.pill, backgroundColor: colors.raised, justifyContent: 'center' },
  optOn: { backgroundColor: colors.accentSoft },
  optFocus: { backgroundColor: colors.accent, transform: [{ scale: 1.05 }] },
  opts: { gap: 8, padding: 14, marginBottom: 6, borderRadius: radius.lg, backgroundColor: colors.raised },
  input: { flex: 1, height: 40, borderRadius: radius.md, backgroundColor: colors.panel, color: colors.text, paddingHorizontal: 14, fontFamily: font.medium, fontSize: 14 },
  src: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, borderTopWidth: 1, borderTopColor: colors.hover },
});
