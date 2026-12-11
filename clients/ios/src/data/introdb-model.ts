// Partes que se pueden saltar (TheIntroDB): lectura de la respuesta, sin red ni base de datos (se prueba aparte).

export interface SkipSeg {
  kind: 'intro' | 'recap' | 'credits';
  /** Segundos. */
  start: number;
  /** Segundos; null = hasta el final. */
  end: number | null;
}

/** Convierte la respuesta de TheIntroDB a segundos. Se ignora lo que no tenga sentido. */
export function parseSkips(body: unknown): SkipSeg[] {
  const out: SkipSeg[] = [];
  const b = (body ?? {}) as Record<string, unknown>;
  for (const kind of ['intro', 'recap', 'credits'] as const) {
    const list = Array.isArray(b[kind]) ? (b[kind] as { start_ms?: unknown; end_ms?: unknown }[]) : [];
    for (const x of list) {
      const s = typeof x?.start_ms === 'number' ? x.start_ms / 1000 : x?.start_ms === null ? 0 : NaN;
      const e = typeof x?.end_ms === 'number' ? x.end_ms / 1000 : x?.end_ms === null ? null : NaN;
      if (!Number.isFinite(s) || s < 0) continue;
      if (e !== null && (!Number.isFinite(e) || e <= s + 2)) continue;
      // Créditos "hasta el final" que empiezan en 0 serían todo el video: no.
      if (e === null && s === 0) continue;
      out.push({ kind, start: s, end: e });
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

/** La parte en la que está el video ahora (deja de ofrecerse 1 s antes de terminar). */
export function activeSkip(segs: SkipSeg[], t: number, duration: number): SkipSeg | null {
  for (const s of segs) {
    const end = s.end ?? (duration > 0 ? duration : Infinity);
    if (t >= s.start && t < end - 1) return s;
  }
  return null;
}
