// Tamaños de letra para TV. La app del celular usa tamaños pensados para verse de cerca; en una
// TV 1080p (960×540 puntos) esos mismos números se ven casi al doble. Estos valores se acercan a lo
// que usan las apps de TV (ARVIO: nombres de canal 12, filas de 32–40 puntos).
// Se aplican una vez al arrancar, antes de dibujar, y afectan a todos los textos compartidos.
import { type } from '@shared/theme';

const tv: Record<string, [number, number]> = {
  display: [22, 28],
  title: [16, 21],
  body: [13, 18],
  label: [12, 16],
  caption: [11, 14],
};

for (const k of Object.keys(tv)) {
  if (k in type) (type as unknown as Record<string, [number, number]>)[k] = tv[k]!;
}

/** Medidas de la pantalla de TV (en puntos; una TV 1080p mide 960×540). */
export const TV = {
  pad: 14,
  railW: 44,
  headerH: 26,
  groupsW: 146,
  gap: 10,
  previewW: 400,
  previewH: 225,
  rowH: 40,
  chanW: 210,
  timeH: 22,
  pxPerMin: 4,
};
