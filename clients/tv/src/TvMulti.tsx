// Multivista: 2 o 4 canales a la vez. Suena el cuadro que tiene el foco; OK = elegir otro canal para
// ese cuadro. Cada cuadro usa su propio decodificador de video: si la TV no aguanta, el cuadro avisa.
import { useKeepAwake } from 'expo-keep-awake';
import { useEffect, useState } from 'react';
import { BackHandler, Dimensions, FlatList, Pressable, StyleSheet, View } from 'react-native';

import { channelsIn, listGroups, type ChannelItem, type GroupItem } from '@shared/data/queries';
import { colors, radius } from '@shared/theme';
import { T } from '@shared/ui/kit';

import { visibleChannels, visibleGroups } from './parental';
import { setCapture } from './remote';
import TvVideo, { type TvVideoStatus } from './TvVideo';
import { FocusTrap, useFirstFocus } from './ui';

type Layout = 2 | 4;

function Bar({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ focused }) => [styles.btn, focused && styles.focus]}>
      {({ focused }) => <T kind="label" weight="bold" color={focused ? colors.onAccent : colors.text}>{label}</T>}
    </Pressable>
  );
}

export default function TvMulti({ initial, onExit, onFull }: { initial: ChannelItem; onExit: () => void; onFull: (c: ChannelItem) => void }) {
  useKeepAwake();
  const { width: W, height: H } = Dimensions.get('window');
  const [layout, setLayout] = useState<Layout>(2);
  const [slots, setSlots] = useState<(ChannelItem | null)[]>([initial, null, null, null]);
  const [audio, setAudio] = useState(0);
  const [status, setStatus] = useState<Record<number, TvVideoStatus | undefined>>({});
  const [picker, setPicker] = useState<{ slot: number; group: GroupItem | null } | null>(null);
  const [groups, setGroups] = useState<GroupItem[]>([]);
  const [chs, setChs] = useState<ChannelItem[]>([]);
  const pickFocus = useFirstFocus();
  useEffect(() => pickFocus.arm(), [picker?.slot, picker?.group?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    setCapture('none');
    void listGroups(null).then((g) => setGroups(visibleGroups([...g.pinned, ...g.sections.flatMap((x) => x.groups)].filter((x) => x.count > 0 || x.special))));
  }, []);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (picker?.group) setPicker({ ...picker, group: null });
      else if (picker) setPicker(null);
      else onExit();
      return true;
    });
    return () => sub.remove();
  }, [picker, onExit]);

  useEffect(() => {
    if (!picker?.group) return;
    setChs([]);
    void channelsIn(picker.group.id, null).then((l) => setChs(visibleChannels(l))).catch(() => setChs([]));
  }, [picker?.group?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const n = layout;
  const cols = 2;
  const rows = n === 2 ? 1 : 2;
  const gap = 8;
  const barH = 44;
  const cellW = Math.min((W - gap * 3) / cols, ((H - barH - gap * (rows + 2)) / rows) * (16 / 9));
  const cellH = (cellW * 9) / 16;

  const pick = (c: ChannelItem) => {
    if (!picker) return;
    const i = picker.slot;
    setSlots((s) => s.map((x, j) => (j === i ? c : x)));
    setStatus((st) => ({ ...st, [i]: undefined }));
    setAudio(i);
    setPicker(null);
  };

  return (
    <View style={{ flex: 1, backgroundColor: '#000', alignItems: 'center', justifyContent: 'center', gap }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', width: cellW * cols + gap, gap, justifyContent: 'center' }}>
        {slots.slice(0, n).map((c, i) => (
          <Pressable
            key={i}
            hasTVPreferredFocus={i === 0}
            onFocus={() => setAudio(i)}
            onPress={() => setPicker({ slot: i, group: null })}
            style={({ focused }) => [styles.cell, { width: cellW, height: cellH }, focused && styles.cellFocus]}
          >
            {c ? (
              <TvVideo channel={c} engine="exo" buffer="low" muted={audio !== i} style={StyleSheet.absoluteFill} onStatus={(s) => setStatus((st) => ({ ...st, [i]: s }))} />
            ) : (
              <View style={styles.empty}><T color={colors.textSecondary}>OK = elegir canal</T></View>
            )}
            <View style={styles.label} pointerEvents="none">
              <T kind="caption" weight="bold" lines={1}>{audio === i ? '🔊 ' : ''}{c?.name ?? `Cuadro ${i + 1}`}</T>
              {status[i]?.state === 'error' ? <T kind="caption" color={colors.danger} lines={2}>{status[i]?.message ?? 'No abrió'} (puede que la TV no aguante tantos videos)</T> : null}
            </View>
          </Pressable>
        ))}
      </View>
      <View style={{ flexDirection: 'row', gap: 8, height: barH, alignItems: 'center' }}>
        <Bar label={`Cuadros: ${n === 2 ? '2 → 4' : '4 → 2'}`} onPress={() => { setLayout(n === 2 ? 4 : 2); setAudio(0); }} />
        <Bar label="Ver en grande el que suena" onPress={() => { const c = slots[audio]; if (c) onFull(c); }} />
        <Bar label="Salir" onPress={onExit} />
      </View>

      {picker && (
        <FocusTrap style={[styles.picker, { height: H }]}>
          <T kind="title" weight="bold">{picker.group ? picker.group.name : `Cuadro ${picker.slot + 1}: elige un grupo`}</T>
          {picker.group ? (
            <FlatList
              key="ch"
              style={{ height: H - 70 }}
              data={chs}
              keyExtractor={(c) => c.key}
              renderItem={({ item: c, index }) => (
                <Pressable hasTVPreferredFocus={pickFocus.armed && index === 0} onFocus={pickFocus.disarm} onPress={() => pick(c)} style={({ focused }) => [styles.pRow, focused && styles.focus]}>
                  {({ focused }) => <T kind="label" weight="semibold" lines={1} color={focused ? colors.onAccent : colors.text}>{c.number ? `${c.number}  ` : ''}{c.name}</T>}
                </Pressable>
              )}
            />
          ) : (
            <FlatList
              key="g"
              style={{ height: H - 70 }}
              data={groups}
              keyExtractor={(g) => g.id}
              renderItem={({ item: g, index }) => (
                <Pressable hasTVPreferredFocus={pickFocus.armed && index === 0} onFocus={pickFocus.disarm} onPress={() => setPicker({ slot: picker.slot, group: g })} style={({ focused }) => [styles.pRow, focused && styles.focus]}>
                  {({ focused }) => <T kind="label" weight="semibold" lines={1} color={focused ? colors.onAccent : colors.text}>{g.name}</T>}
                </Pressable>
              )}
            />
          )}
        </FocusTrap>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  cell: { backgroundColor: '#0B0C0E', borderRadius: radius.md, overflow: 'hidden', borderWidth: 2, borderColor: 'transparent' },
  cellFocus: { borderColor: colors.accent },
  empty: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  label: { position: 'absolute', left: 6, top: 6, right: 6, backgroundColor: '#000000AA', borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 },
  btn: { minHeight: 34, paddingHorizontal: 14, justifyContent: 'center', borderRadius: radius.lg, backgroundColor: colors.raised },
  focus: { backgroundColor: colors.accent },
  picker: { position: 'absolute', left: 0, top: 0, width: 340, backgroundColor: '#0D0F12F2', padding: 14, gap: 8 },
  pRow: { minHeight: 36, justifyContent: 'center', paddingHorizontal: 10, borderRadius: radius.sm },
});
