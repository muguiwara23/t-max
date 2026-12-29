// fetch() para lo que lo usa directo (plugins, Trakt, recomendaciones, saltar intro). Solo lo que hace falta.
import { nativo } from './nativo.ts';

class Señal {
  aborted = false;
  private oyen: (() => void)[] = [];
  addEventListener(_t: string, f: () => void): void { this.oyen.push(f); }
  removeEventListener(_t: string, f: () => void): void { this.oyen = this.oyen.filter((x) => x !== f); }
  corta(): void { if (!this.aborted) { this.aborted = true; for (const f of this.oyen) f(); } }
}
class Cortador { signal = new Señal(); abort(): void { this.signal.corta(); } }

function traer(url: string, o: { method?: string; headers?: Record<string, string>; body?: string | null; signal?: Señal } = {}): Promise<unknown> {
  return new Promise((ok, mal) => {
    let listo = false;
    const fin = (f: () => void) => { if (!listo) { listo = true; f(); } };
    const cortada = () => fin(() => { const e = new Error('Se canceló.'); e.name = 'AbortError'; mal(e); });
    if (o.signal?.aborted) return cortada();
    o.signal?.addEventListener('abort', cortada);
    nativo.mandar(o.method ?? 'GET', String(url), o.headers ?? {}, o.body ?? '', 60000, (status, body, cabeceras, error) => fin(() => {
      if (error) return mal(new TypeError('Network request failed'));
      const h = JSON.parse(cabeceras || '{}') as Record<string, string>, a = h[':url'] ?? url;
      delete h[':url'];
      ok({ ok: status >= 200 && status < 300, status, url: a, text: () => Promise.resolve(body), json: () => Promise.resolve().then(() => JSON.parse(body) as unknown),
        headers: { get: (k: string) => h[k.toLowerCase()] ?? null, has: (k: string) => k.toLowerCase() in h, forEach: (f: (v: string, k: string) => void) => { for (const k of Object.keys(h)) f(h[k]!, k); } } });
    }));
  });
}
Object.assign(globalThis as object, { fetch: traer, AbortController: Cortador });
