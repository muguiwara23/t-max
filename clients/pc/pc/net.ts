// ¿Una dirección sale a internet (por Rust) o es de la propia ventana?
//
// OJO, Windows: ahí la página habla con Rust por http://ipc.localhost/… (en Mac y Linux es ipc://localhost/…), y
// Tauri usa el `fetch` global para eso. Si esas llamadas se mandan "por Rust", se llaman a sí mismas sin fin y la
// ventana se cierra con "Out of Memory" (pasó en 0.2.0–0.3.1). Por eso las direcciones internas nunca se desvían.
const INTERNAL = /^https?:\/\/(ipc|tauri|asset)\.localhost(:\d+)?([/?#]|$)/i;

export function goesThroughRust(url: string, pageOrigin: string): boolean {
  if (!/^https?:\/\//i.test(url)) return false;
  if (INTERNAL.test(url)) return false;
  return url !== pageOrigin && !url.startsWith(`${pageOrigin}/`);
}
