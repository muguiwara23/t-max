// Orden de canales por grupo (mantener OK en un canal → "Ordenar este grupo"). Lo que no se elige aquí
// usa el orden general de Ajustes.
import { getSetting, setSetting } from '@shared/data/db';

import type { ChannelSort } from './tvPrefs';

let map: Record<string, ChannelSort> | null = null;

export async function loadGroupSorts(): Promise<void> {
  if (map) return;
  try {
    map = JSON.parse((await getSetting('tvGroupSort')) ?? '{}') as Record<string, ChannelSort>;
  } catch {
    map = {};
  }
}

export function groupSort(groupId: string | null | undefined): ChannelSort | undefined {
  return groupId ? map?.[groupId] : undefined;
}

export async function setGroupSort(groupId: string, sort: ChannelSort | undefined): Promise<void> {
  await loadGroupSorts();
  if (sort) map![groupId] = sort;
  else delete map![groupId];
  await setSetting('tvGroupSort', JSON.stringify(map));
}
