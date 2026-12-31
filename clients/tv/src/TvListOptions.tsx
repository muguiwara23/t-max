// Panel de opciones de una lista (a la derecha, sobre Ajustes): activar, grupos de TV/Películas/Series,
// actualización, User-Agent, guía externa, programas pasados, datos de conexión y borrar.
import { useEffect, useState } from 'react';
import { Alert, BackHandler, Dimensions, FlatList, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { invalidatePlaybackCache } from '@shared/data/playback';
import { getGroupSortMode, listGroups, saveManualOrder, setGroupHidden, setGroupSortMode, type GroupItem } from '@shared/data/queries';
import { jellyfinShares, saveJellyfin, setJellyfinShare } from '@shared/data/jellyfin';
import { JELLYFIN_LIMITS, limitLabel } from '@shared/data/settings-model';
import { deleteSource, getSecrets, listSources, saveSource, saveSourceSettings, setSourceEnabled, sourceSettings, type Source } from '@shared/data/sources';
import { listVodCategories } from '@shared/data/vod';
import { colors, font, radius } from '@shared/theme';
import { T } from '@shared/ui/kit';

import { checkParentalPin, isLocked, onLocks, parentalPin, setLocked } from './parental';
import type { AskPin } from './TvFamily';
import { FocusTrap } from './ui';
import { applyCats, CAT_MODE_LABEL, getCatMode, getListPrefs, saveCatOrder, setCatHidden, setCatMode, setListPrefs, type CatMode, type ListPrefs } from './listPrefs';
import { stalkerCategories } from './stalkerVod';

type Kind = 'tv' | 'movie' | 'series';
type Page = 'main' | 'groups' | Kind | 'conn';
interface Row { id: string; name: string; count: number | null; hidden: boolean; sg?: string }

const KIND_LABEL: Record<Kind, string> = { tv: 'TV en vivo', movie: 'Películas', series: 'Series' };
const HOURS: (number | undefined)[] = [undefined, 0, 6, 8, 12, 24];
type Fmt = 'global' | 'auto' | 'ts' | 'm3u8';
const FORMATS: Fmt[] = ['global', 'ts', 'm3u8'];
const FORMAT_LABEL: Record<Fmt, string> = { global: 'Automático (TS)', auto: 'Automático (TS)', ts: 'TS (.ts)', m3u8: 'HLS (.m3u8)' };
const hoursLabel = (h: number | undefined) => (h === undefined ? 'Como en Ajustes' : h === 0 ? 'Solo a mano' : `Cada ${h} horas`);
const nextMode = (m: CatMode): CatMode => (m === 'provider' ? 'name' : m === 'name' ? 'manual' : 'provider');

export default function TvListOptions({ source, onClose, onChanged, onRefresh, askPin }: {
  askPin: AskPin;
  source: Source;
  onClose: () => void;
  onChanged: () => void;
  onRefresh: (s: Source) => Promise<void>;
}) {
  const H = Dimensions.get('window').height;
  const [page, setPage] = useState<Page>('main');
  const [prefs, setPrefs] = useState<ListPrefs | null>(null);
  const [ua, setUa] = useState(sourceSettings(source).userAgent ?? '');
  const [epg, setEpg] = useState(source.config.epgUrl ?? '');
  const [hours, setHours] = useState<number | undefined>(sourceSettings(source).autoRefreshHours);
  const [fmt, setFmt] = useState<Fmt>(sourceSettings(source).format ?? 'global');
  const [rows, setRows] = useState<Row[] | null>(null);
  const [mode, setMode] = useState<CatMode>('provider');
  // Modo "Bloquear con PIN": tocar un grupo lo bloquea o desbloquea (en lugar de ocultarlo).
  const [lockMode, setLockMode] = useState(false);
  const [, setLockV] = useState(0);
  useEffect(() => onLocks(() => setLockV((v) => v + 1)), []);
  const [conn, setConn] = useState({ server: source.config.server ?? '', user: source.config.username ?? '', pass: '', url: '', mac: '' });
  const [limit, setLimit] = useState(sourceSettings(source).maxMbps ?? 0);
  const [share, setShare] = useState(jellyfinShares(source));
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    void getListPrefs(source.id).then(setPrefs);
  }, [source.id]);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (page === 'main') onClose();
      else setPage(page === 'tv' || page === 'movie' || page === 'series' ? 'groups' : 'main');
      return true;
    });
    return () => sub.remove();
  }, [page, onClose]);

  const flash = (m: string) => {
    setMsg(m);
    setTimeout(() => setMsg((x) => (x === m ? null : x)), 3000);
  };

  // ---------- grupos ----------
  const loadRows = async (k: Kind) => {
    setRows(null);
    if (k === 'tv') {
      const m = await getGroupSortMode(source.id);
      setMode(m);
      const g = await listGroups(source.id, { includeHidden: true });
      setRows(g.sections.flatMap((x) => x.groups).map((x: GroupItem) => ({ id: x.id, name: x.name, count: x.count, hidden: !!x.hidden, sg: x.source_group_id })));
    } else {
      setMode(await getCatMode(source.id, k));
      const base = source.type === 'stalker'
        ? (await stalkerCategories(source.id, k).catch(() => [])).map((c) => ({ id: c.id, name: c.name, count: null }))
        : (await listVodCategories(k, source.id).catch(() => [])).map((c) => ({ id: c.id, name: c.name, count: c.count }));
      setRows(await applyCats(source.id, k, base));
    }
  };
  const openKind = (k: Kind) => {
    setPage(k);
    void loadRows(k);
  };

  const k = page === 'tv' || page === 'movie' || page === 'series' ? page : null;

  const lockKind = (kk: Kind) => (kk === 'tv' ? 'group' : 'vodcat') as 'group' | 'vodcat';
  const toggleLockMode = async () => {
    if (lockMode) return setLockMode(false);
    if (!(await parentalPin())) return flash('Primero crea un PIN en Ajustes → Control parental');
    askPin('PIN de control parental', 'Para bloquear o desbloquear grupos', async (x) => {
      if (!(await checkParentalPin(x))) return false;
      setLockMode(true);
      return true;
    });
  };

  const toggleRow = async (r: Row) => {
    if (!k) return;
    if (lockMode) {
      await setLocked(lockKind(k), r.id, !isLocked(lockKind(k), r.id));
      onChanged();
      return;
    }
    if (k === 'tv') await setGroupHidden(source.id, r.sg!, !r.hidden);
    else await setCatHidden(source.id, k, [r.id], !r.hidden);
    setRows((l) => l?.map((x) => (x.id === r.id ? { ...x, hidden: !r.hidden } : x)) ?? null);
    onChanged();
  };

  const setAll = async (hidden: boolean) => {
    if (!k || !rows) return;
    if (k === 'tv') for (const r of rows) await setGroupHidden(source.id, r.sg!, hidden);
    else await setCatHidden(source.id, k, rows.map((r) => r.id), hidden);
    setRows(rows.map((r) => ({ ...r, hidden })));
    onChanged();
  };

  const cycleMode = async () => {
    if (!k) return;
    const m = nextMode(mode);
    if (k === 'tv') await setGroupSortMode(source.id, m);
    else await setCatMode(source.id, k, m);
    onChanged();
    await loadRows(k);
  };

  const move = async (r: Row, d: number) => {
    if (!k || !rows) return;
    const i = rows.findIndex((x) => x.id === r.id);
    const j = i + d;
    if (j < 0 || j >= rows.length) return;
    const l = rows.slice();
    [l[i], l[j]] = [l[j]!, l[i]!];
    setRows(l);
    if (k === 'tv') {
      await saveManualOrder(source.id, l.map((x) => x.sg!));
      if (mode !== 'manual') await setGroupSortMode(source.id, 'manual');
    } else {
      await saveCatOrder(source.id, k, l.map((x) => x.id));
      if (mode !== 'manual') await setCatMode(source.id, k, 'manual');
    }
    setMode('manual');
    onChanged();
  };

  // ---------- ajustes de la lista ----------
  const saveSettings = async (patch: { userAgent?: string; autoRefreshHours?: number; format?: Fmt; maxMbps?: number }) => {
    // De la base, no de cuando se abrió esta pantalla: pudo cambiar otro ajuste mientras tanto.
    const cur = sourceSettings((await listSources()).find((s) => s.id === source.id) ?? source);
    const next = { ...cur, ...patch };
    if (patch.userAgent !== undefined && !patch.userAgent) delete next.userAgent;
    if ('autoRefreshHours' in patch && patch.autoRefreshHours === undefined) delete next.autoRefreshHours;
    await saveSourceSettings(source.id, next);
    invalidatePlaybackCache();
    onChanged();
  };

  const saveConn = async () => {
    if (source.type === 'jellyfin') {
      flash('Entrando a Jellyfin…');
      try {
        await saveJellyfin({ id: source.id, name: source.name, server: conn.server, username: conn.user, password: conn.pass });
      } catch (e) {
        return flash(e instanceof Error ? e.message : String(e));
      }
      flash('Guardado. Actualizando la lista…');
      await onRefresh(source);
      return setPage('main');
    }
    const secrets = await getSecrets(source.id);
    const config = { ...source.config };
    if (source.type === 'xtream' || source.type === 'stalker') config.server = conn.server.trim() || config.server;
    if (source.type === 'xtream') config.username = conn.user.trim() || config.username;
    if (conn.pass) secrets.password = conn.pass;
    if (conn.url.trim()) secrets.m3uUrl = conn.url.trim();
    if (conn.mac.trim()) {
      if (!/^([0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}$/.test(conn.mac.trim())) return flash('La MAC debe tener el formato 00:1A:79:XX:XX:XX');
      secrets.mac = conn.mac.trim().toUpperCase();
    }
    await saveSource({ id: source.id, type: source.type, name: source.name, config, secrets });
    invalidatePlaybackCache();
    flash('Guardado. Actualizando la lista…');
    await onRefresh(source);
    setPage('main');
  };

  const remove = () =>
    Alert.alert('Borrar lista', `¿Borrar «${source.name}» y todo su contenido de esta TV?`, [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Borrar', style: 'destructive', onPress: async () => { await deleteSource(source.id); invalidatePlaybackCache(); onChanged(); onClose(); } },
    ]);

  // ---------- pantalla ----------
  const jelly = source.type === 'jellyfin';
  const title = page === 'main' ? source.name : page === 'groups' ? 'Manejar grupos' : page === 'conn' ? 'Datos de conexión' : `Grupos · ${KIND_LABEL[page]}`;

  return (
    <FocusTrap style={[styles.panel, { height: H }]}>
      <T kind="title" weight="bold" lines={1}>{title}</T>
      <T kind="caption" color={colors.textSecondary} style={{ marginBottom: 8 }}>{source.type.toUpperCase()} · Atrás = {page === 'main' ? 'cerrar' : 'regresar'}</T>
      {msg ? <T kind="caption" weight="bold" color={colors.accent} style={{ marginBottom: 6 }}>{msg}</T> : null}

      {page === 'main' && prefs && (
        <ScrollView style={{ height: H - 90 }}>
          <Item first label={source.enabled ? 'Lista activada' : 'Lista desactivada'} value={source.enabled ? 'OK = desactivar' : 'OK = activar'}
            onPress={async () => { await setSourceEnabled(source.id, !source.enabled); invalidatePlaybackCache(); onChanged(); onClose(); }} />
          <Item label="Manejar grupos" value="TV en vivo, Películas y Series" onPress={() => setPage('groups')} />
          <Section label="Actualización" />
          <Item label="Actualizar sola" value={hoursLabel(hours)} onPress={() => { const n = HOURS[(HOURS.indexOf(hours) + 1) % HOURS.length]; setHours(n); void saveSettings({ autoRefreshHours: n }); }} />
          <Item label="Actualizar al abrir la app" value={prefs.onStart ? 'Sí' : 'No'} onPress={() => void setListPrefs(source.id, { onStart: !prefs.onStart }).then(setPrefs)} />
          <Item label="Actualizar ahora" value={jelly ? 'Películas y series' : 'Canales, guía, películas y series'} onPress={() => { flash('Actualizando…'); void onRefresh(source).then(() => flash('Lista actualizada')); }} />
          <Section label={jelly ? 'Reproducción' : 'Reproducción y guía'} />
          {source.type !== 'stalker' && !jelly ? (
            // Formato de los canales en vivo: TS (un solo flujo) o HLS/.m3u8 (en pedacitos). Algunos servidores, como
            // Dispatcharr, entregan los dos; con HLS el servidor suele mandar el canal más ordenado.
            <Item label="Formato de los canales" value={FORMAT_LABEL[fmt]}
              onPress={() => {
                const n = FORMATS[(FORMATS.indexOf(fmt) + 1) % FORMATS.length]!;
                setFmt(n);
                void saveSettings({ format: n }).then(() => flash(`Formato: ${FORMAT_LABEL[n]} (se usa desde el siguiente canal)`));
              }} />
          ) : null}
          <Field label="User-Agent (vacío = el normal)" value={ua} onChange={setUa} onSave={() => void saveSettings({ userAgent: ua.trim() }).then(() => flash('User-Agent guardado'))} />
          {jelly ? null : <Field label="Guía externa XMLTV (vacío = la de la lista)" value={epg} onChange={setEpg}
            onSave={async () => {
              const url = epg.trim();
              if (url && !/^https?:\/\//i.test(url)) return flash('La dirección debe empezar con http:// o https://');
              await saveSource({ id: source.id, type: source.type, name: source.name, config: { ...source.config, epgUrl: url || undefined }, secrets: await getSecrets(source.id) });
              flash('Guía guardada. Actualizando…');
              await onRefresh(source);
            }} />}
          {jelly ? (
            <>
              <Item label="Calidad máxima" value={`${limitLabel(limit)}${limit ? ' · lo que lo pase lo convierte tu servidor' : ''}`}
                onPress={() => { const n = JELLYFIN_LIMITS[(JELLYFIN_LIMITS.indexOf(limit) + 1) % JELLYFIN_LIMITS.length]!; setLimit(n); void saveSettings({ maxMbps: n }); }} />
              <Item label="Compartir lo visto con Jellyfin" value={share ? 'Sí: avance y favoritos, de ida y vuelta, con este perfil' : 'No: lo que veas se queda en esta TV'}
                onPress={() => { const on = !share; setShare(on); void setJellyfinShare(source.id, on).then(onChanged); }} />
            </>
          ) : null}
          {source.type === 'xtream' ? (
            <Item label="Programas pasados" value={prefs.catchup ? 'Sí, en los canales que los guardan' : 'No'} onPress={() => void setListPrefs(source.id, { catchup: !prefs.catchup }).then(setPrefs)} />
          ) : null}
          <Section label="Películas y series" />
          <Item label="Películas de esta lista" value={prefs.movies ? 'Se muestran' : 'Ocultas'} onPress={() => void setListPrefs(source.id, { movies: !prefs.movies }).then((p) => { setPrefs(p); onChanged(); })} />
          <Item label="Series de esta lista" value={prefs.series ? 'Se muestran' : 'Ocultas'} onPress={() => void setListPrefs(source.id, { series: !prefs.series }).then((p) => { setPrefs(p); onChanged(); })} />
          <Section label="Lista" />
          <Item label="Datos de conexión" value={source.type === 'm3u' ? 'Dirección de la lista' : source.type === 'stalker' ? 'Portal y MAC' : 'Servidor, usuario y contraseña'} onPress={() => setPage('conn')} />
          <Item label="Borrar lista" value="Quita la lista y todo su contenido de esta TV" onPress={remove} />
        </ScrollView>
      )}

      {page === 'groups' && prefs && (
        <View>
          {source.type === 'jellyfin' ? null : <Item first label="TV en vivo" value="Grupos de canales" onPress={() => openKind('tv')} />}
          <Item first={source.type === 'jellyfin'} label="Películas" value="Categorías de películas" onPress={() => openKind('movie')} />
          <Item label="Series" value="Categorías de series" onPress={() => openKind('series')} />
          <Item label="Mostrar grupos nuevos" value={prefs.showNew ? 'Sí: los que aparezcan al actualizar se ven' : 'No: llegan ocultos'}
            onPress={() => void setListPrefs(source.id, { showNew: !prefs.showNew }).then(setPrefs)} />
        </View>
      )}

      {k && (
        <View>
          <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap', marginBottom: 6 }}>
            <Chip first label={`Orden: ${CAT_MODE_LABEL[mode]}`} onPress={() => void cycleMode()} />
            <Chip label="Mostrar todos" onPress={() => void setAll(false)} />
            <Chip label="Ocultar todos" onPress={() => void setAll(true)} />
            <Chip label={lockMode ? 'Bloquear con PIN: activo ✓' : 'Bloquear con PIN'} onPress={() => void toggleLockMode()} />
          </View>
          {lockMode ? <T kind="caption" color={colors.accent} style={{ marginBottom: 4 }}>Toca un grupo para bloquearlo (🔒) o desbloquearlo.</T> : null}
          {rows === null ? <T kind="caption" color={colors.textSecondary}>Cargando…</T> : rows.length === 0 ? (
            <T kind="caption" color={colors.textSecondary}>Esta lista no tiene grupos de este tipo.</T>
          ) : (
            <FlatList
              style={{ height: H - 140 }}
              data={rows}
              keyExtractor={(r) => r.id}
              renderItem={({ item: r }) => (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  <Pressable onPress={() => void toggleRow(r)} style={({ focused }) => [styles.gRow, focused && styles.focus]}>
                    {({ focused }) => (
                      <>
                        <T kind="label" weight="semibold" lines={1} style={{ flex: 1 }} color={focused ? colors.onAccent : r.hidden ? colors.textTertiary : colors.text}>{r.name}</T>
                        {isLocked(lockKind(k), r.id) ? <T kind="label">🔒</T> : null}
                        {lockMode ? null : <View style={[styles.sw, !r.hidden && styles.swOn]}><View style={[styles.knob, !r.hidden && { alignSelf: 'flex-end' }]} /></View>}
                      </>
                    )}
                  </Pressable>
                  {mode === 'manual' ? (
                    <>
                      <Chip label="▲" onPress={() => void move(r, -1)} />
                      <Chip label="▼" onPress={() => void move(r, 1)} />
                    </>
                  ) : null}
                </View>
              )}
            />
          )}
        </View>
      )}

      {page === 'conn' && (
        <ScrollView style={{ height: H - 90 }}>
          {source.type !== 'm3u' ? <Field label={source.type === 'stalker' ? 'URL del portal' : 'Servidor'} value={conn.server} onChange={(v) => setConn({ ...conn, server: v })} /> : null}
          {source.type === 'xtream' || jelly ? <Field label="Usuario" value={conn.user} onChange={(v) => setConn({ ...conn, user: v })} /> : null}
          {source.type === 'xtream' || jelly ? <Field label="Contraseña nueva (vacío = la misma)" value={conn.pass} secure onChange={(v) => setConn({ ...conn, pass: v })} /> : null}
          {source.type === 'm3u' ? <Field label="URL de la lista nueva (vacío = la misma)" value={conn.url} onChange={(v) => setConn({ ...conn, url: v })} /> : null}
          {source.type === 'stalker' ? <Field label="MAC nueva (vacío = la misma)" value={conn.mac} onChange={(v) => setConn({ ...conn, mac: v })} /> : null}
          <Chip label="Guardar y actualizar" onPress={() => void saveConn()} />
        </ScrollView>
      )}
    </FocusTrap>
  );
}

function Section({ label }: { label: string }) {
  return <T kind="caption" weight="bold" color={colors.accent} style={{ marginTop: 10, marginBottom: 2 }}>{label.toUpperCase()}</T>;
}

function Item({ label, value, onPress, first }: { label: string; value?: string; onPress: () => void; first?: boolean }) {
  return (
    <Pressable hasTVPreferredFocus={first} onPress={onPress} style={({ focused }) => [styles.item, focused && styles.focus]}>
      {({ focused }) => (
        <>
          <T kind="label" weight="semibold" color={focused ? colors.onAccent : colors.text}>{label}</T>
          {value ? <T kind="caption" color={focused ? colors.onAccent : colors.textSecondary}>{value}</T> : null}
        </>
      )}
    </Pressable>
  );
}

function Chip({ label, onPress, first }: { label: string; onPress: () => void; first?: boolean }) {
  return (
    <Pressable hasTVPreferredFocus={first} onPress={onPress} style={({ focused }) => [styles.chip, focused && styles.focus]}>
      {({ focused }) => <T kind="caption" weight="bold" color={focused ? colors.onAccent : colors.text}>{label}</T>}
    </Pressable>
  );
}

function Field({ label, value, onChange, onSave, secure }: { label: string; value: string; onChange: (v: string) => void; onSave?: () => void; secure?: boolean }) {
  return (
    <View style={{ gap: 4, marginBottom: 6 }}>
      <T kind="caption" color={colors.textSecondary}>{label}</T>
      <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
        <TextInput value={value} onChangeText={onChange} secureTextEntry={secure} autoCapitalize="none" autoCorrect={false} style={styles.input} />
        {onSave ? <Chip label="Guardar" onPress={onSave} /> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { position: 'absolute', right: 0, top: 0, width: 400, backgroundColor: '#15181D', padding: 18 },
  item: { minHeight: 46, borderRadius: radius.sm, paddingHorizontal: 12, paddingVertical: 6, justifyContent: 'center', marginBottom: 2 },
  gRow: { flex: 1, minHeight: 38, borderRadius: radius.sm, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 2 },
  chip: { height: 30, paddingHorizontal: 12, borderRadius: radius.pill, backgroundColor: colors.raised, justifyContent: 'center' },
  focus: { backgroundColor: colors.accent },
  input: { flex: 1, height: 36, borderRadius: radius.sm, backgroundColor: colors.panel, color: colors.text, paddingHorizontal: 10, fontFamily: font.medium, fontSize: 13 },
  sw: { width: 34, height: 18, borderRadius: 9, backgroundColor: colors.hover, padding: 2 },
  swOn: { backgroundColor: '#3E7BFA' },
  knob: { width: 14, height: 14, borderRadius: 7, backgroundColor: '#FFFFFF' },
});
