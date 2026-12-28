// El núcleo tal cual, con dos lectores cambiados por velocidad: el motor de Qt es lento con textos enormes.
import { M3uParser as M3u, type EpgChannel, type Programme } from '../../../../packages/core/src/index.ts';
export * from '../../../../packages/core/src/index.ts';

/** Le da la lista de a poquito al lector de siempre. */
export class M3uParser extends M3u {
  feed(t: string): void { for (let i = 0; i < t.length; i += 16384) super.feed(t.substr(i, 16384)); }
}

/** La guía la baja y la lee C++ (src/guia.cpp) y sus programas se quedan allá: aquí solo pasan los canales, para emparejar. */
export const lectura: { opciones: { windowStartMs: number; windowEndMs: number; offsetMinutes?: number } | null; canales: EpgChannel[] } = { opciones: null, canales: [] };
export class XmltvParser {
  constructor(o: { windowStartMs: number; windowEndMs: number; offsetMinutes?: number }) { lectura.opciones = o; lectura.canales = []; }
  feed(_t: string): void {}
  end(): { channels: EpgChannel[]; programmes: Programme[] } { return { channels: lectura.canales, programmes: [] }; }
}
