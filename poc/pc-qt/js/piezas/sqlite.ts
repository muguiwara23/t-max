// La misma interfaz que usa la app del iPad (expo-sqlite), con la base en Qt (src/base.cpp).
import { nativo } from './nativo.ts';

export type SQLiteBindValue = string | number | null | boolean | Uint8Array;
type Params = SQLiteBindValue[] | undefined;

function correr<T>(modo: 'exec' | 'run' | 'all' | 'uno', sql: string, params: Params): T {
  const r = nativo.sql(modo, sql, params && params.length ? JSON.stringify(params.map((v) => (v === undefined ? null : v))) : '');
  if (r.startsWith('!')) throw new Error(`Base de datos: ${r.slice(1)}`);
  return (r ? JSON.parse(r) : null) as T;
}

let cola: Promise<unknown> = Promise.resolve();

export class SQLiteDatabase {
  execAsync(sql: string): Promise<void> { return intenta(() => correr('exec', sql, undefined)); }
  runAsync(sql: string, params?: Params): Promise<{ changes: number }> { return intenta(() => correr('run', sql, params)); }
  getAllAsync<T>(sql: string, params?: Params): Promise<T[]> { return intenta(() => correr('all', sql, params)); }
  getFirstAsync<T>(sql: string, params?: Params): Promise<T | null> { return intenta(() => correr<T[]>('uno', sql, params)[0] ?? null); }
  /** De una en una: dos transacciones encimadas en la misma conexión fallarían. */
  withTransactionAsync(fn: () => Promise<void>): Promise<void> {
    const turno = cola.then(async () => {
      correr('exec', 'BEGIN', undefined);
      try {
        await fn();
        correr('exec', 'COMMIT', undefined);
      } catch (e) {
        try { correr('exec', 'ROLLBACK', undefined); } catch { /* ya no había transacción */ }
        throw e;
      }
    });
    cola = turno.catch(() => {});
    return turno;
  }
}

/** Muchas filas de una tabla, de mil en mil (en vez de insertMany de db.ts, ver js/preparar.mjs). */
export async function meter(_db: unknown, tabla: string, cols: string[], filas: object[]): Promise<void> {
  for (let i = 0; i < filas.length; i += 1000) {
    const e = nativo.meter(tabla, cols.join(','), JSON.stringify(filas.slice(i, i + 1000)));
    if (e) throw new Error(`Base de datos: ${e}`);
  }
}

function intenta<T>(f: () => T): Promise<T> {
  try { return Promise.resolve(f()); } catch (e) { return Promise.reject(e); }
}

export function openDatabaseAsync(_nombre: string): Promise<SQLiteDatabase> { return Promise.resolve(new SQLiteDatabase()); }
