// La "caja" donde corre el código de un plugin: una página mínima dentro de una WebView invisible (en la PC, un
// iframe sin permisos). La página NO puede conectarse a nada por su cuenta (Content-Security-Policy sin red);
// todo lo que el plugin pide (tmax.fetch) viaja como mensaje a la app, que revisa el sitio contra el manifiesto.
// Tampoco ve las listas, contraseñas ni la base de datos de T-Max: solo lo que la app le manda.
//
// Mensajes (texto JSON):
//   página → app:  ready · loaded {methods} · loadError {error} · result {id, ok, value|error}
//                  fetch {id, url, method, headers, body} · store {key, value} · log {text}
//   app → página:  load {code, settings, store} · call {id, method, args} · fetched {id, ok, status, url, headers, body|error}
//
// Va como texto (no como función) porque en el iPhone/TV el código de la app ya está compilado y no se puede
// volver a leer como texto.

const RUNTIME = `(function () {
  'use strict';
  var outbox = [];
  function bridge() { return window.ReactNativeWebView; }
  function post(m) {
    var s;
    try { s = JSON.stringify(m); } catch (e) { s = JSON.stringify({ t: m.t, id: m.id, ok: false, error: 'La respuesta del plugin no se pudo leer.' }); }
    var b = bridge();
    if (b) b.postMessage(s); else outbox.push(s);
  }
  var flush = setInterval(function () {
    var b = bridge();
    if (!b) return;
    clearInterval(flush);
    while (outbox.length) b.postMessage(outbox.shift());
  }, 20);
  var has = function (o, k) { return Object.prototype.hasOwnProperty.call(o, k); };
  var seq = 0, waits = {}, plugin = null, settings = {}, store = {};
  function errText(e) { return String((e && e.message) || e || 'Error del plugin').slice(0, 300); }
  function ask(payload) {
    return new Promise(function (res, rej) {
      var id = ++seq;
      waits[id] = { res: res, rej: rej };
      payload.id = id;
      post(payload);
    });
  }
  var tmax = Object.freeze({
    format: 1,
    register: function (p) { if (p && typeof p === 'object') plugin = p; },
    fetch: function (url, opts) {
      opts = opts || {};
      return ask({ t: 'fetch', url: String(url), method: String(opts.method || 'GET').toUpperCase(), headers: opts.headers || {}, body: opts.body == null ? null : String(opts.body) })
        .then(function (r) {
          return {
            ok: r.status >= 200 && r.status < 300, status: r.status, url: r.url, headers: r.headers || {},
            text: function () { return Promise.resolve(r.body); },
            json: function () { return Promise.resolve().then(function () { return JSON.parse(r.body); }); }
          };
        });
    },
    settings: Object.freeze({ get: function (k) { return has(settings, k) ? settings[k] : ''; } }),
    storage: Object.freeze({
      get: function (k) { k = String(k); return has(store, k) ? store[k] : null; },
      set: function (k, v) {
        k = String(k);
        if (v == null) delete store[k]; else store[k] = String(v);
        post({ t: 'store', key: k, value: v == null ? null : String(v) });
      }
    }),
    log: function () {
      try { post({ t: 'log', text: Array.prototype.map.call(arguments, String).join(' ').slice(0, 500) }); } catch (e) {}
    }
  });

  // Compatibilidad de catálogo Kino: las llamadas siguen pasando por el puente tmax.
  function loadKino(code) {
    var names = [];
    // Subconjunto explícito: un módulo autónomo con funciones exportadas, sin imports.
    var body = code.replace(/^\\s*export\\s+(async\\s+)?function\\s+([A-Za-z_$][\\w$]*)\\s*\\(/gm, function (_, asyncPart, name) {
      names.push(name);
      return (asyncPart || '') + 'function ' + name + '(';
    });
    if (!names.length || /^\\s*(import|export)\\s/m.test(body)) throw new Error('Módulo Kino no compatible.');
    function words(text) {
      return String(text || '').normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').toLowerCase().match(/[a-z0-9]+/g) || [];
    }
    function score(item, titles) {
      var actual = words(item.title), best = 0;
      (titles || []).forEach(function (title) {
        var q = words(title);
        if (!q.length) return;
        var n = q.filter(function (w) { return actual.indexOf(w) !== -1; }).length;
        best = Math.max(best, n / q.length * (0.8 + 0.2 * n / Math.max(actual.length, 1)));
      });
      return best;
    }
    var kino = Object.freeze({
      fetch: tmax.fetch, config: tmax.settings, storage: tmax.storage, log: tmax.log,
      error: function (code, message) { var e = new Error(message || code); e.code = code; return e; },
      rank: Object.freeze({
        shortQuery: function (q) { return String(q || '').split(/[:,;]/)[0].trim(); },
        filterRelevant: function (items, titles) { return items.filter(function (i) { return score(i, titles) >= 0.65; }); },
        sortBySimilarity: function (items, titles) { return items.slice().sort(function (a, b) { return score(b, titles) - score(a, titles); }); }
      })
    });
    var exports = new Function('kino', '"use strict";\\n' + body + '\\nreturn {' + names.map(function (n) { return JSON.stringify(n) + ':' + n; }).join(',') + '};')(kino);
    function item(i) {
      // La vista de series permite elegir disco y pista sin cambiar el reproductor.
      var tracks = !!exports.episodes && (i.kind === 'music' || i.kind === 'podcast');
      return Object.assign({}, i, { id: i.ref || i.id, type: i.kind === 'series' || tracks ? 'series' : 'movie', description: i.overview || i.description });
    }
    function items(list) { return Array.isArray(list) ? list.filter(function (i) { return i && typeof i === 'object'; }).map(item) : []; }
    function page(p) { return Array.isArray(p) ? items(p) : { items: items(p && p.items), next: p && p.next }; }
    var adapter = {};
    if (exports.home) adapter.home = async function () {
      var rows = await exports.home();
      return Array.isArray(rows) ? rows.map(function (r) { return Object.assign({}, r, { id: r.ref || r.id, items: items(r.items), more: !!exports.browse && !!r.ref }); }) : [];
    };
    if (exports.browse) adapter.browse = async function (ref, cursor) { return page(await exports.browse(ref, cursor)); };
    if (exports.search) adapter.search = async function (q) { return page(await exports.search({ q: q })); };
    if (exports.details) adapter.details = async function (ref) { var d = await exports.details(ref); return d ? item(d) : null; };
    if (exports.episodes) adapter.episodes = async function (ref) {
      var result = await exports.episodes(ref), list = Array.isArray(result) ? result : result && result.episodes;
      return Array.isArray(list) ? list.map(function (e) { return Object.assign({}, e, { id: e.ref || e.id, episode: e.number || e.episode, durationSec: e.durationMs > 0 ? Math.round(e.durationMs / 1000) : e.durationSec }); }) : [];
    };
    if (exports.resolve) adapter.resolve = async function (ref) {
      var r = await exports.resolve(ref);
      if (!r || r.drm) throw new Error('Fuente Kino no compatible.');
      return Object.assign({}, r, { durationSec: r.durationMs > 0 ? Math.round(r.durationMs / 1000) : r.durationSec });
    };
    if (!adapter.resolve) throw new Error('El módulo Kino no exporta resolve.');
    return adapter;
  }
  function onMessage(e) {
    var m;
    try { m = JSON.parse(typeof e.data === 'string' ? e.data : ''); } catch (x) { return; }
    if (!m || typeof m !== 'object') return;
    if (m.t === 'load') {
      if (plugin) return;
      settings = m.settings || {};
      store = m.store || {};
      try {
        if (m.engine === 'kino') plugin = loadKino(String(m.code));
        else (new Function('tmax', String(m.code)))(tmax);
        if (!plugin) throw new Error('El plugin no llamó a tmax.register(...).');
        post({ t: 'loaded', methods: Object.keys(plugin).filter(function (k) { return typeof plugin[k] === 'function'; }) });
      } catch (err) {
        post({ t: 'loadError', error: errText(err) });
      }
    } else if (m.t === 'call') {
      var fn = plugin && plugin[m.method];
      if (typeof fn !== 'function') { post({ t: 'result', id: m.id, ok: false, error: 'Este plugin no sabe hacer: ' + m.method }); return; }
      Promise.resolve()
        .then(function () { return fn.apply(plugin, Array.isArray(m.args) ? m.args : []); })
        .then(function (v) { post({ t: 'result', id: m.id, ok: true, value: v === undefined ? null : v }); },
              function (err) { post({ t: 'result', id: m.id, ok: false, error: errText(err) }); });
    } else if (m.t === 'fetched') {
      var w = waits[m.id];
      if (!w) return;
      delete waits[m.id];
      if (m.ok) w.res(m); else w.rej(new Error(m.error || 'No se pudo conectar.'));
    }
  }
  window.addEventListener('message', onMessage);
  document.addEventListener('message', onMessage);
  post({ t: 'ready' });
})();`;

/** Página completa de la caja. Sin red, sin imágenes, sin marcos: solo su propio código. */
export const SANDBOX_HTML =
  '<!doctype html><html><head><meta charset="utf-8">' +
  `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'; form-action 'none'; base-uri 'none'">` +
  `</head><body><script>${RUNTIME}</script></body></html>`;

/** Solo para las pruebas en Node: el código de la caja sin la página. */
export const SANDBOX_RUNTIME = RUNTIME;
