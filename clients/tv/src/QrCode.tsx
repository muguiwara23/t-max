// Código QR dibujado con react-native-svg. El cálculo del QR es de "QR Code Generator for JavaScript",
// Copyright (c) 2009 Kazuhiko Arase, licencia MIT (paquete npm qrcode-generator; ver AVISOS-DE-TERCEROS.md).
// "QR Code" es marca registrada de DENSO WAVE INCORPORATED.
import { useMemo } from 'react';
import { View } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';
import qrcode from 'qrcode-generator';

/** QR negro sobre blanco, con margen blanco alrededor (se escanea mejor desde la pantalla de la TV). */
export default function QrCode({ value, size = 180 }: { value: string; size?: number }) {
  const { path, n } = useMemo(() => {
    const qr = qrcode(0, 'M'); // 0 = el tamaño más chico que alcance
    qr.addData(value);
    qr.make();
    const count = qr.getModuleCount();
    let d = '';
    for (let r = 0; r < count; r++) for (let c = 0; c < count; c++) if (qr.isDark(r, c)) d += `M${c + 4} ${r + 4}h1v1h-1z`;
    return { path: d, n: count + 8 }; // 4 módulos de margen por lado
  }, [value]);
  // Cada cuadrito mide un número entero de pixeles: así no aparecen rayitas entre cuadros vecinos.
  const px = Math.max(2, Math.floor(size / n / 2) * 2); // par: también entero en TVs con escala 1.5
  const side = px * n;
  return (
    <View style={{ width: side, height: side, backgroundColor: '#FFFFFF' }}>
      <Svg width={side} height={side} viewBox={`0 0 ${n} ${n}`}>
        <Rect x={0} y={0} width={n} height={n} fill="#FFFFFF" />
        <Path d={path} fill="#000000" />
      </Svg>
    </View>
  );
}
