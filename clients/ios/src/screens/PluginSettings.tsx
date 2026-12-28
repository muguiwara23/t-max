// Ajustes → Plugins: agregar un plugin con la dirección de su manifiesto, encenderlo/apagarlo, sus opciones,
// buscar versión nueva y quitarlo. En T-MaxPro los plugins vienen integrados y aquí solo se ven.
import type { PluginManifest } from '@tmax/core';
import { useEffect, useState } from 'react';
import { Alert, Image, Keyboard, StyleSheet, TextInput, View } from 'react-native';

import { IS_PRO } from '../edition';
import { installPlugin, listPlugins, movePlugin, onPluginsChanged, previewPlugin, removePlugin, setPluginEnabled, setPluginSettings, updatePlugins, type PluginInfo } from '../data/plugins';
import { pluginErrorText } from '../plugins/runtime';
import { colors, font, radius } from '../theme';
import { Button, Switch, T } from '../ui/kit';
import Pressable from '../ui/Press';
import Icon from '../ui/Icon';
import { useIsPhone } from '../ui/layout';

export default function PluginSettings() {
  const phone = useIsPhone();
  const [expanded, setExpanded] = useState<string | null>(null);
  const [list, setList] = useState<PluginInfo[]>([]);
  const [url, setUrl] = useState('');
  const [preview, setPreview] = useState<PluginManifest | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);

  useEffect(() => {
    const load = () => void listPlugins().then(setList).catch(() => {});
    load();
    return onPluginsChanged(load);
  }, []);

  const check = async () => {
    Keyboard.dismiss();
    setMsg(null);
    setPreview(null);
    setBusy('check');
    try {
      setPreview(await previewPlugin(url));
    } catch (e) {
      setMsg({ text: pluginErrorText(e), bad: true });
    } finally {
      setBusy(null);
    }
  };

  const install = async () => {
    if (!preview) return;
    setBusy('install');
    try {
      const p = await installPlugin(preview.manifestUrl, { manifest: preview });
      setMsg({ text: `Listo: ${p.manifest.name} ${p.manifest.version}. Ya aparece la pestaña Plugins.` });
      setPreview(null);
      setUrl('');
    } catch (e) {
      setMsg({ text: pluginErrorText(e), bad: true });
    } finally {
      setBusy(null);
    }
  };

  const remove = (p: PluginInfo) => {
    Alert.alert(`¿Quitar ${p.manifest.name}?`, 'También se borra su avance de "Continuar viendo".', [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Quitar', style: 'destructive', onPress: () => void removePlugin(p.id).then(() => setMsg({ text: `${p.manifest.name} se quitó.` })) },
    ]);
  };

  const updateAll = async () => {
    setBusy('update');
    setMsg(null);
    try {
      const done = await updatePlugins(true);
      setMsg({ text: done.length ? `Actualizados: ${done.join(', ')}.` : 'Todos los plugins están al día.' });
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <T kind="title" weight="bold">Plugins</T>
      <T color={colors.textSecondary}>
        {IS_PRO
          ? 'Estos plugins vienen integrados en esta app.'
          : 'Un plugin agrega contenido en su propia pestaña "Plugins". Pega la dirección de su manifiesto (termina en .json).'}
      </T>

      {!IS_PRO && (
        <View style={[styles.card, { flexDirection: 'column', alignItems: 'stretch', gap: 10 }]}>
          <View style={{ flexDirection: phone ? 'column' : 'row', gap: 10 }}>
            <TextInput value={url} onChangeText={(v) => { setUrl(v); setPreview(null); }} onSubmitEditing={() => void check()}
              placeholder="https://…/manifest.json" placeholderTextColor={colors.textTertiary} autoCapitalize="none" autoCorrect={false}
              keyboardType="url" returnKeyType="go" style={[styles.input, { flex: phone ? undefined : 1 }]} />
            <Button variant="primary" label="Revisar" busy={busy === 'check'} disabled={!url.trim()} onPress={() => void check()} />
          </View>
          {preview && (
            <View style={{ gap: 6 }}>
              <T weight="bold">{preview.name} <T color={colors.textSecondary}>{preview.version}{preview.author ? ` · ${preview.author}` : ''}</T></T>
              {preview.description ? <T color={colors.textSecondary}>{preview.description}</T> : null}
              <T kind="caption" color={colors.textSecondary}>{preview.kinoAccess === 'server' ? 'Solo el servidor HTTPS que configures.' : 'Directorio: ' + preview.hosts.join(', ')}
                {preview.kinoAccess && preview.kinoAccess !== 'server' ? ' Se pedirá permiso para dominios externos de audio o RSS.' : ''}</T>
              <View style={{ flexDirection: 'row', gap: 10, marginTop: 4 }}>
                <Button variant="primary" icon="plus" label="Instalar" busy={busy === 'install'} onPress={() => void install()} />
                <Button label="Cancelar" onPress={() => setPreview(null)} />
              </View>
            </View>
          )}
          <T kind="caption" color={colors.textTertiary}>
            Instala solo plugins de confianza. Revisa los sitios declarados y los permisos adicionales antes de autorizarlos.
          </T>
        </View>
      )}
      {msg && <T color={msg.bad ? colors.danger : colors.textSecondary}>{msg.text}</T>}

      {list.length === 0 && !IS_PRO ? <T color={colors.textTertiary}>Todavía no hay plugins.</T> : null}
      {list.map((p, i) => <PluginCard key={p.id} p={p} open={expanded === p.id}
        toggle={() => setExpanded((id) => id === p.id ? null : p.id)} first={i === 0} last={i === list.length - 1} onRemove={() => remove(p)} />)}

      {list.length > 0 && !IS_PRO && (
        <Button icon="refresh" label="Buscar actualizaciones" busy={busy === 'update'} style={{ alignSelf: 'flex-start' }} onPress={() => void updateAll()} />
      )}
      {!IS_PRO && <T kind="caption" color={colors.textTertiary}>También se buscan solas una vez al día.</T>}
    </>
  );
}

function PluginCard({ p, first, last, onRemove, open, toggle }: { open: boolean; toggle: () => void; p: PluginInfo; first: boolean; last: boolean; onRemove: () => void }) {
  const [vals, setVals] = useState<Record<string, string>>(p.settings);
  const [saved, setSaved] = useState(false);
  const locked = IS_PRO || p.pro;
  const m = p.manifest;
  return (
    <View style={[styles.card, { flexDirection: 'column', alignItems: 'stretch', gap: 8 }]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Pressable onPress={toggle} accessibilityRole="button" accessibilityState={{ expanded: open }}
          accessibilityLabel={`${open ? 'Ocultar' : 'Mostrar'} opciones de ${m.name}`}
          style={{ flex: 1, minWidth: 0, minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <View style={{ transform: [{ rotate: open ? '90deg' : '0deg' }] }}>
            <Icon name="chevron" size={18} color={open ? colors.accent : colors.textSecondary} />
          </View>
          {m.iconUrl ? <Image source={{ uri: m.iconUrl }} style={styles.icon} /> : null}
          <T style={{ flex: 1 }} lines={2} weight="bold" color={p.enabled ? colors.text : colors.textSecondary}>{m.name}</T>
        </Pressable>
        {!locked && <Switch label={`Activar ${m.name}`} value={p.enabled} onChange={(v) => void setPluginEnabled(p.id, v)} />}
      </View>
      {open && (
        <View style={{ gap: 8 }}>
          <T kind="caption" color={colors.textSecondary}>Versión {m.version}{m.author ? ` · ${m.author}` : ''}</T>
          {m.description ? <T kind="caption" color={colors.textSecondary}>{m.description}</T> : null}
          <T kind="caption" color={colors.textTertiary}>{m.kinoAccess === 'server' ? 'Sesión temporal. Usa solo una cuenta de prueba de confianza. Al cerrar la app, vuelve a ingresar tus datos.' : 'Se conecta a: ' + m.hosts.join(', ')}</T>
          {!locked && <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {!first && <Button compact label="Subir" onPress={() => void movePlugin(p.id, -1)} />}
            {!last && <Button compact label="Bajar" onPress={() => void movePlugin(p.id, 1)} />}
            <Button compact icon="trash" label="Quitar" variant="danger" onPress={onRemove} />
          </View>}
        </View>
      )}
      {open && !locked && m.settings.length > 0 && (
        <View style={{ gap: 8 }}>
          {m.settings.map((s) => (
            <View key={s.key} style={{ gap: 4 }}>
              <T kind="label" color={colors.textSecondary}>{s.label}</T>
              <TextInput secureTextEntry={m.kinoAccess === 'server' && s.key === 'password'} value={vals[s.key] ?? ''} onChangeText={(v) => { setVals((x) => ({ ...x, [s.key]: v })); setSaved(false); }}
                placeholder={s.hint ?? ''} placeholderTextColor={colors.textTertiary} autoCapitalize="none" autoCorrect={false}
                keyboardType={s.type === 'url' ? 'url' : 'default'} style={styles.input} />
            </View>
          ))}
          <Button label={saved ? 'Guardado' : 'Guardar opciones'} style={{ alignSelf: 'flex-start' }}
            onPress={() => void setPluginSettings(p.id, vals).then(() => {
              if (m.kinoAccess === 'server') setVals({});
              setSaved(true);
            }).catch((e) => Alert.alert('Opciones', pluginErrorText(e)))} />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: radius.md, backgroundColor: colors.raised },
  icon: { width: 40, height: 40, borderRadius: 10 },
  input: { height: 46, borderRadius: 12, backgroundColor: colors.hover, color: colors.text, paddingHorizontal: 14, fontFamily: font.medium, fontSize: 15 },
});
