// Deja en gen/ lo que la app lleva adentro: el núcleo de T-Max (packages/core) en un solo archivo y la letra Manrope.
// "es2016" porque el motor de Qt no entiende async/await: esbuild lo convierte a generadores.
import { cpSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const here = join(dirname(fileURLToPath(import.meta.url)), '..');
mkdirSync(join(here, 'gen'), { recursive: true });
// Lo que en el iPad es del aparato (base de datos, red, avisos…) aquí lo pone Qt: se cambia al armar, sin tocar el original.
const pieza = (n) => join(here, 'js/piezas', n);
const CAMBIOS = [
  [/^expo-sqlite$/, 'sqlite.ts'], [/^expo-secure-store$/, 'llaves.ts'], [/^react-native$/, 'rn.ts'], [/^@tmax\/core$/, 'core.ts'],
  [/\/platform\/http$/, 'http.ts'], [/\/platform\/notify$/, 'avisos.ts'], [/\/plugins\/runtime$/, 'plugins.ts'], [/^expo-/, 'vacio.ts'],
];
const piezas = {
  name: 'piezas',
  setup(b) {
    for (const [cual, por] of CAMBIOS) b.onResolve({ filter: cual }, () => ({ path: pieza(por) }));
    // Guardar miles de filas: el motor de Qt tardaba casi un minuto armando las órdenes. Se le pasan a C++ de golpe.
    b.onLoad({ filter: /ios[\\/]src[\\/]data[\\/]db\.ts$/ }, (a) => {
      const t = readFileSync(a.path, 'utf8'), de = t.indexOf('export async function insertMany'), hasta = t.indexOf('\n}\n', de);
      if (de < 0 || hasta < 0) throw new Error('Cambió insertMany en db.ts: revisar js/preparar.mjs');
      return { loader: 'ts', contents: `import { meter as insertMany } from 'expo-sqlite';\nexport { insertMany };\n${t.slice(0, de)}${t.slice(hasta + 3)}` };
    });
    b.onResolve({ filter: /^@shared\// }, (a) => ({ path: join(here, '../../clients/ios/src', a.path.slice(8)) + '.ts' }));
  },
};
await build({ entryPoints: [join(here, 'js/cerebro.ts')], bundle: true, format: 'iife', target: 'es2016', charset: 'utf8', plugins: [piezas], banner: { js: readFileSync(join(here, 'js/mapa.js'), 'utf8') }, outfile: join(here, 'gen/cerebro.js') });
// Reglas de avance y "qué episodio sigue": las mismas de iPad y TV, para usarlas desde las pantallas.
await build({ entryPoints: [join(here, '../../clients/ios/src/data/vod-mapping.ts')], bundle: true, format: 'iife', globalName: 'Vod', target: 'es2016', charset: 'utf8', outfile: join(here, 'gen/vod.js') });
cpSync(join(here, '../../clients/ios/assets/icon.png'), join(here, 'gen/icono.png'));
for (const [dir, name] of [['400Regular', 'Regular'], ['600SemiBold', 'SemiBold'], ['700Bold', 'Bold']]) {
  cpSync(join(here, `node_modules/@expo-google-fonts/manrope/${dir}/Manrope_${dir}.ttf`), join(here, `gen/Manrope-${name}.ttf`));
}
