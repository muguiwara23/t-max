// Orden de los canales dentro de un grupo (lo usan la TV y el celular).
import type { ChannelItem } from './queries';

export type ChannelSort = 'list' | 'name' | 'number' | 'manual';
export const SORT_LABEL: Record<ChannelSort, string> = { list: 'Orden de la lista', name: 'Por nombre', number: 'Por número', manual: 'Manual' };

export function sortChannels(list: ChannelItem[], sort: ChannelSort): ChannelItem[] {
  if (sort === 'list') return list;
  const out = list.slice();
  if (sort === 'manual') {
    // Primero los que tienen posición manual; los demás después, en el orden de la lista.
    const pos = new Map(list.map((c, i) => [c.key, i]));
    out.sort((a, b) => (a.manual_sort ?? 1e9 + pos.get(a.key)!) - (b.manual_sort ?? 1e9 + pos.get(b.key)!));
  } else if (sort === 'name') out.sort((a, b) => a.name.localeCompare(b.name, 'es', { numeric: true, sensitivity: 'base' }));
  else out.sort((a, b) => (Number(a.number) || 1e9) - (Number(b.number) || 1e9));
  return out;
}
