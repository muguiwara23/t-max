// expo-sqlite en la PC: la misma interfaz que usa la app, pero la base vive en Rust (src-tauri/src/db.rs).
import { invoke } from '@tauri-apps/api/core';

export type SQLiteBindValue = string | number | null | boolean | Uint8Array;
type Params = SQLiteBindValue[] | undefined;

const norm = (p: Params) => (p ?? []).map((v) => (v instanceof Uint8Array ? new TextDecoder().decode(v) : v === undefined ? null : v));

export class SQLiteDatabase {
  constructor(public readonly databasePath: string, private readonly name: string) {}

  execAsync(sql: string): Promise<void> {
    return invoke('db_exec', { name: this.name, sql });
  }

  runAsync(sql: string, params?: Params): Promise<{ changes: number; lastInsertRowId: number }> {
    return invoke('db_run', { name: this.name, sql, params: norm(params) });
  }

  getAllAsync<T>(sql: string, params?: Params): Promise<T[]> {
    return invoke<T[]>('db_all', { name: this.name, sql, params: norm(params), first: false });
  }

  async getFirstAsync<T>(sql: string, params?: Params): Promise<T | null> {
    const r = await invoke<T[]>('db_all', { name: this.name, sql, params: norm(params), first: true });
    return r[0] ?? null;
  }

  async withTransactionAsync(fn: () => Promise<void>): Promise<void> {
    await this.execAsync('BEGIN');
    try {
      await fn();
      await this.execAsync('COMMIT');
    } catch (e) {
      await this.execAsync('ROLLBACK').catch(() => {});
      throw e;
    }
  }

  withExclusiveTransactionAsync(fn: (txn: SQLiteDatabase) => Promise<void>): Promise<void> {
    return this.withTransactionAsync(() => fn(this));
  }

  async closeAsync(): Promise<void> {}
}

export async function openDatabaseAsync(name: string): Promise<SQLiteDatabase> {
  const path = await invoke<string>('db_open', { name });
  return new SQLiteDatabase(path, name);
}
