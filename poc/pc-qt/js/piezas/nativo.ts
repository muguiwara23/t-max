// Lo que Qt le presta al cerebro (src/cerebro.h, clase Trabajador).
export interface Nativo {
  pedir(url: string, headers: Record<string, string>, timeoutMs: number, onFin: (status: number, body: string, cabeceras: string, error: string) => void): void;
  /** Resultado en JSON; si empieza con "!", es un error. */
  sql(modo: string, sql: string, params: string): string;
  /** INSERT OR REPLACE de un arreglo de objetos. Contesta el error, o "". */
  meter(tabla: string, cols: string, filas: string): string;
  llave(modo: 'leer' | 'poner' | 'borrar', nombre: string, valor: string): string;
  despues(ms: number, f: () => void): number;
  cancelar(id: number): void;
  /** Baja y lee una guía XMLTV en C++ (.gz también). Contesta sus canales [[id, [nombres], logo]]. */
  guia(fuente: string, url: string, headers: Record<string, string>, desde: number, hasta: number, minutos: number, onFin: (canales: string, error: string) => void): void;
  /** Programas de la guía guardada cuyo título contiene el texto: [[epgId, título, descripción, inicio, fin]]. */
  buscarGuia(fuente: string, texto: string, cuantos: number): string;
  olvidarGuia(fuente: string): void;
  /** {y, mo, d, h, mi} de un instante en una zona horaria; "" si no la conoce. */
  partes(ms: number, zona: string): string;
  readonly zona: string;
  contesta(id: number, json: string, error: string): void;
  /** Avisos sin que nadie pregunte: "progreso", "recordatorio"… */
  avisa(que: string, json: string): void;
}
declare const nativo: Nativo;
const n = nativo;
export { n as nativo };
