// Teclas del control remoto. Se leen directo de Android (módulo nativo de T-Max TV), igual que en
// las apps nativas de TV: así OK, flechas, Menú, CH± y números llegan aunque no haya botones en
// pantalla (por ejemplo, con el video a pantalla completa).
import { useEffect, useRef } from 'react';
import { useTVEventHandler } from 'react-native';

import { TmaxTv } from '../modules/tmax-tv';

export type RemoteKey =
  | 'up' | 'down' | 'left' | 'right' | 'select' | 'menu' | 'info' | 'guide'
  | 'chUp' | 'chDown' | 'playPause' | 'play' | 'pause' | 'last'
  | '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9';

export interface RemoteEvent {
  key: RemoteKey;
  action: 'down' | 'up';
  /** 0 = primera pulsación; 1 o más = la tecla sigue apretada ("mantener"). */
  repeat: number;
}

/** La última tecla recibida, para la información técnica. */
export let lastKey = '';

/**
 * Qué teclas son solo de la app: 'none' · 'select' (solo OK; en la guía, para distinguir OK de
 * "mantener OK") · 'all' (flechas y OK; pantalla completa, para que no muevan la selección de Android).
 */
/** 'selectH' = OK y ← → (para recorrer la programación en la guía); ↑ ↓ las maneja Android. */
export function setCapture(mode: 'none' | 'select' | 'selectH' | 'all'): void {
  try {
    TmaxTv?.setCapture(mode === 'all' ? 2 : mode === 'selectH' ? 3 : mode === 'select' ? 1 : 0);
  } catch {
    // sin módulo nativo: no hay nada que capturar
  }
}

const TV_NAMES: Record<string, RemoteKey> = {
  up: 'up', down: 'down', left: 'left', right: 'right', select: 'select', menu: 'menu', info: 'info',
  channelUp: 'chUp', channelDown: 'chDown', playPause: 'playPause', play: 'play', pause: 'pause',
};

export function useRemote(handler: (e: RemoteEvent) => void): void {
  const ref = useRef(handler);
  ref.current = handler;

  useEffect(() => {
    if (!TmaxTv) return;
    const sub = TmaxTv.addListener('onKey', (e) => {
      lastKey = `${e.key} ${e.action}${e.repeat ? ` ×${e.repeat}` : ''}`;
      if (e.key === 'back') return; // Atrás va por BackHandler; "mantener Atrás" por useBackHold
      ref.current({ key: e.key as RemoteKey, action: e.action, repeat: e.repeat });
    });
    return () => sub.remove();
  }, []);

  // Respaldo si el módulo nativo no está (no debería pasar en la TV).
  useTVEventHandler((e) => {
    if (TmaxTv) return;
    const key = TV_NAMES[e.eventType];
    if (!key) return;
    const a = (e as { eventKeyAction?: number }).eventKeyAction;
    ref.current({ key, action: a === 1 ? 'up' : 'down', repeat: 0 });
  });
}

/**
 * Distingue "OK" de "mantener OK" usando las repeticiones de Android (la primera llega ~0.5 s
 * después de apretar). Ambas acciones se hacen al SOLTAR la tecla, para que ese "soltar" no
 * active por accidente lo que se acaba de abrir.
 */
export function makeHold(onShort: () => void, onLong: () => void, onHoldStart?: () => void) {
  let long = false;
  let pressed = false;
  return (e: RemoteEvent): boolean => {
    if (e.key !== 'select') return false;
    if (e.action === 'down') {
      if (e.repeat === 0) {
        pressed = true;
        long = false;
      } else if (pressed && !long) {
        long = true;
        onHoldStart?.();
      }
    } else if (pressed) {
      pressed = false;
      if (long) onLong();
      else onShort();
    }
    return true;
  };
}

/**
 * "Mantener Atrás": avisa una vez cuando Atrás lleva un momento presionado (la primera repetición de
 * Android). Devuelve la hora del último aviso, para que el BackHandler ignore el "soltar" que sigue.
 */
export function useBackHold(onHold: () => void): { lastAt: { current: number } } {
  const ref = useRef(onHold);
  ref.current = onHold;
  const lastAt = useRef(0);
  const fired = useRef(false);
  useEffect(() => {
    if (!TmaxTv) return;
    const sub = TmaxTv.addListener('onKey', (e) => {
      if (e.key !== 'back') return;
      if (e.action === 'up') {
        fired.current = false;
        return;
      }
      if (e.repeat >= 1 && !fired.current) {
        fired.current = true;
        lastAt.current = Date.now();
        ref.current();
      }
    });
    return () => sub.remove();
  }, []);
  return { lastAt };
}
