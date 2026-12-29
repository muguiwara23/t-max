// En el iPad cada plugin corre en una WebView invisible; aquí, en una caja de QuickJS (src/cajas.cpp). Quien las
// administra es el mismo runtime.ts de siempre: esto solo abre, cierra y pasa los mensajes.
import { handleBoxMessage, onBoxes } from '../../../../clients/ios/src/plugins/runtime.ts';
import { SANDBOX_RUNTIME } from '../../../../clients/ios/src/plugins/sandbox.ts';
import { nativo } from './nativo.ts';

export function encenderCajas(): void {
  const abiertas = new Set<string>();
  nativo.cajas((clave, texto) => handleBoxMessage(clave, texto, (s) => nativo.cajaMandar(clave, s)));
  onBoxes((l) => {
    const ahora = l.map((x) => x.key);
    for (const k of [...abiertas]) if (!ahora.includes(k)) { abiertas.delete(k); nativo.cajaCerrar(k); }
    for (const k of ahora) if (!abiertas.has(k)) { abiertas.add(k); nativo.cajaAbrir(k, SANDBOX_RUNTIME); }
  });
}
