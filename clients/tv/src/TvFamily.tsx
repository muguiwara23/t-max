// Ajustes → Perfiles y Control parental.
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';

import { colors, font, radius } from '@shared/theme';
import { T } from '@shared/ui/kit';

import { checkParentalPin, clearLocks, isUnlocked, lockCount, onLocks, parentalPin, setParentalPin, setUnlocked } from './parental';
import { askOnStart, currentProfile, deleteProfile, setAskOnStart, listProfiles, newProfileId, onProfile, saveProfile, type Profile } from './profiles';

/** Pide un PIN (lo dibuja Ajustes encima de todo). `check` decide si sirve. */
export type AskPin = (title: string, hint: string | undefined, check: (pin: string) => boolean | Promise<boolean>) => void;

function Btn({ label, onPress, on }: { label: string; onPress: () => void; on?: boolean }) {
  return (
    <Pressable onPress={onPress} style={({ focused }) => [styles.btn, on && styles.btnOn, focused && styles.btnFocus]}>
      {({ focused }) => <T weight="bold" kind="label" color={focused ? colors.onAccent : on ? colors.accent : colors.text}>{label}</T>}
    </Pressable>
  );
}

export default function TvFamily({ askPin, onPickProfile }: { askPin: AskPin; onPickProfile: () => void }) {
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [cur, setCur] = useState(currentProfile());
  const [hasPin, setHasPin] = useState(false);
  const [name, setName] = useState('');
  const [ask, setAsk] = useState(true);
  const [, bump] = useState(0);

  const reload = () => {
    void listProfiles().then(setProfiles);
    void parentalPin().then((p) => setHasPin(!!p));
    void askOnStart().then(setAsk);
    bump((x) => x + 1);
  };
  useEffect(() => {
    reload();
    const a = onLocks(reload);
    const b = onProfile((p) => {
      setCur(p);
      reload();
    });
    return () => {
      a();
      b();
    };
  }, []);

  /** Si ya hay PIN de control parental, primero se pide; luego `then`. */
  const withParental = (hint: string, then: () => void) => {
    if (!hasPin) return then();
    askPin('PIN de control parental', hint, async (x) => {
      if (!(await checkParentalPin(x))) return false;
      then();
      return true;
    });
  };

  const create = (kid: boolean) => {
    const n = name.trim().slice(0, 20);
    if (!n) return;
    if (kid && !hasPin) {
      // Un perfil infantil necesita un PIN de control parental para que no se pueda salir de él.
      askPin('Crea el PIN de control parental', 'Lo necesitarás para salir del perfil infantil y entrar a Ajustes', async (x) => {
        await setParentalPin(x);
        await saveProfile({ id: newProfileId(), name: n, kid: true, pin: '' });
        setName('');
        reload();
        return true;
      });
      return;
    }
    void saveProfile({ id: newProfileId(), name: n, kid, pin: '' }).then(() => {
      setName('');
      reload();
    });
  };

  const togglePin = (p: Profile) => {
    if (p.pin) {
      askPin(`PIN actual de ${p.name}`, 'Para quitarle el PIN', async (x) => {
        if (x !== p.pin) return false;
        await saveProfile({ ...p, pin: '' });
        reload();
        return true;
      });
    } else {
      askPin(`Nuevo PIN para ${p.name}`, 'Se pedirá al entrar a este perfil', async (x) => {
        await saveProfile({ ...p, pin: x });
        reload();
        return true;
      });
    }
  };

  const toggleKid = (p: Profile) =>
    withParental('Para cambiar el tipo de perfil', () => {
      if (!p.kid && !hasPin) {
        askPin('Crea el PIN de control parental', 'Lo necesitarás para salir del perfil infantil', async (x) => {
          await setParentalPin(x);
          await saveProfile({ ...p, kid: true });
          reload();
          return true;
        });
        return;
      }
      void saveProfile({ ...p, kid: !p.kid }).then(reload);
    });

  const remove = (p: Profile) =>
    withParental('Para borrar un perfil', () => {
      void deleteProfile(p.id).then(reload).catch(() => {});
    });

  const changeParental = () =>
    withParental('Escribe el PIN actual', () => {
      askPin('Nuevo PIN de control parental', undefined, async (x) => {
        await setParentalPin(x);
        reload();
        return true;
      });
    });

  const removeParental = () =>
    withParental('Quitar el PIN también quita todos los bloqueos', () => {
      void clearLocks()
        .then(() => setParentalPin(null))
        .then(reload);
    });

  const unlock = () => {
    if (isUnlocked()) return setUnlocked(false);
    askPin('PIN de control parental', 'Lo bloqueado se verá hasta cerrar la app', async (x) => {
      if (!(await checkParentalPin(x))) return false;
      setUnlocked(true);
      return true;
    });
  };

  return (
    <>
      <View style={styles.card}>
        <T kind="title" weight="bold">Perfiles</T>
        <T color={colors.textSecondary}>
          Ahora: <T weight="bold" color={colors.accent}>{cur.name}</T>
          {cur.kid ? ' (infantil)' : ''}. Cada perfil tiene sus favoritos, recientes, avance de películas, último canal e idioma.
        </T>
        <View style={styles.rowWrap}>
          <Btn label="Cambiar de perfil" onPress={onPickProfile} />
          <Btn label="Al abrir: preguntar quién ve" on={ask} onPress={() => void setAskOnStart(true).then(() => setAsk(true))} />
          <Btn label="Al abrir: entrar con el último perfil" on={!ask} onPress={() => void setAskOnStart(false).then(() => setAsk(false))} />
        </View>
        {profiles.map((p) => (
          <View key={p.id} style={styles.pRow}>
            <T weight="bold" lines={1} style={{ width: 150 }}>{p.name}</T>
            <Btn label={p.pin ? 'PIN: sí' : 'PIN: no'} on={!!p.pin} onPress={() => togglePin(p)} />
            {p.id !== 'main' ? <Btn label={p.kid ? 'Infantil: sí' : 'Infantil: no'} on={p.kid} onPress={() => toggleKid(p)} /> : null}
            {p.id !== 'main' && p.id !== cur.id ? <Btn label="Borrar" onPress={() => remove(p)} /> : null}
          </View>
        ))}
        <View style={styles.pRow}>
          <TextInput value={name} onChangeText={setName} placeholder="Nombre del perfil nuevo" placeholderTextColor={colors.textSecondary} maxLength={20} style={styles.input} />
          <Btn label="Crear" onPress={() => create(false)} />
          <Btn label="Crear infantil" onPress={() => create(true)} />
        </View>
        <T kind="caption" color={colors.textSecondary}>
          "Entrar con el último perfil" se salta la pregunta al abrir (si ese perfil tiene PIN, igual lo pide). El perfil infantil no ve nada bloqueado y pide el PIN de control parental para entrar a Ajustes o salir de él.
        </T>
      </View>

      <View style={styles.card}>
        <T kind="title" weight="bold">Control parental</T>
        <T color={colors.textSecondary}>
          PIN: <T weight="bold" color={colors.text}>{hasPin ? 'creado' : 'sin crear'}</T> · Bloqueados: <T weight="bold" color={colors.text}>{lockCount()}</T>
          {isUnlocked() ? ' · se están mostrando' : ''}
        </T>
        <View style={styles.rowWrap}>
          <Btn label={hasPin ? 'Cambiar PIN' : 'Crear PIN'} onPress={changeParental} />
          {hasPin ? <Btn label="Quitar PIN y bloqueos" onPress={removeParental} /> : null}
          {hasPin && lockCount() > 0 && !cur.kid ? <Btn label={isUnlocked() ? 'Volver a esconder lo bloqueado' : 'Mostrar lo bloqueado'} on={isUnlocked()} onPress={unlock} /> : null}
        </View>
        <T kind="caption" color={colors.textSecondary}>
          Para bloquear: en la guía mantén OK sobre un grupo o un canal → "Bloquear con PIN". Películas y series: Fuentes → Opciones → Manejar grupos → "Bloquear con PIN". Lo bloqueado no aparece en ningún lado (tampoco en Buscar) hasta escribir el PIN.
        </T>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.panel, borderRadius: radius.xl, padding: 20, gap: 8 },
  rowWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  pRow: { flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap' },
  btn: { minHeight: 34, paddingHorizontal: 14, justifyContent: 'center', borderRadius: radius.lg, backgroundColor: colors.raised },
  btnOn: { borderWidth: 1, borderColor: colors.accent },
  btnFocus: { backgroundColor: colors.accent },
  input: { width: 240, height: 36, borderRadius: radius.sm, backgroundColor: colors.raised, color: colors.text, paddingHorizontal: 10, fontFamily: font.medium, fontSize: 13 },
});
