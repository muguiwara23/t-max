// Piezas del iPad que aquí no se usan (elegir y compartir archivos lo hacen las pantallas de Qt).
const no = (): never => { throw new Error('Esto no aplica en la PC.'); };
export class File { constructor() { no(); } exists = false; uri = ''; delete(): void {} create(): void {} write(_t: string): void {} text(): Promise<string> { return no(); } }
export const Paths = { cache: '' };
export const shareAsync = no;
export const getDocumentAsync = no;
