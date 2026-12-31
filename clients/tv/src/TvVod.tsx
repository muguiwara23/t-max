// Películas y Series en T-Max TV: categorías a la izquierda, carteles en cuadrícula, ficha y reproductor.
// Usa el mismo catálogo y el mismo avance ("Continuar viendo") que la app del celular.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BackHandler, Dimensions, FlatList, Image, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import type { Episode, SeriesDetail, VodMovieDetail } from '@tmax/core';
import { getSetting } from '@shared/data/db';
import { hhmm } from '@shared/data/mapping';
import {
  VOD_ALL, VOD_FAV, continueWatching, forgetProgress, forgetSeriesProgress, getVodItem, listVodCategories, listVodItems, movieDetail, seriesDetail,
  setWatched, toggleVodFavorite, userVodFor, vodSources, type UserVod, type VodCategory, type VodItem, type VodPlayItem, type VodPlayRequest,
} from '@shared/data/vod';
import { clock, continueEpisode, episodeKey, episodeLabel, humanDuration, orderEpisodes, resumeFrom } from '@shared/data/vod-mapping';
import { colors, radius } from '@shared/theme';
import { T } from '@shared/ui/kit';
import Poster, { TONES } from '@shared/ui/Poster';

import { applyCats, vodHiddenSources } from './listPrefs';
import { isLocked, locksActive, onLocks, visibleVod } from './parental';
import { makeHold, setCapture, useRemote } from './remote';
import { forgetWatchNext } from './homeScreen';
import { traktHistory } from '@shared/data/trakt';
import { TV } from './tvTheme';
import {
  isStalkerCat, isStalkerItem, rememberStalkerItem, stalkerCategories, stalkerEpisodeStream, stalkerInfo, stalkerItems,
  stalkerMovieStream, stalkerSeriesDetail, stalkerVodSources,
} from './stalkerVod';
import { getVersion, setVersion } from '@shared/data/jellyfin';
import TvVodHome from './TvVodHome';
import TvVodPlayer from './TvVodPlayer';
import { FocusTrap, TrapV, TvRail, useFirstFocus, type Nav } from './ui';

const CONT = '__cont';
/** El inicio (destacado + filas). Se puede apagar en Ajustes → Películas y series → Inicio clásico. */
const HOME = '__home';
const PAGE = 120;
const CAT_W = 180;
/** Orilla que queda cuando la columna de grupos está escondida en el inicio. */
const EDGE_W = 18;

type Entry = { kind: 'header'; name: string } | { kind: 'cat'; id: string; name: string; count: number | null };

export default function TvVod({ kind, nav, extVersion, contKey, onContDone }: {
  kind: 'movie' | 'series';
  nav: Nav;
  extVersion: number;
  /** Título elegido en "Continuar viendo" de la pantalla de inicio de la TV. */
  contKey?: string | null;
  onContDone?: () => void;
}) {
  const { width: W, height: H } = Dimensions.get('window');
  const areaW = W - TV.pad * 2 - TV.railW - CAT_W - TV.gap * 2;
  const cols = 6;
  const posterW = Math.floor((areaW - (cols - 1) * 12) / cols);

  const [cats, setCats] = useState<Entry[]>([]);
  const [cat, setCat] = useState<string>(CONT);
  // Inicio nuevo (destacado y filas) o el clásico (categorías y cuadrícula).
  const [home, setHome] = useState<boolean | null>(null);
  // En el inicio la columna de grupos se esconde para dar espacio; con ← se vuelve a mostrar.
  const [colOpen, setColOpen] = useState(true);
  const showCol = () => {
    setColOpen(true);
    catFocus.arm();
  };
  useEffect(() => {
    getSetting('vodHome').then((v) => {
      const on = v !== 'classic';
      setHome(on);
      if (on) setCat(HOME);
    }).catch(() => setHome(false));
  }, [extVersion]);
  const [items, setItems] = useState<VodItem[]>([]);
  const [cont, setCont] = useState<UserVod[]>([]);
  const [more, setMore] = useState(true);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [open, setOpen] = useState<VodItem | null>(null);
  // Foco de un solo uso: la categoría actual al entrar, y el póster que se abrió al volver de su ficha.
  const catFocus = useFirstFocus();
  const posterFocus = useFirstFocus();
  const [lastKey, setLastKey] = useState<string | null>(null);
  useEffect(() => {
    if (!open) posterFocus.arm();
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const [play, setPlay] = useState<VodPlayRequest | null>(null);
  // "¿Continuar o empezar desde el inicio?" (solo al dar OK a algo ya empezado).
  const [ask, setAsk] = useState<ResumeAsk | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const flashNote = (m: string) => {
    setNote(m);
    setTimeout(() => setNote((x) => (x === m ? null : x)), 4000);
  };
  /** Película ya empezada: preguntar antes de abrir. */
  const askMovie = (it: VodItem, position: number, duration: number) => {
    const at = resumeFrom(position, duration);
    if (at === null) return setOpen(it);
    setAsk({
      title: it.title,
      at,
      onResume: () => setPlay(movieRequest(it, null, at)),
      onStart: () => setPlay(movieRequest(it, null, null)),
      onDetail: () => setOpen(it),
    });
  };
  const [version, setVersion] = useState(0);
  // Control parental: al bloquear o escribir el PIN se recargan las categorías.
  const [lockV, setLockV] = useState(0);
  useEffect(() => onLocks(() => setLockV((v) => v + 1)), []);
  const [now, setNow] = useState(Date.now());
  const label = kind === 'movie' ? 'Películas' : 'Series';

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(t);
  }, []);

  // Categorías: Continuar viendo, Favoritos, Todas y, por cada lista, sus categorías.
  useEffect(() => {
    (async () => {
      const [all, list, cAll, off] = await Promise.all([vodSources(kind), listVodCategories(kind, null), continueWatching(kind, null, 40), vodHiddenSources(kind)]);
      // Listas con Películas/Series apagadas (Opciones de la lista) no aparecen en ningún lado.
      const srcs = all.filter((s) => !off.has(s.id));
      const c = cAll.filter((u) => !off.has(u.key.split(':')[0]!));
      setCont(c);
      const out: Entry[] = [
        ...(home ? [{ kind: 'cat' as const, id: HOME, name: 'Inicio', count: null }] : []),
        { kind: 'cat', id: CONT, name: 'Continuar viendo', count: c.length },
        { kind: 'cat', id: VOD_FAV, name: 'Favoritos', count: null },
        // Sin "Todas": cargar el catálogo completo de una vez usaba demasiada memoria en la TV.
      ];
      for (const s of srcs) {
        const mine = (await applyCats(s.id, kind, list.filter((x) => x.id.startsWith(`${s.id}:`)))).filter((x) => !x.hidden && !(locksActive() && isLocked('vodcat', x.id)));
        if (mine.length === 0) continue;
        out.push({ kind: 'header', name: s.name });
        for (const x of mine) out.push({ kind: 'cat', id: x.id, name: x.name, count: x.count ?? null });
      }
      setCats(out);
      // Listas Stalker: sus categorías se piden al portal (el catálogo no se descarga completo).
      for (const s of (await stalkerVodSources()).filter((x) => !off.has(x.id))) {
        const sc = (await applyCats(s.id, kind, await stalkerCategories(s.id, kind).catch(() => []))).filter((x) => !x.hidden && !(locksActive() && isLocked('vodcat', x.id)));
        if (sc.length === 0) continue;
        out.push({ kind: 'header', name: s.name });
        for (const x of sc) out.push({ kind: 'cat', id: x.id, name: x.name, count: null });
        setCats([...out]);
      }
      // Sin nada a medias (inicio clásico): se abre el primer grupo del proveedor.
      const first = out.find((e): e is Extract<Entry, { kind: 'cat' }> => e.kind === 'cat' && ![HOME, CONT, VOD_FAV].includes(e.id));
      if (c.length === 0) setCat((v) => (v === CONT || v === VOD_ALL ? first?.id ?? VOD_FAV : v));
    })().catch(() => setCats([]));
  }, [kind, extVersion, version, lockV, home]);

  // Carteles de la categoría elegida (de 120 en 120).
  const shown = useRef({ at: '', n: 0 });
  shown.current.n = items.length;
  useEffect(() => {
    if (cat === CONT || cat === HOME) return;
    let alive = true;
    // Si solo se actualizó la lista en segundo plano (misma categoría), NO se vacía: si se vaciara, la tarjeta
    // seleccionada desaparecería un instante y Android pasaría la selección a otra cosa.
    const same = shown.current.at === `${kind}|${cat}` && shown.current.n > 0;
    shown.current.at = `${kind}|${cat}`;
    const want = same ? Math.max(PAGE, Math.ceil(shown.current.n / PAGE) * PAGE) : PAGE;
    if (!same) {
      setItems([]);
      setMore(true);
      setPage(1);
    }
    if (same && isStalkerCat(cat)) return; // Stalker no cambia con una actualización de la lista
    if (isStalkerCat(cat)) {
      setLoading(true);
      setLoadErr(null);
      stalkerItems(cat, 1)
        .then((r) => {
          if (!alive) return;
          setItems(visibleVod(r.items));
          setMore(r.more);
        })
        .catch((e: unknown) => {
          if (!alive) return;
          setItems([]);
          setLoadErr(e instanceof Error ? e.message : String(e));
        })
        .finally(() => alive && setLoading(false));
    } else {
      Promise.all([listVodItems(kind, null, cat, want, 0), vodHiddenSources(kind)])
        .then(([r, off]) => {
          if (!alive) return;
          setItems(visibleVod(off.size ? r.filter((x) => !off.has(x.source_id)) : r));
          setMore(r.length === want);
          setPage(want / PAGE);
        })
        .catch(() => setItems([]));
    }
    return () => {
      alive = false;
    };
  }, [kind, cat, extVersion, version]);

  const loadMore = () => {
    if (!more || cat === CONT || loading) return;
    if (isStalkerCat(cat)) {
      // Stalker: siguientes páginas del portal (≈14 títulos cada una).
      setLoading(true);
      stalkerItems(cat, page + 1)
        .then((r) => {
          setItems((x) => [...x, ...visibleVod(r.items).filter((n) => !x.some((o) => o.key === n.key))]);
          setMore(r.more);
          setPage((p) => p + 1);
        })
        .catch(() => setMore(false))
        .finally(() => setLoading(false));
      return;
    }
    Promise.all([listVodItems(kind, null, cat, PAGE, items.length), vodHiddenSources(kind)])
      .then(([r, off]) => {
        setItems((x) => [...x, ...visibleVod(r).filter((n) => !off.has(n.source_id))]);
        setMore(r.length === PAGE);
      })
      .catch(() => setMore(false));
  };

  const openCont = async (u: UserVod) => {
    const it = await getVodItem(kind === 'movie' ? u.key : u.parent_key ?? u.key).catch(() => null);
    if (!it) return flashNote('Ya no está en el catálogo de la lista. Actualiza la lista o búscala.');
    // Control parental: lo bloqueado no se abre (tampoco desde la pantalla de inicio de la TV).
    if (visibleVod([it]).length === 0) return flashNote('Este título está bloqueado.');
    if (kind === 'movie' && !u.completed && u.position >= 30) return askMovie(it, u.position, u.duration);
    setOpen(it);
  };

  // Desde la fila "Continuar viendo" de la pantalla de inicio de la TV.
  useEffect(() => {
    if (!contKey) return;
    onContDone?.();
    void userVodFor([contKey]).then((m) => {
      const u = m.get(contKey);
      if (u) void openCont(u);
    }).catch(() => {});
  }, [contKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Atrás: cierra la ficha; en la cuadrícula, regresa a TV en vivo.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (play) return false; // lo maneja el reproductor
      if (ask) {
        setAsk(null);
        return true;
      }
      if (open) {
        setOpen(null);
        return true;
      }
      // Desde las categorías, Atrás regresa al inicio (si está encendido).
      if (home && cat !== HOME) {
        setCat(HOME);
        return true;
      }
      nav.go('live');
      return true;
    });
    return () => sub.remove();
  }, [open, play, ask, nav, home, cat]);

  const pickTimer = useMemo(() => ({ t: null as ReturnType<typeof setTimeout> | null }), []);
  const focusCat = (id: string) => {
    if (pickTimer.t) clearTimeout(pickTimer.t);
    pickTimer.t = setTimeout(() => setCat(id), 350);
  };

  const catName = (cats.find((c) => c.kind === 'cat' && c.id === cat) as { name: string } | undefined)?.name ?? '';
  const data: (VodItem | UserVod)[] = cat === CONT ? cont : items;

  const renderPoster = useCallback(
    ({ item, index }: { item: VodItem | UserVod; index: number }) => {
      const isCont = !('source_id' in item);
      const pct = 'duration' in item && item.duration > 0 && item.position > 0 ? Math.min(100, (item.position / item.duration) * 100) : 0;
      const title = (item.title ?? '') as string;
      const sub = isCont ? (item as UserVod).subtitle : null;
      return (
        <Pressable
          hasTVPreferredFocus={posterFocus.armed && !!lastKey && item.key === lastKey}
          onFocus={posterFocus.disarm}
          onPress={() => {
            setLastKey(item.key);
            if (isCont) return void openCont(item as UserVod);
            const it = item as VodItem;
            if (isStalkerItem(it)) void rememberStalkerItem(it);
            if (it.kind === 'movie' && !it.completed && it.position >= 30) return askMovie(it, it.position, it.duration);
            setOpen(it);
          }}
          style={({ focused }) => [{ width: posterW, marginBottom: 12 }, focused && { transform: [{ scale: 1.06 }] }]}>
          {({ focused }) => (
            <>
              <View style={[{ borderRadius: radius.sm, borderWidth: 2, borderColor: focused ? colors.accent : 'transparent' }]}>
                <Poster uri={item.poster} title={title} width={posterW - 4} tone={TONES[index % TONES.length]!} radiusPx={radius.sm - 2} />
                {pct > 0 && !(item as VodItem).completed ? (
                  <View style={styles.pbar}><View style={[styles.pfill, { width: `${pct}%` }]} /></View>
                ) : null}
              </View>
              <T kind="caption" weight={focused ? 'bold' : 'medium'} lines={1} color={focused ? colors.text : colors.textSecondary} style={{ marginTop: 4 }}>{title}</T>
              {sub ? <T kind="caption" lines={1} color={colors.textTertiary}>{sub}</T> : null}
            </>
          )}
        </Pressable>
      );
    },
    [posterW, kind, posterFocus.armed, lastKey], // eslint-disable-line react-hooks/exhaustive-deps
  );

  return (
    <View style={{ flex: 1 }}>
      <View style={[StyleSheet.absoluteFill, { padding: TV.pad, flexDirection: 'row', gap: TV.gap }, (open || play) && { display: 'none' }]}>
        <TvRail active={kind === 'movie' ? 'movies' : 'series'} nav={nav} />

        {cat === HOME && !colOpen ? (
          // Columna escondida: una orilla angosta que, al recibir la selección (←), la vuelve a abrir.
          <Pressable onFocus={showCol} onPress={showCol} style={({ focused }) => [styles.edge, focused && styles.focus]}>
            <T kind="title" weight="bold" color={colors.textTertiary}>›</T>
          </Pressable>
        ) : (
        <TrapV style={[styles.panel, { width: CAT_W }]}>
          <FlatList
            data={cats}
            keyExtractor={(e, i) => (e.kind === 'cat' ? e.id : `h${i}`)}
            renderItem={({ item: e }) =>
              e.kind === 'header' ? (
                <T kind="caption" weight="bold" color={colors.textTertiary} lines={1} style={{ marginTop: 10, marginBottom: 2, marginLeft: 10 }}>{e.name.toUpperCase()}</T>
              ) : (
                <Pressable hasTVPreferredFocus={catFocus.armed && e.id === cat} onFocus={() => { catFocus.disarm(); focusCat(e.id); }} onPress={() => setCat(e.id)}
                  style={({ focused }) => [styles.cRow, focused && styles.focus, !focused && cat === e.id && styles.on]}>
                  {({ focused }) => (
                    <>
                      <T kind="label" weight="semibold" lines={1} style={{ flex: 1 }} color={focused ? colors.onAccent : colors.text}>{e.name}</T>
                      {e.count !== null ? <T kind="caption" color={focused ? colors.onAccent : colors.textTertiary}>{e.count}</T> : null}
                    </>
                  )}
                </Pressable>
              )
            }
          />
        </TrapV>
        )}

        {cat === HOME ? (
          <View style={{ width: colOpen ? areaW : areaW + CAT_W - EDGE_W }}>
            <TvVodHome kind={kind} version={version + extVersion}
              onFocusIn={() => setColOpen(false)}
              onEdgeLeft={showCol}
              onOpen={(it) => { if (isStalkerItem(it)) void rememberStalkerItem(it); setOpen(it); }}
              onPlay={(it) => {
                if (it.kind !== 'movie') return setOpen(it);
                if (!it.completed && it.position >= 30) return askMovie(it, it.position, it.duration);
                setPlay(movieRequest(it, null, null));
              }}
              onCont={(u) => void openCont(u)} />
          </View>
        ) : (
        <View style={{ width: areaW }}>
          <View style={[styles.header, { height: TV.headerH }]}>
            <T kind="label" weight="semibold" color={colors.accent} lines={1} style={{ flex: 1 }}>{label}{catName ? ` · ${catName}` : ''}</T>
            <T kind="title" weight="semibold">{hhmm(now)}</T>
          </View>
          <TrapV>
          <FlatList
            key={`${cols}`}
            style={{ height: H - TV.pad * 2 - TV.headerH - TV.gap, marginTop: TV.gap }} // altura fija (con flex no se dibujaba)
            data={data}
            numColumns={cols}
            removeClippedSubviews={false} // si no, al subir la fila de arriba no estaba lista para la selección
            columnWrapperStyle={{ gap: 12 }}
            keyExtractor={(x) => x.key}
            renderItem={renderPoster}
            onEndReached={loadMore}
            onEndReachedThreshold={0.6}
            windowSize={5}
            initialNumToRender={18}
            ListEmptyComponent={
              <T kind="label" color={colors.textSecondary} style={{ padding: 12 }}>
                {loading ? 'Cargando del portal…' : loadErr ? `El portal no respondió: ${loadErr}` : cat === CONT ? `Aquí aparecen las ${kind === 'movie' ? 'películas' : 'series'} que dejes a medias.` : cats.length <= 3 ? `Todavía no hay ${label.toLowerCase()}. Las listas Xtream traen películas y series al actualizarlas.` : 'Esta categoría está vacía.'}
              </T>
            }
          />
          </TrapV>
        </View>
        )}
      </View>

      {open && !play && (open.kind === 'movie'
        ? <MovieDetail item={open} onPlay={setPlay} onChanged={() => setVersion((v) => v + 1)} />
        : <SeriesDetail item={open} onPlay={setPlay} onAsk={setAsk} onChanged={() => setVersion((v) => v + 1)} />)}
      {ask && !play && <ResumeDialog ask={ask} onClose={() => setAsk(null)} />}
      {note ? <View style={styles.note} pointerEvents="none"><T kind="label" weight="bold">{note}</T></View> : null}

      {play && <TvVodPlayer req={play} onClose={() => { setPlay(null); setVersion((v) => v + 1); }} />}
    </View>
  );
}

// ---------- ficha de película ----------
export function MovieDetail({ item, onPlay, onChanged }: { item: VodItem; onPlay: (r: VodPlayRequest) => void; onChanged: () => void }) {
  const [d, setD] = useState<VodMovieDetail | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [fav, setFav] = useState(item.favorite);
  const [u, setU] = useState<UserVod | null>(null);

  const [cut, setCut] = useState(''); // Jellyfin: cuál versión del título se ve
  const versions = d?.versions ?? [];
  const cutAt = Math.max(0, versions.findIndex((v) => v.id === cut));
  useEffect(() => {
    if (d?.versions) getVersion(item.source_item_id).then(setCut).catch(() => {});
  }, [d]); // eslint-disable-line react-hooks/exhaustive-deps

  const stk = stalkerInfo(item);
  useEffect(() => {
    if (stk) {
      // Stalker: la ficha viene con el catálogo; no hay que pedir nada más.
      setD({
        sourceItemId: item.source_item_id, title: item.title, poster: item.poster, categoryId: item.category_id, rating: item.rating, year: item.year,
        containerExtension: null, tmdbId: null, synopsis: stk.description, durationSec: stk.durationMin ? stk.durationMin * 60 : null,
        genres: [], cast: stk.actors ? stk.actors.split(/\s*,\s*/).filter(Boolean) : [], director: stk.director, backdrop: null,
      });
    } else movieDetail(item).then(setD).catch((e: unknown) => setErr(e instanceof Error ? e.message : String(e)));
    userVodFor([item.key]).then((m) => setU(m.get(item.key) ?? null)).catch(() => {});
  }, [item]); // eslint-disable-line react-hooks/exhaustive-deps

  const title = d?.title || item.title;
  const poster = d?.poster ?? item.poster;
  const durationSec = d?.durationSec ?? (u?.duration || null);
  const resume = u && !u.completed ? resumeFrom(u.position, u.duration) : null;
  const meta = [d?.year ?? item.year, humanDuration(durationSec), (d?.rating ?? item.rating) ? `★ ${d?.rating ?? item.rating}` : null, d?.genres.slice(0, 3).join(', ')]
    .filter(Boolean)
    .join('  ·  ');

  const start = (from: number | null) => onPlay(movieRequest(item, d, from, durationSec));

  return (
    <View style={[StyleSheet.absoluteFill, styles.detail]}>
      {/* Fondo: la imagen de la película (o su póster) difuminada. */}
      {d?.backdrop ?? poster ? <Image source={{ uri: (d?.backdrop ?? poster)! }} blurRadius={18} resizeMode="cover" style={[StyleSheet.absoluteFill, { opacity: 0.22 }]} /> : null}
      {d?.backdrop ? <Image source={{ uri: d.backdrop }} style={[StyleSheet.absoluteFill, { opacity: 0.18 }]} resizeMode="cover" /> : null}
      <Poster uri={poster} title={title} width={170} tone={TONES[0]!} radiusPx={radius.md} />
      <View style={{ flex: 1, gap: 8 }}>
        <T kind="display" weight="bold" lines={2}>{title}</T>
        {meta ? <T kind="label" color={colors.textSecondary}>{meta}</T> : null}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginVertical: 6 }}>
          {resume !== null ? (
            <>
              <Btn first label={`Continuar (${clock(resume)})`} onPress={() => start(resume)} primary />
              <Btn label="Desde el inicio" onPress={() => start(null)} />
            </>
          ) : (
            <Btn first label="Reproducir" onPress={() => start(null)} primary />
          )}
          <Btn label={fav ? '★ En Favoritos' : '☆ Favorito'} onPress={() => { void toggleVodFavorite({ key: item.key, kind: 'movie', title, poster }, !fav).then(onChanged); setFav(!fav); }} />
          {resume !== null ? <Btn label="Quitar de Continuar" onPress={() => { void forgetProgress([item.key]).then(onChanged); forgetWatchNext([item.key]); setU(null); }} /> : null}
          <Btn label={u?.completed ? '✓ Vista' : 'Marcar como vista'} onPress={() => {
            const on = !u?.completed;
            if (on) forgetWatchNext([item.key]);
            void traktHistory(on, [{ kind: 'movie', tmdb: item.tmdb ?? d?.tmdbId }]);
            void setWatched(item.key, 'movie', on, { title, poster }).then(() => userVodFor([item.key])).then((m) => { setU(m.get(item.key) ?? null); onChanged(); }).catch(() => {});
          }} />
          {versions.length > 1 ? (
            <Btn label={`Versión: ${versions[cutAt]!.label}`} onPress={() => { const v = versions[(cutAt + 1) % versions.length]!; setCut(v.id); void setVersion(item.source_item_id, v.id); }} />
          ) : null}
        </View>
        {d?.synopsis ? <T kind="body" color={colors.textSecondary} lines={7}>{d.synopsis}</T> : null}
        {d?.director ? <T kind="caption" color={colors.textTertiary} lines={1}>Dirección: {d.director}</T> : null}
        {d?.cast.length ? <T kind="caption" color={colors.textTertiary} lines={2}>Reparto: {d.cast.slice(0, 8).join(', ')}</T> : null}
        {err ? <T kind="caption" color={colors.warning}>No se pudo cargar la ficha completa: {err}</T> : null}
        <T kind="caption" color={colors.textTertiary} style={{ marginTop: 'auto' }}>Atrás = regresar</T>
      </View>
    </View>
  );
}

/** "Serie - S01E02 - Título" → "Título" (muchos proveedores repiten el nombre de la serie en cada episodio). */
function cleanEpisodeTitle(raw: string, series: string, n: number): string {
  let t = raw.trim();
  const low = t.toLowerCase();
  const s = series.trim().toLowerCase();
  if (s && low.startsWith(s)) t = t.slice(s.length);
  t = t.replace(/^[\s\-–—:|.]+/, '').replace(/^s\d{1,2}\s*e\d{1,4}\b/i, '').replace(/^[\s\-–—:|.]+/, '').trim();
  return t || `Episodio ${n}`;
}

// ---------- ficha de serie ----------
export function SeriesDetail({ item, onPlay, onAsk, onChanged }: { item: VodItem; onPlay: (r: VodPlayRequest) => void; onAsk?: (a: ResumeAsk) => void; onChanged: () => void }) {
  const [d, setD] = useState<SeriesDetail | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [fav, setFav] = useState(item.favorite);
  const [progress, setProgress] = useState<Map<string, UserVod>>(new Map());
  const [season, setSeason] = useState<number | null>(null);
  // Episodio con el foco: se muestra su resumen debajo de la sinopsis.
  const [focusEp, setFocusEp] = useState<Episode | null>(null);

  const stk = !!stalkerInfo(item);
  useEffect(() => {
    (stk ? stalkerSeriesDetail(item) : seriesDetail(item)).then(setD).catch((e: unknown) => setErr(e instanceof Error ? e.message : String(e)));
  }, [item]); // eslint-disable-line react-hooks/exhaustive-deps

  const episodes = useMemo(() => orderEpisodes(d?.episodes ?? []), [d]);
  const keyOf = (e: Episode) => episodeKey(item.source_id, e.sourceItemId);
  useEffect(() => {
    if (episodes.length) userVodFor(episodes.map(keyOf)).then(setProgress).catch(() => {});
  }, [episodes]); // eslint-disable-line react-hooks/exhaustive-deps

  const title = d?.summary.title || item.title;
  const poster = d?.summary.poster ?? item.poster;
  const seasons = useMemo(() => {
    const nums = [...new Set(episodes.map((e) => e.season))].sort((a, b) => a - b);
    return nums.map((n) => ({ number: n, name: d?.seasons.find((s) => s.number === n)?.name || `Temporada ${n}` }));
  }, [episodes, d]);
  const cont = useMemo(
    () => continueEpisode(episodes, (e) => {
      const p = progress.get(keyOf(e));
      return p && p.updated > 0 ? { position: p.position, duration: p.duration, completed: p.completed, updated: p.updated } : undefined;
    }),
    [episodes, progress], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const shown = season ?? cont?.episode.season ?? seasons[0]?.number ?? 1;
  const list = episodes.filter((e) => e.season === shown);
  const seasonSeen = list.length > 0 && list.every((e) => progress.get(keyOf(e))?.completed);
  const reloadProgress = () => userVodFor(episodes.map(keyOf)).then(setProgress).then(onChanged).catch(() => {});
  const epInfo = (e: Episode) => ({ title, parentKey: item.key, subtitle: `${episodeLabel(e)} · ${cleanEpisodeTitle(e.title || '', title, e.episode)}`, poster });
  /** Visto / no visto a mano (mantener OK en un episodio, o la temporada completa con su botón). */
  const markEps = (eps: Episode[], on: boolean) => {
    if (on) forgetWatchNext(eps.map(keyOf));
    void traktHistory(on, eps.map((e) => ({ kind: 'episode' as const, tmdb: item.tmdb ?? d?.summary.tmdbId, season: e.season, episode: e.episode })));
    void Promise.all(eps.map((e) => setWatched(keyOf(e), 'episode', on, epInfo(e)))).then(reloadProgress);
  };
  // Mantener OK en un episodio = marcarlo visto / no visto; OK corto = reproducir (como siempre).
  const holdEp = useRef<Episode | null>(null);
  const holdOk = useMemo(
    () => makeHold(
      () => {
        const e = holdEp.current;
        if (!e) return;
        setCapture('none'); // la pregunta "continuar o empezar" necesita OK de Android
        playEp(e);
      },
      () => {
        const e = holdEp.current;
        if (e) markEps([e], !progress.get(keyOf(e))?.completed);
      },
    ),
    [progress, episodes], // eslint-disable-line react-hooks/exhaustive-deps
  );
  useRemote((ev) => {
    if (holdEp.current) holdOk(ev);
  });
  useEffect(() => () => setCapture('none'), []);

  const playItem = (e: Episode): VodPlayItem => ({
    key: keyOf(e), kind: 'episode', sourceId: item.source_id,
    ...(stk ? stalkerEpisodeStream(item, e) : { streamId: e.sourceItemId, ext: e.containerExtension }),
    title,
    subtitle: `${episodeLabel(e)} · ${cleanEpisodeTitle(e.title || '', title, e.episode)}`, poster, parentKey: item.key, durationSec: e.durationSec,
    tmdb: item.tmdb ?? d?.summary.tmdbId ?? null, season: e.season, episode: e.episode,
  });
  const playEp = (e: Episode) => {
    const p = progress.get(keyOf(e));
    const go = (startAt: number | null) => onPlay({ queue: episodes.map(playItem), index: Math.max(0, episodes.indexOf(e)), startAt });
    // Episodio ya empezado: preguntar si sigue donde se quedó o empieza desde el inicio.
    const at = p && !p.completed && p.position >= 30 ? resumeFrom(p.position, p.duration) : null;
    if (at !== null && onAsk) {
      onAsk({ title: `${episodeLabel(e)} · ${cleanEpisodeTitle(e.title || '', title, e.episode)}`, at, onResume: () => go(at), onStart: () => go(null) });
      return;
    }
    go(p && !p.completed ? resumeFrom(p.position, p.duration) : null);
  };

  return (
    <View style={[StyleSheet.absoluteFill, styles.detail]}>
      {poster ? <Image source={{ uri: poster }} blurRadius={18} resizeMode="cover" style={[StyleSheet.absoluteFill, { opacity: 0.22 }]} /> : null}
      <View style={{ width: 170, gap: 10 }}>
        <Poster uri={poster} title={title} width={170} tone={TONES[1]!} radiusPx={radius.md} />
      </View>
      <View style={{ flex: 1, gap: 8 }}>
        <T kind="display" weight="bold" lines={2}>{title}</T>
        {d ? (
          <T kind="label" color={colors.textSecondary} lines={1}>
            {[d.summary.year, d.summary.genres.slice(0, 3).join(', ') || null, d.summary.rating ? `★ ${d.summary.rating}` : null, `${seasons.length} temporada${seasons.length === 1 ? '' : 's'} · ${episodes.length} episodios`].filter(Boolean).join('  ·  ')}
          </T>
        ) : null}
        <T kind="body" color={colors.textSecondary} lines={4}>
          {d?.summary.synopsis ?? (d ? 'Sin sinopsis.' : 'Cargando…')}
        </T>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginVertical: 4 }}>
          {cont ? <Btn first primary label={`${cont.resume ? 'Continuar' : 'Ver'} ${episodeLabel(cont.episode)}`} onPress={() => playEp(cont.episode)} /> : null}
          <Btn first={!cont} label={fav ? '★ En Favoritos' : '☆ Favorito'} onPress={() => { void toggleVodFavorite({ key: item.key, kind: 'series', title, poster }, !fav).then(onChanged); setFav(!fav); }} />
          {list.length ? <Btn label={seasonSeen ? '✓ Temporada vista' : 'Marcar temporada vista'} onPress={() => markEps(list, !seasonSeen)} /> : null}
          {cont ? (
            <Btn label="Quitar de Continuar" onPress={() => {
              forgetWatchNext(episodes.map(keyOf));
              void forgetSeriesProgress(item.key)
                .then(() => userVodFor(episodes.map(keyOf)).then(setProgress))
                .then(onChanged)
                .catch(() => {});
            }} />
          ) : null}
        </View>
        {seasons.length > 1 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }} style={{ flexGrow: 0 }}>
            {seasons.map((s) => (
              <Pressable key={s.number} onFocus={() => setSeason(s.number)} onPress={() => setSeason(s.number)}
                style={({ focused }) => [styles.chip, shown === s.number && styles.on, focused && styles.focus]}>
                {({ focused }) => <T kind="label" weight="semibold" color={focused ? colors.onAccent : shown === s.number ? colors.accent : colors.text}>{s.name}</T>}
              </Pressable>
            ))}
          </ScrollView>
        ) : null}
        <FlatList
          style={{ height: Math.max(140, Dimensions.get('window').height - 64 - 300) }}
          data={list}
          keyExtractor={(e) => e.sourceItemId}
          renderItem={({ item: e }) => {
            const p = progress.get(keyOf(e));
            const pct = p && p.duration > 0 ? Math.min(100, (p.position / p.duration) * 100) : 0;
            return (
              <Pressable onPress={() => playEp(e)}
                onFocus={() => { setFocusEp(e); holdEp.current = e; setCapture('select'); }}
                onBlur={() => { if (holdEp.current === e) { holdEp.current = null; setCapture('none'); } }}
                style={({ focused }) => [styles.epRow, focused && styles.focus]}>
                {({ focused }) => (
                  <>
                    <T kind="label" weight="bold" color={focused ? colors.onAccent : colors.textSecondary} style={{ width: 70 }}>{episodeLabel(e)}</T>
                    <View style={{ flex: 1 }}>
                      <T kind="label" weight="semibold" lines={1} color={focused ? colors.onAccent : colors.text}>{cleanEpisodeTitle(e.title || '', title, e.episode)}</T>
                      {pct > 0 ? <View style={[styles.pbar, { position: 'relative', marginTop: 4, left: 0, right: 0 }]}><View style={[styles.pfill, { width: `${p?.completed ? 100 : pct}%` }]} /></View> : null}
                    </View>
                    <T kind="caption" color={focused ? colors.onAccent : colors.textTertiary}>{p?.completed ? 'Visto' : humanDuration(e.durationSec) ?? ''}</T>
                  </>
                )}
              </Pressable>
            );
          }}
          ListEmptyComponent={<T kind="label" color={colors.textSecondary}>{err ? `No se pudo cargar la serie: ${err}` : d ? 'Esta temporada no tiene episodios.' : 'Cargando episodios…'}</T>}
        />
        {focusEp?.synopsis ? <T kind="caption" color={colors.textSecondary} lines={2}>{episodeLabel(focusEp)} · {focusEp.synopsis}</T> : null}
        <T kind="caption" color={colors.textTertiary}>Mantén OK en un episodio para marcarlo visto o no visto.</T>
      </View>
    </View>
  );
}

export interface ResumeAsk {
  title: string;
  at: number;
  onResume: () => void;
  onStart: () => void;
  onDetail?: () => void;
}

/** Petición de reproducción de una película (la ficha `d` es opcional: sin ella se usa lo del catálogo). */
export function movieRequest(item: VodItem, d: VodMovieDetail | null, from: number | null, durationSec?: number | null): VodPlayRequest {
  const stk = stalkerInfo(item);
  const dur = durationSec ?? d?.durationSec ?? null;
  return {
    queue: [{
      key: item.key, kind: 'movie', sourceId: item.source_id,
      ...(stk ? stalkerMovieStream(item) : { streamId: item.source_item_id, ext: d?.containerExtension ?? item.ext }),
      title: d?.title || item.title, subtitle: [d?.year ?? item.year, humanDuration(dur)].filter(Boolean).join(' · ') || null,
      poster: d?.poster ?? item.poster, durationSec: dur, tmdb: item.tmdb ?? d?.tmdbId ?? null,
    }],
    index: 0,
    startAt: from,
  };
}

function ResumeDialog({ ask, onClose }: { ask: ResumeAsk; onClose: () => void }) {
  const run = (f: () => void) => () => {
    onClose();
    f();
  };
  return (
    <View style={[StyleSheet.absoluteFill, styles.askBack]}>
      <FocusTrap style={styles.ask}>
        <T kind="caption" weight="bold" color={colors.textSecondary}>YA LO EMPEZASTE</T>
        <T kind="title" weight="bold" lines={2}>{ask.title}</T>
        <View style={{ gap: 8, marginTop: 10 }}>
          <Btn first primary label={`Continuar desde ${clock(ask.at)}`} onPress={run(ask.onResume)} />
          <Btn label="Empezar desde el inicio" onPress={run(ask.onStart)} />
          {ask.onDetail ? <Btn label="Ver ficha" onPress={run(ask.onDetail)} /> : null}
        </View>
      </FocusTrap>
    </View>
  );
}

function Btn({ label, onPress, primary, first }: { label: string; onPress: () => void; primary?: boolean; first?: boolean }) {
  return (
    <Pressable hasTVPreferredFocus={first} onPress={onPress} style={({ focused }) => [styles.btn, primary && styles.on, focused && styles.focus]}>
      {({ focused }) => <T kind="label" weight="bold" color={focused ? colors.onAccent : primary ? colors.accent : colors.text}>{label}</T>}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  panel: { backgroundColor: colors.panel, borderRadius: radius.md, padding: 4 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  cRow: { minHeight: 32, borderRadius: radius.sm, paddingHorizontal: 10, paddingVertical: 4, flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 1 },
  focus: { backgroundColor: colors.accent },
  on: { backgroundColor: colors.raised },
  pbar: { position: 'absolute', left: 6, right: 6, bottom: 6, height: 4, borderRadius: 2, backgroundColor: '#00000088', overflow: 'hidden' },
  pfill: { height: 4, backgroundColor: colors.accent },
  edge: { width: EDGE_W, borderRadius: radius.md, backgroundColor: colors.panel, alignItems: 'center', justifyContent: 'center' },
  detail: { padding: 32, flexDirection: 'row', gap: 24, backgroundColor: colors.bg },
  askBack: { backgroundColor: '#000000A6', alignItems: 'center', justifyContent: 'center' },
  ask: { width: 440, padding: 22, borderRadius: radius.xl, backgroundColor: colors.panel, gap: 4 },
  note: { position: 'absolute', top: 20, alignSelf: 'center', paddingHorizontal: 16, paddingVertical: 10, borderRadius: radius.lg, backgroundColor: colors.overlayPanel },
  btn: { height: 36, paddingHorizontal: 16, borderRadius: radius.pill, backgroundColor: colors.panel, justifyContent: 'center' },
  chip: { height: 32, paddingHorizontal: 14, borderRadius: radius.pill, backgroundColor: colors.panel, justifyContent: 'center' },
  epRow: { minHeight: 44, borderRadius: radius.sm, paddingHorizontal: 10, paddingVertical: 6, flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 2 },
});
