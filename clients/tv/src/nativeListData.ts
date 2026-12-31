// Lo que se le manda a las listas nativas (modules/tmax-tv/…/lists), en un solo texto por lista: con miles de canales es
// mucho más barato que miles de objetos. Solo lo que se ve; nunca enlaces, contraseñas ni datos del proveedor.
import type { ProgrammeRow } from '@shared/data/mapping';
import type { ChannelItem, GroupItem } from '@shared/data/queries';

const FIELD = '\u001f';
const RECORD = '\u001e';
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f]+/g;
const clean = (s: string | null | undefined): string => (s ? s.replace(CONTROL, ' ') : '');

/** Una fila de la columna de grupos: una lista (se abre y se cierra) o un grupo. */
export type GroupEntry =
  /** `pin` = de los de arriba (Favoritos, Recientes): el mismo grupo podría salir también en su lista. */
  | { kind: 'group'; g: GroupItem; indent: boolean; pin?: boolean }
  | { kind: 'source'; id: string; name: string; open: boolean };

export const entryId = (e: GroupEntry): string => (e.kind === 'source' ? `s:${e.id}` : `${e.pin ? 'p' : 'g'}:${e.g.id}`);

export const channelRows = (list: readonly ChannelItem[], num: (c: ChannelItem, i: number) => string, fav: (c: ChannelItem) => boolean): string =>
  list.map((c, i) => [c.key, clean(c.name), clean(num(c, i)), clean(c.logo), fav(c) ? '1' : ''].join(FIELD)).join(RECORD);

export const groupRows = (list: readonly GroupEntry[]): string =>
  list.map((e) => (e.kind === 'source'
    ? [entryId(e), 's', clean(e.name), '', e.open ? 'o' : '']
    : [entryId(e), 'g', clean(e.g.name), String(e.g.count), e.indent ? 'i' : '']).join(FIELD)).join(RECORD);

// La programación de un canal no cambia por dentro (llega un arreglo nuevo), así que su texto se arma una sola vez.
const texts = new WeakMap<ProgrammeRow[], string>();
export const programmeRows = (list: readonly ChannelItem[], main: Map<string, ProgrammeRow[]>, extra: Map<string, ProgrammeRow[]>): string => {
  if (!main.size && !extra.size) return '';
  const out: string[] = [];
  for (const c of list) {
    const ps = main.get(c.key) ?? extra.get(c.key);
    if (!ps || ps.length === 0) continue;
    let t = texts.get(ps);
    if (t === undefined) {
      t = ps.map((p) => `${p.start}${FIELD}${p.end}${FIELD}${clean(p.title)}`).join(FIELD);
      texts.set(ps, t);
    }
    out.push(`${c.key}${FIELD}${t}`);
  }
  return out.join(RECORD);
};
