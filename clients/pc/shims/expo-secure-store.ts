// expo-secure-store en la PC: se guarda en el almacenamiento de la app en esta computadora (igual que el
// respaldo, en texto: la persona eligió eso para sus listas).
const P = 'tmax.secure.';

export async function getItemAsync(key: string): Promise<string | null> {
  try {
    return localStorage.getItem(P + key);
  } catch {
    return null;
  }
}

export async function setItemAsync(key: string, value: string): Promise<void> {
  localStorage.setItem(P + key, value);
}

export async function deleteItemAsync(key: string): Promise<void> {
  localStorage.removeItem(P + key);
}

export const AFTER_FIRST_UNLOCK = 0;
export const WHEN_UNLOCKED = 1;
