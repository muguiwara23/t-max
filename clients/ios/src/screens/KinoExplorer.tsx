import { isNewerVersion, parsePluginManifest, type PluginManifest } from '@tmax/core';
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { useEffect, useState, type ReactNode } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';

import { getSetting, setSetting } from '../data/db';
import { installPlugin, previewPlugin, type PluginInfo } from '../data/plugins';
import { fetchHttp } from '../platform/http';
import { indexMatches, indexUrl, parseIndex, type IndexRow, type IndexSnapshot } from '../plugins/kino-index';
import { repoOf } from '../plugins/protocol';
import { colors, font, radius } from '../theme';
import { Button, Chip, T } from '../ui/kit';

const CACHE = 'kinoIndex.v1';
const PAGE = 8;

export default function KinoExplorer({ list, close, access, remove }: {
  list: PluginInfo[]; close: () => void; access: (m: PluginManifest) => ReactNode; remove: (p: PluginInfo) => void;
}) {
  const [data, setData] = useState<IndexSnapshot | null>(null);
  const [url, setUrl] = useState('');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('Todos');
  const [category, setCategory] = useState('Todas');
  const [page, setPage] = useState(0);
  const [source, setSource] = useState(true);
  const [busy, setBusy] = useState('cache');
  const [message, setMessage] = useState('');
  const [preview, setPreview] = useState<PluginManifest | null>(null);

  useEffect(() => {
    let live = true;
    getSetting(CACHE).then(raw => {
      if (!live || !raw) return;
      const saved = JSON.parse(raw) as IndexSnapshot;
      if (!Array.isArray(saved.rows) || !saved.rows.every(r => r && typeof r.repo === 'string' &&
          typeof r.url === 'string' && typeof r.name === 'string' && Array.isArray(r.dependencies))) throw Error();
      setData(saved);
      setUrl(saved.source || '');
      setSource(false);
    }).catch(() => { if (live) setMessage('Vuelve a importar el índice.'); }).finally(() => { if (live) setBusy(''); });
    return () => { live = false; };
  }, []);

  const reset = () => { setPage(0); setMessage(''); setPreview(null); };
  const load = async (local: boolean) => {
    setBusy(local ? 'file' : 'url');
    reset();
    try {
      let text: string;
      const address = local ? '' : indexUrl(url.trim());
      if (local) {
        const picked = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true, multiple: false });
        if (picked.canceled || !picked.assets?.[0]) return;
        const asset = picked.assets[0];
        if ((asset.size ?? 0) > 6000000) throw Error('El archivo supera 6 MB.');
        text = asset.file?.text ? await asset.file.text() : await new File(asset.uri).text();
      } else {
        const res = await fetchHttp.get({ url: address, timeoutMs: 20000 });
        if (res.status !== 200) throw Error('No se pudo leer el índice. HTTP ' + res.status);
        text = await res.text();
      }
      const snapshot = parseIndex(text, address, data, parsePluginManifest);
      await setSetting(CACHE, JSON.stringify(snapshot));
      setData(snapshot);
      setUrl(address);
      setQuery('');
      setFilter('Todos');
      setCategory('Todas');
      setSource(false);
      if (snapshot.skipped) setMessage(snapshot.skipped + ' entradas duplicadas o inválidas omitidas.');
    } catch (e) { setMessage(e instanceof Error ? e.message : 'No se pudo leer el índice.'); }
    finally { setBusy(''); }
  };

  const review = async (row: IndexRow) => {
    setBusy(row.url);
    setMessage('');
    try {
      const m = await previewPlugin(indexUrl(row.url));
      if (m.engine !== 'kino' || m.id !== row.id || repoOf(m.manifestUrl) !== row.repo.toLowerCase() ||
          repoOf(m.entryUrl) !== row.repo.toLowerCase()) throw Error('Cambió el identificador o el código apunta a otro repositorio.');
      if (list.some(p => p.id === m.id && p.manifest.manifestUrl !== m.manifestUrl)) throw Error('Este identificador pertenece a otra instalación.');
      setPreview(m);
    } catch (e) { setMessage(e instanceof Error ? e.message : 'No se pudo revisar el plugin.'); }
    finally { setBusy(''); }
  };

  const install = async (m: PluginManifest) => {
    setBusy('install');
    try {
      await installPlugin(m.manifestUrl, { manifest: m });
      setMessage(m.name + ' instalado. Sus opciones están en Ajustes → Plugins.');
      setPreview(null);
    } catch (e) { setMessage(e instanceof Error ? e.message : 'Falló la instalación.'); }
    finally { setBusy(''); }
  };

  const installed = new Map(list.map(p => [p.id, p]));
  const rows = data?.rows ?? [];
  const filtered = rows.filter(r => {
    const p = installed.get(r.id);
    const same = p?.manifest.manifestUrl === r.url;
    return (category === 'Todas' || r.category === category) && indexMatches(r, query) &&
      (filter === 'Todos' || (filter === 'Instalados' && same) || (filter === 'Por revisar' && !same && !r.unavailable && !p) ||
        (filter === 'Actualizaciones' && same && p && isNewerVersion(p.manifest.version, r.version)) ||
        (filter === 'No admitidos' && !!r.unavailable));
  });
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE));
  const current = Math.min(page, pages - 1);
  const pager = <View style={styles.row}>
    <Button compact label="‹ Anterior" disabled={!current || !!busy} onPress={() => setPage(current - 1)} />
    <T kind="caption">{current + 1} / {pages}</T>
    <Button compact label="Siguiente ›" disabled={current + 1 >= pages || !!busy} onPress={() => setPage(current + 1)} />
  </View>;

  return <View style={{ gap: 12 }}>
    <View style={styles.row}>
      <Button compact label="‹ Mis plugins" disabled={!!busy} onPress={close} />
      <T kind="title" weight="bold">Explorar Kino</T>
      {data && !preview && <Button compact label={source ? 'Ocultar origen' : 'Actualizar índice'} onPress={() => setSource(!source)} />}
    </View>
    {!!message && <T color={colors.textSecondary}>{message}</T>}
    {preview ? <View style={styles.card}>
      <T weight="bold">{preview.name} · {preview.version}</T>
      <T kind="caption">{repoOf(preview.manifestUrl)}</T>
      <T>{preview.description}</T>
      {access(preview)}
      <T kind="caption">Se descargará código de este repositorio. Instala solo si confías en su autor.</T>
      <View style={styles.row}>
        <Button variant="primary" label={installed.has(preview.id) ? 'Actualizar' : 'Instalar'} busy={!!busy} onPress={() => void install(preview)} />
        <Button label="Cancelar" disabled={!!busy} onPress={reset} />
      </View>
    </View> : <>
      {source && <View style={styles.card}>
        <T weight="bold">Directorio de plugins</T>
        <T color={colors.textSecondary}>Elige kino-index.json o pega una dirección raw de GitHub. El índice se guarda en este dispositivo. No se instala nada al importarlo.</T>
        <Button label="Importar archivo JSON" disabled={!!busy} busy={busy === 'file'} onPress={() => void load(true)} />
        <TextInput style={styles.input} value={url} onChangeText={setUrl} placeholder="URL del índice (opcional)" autoCorrect={false}
          autoCapitalize="none" placeholderTextColor={colors.textTertiary} />
        <Button label="Descargar y guardar índice" busy={busy === 'url'} disabled={!url.trim() || !!busy} onPress={() => void load(false)} />
      </View>}
      {data && <>
        <T kind="caption" color={colors.textSecondary}>{rows.length} entradas · {rows.filter(r => !r.unavailable).length} pasan la revisión inicial · {new Date(data.imported).toLocaleDateString()}</T>
        <T kind="caption" color={colors.textSecondary}>Novedades primero. Si faltan fechas, los cambios se detectan al volver a importar. La revisión inicial no garantiza la reproducción.</T>
        <TextInput style={styles.input} placeholder="Buscar por nombre, autor o repositorio" placeholderTextColor={colors.textTertiary}
          autoCorrect={false} value={query} onChangeText={v => { reset(); setQuery(v); }} />
        <View style={styles.row}>{['Todos', 'Por revisar', 'Instalados', 'Actualizaciones', 'No admitidos'].map(f =>
          <Chip key={f} label={f} active={filter === f} onPress={() => { reset(); setFilter(f); }} />)}</View>
        <View style={styles.row}>{['Todas', ...new Set(rows.map(r => r.category))].map(c =>
          <Chip key={c} label={c} active={category === c} onPress={() => { reset(); setCategory(c); }} />)}</View>
        <T kind="caption">{filtered.length} resultados</T>
        {pages > 1 && pager}
        {filtered.slice(current * PAGE, (current + 1) * PAGE).map(r => {
          const p = installed.get(r.id);
          const conflict = p && p.manifest.manifestUrl !== r.url;
          const update = p && !conflict && isNewerVersion(p.manifest.version, r.version);
          return <View style={styles.card} key={r.url}>
            <View style={styles.row}>
              <T weight="bold">{r.name}</T>
              <T kind="caption" color={colors.textSecondary}>v{r.version || '?'} · API {r.api} · {r.category}</T>
              {!!r.changed && <T kind="caption" color={colors.accent}>{r.event} · {new Date(r.changed).toLocaleDateString()}</T>}
            </View>
            <T kind="caption" color={colors.textSecondary}>{r.repo}</T>
            {!!r.description && <T lines={2}>{r.description}</T>}
            {!!r.unavailable && <T kind="caption" color={colors.danger}>{r.unavailable}</T>}
            {conflict ? <T color={colors.danger}>Otro repositorio ya usa este identificador.</T> : <View style={styles.row}>
              {p && <T kind="caption" color={colors.accent}>{p.enabled ? 'Instalado' : 'Desactivado'} · {p.manifest.version}</T>}
              {!r.unavailable && (!p || update) && <Button compact variant="primary" label={update ? 'Revisar actualización' : 'Revisar permisos'}
                busy={busy === r.url} disabled={!!busy} onPress={() => void review(r)} />}
              {p && !p.pro && <Button compact variant="danger" label="Quitar" disabled={!!busy} onPress={() => remove(p)} />}
            </View>}
            {r.dependencies.map(repo => {
              const target = list.find(x => repoOf(x.manifest.manifestUrl) === repo.toLowerCase());
              return <View key={repo} style={styles.row}>
                <T kind="caption" color={colors.textSecondary}>{repo} · {target ? target.enabled ? 'Activo' : 'Desactivado' : 'Sin instalar'}</T>
                {!target && <Button compact label="Buscar dependencia" onPress={() => { reset(); setFilter('Todos'); setCategory('Todas'); setQuery(repo); }} />}
              </View>;
            })}
          </View>;
        })}
        {pages > 1 && pager}
      </>}
    </>}
  </View>;
}

const styles = StyleSheet.create({
  card: { gap: 9, backgroundColor: colors.raised, padding: 14, borderRadius: radius.md },
  row: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  input: { height: 46, borderRadius: 12, backgroundColor: colors.hover, color: colors.text, paddingHorizontal: 14, fontFamily: font.medium, fontSize: 15 },
});
