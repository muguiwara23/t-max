// Publicar cada app por separado. Lo usa .github/workflows/publish.yml.
//   node scripts/publicar.mjs revisar ios tv …   → ¿esas versiones ya se publicaron? (antes de compilar)
//   node scripts/publicar.mjs datos ios          → etiqueta y título del Release de esa app
//   node scripts/publicar.mjs avisos <carpeta>   → arma los avisos leyendo lo que DE VERDAD está publicado
// Los avisos (versions.json, altstore.json, tv.json) se calculan desde los Releases: si se borra una versión mala y
// se vuelve a correr sin marcar ninguna app, los avisos regresan solos a la anterior.
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const json = (p) => JSON.parse(readFileSync(p, 'utf8'));

export const APPS = {
  ios: { name: 'iPhone y iPad', title: 'T-Max para iPhone y iPad', file: 'T-Max-ios.ipa', version: () => json('clients/ios/app.json').expo.version, how: 'Archivo .ipa sin firmar: lo firma tu app de instalación.' },
  android: { name: 'Android celular y tablet', title: 'T-Max para Android', file: 'T-Max-android.apk', version: () => json('clients/ios/app.json').expo.version, how: 'Archivo .apk. La app también se actualiza sola.' },
  tv: { name: 'Android TV', title: 'T-Max TV', file: 'T-Max-TV.apk', version: () => json('clients/tv/app.json').expo.version, how: 'Archivo .apk. La TV también se actualiza sola (Ajustes → Buscar actualización).' },
  pc: { name: 'Computadora (Windows, Mac y Linux)', title: 'T-Max PC', file: 'T-Max-PC-Windows.exe', version: () => json('clients/pc/package.json').version, how: 'Windows: .exe · Mac: .dmg · Linux: .AppImage o .deb.' },
  roku: { name: 'Roku', title: 'T-Max para Roku', file: 'T-Max-Roku.zip', version: rokuVersion, how: 'Archivo .zip para el modo desarrollador.' },
};

function rokuVersion() {
  const m = readFileSync('clients/roku/manifest', 'utf8');
  return ['major', 'minor', 'build'].map((k) => new RegExp(`^${k}_version=(\\d+)`, 'm').exec(m)[1]).join('.');
}

export function compareVersions(a, b) {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number));
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
}

/** La versión más nueva publicada de una app. Hasta 1.3.0 todas iban juntas en un solo Release "vX.Y.Z". */
export function newest(app, releases) {
  const { file } = APPS[app];
  let best = null;
  for (const r of releases) {
    if (r.draft) continue;
    const m = /^(?:([a-z]+)-)?v(\d+\.\d+\.\d+)$/.exec(r.tag_name);
    if (!m || (m[1] && m[1] !== app)) continue;
    const asset = r.assets.find((a) => a.name === file);
    if (!asset) continue;
    // En los Releases juntos, la etiqueta es la versión del celular/iPad: la de Roku se lee de su texto.
    let version = m[2];
    if (!m[1] && app === 'roku') version = /T-Max (\d+\.\d+\.\d+) para Roku/.exec(r.body ?? '')?.[1];
    if (!m[1] && (app === 'tv' || app === 'pc')) continue; // la TV siempre tuvo además su propia etiqueta tv-v…
    if (!version) continue;
    if (!best || compareVersions(version, best.version) > 0) {
      best = { version, tag: r.tag_name, page: r.html_url, url: asset.browser_download_url, size: asset.size, date: (r.published_at ?? '').slice(0, 10), notes: m[1] ? notesOf(r.body) : '' };
    }
  }
  return best;
}

/** Por qué no se puede publicar esa versión (null = sí se puede). */
export function cannotPublish(app, version, releases) {
  const last = newest(app, releases);
  const taken = releases.some((r) => r.tag_name === `${app}-v${version}`);
  if (!taken && (!last || compareVersions(version, last.version) > 0)) return null;
  return `${APPS[app].title}: la ${version} no es más nueva que la publicada (${last?.version ?? version}). Hay que subir el número de versión, o desmarcar esa app.`;
}

const MARK = '\n\n---\n';
/** Lo que escribió Arturo al publicar (sin el texto fijo de abajo). */
export function notesOf(body) {
  const b = (body ?? '').replace(/\r/g, '');
  return b.includes(MARK) ? b.slice(0, b.indexOf(MARK)).trim() : '';
}
export const releaseBody = (app, notes) => `${(notes ?? '').trim()}${MARK}${APPS[app].how}`;

/** Archivos de aviso + texto de la página de descargas. `iosBuild` = número de compilación de la IPA publicada. */
export function buildNotices(releases, repo, iosBuild) {
  const now = Object.fromEntries(Object.keys(APPS).map((a) => [a, newest(a, releases)]));
  const { ios, android, tv, roku } = now;
  if (!ios || !android || !tv || !roku) throw new Error('Falta alguna app publicada: no se tocan los avisos.');
  const out = {};

  // Las apps instaladas hasta 1.3.0 solo entienden "app" (un número para iPhone, iPad y Android). Se les da la menor
  // de las dos para no anunciar algo que todavía no existe en su aparato; las nuevas leen su parte en "apps".
  const both = compareVersions(ios.version, android.version) <= 0 ? ios : android;
  out['versions.json'] = {
    app: both.version, roku: roku.version, tv: tv.version, tvApk: tv.url, date: both.date, notes: both.notes, page: both.page,
    android: android.url, ios: ios.url, rokuZip: roku.url,
    apps: Object.fromEntries(Object.entries(now).filter(([, v]) => v).map(([a, v]) => [a, { version: v.version, date: v.date, notes: v.notes, page: v.page, url: v.url }])),
  };
  out['tv.json'] = { tv: tv.version, apk: tv.url, date: tv.date };

  // Fuente con formato AltStore (también la leen FlareStore, SideStore, Feather…).
  const icon = `https://raw.githubusercontent.com/${repo}/main/clients/ios/assets/icon.png`;
  out['altstore.json'] = {
    name: 'T-Max',
    identifier: 'com.muguiwara23.tmax.source',
    subtitle: 'Reproductor de IPTV para la familia',
    description: 'T-Max para iPhone y iPad (IPA sin firmar: tu app de instalación lo firma con tu certificado).',
    iconURL: icon,
    website: `https://github.com/${repo}`,
    tintColor: '#4C8DFF',
    apps: [{
      name: 'T-Max',
      bundleIdentifier: 'com.muguiwara23.tmax',
      developerName: 'Arturo',
      subtitle: 'Reproductor de IPTV',
      localizedDescription: 'Reproductor de IPTV (Xtream, M3U y Stalker) con guía, películas y series, para uso familiar.',
      iconURL: icon,
      tintColor: '#4C8DFF',
      category: 'entertainment',
      versions: [{ version: ios.version, buildVersion: iosBuild, date: ios.date, localizedDescription: ios.notes || `T-Max ${ios.version}`, downloadURL: ios.url, size: ios.size, minOSVersion: '16.4' }],
      appPermissions: { entitlements: [], privacy: {} },
    }],
    news: [],
  };

  const rows = Object.entries(now).filter(([, v]) => v).map(([a, v]) => `| **${APPS[a].name}** | ${v.version} | ${v.date} | [Ver y descargar](${v.page}) |`);
  out['descargas.md'] = ['La versión más nueva de cada app. Cada una se publica por su cuenta.', '', '| App | Versión | Fecha | |', '|---|---|---|---|', ...rows, '',
    'Los archivos de abajo son avisos que leen las apps para saber si hay versión nueva; no hace falta descargarlos.', ''].join('\n');
  return { out, now };
}

// ---------- Solo al correrlo desde el Action ----------

async function github(path, accept = 'application/vnd.github+json') {
  const r = await fetch(`https://api.github.com/repos/${process.env.REPO}/${path}`, { headers: { Accept: accept, ...(process.env.GH_TOKEN ? { Authorization: `Bearer ${process.env.GH_TOKEN}` } : {}) } });
  if (!r.ok) throw new Error(`GitHub respondió ${r.status} en ${path}`);
  return r.json();
}

async function allReleases() {
  const all = [];
  for (let page = 1; ; page++) {
    const part = await github(`releases?per_page=100&page=${page}`);
    all.push(...part);
    if (part.length < 100) return all;
  }
}

async function main([cmd, ...args]) {
  if (cmd === 'datos') {
    const app = APPS[args[0]];
    const v = app.version();
    writeFileSync('cuerpo.md', releaseBody(args[0], process.env.NOTES));
    appendFileSync(process.env.GITHUB_ENV, `TAG=${args[0]}-v${v}\nTITLE=${app.title} ${v}\n`);
  } else if (cmd === 'revisar') {
    const releases = await allReleases();
    let bad = false;
    for (const a of args) {
      const problem = cannotPublish(a, APPS[a].version(), releases);
      bad ||= !!problem;
      console.log(problem ? `::error::${problem}` : `${a}-v${APPS[a].version()}: lista para publicarse.`);
    }
    if (bad) process.exitCode = 1;
  } else if (cmd === 'avisos') {
    const releases = await allReleases();
    const ios = newest('ios', releases);
    const cfg = await github(`contents/clients/ios/app.json?ref=${ios.tag}`, 'application/vnd.github.raw+json');
    const { out } = buildNotices(releases, process.env.REPO, cfg.expo.ios.buildNumber);
    mkdirSync(args[0], { recursive: true });
    for (const [name, v] of Object.entries(out)) writeFileSync(`${args[0]}/${name}`, typeof v === 'string' ? v : JSON.stringify(v, null, 2));
    console.log(out['descargas.md']);
  } else throw new Error(`No conozco "${cmd}".`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv.slice(2));
