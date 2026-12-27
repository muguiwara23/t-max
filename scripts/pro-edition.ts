// Convierte la copia del Action en T-MaxPro (nunca se guarda en el repositorio).
//   node --experimental-strip-types scripts/pro-edition.ts ios|tv
// Lee el secreto TMAX_PRO_LISTAS (variable de entorno), lo revisa y:
//   1) escribe clients/ios/src/edition.json con las listas (la app las pone al abrir y no deja cambiarlas)
//      y, si existe TMAX_PRO_PLUGINS (secreto o variable), las direcciones de los plugins integrados;
//   2) cambia nombre e identificador en app.json para que conviva con T-Max normal en el mismo aparato.
// NUNCA imprime direcciones, usuarios, contraseñas ni MAC: solo cuántas listas y de qué tipo.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseProConfig, parseProPlugins } from '../clients/ios/src/edition-model.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const target = process.argv[2];
if (target !== 'ios' && target !== 'tv') {
  console.error('Uso: pro-edition.ts ios|tv');
  process.exit(2);
}

const raw = process.env.TMAX_PRO_LISTAS ?? '';
if (!raw.trim()) {
  console.error('::error::Falta el secreto TMAX_PRO_LISTAS (Settings → Secrets and variables → Actions). Ver docs/t-maxpro.md.');
  process.exit(1);
}
let json: unknown;
try {
  json = JSON.parse(raw);
} catch {
  console.error('::error::El secreto TMAX_PRO_LISTAS no es JSON válido (revisa comillas y comas). Ver docs/t-maxpro.md.');
  process.exit(1);
}
let parsed;
try {
  parsed = parseProConfig(json);
} catch (e) {
  // El mensaje solo nombra el campo que falta, nunca su valor.
  console.error(`::error::TMAX_PRO_LISTAS: ${e instanceof Error ? e.message : String(e)}`);
  process.exit(1);
}

// Plugins integrados (opcional): una dirección de manifiesto por línea.
let plugins: string[] = [];
try {
  plugins = parseProPlugins(process.env.TMAX_PRO_PLUGINS ?? '');
} catch (e) {
  console.error(`::error::TMAX_PRO_PLUGINS: ${e instanceof Error ? e.message : String(e)}`);
  process.exit(1);
}

writeFileSync(join(root, 'clients/ios/src/edition.json'), JSON.stringify({ pro: json, proPlugins: plugins }));

const appPath = join(root, target === 'ios' ? 'clients/ios/app.json' : 'clients/tv/app.json');
const app = JSON.parse(readFileSync(appPath, 'utf8'));
const e = app.expo;
if (target === 'ios') {
  e.name = 'T-MaxPro';
  e.slug = 't-max-pro';
  if (e.scheme) e.scheme = 'tmaxpro';
  e.ios.bundleIdentifier = 'com.muguiwara23.tmax.pro';
  e.android.package = 'com.muguiwara23.tmax.pro';
} else {
  e.name = 'T-MaxPro TV';
  e.slug = 't-max-pro-tv';
  if (e.scheme) e.scheme = 'tmaxprotv';
  e.android.package = 'com.muguiwara23.tmax.tv.pro';
}
writeFileSync(appPath, JSON.stringify(app, null, 2) + '\n');

console.log(`T-MaxPro listo (${target}): ${parsed.lists.length} ${parsed.lists.length === 1 ? 'lista' : 'listas'} (${parsed.lists.map((l) => l.type).join(', ')}), ${plugins.length} ${plugins.length === 1 ? 'plugin' : 'plugins'}.`);
