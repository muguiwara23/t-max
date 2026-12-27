// T-Max TV: pestaña "Plugins" (aparece en la barra solo si hay alguno encendido). Filas del plugin, "Ver más",
// búsqueda con el teclado de la TV, ficha y episodios. Reproduce con el mismo reproductor de Películas/Series.
import type { PluginEpisode, PluginItem, PluginRow } from '@tmax/core';
import { useEffect, useState } from 'react';
import { BackHandler, Dimensions, FlatList, Image, Pressable, StyleSheet, TextInput, View } from 'react-native';

import { episodePlayItem, forgetPluginProgress, moviePlayItem, pluginContinue, pluginEpisodeKey, pluginMovieKey, type PluginContinue } from '@shared/data/plugin-vod';
import { listPlugins, onPluginsChanged, type PluginInfo } from '@shared/data/plugins';
import { userVodFor, type UserVod, type VodPlayRequest } from '@shared/data/vod';
import { clock, humanDuration, resumeFrom } from '@shared/data/vod-mapping';
import { pluginBrowse, pluginDetails, pluginEpisodes, pluginErrorText, pluginHome, pluginSearch } from '@shared/plugins/runtime';
import { colors, font, radius } from '@shared/theme';
import Poster, { TONES } from '@shared/ui/Poster';
import { T } from '@shared/ui/kit';

import TvVodPlayer from './TvVodPlayer';
import { TV } from './tvTheme';
import { TrapV, TvRail, type Nav } from './ui';

const CARD_W = 100;
const CARD_H = CARD_W * 1.5;
const { width: W, height: H } = Dimensions.get('window');

type Mode = { kind: 'home' } | { kind: 'more'; row: PluginRow } | { kind: 'search' };
/** Una tarjeta: un título del plugin, algo de "Continuar viendo" o el botón "Ver más" al final de una fila. */
type Card = { key: string; title: string; poster: string | null; pct: number; item?: PluginItem; cont?: PluginContinue; more?: PluginRow };

export default function TvPlugins({ nav, extVersion }: { nav: Nav; extVersion: number }) {
  const [plugins, setPlugins] = useState<PluginInfo[]>([]);
  const [pid, setPid] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>({ kind: 'home' });
  const [open, setOpen] = useState<PluginItem | null>(null);
  const [play, setPlay] = useState<VodPlayRequest | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    const load = () => void listPlugins().then((l) => {
      const on = l.filter((p) => p.enabled);
      setPlugins(on);
      setPid((cur) => (cur && on.some((p) => p.id === cur) ? cur : on[0]?.id ?? null));
    }).catch(() => {});
    load();
    return onPluginsChanged(load);
  }, []);

  // Atrás: ficha → lista; "Ver más"/búsqueda → inicio del plugin; inicio → TV en vivo.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (play) return false;
      if (open) {
        setOpen(null);
        return true;
      }
      if (mode.kind !== 'home') {
        setMode({ kind: 'home' });
        return true;
      }
      nav.go('live');
      return true;
    });
    return () => sub.remove();
  }, [play, open, mode, nav]);

  const plugin = plugins.find((p) => p.id === pid) ?? null;
  const areaW = W - TV.pad * 2 - TV.railW - TV.gap;

  return (
    <View style={{ flex: 1 }}>
      <View style={[StyleSheet.absoluteFill, { padding: TV.pad, flexDirection: 'row', gap: TV.gap }, (open || play) && { display: 'none' }]}>
        <TvRail active="plugins" nav={nav} />
        <View style={{ width: areaW, gap: 8 }}>
          <View style={styles.header}>
            {plugins.map((p) => (
              <Pressable key={p.id} onPress={() => { setPid(p.id); setMode({ kind: 'home' }); }}
                style={({ focused }) => [styles.chip, p.id === pid && styles.on, focused && styles.focus]}>
                {({ focused }) => (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    {p.manifest.iconUrl ? <Image source={{ uri: p.manifest.iconUrl }} style={styles.icon} /> : null}
                    <T kind="label" weight="bold" color={focused ? colors.onAccent : colors.text}>{p.manifest.name}</T>
                  </View>
                )}
              </Pressable>
            ))}
            <Pressable onPress={() => setMode({ kind: 'search' })} style={({ focused }) => [styles.chip, mode.kind === 'search' && styles.on, focused && styles.focus]}>
              {({ focused }) => <T kind="label" weight="bold" color={focused ? colors.onAccent : colors.text}>Buscar</T>}
            </Pressable>
          </View>
          {!plugin ? (
            <T color={colors.textSecondary}>No hay plugins encendidos. Revisa Ajustes → Plugins.</T>
          ) : mode.kind === 'search' ? (
            <SearchView key={plugin.id} pid={plugin.id} name={plugin.manifest.name} width={areaW} onOpen={setOpen} />
          ) : mode.kind === 'more' ? (
            <MoreView key={`${plugin.id}:${mode.row.id}`} pid={plugin.id} row={mode.row} width={areaW} onOpen={setOpen} />
          ) : (
            <HomeView key={plugin.id} pid={plugin.id} version={version + extVersion} onOpen={setOpen} onMore={(row) => setMode({ kind: 'more', row })}
              onCont={(c) => setPlay({ queue: [c.play], index: 0, startAt: resumeFrom(c.position, c.duration) })}
              onForget={(c) => void forgetPluginProgress(c.play).then(() => setVersion((v) => v + 1))} />
          )}
        </View>
      </View>
      {open && plugin && !play && <Detail pid={plugin.id} item={open} version={version} onPlay={setPlay} />}
      {play && <TvVodPlayer req={play} onClose={() => { setPlay(null); setVersion((v) => v + 1); }} />}
    </View>
  );
}

// ---------------------------------------------------------------- inicio

function HomeView({ pid, version, onOpen, onMore, onCont, onForget }: {
  pid: string; version: number; onOpen: (it: PluginItem) => void; onMore: (r: PluginRow) => void; onCont: (c: PluginContinue) => void; onForget: (c: PluginContinue) => void;
}) {
  const [rows, setRows] = useState<PluginRow[] | null>(null);
  const [cont, setCont] = useState<PluginContinue[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    setErr(null);
    pluginHome(pid).then((r) => alive && setRows(r)).catch((e) => alive && setErr(pluginErrorText(e)));
    return () => {
      alive = false;
    };
  }, [pid, attempt]);
  useEffect(() => {
    void pluginContinue(pid).then(setCont).catch(() => setCont([]));
  }, [pid, version]);

  const list: { id: string; title: string; cards: Card[] }[] = [];
  if (cont.length) {
    list.push({
      id: '__cont', title: 'Continuar viendo (mantén OK para quitar)',
      cards: cont.map((c) => ({ key: c.play.key, title: c.play.subtitle ?? c.play.title, poster: c.play.poster ?? null, pct: c.duration ? Math.min(100, (c.position / c.duration) * 100) : 0, cont: c })),
    });
  }
  for (const r of rows ?? []) {
    const cards: Card[] = r.items.map((it) => ({ key: it.id, title: it.title, poster: it.poster, pct: 0, item: it }));
    if (r.more) cards.push({ key: '__more', title: 'Ver más', poster: null, pct: 0, more: r });
    list.push({ id: r.id, title: r.title, cards });
  }

  if (err) {
    return (
      <View style={{ gap: 10, alignItems: 'flex-start' }}>
        <T color={colors.danger}>{err}</T>
        <Pressable hasTVPreferredFocus onPress={() => setAttempt((a) => a + 1)} style={({ focused }) => [styles.chip, focused && styles.focus]}>
          {({ focused }) => <T kind="label" weight="bold" color={focused ? colors.onAccent : colors.text}>Reintentar</T>}
        </Pressable>
      </View>
    );
  }
  if (rows === null) return <T color={colors.textTertiary}>Cargando…</T>;
  return (
    <TrapV>
      <FlatList
        data={list}
        keyExtractor={(r) => r.id}
        style={{ height: H - TV.pad * 2 - 46 }}
        removeClippedSubviews={false}
        renderItem={({ item: row, index: ri }) => (
          <View style={{ marginBottom: 12 }}>
            <T kind="label" weight="bold" lines={1} style={{ marginBottom: 6 }}>{row.title}</T>
            <FlatList horizontal data={row.cards} keyExtractor={(c) => c.key} showsHorizontalScrollIndicator={false} style={{ height: CARD_H + 30 }}
              initialNumToRender={8} getItemLayout={(_d, i) => ({ length: CARD_W + 12, offset: (CARD_W + 12) * i, index: i })}
              renderItem={({ item: c, index }) => (
                <CardView card={c} index={index} first={ri === 0 && index === 0}
                  onPress={() => (c.cont ? onCont(c.cont) : c.more ? onMore(c.more) : c.item && onOpen(c.item))}
                  onLongPress={c.cont ? () => onForget(c.cont!) : undefined} />
              )} />
          </View>
        )}
      />
    </TrapV>
  );
}

function CardView({ card, index, first, onPress, onLongPress }: { card: Card; index: number; first?: boolean; onPress: () => void; onLongPress?: () => void }) {
  return (
    <Pressable hasTVPreferredFocus={first} onPress={onPress} onLongPress={onLongPress} style={{ width: CARD_W, marginRight: 12 }}>
      {({ focused }) => (
        <>
          <View style={[styles.card, focused && styles.cardFocus]}>
            {card.more ? (
              <View style={[styles.moreCard, focused && { backgroundColor: colors.accent }]}>
                <T kind="title" weight="bold" color={focused ? colors.onAccent : colors.text}>Ver más ›</T>
              </View>
            ) : (
              <Poster uri={card.poster} title={card.title} width={CARD_W - 4} tone={TONES[index % TONES.length]!} radiusPx={radius.sm - 2} />
            )}
            {card.pct > 0 ? <View style={styles.pbar}><View style={[styles.pfill, { width: `${card.pct}%` }]} /></View> : null}
          </View>
          {!card.more && <T kind="caption" weight={focused ? 'bold' : 'medium'} lines={1} color={focused ? colors.text : colors.textSecondary} style={{ marginTop: 4 }}>{card.title}</T>}
        </>
      )}
    </Pressable>
  );
}

function Grid({ items, width, onOpen, onEnd, empty }: { items: PluginItem[]; width: number; onOpen: (it: PluginItem) => void; onEnd?: () => void; empty?: string | null }) {
  const cols = Math.max(2, Math.floor((width + 12) / (CARD_W + 12)));
  return (
    <TrapV>
      <FlatList key={cols} data={items} numColumns={cols} keyExtractor={(it) => it.id} columnWrapperStyle={{ gap: 0 }}
        style={{ height: H - TV.pad * 2 - 110 }} removeClippedSubviews={false} onEndReached={onEnd} onEndReachedThreshold={0.6}
        renderItem={({ item, index }) => (
          <View style={{ marginBottom: 10 }}>
            <CardView card={{ key: item.id, title: item.title, poster: item.poster, pct: 0, item }} index={index} first={index === 0} onPress={() => onOpen(item)} />
          </View>
        )}
        ListEmptyComponent={empty ? <T color={colors.textSecondary}>{empty}</T> : null} />
    </TrapV>
  );
}

// ---------------------------------------------------------------- "Ver más" y búsqueda

function MoreView({ pid, row, width, onOpen }: { pid: string; row: PluginRow; width: number; onOpen: (it: PluginItem) => void }) {
  const [items, setItems] = useState<PluginItem[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const load = (cursor: string | null) => {
    setBusy(true);
    pluginBrowse(pid, row.id, cursor).then((p) => {
      setItems((prev) => {
        const seen = new Set(prev.map((x) => x.id));
        return [...prev, ...p.items.filter((x) => !seen.has(x.id))];
      });
      setNext(p.next);
    }).catch((e) => setErr(pluginErrorText(e))).finally(() => setBusy(false));
  };
  useEffect(() => load(null), []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <View style={{ gap: 6 }}>
      <T kind="title" weight="bold">{row.title}</T>
      <Grid items={items} width={width} onOpen={onOpen} onEnd={() => !busy && next && load(next)} empty={err ?? (busy ? 'Cargando…' : 'No hay más.')} />
    </View>
  );
}

function SearchView({ pid, name, width, onOpen }: { pid: string; name: string; width: number; onOpen: (it: PluginItem) => void }) {
  const [q, setQ] = useState('');
  const [items, setItems] = useState<PluginItem[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const run = () => {
    if (!q.trim()) return;
    setBusy(true);
    setErr(null);
    pluginSearch(pid, q).then(setItems).catch((e) => { setItems([]); setErr(pluginErrorText(e)); }).finally(() => setBusy(false));
  };
  return (
    <View style={{ gap: 8 }}>
      <TextInput value={q} onChangeText={setQ} onSubmitEditing={run} returnKeyType="search" hasTVPreferredFocus
        placeholder={`Buscar en ${name}`} placeholderTextColor={colors.textTertiary} autoCorrect={false} autoCapitalize="none" style={styles.input} />
      {items && <Grid items={items} width={width} onOpen={onOpen} empty={err ?? (busy ? 'Buscando…' : `Sin resultados para “${q.trim()}”.`)} />}
      {!items && busy ? <T color={colors.textTertiary}>Buscando…</T> : null}
    </View>
  );
}

// ---------------------------------------------------------------- ficha

function Detail({ pid, item: first, version, onPlay }: { pid: string; item: PluginItem; version: number; onPlay: (r: VodPlayRequest) => void }) {
  const [item, setItem] = useState(first);
  const [eps, setEps] = useState<PluginEpisode[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [season, setSeason] = useState<number | null>(null);
  const [user, setUser] = useState<Map<string, UserVod>>(new Map());
  const series = item.type === 'series';

  useEffect(() => {
    let alive = true;
    void pluginDetails(pid, first.id).then((d) => {
      if (!alive || !d) return;
      setItem((x) => ({ ...x, description: d.description ?? x.description, year: d.year ?? x.year, genres: d.genres.length ? d.genres : x.genres, poster: x.poster ?? d.poster }));
    });
    if (first.type === 'series') {
      pluginEpisodes(pid, first.id).then((l) => {
        if (!alive) return;
        setEps(l);
        setSeason(l[0]?.season ?? null);
      }).catch((e) => alive && setErr(pluginErrorText(e)));
    }
    return () => {
      alive = false;
    };
  }, [pid, first.id, first.type]);

  useEffect(() => {
    const keys = series ? (eps ?? []).map((e) => pluginEpisodeKey(pid, e.id)) : [pluginMovieKey(pid, item.id)];
    void userVodFor(keys).then(setUser).catch(() => {});
  }, [pid, item.id, series, eps, version]);

  const mu = user.get(pluginMovieKey(pid, item.id));
  const resume = mu && !mu.completed ? resumeFrom(mu.position, mu.duration) : null;
  const playEp = (e: PluginEpisode) => {
    const list = (eps ?? []).filter((x) => x.season > e.season || (x.season === e.season && x.episode >= e.episode));
    const u = user.get(pluginEpisodeKey(pid, e.id));
    onPlay({ queue: list.map((x) => episodePlayItem(pid, item, x)), index: 0, startAt: u && !u.completed ? resumeFrom(u.position, u.duration) : null });
  };
  const seasons = [...new Set((eps ?? []).map((e) => e.season))];
  const meta = [item.year, item.genres.slice(0, 3).join(', ') || null].filter(Boolean).join('  ·  ');

  return (
    <View style={[StyleSheet.absoluteFill, styles.detail]}>
      {item.poster ? <Image source={{ uri: item.poster }} blurRadius={18} resizeMode="cover" style={[StyleSheet.absoluteFill, { opacity: 0.2 }]} /> : null}
      <Poster uri={item.poster} title={item.title} width={170} tone={TONES[0]!} radiusPx={radius.md} />
      <View style={{ flex: 1, gap: 8 }}>
        <T kind="display" weight="bold" lines={2}>{item.title}</T>
        {meta ? <T kind="label" color={colors.textSecondary}>{meta}</T> : null}
        {!series && (
          <View style={{ flexDirection: 'row', gap: 10, marginVertical: 6 }}>
            {resume !== null ? (
              <>
                <Btn first primary label={`Continuar (${clock(resume)})`} onPress={() => onPlay({ queue: [moviePlayItem(pid, item)], index: 0, startAt: resume })} />
                <Btn label="Desde el inicio" onPress={() => onPlay({ queue: [moviePlayItem(pid, item)], index: 0, startAt: null })} />
              </>
            ) : (
              <Btn first primary label="Reproducir" onPress={() => onPlay({ queue: [moviePlayItem(pid, item)], index: 0, startAt: null })} />
            )}
          </View>
        )}
        {item.description ? <T kind="body" color={colors.textSecondary} lines={series ? 3 : 8}>{item.description}</T> : null}
        {series && (
          <View style={{ flex: 1, flexDirection: 'row', gap: 12, marginTop: 6 }}>
            {seasons.length > 1 && (
              <TrapV style={{ width: 140 }}>
                <FlatList data={seasons} keyExtractor={(s) => String(s)} renderItem={({ item: s }) => (
                  <Pressable onFocus={() => setSeason(s)} onPress={() => setSeason(s)} style={({ focused }) => [styles.row, s === season && styles.on, focused && styles.focus]}>
                    {({ focused }) => <T kind="label" weight="bold" color={focused ? colors.onAccent : colors.text}>Temporada {s}</T>}
                  </Pressable>
                )} />
              </TrapV>
            )}
            <TrapV style={{ flex: 1 }}>
              <FlatList data={(eps ?? []).filter((e) => season == null || e.season === season)} keyExtractor={(e) => e.id}
                ListEmptyComponent={<T color={err ? colors.danger : colors.textTertiary}>{err ?? (eps ? 'Sin episodios.' : 'Cargando episodios…')}</T>}
                renderItem={({ item: e, index }) => {
                  const u = user.get(pluginEpisodeKey(pid, e.id));
                  const done = !!u?.completed;
                  const pct = done ? 100 : u?.duration ? Math.min(100, (u.position / u.duration) * 100) : 0;
                  return (
                    <Pressable hasTVPreferredFocus={index === 0 && seasons.length <= 1} onPress={() => playEp(e)} style={({ focused }) => [styles.row, focused && styles.focus]}>
                      {({ focused }) => (
                        <View style={{ flex: 1, gap: 2 }}>
                          <T kind="label" weight="bold" lines={1} color={focused ? colors.onAccent : colors.text}>{done ? '✓ ' : ''}{e.episode}. {e.title}</T>
                          {humanDuration(e.durationSec) ? <T kind="caption" color={focused ? colors.onAccent : colors.textTertiary}>{humanDuration(e.durationSec)}</T> : null}
                          {pct > 0 && !done ? <View style={[styles.pbar, { position: 'relative', left: 0, right: 0, bottom: 0 }]}><View style={[styles.pfill, { width: `${pct}%` }]} /></View> : null}
                        </View>
                      )}
                    </Pressable>
                  );
                }} />
            </TrapV>
          </View>
        )}
        <T kind="caption" color={colors.textTertiary} style={{ marginTop: 'auto' }}>Atrás = regresar</T>
      </View>
    </View>
  );
}

function Btn({ label, onPress, primary, first }: { label: string; onPress: () => void; primary?: boolean; first?: boolean }) {
  return (
    <Pressable hasTVPreferredFocus={first} onPress={onPress} style={({ focused }) => [styles.btn, primary && styles.on, focused && styles.focus]}>
      {({ focused }) => <T kind="label" weight="bold" color={focused ? colors.onAccent : colors.text}>{label}</T>}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  header: { height: 38, flexDirection: 'row', alignItems: 'center', gap: 8 },
  chip: { height: 32, paddingHorizontal: 14, borderRadius: radius.pill, backgroundColor: colors.panel, justifyContent: 'center' },
  icon: { width: 18, height: 18, borderRadius: 4 },
  on: { backgroundColor: colors.raised },
  focus: { backgroundColor: colors.accent },
  card: { borderRadius: radius.sm, borderWidth: 2, borderColor: 'transparent' },
  cardFocus: { borderColor: colors.accent, transform: [{ scale: 1.05 }] },
  moreCard: { width: CARD_W - 4, height: CARD_H - 6, borderRadius: radius.sm, backgroundColor: colors.panel, alignItems: 'center', justifyContent: 'center' },
  pbar: { position: 'absolute', left: 6, right: 6, bottom: 6, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.25)', overflow: 'hidden' },
  pfill: { height: 4, borderRadius: 2, backgroundColor: colors.accent },
  input: { height: 40, borderRadius: radius.md, backgroundColor: colors.panel, color: colors.text, paddingHorizontal: 14, fontFamily: font.medium, fontSize: 14 },
  detail: { padding: 32, flexDirection: 'row', gap: 24, backgroundColor: colors.bg },
  btn: { height: 36, paddingHorizontal: 16, borderRadius: radius.pill, backgroundColor: colors.panel, justifyContent: 'center' },
  row: { minHeight: 44, borderRadius: radius.sm, paddingHorizontal: 10, paddingVertical: 6, justifyContent: 'center', marginBottom: 2 },
});
