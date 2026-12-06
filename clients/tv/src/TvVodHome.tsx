// Inicio de Películas/Series en T-Max TV (a la derecha de la columna de grupos):
//  · Arriba, un carrusel con el Top 10 de la semana que está en tu lista: número grande, fondo, sinopsis y
//    Ver · Más info · Mi lista. Cambia solo cada 8 s; con la selección encima se detiene y ← → pasan de uno a otro.
//  · Debajo, filas: Continuar viendo, Recomendadas para ti (calculadas en la TV), Mi lista, Agregadas
//    recientemente, Mejor calificadas, y luego por plataforma ("En …", con TMDB) y por género (Acción,
//    Documentales…). Los grupos del proveedor NO se repiten aquí: están en la columna de la izquierda.
// La sinopsis y el fondo salen primero del proveedor; de TMDB/Cinemeta solo si el proveedor no los trae.
// Las filas se cargan al acercarse (la lista vertical solo dibuja las cercanas).
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Dimensions, Image, Pressable, StyleSheet, View } from 'react-native';
import { FlashList, type FlashListRef } from '@shopify/flash-list';

import { catalogRefs, getMetaPrefs, homeRowItems, homeRows, matchTrending, trending, type CatalogRef, type MetaItem } from '@shared/data/meta';
import {
  VOD_FAV, continueWatching, forgetProgress, forgetSeriesProgress, getVodItems, listVodItems, localRecommendations, movieDetail, seriesDetail, toggleVodFavorite, vodRow,
  type UserVod, type VodItem,
} from '@shared/data/vod';
import { colors, radius } from '@shared/theme';
import Icon from '@shared/ui/Icon';
import { T } from '@shared/ui/kit';
import Poster, { TONES } from '@shared/ui/Poster';

import { vodHiddenSources } from './listPrefs';
import { visibleVod } from './parental';
import { makeHold, setCapture, useRemote } from './remote';
import { FocusTrap } from './ui';
import { TV } from './tvTheme';

const CARD_W = 96;
const CARD_H = CARD_W * 1.5;
const ROW_H = 30 + CARD_H + 26; // título + póster + nombre
const ROW_GAP = 12;
/** Cuánto se asoma la fila de arriba de la elegida (para que ↑ la encuentre). */
const PEEK = 84;
const HERO_H = 250;
const HEAD_H = HERO_H + 16;
const AUTO_MS = 8000;

type Slide = { item: VodItem; meta: MetaItem | null; rank: number | null };
/** "Regresar la selección al botón Ver" (cuando la fila Continuar viendo se queda vacía). */
const HERO = '__hero';
type RowDef = { id: string; title: string; type: 'cont' | 'recs' | 'fav' | 'recent' | 'best' | 'meta' };
type Card = { key: string; title: string; poster: string | null; rating: string | null; pct: number; item: VodItem | null; cont: UserVod | null };

/** Títulos del catálogo para cruzar (uno por tipo y versión de datos; lo comparten todas las filas). */
let refsCache: { k: string; p: Promise<CatalogRef[]> } | null = null;
function refsFor(kind: 'movie' | 'series', version: number): Promise<CatalogRef[]> {
  const k = `${kind}:${version}`;
  if (refsCache?.k !== k) refsCache = { k, p: catalogRefs(kind).catch(() => []) };
  return refsCache.p;
}

export default function TvVodHome({ kind, version, onOpen, onPlay, onCont, onFocusIn, onEdgeLeft }: {
  kind: 'movie' | 'series';
  version: number;
  onOpen: (it: VodItem) => void;
  onPlay: (it: VodItem) => void;
  onCont: (u: UserVod) => void;
  /** La selección entró al inicio (la columna de grupos se esconde para dar espacio). */
  onFocusIn: () => void;
  /** ← en el primer título del carrusel: volver a mostrar la columna de grupos. */
  onEdgeLeft: () => void;
}) {
  const [slides, setSlides] = useState<Slide[]>([]);
  const [idx, setIdx] = useState(0);
  const [heroOn, setHeroOn] = useState(false);
  const [credit, setCredit] = useState<string | null>(null);
  const [topNote, setTopNote] = useState<string | null>(null);
  const [fixed, setFixed] = useState<{ cont: UserVod[]; fav: number; recs: boolean }>({ cont: [], fav: 0, recs: false });
  const [metaRows, setMetaRows] = useState<RowDef[]>([]);
  const [favV, setFavV] = useState(0);
  // Ficha del proveedor del título a la vista (sinopsis y fondo), pedida una sola vez por título.
  const prov = useRef(new Map<string, { synopsis: string | null; backdrop: string | null }>());
  const [, setProvV] = useState(0);
  const list = useRef<FlashListRef<RowDef>>(null);
  // "Continuar viendo": OK abre, mantener OK muestra el menú para quitarlo.
  const holdOn = useRef<UserVod | null>(null);
  const [contMenu, setContMenu] = useState<UserVod | null>(null);
  /** Tras cerrar el menú, a qué tarjeta regresa la selección (si ya no existe, a la primera de la fila). */
  const [backTo, setBackTo] = useState<string | null>(null);
  const [contV, setContV] = useState(0);

  // Carrusel: Top 10 de la semana (si no se puede, lo más reciente o lo mejor calificado).
  useEffect(() => {
    let alive = true;
    (async () => {
      const off = await vodHiddenSources(kind).catch(() => new Set<string>());
      const keep = (l: VodItem[]) => visibleVod(off.size ? l.filter((x) => !off.has(x.source_id)) : l);
      if (contV) {
        // Solo se quitó algo de "Continuar viendo": no hace falta recargar todo.
        const cont = await continueWatching(kind, null, 20).catch(() => [] as UserVod[]);
        if (alive) setFixed((f) => ({ ...f, cont }));
        return;
      }
      const [cont, favs, prefs, recs] = await Promise.all([
        continueWatching(kind, null, 20).catch(() => [] as UserVod[]),
        listVodItems(kind, null, VOD_FAV, 1, 0).catch(() => [] as VodItem[]),
        getMetaPrefs(),
        localRecommendations(kind, 1).catch(() => [] as VodItem[]),
      ]);
      if (!alive) return;
      setFixed({ cont, fav: favs.length, recs: recs.length > 0 });
      void homeRows(kind).then((r) => alive && setMetaRows(r.map((x) => ({ id: x.id, title: x.title, type: 'meta' as const })))).catch(() => {});
      setCredit(prefs.source === 'tmdb' ? 'This product uses the TMDB API but is not endorsed or certified by TMDB.' : null);
      let s: Slide[] = [];
      try {
        const [metas, refs] = await Promise.all([trending(kind), refsFor(kind, version)]);
        const pairs = matchTrending(metas, refs, 10);
        const meta = new Map(pairs.map((p) => [p[0], p[1]]));
        s = keep(await getVodItems(pairs.map((p) => p[0]))).map((it, i) => ({ item: it, meta: meta.get(it.key) ?? null, rank: i + 1 }));
        setTopNote(s.length ? null : 'Nada del Top 10 de esta semana está en tu lista.');
      } catch (e) {
        setTopNote(`Top 10: ${e instanceof Error ? e.message : String(e)}`);
      }
      if (s.length === 0) {
        const r = keep(await vodRow(kind, 'added', 5).catch(() => []));
        s = (r.length ? r : keep(await vodRow(kind, 'rating', 5).catch(() => []))).map((it) => ({ item: it, meta: null, rank: null }));
      }
      if (!alive) return;
      setSlides(s);
      setIdx(0);
    })();
    return () => {
      alive = false;
    };
  }, [kind, version, contV]); // eslint-disable-line react-hooks/exhaustive-deps

  // Cambia solo, salvo con la selección encima.
  useEffect(() => {
    if (heroOn || slides.length < 2) return;
    const t = setInterval(() => setIdx((i) => (i + 1) % slides.length), AUTO_MS);
    return () => clearInterval(t);
  }, [heroOn, slides.length]);

  // Con la selección en el carrusel: ← → pasan de título y OK abre la ficha.
  useEffect(() => {
    if (heroOn) setCapture('selectH');
    else if (!holdOn.current) setCapture('none');
  }, [heroOn]);
  useEffect(() => () => setCapture('none'), []);
  const slide = slides[idx] ?? null;
  /** Al abrir una ficha o el reproductor, las flechas y OK vuelven a ser de Android. */
  const leave = (fn: () => void) => {
    setHeroOn(false);
    setCapture('none');
    fn();
  };
  const holdCont = useMemo(
    () => makeHold(
      () => {
        const u = holdOn.current;
        if (!u) return;
        // Antes de abrir, OK vuelve a ser de Android (la pregunta "continuar o empezar" lo necesita).
        holdOn.current = null;
        setCapture('none');
        onCont(u);
      },
      () => {
        const u = holdOn.current;
        if (!u) return;
        setBackTo(u.key);
        setContMenu(u);
      },
    ),
    [onCont],
  );
  const focusCont = (u: UserVod | null) => {
    holdOn.current = u;
    setCapture(u ? 'select' : heroOn ? 'selectH' : 'none');
  };
  const removeCont = async (u: UserVod) => {
    await (kind === 'movie' ? forgetProgress([u.key]) : forgetSeriesProgress(u.parent_key ?? u.key)).catch(() => {});
    setContV((v) => v + 1);
  };
  useRemote((e) => {
    if (holdOn.current && !contMenu) {
      holdCont(e);
      return;
    }
    if (!heroOn || e.action !== 'down' || slides.length === 0) return;
    // Sin dar la vuelta: en el N.º 1, ← regresa a la columna de grupos; en el último, → no hace nada.
    if (e.key === 'left') {
      if (idx === 0) leave(onEdgeLeft);
      else setIdx(idx - 1);
    } else if (e.key === 'right') setIdx((i) => Math.min(slides.length - 1, i + 1));
    else if (e.key === 'select' && e.repeat === 0 && slide) leave(() => onOpen(slide.item));
  });

  // Ficha del proveedor del título a la vista (con una pausa, para no pedir al pasar rápido).
  useEffect(() => {
    if (!slide || prov.current.has(slide.item.key)) return;
    const it = slide.item;
    const t = setTimeout(() => {
      const p = it.kind === 'movie'
        ? movieDetail(it).then((d) => ({ synopsis: d.synopsis, backdrop: d.backdrop }))
        : seriesDetail(it).then((d) => ({ synopsis: d.summary.synopsis, backdrop: null as string | null }));
      void p.catch(() => ({ synopsis: null, backdrop: null })).then((v) => {
        prov.current.set(it.key, v);
        setProvV((x) => x + 1);
      });
    }, 600);
    return () => clearTimeout(t);
  }, [slide?.item.key]); // eslint-disable-line react-hooks/exhaustive-deps

  const pv = slide ? prov.current.get(slide.item.key) : undefined;
  const synopsis = pv?.synopsis || slide?.meta?.description || null;
  const backdrop = pv?.backdrop || slide?.meta?.backdrop || null;
  const fav = !!slide?.item.favorite;
  const metaLine = slide ? [slide.item.year ?? slide.meta?.year, slide.item.rating ? `★ ${slide.item.rating}` : slide.meta?.rating ? `★ ${slide.meta.rating}` : null].filter(Boolean).join('  ·  ') : '';

  const toggleFav = async () => {
    if (!slide) return;
    const it = slide.item;
    await toggleVodFavorite({ key: it.key, kind: it.kind, title: it.title, poster: it.poster }, !fav).catch(() => {});
    it.favorite = !fav;
    setFavV((v) => v + 1);
  };

  // Las filas solo se rehacen cuando cambian sus datos (no cada vez que el carrusel pasa de título):
  // así el carrusel se redibuja solo, sin arrastrar todas las filas.
  const rows = useMemo<RowDef[]>(() => [
    ...(fixed.cont.length ? [{ id: 'cont', title: 'Continuar viendo', type: 'cont' as const }] : []),
    ...(fixed.recs ? [{ id: 'recs', title: 'Recomendadas para ti', type: 'recs' as const }] : []),
    ...(fixed.fav ? [{ id: 'fav', title: 'Mi lista', type: 'fav' as const }] : []),
    { id: 'recent', title: 'Agregadas recientemente', type: 'recent' },
    { id: 'best', title: 'Mejor calificadas', type: 'best' },
    ...metaRows,
  ], [fixed, metaRows]);
  // La fila elegida queda un poco abajo: la de arriba siempre se asoma, así ↑ la selecciona a la primera
  // (Android quita de la pantalla lo que no se ve; lo que se asoma sí está listo).
  // Las filas sin títulos en tu lista no ocupan lugar; por eso se salta a la fila por su índice.
  const toRow = useCallback((i: number) => list.current?.scrollToIndex({ index: i, viewPosition: 0, viewOffset: PEEK, animated: true }), []);
  // Las funciones de afuera cambian en cada dibujo; las filas reciben unas fijas que llaman a las de turno.
  const live = useRef({ onOpen, onCont, onFocusIn, focusCont });
  live.current = { onOpen, onCont, onFocusIn, focusCont };
  const fixedCb = useMemo(() => ({
    open: (it: VodItem) => live.current.onOpen(it),
    cont: (u: UserVod) => live.current.onCont(u),
    contFocus: (u: UserVod | null) => live.current.focusCont(u),
    focusRow: (i: number) => { live.current.onFocusIn(); toRow(i); },
    back: () => setBackTo(null),
  }), [toRow]);

  const header = (
    <View style={{ height: HEAD_H }}>
      <Pressable
        onFocus={() => { onFocusIn(); setHeroOn(true); list.current?.scrollToOffset({ offset: 0, animated: true }); }}
        onBlur={() => setHeroOn(false)}
        style={({ focused }) => [styles.hero, focused && styles.heroFocus]}>
        {backdrop ? (
          <Image source={{ uri: backdrop }} resizeMode="cover" style={styles.heroImg} />
        ) : slide?.item.poster ? (
          <Image source={{ uri: slide.item.poster }} blurRadius={16} resizeMode="cover" style={[styles.heroImg, { opacity: 0.45 }]} />
        ) : null}
        <View style={styles.shadeL} pointerEvents="none" />
        {slide?.rank ? <T weight="bold" style={[styles.rank, slide.rank >= 10 && { letterSpacing: -6 }]} color={colors.text}>{slide.rank}</T> : null}
        <View style={[styles.heroText, slide?.rank ? { left: slide.rank >= 10 ? 150 : 92 } : null]}>
          {slide?.rank ? <T kind="caption" weight="bold" color={colors.accent}>TOP 10 DE LA SEMANA EN TU LISTA</T> : null}
          <T kind="title" weight="bold" lines={2}>{slide?.item.title ?? (topNote ? 'Películas y series' : 'Cargando…')}</T>
          {metaLine ? <T kind="caption" color={colors.textSecondary}>{metaLine}</T> : null}
          {synopsis ? <T kind="caption" color={colors.text} lines={3} style={{ maxWidth: 380 }}>{synopsis}</T> : null}
          <View style={styles.dots}>
            {slides.map((_, i) => <View key={i} style={[styles.dot, i === idx && styles.dotOn]} />)}
          </View>
          {heroOn ? <T kind="caption" color={colors.textTertiary}>← → cambiar · OK = ficha · ↓ botones</T> : null}
        </View>
      </Pressable>
      <View style={styles.heroBtns}>
        <HeroBtn primary icon="play" label="Ver" focusNow={backTo === HERO && !contMenu} onFocus={() => { if (backTo !== HERO) return; setBackTo(null); list.current?.scrollToOffset({ offset: 0, animated: true }); }}
          onPress={() => slide && leave(() => onPlay(slide.item))} />
        <HeroBtn icon="list" label="Más info" onPress={() => slide && leave(() => onOpen(slide.item))} />
        <HeroBtn icon={fav ? 'check' : 'plus'} label={fav ? 'En mi lista' : 'Mi lista'} onPress={() => void toggleFav()} key={`fav-${favV}`} />
        {credit ? <T kind="caption" color={colors.textTertiary} lines={2} style={{ flex: 1, marginLeft: 8 }}>{credit}</T> : null}
        {topNote && !credit ? <T kind="caption" color={colors.textTertiary} lines={1} style={{ flex: 1, marginLeft: 8 }}>{topNote}</T> : null}
      </View>
    </View>
  );

  const contRow = rows.findIndex((r) => r.type === 'cont');
  const rowBack = contMenu ? null : backTo;
  const renderRow = useCallback(({ item: r, index }: { item: RowDef; index: number }) => (
    <HomeRow def={r} kind={kind} version={version} cont={fixed.cont} index={index} onFocusRow={fixedCb.focusRow}
      onOpen={fixedCb.open} onCont={fixedCb.cont} onContFocus={fixedCb.contFocus}
      backTo={index === contRow ? rowBack : null} onBack={fixedCb.back} />
  ), [kind, version, fixed.cont, contRow, rowBack, fixedCb]);
  return (
    <View>
    {/* FlashList (MIT, de Shopify): reutiliza las filas y tarjetas que salen de la vista en lugar de crear nuevas. */}
    <FlashList
      ref={list}
      data={rows}
      keyExtractor={(r) => r.id}
      ListHeaderComponent={header}
      // Altura fija: en esta TV una lista con flex:1 no se dibuja (por eso la 1.8.1 salía vacía).
      style={{ height: Dimensions.get('window').height - TV.pad * 2 }}
      contentContainerStyle={{ paddingBottom: 220 }}
      showsVerticalScrollIndicator={false}
      renderItem={renderRow}
    />
    {contMenu ? (
      <View style={[StyleSheet.absoluteFill, styles.menuBack]}>
        <FocusTrap style={styles.menu}>
          <T kind="caption" weight="bold" color={colors.textSecondary}>CONTINUAR VIENDO</T>
          <T kind="title" weight="bold" lines={2}>{contMenu.title ?? ''}</T>
          {contMenu.subtitle ? <T kind="caption" color={colors.textSecondary} lines={1}>{contMenu.subtitle}</T> : null}
          <View style={{ gap: 8, marginTop: 10 }}>
            <MenuBtn first label="Seguir viendo" onPress={() => { const u = contMenu; setContMenu(null); setBackTo(null); onCont(u); }} />
            <MenuBtn label="Quitar de Continuar viendo" onPress={() => {
              // La selección pasa al título de al lado (o a "Ver" si era el único) ANTES de quitarlo:
              // si se quedara en el que desaparece, Android la mandaría a los íconos de la izquierda.
              const u = contMenu;
              const i = fixed.cont.findIndex((x) => x.key === u.key);
              const near = fixed.cont[i + 1] ?? fixed.cont[i - 1];
              setBackTo(near ? near.key : HERO);
              setContMenu(null);
              void removeCont(u);
            }} />
            <MenuBtn label="Cancelar" onPress={() => setContMenu(null)} />
          </View>
        </FocusTrap>
      </View>
    ) : null}
    </View>
  );
}

function MenuBtn({ label, onPress, first }: { label: string; onPress: () => void; first?: boolean }) {
  return (
    <Pressable hasTVPreferredFocus={first} onPress={onPress} style={({ focused }) => [styles.mBtn, focused && styles.mBtnFocus]}>
      {({ focused }) => <T kind="label" weight="bold" color={focused ? colors.onAccent : colors.text}>{label}</T>}
    </Pressable>
  );
}

/** Una fila: carga sus títulos al dibujarse (solo las cercanas a la vista). */
const HomeRow = memo(function HomeRow({ def, kind, version, cont, index: rowIndex, onFocusRow, onOpen, onCont, onContFocus, backTo, onBack }: {
  index: number;
  /** Selección sobre una tarjeta de "Continuar viendo" (o null al salir), para el "mantener OK". */
  onContFocus: (u: UserVod | null) => void;
  /** Tarjeta que debe recibir la selección al cerrar el menú. */
  backTo: string | null;
  onBack: () => void;
  def: RowDef;
  kind: 'movie' | 'series';
  version: number;
  cont: UserVod[];
  onFocusRow: (i: number) => void;
  onOpen: (it: VodItem) => void;
  onCont: (u: UserVod) => void;
}) {
  // La fila se reutiliza para otra cuando sale de la vista: lo cargado se guarda con el id de su fila,
  // así nunca se muestran por un instante los títulos de la fila anterior.
  const [loaded, setLoaded] = useState<{ id: string; cards: Card[] } | null>(null);
  const cards = loaded?.id === def.id ? loaded.cards : null;
  useEffect(() => {
    let alive = true;
    (async () => {
      const off = await vodHiddenSources(kind).catch(() => new Set<string>());
      const keep = (l: VodItem[]) => visibleVod(off.size ? l.filter((x) => !off.has(x.source_id)) : l);
      const fromItem = (it: VodItem): Card => ({
        key: it.key, title: it.title, poster: it.poster, rating: it.rating, item: it, cont: null,
        pct: it.duration > 0 && !it.completed ? Math.min(100, (it.position / it.duration) * 100) : 0,
      });
      let out: Card[] = [];
      if (def.type === 'cont') {
        out = cont.map((u) => ({ key: u.key, title: u.title ?? '', poster: u.poster, rating: null, item: null, cont: u, pct: u.duration > 0 ? Math.min(100, (u.position / u.duration) * 100) : 0 }));
      } else if (def.type === 'fav') out = keep(await listVodItems(kind, null, VOD_FAV, 20, 0).catch(() => [])).map(fromItem);
      else if (def.type === 'recent' || def.type === 'best') out = keep(await vodRow(kind, def.type === 'recent' ? 'added' : 'rating', 20).catch(() => [])).map(fromItem);
      else if (def.type === 'recs') out = keep(await localRecommendations(kind, 20).catch(() => [])).map(fromItem);
      else {
        // Plataforma o género: lo popular de ahí que SÍ está en tu lista.
        try {
          const [metas, refs] = await Promise.all([homeRowItems(kind, def.id), refsFor(kind, version)]);
          const keys = matchTrending(metas, refs, 20).map((x) => x[0]);
          out = keep(await getVodItems(keys)).map(fromItem);
        } catch {
          out = [];
        }
      }
      if (alive) setLoaded({ id: def.id, cards: out });
    })();
    return () => {
      alive = false;
    };
  }, [def.id, kind, version, def.type === 'cont' ? cont : null]); // eslint-disable-line react-hooks/exhaustive-deps

  // Plataformas y géneros con muy pocos títulos en tu lista no se muestran.
  if (cards && (cards.length === 0 || (def.type === 'meta' && cards.length < 3))) return <View style={{ height: 0 }} />;
  return (
    <View style={{ height: ROW_H, marginBottom: ROW_GAP }}>
      <View style={styles.rowHead}>
        <T kind="label" weight="bold" lines={1} style={{ flexShrink: 1 }}>{def.title}</T>
      </View>
      {cards === null ? (
        <T kind="caption" color={colors.textTertiary}>Cargando…</T>
      ) : (
        <FlashList
          // Otra fila en este lugar = lista nueva (si no, conservaría hasta dónde se recorrió la anterior).
          key={def.id}
          horizontal
          data={cards}
          keyExtractor={(c) => c.key}
          style={{ height: CARD_H + 26 }}
          showsHorizontalScrollIndicator={false}
          // Sin esto la lista no se vuelve a dibujar y la tarjeta a la que debe regresar la selección no se entera.
          extraData={backTo}
          renderItem={({ item: c, index }) => (
              <Pressable
                hasTVPreferredFocus={!!backTo && (c.key === backTo || (index === 0 && !cards.some((x) => x.key === backTo)))}
                onFocus={() => { if (backTo) onBack(); onFocusRow(rowIndex); if (c.cont) onContFocus(c.cont); }}
                onBlur={() => { if (c.cont) onContFocus(null); }}
                onPress={() => (c.cont ? onCont(c.cont) : c.item && onOpen(c.item))} style={{ width: CARD_W, marginRight: 12 }}>
                {({ focused }) => (
                  <>
                    <View style={[styles.card, focused && styles.cardFocus]}>
                      <Poster uri={c.poster} title={c.title} width={CARD_W - 4} tone={TONES[index % TONES.length]!} radiusPx={radius.sm - 2} />
                      {c.rating && Number(c.rating) > 0 ? <View style={styles.rate}><T kind="caption" weight="bold" color={colors.onAccent}>{c.rating}</T></View> : null}
                      {c.pct > 0 ? <View style={styles.pbar}><View style={[styles.pfill, { width: `${c.pct}%` }]} /></View> : null}
                    </View>
                    <T kind="caption" weight={focused ? 'bold' : 'medium'} lines={1} color={focused ? colors.text : colors.textSecondary} style={{ marginTop: 4 }}>{c.title}</T>
                  </>
                )}
              </Pressable>
          )}
        />
      )}
    </View>
  );
});

function HeroBtn({ icon, label, onPress, primary, focusNow, onFocus }: {
  icon: 'play' | 'list' | 'plus' | 'check';
  label: string;
  onPress: () => void;
  primary?: boolean;
  focusNow?: boolean;
  onFocus?: () => void;
}) {
  return (
    <Pressable hasTVPreferredFocus={focusNow} onFocus={onFocus} onPress={onPress} style={({ focused }) => [styles.hBtn, primary && styles.hBtnPrimary, focused && styles.hBtnFocus]}>
      {({ focused }) => (
        <>
          <Icon name={icon} size={15} color={focused || primary ? colors.onAccent : colors.text} />
          <T kind="label" weight="bold" color={focused || primary ? colors.onAccent : colors.text}>{label}</T>
        </>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  menuBack: { backgroundColor: '#000000A6', alignItems: 'center', justifyContent: 'center' },
  menu: { width: 420, padding: 22, borderRadius: radius.xl, backgroundColor: colors.panel, gap: 4 },
  mBtn: { height: 40, paddingHorizontal: 16, borderRadius: radius.md, justifyContent: 'center', backgroundColor: colors.raised },
  mBtnFocus: { backgroundColor: colors.accent },
  hero: { height: HERO_H - 46, borderRadius: radius.lg, backgroundColor: colors.panel, borderWidth: 2, borderColor: 'transparent' },
  heroFocus: { borderColor: colors.accent },
  heroImg: { position: 'absolute', right: 0, top: 0, bottom: 0, width: '74%', borderRadius: radius.lg },
  shadeL: { position: 'absolute', left: 0, top: 0, bottom: 0, width: '64%', borderRadius: radius.lg, backgroundColor: 'rgba(10,11,13,0.8)' },
  rank: { position: 'absolute', left: 14, bottom: 6, fontSize: 96, lineHeight: 104, opacity: 0.9 },
  heroText: { position: 'absolute', left: 18, top: 12, bottom: 12, width: 420, gap: 3, justifyContent: 'flex-end' },
  dots: { flexDirection: 'row', gap: 4, marginTop: 4 },
  dot: { width: 8, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.3)' },
  dotOn: { width: 22, backgroundColor: colors.accent },
  heroBtns: { height: 46, flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 8 },
  hBtn: { height: 34, paddingHorizontal: 14, borderRadius: radius.pill, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(255,255,255,0.14)' },
  hBtnPrimary: { backgroundColor: colors.text },
  hBtnFocus: { backgroundColor: colors.accent, transform: [{ scale: 1.05 }] },
  rowHead: { height: 30, flexDirection: 'row', alignItems: 'center', gap: 8 },
  card: { borderRadius: radius.sm, borderWidth: 2, borderColor: 'transparent' },
  cardFocus: { borderColor: colors.accent, transform: [{ scale: 1.05 }] },
  rate: { position: 'absolute', left: 4, top: 4, paddingHorizontal: 5, borderRadius: 5, backgroundColor: colors.accent },
  pbar: { position: 'absolute', left: 6, right: 6, bottom: 6, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.25)' },
  pfill: { height: 4, borderRadius: 2, backgroundColor: colors.accent },
});
