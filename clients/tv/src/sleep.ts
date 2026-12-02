// Temporizador para dormir: después de N minutos la app detiene el video y deja la pantalla en negro
// (la TV puede entonces apagarse sola con su propio ahorro de energía). Vive solo en memoria:
// al cerrar la app se olvida.
const STEPS = [0, 30, 60, 90, 120] as const;

let until: number | null = null;
const listeners = new Set<(until: number | null) => void>();

export function sleepUntil(): number | null {
  return until;
}

export function onSleep(l: (until: number | null) => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function setSleep(minutes: number): void {
  until = minutes > 0 ? Date.now() + minutes * 60000 : null;
  listeners.forEach((l) => l(until));
}

/** Pasa al siguiente paso: apagado → 30 → 60 → 90 → 120 → apagado. */
export function cycleSleep(): void {
  const left = until ? Math.ceil((until - Date.now()) / 60000) : 0;
  const next = STEPS.find((m) => m > left) ?? 0;
  setSleep(next);
}

/** Texto para el botón del menú. */
export function sleepLabel(): string {
  if (!until) return 'Dormir: no';
  const left = Math.max(1, Math.ceil((until - Date.now()) / 60000));
  return `Dormir: ${left} min`;
}
