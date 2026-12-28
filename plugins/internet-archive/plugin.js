// Plugin de T-Max: Internet Archive (archive.org) — películas y animación clásica de dominio público.
//
// Adaptado de kino-plugin-archive (https://github.com/kinotvapp/kino-plugin-archive, commit f56df3a):
//   Copyright 2026 kinotvapp — Licencia Apache 2.0 (ver LICENSE-APACHE-2.0 y NOTICE en esta carpeta).
// Cambios para T-Max (2026-12-27): API de T-Max (tmax.register / tmax.fetch / tmax.settings) en lugar de la de la
// app original; la búsqueda recibe solo el texto escrito; una dirección propia que es un solo item con varios
// videos se muestra como serie (sus videos son los episodios); sin pantalla propia (T-Max dibuja las suyas);
// funciones de orden por parecido copiadas del SDK original (sdk/kino-rank.mjs, misma licencia); si una ficha trae la misma
// película en varias calidades, se elige la mejor.
//
// Sitios: archive.org y *.archive.org (las descargas redirigen a un nodo de almacenamiento de archive.org).

const BASE = "https://archive.org";
const FIELDS = ["identifier", "title", "year", "description", "subject"];
const VALID_ID = /^[A-Za-z0-9._-]{1,100}$/;
const PLAYABLE_EXT = /\.(mp4|m4v|webm)$/i;
const SUBTITLE_EXT = /\.(vtt|srt)$/i;
// Archivos reproducibles preferidos, el mejor primero (campo "format" de archive.org, en minúsculas).
const FORMAT_RANK = ["h.264", "h.264 hd", "mpeg4", "512kb mpeg4"];
// Solo items que tienen un video reproducible (algunos conservan el tipo "movies" pero ya no tienen video).
const PLAYABLE = 'format:("h.264" OR "MPEG4" OR "512Kb MPEG4" OR "h.264 HD" OR "WebM")';
const MOVIES = "mediatype:(movies) AND " + PLAYABLE;
// Dominio público POR EDAD, nunca por lo que diga quien lo subió: en EE. UU. una obra queda libre el 1 de enero,
// 96 años después de su estreno. Desde 1912 (lo anterior mezcla material que no conviene mostrar).
const FREE_BY_AGE = "year:[1912 TO " + (new Date().getFullYear() - 96) + "]";
// Revisados uno por uno por el autor original (2026-12-26): anteriores a 1912 o con derechos no renovados.
const CHECKED = [
  "le-voyage-dans-la-lune-1902-georges-melies", "The_Impossible_Voyage", "TheGreatTrainRobbery1903_201307", "Frankenstein_1910",
  "his_girl_friday", "doa_1949", "Detour", "TheStranger_0", "suddenly", "angel_and_the_badman", "meet_john_doe", "NothingSacred", "AStarIsBorn",
  "penny_serenade", "royal_wedding", "The_Little_Shop_of_Horrors.mpeg", "gullivers_travels1939", "BeatTheDevil1953", "kansascityconfidencial",
  "Martha_Ivers", "fathers-little-dividend-1951_202402",
];
const PUBLIC_DOMAIN = "((" + FREE_BY_AGE + " AND licenseurl:(*publicdomain*)) OR (" + FREE_BY_AGE + " AND -licenseurl:[* TO *]) OR identifier:(" + CHECKED.map((id) => '"' + id + '"').join(" OR ") + "))";
const NOT_ADULT = 'NOT subject:(sex OR sexy OR erotic OR erotica OR nudity OR nudist OR nude OR adult OR porn OR exploitation OR xxx) AND NOT title:(sex OR sexy OR erotic OR nude OR nudist OR porn OR xxx) AND NOT creator:("Johann Schwarzer")';
// Libres por edad pero fuera: personajes que siguen siendo marcas, títulos racistas y recopilaciones que los mezclan.
const LEFT_OUT = 'NOT title:(mickey OR disney OR sigmaboat OR "steamboat willie" OR "plane crazy" OR "barn dance" OR "gallopin gaucho" OR sprague OR bosko OR "congo jazz" OR "hold anything" OR "sinkin in the bathtub" OR "box car blues" OR "booze hangs high" OR cannibals OR "birth of a nation" OR "uncle tom" OR "africa speaks" OR ingagi OR haxan) AND NOT identifier:(*publicdomainanimation)';
// Esto aplica a las filas propias del plugin, no a las direcciones que agregue cada quien.
const CURATED = " AND " + MOVIES + " AND " + PUBLIC_DOMAIN + " AND " + NOT_ADULT + " AND " + LEFT_OUT;
const FILMS = "collection:(feature_films)" + CURATED;
const CARTOONS = "collection:(animationandcartoons)" + CURATED;

// ---- orden por parecido (del SDK original: sdk/kino-rank.mjs, Apache 2.0) ----------------------------------------

function foldAccents(text) {
  return typeof text.normalize === "function" ? text.normalize("NFKD").replace(/[\u0300-\u036f]/g, "") : text;
}
// Palabras de 3+ letras, sin acentos: las de 1-2 letras ("el", "de", "of") hacen parecer iguales títulos distintos.
function titleTokens(text) {
  const plain = foldAccents(String(text || "").toLowerCase());
  return new Set((plain.match(/[a-z0-9]+/g) || []).filter((w) => w.length > 2));
}
function sharedCount(a, b) {
  let n = 0;
  for (const t of a) if (b.has(t)) n++;
  return n;
}
function sortBySimilarity(items, query) {
  const requested = [].concat(query).filter((q) => typeof q === "string" && q).map(titleTokens).filter((t) => t.size > 0);
  if (requested.length === 0) return items;
  return items
    .map((item, index) => ({ item, index, score: Math.max(...requested.map((r) => sharedCount(r, titleTokens(item.title)))) }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((x) => x.item);
}
// Fuera los casi-parecidos: un título debe llevar la mayoría (60 %) de las palabras de lo buscado.
function filterRelevant(items, query) {
  const forms = [].concat(query).filter((q) => typeof q === "string" && q).map(titleTokens).filter((t) => t.size > 0);
  if (forms.length === 0) return items;
  return items.filter((item) => {
    const of = titleTokens(item.title);
    return forms.some((form) => sharedCount(form, of) / form.size >= 0.6);
  });
}
// Se busca la "cabeza" del título (hasta ":" o ","): archive.org exige todas las palabras.
function shortQuery(query) {
  const text = String(query || "").trim();
  const head = text.split(/[:,|–—]/)[0].trim();
  return head.length >= 3 ? head : text;
}

// ---- archive.org ---------------------------------------------------------------------------------------------------

function advancedUrl(query, rows, page = 1, sort = "downloads desc") {
  const parts = ["q=" + encodeURIComponent(query)];
  for (const f of FIELDS) parts.push("fl%5B%5D=" + f);
  parts.push("sort%5B%5D=" + encodeURIComponent(sort), "rows=" + rows, "page=" + page, "output=json");
  return BASE + "/advancedsearch.php?" + parts.join("&");
}

async function getJson(url) {
  const r = await tmax.fetch(url);
  if (!r.ok) throw new Error("archive.org respondió " + r.status);
  return r.json();
}

function first(v) {
  return Array.isArray(v) ? v[0] : v;
}

function toItem(doc, type = "movie") {
  const description = [].concat(doc.description || []).join(" ").replace(/<[^>]*>/g, "").trim();
  const subjects = [].concat(doc.subject || []).filter((x) => typeof x === "string").slice(0, 3);
  return {
    id: doc.identifier,
    type,
    title: String(first(doc.title) || doc.identifier),
    year: doc.year ? parseInt(String(first(doc.year)), 10) || null : null,
    poster: BASE + "/services/img/" + encodeURIComponent(doc.identifier),
    description: description ? description.slice(0, 600) : null,
    genres: subjects,
  };
}

async function docs(query, rows, page = 1, sort) {
  const data = await getJson(advancedUrl(query, rows, page, sort));
  // Una búsqueda que archive.org no entiende contesta 200 con {"error": …}.
  if (!data.response) throw new Error("archive.org no entendió la búsqueda");
  return data.response.docs.filter((d) => VALID_ID.test(d.identifier));
}

// ---- direcciones propias (Ajustes → Plugins → opciones del plugin) ------------------------------------------------
const NEWEST = "addeddate desc";

// Una dirección: colección o item (archive.org/details/<id>) o búsqueda (archive.org/search?query=…). Otra cosa no.
function parseSource(raw) {
  const text = String(raw || "").trim();
  if (!text) return null;
  const m = /^https?:\/\/([a-z0-9.-]+)(\/[^?#]*)?(\?[^#]*)?/i.exec(text);
  if (!m) return null;
  const host = m[1].toLowerCase();
  if (host !== "archive.org" && !host.endsWith(".archive.org")) return null;
  const path = m[2] || "/";
  const details = /^\/details\/([^/?#]+)/.exec(path);
  if (details) {
    const id = decodeURIComponent(details[1]);
    return VALID_ID.test(id) ? { kind: "details", id } : null;
  }
  if (path === "/search" && m[3]) {
    const params = {};
    for (const pair of m[3].slice(1).split("&")) {
      const [k, v = ""] = pair.split("=");
      try {
        params[decodeURIComponent(k)] = decodeURIComponent(v.replace(/\+/g, " "));
      } catch {
        // parámetro mal escrito: se ignora
      }
    }
    const q = String(params.query || params.q || "").trim();
    if (q) return { kind: "search", query: q };
  }
  return null;
}

const SLOTS = 3;
function sources() {
  const out = [];
  for (let i = 1; i <= SLOTS; i++) {
    const s = parseSource(tmax.settings.get("url" + i));
    if (s) out.push({ ...s, key: "src" + i, category: String(tmax.settings.get("cat" + i) || "").trim().slice(0, 60) });
  }
  return out;
}

// Una dirección de "details" lista los videos de una colección o, si no hay nada dentro, ese único item.
const scopes = new Map();
async function scopeInfo(source) {
  if (source.kind === "search") return { query: "(" + source.query + ") AND " + MOVIES, item: false };
  if (!scopes.has(source.key)) {
    const collection = "collection:(" + source.id + ") AND " + MOVIES;
    const inside = await docs(collection, 1);
    scopes.set(source.key, inside.length ? { query: collection, item: false } : { query: "identifier:(" + source.id + ") AND mediatype:(movies)", item: true });
  }
  return scopes.get(source.key);
}

// Un item con varios videos se muestra como serie: cada video es un episodio.
async function cardsOf(found, sourceList) {
  const itemIds = new Set();
  for (const s of sourceList) if (s.kind === "details" && (await scopeInfo(s)).item) itemIds.add(s.id);
  return found.map((d) => toItem(d, itemIds.has(d.identifier) ? "series" : "movie"));
}

async function titleOf(source) {
  if (source.kind === "search") return ("Búsqueda: " + source.query).slice(0, 80);
  try {
    const data = await getJson(BASE + "/metadata/" + encodeURIComponent(source.id) + "/metadata");
    const title = first(data && data.result && data.result.title);
    if (title) return String(title).slice(0, 80);
  } catch (e) {
    tmax.log("sin título para", source.id, e.message);
  }
  return source.id;
}

// Filas de las direcciones: las que comparten categoría van juntas; sin categoría, cada una es su propia fila.
function ownRows() {
  const out = [];
  const byCategory = new Map();
  for (const s of sources()) {
    if (!s.category) {
      out.push({ key: s.key, title: null, sources: [s] });
      continue;
    }
    const name = s.category.toLowerCase();
    if (!byCategory.has(name)) {
      const row = { key: "cat" + s.key.slice(3), title: s.category, sources: [] };
      byCategory.set(name, row);
      out.push(row);
    }
    byCategory.get(name).sources.push(s);
  }
  return out;
}

async function queryOf(sourceList) {
  const list = [];
  for (const s of sourceList) list.push((await scopeInfo(s)).query);
  return list.length === 1 ? list[0] : list.map((x) => "(" + x + ")").join(" OR ");
}

// Solo letras, números y apóstrofos dentro de palabras: lo demás puede ser sintaxis de búsqueda de archive.org
// (también las palabras and/or/not). Sin "lookbehind" en las expresiones: iPads con iOS viejo no lo entienden.
function cleanTitle(raw) {
  return String(raw || "")
    .replace(/[^\p{L}\p{M}\p{N}' ]+/gu, " ")
    .split(/\s+/)
    .map((w) => w.replace(/^'+|'+$/g, ""))
    .filter((w) => w && !/^(and|or|not)$/i.test(w))
    .join(" ");
}

function squash(text) {
  return foldAccents(String(text || "").toLowerCase()).replace(/[^a-z0-9]/g, "");
}

// ---- lo que T-Max le pide al plugin --------------------------------------------------------------------------------

async function search(q) {
  const text = cleanTitle(shortQuery(q));
  if (!squash(text)) return [];
  const titleQuery = "title:(" + text + ")";
  const out = [];
  const seen = new Set();
  // Primero lo que está en las direcciones propias, en el orden de archive.org (no se filtra).
  const mine = sources();
  if (mine.length) {
    try {
      const hits = await docs(titleQuery + " AND (" + (await queryOf(mine)) + ")", 25);
      for (const card of await cardsOf(hits, mine)) {
        if (seen.has(card.id)) continue;
        seen.add(card.id);
        out.push(card);
      }
    } catch (e) {
      tmax.log("búsqueda en direcciones propias falló", e.message);
    }
  }
  const found = (await docs(titleQuery + " AND " + FILMS, 25)).filter((d) => !seen.has(d.identifier)).map((d) => toItem(d));
  const titles = [q, text];
  const exact = new Set(titles.map(squash).filter(Boolean));
  const relevant = new Set(filterRelevant(found, titles));
  const kept = found.filter((item) => relevant.has(item) || exact.has(squash(item.id)));
  return out.concat(sortBySimilarity(kept, titles));
}

// Filas del inicio; su id también es el de "Ver más".
const ROWS = [
  { id: "films", title: "Películas de dominio público", query: FILMS },
  { id: "cartoons", title: "Animación clásica", query: CARTOONS },
];
const ROW_SIZE = 30;
const PAGE_SIZE = 50;

async function home() {
  const out = [];
  for (const row of ownRows()) {
    try {
      const found = await docs(await queryOf(row.sources), ROW_SIZE, 1, NEWEST);
      if (found.length) out.push({ id: row.key, title: row.title || (await titleOf(row.sources[0])), more: true, items: await cardsOf(found, row.sources) });
    } catch (e) {
      tmax.log("fila propia falló", row.key, e.message);
    }
  }
  for (const row of ROWS) {
    try {
      const found = await docs(row.query, ROW_SIZE);
      out.push({ id: row.id, title: row.title, more: true, items: found.map((d) => toItem(d)) });
    } catch (e) {
      tmax.log("fila falló", row.id, e.message);
    }
  }
  if (out.length === 0) throw new Error("No se pudo conectar con archive.org. Revisa tu internet e intenta de nuevo.");
  return out;
}

// "Ver más": la misma búsqueda, una página a la vez. El cursor es el número de la página siguiente.
async function browse(rowId, cursor) {
  const own = ownRows().find((r) => r.key === rowId);
  const row = own || ROWS.find((r) => r.id === rowId);
  if (!row) throw new Error("Esa fila ya no existe.");
  const page = cursor ? Number(cursor) : 1;
  if (!Number.isInteger(page) || page < 1 || page > 100) throw new Error("Página inválida.");
  const found = own ? await docs(await queryOf(own.sources), PAGE_SIZE, page, NEWEST) : await docs(row.query, PAGE_SIZE, page);
  return { items: own ? await cardsOf(found, own.sources) : found.map((d) => toItem(d)), next: found.length === PAGE_SIZE ? String(page + 1) : null };
}

async function metadata(id) {
  const data = await getJson(BASE + "/metadata/" + encodeURIComponent(id));
  if (!data || !Array.isArray(data.files)) throw new Error("archive.org no tiene ese título.");
  return data;
}

// "Temporada 2" va antes que "Temporada 10": los números se comparan como números.
function natural(a, b) {
  const x = a.split(/(\d+)/);
  const y = b.split(/(\d+)/);
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    if (x[i] === y[i]) continue;
    if (i % 2 === 1) return Number(x[i]) - Number(y[i]);
    return x[i] < y[i] ? -1 : 1;
  }
  return x.length - y.length;
}

// Un video es un archivo original del que existe algo reproducible: él mismo (mp4/m4v/webm) o uno derivado.
function videoOriginals(files) {
  const playable = new Set();
  for (const f of files) {
    if (!PLAYABLE_EXT.test(f.name)) continue;
    const from = f.source === "original" ? f.name : f.original;
    if (from) playable.add(from);
  }
  return files.filter((f) => f.source === "original" && playable.has(f.name)).sort((a, b) => natural(a.name, b.name));
}

function stem(name) {
  return name.replace(/\.[^./]+$/, "");
}

function rank(f) {
  const i = FORMAT_RANK.indexOf(String(f.format || "").toLowerCase());
  return i === -1 ? FORMAT_RANK.length : i;
}

// Muchas fichas viejas traen LA MISMA película en varias calidades, cada una como "original" (…_64k, …_256k, …_DVD):
// si duran casi lo mismo son la misma. Las que no dicen cuánto duran no se juntan.
function sameFilm(originals) {
  const base = originals[0];
  const len = Number(base && base.length) || 0;
  if (!len) return base ? [base] : [];
  return originals.filter((f) => f === base || Math.abs((Number(f.length) || 0) - len) <= Math.max(3, len * 0.03));
}

// Versiones para internet muy lento de los años 2000 (160x120, 6 cuadros por segundo): solo si no hay otra.
function tiny(f) {
  const h = Number(f.height) || 0;
  if (h) return h < 200;
  const len = Number(f.length) || 0;
  return len > 0 && Number(f.size) > 0 && (Number(f.size) * 8) / len < 150000;
}

// El mejor archivo reproducible: primero h.264; entre los demás, el de más altura y luego el más pesado.
function bestPlayable(files, originals) {
  const names = new Set(originals.map((f) => f.name));
  const list = files.filter((f) => PLAYABLE_EXT.test(f.name) && (names.has(f.name) || names.has(f.original)));
  const h264 = (f) => (rank(f) < 2 ? rank(f) : 2);
  list.sort((a, b) =>
    tiny(a) - tiny(b) || h264(a) - h264(b) || (Number(b.height) || 0) - (Number(a.height) || 0) || rank(a) - rank(b) || (Number(b.size) || 0) - (Number(a.size) || 0));
  return list[0] || null;
}

function downloadUrl(id, name) {
  return BASE + "/download/" + encodeURIComponent(id) + "/" + name.split("/").map(encodeURIComponent).join("/");
}

function subtitlesFor(id, files, original) {
  const base = stem(original.name) + ".";
  return files
    .filter((f) => SUBTITLE_EXT.test(f.name) && f.name.startsWith(base))
    .map((f) => {
      const es = /[._](es|spa|spanish)[._]/i.test(f.name);
      return { url: downloadUrl(id, f.name), lang: es ? "es" : "en", label: es ? "Español" : "Inglés" };
    });
}

function numbering(originals) {
  const found = originals.map((f) => /S(\d{1,3})E(\d{1,4})/i.exec(f.name));
  if (found.length && found.every((m) => m)) return found.map((m) => ({ season: Number(m[1]), episode: Number(m[2]) }));
  return originals.map((_, i) => ({ season: 1, episode: i + 1 }));
}

function episodeTitle(f) {
  if (f.title) return String(f.title);
  const name = stem(f.name.split("/").pop());
  const m = /S\d{1,3}E\d{1,4}\s*-\s*(.+)$/i.exec(name);
  return m ? m[1] : name;
}

// Ficha: el título, la descripción y los temas que da archive.org.
async function details(id) {
  const data = await getJson(BASE + "/metadata/" + encodeURIComponent(id) + "/metadata");
  const md = (data && data.result) || {};
  return toItem({ identifier: id, title: md.title, year: md.year || md.date && String(md.date).slice(0, 4), description: md.description, subject: md.subject });
}

async function episodes(id) {
  const meta = await metadata(id);
  const originals = videoOriginals(meta.files);
  const numbers = numbering(originals);
  return originals.map((f, i) => ({
    id: id + "|" + f.name,
    season: numbers[i].season,
    episode: numbers[i].episode,
    title: episodeTitle(f),
    durationSec: Number(f.length) > 0 ? Math.round(Number(f.length)) : null,
  }));
}

async function resolve(ref) {
  const cut = ref.indexOf("|");
  const id = cut === -1 ? ref : ref.slice(0, cut);
  const wanted = cut === -1 ? null : ref.slice(cut + 1);
  const meta = await metadata(id);
  const originals = videoOriginals(meta.files);
  const group = wanted ? originals.filter((f) => f.name === wanted) : sameFilm(originals);
  const original = group[0];
  if (!original) throw new Error("Este título no tiene video.");
  const file = bestPlayable(meta.files, group);
  if (!file) throw new Error("No hay una versión que se pueda reproducir (mp4 o webm).");
  const seconds = Number(file.length || original.length || 0);
  return {
    url: downloadUrl(id, file.name),
    subtitles: group.flatMap((f) => subtitlesFor(id, meta.files, f)),
    durationSec: seconds > 0 ? Math.round(seconds) : null,
  };
}

tmax.register({ home, browse, search, details, episodes, resolve });
