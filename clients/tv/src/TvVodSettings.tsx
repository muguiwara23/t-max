// Ajustes → Películas y series: inicio nuevo o clásico, y de dónde salen el Top 10 y los fondos
// (Cinemeta sin llave, TMDB con la llave de la persona, o un servidor de metadatos propio) y el estilo de los subtítulos.
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';

import { getSetting, setSetting } from '@shared/data/db';
import { META_LABEL, getMetaPrefs, setMetaPrefs, testAddon, testTmdbKey, type MetaPrefs, type MetaSource } from '@shared/data/meta';
import { colors, font, radius } from '@shared/theme';
import { T } from '@shared/ui/kit';

import TvSubSettings from './TvSubSettings';

function Opt({ label, on, onPress }: { label: string; on?: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ focused }) => [styles.opt, on && styles.optOn, focused && styles.optFocus]}>
      {({ focused }) => <T weight="bold" color={focused ? colors.onAccent : on ? colors.accent : colors.text}>{label}</T>}
    </Pressable>
  );
}

export default function TvVodSettings({ onChanged }: { onChanged: () => void }) {
  const [home, setHome] = useState<'new' | 'classic'>('new');
  const [p, setP] = useState<MetaPrefs | null>(null);
  const [key, setKey] = useState('');
  const [url, setUrl] = useState('');
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    void getSetting('vodHome').then((v) => setHome(v === 'classic' ? 'classic' : 'new'));
    void getMetaPrefs().then((m) => {
      setP(m);
      setKey(m.tmdbKey);
      setUrl(m.addonUrl);
    });
  }, []);

  if (!p) return null;

  const pick = async (source: MetaSource) => {
    await setMetaPrefs({ source });
    setP({ ...p, source });
    setMsg(null);
    onChanged();
  };
  const saveKey = async () => {
    setMsg('Probando la llave…');
    const ok = await testTmdbKey(key);
    if (!ok) return setMsg('TMDB no aceptó la llave. Revisa que la copiaste completa.');
    await setMetaPrefs({ tmdbKey: key, source: 'tmdb' });
    setP({ ...p, tmdbKey: key.trim(), source: 'tmdb' });
    setMsg('Llave guardada. El Top 10 ya sale de TMDB, en español.');
    onChanged();
  };
  const saveUrl = async () => {
    setMsg('Probando tu servidor…');
    const ok = await testAddon(url);
    if (!ok) return setMsg('No se pudo leer el manifest.json de esa dirección.');
    await setMetaPrefs({ addonUrl: url, source: 'addon' });
    setP({ ...p, addonUrl: url.trim(), source: 'addon' });
    setMsg('Servidor guardado. El Top 10 ya sale de tu servidor.');
    onChanged();
  };

  return (
    <>
      <View style={styles.card}>
        <T kind="title" weight="bold">Inicio de Películas y Series</T>
        <View style={styles.row}>
          <Opt label="Nuevo: destacado, Top 10 y filas" on={home === 'new'} onPress={() => { setHome('new'); void setSetting('vodHome', 'new').then(onChanged); }} />
          <Opt label="Clásico: categorías y cuadrícula" on={home === 'classic'} onPress={() => { setHome('classic'); void setSetting('vodHome', 'classic').then(onChanged); }} />
        </View>
      </View>

      <View style={styles.card}>
        <T kind="title" weight="bold">Top 10 y fondos de las fichas</T>
        <T kind="caption" color={colors.textSecondary}>
          La TV pide la lista de lo más popular de la semana y muestra solo lo que está en tu catálogo. No se manda lo que ves ni lo que tiene tu lista.
        </T>
        <View style={styles.row}>
          {(['cinemeta', 'tmdb', 'addon'] as const).map((s) => <Opt key={s} label={META_LABEL[s]} on={p.source === s} onPress={() => void pick(s)} />)}
        </View>
        {p.source === 'cinemeta' ? <T kind="caption" color={colors.textTertiary}>Cinemeta no pide llave, pero sus datos vienen en inglés.</T> : null}
        {p.source === 'tmdb' ? (
          <>
            <T kind="caption" color={colors.textSecondary}>
              Tu llave gratuita de TMDB (themoviedb.org → Ajustes → API): la "API Key" o el "Read Access Token". Se guarda solo en esta TV.
              Para no escribirla con el control: abre la página del celular y usa "Escribir texto" con esta casilla seleccionada.
            </T>
            <View style={styles.row}>
              <TextInput value={key} onChangeText={setKey} placeholder="Llave de TMDB" placeholderTextColor={colors.textTertiary} autoCapitalize="none" autoCorrect={false} secureTextEntry={!!p.tmdbKey && key === p.tmdbKey} style={styles.input} />
              <Opt label="Probar y guardar" onPress={() => void saveKey()} />
            </View>
            <T kind="caption" color={colors.textTertiary}>This product uses the TMDB API but is not endorsed or certified by TMDB.</T>
          </>
        ) : null}
        {p.source === 'addon' ? (
          <>
            <T kind="caption" color={colors.textSecondary}>
              La dirección de tu servidor de metadatos (la que termina en manifest.json). Si usa TMDB, su llave se queda en tu servidor.
            </T>
            <View style={styles.row}>
              <TextInput value={url} onChangeText={setUrl} placeholder="https://…/manifest.json" placeholderTextColor={colors.textTertiary} autoCapitalize="none" autoCorrect={false} style={styles.input} />
              <Opt label="Probar y guardar" onPress={() => void saveUrl()} />
            </View>
          </>
        ) : null}
        {msg ? <T kind="label" weight="bold" color={colors.accent}>{msg}</T> : null}
      </View>

      <TvSubSettings />
    </>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.panel, borderRadius: radius.xl, padding: 20, gap: 8 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, alignItems: 'center' },
  opt: { height: 42, paddingHorizontal: 18, borderRadius: radius.pill, backgroundColor: colors.raised, justifyContent: 'center' },
  optOn: { borderWidth: 2, borderColor: colors.accent },
  optFocus: { backgroundColor: colors.accent },
  input: { width: 420, height: 42, borderRadius: radius.md, backgroundColor: colors.raised, color: colors.text, paddingHorizontal: 12, fontFamily: font.medium, fontSize: 14 },
});
