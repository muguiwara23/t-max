// expo-file-system en la PC: lo que usan las grabaciones. La "carpeta de documentos" es la de grabaciones que eligió la persona.
import { nativo } from './nativo.ts';

let elegida = '';
export const carpeta = (): string => elegida || nativo.videos;
export const ponerCarpeta = (r: string): void => { elegida = r; };

export class Directory {
  uri: string;
  constructor(..._p: unknown[]) { this.uri = carpeta(); }
  get exists(): boolean { return true; }
  create(_o?: unknown): void {}
}
export class File {
  uri: string;
  constructor(a: Directory | string, nombre?: string) { this.uri = typeof a === 'string' ? a : `${a.uri}/${nombre}`; if (typeof a !== 'string') nativo.archivo('carpeta', a.uri); }
  get exists(): boolean { return nativo.archivo('mide', this.uri) >= 0; }
  get size(): number { return Math.max(0, nativo.archivo('mide', this.uri)); }
  delete(): void { nativo.archivo('borra', this.uri); }
  create(_o?: unknown): void {}
  write(_t: string): void {}
  text(): Promise<string> { return Promise.reject(new Error('Esto no aplica en la PC.')); }
}
export const Paths = { document: '', cache: '' };
