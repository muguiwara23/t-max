// Atajos de teclado en T-Max PC. En iPad/iPhone/Android no hace nada.
import { useEffect, useRef } from 'react';

import { IS_PC, pc, pcKeys, type PcAction } from './pc';

export function usePcKeys(handlers: Partial<Record<PcAction, () => void>>, enabled = true): void {
  const ref = useRef(handlers);
  ref.current = handlers;
  useEffect(() => {
    if (!IS_PC || !enabled || typeof window === 'undefined') return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      const keys = pcKeys();
      const action = (Object.keys(keys) as PcAction[]).find((a) => keys[a].toLowerCase() === e.key.toLowerCase());
      if (!action) return;
      if (action === 'fullscreen' && !ref.current.fullscreen) {
        e.preventDefault();
        void pc()?.isFullscreen().then((on) => pc()?.setFullscreen(!on));
        return;
      }
      const fn = ref.current[action];
      if (fn) {
        e.preventDefault();
        fn();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [enabled]);
}
