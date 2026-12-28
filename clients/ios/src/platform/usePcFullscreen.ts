// Pantalla completa de verdad en T-Max PC (cubre todo el monitor). En iPad/iPhone/Android no hace nada (null).
//  - Al abrir un video entra sola (se apaga en Ajustes → Computadora) y al salir la ventana regresa a su tamaño.
//  - Se entra y sale con el botón, con doble clic en el video o con la tecla F.
//  - Mover el ratón muestra los controles; si se queda quieto, el puntero se esconde.
import { useEffect, useRef, useState } from 'react';

import { IS_PC, pc, pcGet } from './pc';

/** id del fondo del reproductor: ahí cuenta el doble clic (no sobre los botones). */
export const PC_VIDEO_BG = 'tmax-video-bg';

// Si la pantalla completa la puso el reproductor, él la quita al cerrarse. Con un respiro, para que al pasar
// de un episodio a otro (se cierra uno y se abre el siguiente) la ventana no brinque.
let ours = false;
let leaving: ReturnType<typeof setTimeout> | undefined;

export function usePcFullscreen(onMouse: () => void): { full: boolean; toggle: () => void } | null {
  const [full, setFull] = useState(false);
  const mouse = useRef(onMouse);
  mouse.current = onMouse;

  const toggle = () => void pc()?.isFullscreen().then((on) => { ours = !on; return pc()?.setFullscreen(!on).then(() => setFull(!on)); }).catch(() => {});

  useEffect(() => {
    if (!IS_PC || typeof window === 'undefined') return;
    const b = pc();
    let alive = true;
    clearTimeout(leaving);
    void b?.isFullscreen().then(async (on) => {
      if (!alive) return;
      if (!on && pcGet('pcAutoFull', '1') === '1') {
        ours = true;
        await b.setFullscreen(true);
      }
      if (alive) setFull(await b.isFullscreen());
    }).catch(() => {});

    const sync = () => void b?.isFullscreen().then((on) => alive && setFull(on)).catch(() => {});
    const onDbl = (e: MouseEvent) => {
      if ((e.target as HTMLElement | null)?.id === PC_VIDEO_BG) toggle();
    };
    const root = document.documentElement;
    let hide: ReturnType<typeof setTimeout> | undefined;
    let last = 0;
    const onMove = (e: MouseEvent) => {
      // El navegador también avisa "movimiento" cuando cambia lo que hay debajo del puntero quieto.
      if (e.movementX === 0 && e.movementY === 0) return;
      root.classList.remove('tmax-sin-puntero');
      clearTimeout(hide);
      hide = setTimeout(() => root.classList.add('tmax-sin-puntero'), 6000);
      const now = Date.now();
      if (now - last > 500) {
        last = now;
        mouse.current();
      }
    };
    window.addEventListener('resize', sync);
    window.addEventListener('dblclick', onDbl);
    window.addEventListener('mousemove', onMove);
    return () => {
      alive = false;
      clearTimeout(hide);
      root.classList.remove('tmax-sin-puntero');
      window.removeEventListener('resize', sync);
      window.removeEventListener('dblclick', onDbl);
      window.removeEventListener('mousemove', onMove);
      clearTimeout(leaving);
      leaving = setTimeout(() => {
        if (ours) void b?.setFullscreen(false).catch(() => {});
        ours = false;
      }, 400);
    };
  }, []);

  return IS_PC ? { full, toggle } : null;
}
