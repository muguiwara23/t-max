// expo-file-system en la PC. La app usa la interfaz "nueva" (File/Directory/Paths), que es síncrona; en la PC los
// archivos se tocan desde Rust (asíncrono). Por eso: lo que se escribe se recuerda en memoria al instante y se guarda
// en disco por detrás, y "existe/tamaño" salen de una lista que se refresca sola cada pocos segundos.
import { invoke } from '@tauri-apps/api/core';

let DATA = '';
let CACHE = '';
const SEP = () => (DATA.includes('\\') ? '\\' : '/');

/** Lo llama pc/bootstrap.ts antes de abrir la app. */
export function setAppDirs(data: string, cache: string): void {
  DATA = data;
  CACHE = cache;
}

const join = (a: string, b: string) => (a.endsWith('/') || a.endsWith('\\') ? a + b : a + SEP() + b);
const toUri = (p: string) => 'file://' + encodeURI(p.replace(/\\/g, '/'));
export function pathOf(uri: string): string {
  if (!uri.startsWith('file://')) return uri;
  let p = decodeURI(uri.slice('file://'.length));
  if (/^\/[A-Za-z]:\//.test(p)) p = p.slice(1); // file:///C:/… → C:/…
  return p;
}

const stats = new Map<string, { exists: boolean; size: number }>();
const pending = new Map<string, string>();
const watched = new Set<string>();
export const pendingText = (path: string) => pending.get(path);

async function refresh(path: string): Promise<void> {
  try {
    const s = await invoke<{ exists: boolean; size: number }>('fs_stat', { path });
    stats.set(path, { exists: s.exists, size: s.size });
  } catch {
    /* sin cambios */
  }
}
setInterval(() => {
  for (const p of watched) void refresh(p);
}, 3000);

function watch(path: string) {
  if (!watched.has(path)) {
    watched.add(path);
    void refresh(path);
  }
}

type Parent = Directory | File | string;
const base = (p: Parent) => (typeof p === 'string' ? pathOf(p) : p.path);

export class Directory {
  readonly path: string;
  constructor(parent: Parent, ...names: string[]) {
    this.path = names.reduce((acc, n) => join(acc, n), base(parent));
    watch(this.path);
  }
  get uri(): string {
    return toUri(this.path);
  }
  get name(): string {
    return this.path.split(/[\\/]/).pop() ?? '';
  }
  get exists(): boolean {
    return stats.get(this.path)?.exists ?? false;
  }
  create(_opts?: { intermediates?: boolean; idempotent?: boolean }): void {
    stats.set(this.path, { exists: true, size: 0 });
    void invoke('fs_mkdir', { path: this.path });
  }
  delete(): void {
    stats.set(this.path, { exists: false, size: 0 });
    void invoke('fs_remove', { path: this.path });
  }
}

export class File {
  readonly path: string;
  constructor(parent: Parent, ...names: string[]) {
    this.path = names.reduce((acc, n) => join(acc, n), base(parent));
    if (!this.path.startsWith('blob:') && !this.path.startsWith('data:') && !/^https?:/.test(this.path)) watch(this.path);
  }
  get uri(): string {
    return /^(blob|data|https?):/.test(this.path) ? this.path : toUri(this.path);
  }
  get name(): string {
    return this.path.split(/[\\/]/).pop() ?? '';
  }
  get exists(): boolean {
    return pending.has(this.path) || (stats.get(this.path)?.exists ?? false);
  }
  get size(): number | null {
    const t = pending.get(this.path);
    if (t !== undefined) return t.length;
    return stats.get(this.path)?.size ?? null;
  }
  create(_opts?: { overwrite?: boolean; intermediates?: boolean }): void {
    stats.set(this.path, { exists: true, size: 0 });
    void invoke('fs_write_text', { path: this.path, text: '' });
  }
  write(text: string): void {
    pending.set(this.path, text);
    void invoke('fs_write_text', { path: this.path, text }).then(() => {
      if (pending.get(this.path) === text) pending.delete(this.path);
      stats.set(this.path, { exists: true, size: text.length });
    });
  }
  async text(): Promise<string> {
    if (pending.has(this.path)) return pending.get(this.path)!;
    if (/^(blob|data):/.test(this.path)) return (await (globalThis as { __tmaxNativeFetch?: typeof fetch }).__tmaxNativeFetch!(this.path)).text();
    return invoke<string>('fs_read_text', { path: this.path });
  }
  delete(): void {
    pending.delete(this.path);
    stats.set(this.path, { exists: false, size: 0 });
    void invoke('fs_remove', { path: this.path });
  }
}

export const Paths = {
  get document(): Directory {
    return new Directory(join(DATA, 'documents'));
  },
  get cache(): Directory {
    return new Directory(CACHE);
  },
};
