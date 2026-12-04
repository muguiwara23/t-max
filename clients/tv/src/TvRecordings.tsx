// Grabaciones: dónde se guardan (USB o memoria de la TV), lo programado, lo que se graba y lo grabado.
import { useEffect, useState } from 'react';
import { BackHandler, Dimensions, FlatList, Pressable, StyleSheet, View } from 'react-native';

import type { VodPlayRequest } from '@shared/data/vod';
import { colors, radius } from '@shared/theme';
import { T } from '@shared/ui/kit';

import TvVodPlayer from './TvVodPlayer';
import { cancelRec, deleteRec, listRecs, onRecs, recDir, recSupported, setRecDir, stopRec, storages, type Storage, type TvRecording } from './tvRec';
import { TV } from './tvTheme';
import { TvRail, type Nav } from './ui';

const STATUS: Record<string, string> = {
  scheduled: 'Programada',
  recording: '⏺ Grabando',
  done: 'Lista',
  failed: 'Falló',
  missed: 'No se grabó',
  saving: 'Guardando',
};

const gb = (b: number) => (b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${Math.max(0, Math.round(b / 1e6))} MB`);
const when = (t: number) =>
  new Date(t).toLocaleString('es-MX', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

function Btn({ label, onPress, first }: { label: string; onPress: () => void; first?: boolean }) {
  return (
    <Pressable hasTVPreferredFocus={first} onPress={onPress} style={({ focused }) => [styles.btn, focused && styles.focus]}>
      {({ focused }) => <T kind="label" weight="bold" color={focused ? colors.onAccent : colors.text}>{label}</T>}
    </Pressable>
  );
}

export default function TvRecordings({ nav }: { nav: Nav }) {
  const H = Dimensions.get('window').height;
  const [recs, setRecs] = useState<TvRecording[] | null>(null);
  const [dirs, setDirs] = useState<Storage[]>([]);
  const [dir, setDir] = useState<Storage | null>(null);
  const [play, setPlay] = useState<VodPlayRequest | null>(null);

  useEffect(() => {
    const load = () => {
      void listRecs().then(setRecs).catch(() => setRecs([]));
      setDirs(storages());
      void recDir().then(setDir);
    };
    load();
    const off = onRecs(load);
    const t = setInterval(load, 15000);
    return () => {
      off();
      clearInterval(t);
    };
  }, []);

  // Atrás = volver a TV en vivo (el reproductor maneja su propio Atrás).
  useEffect(() => {
    if (play) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      nav.go('live');
      return true;
    });
    return () => sub.remove();
  }, [play, nav]);

  if (play) return <TvVodPlayer req={play} onClose={() => setPlay(null)} />;

  const open = (r: TvRecording) => {
    if (!r.file) return;
    setPlay({
      queue: [{ key: `rec:${r.id}`, kind: 'movie', sourceId: 'rec', streamId: r.id, ext: 'ts', title: r.title, subtitle: r.channel_name, localUrl: `file://${r.file}` }],
      index: 0,
    } as VodPlayRequest);
  };

  return (
    <View style={{ flex: 1, flexDirection: 'row', padding: TV.pad, gap: TV.gap, backgroundColor: colors.bg }}>
      <TvRail active="recordings" nav={nav} />
      <View style={{ flex: 1, gap: 10 }}>
        <T kind="display" weight="bold">Grabaciones</T>
        {!recSupported() ? (
          <T color={colors.textSecondary}>Esta versión de la app no puede grabar. Actualízala desde Ajustes.</T>
        ) : (
          <>
            <View style={styles.card}>
              <T kind="label" color={colors.textSecondary}>Guardar en</T>
              <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                {dirs.map((d) => (
                  <Pressable key={d.path} onPress={() => void setRecDir(d.path)} style={({ focused }) => [styles.btn, dir?.path === d.path && styles.on, focused && styles.focus]}>
                    {({ focused }) => (
                      <T kind="label" weight="bold" color={focused ? colors.onAccent : colors.text}>
                        {d.removable ? 'Memoria USB' : 'Memoria de la TV'} · {gb(d.free)} libres{dir?.path === d.path ? '  ✓' : ''}
                      </T>
                    )}
                  </Pressable>
                ))}
              </View>
              <T kind="caption" color={colors.textSecondary}>
                Solo graba con T-Max abierta (puedes ver otro canal mientras tanto, si tu proveedor permite 2 conexiones). Se guarda como .ts sin recodificar: 1 hora en HD ocupa entre 1 y 3 GB. Si desinstalas la app, Android borra estas grabaciones.
              </T>
              <T kind="caption" color={colors.textSecondary}>
                Para grabar: en pantalla completa mantén OK → "⏺ Grabar"; en la guía mantén OK sobre un canal → "Grabar ahora"; o en Programación presiona OK dos veces sobre un programa que no ha empezado (AVISO → GRABAR).
              </T>
            </View>
            {recs === null ? (
              <T color={colors.textSecondary}>Cargando…</T>
            ) : recs.length === 0 ? (
              <T color={colors.textSecondary}>Todavía no hay grabaciones.</T>
            ) : (
              <FlatList
                style={{ height: H - 250 }}
                data={recs}
                keyExtractor={(r) => r.id}
                renderItem={({ item: r, index }) => (
                  <View style={styles.row}>
                    <View style={{ flex: 1 }}>
                      <T weight="bold" lines={1}>{r.title}</T>
                      <T kind="caption" color={colors.textSecondary} lines={1}>
                        {r.channel_name} · {when(r.start)} · {STATUS[r.status] ?? r.status}
                        {r.bytes ? ` · ${gb(r.bytes)}` : ''}
                        {r.error && r.status !== 'done' ? ` · ${r.error}` : ''}
                      </T>
                    </View>
                    {r.file && (r.status === 'done' || r.status === 'recording') ? <Btn first={index === 0} label="Ver" onPress={() => open(r)} /> : null}
                    {r.status === 'recording' ? <Btn label="Detener" onPress={() => void stopRec(r.id)} /> : null}
                    {r.status === 'scheduled' ? <Btn first={index === 0} label="Cancelar" onPress={() => void cancelRec(r.id)} /> : null}
                    {r.status !== 'recording' && r.status !== 'scheduled' ? <Btn label="Borrar" onPress={() => void deleteRec(r)} /> : null}
                  </View>
                )}
              />
            )}
          </>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.panel, borderRadius: radius.lg, padding: 12, gap: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8, paddingHorizontal: 10, borderRadius: radius.md, backgroundColor: colors.panel, marginBottom: 6 },
  btn: { minHeight: 32, paddingHorizontal: 12, justifyContent: 'center', borderRadius: radius.md, backgroundColor: colors.raised },
  on: { borderWidth: 1, borderColor: colors.accent },
  focus: { backgroundColor: colors.accent },
});
