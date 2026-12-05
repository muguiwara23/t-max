// Orden propio de Favoritos (columna fav_sort): se mueve desde el menú del canal estando en Favoritos.
import { getDb } from '@shared/data/db';

export async function saveFavoriteOrder(keys: string[]): Promise<void> {
  const db = await getDb();
  await db.withTransactionAsync(async () => {
    for (let i = 0; i < keys.length; i++) await db.runAsync('UPDATE user_channels SET fav_sort = ? WHERE key = ?', [i, keys[i]!]);
  });
}
