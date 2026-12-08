// Inicio de Películas o Series (iPhone/iPad/Android): filas como en T-Max TV.
// Top 10 de la semana que SÍ está en tu lista, Recomendadas para ti (calculado en el equipo), Mi lista,
// Agregadas recientemente, Mejor calificadas y filas por plataforma y por género (TMDB o Cinemeta).
// Solo se piden listas públicas a TMDB/Cinemeta; nunca se manda qué ves (ver docs/security-privacy.md).
import { memo, useEffect, useState } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';

import { catalogRefs, getMetaPrefs, homeRowItems, homeRows, matchTrending, trending, type CatalogRef } from '../data/meta';
import { visibleVod } from '../data/parental';
import { VOD_FAV, getVodItems, listVodItems, localRecommendations, vodRow, type VodItem } from '../data/vod';
import type { VodKind } from '../data/vod-mapping';
import { colors, radius } from '../theme';
import Pressable from '../ui/Press';
import Poster, { TONES } from '../ui/Poster';
import { T } from '../ui/kit';

type RowDef = { id: string; title: string; type: 'top' | 'recs' | 'fav' | 'recent' | 'best' | 'meta' };

/** Títulos del catálogo para cruzar (uno por tipo y versión de datos; lo comparten todas las filas). */
let refsCache: { k: string; p: Promise<CatalogRef[]> } | null = null;
function refsFor(kind: VodKind, version: number): Promise<CatalogRef[]> {
  const k = `${kind}:${version}`;
  if (refsCache?.k !== k) refsCache = { k, p: catalogRefs(kind).catch(() => []) };
  return refsCache.p;
}

const FIXED: RowDef[] = [
  { id: 'top', title: 'Top 10 de la semana en tu lista', type: 'top' },
  { id: 'recs', title: 'Recomendadas para ti', type: 'recs' },
  { id: 'fav', title: 'Mi lista', type: 'fav' },
  { id: 'recent', title: 'Agregadas recientemente', type: 'recent' },
  { id: 'best', title: 'Mejor calificadas', type: 'best' },
];

export default function VodHome({ kind, version, refresh, phone, header, onOpen }: {
  kind: VodKind;
  /** Cambia al actualizar una fuente (se vuelve a cruzar el catálogo). */
  version: number;
  /** Cambia al volver de una ficha o del reproductor (favoritos, avance): las filas se vuelven a leer. */
  refresh: number;
  phone: boolean;
  /** Lo de arriba (Continuar viendo y categorías). */
  header: React.ReactElement;
  onOpen: (it: VodItem) => void;
}) {
  const [metaRows, setMetaRows] = useState<RowDef[]>([]);
  const [credit, setCredit] = useState(false);
  useEffect(() => {
    let alive = true;
    void homeRows(kind).then((r) => alive && setMetaRows(r.map((x) => ({ id: x.id, title: x.title, type: 'meta' as const })))).catch(() => {});
    void getMetaPrefs().then((p) => alive && setCredit(p.source === 'tmdb')).catch(() => {});
    return () => {
      alive = false;
    };
  }, [kind, version]);

  return (
    <FlatList
      data={[...FIXED, ...metaRows]}
      keyExtractor={(r) => r.id}
      ListHeaderComponent={header}
      contentContainerStyle={{ paddingBottom: 24 }}
      initialNumToRender={4}
      windowSize={5}
      renderItem={({ item }) => <HomeRow def={item} kind={kind} version={version} refresh={refresh} phone={phone} onOpen={onOpen} />}
      ListFooterComponent={
        credit ? (
          <T kind="caption" color={colors.textTertiary} style={{ marginTop: 8, marginLeft: 4 }}>
            This product uses the TMDB API but is not endorsed or certified by TMDB.
          </T>
        ) : null
      }
    />
  );
}

/** Una fila: carga sus títulos al dibujarse (la lista solo dibuja las cercanas a la vista). */
const HomeRow = memo(function HomeRow({ def, kind, version, refresh, phone, onOpen }: { def: RowDef; kind: VodKind; version: number; refresh: number; phone: boolean; onOpen: (it: VodItem) => void }) {
  const [items, setItems] = useState<VodItem[] | null>(null);
  useEffect(() => {
    let alive = true;
    (async () => {
      let out: VodItem[] = [];
      try {
        if (def.type === 'fav') out = await listVodItems(kind, null, VOD_FAV, 20, 0);
        else if (def.type === 'recent' || def.type === 'best') out = await vodRow(kind, def.type === 'recent' ? 'added' : 'rating', 20);
        else if (def.type === 'recs') out = await localRecommendations(kind, 20);
        else {
          // Top 10 o plataforma/género: lo popular de ahí que SÍ está en tu lista.
          const [metas, refs] = await Promise.all([def.type === 'top' ? trending(kind) : homeRowItems(kind, def.id), refsFor(kind, version)]);
          out = await getVodItems(matchTrending(metas, refs, def.type === 'top' ? 10 : 20).map((x) => x[0]));
        }
      } catch {
        out = [];
      }
      if (alive) setItems(visibleVod(out));
    })();
    return () => {
      alive = false;
    };
  }, [def.id, kind, version, refresh]); // eslint-disable-line react-hooks/exhaustive-deps

  // Filas vacías no ocupan lugar; plataformas y géneros con muy pocos títulos en tu lista tampoco salen.
  if (items && (items.length === 0 || (def.type === 'meta' && items.length < 3))) return null;
  const w = phone ? 104 : 136;
  const top = def.type === 'top';
  return (
    <View style={{ gap: 8, marginBottom: 18 }}>
      <T kind="label" weight="semibold" color={colors.textSecondary} style={styles.label}>{def.title.toUpperCase()}</T>
      {items === null ? (
        <View style={{ height: w * 1.5 + 22 }}><T kind="caption" color={colors.textTertiary} style={{ marginLeft: 4 }}>Cargando…</T></View>
      ) : (
        <FlatList
          horizontal
          data={items}
          keyExtractor={(it) => it.key}
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: 12, paddingHorizontal: 4 }}
          initialNumToRender={6}
          renderItem={({ item, index }) => (
            <Pressable onPress={() => onOpen(item)} accessibilityLabel={top ? `${index + 1}. ${item.title}` : item.title}
              style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'flex-end', opacity: pressed ? 0.75 : 1 }]}>
              {/* Top 10: el número grande asoma a la izquierda del póster. */}
              {top ? <T weight="bold" style={[styles.rank, { fontSize: phone ? 64 : 84, lineHeight: phone ? 70 : 92 }, index >= 9 && { letterSpacing: -4 }]}>{index + 1}</T> : null}
              <View style={{ width: w, gap: 4 }}>
                <Poster uri={item.poster} title={item.title} width={w} tone={TONES[index % TONES.length]!} />
                <T kind="caption" weight="semibold" lines={1}>{item.title}</T>
              </View>
            </Pressable>
          )}
        />
      )}
    </View>
  );
});

const styles = StyleSheet.create({
  label: { marginLeft: 4, letterSpacing: 0.6 },
  rank: { color: colors.text, opacity: 0.85, marginRight: -6, marginBottom: 18, borderRadius: radius.sm },
});
