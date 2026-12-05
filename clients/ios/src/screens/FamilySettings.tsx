// Ajustes → Perfiles y control parental (celular/iPad). Mismas reglas que en T-Max TV.
import { useEffect, useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';

import { clearLocks, isUnlocked, lockCount, onLocks, parentalPin, setParentalPin, setUnlocked } from '../data/parental';
import {
  askOnStart,
  currentProfile,
  deleteProfile,
  listProfiles,
  newProfileId,
  onProfile,
  saveProfile,
  setAskOnStart,
  type Profile,
} from '../data/profiles';
import { colors, font, radius } from '../theme';
import { askPin } from '../ui/PinHost';
import { ensureParentalPin, withParental } from '../ui/family';
import { Button, Chip, T } from '../ui/kit';

export default function FamilySettings({ onPickProfile }: { onPickProfile: () => void }) {
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [cur, setCur] = useState(currentProfile());
  const [hasPin, setHasPin] = useState(false);
  const [ask, setAsk] = useState(true);
  const [name, setName] = useState('');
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

  const create = async (kid: boolean) => {
    const n = name.trim().slice(0, 20);
    if (!n) return;
    // Un perfil infantil necesita el PIN de control parental para que no se pueda salir de él.
    if (kid && !(await ensureParentalPin('Lo necesitarás para salir del perfil infantil y entrar a Ajustes'))) return;
    await saveProfile({ id: newProfileId(), name: n, kid, pin: '' });
    setName('');
    reload();
  };

  const togglePin = async (p: Profile) => {
    if (p.pin) {
      if (await askPin(`PIN actual de ${p.name}`, 'Para quitarle el PIN', (x) => x === p.pin)) await saveProfile({ ...p, pin: '' });
    } else {
      await askPin(`Nuevo PIN para ${p.name}`, 'Se pedirá al entrar a este perfil', async (x) => {
        await saveProfile({ ...p, pin: x });
        return true;
      });
    }
    reload();
  };

  const toggleKid = async (p: Profile) => {
    if (!(await withParental('Para cambiar el tipo de perfil'))) return;
    if (!p.kid && !(await ensureParentalPin('Lo necesitarás para salir del perfil infantil'))) return;
    await saveProfile({ ...p, kid: !p.kid });
    reload();
  };

  const remove = async (p: Profile) => {
    if (!(await withParental('Para borrar un perfil'))) return;
    await deleteProfile(p.id).catch(() => {});
    reload();
  };

  const changeParental = async () => {
    if (!(await withParental('Escribe el PIN actual'))) return;
    await askPin('Nuevo PIN de control parental', undefined, async (x) => {
      await setParentalPin(x);
      return true;
    });
    reload();
  };

  const removeParental = async () => {
    if (!(await withParental('Quitar el PIN también quita todos los bloqueos'))) return;
    await clearLocks();
    await setParentalPin(null);
    reload();
  };

  const unlock = async () => {
    if (isUnlocked()) return setUnlocked(false);
    if (await withParental('Lo bloqueado se verá hasta cerrar la app')) setUnlocked(true);
  };

  return (
    <>
      <T kind="title" weight="bold">Perfiles</T>
      <View style={styles.card}>
        <T color={colors.textSecondary}>
          Ahora: <T weight="bold" color={colors.accent}>{cur.name}</T>{cur.kid ? ' (infantil)' : ''}. Cada perfil tiene sus favoritos, recientes, avance de películas y series, e idioma.
        </T>
        <View style={styles.wrap}>
          <Button compact variant="primary" label="Cambiar de perfil" onPress={onPickProfile} />
          <Chip label="Al abrir: preguntar quién ve" active={ask} onPress={() => void setAskOnStart(true).then(() => setAsk(true))} />
          <Chip label="Al abrir: el último perfil" active={!ask} onPress={() => void setAskOnStart(false).then(() => setAsk(false))} />
        </View>
        {profiles.map((p) => (
          <View key={p.id} style={styles.row}>
            <T weight="bold" lines={1} style={{ flex: 1, minWidth: 110 }}>{p.name}{p.id === cur.id ? '  ·  en uso' : ''}</T>
            <Chip label={p.pin ? 'PIN: sí' : 'PIN: no'} active={!!p.pin} onPress={() => void togglePin(p)} />
            {p.id !== 'main' ? <Chip label={p.kid ? 'Infantil: sí' : 'Infantil: no'} active={p.kid} onPress={() => void toggleKid(p)} /> : null}
            {p.id !== 'main' && p.id !== cur.id ? <Button compact variant="danger" icon="trash" onPress={() => void remove(p)} /> : null}
          </View>
        ))}
        <View style={styles.row}>
          <TextInput value={name} onChangeText={setName} placeholder="Nombre del perfil nuevo" placeholderTextColor={colors.textTertiary} maxLength={20} style={styles.input} />
          <Button compact icon="plus" label="Crear" onPress={() => void create(false)} />
          <Button compact icon="plus" label="Infantil" onPress={() => void create(true)} />
        </View>
      </View>
      <T kind="caption" color={colors.textSecondary}>
        «El último perfil» se salta la pregunta al abrir (si ese perfil tiene PIN, igual lo pide). Un perfil infantil no ve nada bloqueado y pide el PIN de control parental para entrar a Ajustes o salir de él.
      </T>

      <T kind="title" weight="bold" style={{ marginTop: 8 }}>Control parental</T>
      <View style={styles.card}>
        <T color={colors.textSecondary}>
          PIN: <T weight="bold">{hasPin ? 'creado' : 'sin crear'}</T> · Bloqueados: <T weight="bold">{lockCount()}</T>{isUnlocked() ? ' · se están mostrando' : ''}
        </T>
        <View style={styles.wrap}>
          <Button compact label={hasPin ? 'Cambiar PIN' : 'Crear PIN'} onPress={() => void changeParental()} />
          {hasPin ? <Button compact variant="danger" label="Quitar PIN y bloqueos" onPress={() => void removeParental()} /> : null}
          {hasPin && lockCount() > 0 && !cur.kid ? (
            <Button compact variant={isUnlocked() ? 'primary' : 'secondary'} label={isUnlocked() ? 'Esconder lo bloqueado' : 'Mostrar lo bloqueado'} onPress={() => void unlock()} />
          ) : null}
        </View>
      </View>
      <T kind="caption" color={colors.textSecondary}>
        Para bloquear: grupos en «Editar» de la lista de grupos; canales con «Editar» dentro de un grupo; categorías de películas y series con el candado junto a ellas. Lo bloqueado no aparece en ningún lado (tampoco al buscar) hasta escribir el PIN. Esta configuración es de este equipo: la TV tiene la suya.
      </T>
    </>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.panel, borderRadius: radius.lg, padding: 16, gap: 10 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  input: { flex: 1, minWidth: 180, height: 40, borderRadius: radius.md, backgroundColor: colors.raised, color: colors.text, paddingHorizontal: 12, fontFamily: font.medium, fontSize: 15 },
});
