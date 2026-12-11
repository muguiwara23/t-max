// Ajustes → Diagnóstico: para saber si un problema es del proveedor o de la app.
// Muestra el estado de cada lista, prueba cuánto tarda en responder su servidor (solo la dirección del
// servidor, sin usuario ni contraseña), los últimos errores, el espacio y la pantalla.
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { clearLog, loadTimes, readLog, type DiagEvent } from '@shared/data/diag';
import { getSecrets, listSources, type Source } from '@shared/data/sources';
import { colors, radius } from '@shared/theme';
import { T } from '@shared/ui/kit';

import { displayModes } from './afr';
import { storages } from './tvRec';

const ago = (t: number | null) => {
  if (!t) return 'nunca';
  const m = Math.round((Date.now() - t) / 60000);
  return m < 1 ? 'hace un momento' : m < 60 ? `hace ${m} min` : m < 1440 ? `hace ${Math.round(m / 60)} h` : `hace ${Math.round(m / 1440)} días`;
};
const gb = (b: number) => (b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${Math.round(b / 1e6)} MB`);

/** Solo el origen (https://servidor:puerto), nunca la ruta ni los parámetros (pueden llevar contraseña). */
function originOf(u: string | undefined): string | null {
  const m = /^(https?:\/\/[^/?#@]+)/i.exec((u ?? '').replace(/^(https?:\/\/)[^/@]*@/i, '$1'));
  return m ? m[1]! : null;
}

async function probe(s: Source): Promise<string> {
  const origin = s.type === 'm3u' ? originOf((await getSecrets(s.id)).m3uUrl) : originOf(s.config.server);
  if (!origin) return 'sin dirección';
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 8000);
  const t0 = Date.now();
  try {
    const r = await fetch(origin, { method: 'GET', signal: ctl.signal });
    return `responde en ${Date.now() - t0} ms (código ${r.status})`;
  } catch (e) {
    return ctl.signal.aborted ? 'no respondió en 8 s' : `sin conexión (${e instanceof Error ? e.message : String(e)})`;
  } finally {
    clearTimeout(timer);
  }
}

function Btn({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ focused }) => [styles.btn, focused && styles.focus]}>
      {({ focused }) => <T kind="label" weight="bold" color={focused ? colors.onAccent : colors.text}>{label}</T>}
    </Pressable>
  );
}

export default function TvDiag() {
  const [sources, setSources] = useState<Source[]>([]);
  const [tests, setTests] = useState<Record<string, string>>({});
  const [log, setLog] = useState<DiagEvent[]>([]);

  const reload = () => {
    void listSources().then(setSources);
    void readLog().then((l) => setLog(l.slice(-15).reverse()));
  };
  useEffect(reload, []);

  const testAll = () => {
    for (const s of sources) {
      setTests((t) => ({ ...t, [s.id]: 'probando…' }));
      void probe(s).then((r) => setTests((t) => ({ ...t, [s.id]: r })));
    }
  };

  return (
    <View style={styles.card}>
      <View style={{ flexDirection: 'row', gap: 10, flexWrap: 'wrap' }}>
        <Btn label="Probar conexión de las listas" onPress={testAll} />
        <Btn label="Actualizar" onPress={reload} />
        <Btn label="Borrar registro" onPress={() => void clearLog().then(reload)} />
      </View>

      <T kind="label" weight="bold" color={colors.textSecondary} style={{ marginTop: 6 }}>LISTAS</T>
      {sources.map((s) => (
        <View key={s.id} style={{ gap: 1 }}>
          <T weight="bold">{s.name} <T kind="caption" color={colors.textTertiary}>{s.type.toUpperCase()}{s.enabled ? '' : ' · desactivada'}</T></T>
          <T kind="caption" color={colors.textSecondary}>
            Actualizada {ago(s.lastRefresh)} · {s.lastResult === 'ok' ? 'bien' : s.lastResult === 'partial' ? 'con avisos' : s.lastResult === 'error' ? 'con error' : 'sin datos'}
            {s.stats ? ` · ${s.stats.channels} canales · guía: ${s.stats.programmes} programas` : ''}
          </T>
          {s.lastError ? <T kind="caption" color={colors.warning}>{s.lastError}</T> : null}
          {tests[s.id] ? <T kind="caption" color={colors.accent}>Servidor: {tests[s.id]}</T> : null}
        </View>
      ))}

      <T kind="label" weight="bold" color={colors.textSecondary} style={{ marginTop: 6 }}>ÚLTIMOS AVISOS</T>
      {log.length === 0 ? <T kind="caption" color={colors.textSecondary}>Sin avisos.</T> : null}
      {log.map((e, i) => (
        <T key={i} kind="caption" color={e.kind === 'error' ? colors.warning : colors.textSecondary} lines={2}>
          {new Date(e.at).toLocaleString('es-MX', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} · {e.channel ? `${e.channel}: ` : ''}{e.msg}
        </T>
      ))}

      <T kind="label" weight="bold" color={colors.textSecondary} style={{ marginTop: 6 }}>TIEMPOS DE CARGA (desde que se abrió la app)</T>
      {loadTimes().length === 0 ? <T kind="caption" color={colors.textSecondary}>Abre TV en vivo y vuelve aquí.</T> : null}
      {loadTimes().slice(-12).map((t, i) => (
        <T key={`t${i}`} kind="caption" color={colors.textSecondary}>{t}</T>
      ))}
      <T kind="label" weight="bold" color={colors.textSecondary} style={{ marginTop: 6 }}>ESTA TV</T>
      {storages().map((d) => (
        <T key={d.path} kind="caption" color={colors.textSecondary}>{d.removable ? 'Memoria USB' : 'Memoria de la TV'}: {gb(d.free)} libres de {gb(d.total)}</T>
      ))}
      <T kind="caption" color={colors.textSecondary}>Pantalla: {displayModes().join(' · ') || 'no se pudo leer'}</T>
      <T kind="caption" color={colors.textTertiary}>
        Si una lista "no respondió" o da error aquí, el problema es del proveedor o de la red, no de la app.
      </T>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.panel, borderRadius: radius.xl, padding: 20, gap: 6 },
  btn: { minHeight: 34, paddingHorizontal: 14, justifyContent: 'center', borderRadius: radius.lg, backgroundColor: colors.raised },
  focus: { backgroundColor: colors.accent },
});
