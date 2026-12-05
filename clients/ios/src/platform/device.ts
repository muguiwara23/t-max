// Cómo llamar al equipo en los textos: la misma app corre en iPhone, iPad y Android (teléfono o tableta).
import { Platform } from 'react-native';

const isPad = Platform.OS === 'ios' && (Platform.constants as { interfaceIdiom?: string }).interfaceIdiom === 'pad';

/** "iPad", "iPhone" o "equipo" (Android). */
export const DEVICE = Platform.OS === 'ios' ? (isPad ? 'iPad' : 'iPhone') : 'equipo';

/** Dónde se activa un permiso de T-Max en los ajustes del sistema. */
export function permissionPath(what: 'Fotos' | 'Notificaciones'): string {
  return Platform.OS === 'ios' ? `Ajustes del ${DEVICE} → T-Max → ${what}` : `Ajustes → Aplicaciones → T-Max → ${what === 'Fotos' ? 'Permisos' : 'Notificaciones'}`;
}

/** Dónde se guardan las contraseñas cifradas. */
export const SECURE_STORE = Platform.OS === 'ios' ? 'el Llavero (Keychain)' : 'el almacén cifrado de Android';
