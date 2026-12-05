// Pasos con PIN de perfiles y control parental (celular/iPad). Las reglas son las mismas de T-Max TV.
import { checkParentalPin, isUnlocked, parentalPin, setParentalPin, setUnlocked } from '../data/parental';
import { currentProfile, switchProfile, type Profile } from '../data/profiles';
import { askPin } from './PinHost';

/** Entrar a un perfil: su PIN si tiene; si se sale de uno infantil, el PIN de control parental. */
export async function enterProfile(p: Profile): Promise<boolean> {
  const cur = currentProfile();
  if (p.id === cur.id) return true;
  if (p.pin && !(await askPin(`PIN de ${p.name}`, undefined, (x) => x === p.pin))) return false;
  const parental = await parentalPin();
  if (!p.pin && cur.kid && !p.kid && parental && !(await askPin('PIN de control parental', 'Para salir del perfil infantil', (x) => x === parental))) return false;
  await switchProfile(p.id);
  return true;
}

/** Al abrir con "entrar con el último perfil": si ese perfil tiene PIN, igual se pide. */
export async function confirmStartProfile(p: Profile): Promise<boolean> {
  return !p.pin || askPin(`PIN de ${p.name}`, undefined, (x) => x === p.pin);
}

/** En perfil infantil, lo protegido (Ajustes, editar listas) pide el PIN de control parental. */
export async function guardKid(hint: string): Promise<boolean> {
  if (!currentProfile().kid) return true;
  const pp = await parentalPin();
  if (!pp) return true;
  return askPin('PIN de control parental', hint, (x) => x === pp);
}

/** Si ya hay PIN de control parental, se pide antes de seguir. */
export async function withParental(hint: string): Promise<boolean> {
  if (!(await parentalPin())) return true;
  return askPin('PIN de control parental', hint, (x) => checkParentalPin(x));
}

/** Crear el PIN de control parental (si no existe). false si se canceló. */
export async function ensureParentalPin(hint: string): Promise<boolean> {
  if (await parentalPin()) return true;
  return askPin('Crea el PIN de control parental', hint, async (x) => {
    await setParentalPin(x);
    return true;
  });
}

/**
 * Antes de bloquear o desbloquear algo: hace falta el PIN de control parental (se crea si no hay)
 * y, si lo bloqueado está escondido, escribirlo. Después queda visible hasta cerrar la app.
 */
export async function canEditLocks(): Promise<boolean> {
  if (currentProfile().kid) return false;
  const had = !!(await parentalPin());
  if (!(await ensureParentalPin('Con él se esconde lo que bloquees'))) return false;
  if (!had || isUnlocked()) {
    setUnlocked(true);
    return true;
  }
  if (!(await askPin('PIN de control parental', 'Para cambiar lo bloqueado', (x) => checkParentalPin(x)))) return false;
  setUnlocked(true);
  return true;
}
