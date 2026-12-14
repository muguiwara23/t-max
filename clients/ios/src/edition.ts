// T-MaxPro: listas ya puestas, sin poder agregar, editar ni ver listas. Ver edition-model.ts.
// edition.json lo reemplaza el Action "T-MaxPro" al compilar (desde el secreto TMAX_PRO_LISTAS).
import { getDb, getSetting, setSetting } from './data/db';
import { deleteSource, listSources, saveSource } from './data/sources';
import { PRO } from './edition-flag';
import { proSourceId } from './edition-model';
import { rebuildLineup } from './data/lineup';

export { IS_PRO, PRO } from './edition-flag';

/**
 * Deja las listas de T-MaxPro tal cual vienen en la app. Se llama al abrir, antes de mirar las fuentes.
 * Solo cambia algo la primera vez o cuando el secreto cambió (otra huella). Devuelve true si hay que actualizar.
 */
export async function ensureProSources(): Promise<boolean> {
  if (!PRO) return false;
  const current = await listSources();
  // Si ya hay canales pero las secciones están vacías (p. ej. versión anterior de T-MaxPro), se arman.
  const db0 = await getDb();
  const filled = await db0.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM auto_names');
  if (!filled?.n) await rebuildLineup().catch(() => {});
  const same = (await getSetting('proFingerprint')) === PRO.fingerprint
    && current.length === PRO.lists.length
    && PRO.lists.every((l, i) => current.some((c) => c.id === proSourceId(i) && c.type === l.type));
  if (same) return false;

  // Lo que no es de esta configuración se quita (en Pro nadie puede agregar listas a mano).
  const keep = new Set(PRO.lists.map((_, i) => proSourceId(i)));
  for (const c of current) {
    const i = PRO.lists.findIndex((_, j) => proSourceId(j) === c.id);
    if (!keep.has(c.id) || PRO.lists[i]!.type !== c.type) await deleteSource(c.id);
  }
  for (const [i, l] of PRO.lists.entries()) {
    await saveSource({ id: proSourceId(i), type: l.type, name: l.name, config: l.config, secrets: l.secrets });
  }
  // Que se vuelvan a descargar con los datos nuevos.
  const db = await getDb();
  await db.runAsync("UPDATE sources SET last_refresh = NULL WHERE id LIKE 'pro-%'");
  await setSetting('proFingerprint', PRO.fingerprint);
  return true;
}
