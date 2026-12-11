// Buscar en T-Max TV: canales, películas y series a la vez. Se escribe con el teclado de la TV
// (o el número de canal). OK en un canal lo abre en TV en vivo; en una película o serie abre su ficha.
import { useEffect, useRef, useState } from 'react';
import { BackHandler, FlatList, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { addReminder } from '@shared/data/reminders';
import { searchChannels, toggleFavorite, type ChannelItem } from '@shared/data/queries';
import { searchVod, type VodItem, type VodPlayRequest } from '@shared/data/vod';
import { colors, font, radius } from '@shared/theme';
import { T } from '@shared/ui/kit';
import Poster, { TONES } from '@shared/ui/Poster';

import { searchGuide, type GuideHit } from './guideSearch';
import { vodHiddenSources } from './listPrefs';
import { scheduleRec } from './tvRec';
import { visibleChannels, visibleVod } from './parental';
import { stalkerSearch } from './stalkerVod';
import { TV } from './tvTheme';
import { TmaxTv } from '../modules/tmax-tv';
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
  const [guide, setGuide] = useState<GuideHit[]>([]);
  const [favs, setFavs] = useState<Record<string, boolean>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const say = (m: string) => {
    setMsg(m);
    setTimeout(() => setMsg((x) => (x === m ? null : x)), 3000);
  };
  const [movies, setMovies] = useState<VodItem[]>([]);
  const [series, setSeries] = useState<VodItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<VodItem | null>(null);
  const [play, setPlay] = useState<VodPlayRequest | null>(null);
  const input = useRef<TextInput>(null);
  const [voiceMsg, setVoiceMsg] = useState<string | null>(null);
  const voice = async () => {
    setVoiceMsg(null);
    try {
      const t = await TmaxTv!.voiceSearch!('Di qué quieres buscar');
      if (t && t.trim()) setQ(t.trim());
    } catch {
      setVoiceMsg('Esta TV no tiene la búsqueda por voz disponible para otras apps. Usa el teclado o el celular.');
    }
  };

  // Busca medio segundo después de dejar de escribir.
  useEffect(() => {
    const t = q.trim();
    if (t.length < 2 && !/^\d+$/.test(t)) {
      setChs([]);
      setGuide([]);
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
          void searchGuide(t).then((g) => alive && setGuide(g)).catch(() => setGuide([]));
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
          <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
          <TextInput
            ref={input}
            value={q}
            onChangeText={setQ}
            hasTVPreferredFocus
            placeholder="Buscar canales, programas de la guía, películas o series"
            placeholderTextColor={colors.textTertiary}
            autoCorrect={false}
            autoCapitalize="none"
            returnKeyType="search"
            style={[styles.input, { flex: 1 }]}
          />
          {TmaxTv?.voiceSearch ? (
            // Voz: escucha la app de voz del sistema (Google) y devuelve el texto; T-Max no graba nada.
            <Pressable onPress={() => void voice()} style={({ focused }) => [styles.mic, focused && { backgroundColor: colors.accent }]}>
              {({ focused }) => <T kind="label" weight="bold" color={focused ? colors.onAccent : colors.text}>🎤 Voz</T>}
            </Pressable>
          ) : null}
          </View>
          {voiceMsg ? <T kind="caption" color={colors.warning}>{voiceMsg}</T> : null}
          {busy ? <T kind="caption" color={colors.textSecondary}>Buscando… (también en los portales Stalker)</T> : null}
          {none ? <T kind="label" color={colors.textSecondary}>No se encontró nada con «{q.trim()}».</T> : null}
          {q.trim().length < 2 ? <T kind="label" color={colors.textSecondary}>Escribe al menos 2 letras. Presiona OK en el cuadro para abrir el teclado.</T> : null}
          {msg ? <T kind="label" weight="bold" color={colors.accent}>{msg}</T> : null}
          <ScrollView style={{ flex: 1 }} contentContainerStyle={{ gap: 12, paddingBottom: 20 }}>
          {chs.length > 0 && (
            <View style={{ gap: 6 }}>
              <T kind="label" weight="bold" color={colors.textSecondary}>Canales · {chs.length}</T>
              <FlatList
                horizontal
                data={chs}
                keyExtractor={(c) => c.key}
                contentContainerStyle={{ gap: 8 }}
                showsHorizontalScrollIndicator={false}
                renderItem={({ item }) => {
                  const fav = favs[item.key] ?? item.favorite;
                  return (
                    <View style={{ flexDirection: 'row', gap: 4 }}>
                      <Pressable onPress={() => nav.watch(item)} style={({ focused }) => [styles.ch, focused && styles.focus]}>
                        {({ focused }) => (
                          <>
                            <T kind="caption" color={focused ? colors.onAccent : colors.textSecondary}>{item.number ?? ''}</T>
                            <T kind="label" weight="semibold" lines={1} color={focused ? colors.onAccent : colors.text}>{item.name}</T>
                          </>
                        )}
                      </Pressable>
                      <Pressable
                        onPress={() => {
                          void toggleFavorite(item.key, !fav).catch(() => {});
                          setFavs((f) => ({ ...f, [item.key]: !fav }));
                          say(fav ? `${item.name}: quitado de Favoritos` : `${item.name}: agregado a Favoritos`);
                        }}
                        style={({ focused }) => [styles.star, focused && styles.focus]}
                      >
                        {({ focused }) => <T kind="label" weight="bold" color={focused ? colors.onAccent : fav ? colors.accent : colors.textSecondary}>{fav ? '★' : '☆'}</T>}
                      </Pressable>
                    </View>
                  );
                }}
              />
            </View>
          )}
          {guide.length > 0 && (
            <View style={{ gap: 4 }}>
              <T kind="label" weight="bold" color={colors.textSecondary}>En la guía · {guide.length}</T>
              {guide.map((h) => {
                const live = h.p.start <= Date.now();
                return (
                  <View key={`${h.ch.key}@${h.p.start}`} style={styles.gRow}>
                    <T kind="caption" weight="bold" color={live ? colors.live : colors.textSecondary} style={{ width: 110 }}>{when(h.p.start)}</T>
                    <T kind="label" weight="semibold" lines={1} style={{ flex: 1 }}>{h.p.title}</T>
                    <T kind="caption" color={colors.textSecondary} lines={1} style={{ width: 150 }}>{h.ch.name}</T>
                    {live ? (
                      <SBtn label="Ver" onPress={() => nav.watch(h.ch)} />
                    ) : (
                      <>
                        <SBtn label="Aviso" onPress={() => void addReminder(h.ch, h.p).then(() => say(`Te aviso antes de ${h.p.title}`)).catch(() => say('No se pudo poner el aviso'))} />
                        <SBtn label="⏺ Grabar" onPress={() => void scheduleRec(h.ch, h.p).then((r) => say(r.ok ? `Se grabará ${h.p.title} (deja T-Max abierta)` : (r.reason ?? 'No se pudo programar')))} />
                      </>
                    )}
                  </View>
                );
              })}
            </View>
          )}
          {posterRow('Películas', movies)}
          {posterRow('Series', series)}
          </ScrollView>
        </View>
      </View>

      {open && !play && (open.kind === 'movie'
        ? <MovieDetail item={open} onPlay={setPlay} onChanged={() => {}} />
        : <SeriesDetail item={open} onPlay={setPlay} onChanged={() => {}} />)}
      {play && <TvVodPlayer req={play} onClose={() => setPlay(null)} />}
    </View>
  );
}

/** "Ahora", "Hoy 21:00", "Mañana 08:30" o "vie 21:00". */
function when(t: number): string {
  const now = Date.now();
  if (t <= now) return 'Ahora';
  const d = new Date(t);
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const day = (x: Date) => `${x.getFullYear()}-${x.getMonth()}-${x.getDate()}`;
  if (day(d) === day(new Date(now))) return `Hoy ${hm}`;
  if (day(d) === day(new Date(now + 86400000))) return `Mañana ${hm}`;
  return `${d.toLocaleDateString('es-MX', { weekday: 'short' })} ${hm}`;
}

function SBtn({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ focused }) => [styles.sBtn, focused && styles.focus]}>
      {({ focused }) => <T kind="caption" weight="bold" color={focused ? colors.onAccent : colors.text}>{label}</T>}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  mic: { height: 48, paddingHorizontal: 16, borderRadius: radius.pill, backgroundColor: colors.raised, justifyContent: 'center' },
  star: { width: 36, height: 40, borderRadius: radius.pill, backgroundColor: colors.panel, alignItems: 'center', justifyContent: 'center' },
  gRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 10, minHeight: 36, borderRadius: radius.sm, backgroundColor: colors.panel },
  sBtn: { height: 28, paddingHorizontal: 10, borderRadius: radius.pill, backgroundColor: colors.raised, justifyContent: 'center' },
  input: { height: 42, borderRadius: radius.md, backgroundColor: colors.panel, color: colors.text, paddingHorizontal: 16, fontFamily: font.medium, fontSize: 15 },
  ch: { height: 40, maxWidth: 220, paddingHorizontal: 14, borderRadius: radius.pill, backgroundColor: colors.panel, flexDirection: 'row', alignItems: 'center', gap: 8 },
  focus: { backgroundColor: colors.accent },
});
