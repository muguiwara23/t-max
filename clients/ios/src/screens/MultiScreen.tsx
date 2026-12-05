// Multivista (iPad): dos canales a la vez, lado a lado. Se oye el que tiene el marco de color;
// tocar el otro le pasa el sonido. Ojo: abre dos conexiones con el proveedor.
import { useKeepAwake } from 'expo-keep-awake';
import { StatusBar } from 'expo-status-bar';
import { useMemo, useState } from 'react';
import { FlatList, StyleSheet, TextInput, View } from 'react-native';

import type { ChannelItem } from '../data/queries';
import { colors, font, radius } from '../theme';
import Icon from '../ui/Icon';
import { Button, T } from '../ui/kit';
import Pressable from '../ui/Press';
import Video from '../ui/Video';
import { useBack } from '../ui/back';

export default function MultiScreen({ first, list, onClose }: {
  first: ChannelItem;
  /** Canales para elegir el segundo (los del grupo que se estaba viendo). */
  list: ChannelItem[];
  /** Al salir se sigue viendo el canal que tenía el sonido. */
  onClose: (keep: ChannelItem) => void;
}) {
  useKeepAwake();
  const [slots, setSlots] = useState<(ChannelItem | null)[]>([first, null]);
  const [audio, setAudio] = useState(0);
  const [picking, setPicking] = useState<number | null>(1);
  const [query, setQuery] = useState('');

  const shown = useMemo(() => {
    const t = query.trim().toLowerCase();
    return t ? list.filter((c) => c.name.toLowerCase().includes(t) || String(c.number ?? '') === t) : list;
  }, [list, query]);

  const leave = () => onClose(slots[audio] ?? slots.find(Boolean) ?? first);
  useBack(true, () => (picking !== null && slots[picking] ? setPicking(null) : leave()));

  const pick = (c: ChannelItem) => {
    if (picking === null) return;
    setSlots((s) => s.map((x, i) => (i === picking ? c : x)));
    setPicking(null);
    setQuery('');
  };

  return (
    <View style={styles.root}>
      <StatusBar hidden />
      <View style={styles.top}>
        <Pressable accessibilityLabel="Salir de multivista" onPress={leave} style={styles.round}><Icon name="back" size={20} /></Pressable>
        <T kind="title" weight="bold" style={{ flex: 1 }}>Multivista</T>
        <T kind="label" color={colors.textSecondary}>Toca un video para oírlo · usa 2 conexiones de tu proveedor</T>
      </View>
      <View style={styles.row}>
        {slots.map((c, i) => (
          <View key={i} style={[styles.tile, audio === i && c && styles.tileOn]}>
            {c ? (
              <>
                <Video channel={c} muted={audio !== i} style={StyleSheet.absoluteFill} />
                <Pressable style={StyleSheet.absoluteFill} onPress={() => setAudio(i)} accessibilityLabel={`Oír ${c.name}`} />
                <View style={styles.bar} pointerEvents="box-none">
                  <Icon name={audio === i ? 'audio' : 'close'} size={14} color={audio === i ? colors.accent : colors.textTertiary} />
                  <T kind="label" weight="bold" lines={1} style={{ flex: 1 }}>{c.number ?? ''} · {c.name}</T>
                  <Button compact label="Cambiar" onPress={() => setPicking(i)} />
                </View>
              </>
            ) : (
              <View style={styles.empty}>
                <Button variant="primary" icon="plus" label="Elegir canal" onPress={() => setPicking(i)} />
              </View>
            )}
          </View>
        ))}
      </View>

      {picking !== null && (
        <View style={styles.picker}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 }}>
            <T kind="title" weight="bold" style={{ flex: 1 }}>Canal para el {picking === 0 ? 'primer' : 'segundo'} cuadro</T>
            {slots[picking] ? <Pressable accessibilityLabel="Cerrar" onPress={() => setPicking(null)} hitSlop={10}><Icon name="close" size={20} /></Pressable> : null}
          </View>
          <TextInput value={query} onChangeText={setQuery} placeholder="Buscar en este grupo" placeholderTextColor={colors.textTertiary}
            autoCapitalize="none" autoCorrect={false} style={styles.search} />
          <FlatList
            data={shown}
            keyExtractor={(c) => c.key}
            getItemLayout={(_d, i) => ({ length: 52, offset: 52 * i, index: i })}
            renderItem={({ item }) => (
              <Pressable onPress={() => pick(item)} style={styles.pickRow}>
                <T kind="label" color={colors.textSecondary} style={{ width: 34, textAlign: 'right' }}>{item.number ?? ''}</T>
                <T weight="semibold" lines={1} style={{ flex: 1 }}>{item.name}</T>
              </Pressable>
            )}
          />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { ...StyleSheet.absoluteFill, backgroundColor: '#000', padding: 12, gap: 10 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  round: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.overlayPanel, alignItems: 'center', justifyContent: 'center' },
  row: { flex: 1, flexDirection: 'row', gap: 10, alignItems: 'center' },
  tile: { flex: 1, aspectRatio: 16 / 9, borderRadius: radius.md, overflow: 'hidden', backgroundColor: colors.panel, borderWidth: 3, borderColor: 'transparent' },
  tileOn: { borderColor: colors.accent },
  bar: { position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', alignItems: 'center', gap: 8, padding: 8, backgroundColor: '#000000A6' },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  picker: { position: 'absolute', right: 24, top: 70, bottom: 24, width: 380, maxWidth: '90%', borderRadius: radius.xl, backgroundColor: colors.overlayPanel, padding: 16 },
  search: { height: 40, borderRadius: radius.pill, backgroundColor: colors.raised, color: colors.text, paddingHorizontal: 14, fontFamily: font.medium, fontSize: 15, marginBottom: 8 },
  pickRow: { height: 50, marginBottom: 2, borderRadius: radius.md, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 8 },
});
