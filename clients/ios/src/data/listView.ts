// Cómo se ven las listas de canales en el celular/iPad: numeración y orden general.
// El orden de cada grupo (si se eligió uno propio) vive en groupSort.ts.
import type { ChannelSort } from './channelSort';
import { getSetting, setSetting } from './db';
import type { ChannelItem } from './queries';

/** 'group' = cada grupo empieza en 1; 'list' = el número que manda la lista. */
export type Numbering = 'group' | 'list';

export interface ListView {
  numbering: Numbering;
  sort: ChannelSort;
}

const SORTS: ChannelSort[] = ['list', 'number', 'name', 'manual'];

export async function getListView(): Promise<ListView> {
  const [n, s] = await Promise.all([getSetting('chNumbering'), getSetting('chSort')]);
  return {
    numbering: n === 'list' ? 'list' : 'group',
    sort: SORTS.includes(s as ChannelSort) ? (s as ChannelSort) : 'list',
  };
}

export async function setNumbering(v: Numbering): Promise<void> {
  await setSetting('chNumbering', v);
}

export async function setDefaultSort(v: ChannelSort): Promise<void> {
  await setSetting('chSort', v);
}

/** Número que se muestra junto a un canal en la posición `i` de su lista. */
export function channelNum(view: ListView | null, c: ChannelItem, i: number): string {
  return view?.numbering === 'list' ? String(c.number ?? '') : String(i + 1);
}
