// Abrir y guardar archivos. En la app (Tauri) usa los diálogos del sistema; en el navegador (solo para
// desarrollo) usa el selector de archivos y una descarga.
import { ask as tauriAsk, open as tauriOpen, save as tauriSave } from '@tauri-apps/plugin-dialog';
import { readTextFile, writeTextFile } from '@tauri-apps/plugin-fs';

const inTauri = () => typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

export async function openJsonFile(): Promise<string | null> {
  if (inTauri()) {
    const path = await tauriOpen({ multiple: false, directory: false, filters: [{ name: 'Respaldo de T-Max', extensions: ['json'] }] });
    if (!path || Array.isArray(path)) return null;
    return readTextFile(path);
  }
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.onchange = () => {
      const f = input.files?.[0];
      if (!f) return resolve(null);
      f.text().then(resolve, () => resolve(null));
    };
    input.click();
  });
}

/** Devuelve dónde se guardó (o el nombre, en el navegador); null si la persona canceló. */
export async function saveJsonFile(name: string, text: string): Promise<string | null> {
  if (inTauri()) {
    const path = await tauriSave({ defaultPath: name, filters: [{ name: 'Respaldo de T-Max', extensions: ['json'] }] });
    if (!path) return null;
    await writeTextFile(path, text);
    return path;
  }
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return name;
}

export async function confirmDialog(message: string, title = 'T-Max PC'): Promise<boolean> {
  if (inTauri()) return tauriAsk(message, { title, kind: 'warning', okLabel: 'Sí', cancelLabel: 'Cancelar' });
  return window.confirm(message);
}

export function stamp(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}
