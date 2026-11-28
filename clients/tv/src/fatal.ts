// Diagnóstico: guarda el primer error de JavaScript (aunque ocurra al cargar el código, antes de
// que exista ninguna pantalla) para mostrarlo en lugar de dejar la TV en negro.
export type Fatal = { message: string; stack?: string; where: string };

let first: Fatal | null = null;
const listeners = new Set<(f: Fatal) => void>();

export function reportFatal(e: unknown, where: string): void {
  const err = e instanceof Error ? e : new Error(String(e));
  if (!first) first = { message: err.message, stack: err.stack, where };
  listeners.forEach((l) => l(first!));
}

export function currentFatal(): Fatal | null {
  return first;
}

export function onFatal(l: (f: Fatal) => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

type EU = { getGlobalHandler: () => (e: unknown, fatal?: boolean) => void; setGlobalHandler: (h: (e: unknown, fatal?: boolean) => void) => void };
export function installGlobalHandler(): void {
  const eu = (globalThis as unknown as { ErrorUtils?: EU }).ErrorUtils;
  if (!eu) return;
  const prev = eu.getGlobalHandler();
  eu.setGlobalHandler((e, isFatal) => {
    reportFatal(e, isFatal ? 'error fatal' : 'error');
    if (!isFatal) prev(e, isFatal);
  });
}
