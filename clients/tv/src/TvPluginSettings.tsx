// T-Max TV: Ajustes → Plugins. Agregar un plugin escribiendo la dirección de su manifiesto (o desde el celular, en
// "Configurar desde el celular" → Plugin), encenderlo, apagarlo o quitarlo. En T-MaxPro solo se ven.
import type { PluginManifest } from '@tmax/core';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';

import { IS_PRO } from '@shared/edition';
import { installPlugin, listPlugins, onPluginsChanged, previewPlugin, removePlugin, setPluginEnabled, updatePlugins, type PluginInfo } from '@shared/data/plugins';
import { pluginErrorText } from '@shared/plugins/runtime';
import { colors, font, radius } from '@shared/theme';
import { T } from '@shared/ui/kit';

function Opt({ label, on, onPress }: { label: string; on?: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ focused }) => [styles.opt, on && styles.optOn, focused && styles.optFocus]}>
      {({ focused }) => <T weight="bold" color={focused ? colors.onAccent : on ? colors.accent : colors.text}>{label}</T>}
    </Pressable>
  );
}

export default function TvPluginSettings() {
  const [list, setList] = useState<PluginInfo[]>([]);
  const [url, setUrl] = useState('');
  const [preview, setPreview] = useState<PluginManifest | null>(null);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [confirmDel, setConfirmDel] = useState<string | null>(null);

  useEffect(() => {
    const load = () => void listPlugins().then(setList).catch(() => {});
    load();
    return onPluginsChanged(load);
  }, []);

  const check = () => {
    setMsg({ text: 'Revisando…' });
    setPreview(null);
    previewPlugin(url).then((m) => { setPreview(m); setMsg(null); }).catch((e) => setMsg({ text: pluginErrorText(e), bad: true }));
  };
  const install = () => {
    if (!preview) return;
    setMsg({ text: 'Instalando…' });
    installPlugin(preview.manifestUrl, { manifest: preview })
      .then((p) => { setMsg({ text: `Listo: ${p.manifest.name}. Ya está la pestaña Plugins en la barra.` }); setPreview(null); setUrl(''); })
      .catch((e) => setMsg({ text: pluginErrorText(e), bad: true }));
  };

  return (
    <View style={styles.card}>
      <T color={colors.textSecondary}>
        {IS_PRO
          ? 'Estos plugins vienen integrados en esta app.'
          : 'Un plugin agrega contenido en la pestaña "Plugins". Escribe la dirección de su manifiesto, o mándala desde el celular ("Configurar desde el celular" → Plugin).'}
      </T>
      {!IS_PRO && (
        <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
          <TextInput value={url} onChangeText={(v) => { setUrl(v); setPreview(null); }} onSubmitEditing={check}
            placeholder="https://…/manifest.json" placeholderTextColor={colors.textTertiary} autoCapitalize="none" autoCorrect={false}
            keyboardType="url" style={styles.input} />
          <Opt label="Revisar" onPress={check} />
        </View>
      )}
      {preview && (
        <View style={styles.opts}>
          <T weight="bold">{preview.name} {preview.version}</T>
          {preview.description ? <T kind="caption" color={colors.textSecondary}>{preview.description}</T> : null}
          <T kind="caption" color={colors.textSecondary}>Solo podrá conectarse a: {preview.hosts.join(', ')}</T>
          <View style={styles.rowWrap}>
            <Opt label="Instalar" on onPress={install} />
            <Opt label="Cancelar" onPress={() => setPreview(null)} />
          </View>
        </View>
      )}
      {msg && <T color={msg.bad ? colors.danger : colors.textSecondary}>{msg.text}</T>}
      {!IS_PRO && <T kind="caption" color={colors.textTertiary}>Instala solo plugins de quien confíes: no ven tus listas ni contraseñas y solo se conectan a los sitios que declaran.</T>}

      {list.map((p) => (
        <View key={p.id} style={styles.src}>
          <View style={{ flex: 1, gap: 2 }}>
            <T weight="bold" color={p.enabled ? colors.text : colors.textSecondary}>{p.manifest.name} <T kind="caption" color={colors.textSecondary}>{p.manifest.version}{p.enabled ? '' : ' · apagado'}</T></T>
            <T kind="caption" color={colors.textTertiary} lines={1}>Se conecta a: {p.manifest.hosts.join(', ')}</T>
          </View>
          {!IS_PRO && !p.pro && (
            confirmDel === p.id ? (
              <>
                <Opt label="Sí, quitar" onPress={() => { setConfirmDel(null); void removePlugin(p.id); }} />
                <Opt label="No" onPress={() => setConfirmDel(null)} />
              </>
            ) : (
              <>
                <Opt label={p.enabled ? 'Apagar' : 'Encender'} onPress={() => void setPluginEnabled(p.id, !p.enabled)} />
                <Opt label="Quitar" onPress={() => setConfirmDel(p.id)} />
              </>
            )
          )}
        </View>
      ))}
      {list.length > 0 && !IS_PRO && (
        <View style={styles.rowWrap}>
          <Opt label="Buscar actualizaciones" onPress={() => {
            setMsg({ text: 'Buscando…' });
            void updatePlugins(true).then((d) => setMsg({ text: d.length ? `Actualizados: ${d.join(', ')}.` : 'Todos los plugins están al día.' }));
          }} />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.panel, borderRadius: radius.xl, padding: 20, gap: 8 },
  rowWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  opt: { height: 42, paddingHorizontal: 18, borderRadius: radius.pill, backgroundColor: colors.raised, justifyContent: 'center' },
  optOn: { backgroundColor: colors.accentSoft },
  optFocus: { backgroundColor: colors.accent, transform: [{ scale: 1.05 }] },
  opts: { gap: 8, padding: 14, borderRadius: radius.lg, backgroundColor: colors.raised },
  input: { flex: 1, height: 40, borderRadius: radius.md, backgroundColor: colors.raised, color: colors.text, paddingHorizontal: 14, fontFamily: font.medium, fontSize: 14 },
  src: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, borderTopWidth: 1, borderTopColor: colors.hover },
});
