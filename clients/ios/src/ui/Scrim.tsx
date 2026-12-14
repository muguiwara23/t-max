// Degradado negro de lado a lado para que los textos se lean sobre el video (en lugar de una caja).
// Se dibuja con react-native-svg (ya viene en la app): no hace falta otra librería.
import { useId } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

interface Props {
  /** 'bottom': transparente arriba → oscuro abajo. 'top': oscuro arriba → transparente abajo. */
  edge: 'top' | 'bottom';
  /** Opacidad máxima del negro (0–1). */
  strength?: number;
  style?: StyleProp<ViewStyle>;
}

export default function Scrim({ edge, strength = 0.9, style }: Props) {
  const id = 'scrim' + useId().replace(/[^a-zA-Z0-9]/g, '');
  // Curva suave (no lineal): casi nada en el borde claro y sube rápido cerca del texto.
  const stops = edge === 'bottom'
    ? [[0, 0], [0.3, 0.35], [0.65, 0.75], [1, 1]]
    : [[0, 1], [0.5, 0.45], [1, 0]];
  return (
    <View style={[styles.box, style]} pointerEvents="none">
      <Svg width="100%" height="100%" preserveAspectRatio="none">
        <Defs>
          <LinearGradient id={id} x1="0" y1="0" x2="0" y2="1">
            {stops.map(([o, a]) => <Stop key={o} offset={o} stopColor="#000" stopOpacity={a! * strength} />)}
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${id})`} />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { position: 'absolute', left: 0, right: 0 },
});
