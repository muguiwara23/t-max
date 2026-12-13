// Ajustes → Películas y series: inicio nuevo o clásico, y de dónde salen el Top 10 y los fondos
// (Cinemeta sin llave, TMDB con la llave de la persona, o un servidor de metadatos propio) y el estilo de los subtítulos.
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';

import { getSetting, setSetting } from '@shared/data/db';
import { SKIP_LABEL, getSkipMode, setSkipMode, type SkipMode } from '@shared/data/introdb';
import { setTraktApp, traktDisconnect, traktPollConnect, traktStartConnect, traktStatus, type DeviceCode, type TraktStatus } from '@shared/data/trakt';
import QrCode from './QrCode';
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

      <SkipCard />

      <TraktCard />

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

/** Saltar intro, resumen y créditos con TheIntroDB. Apagado por defecto: encendido, manda qué título ves. */
function SkipCard() {
  const [m, setM] = useState<SkipMode | null>(null);
  useEffect(() => {
    void getSkipMode().then(setM);
  }, []);
  if (!m) return null;
  const pick = (v: SkipMode) => {
    setM(v);
    void setSkipMode(v);
  };
  return (
    <View style={styles.card}>
      <T kind="title" weight="bold">Saltar intro y créditos</T>
      <T kind="caption" color={colors.textSecondary}>
        Usa TheIntroDB, una base de datos gratuita que arma la comunidad. Encendido, al abrir una película o un episodio la TV
        le pide a theintrodb.org dónde empieza y termina la intro: para eso le manda el número de TMDB del título (y la
        temporada y el episodio). TheIntroDB ve eso y la IP de tu casa. Solo funciona con títulos que traen su número de TMDB.
      </T>
      <View style={styles.row}>
        {(['off', 'button', 'auto'] as const).map((v) => <Opt key={v} label={SKIP_LABEL[v]} on={m === v} onPress={() => pick(v)} />)}
      </View>
      <T kind="caption" color={colors.textTertiary}>Botón: aparece «Saltar intro · OK» y tú decides. Saltar solo: lo hace sin preguntar, una vez por parte.</T>
    </View>
  );
}

/**
 * Trakt (opcional): marca en TU cuenta de Trakt lo que ves y tu avance. T-Max no trae llave (el repositorio es
 * público): se usa la de tu propia app de Trakt, que se crea gratis.
 */
function TraktCard() {
  const [st, setSt] = useState<TraktStatus | null>(null);
  const [id, setId] = useState('');
  const [secret, setSecret] = useState('');
  const [code, setCode] = useState<DeviceCode | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const reload = () => void traktStatus().then(setSt);
  useEffect(reload, []);
  // Mientras se muestra el código, se pregunta a Trakt si ya se autorizó.
  useEffect(() => {
    if (!code) return;
    let alive = true;
    let wait = code.interval * 1000;
    const until = Date.now() + code.expiresIn * 1000;
    const tick = async () => {
      if (!alive) return;
      if (Date.now() > until) {
        setCode(null);
        setMsg('El código venció. Vuelve a tocar «Conectar».');
        return;
      }
      const r = await traktPollConnect(code);
      if (!alive) return;
      if (r === 'ok') {
        setCode(null);
        setMsg('¡Conectado!');
        reload();
        return;
      }
      if (r === 'fail') {
        setCode(null);
        setMsg('Trakt no autorizó la conexión. Vuelve a intentarlo.');
        return;
      }
      if (r === 'slow') wait += 2000;
      setTimeout(() => void tick(), wait);
    };
    const t = setTimeout(() => void tick(), wait);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [code]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!st) return null;
  return (
    <View style={styles.card}>
      <T kind="title" weight="bold">Trakt (opcional)</T>
      <T kind="caption" color={colors.textSecondary}>
        Conectado, T-Max avisa a tu cuenta de Trakt qué película o episodio ves (por su número de TMDB) y hasta dónde
        llegaste; al terminar lo marca como visto. Solo se manda a tu cuenta. Apagado mientras no lo conectes.
      </T>
      {st.connected ? (
        <>
          <T kind="label" weight="bold" color={colors.accent}>Conectado{st.user ? ` como ${st.user}` : ''}</T>
          <View style={styles.row}>
            <Opt label="Desconectar" onPress={() => void traktDisconnect().then(() => { setMsg('Desconectado.'); reload(); })} />
          </View>
        </>
      ) : code ? (
        <>
          <View style={{ flexDirection: 'row', gap: 24, alignItems: 'center' }}>
            {/* El QR abre la página de activación de Trakt (con el código, por si Trakt lo rellena solo). */}
            <QrCode value={`${code.url}?code=${encodeURIComponent(code.userCode)}`} size={170} />
            <View style={{ flex: 1, gap: 6 }}>
              <T kind="body">Escanea el código con la cámara del celular, o entra a <T kind="body" weight="bold">{code.url}</T>, y escribe:</T>
              <T kind="display" weight="bold" color={colors.accent}>{code.userCode}</T>
              <T kind="caption" color={colors.textSecondary}>Esperando a que lo autorices…</T>
            </View>
          </View>
          <View style={styles.row}>
            <Opt label="Cancelar" onPress={() => setCode(null)} />
          </View>
        </>
      ) : (
        <>
          <T kind="caption" color={colors.textSecondary}>
            1) En trakt.tv → Settings → Your API Apps → New Application (Redirect uri: urn:ietf:wg:oauth:2.0:oob).
            2) Pega aquí su Client ID y Client Secret (desde la página del celular, «Escribir texto»). 3) Conectar.
          </T>
          <View style={styles.row}>
            <TextInput value={id} onChangeText={setId} placeholder={st.hasApp ? 'Client ID (ya guardado)' : 'Client ID'} placeholderTextColor={colors.textTertiary} autoCapitalize="none" autoCorrect={false} style={styles.input} />
          </View>
          <View style={styles.row}>
            <TextInput value={secret} onChangeText={setSecret} placeholder={st.hasApp ? 'Client Secret (ya guardado)' : 'Client Secret'} placeholderTextColor={colors.textTertiary} autoCapitalize="none" autoCorrect={false} secureTextEntry style={styles.input} />
          </View>
          <View style={styles.row}>
            <Opt label="Conectar" onPress={() => void (async () => {
              try {
                setMsg('Pidiendo el código a Trakt…');
                if (id.trim() && secret.trim()) await setTraktApp(id, secret);
                setCode(await traktStartConnect());
                setMsg(null);
              } catch (e) {
                setMsg(e instanceof Error ? e.message : String(e));
              }
            })()} />
          </View>
        </>
      )}
      {msg ? <T kind="label" weight="bold" color={colors.accent}>{msg}</T> : null}
    </View>
  );
}
