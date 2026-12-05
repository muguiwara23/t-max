// Inicio de Películas/Series en T-Max TV: un título destacado arriba (fondo grande, sinopsis, Ver · Más
// info · Mi lista · Categorías) y filas: Continuar viendo, Top 10 de la semana, Agregadas recientemente,
// Mejor calificadas y Mi lista. El destacado cambia al título que tenga la selección.
// El Top 10 sale de la fuente de fichas elegida (Cinemeta, TMDB o un servidor propio) cruzada con el catálogo:
// solo aparece lo que SÍ está en la lista. Si algo falla, el resto del inicio funciona igual.
import { useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Image, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { catalogRefs, getMetaPrefs, matchTrending, trending, type MetaItem } from '@shared/data/meta';
import {
  VOD_FAV, continueWatching, getVodItems, listVodItems, toggleVodFavorite, vodRow, type UserVod, type VodItem,
} from '@shared/data/vod';
import { colors, radius } from '@shared/theme';
import Icon from '@shared/ui/Icon';
import { T } from '@shared/ui/kit';
import Poster, { TONES } from '@shared/ui/Poster';

import { vodHiddenSources } from './listPrefs';
import { visibleVod } from './parental';

const CARD_W = 104;
const CARD_H = CARD_W * 1.5;
const ROW_H = CARD_H + 34;
const HERO_H = 262;

/** Lo que muestra el destacado: un título del catálogo (con su ficha de tendencias si la hay) o algo a medias. */
type Feat = { item: VodItem | null; cont: UserVod | null; meta: MetaItem | null; rank: number | null };
type Card = { key: string; feat: Feat; title: string; poster: string | null; pct: number };
type Row = { id: string; title: string; cards: Card[]; numbered?: boolean; note?: string };

export default function TvVodHome({ kind, version, onOpen, onPlay, onCont, onBrowse }: {
  kind: 'movie' | 'series';
  version: number;
  /** Más info: abrir la ficha. */
  onOpen: (it: VodItem) => void;
  /** Ver: película (pregunta si ya está empezada) o serie (abre su ficha). */
  onPlay: (it: VodItem) => void;
  /** Algo de "Continuar viendo". */
  onCont: (u: UserVod) => void;
  /** Ir a las categorías (la vista de antes). */
  onBrowse: () => void;
}) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [feat, setFeat] = useState<Feat | null>(null);
  const [favV, setFavV] = useState(0);
  const [credit, setCredit] = useState<string | null>(null);
  const scroll = useRef<ScrollView>(null);
  const rowY = useRef<Record<string, number>>({});

  useEffect(() => {
    let alive = true;
    (async () => {
      const off = await vodHiddenSources(kind).catch(() => new Set<string>());
      const keep = (l: VodItem[]) => visibleVod(off.size ? l.filter((x) => !off.has(x.source_id)) : l);
      const card = (it: VodItem, meta: MetaItem | null = null, rank: number | null = null): Card => ({
        key: it.key, title: it.title, poster: it.poster,
        pct: it.duration > 0 && !it.completed ? Math.min(100, (it.position / it.duration) * 100) : 0,
        feat: { item: it, cont: null, meta, rank },
      });
      const [cont, recent, best, favs, prefs] = await Promise.all([
        continueWatching(kind, null, 20).catch(() => [] as UserVod[]),
        vodRow(kind, 'added', 30).catch(() => [] as VodItem[]),
        vodRow(kind, 'rating', 30).catch(() => [] as VodItem[]),
        listVodItems(kind, null, VOD_FAV, 30, 0).catch(() => [] as VodItem[]),
        getMetaPrefs(),
      ]);
      if (!alive) return;
      setCredit(prefs.source === 'tmdb' ? 'Top 10 y fondos: TMDB. This product uses the TMDB API but is not endorsed or certified by TMDB.' : prefs.source === 'cinemeta' ? 'Top 10: Cinemeta.' : 'Top 10: tu servidor.');
      const out: Row[] = [];
      if (cont.length) {
        out.push({
          id: 'cont', title: 'Continuar viendo',
          cards: cont.map((u) => ({
            key: u.key, title: u.title ?? '', poster: u.poster,
            pct: u.duration > 0 ? Math.min(100, (u.position / u.duration) * 100) : 0,
            feat: { item: null, cont: u, meta: null, rank: null },
          })),
        });
      }
      // Lugar del Top 10 (se llena cuando responde el servicio, para no frenar lo demás).
      out.push({ id: 'top', title: 'Top 10 de la semana', cards: [], numbered: true, note: 'Cargando…' });
      if (recent.length) out.push({ id: 'recent', title: 'Agregadas recientemente', cards: keep(recent).map((x) => card(x)) });
      if (best.length) out.push({ id: 'best', title: 'Mejor calificadas', cards: keep(best).map((x) => card(x)) });
      if (favs.length) out.push({ id: 'fav', title: 'Mi lista', cards: keep(favs).map((x) => card(x)) });
      setRows(out);
      const first = out.find((r) => r.cards.length)?.cards[0];
      setFeat((f) => f ?? first?.feat ?? null);

      // Top 10: tendencias de la semana que estén en el catálogo.
      let top: Card[] = [];
      let note: string | undefined;
      try {
        const [metas, refs] = await Promise.all([trending(kind), catalogRefs(kind)]);
        const pairs = matchTrending(metas, refs, 10);
        const items = keep(await getVodItems(pairs.map((p) => p[0])));
        const metaOf = new Map(pairs.map((p) => [p[0], p[1]]));
        top = items.map((it, i) => card(it, metaOf.get(it.key) ?? null, i + 1));
        if (top.length === 0) note = 'Ninguno de los títulos de moda esta semana está en tu lista.';
      } catch (e) {
        note = `No se pudo cargar: ${e instanceof Error ? e.message : String(e)}`;
      }
      if (!alive) return;
      setRows((rs) => (rs ?? []).map((r) => (r.id === 'top' ? { ...r, cards: top, note } : r)).filter((r) => r.id !== 'top' || r.cards.length || r.note));
      // El N.º 1 de la semana es el destacado al entrar.
      if (top[0]) setFeat(top[0].feat);
    })();
    return () => {
      alive = false;
    };
  }, [kind, version]);

  // Datos del destacado.
  const f = feat;
  const title = f?.item?.title ?? f?.cont?.title ?? f?.meta?.title ?? '';
  const backdrop = f?.meta?.backdrop ?? null;
  const poster = f?.item?.poster ?? f?.cont?.poster ?? f?.meta?.poster ?? null;
  const year = f?.item?.year ?? f?.meta?.year ?? null;
  const rating = f?.item?.rating ?? (f?.meta?.rating ? String(f.meta.rating) : null);
  const metaLine = [year, rating ? `★ ${rating}` : null, f?.cont?.subtitle ?? null].filter(Boolean).join('  ·  ');
  const fav = !!f?.item?.favorite;

  const play = () => {
    if (f?.cont) onCont(f.cont);
    else if (f?.item) onPlay(f.item);
  };
  const info = () => {
    if (f?.cont) onCont(f.cont);
    else if (f?.item) onOpen(f.item);
  };
  const toggleFav = async () => {
    if (!f?.item) return;
    await toggleVodFavorite({ key: f.item.key, kind: f.item.kind, title: f.item.title, poster: f.item.poster }, !fav).catch(() => {});
    f.item.favorite = !fav;
    setFavV((v) => v + 1);
  };

  const shown = useMemo(() => rows ?? [], [rows]);

  return (
    <View style={{ flex: 1 }}>
      {/* Destacado: fondo grande a la derecha, texto y botones a la izquierda. */}
      <View style={styles.hero}>
        {backdrop ? (
          <Image source={{ uri: backdrop }} resizeMode="cover" style={styles.heroImg} />
        ) : poster ? (
          <Image source={{ uri: poster }} blurRadius={16} resizeMode="cover" style={[styles.heroImg, { opacity: 0.45 }]} />
        ) : null}
        <View style={styles.heroShadeL} pointerEvents="none" />
        <View style={styles.heroShadeB} pointerEvents="none" />
        <View style={styles.heroText}>
          {f?.rank ? <T kind="caption" weight="bold" color={colors.accent}>N.º {f.rank} ESTA SEMANA EN TU CATÁLOGO</T> : null}
          <T kind="display" weight="bold" lines={2}>{title || (rows ? 'Películas y series' : 'Cargando…')}</T>
          {metaLine ? <T kind="label" color={colors.textSecondary}>{metaLine}</T> : null}
          {f?.meta?.description ? <T kind="label" color={colors.text} lines={3} style={{ maxWidth: 460 }}>{f.meta.description}</T> : null}
          <View style={styles.heroBtns}>
            <HeroBtn primary icon="play" label={f?.cont ? 'Continuar' : 'Ver'} onPress={play} />
            <HeroBtn icon="list" label="Más info" onPress={info} />
            {f?.item ? <HeroBtn icon={fav ? 'check' : 'plus'} label={fav ? 'En mi lista' : 'Mi lista'} onPress={() => void toggleFav()} key={`fav-${favV}`} /> : null}
            <HeroBtn icon="movies" label="Categorías" onPress={onBrowse} />
          </View>
        </View>
      </View>

      <ScrollView ref={scroll} style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
        {shown.map((r, ri) => (
          <View key={r.id} onLayout={(e) => { rowY.current[r.id] = e.nativeEvent.layout.y; }} style={{ marginTop: ri === 0 ? 4 : 14 }}>
            <T kind="title" weight="bold" style={{ marginBottom: 6 }}>{r.title}</T>
            {r.cards.length === 0 ? (
              <T kind="caption" color={colors.textTertiary} style={{ height: 24 }}>{r.note ?? ''}</T>
            ) : (
              <FlatList
                horizontal
                data={r.cards}
                keyExtractor={(c) => c.key}
                style={{ height: ROW_H }}
                showsHorizontalScrollIndicator={false}
                initialNumToRender={8}
                windowSize={5}
                getItemLayout={(_d, i) => ({ length: (r.numbered ? CARD_W + 46 : CARD_W) + 14, offset: ((r.numbered ? CARD_W + 46 : CARD_W) + 14) * i, index: i })}
                renderItem={({ item: c, index }) => (
                  <Pressable
                    hasTVPreferredFocus={ri === 0 && index === 0}
                    onFocus={() => {
                      setFeat(c.feat);
                      scroll.current?.scrollTo({ y: Math.max(0, (rowY.current[r.id] ?? 0) - 4), animated: true });
                    }}
                    onPress={() => (c.feat.cont ? onCont(c.feat.cont) : c.feat.item && onOpen(c.feat.item))}
                    style={{ flexDirection: 'row', alignItems: 'flex-end', marginRight: 14 }}>
                    {({ focused }) => (
                      <>
                        {r.numbered ? <T weight="bold" style={styles.rank} color={focused ? colors.accent : colors.textTertiary}>{index + 1}</T> : null}
                        <View style={{ width: CARD_W }}>
                          <View style={[styles.card, focused && styles.cardFocus]}>
                            <Poster uri={c.poster} title={c.title} width={CARD_W - 4} tone={TONES[index % TONES.length]!} radiusPx={radius.sm - 2} />
                            {c.pct > 0 ? <View style={styles.pbar}><View style={[styles.pfill, { width: `${c.pct}%` }]} /></View> : null}
                          </View>
                          <T kind="caption" weight={focused ? 'bold' : 'medium'} lines={1} color={focused ? colors.text : colors.textSecondary} style={{ marginTop: 4 }}>{c.title}</T>
                        </View>
                      </>
                    )}
                  </Pressable>
                )}
              />
            )}
            {r.id === 'top' && r.cards.length > 0 && credit ? <T kind="caption" color={colors.textTertiary} lines={1}>{credit}</T> : null}
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

function HeroBtn({ icon, label, onPress, primary }: { icon: 'play' | 'list' | 'plus' | 'check' | 'movies'; label: string; onPress: () => void; primary?: boolean }) {
  return (
    <Pressable onPress={onPress} style={({ focused }) => [styles.hBtn, primary && styles.hBtnPrimary, focused && styles.hBtnFocus]}>
      {({ focused }) => (
        <>
          <Icon name={icon} size={16} color={focused || primary ? colors.onAccent : colors.text} />
          <T kind="label" weight="bold" color={focused || primary ? colors.onAccent : colors.text}>{label}</T>
        </>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  hero: { height: HERO_H, borderRadius: radius.lg, backgroundColor: colors.panel, marginBottom: 6 },
  heroImg: { position: 'absolute', right: 0, top: 0, bottom: 0, width: '72%', borderRadius: radius.lg },
  heroShadeL: { position: 'absolute', left: 0, top: 0, bottom: 0, width: '62%', borderRadius: radius.lg, backgroundColor: 'rgba(10,11,13,0.78)' },
  heroShadeB: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 60, borderBottomLeftRadius: radius.lg, borderBottomRightRadius: radius.lg, backgroundColor: 'rgba(10,11,13,0.45)' },
  heroText: { position: 'absolute', left: 22, top: 18, bottom: 16, width: 500, gap: 5, justifyContent: 'flex-end' },
  heroBtns: { flexDirection: 'row', gap: 8, marginTop: 8 },
  hBtn: { height: 36, paddingHorizontal: 14, borderRadius: radius.pill, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(255,255,255,0.16)' },
  hBtnPrimary: { backgroundColor: colors.text },
  hBtnFocus: { backgroundColor: colors.accent, transform: [{ scale: 1.05 }] },
  card: { borderRadius: radius.sm, borderWidth: 2, borderColor: 'transparent' },
  cardFocus: { borderColor: colors.accent, transform: [{ scale: 1.05 }] },
  rank: { fontSize: 64, lineHeight: 70, width: 46, textAlign: 'right', marginRight: -4 },
  pbar: { position: 'absolute', left: 6, right: 6, bottom: 6, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.25)' },
  pfill: { height: 4, borderRadius: 2, backgroundColor: colors.accent },
});
