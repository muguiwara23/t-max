// Buscar en T-Max TV: canales, películas y series a la vez. Se escribe con el teclado de la TV
// (o el número de canal). OK en un canal lo abre en TV en vivo; en una película o serie abre su ficha.
import { useEffect, useRef, useState } from 'react';
import { BackHandler, FlatList, Pressable, StyleSheet, TextInput, View } from 'react-native';

import { searchChannels, type ChannelItem } from '@shared/data/queries';
import { searchVod, type VodItem, type VodPlayRequest } from '@shared/data/vod';
import { colors, font, radius } from '@shared/theme';
import { T } from '@shared/ui/kit';
import Poster, { TONES } from '@shared/ui/Poster';

import { vodHiddenSources } from './listPrefs';
import { visibleChannels, visibleVod } from './parental';
import { stalkerSearch } from './stalkerVod';
import { TV } from './tvTheme';
import { MovieDetail, SeriesDetail } from './TvVod';
import TvVodPlayer from './TvVodPlayer';
import { TvRail, type Nav } from './ui';

export default function TvSearch({ nav, initial }: { nav: Nav; initial?: { text: string; n: number } | null }) {
  const [q, setQ] = useState(initial?.text ?? '');
  // Texto que llega del control del celular mientras el buscador ya está abierto.
  useEffect(() => {
    if (initial) setQ(initial.text);
  }, [initial?.n]); // eslint-disable-line react-hooks/exhaustive-deps
  const [chs, setChs] = useState<ChannelItem[]>([]);
  const [movies, setMovies] = useState<VodItem[]>([]);
  const [series, setSeries] = useState<VodItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<VodItem | null>(null);
  const [play, setPlay] = useState<VodPlayRequest | null>(null);
  const input = useRef<TextInput>(null);

  // Busca medio segundo después de dejar de escribir.
  useEffect(() => {
    const t = q.trim();
    if (t.length < 2 && !/^\d+$/.test(t)) {
      setChs([]);
      setMovies([]);
      setSeries([]);
      return;
    }
    setBusy(true);
    let alive = true;
    const timer = setTimeout(() => {
      Promise.all([
        searchChannels(t, null),
        /^\d+$/.test(t) ? [] : searchVod('movie', null, t),
        /^\d+$/.test(t) ? [] : searchVod('series', null, t),
        vodHiddenSources('movie'),
        vodHiddenSources('series'),
      ])
        .then(async ([c, m, s, offM, offS]) => {
          if (!alive) return;
          const mm = visibleVod(m.filter((x) => !offM.has(x.source_id)));
          const ss = visibleVod(s.filter((x) => !offS.has(x.source_id)));
          setChs(visibleChannels(c).slice(0, 60));
          setMovies(mm.slice(0, 60));
          setSeries(ss.slice(0, 60));
          // Después, el catálogo de los portales Stalker (títulos que nunca se han abierto).
          if (t.length < 3 || /^\d+$/.test(t)) return;
          const [pm, ps] = await Promise.all([stalkerSearch(t, 'movie', offM).catch(() => []), stalkerSearch(t, 'series', offS).catch(() => [])]);
          if (!alive) return;
          const add = (base: VodItem[], more: VodItem[]) => [...base, ...more.filter((x) => !base.some((b) => b.key === x.key))].slice(0, 80);
          setMovies(add(mm, visibleVod(pm)));
          setSeries(add(ss, visibleVod(ps)));
        })
        .catch(() => {})
        .finally(() => alive && setBusy(false));
    }, 500);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [q]);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (play) return false;
      if (open) {
        setOpen(null);
        return true;
      }
      nav.go('live');
      return true;
    });
    return () => sub.remove();
  }, [open, play, nav]);

  const none = q.trim().length >= 2 && !busy && chs.length + movies.length + series.length === 0;

  const posterRow = (title: string, list: VodItem[]) =>
    list.length === 0 ? null : (
      <View style={{ gap: 6 }}>
        <T kind="label" weight="bold" color={colors.textSecondary}>{title} · {list.length}</T>
        <FlatList
          horizontal
          data={list}
          keyExtractor={(x) => x.key}
          contentContainerStyle={{ gap: 10, paddingVertical: 4 }}
          showsHorizontalScrollIndicator={false}
          renderItem={({ item, index }) => (
            <Pressable onPress={() => setOpen(item)} style={({ focused }) => [{ width: 92 }, focused && { transform: [{ scale: 1.06 }] }]}>
              {({ focused }) => (
                <>
                  <View style={{ borderRadius: radius.sm, borderWidth: 2, borderColor: focused ? colors.accent : 'transparent' }}>
                    <Poster uri={item.poster} title={item.title} width={88} tone={TONES[index % TONES.length]!} radiusPx={radius.sm - 2} />
                  </View>
                  <T kind="caption" lines={1} color={focused ? colors.text : colors.textSecondary} style={{ marginTop: 3 }}>{item.title}</T>
                </>
              )}
            </Pressable>
          )}
        />
      </View>
    );

  return (
    <View style={{ flex: 1 }}>
      <View style={[StyleSheet.absoluteFill, { padding: TV.pad, flexDirection: 'row', gap: TV.gap }, (open || play) && { display: 'none' }]}>
        <TvRail active="search" nav={nav} />
        <View style={{ flex: 1, gap: 12 }}>
          <TextInput
            ref={input}
            value={q}
            onChangeText={setQ}
            hasTVPreferredFocus
            placeholder="Buscar canales, películas o series (o el número de canal)"
            placeholderTextColor={colors.textTertiary}
            autoCorrect={false}
            autoCapitalize="none"
            returnKeyType="search"
            style={styles.input}
          />
          {busy ? <T kind="caption" color={colors.textSecondary}>Buscando… (también en los portales Stalker)</T> : null}
          {none ? <T kind="label" color={colors.textSecondary}>No se encontró nada con «{q.trim()}».</T> : null}
          {q.trim().length < 2 ? <T kind="label" color={colors.textSecondary}>Escribe al menos 2 letras. Presiona OK en el cuadro para abrir el teclado.</T> : null}
          {chs.length > 0 && (
            <View style={{ gap: 6 }}>
              <T kind="label" weight="bold" color={colors.textSecondary}>Canales · {chs.length}</T>
              <FlatList
                horizontal
                data={chs}
                keyExtractor={(c) => c.key}
                contentContainerStyle={{ gap: 8 }}
                showsHorizontalScrollIndicator={false}
                renderItem={({ item }) => (
                  <Pressable onPress={() => nav.watch(item)} style={({ focused }) => [styles.ch, focused && styles.focus]}>
                    {({ focused }) => (
                      <>
                        <T kind="caption" color={focused ? colors.onAccent : colors.textSecondary}>{item.number ?? ''}</T>
                        <T kind="label" weight="semibold" lines={1} color={focused ? colors.onAccent : colors.text}>{item.name}</T>
                      </>
                    )}
                  </Pressable>
                )}
              />
            </View>
          )}
          {posterRow('Películas', movies)}
          {posterRow('Series', series)}
        </View>
      </View>

      {open && !play && (open.kind === 'movie'
        ? <MovieDetail item={open} onPlay={setPlay} onChanged={() => {}} />
        : <SeriesDetail item={open} onPlay={setPlay} onChanged={() => {}} />)}
      {play && <TvVodPlayer req={play} onClose={() => setPlay(null)} />}
    </View>
  );
}

const styles = StyleSheet.create({
  input: { height: 42, borderRadius: radius.md, backgroundColor: colors.panel, color: colors.text, paddingHorizontal: 16, fontFamily: font.medium, fontSize: 15 },
  ch: { height: 40, maxWidth: 220, paddingHorizontal: 14, borderRadius: radius.pill, backgroundColor: colors.panel, flexDirection: 'row', alignItems: 'center', gap: 8 },
  focus: { backgroundColor: colors.accent },
});
