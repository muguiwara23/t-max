// Deja en gen/ lo que la app lleva adentro: el núcleo de T-Max (packages/core) en un solo archivo y la letra Manrope.
// "es2016" porque el motor de Qt no entiende async/await: esbuild lo convierte a generadores.
import { cpSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const here = join(dirname(fileURLToPath(import.meta.url)), '..');
mkdirSync(join(here, 'gen'), { recursive: true });
await build({ entryPoints: [join(here, 'js/cerebro.ts')], bundle: true, format: 'iife', target: 'es2016', charset: 'utf8', banner: { js: readFileSync(join(here, 'js/mapa.js'), 'utf8') }, outfile: join(here, 'gen/cerebro.js') });
// Reglas de avance y "qué episodio sigue": las mismas de iPad y TV, para usarlas desde las pantallas.
await build({ entryPoints: [join(here, '../../clients/ios/src/data/vod-mapping.ts')], bundle: true, format: 'iife', globalName: 'Vod', target: 'es2016', charset: 'utf8', outfile: join(here, 'gen/vod.js') });
cpSync(join(here, '../../clients/ios/assets/icon.png'), join(here, 'gen/icono.png'));
for (const [dir, name] of [['400Regular', 'Regular'], ['600SemiBold', 'SemiBold'], ['700Bold', 'Bold']]) {
  cpSync(join(here, `node_modules/@expo-google-fonts/manrope/${dir}/Manrope_${dir}.ttf`), join(here, `gen/Manrope-${name}.ttf`));
}
