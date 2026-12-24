// HttpClient del núcleo para la PC. Dentro de la app (Tauri) las peticiones salen de Rust: sin las reglas del
// navegador (CORS) y con User-Agent/Cookie propios, que Stalker necesita. Directo de la PC a los servidores de la
// persona: no hay servidores de T-Max en medio.
import { AppError, type HttpClient, type HttpRequest, type HttpResponse } from '@tmax/core';
import { fetch as tauriFetch } from '@tauri-apps/plugin-http';

const inTauri = () => typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

export const pcHttp: HttpClient = {
  async get(req: HttpRequest): Promise<HttpResponse> {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), req.timeoutMs ?? 30000);
    try {
      const f = inTauri() ? tauriFetch : window.fetch.bind(window);
      const res = await f(req.url, { method: 'GET', headers: req.headers, signal: ctrl.signal });
      const headers: Record<string, string> = {};
      res.headers.forEach((v, k) => {
        headers[k.toLowerCase()] = v;
      });
      return { status: res.status, headers, text: () => res.text() };
    } catch (e: unknown) {
      if (e instanceof Error && e.name === 'AbortError') throw new AppError('NET_TIMEOUT', 'El servidor no respondió a tiempo.');
      throw new AppError('NET_OFFLINE', 'No se pudo conectar con el servidor.');
    } finally {
      clearTimeout(timer);
    }
  },
};

/** Cliente que añade el User-Agent propio de la lista (si tiene). */
export function withUserAgent(http: HttpClient, ua: string | undefined): HttpClient {
  if (!ua) return http;
  return { get: (req) => http.get({ ...req, headers: { 'User-Agent': ua, ...(req.headers ?? {}) } }) };
}
