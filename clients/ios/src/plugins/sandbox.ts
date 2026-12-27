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
  function onMessage(e) {
    var m;
    try { m = JSON.parse(typeof e.data === 'string' ? e.data : ''); } catch (x) { return; }
    if (!m || typeof m !== 'object') return;
    if (m.t === 'load') {
      if (plugin) return;
      settings = m.settings || {};
      store = m.store || {};
      try {
        (new Function('tmax', String(m.code)))(tmax);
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
