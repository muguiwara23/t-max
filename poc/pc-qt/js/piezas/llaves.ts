// expo-secure-store en la PC: contraseñas y MAC, en la carpeta de T-Max de esta computadora (sin cifrar, como en T-Max PC).
import { nativo } from './nativo.ts';
export const getItemAsync = (k: string): Promise<string | null> => Promise.resolve(nativo.llave('leer', k, '') || null);
export const setItemAsync = (k: string, v: string): Promise<void> => { nativo.llave('poner', k, v); return Promise.resolve(); };
export const deleteItemAsync = (k: string): Promise<void> => { nativo.llave('borrar', k, ''); return Promise.resolve(); };
export const AFTER_FIRST_UNLOCK = 0;
export const WHEN_UNLOCKED = 1;
