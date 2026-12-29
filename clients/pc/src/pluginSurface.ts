// Un wid ausente, redondeado, cero o negativo puede abrir una ventana aparte.
export function embeddedOptions(raw: string) {
  const wid = Number(raw);
  if (!/^[1-9][0-9]*$/.test(raw) || !Number.isSafeInteger(wid)) throw Error('Superficie no disponible');
  return {
    wid, vo: 'gpu-next', 'gpu-sw': 'yes', 'force-window': 'no', idle: 'yes',
    'keep-open': 'no', 'input-default-bindings': 'no', 'input-vo-keyboard': 'no',
    'load-scripts': 'no', 'ytdl': 'no', osc: 'no', hwdec: 'auto-safe',
  };
}
