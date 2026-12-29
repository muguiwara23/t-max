// La red la pone Qt. Mismos errores que clients/ios/src/platform/http.ts.
import { AppError, type HttpClient, type HttpResponse } from '../../../../packages/core/src/index.ts';
import { nativo } from './nativo.ts';

export const fetchHttp: HttpClient = {
  get: (r) => new Promise<HttpResponse>((ok, mal) => {
    nativo.pedir(r.url, r.headers ?? {}, r.timeoutMs ?? 30000, (status, body, cabeceras, error) => {
      if (error) mal(new AppError(error === 'tarde' ? 'NET_TIMEOUT' : 'NET_OFFLINE', error === 'tarde' ? 'El servidor no respondió a tiempo.' : 'No se pudo conectar con el servidor.'));
      else ok({ status, headers: JSON.parse(cabeceras || '{}') as Record<string, string>, text: () => Promise.resolve(body) });
    });
  }),
};
