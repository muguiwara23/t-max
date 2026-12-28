// Pestaña "Plugins": el contenido de los plugins instalados (Ajustes → Plugins). Solo aparece si hay alguno.
// Arriba se elige el plugin (si hay varios) y se busca; abajo, sus filas, "Continuar viendo" y la ficha de cada
// título. Se reproduce con el mismo reproductor de Películas/Series (avance guardado, subtítulos, siguiente episodio).
import type { PluginEpisode, PluginItem, PluginRow } from '@tmax/core';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Image, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { episodePlayItem, forgetPluginProgress, moviePlayItem, pluginContinue, pluginEpisodeKey, pluginMovieKey, type PluginContinue } from '../data/plugin-vod';
import { listPlugins, onPluginsChanged, type PluginInfo } from '../data/plugins';
import { userVodFor, type UserVod, type VodPlayRequest } from '../data/vod';
import { clock, humanDuration, resumeFrom } from '../data/vod-mapping';
import { pluginBrowse, pluginDetails, pluginEpisodes, pluginErrorText, pluginHome, pluginSearchPage } from '../plugins/runtime';
import { centerTab, tabOffset } from '../plugins/tab-scroll';
import { colors, font, radius } from '../theme';
import { useBack } from '../ui/back';
import Icon from '../ui/Icon';
import Poster, { TONES } from '../ui/Poster';
import Pressable from '../ui/Press';
import { Button, Chip, T } from '../ui/kit';
import { useIsPhone } from '../ui/layout';

type View_ = { kind: 'home' } | { kind: 'more'; row: PluginRow } | { kind: 'detail'; item: PluginItem; from: View_ };

// Las flechas mueven la barra sin seleccionar ni cargar otros catálogos.
function PluginTabs({ plugins, active, pick }: { plugins: PluginInfo[]; active: string; pick: (id: string) => void }) {
  const scroll = useRef<ScrollView>(null);
  const [width, setWidth] = useState(0);
  const [content, setContent] = useState(0);
  const [offset, setOffset] = useState(0);
  const positions = useRef(new Map<string, { x: number; width: number }>());
  const [layoutVersion, setLayoutVersion] = useState(0);
  const overflow = width > 0 && content > width + 1;
  const [visible, setVisible] = useState(0);
  const last = Math.max(0, content - visible);

  useEffect(() => {
    const selected = positions.current.get(active);
    if (!selected || !visible) return;
    const x = centerTab(content, visible, selected.x, selected.width);
    scroll.current?.scrollTo({ x, animated: false });
  }, [active, layoutVersion, content, visible]);

  const arrow = (dir: -1 | 1) => {
    const disabled = dir < 0 ? offset <= 1 : offset >= last - 1;
    return (
      <Pressable accessibilityRole="button" accessibilityLabel={dir < 0 ? 'Ver plugins anteriores' : 'Ver más plugins'}
        disabled={disabled} accessibilityState={{ disabled }} style={[styles.backBtn, disabled && { opacity: 0.35 }]}
        onPress={() => scroll.current?.scrollTo({ x: tabOffset(content, visible, offset, dir), animated: true })}>
        <Icon name={dir < 0 ? 'back' : 'chevron'} size={20} />
      </Pressable>
    );
  };
  return (
    <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      {overflow && arrow(-1)}
      <ScrollView horizontal ref={scroll} showsHorizontalScrollIndicator={false} style={{ flex: 1, minWidth: 0 }}
        contentContainerStyle={{ alignItems: 'center', paddingVertical: 4 }}
        onLayout={(e) => setVisible(e.nativeEvent.layout.width)}
        onContentSizeChange={(w) => setContent(w)} scrollEventThrottle={16}
        onScroll={(e) => setOffset(e.nativeEvent.contentOffset.x)}>
        {plugins.map((p) => (
          <View key={p.id} onLayout={(e) => {
            const { x, width: tabWidth } = e.nativeEvent.layout;
            const old = positions.current.get(p.id);
            if (old?.x === x && old.width === tabWidth) return;
            positions.current.set(p.id, { x, width: tabWidth });
            if (p.id === active) setLayoutVersion((v) => v + 1);
          }}>
            <Chip label={p.manifest.name} active={p.id === active} onPress={() => pick(p.id)} />
          </View>
        ))}
      </ScrollView>
      {overflow && arrow(1)}
    </View>
  );
}

export default function PluginsScreen({ progressVersion, onPlay }: { progressVersion: number; onPlay: (r: VodPlayRequest) => void }) {
  const phone = useIsPhone();
  const request = useRef(0);
  const [plugins, setPlugins] = useState<PluginInfo[]>([]);
  const [pid, setPid] = useState<string | null>(null);
  const [view, setView] = useState<View_>({ kind: 'home' });
  const [q, setQ] = useState('');
  const [results, setResults] = useState<PluginItem[] | null>(null);
  const [moreHits, setMoreHits] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchErr, setSearchErr] = useState<string | null>(null);

  useEffect(() => {
    const load = () => void listPlugins().then((l) => {
      const on = l.filter((p) => p.enabled && !p.manifest.kinoAuxiliary);
      setPlugins(on);
      setPid((cur) => (cur && on.some((p) => p.id === cur) ? cur : on[0]?.id ?? null));
    }).catch(() => {});
    load();
    return onPluginsChanged(load);
  }, []);

  // También se puede cambiar de plugin al desactivar o quitar la pestaña activa.
  useEffect(() => {
    request.current++;
    setView({ kind: 'home' });
    setResults(null);
    setSearching(false);
    setSearchErr(null);
    setQ('');
  }, [pid]);

  const back = () => {
    if (view.kind === 'detail') setView(view.from);
    else if (view.kind === 'more') setView({ kind: 'home' });
    else if (results) {
      request.current++;
      setSearching(false);
      setMoreHits(null);
      setResults(null);
      setQ('');
    }
  };
  useBack(view.kind !== 'home' || !!results, back);

  const pick = (id: string) => {
    request.current++;
    setSearching(false);
    setSearchErr(null);
    setPid(id);
    setView({ kind: 'home' });
    setResults(null);
    setQ('');
  };

  const search = async (cursor: string | null = null) => {
    if (!pid || !q.trim()) return;
    if (!cursor) setMoreHits(null);
    const token = ++request.current;
    setSearching(true);
    setSearchErr(null);
    setView({ kind: 'home' });
    try {
      const page = await pluginSearchPage(pid, q, cursor);
      if (token === request.current) {
        setMoreHits(page.next === cursor ? null : page.next);
        setResults(previous => cursor && previous ? [...previous, ...page.items.filter(i => !previous.some(p => p.id === i.id))] : page.items);
      }
    } catch (e) {
      if (token !== request.current) return;
      if (!cursor) setResults([]);
      setSearchErr(pluginErrorText(e));
    } finally {
      if (token === request.current) setSearching(false);
    }
  };

  const plugin = plugins.find((p) => p.id === pid) ?? null;
  if (!plugin) {
    return (
      <View style={styles.empty}>
        <T color={colors.textSecondary}>No hay pestañas de contenido activas. Revísalas en Ajustes → Plugins.</T>
      </View>
    );
  }
  const open = (item: PluginItem) => setView({ kind: 'detail', item, from: view });

  return (
    <View style={{ flex: 1, gap: 10 }}>
      <View style={[styles.header, phone && { flexWrap: 'wrap', height: undefined }]}>
        {view.kind !== 'home' || results ? (
          <Pressable onPress={back} style={styles.backBtn} accessibilityLabel="Atrás"><Icon name="back" size={20} /></Pressable>
        ) : null}
        {plugins.length > 1 ? (
          <PluginTabs plugins={plugins} active={plugin.id} pick={pick} />
        ) : (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            {plugin.manifest.iconUrl ? <Image source={{ uri: plugin.manifest.iconUrl }} style={styles.icon} /> : null}
            <T kind="title" weight="bold">{plugin.manifest.name}</T>
          </View>
        )}
        <View style={[styles.search, phone ? { minWidth: '100%' } : plugins.length > 1 && { flex: 0.5, maxWidth: 420 }]}>
          <Icon name="search" size={18} color={colors.textSecondary} />
          <TextInput value={q} onChangeText={v => { request.current++; setSearching(false); setMoreHits(null); setSearchErr(null); setResults(null); setQ(v); }} onSubmitEditing={() => void search()} returnKeyType="search"
            placeholder={`Buscar en ${plugin.manifest.name}`} placeholderTextColor={colors.textTertiary}
            autoCapitalize="none" autoCorrect={false} style={styles.searchInput} />
          {searching ? <ActivityIndicator color={colors.accent} /> : null}
        </View>
      </View>

      {view.kind === 'detail' ? (
        <PluginDetail key={`${pid}:${view.item.id}`} pid={plugin.id} item={view.item} progressVersion={progressVersion} onPlay={onPlay} />
      ) : view.kind === 'more' ? (
        <MoreGrid key={`${pid}:${view.row.id}`} pid={plugin.id} row={view.row} onOpen={open} />
      ) : results ? (
        <View style={{ flex: 1 }}>
          {searchErr ? <T color={colors.danger}>{searchErr}</T> : null}
          {!searchErr && results.length === 0 && !searching ? <T color={colors.textSecondary}>Sin resultados para “{q.trim()}”.</T> : null}
          <Grid items={results} onOpen={open} />
          {moreHits && !searching && <Button label="Ver más resultados" onPress={() => void search(moreHits)} />}
        </View>
      ) : (
        <PluginHome key={pid} pid={plugin.id} progressVersion={progressVersion} onOpen={open} onMore={(row) => setView({ kind: 'more', row })} onPlay={onPlay} />
      )}
    </View>
  );
}

// ---------------------------------------------------------------- inicio del plugin

function PluginHome({ pid, progressVersion, onOpen, onMore, onPlay }: {
  pid: string; progressVersion: number; onOpen: (it: PluginItem) => void; onMore: (r: PluginRow) => void; onPlay: (r: VodPlayRequest) => void;
}) {
  const phone = useIsPhone();
  const [rows, setRows] = useState<PluginRow[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [cont, setCont] = useState<PluginContinue[]>([]);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    setRows(null);
    setErr(null);
    pluginHome(pid).then((r) => alive && setRows(r)).catch((e) => alive && setErr(pluginErrorText(e)));
    return () => {
      alive = false;
    };
  }, [pid, attempt]);

  const loadCont = useCallback(() => void pluginContinue(pid).then(setCont).catch(() => setCont([])), [pid]);
  useEffect(loadCont, [loadCont, progressVersion]);

  const w = phone ? 104 : 136;
  return (
    <ScrollView contentContainerStyle={{ paddingBottom: 24, gap: 18 }}>
      {cont.length > 0 && (
        <View style={{ gap: 8 }}>
          <T kind="label" weight="semibold" color={colors.textSecondary} style={styles.label}>CONTINUAR VIENDO</T>
          <FlatList horizontal data={cont} keyExtractor={(c) => c.play.key} showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 12, paddingHorizontal: 4 }}
            renderItem={({ item: c, index }) => (
              <Pressable onPress={() => onPlay({ queue: [c.play], index: 0, startAt: resumeFrom(c.position, c.duration) })}
                onLongPress={() => void forgetPluginProgress(c.play).then(loadCont)} accessibilityLabel={`Continuar ${c.play.title}`}>
                <View style={{ width: w, gap: 4 }}>
                  <Poster uri={c.play.poster ?? null} title={c.play.title} width={w} tone={TONES[index % TONES.length]!} />
                  <View style={styles.track}><View style={[styles.fill, { width: `${c.duration ? Math.min(100, (c.position / c.duration) * 100) : 0}%` }]} /></View>
                  <T kind="caption" weight="semibold" lines={1}>{c.play.subtitle ?? c.play.title}</T>
                </View>
              </Pressable>
            )} />
          <T kind="caption" color={colors.textTertiary} style={styles.label}>Mantén presionado para quitar de aquí.</T>
        </View>
      )}
      {rows === null && !err ? <ActivityIndicator color={colors.accent} style={{ marginTop: 30 }} /> : null}
      {err ? (
        <View style={{ gap: 10, alignItems: 'flex-start' }}>
          <T color={colors.danger}>{err}</T>
          <Button label="Reintentar" icon="refresh" onPress={() => setAttempt((a) => a + 1)} />
        </View>
      ) : null}
      {rows && rows.length === 0 ? <T color={colors.textSecondary}>Este plugin no tiene filas en su inicio. Usa la búsqueda.</T> : null}
      {rows?.map((row) => (
        <View key={row.id} style={{ gap: 8 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <T kind="label" weight="semibold" color={colors.textSecondary} style={[styles.label, { flex: 1 }]}>{row.title.toUpperCase()}</T>
            {row.more ? <Button compact label="Ver más" onPress={() => onMore(row)} /> : null}
          </View>
          <FlatList horizontal data={row.items} keyExtractor={(it) => it.id} showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 12, paddingHorizontal: 4 }} initialNumToRender={6}
            renderItem={({ item, index }) => <Card item={item} index={index} width={w} onOpen={onOpen} />} />
        </View>
      ))}
    </ScrollView>
  );
}

function Card({ item, index, width, onOpen }: { item: PluginItem; index: number; width: number; onOpen: (it: PluginItem) => void }) {
  return (
    <Pressable onPress={() => onOpen(item)} accessibilityLabel={item.title} style={({ pressed }) => ({ opacity: pressed ? 0.75 : 1 })}>
      <View style={{ width, gap: 4 }}>
        <Poster uri={item.poster} title={item.title} width={width} tone={TONES[index % TONES.length]!} />
        <T kind="caption" weight="semibold" lines={1}>{item.title}</T>
        {item.year ? <T kind="caption" color={colors.textTertiary}>{item.year}</T> : null}
      </View>
    </Pressable>
  );
}

function Grid({ items, onOpen, onEnd, footer }: { items: PluginItem[]; onOpen: (it: PluginItem) => void; onEnd?: () => void; footer?: React.ReactElement | null }) {
  const phone = useIsPhone();
  const [width, setWidth] = useState(0);
  const w = phone ? 104 : 136;
  const cols = Math.max(2, Math.floor((width + 12) / (w + 12)));
  return (
    <View style={{ flex: 1 }} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      {width > 0 && (
        <FlatList key={cols} data={items} numColumns={cols} keyExtractor={(it) => it.id} columnWrapperStyle={{ gap: 12 }}
          contentContainerStyle={{ gap: 14, paddingBottom: 24 }} onEndReached={onEnd} onEndReachedThreshold={0.6}
          renderItem={({ item, index }) => <Card item={item} index={index} width={w} onOpen={onOpen} />} ListFooterComponent={footer} />
      )}
    </View>
  );
}

// ---------------------------------------------------------------- "Ver más"

function MoreGrid({ pid, row, onOpen }: { pid: string; row: PluginRow; onOpen: (it: PluginItem) => void }) {
  const [items, setItems] = useState<PluginItem[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const load = async (cursor: string | null) => {
    if (busy) return;
    setBusy(true);
    setErr(null);
    try {
      const page = await pluginBrowse(pid, row.id, cursor);
      setItems((prev) => {
        const seen = new Set(prev.map((x) => x.id));
        return [...prev, ...page.items.filter((x) => !seen.has(x.id))];
      });
      setNext(page.next);
      if (!page.next) setDone(true);
    } catch (e) {
      setErr(pluginErrorText(e));
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    void load(null);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <View style={{ flex: 1, gap: 8 }}>
      <T kind="title" weight="bold">{row.title}</T>
      {err ? <T color={colors.danger}>{err}</T> : null}
      <Grid items={items} onOpen={onOpen} onEnd={() => !done && next && void load(next)}
        footer={busy ? <ActivityIndicator color={colors.accent} style={{ margin: 16 }} /> : null} />
    </View>
  );
}

// ---------------------------------------------------------------- ficha

function PluginDetail({ pid, item: first, progressVersion, onPlay }: { pid: string; item: PluginItem; progressVersion: number; onPlay: (r: VodPlayRequest) => void }) {
  const phone = useIsPhone();
  const [item, setItem] = useState(first);
  const [eps, setEps] = useState<PluginEpisode[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [season, setSeason] = useState<number | null>(null);
  const [user, setUser] = useState<Map<string, UserVod>>(new Map());
  const series = item.type === 'series';

  useEffect(() => {
    let alive = true;
    void pluginDetails(pid, first.id).then((d) => alive && d && setItem((x) => ({ ...x, ...Object.fromEntries(Object.entries(d).filter(([, v]) => v != null && !(Array.isArray(v) && v.length === 0))) })));
    if (first.type === 'series') {
      pluginEpisodes(pid, first.id).then((l) => {
        if (!alive) return;
        setEps(l);
        setSeason((s) => s ?? l[0]?.season ?? null);
      }).catch((e) => alive && setErr(pluginErrorText(e)));
    }
    return () => {
      alive = false;
    };
  }, [pid, first.id, first.type]);

  useEffect(() => {
    const keys = series ? (eps ?? []).map((e) => pluginEpisodeKey(pid, e.id)) : [pluginMovieKey(pid, item.id)];
    void userVodFor(keys).then(setUser).catch(() => {});
  }, [pid, item.id, series, eps, progressVersion]);

  const playMovie = (fromStart: boolean) => {
    const u = user.get(pluginMovieKey(pid, item.id));
    onPlay({ queue: [moviePlayItem(pid, item)], index: 0, startAt: fromStart ? null : resumeFrom(u?.position, u?.duration) });
  };
  const playEpisode = (e: PluginEpisode) => {
    // La cola sigue con los episodios siguientes (para "siguiente episodio").
    const list = (eps ?? []).filter((x) => x.season > e.season || (x.season === e.season && x.episode >= e.episode));
    const u = user.get(pluginEpisodeKey(pid, e.id));
    onPlay({ queue: list.map((x) => episodePlayItem(pid, item, x)), index: 0, startAt: resumeFrom(u?.position, u?.duration) });
  };

  const seasons = [...new Set((eps ?? []).map((e) => e.season))];
  const movieU = user.get(pluginMovieKey(pid, item.id));
  const resume = resumeFrom(movieU?.position, movieU?.duration);
  const meta = [item.year, item.genres.slice(0, 3).join(', ') || null].filter(Boolean).join(' · ');
  const pw = phone ? 110 : 180;

  return (
    <ScrollView contentContainerStyle={{ paddingBottom: 30, gap: 16 }}>
      <View style={{ flexDirection: phone ? 'column' : 'row', gap: 18 }}>
        <Poster uri={item.poster} title={item.title} width={pw} tone={TONES[0]!} />
        <View style={{ flex: 1, gap: 8 }}>
          <T kind="display" weight="bold">{item.title}</T>
          {meta ? <T color={colors.textSecondary}>{meta}</T> : null}
          {!series && (
            <View style={{ flexDirection: 'row', gap: 10, flexWrap: 'wrap', marginTop: 4 }}>
              <Button variant="primary" icon="play" label={resume ? `Continuar (${clock(resume)})` : 'Reproducir'} onPress={() => playMovie(false)} />
              {resume ? <Button icon="restart" label="Desde el inicio" onPress={() => playMovie(true)} /> : null}
            </View>
          )}
          {item.description ? <T color={colors.textSecondary} style={{ marginTop: 4 }}>{item.description}</T> : null}
        </View>
      </View>
      {series && (
        <View style={{ gap: 10 }}>
          {err ? <T color={colors.danger}>{err}</T> : null}
          {eps === null && !err ? <ActivityIndicator color={colors.accent} /> : null}
          {seasons.length > 1 && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              {seasons.map((s) => <Chip key={s} label={`Temporada ${s}`} active={s === season} onPress={() => setSeason(s)} />)}
            </ScrollView>
          )}
          {eps && eps.length === 0 ? <T color={colors.textSecondary}>Esta serie no tiene episodios.</T> : null}
          {(eps ?? []).filter((e) => season == null || e.season === season).map((e) => {
            const u = user.get(pluginEpisodeKey(pid, e.id));
            const pct = u?.completed ? 100 : u?.duration ? Math.min(100, (u.position / u.duration) * 100) : 0;
            return (
              <Pressable key={e.id} onPress={() => playEpisode(e)} style={styles.ep} accessibilityLabel={`Episodio ${e.episode}: ${e.title}`}>
                <View style={styles.epNum}><T weight="bold">{e.episode}</T></View>
                <View style={{ flex: 1, gap: 3 }}>
                  <T weight="semibold" lines={1}>{e.title}</T>
                  {e.description ? <T kind="caption" color={colors.textSecondary} lines={2}>{e.description}</T> : null}
                  {humanDuration(e.durationSec) ? <T kind="caption" color={colors.textTertiary}>{humanDuration(e.durationSec)}</T> : null}
                  {pct > 0 ? <View style={styles.track}><View style={[styles.fill, { width: `${pct}%` }]} /></View> : null}
                </View>
                {u?.completed ? <Icon name="check" size={18} color={colors.accent} /> : <Icon name="play" size={18} color={colors.textSecondary} />}
              </Pressable>
            );
          })}
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  header: { height: 56, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 4 },
  backBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.panel, alignItems: 'center', justifyContent: 'center' },
  icon: { width: 32, height: 32, borderRadius: 8 },
  search: { flex: 1, minWidth: 200, height: 42, borderRadius: radius.pill, backgroundColor: colors.panel, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14 },
  searchInput: { flex: 1, color: colors.text, fontFamily: font.medium, fontSize: 15 },
  label: { marginLeft: 4, letterSpacing: 0.6 },
  track: { height: 3, borderRadius: 2, backgroundColor: colors.raised, overflow: 'hidden' },
  fill: { height: 3, backgroundColor: colors.accent },
  ep: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 12, borderRadius: radius.md, backgroundColor: colors.panel },
  epNum: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.raised, alignItems: 'center', justifyContent: 'center' },
});
