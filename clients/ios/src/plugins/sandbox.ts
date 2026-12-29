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
  // Clasificar métodos ausentes sin enviar el texto de la excepción al registro.
  function errorCategory(e) {
    if (e && e.name === 'TypeError' && typeof e.message === 'string') {
      if (e.message.includes('crypto.hash')) return 'missing_hash';
      if (e.message.includes('crypto.decrypt')) return 'missing_decrypt';
      if (e.message.includes('is not a function')) return 'missing_method';
    }
    return e && String(e.code || e.name || '').slice(0, 40);
  }
  function errText(e) { return String((e && (e.userMessage || e.message)) || e || 'Error del plugin').slice(0, 300); }
  function ask(payload) {
    return new Promise(function (res, rej) {
      var id = ++seq;
      waits[id] = { res: res, rej: rej };
      payload.id = id;
      post(payload);
    });
  }
  function rawBytes(str) {
    var bytes = new Uint8Array(str.length);
    for (var i = 0; i < bytes.length; i++) bytes[i] = str.charCodeAt(i);
    return bytes;
  }
  function encodeBody(text) {
    var bytes = new TextEncoder().encode(text), chunks = [];
    for (var i = 0; i < bytes.length; i += 8192) chunks.push(String.fromCharCode.apply(null, bytes.subarray(i, i + 8192)));
    return btoa(chunks.join(''));
  }
  var tmax = Object.freeze({
    format: 1,
    register: function (p) { if (p && typeof p === 'object') plugin = p; },
    fetch: function (url, opts) {
      opts = opts || {};
      return ask({ t: 'fetch', url: String(url), method: String(opts.method || 'GET').toUpperCase(), headers: opts.headers || {}, timeoutMs: opts.timeoutMs, maxBytes: opts.maxBytes, stopAt: opts.stopAt, manual: opts.redirect === 'manual', body: opts.body == null ? null : String(opts.body) })
        .then(function (r) {
          var body = r.binary ? new TextDecoder().decode(rawBytes(r.body)) : r.body;
          return {
            base64: function () { return r.binary ? btoa(r.body) : encodeBody(body); },
            ok: r.status >= 200 && r.status < 300, status: r.status, url: r.url, headers: r.headers || {}, truncated: r.truncated === true,
            text: function () { return Promise.resolve(body); },
            json: function () { return Promise.resolve().then(function () { return JSON.parse(body); }); }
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
  function loadKino(code, useCatalog, apiVersion, env) {
    var names = [];
    function addName(local, exported) {
      if (exported === '__proto__' || names.some(function (x) { return x.key === exported; })) throw new Error('Exportación duplicada o reservada.');
      names.push({ local: local, key: exported });
    }
    // Subconjunto explícito: un módulo autónomo con funciones exportadas, sin imports.
    var body = code.replace(/^\\s*export\\s+(async\\s+)?function\\s+([A-Za-z_$][\\w$]*)\\s*\\(/gm, function (_, asyncPart, name) {
      addName(name, name);
      return (asyncPart || '') + 'function ' + name + '(';
    });
    body = body.replace(/^\\s*export\\s+(const|let|var)\\s+([A-Za-z_$][\\w$]*)\\s*=/gm, function (_, kind, name) {
      addName(name, name);
      return kind + ' ' + name + ' =';
    });
    body = body.replace(/^\\s*export\\s*\\{([\\w$,\\s]+)\\}[ \\t]*;?[ \\t]*$/gm, function (_, list) {
      list.split(',').map(function (n) { return n.trim(); }).filter(Boolean).forEach(function (n) {
        var pair = /^([A-Za-z_$][\\w$]*)(?:\\s+as\\s+([A-Za-z_$][\\w$]*))?$/.exec(n);
        if (!pair) throw new Error('Exportación no admitida.');
        addName(pair[1], pair[2] || pair[1]);
      });
      return '';
    });
    body = body.replace(/^\\s*export\\s+default\\s+/gm, function () {
      addName('__kinoDefault', 'default');
      return 'const __kinoDefault = ';
    });
    if (!names.length || /^\\s*(import|export)\\s/m.test(body)) throw new Error('Módulo Kino no compatible.');
    function words(text) {
      return String(text || '').normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').toLowerCase().match(/[a-z0-9]+/g) || [];
    }
    function score(item, titles, select) {
      if (!item) return 0;
      if (select) {
        try {
        var fields = select(item);
        return Math.max.apply(null, [].concat(fields).map(function (title) { return score({ title: title }, titles); }));
        } catch (_) { return 0; }
      }
      if (!Array.isArray(titles)) titles = [titles];
      var actual = words(item.title), best = 0;
      (titles || []).forEach(function (title) {
        var q = Array.from(new Set(words(title).filter(function (w) { return w.length >= 3; })));
        if (!q.length) return;
        var n = q.filter(function (w) { return actual.indexOf(w) !== -1; }).length;
        best = Math.max(best, n / q.length);
      });
      return best;
    }
    // El índice y sus marcas de importación viven juntos en esta caja.
    // No se escribe una marca persistente para un índice que se descarta al cerrarla.
    var index = new Map(), generation = 0, summary, catalogError;
    var catalog = Object.freeze({
      count: function () { return index.size; },
      upsert: function (rows) {
        if (!Array.isArray(rows) || rows.length > 20000) throw new Error('Catálogo inválido.');
        var next = new Map(index);
        rows.forEach(function (r) {
          if (!r || typeof r.id !== 'string' || !r.id || typeof r.title !== 'string') throw new Error('Ficha inválida.');
          next.set(r.id, r);
        });
        if (next.size > 20000) throw new Error('Catálogo demasiado grande.');
        index = next;
      },
      delete: function (ids) { ids.forEach(function (id) { index.delete(id); }); },
      clear: function () { index.clear(); generation++; summary = null; },
      importFile: async function (opts) {
        catalogError = null;
        try {
          if (!opts.gzip || !/^[a-f0-9]{64}$/i.test(opts.sha256)) throw new Error('Catálogo sin suma SHA-256 válida.');
          if (typeof DecompressionStream !== 'function' || !globalThis.crypto || !crypto.subtle) {
            throw new Error('Este navegador no permite verificar y descomprimir el catálogo.');
          }
          var response = await ask({ t: 'fetch', url: String(opts.url), method: 'GET', catalog: true });
          if (response.status !== 200 || response.body.length > 2097152) throw new Error('Descarga de catálogo incompleta.');
          var bytes = Uint8Array.from(response.body, function (c) { return c.charCodeAt(0); });
          var digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
          var hash = Array.from(digest, function (n) { return n.toString(16).padStart(2, '0'); }).join('');
          if (hash !== opts.sha256.toLowerCase()) throw new Error('El catálogo no coincide con su SHA-256.');
          var reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
          var decoder = new TextDecoder(), size = 0, json = '';
          for (;;) {
            var chunk = await reader.read();
            if (chunk.done) break;
            size += chunk.value.length;
            if (size > 8388608) { await reader.cancel(); throw new Error('Catálogo demasiado grande.'); }
            json += decoder.decode(chunk.value, { stream: true });
          }
          var file = JSON.parse(json + decoder.decode());
          if (!Array.isArray(file.upsert) || file.upsert.length > 20000) throw new Error('Catálogo inválido.');
          var next = new Map();
          file.upsert.forEach(function (item) {
            if (!item || typeof item.id !== 'string' || typeof item.title !== 'string') throw new Error('Ficha inválida.');
            next.set(item.id, item);
          });
          index = next;
          summary = file.summary;
          return { job: ++generation };
        } catch (e) { catalogError = e; throw e; }
      },
      importStatus: function (job) {
        if (!generation || job !== generation) throw new Error('Importación desconocida.');
        return { state: 'done', result: { summary: summary } };
      },
      get: function (ids) { return ids.map(function (id) { return index.get(id); }).filter(Boolean); },
      search: function (opts) {
        var terms = words(opts.q), at = Math.max(0, opts.offset | 0);
        var matches = Array.from(index.values()).filter(function (item) {
          var text = words(item.title).join(' ');
          return terms.every(function (term) { return text.includes(term); });
        });
        if (opts.order === 'title') matches.sort(function (a, b) { return a.title.localeCompare(b.title); });
        return { items: matches.slice(at, at + Math.min(500, Math.max(1, (opts.limit || 50) | 0))), total: matches.length };
      }
    });
    var volatileStore = useCatalog || env.server === true;
    var bucket = volatileStore ? Object.create(null) : store;
    var prefix = '@tmax:ttl:';
    function bytesOf(s) { return encodeURIComponent(s).replace(/%../g, '.').length; }
    function write(k, v) {
      if (!volatileStore) tmax.storage.set(k, v);
      else if (v == null) delete bucket[k]; else bucket[k] = v;
    }
    var storage = Object.freeze({
      get: function (key) {
        if (!has(bucket, key)) return null;
        var v = bucket[key];
        if (!v.startsWith(prefix)) return v;
        try {
          var pair = JSON.parse(v.slice(prefix.length));
          if (!Array.isArray(pair) || typeof pair[1] !== 'string') return v;
          if (!pair[0] || pair[0] > Date.now()) return pair[1];
          write(key, null);
          return null;
        } catch (_) { return v; }
      },
      keys: function () { return Object.keys(bucket).filter(function (k) { return storage.get(k) != null; }); },
      remove: function (key) { write(String(key), null); },
      set: function (key, value, opts) {
        key = String(key);
        var ttl = opts && opts.ttlMs;
        if (opts && has(opts, 'ttlMs') && (!Number.isInteger(ttl) || ttl <= 0 || ttl > 2592000000)) throw new Error('ttlMs inválido.');
        if (key in Object.prototype || key.length > 256) throw new Error('Clave inválida.');
        if (value == null) return storage.remove(key);
        var v = String(value);
        if (ttl || v.startsWith(prefix)) v = prefix + JSON.stringify([ttl ? Date.now() + ttl : 0, v]);
        var keys = storage.keys();
        if ((!has(bucket, key) && keys.length >= (env.large ? 1000 : 300)) || bytesOf(v) > 2097152) throw new Error('Caché llena.');
        var copy = Object.assign(Object.create(null), bucket);
        copy[key] = v;
        if (bytesOf(JSON.stringify(copy)) > (env.large ? 16777216 : 262144)) throw new Error('Caché llena.');
        write(key, v);
      }
    });
    function service(payload) {
      return ask(Object.assign({ t: 'service' }, payload)).then(function (r) { return r.value; });
    }
    function configValue(k) { return has(settings, k) ? JSON.parse(JSON.stringify(settings[k])) : undefined; }
    function selectHtml(html, css) {
      if (typeof css !== 'string' || css.length > 10000) throw new Error('Selector inválido.');
      var template = document.createElement('template'), size = 0;
      template.innerHTML = String(html).slice(0, 2000000);
      return Array.prototype.slice.call(template.content.querySelectorAll(css), 0, 500).map(function (node) {
        var attrs = Object.create(null), text = node.textContent.trim(), inner = node.innerHTML;
        size += text.length + inner.length;
        if (size > 5242880) throw new Error('Resultado demasiado grande.');
        Array.from(node.attributes).forEach(function (a) { attrs[a.name] = a.value; });
        return { text: text, html: inner, attrs: attrs };
      });
    }
    var log = Object.assign(function () { tmax.log.apply(null, arguments); }, { report: function () {} });
    var kino = Object.freeze({
      lang: apiVersion === 35 ? 'es-MX' : 'es', appVersion: 'T-Max', apiVersion: 37, pluginApiVersion: apiVersion,
      device: env.device === 'tv' ? 'tv' : 'phone', fetchAnyHost: env.fetchAnyHost === true,
      html: Object.freeze({ select: selectHtml }),
      meta: Object.assign(function (query) { return service({ service: 'meta', query: query }); }, apiVersion >= 9 ? { byTitle: true } : {}),
      tmdb: function (path, params) { return service({ service: 'tmdb', path: path, params: params }); },
      plugins: apiVersion >= 20 ? Object.freeze({
        providers: apiVersion >= 31 ? function (alias) { return service({ service: 'providers', alias: alias }); } : undefined,
        callAll: apiVersion >= 31 ? function (alias, method, arg, options) {
          if (options != null && (typeof options !== 'object' || Array.isArray(options))) {
            return Promise.reject(Object.assign(new Error('Opciones inválidas.'), { code: 'bad_input' }));
          }
          return service({ service: 'callAll', alias: alias, method: method, arg: arg, only: options && options.only != null ? options.only : undefined });
        } : undefined,
        call: function (alias, method, arg) {
        return service({ service: 'call', alias: alias, method: method, arg: arg });
      } }) : undefined,
      catalog: useCatalog ? catalog : undefined,
      crypto: Object.freeze({ uuid: function () {
        var bytes = crypto.getRandomValues(new Uint8Array(16));
        bytes[6] = (bytes[6] & 15) | 64;
        bytes[8] = (bytes[8] & 63) | 128;
        return Array.from(bytes, function (v, i) {
          return ([4, 6, 8, 10].includes(i) ? '-' : '') + v.toString(16).padStart(2, '0');
        }).join('');
      } }),
      sleep: function (ms) { return new Promise(function (done) { setTimeout(done, Math.max(0, Math.min(10000, Number(ms) || 0))); }); },
      fetch: async function (url, opts) {
        if (opts && opts.body && typeof opts.body === 'object' && has(opts.body, 'json')) {
          opts = Object.assign({}, opts, { body: JSON.stringify(opts.body.json),
            headers: Object.assign({}, opts.headers, { 'Content-Type': 'application/json' }) });
        }
        if (opts && opts.body && typeof opts.body === 'object' && has(opts.body, 'form')) {
          var form = opts.body.form;
          if (!form || typeof form !== 'object' || Array.isArray(form)) throw new Error('Formulario inválido.');
          var encode = function (v) { return encodeURIComponent(String(v)).split('%20').join('+'); };
          var encoded = Object.keys(form).map(function (key) {
            return encode(key) + '=' + encode(form[key]);
          }).join('&');
          opts = Object.assign({}, opts, { body: encoded,
            headers: Object.assign({}, opts.headers, { 'Content-Type': 'application/x-www-form-urlencoded' }) });
        }
        if (opts && opts.body && typeof opts.body === 'object' && typeof opts.body.text === 'string') {
          opts = Object.assign({}, opts, { body: opts.body.text });
        }
        if (apiVersion < 14 && opts) opts = Object.assign({}, opts, { maxBytes: undefined, stopAt: undefined });
        if (opts && opts.stopAt != null && (typeof opts.stopAt !== 'string' || !/^[ -~]{1,32}$/.test(opts.stopAt))) {
          throw Object.assign(new Error('Marcador de lectura inválido.'), { code: 'invalid_request' });
        }
        var r = await tmax.fetch(url, opts), text = await r.text();
        if (opts && opts.stopAt != null) {
          var marker = opts.stopAt.toLowerCase();
          var pos = text.replace(/[A-Z]/g, function (c) { return c.toLowerCase(); }).indexOf(marker);
          if (pos >= 0 && pos + marker.length < text.length) {
            text = text.slice(0, pos + marker.length);
            r.truncated = true;
            r.base64 = function () { return encodeBody(text); };
          }
        }
        if (apiVersion < 14) delete r.truncated;
        return Object.assign({}, r, { text: function () { return text; }, json: function () { return JSON.parse(text); } });
      },
      config: Object.freeze({ get: configValue, all: function () { return JSON.parse(JSON.stringify(settings)); } }), storage: storage, log: Object.freeze(log),
      error: function (code, message, options) {
        var e = new Error(message || code);
        e.code = code;
        e.userMessage = options && typeof options.userMessage === 'string' && options.userMessage.trim() || message || code;
        return e;
      },
      rank: Object.freeze({
        shortQuery: function (q) { var full = typeof q === 'string' ? q.trim() : '', head = full.split(/[:,|–—]/)[0].trim(); return head.length >= 3 ? head : full; },
        filterRelevant: function (items, titles, select) { return (Array.isArray(items) ? items : []).filter(function (i) { return score(i, titles, select) >= 0.60; }); },
        sortBySimilarity: function (items, titles, select) { return (Array.isArray(items) ? items : []).slice().sort(function (a, b) { return score(b, titles, select) - score(a, titles, select); }); }
      })
    });
    var exports = new Function('kino', '"use strict";\\n' + body + '\\nreturn {' + names.map(function (n) { return JSON.stringify(n.key) + ':' + n.local; }).join(',') + '};')(kino);
    if (has(exports, 'default')) {
      var defaults = exports.default;
      if (typeof defaults === 'function' && defaults.name) {
        if (!has(exports, defaults.name)) exports[defaults.name] = defaults;
      } else if (defaults && typeof defaults === 'object') {
        Object.keys(defaults).forEach(function (name) {
          if (!(name in Object.prototype) && !has(exports, name) && typeof defaults[name] === 'function') exports[name] = defaults[name];
        });
      }
    }
    function item(i) {
      // La vista de series permite elegir disco y pista sin cambiar el reproductor.
      var tracks = !String(i.ref || '').startsWith('st:') && !!exports.episodes && (i.kind === 'music' || i.kind === 'podcast');
      return Object.assign({}, i, { id: i.ref || i.id, poster: i.poster || i.logo, type: i.kind === 'series' || tracks ? 'series' : 'movie', description: i.overview || i.description });
    }
    function items(list) { return Array.isArray(list) ? list.filter(function (i) { return i && typeof i === 'object'; }).map(item) : []; }
    function page(p) { return Array.isArray(p) ? items(p) : { items: items(p && p.items), next: p && p.next }; }
    var adapter = Object.create(null);
    if (env.provider) Object.keys(exports).forEach(function (key) {
      if (/^proto_[A-Za-z0-9]+_[A-Za-z0-9]+$/.test(key) && typeof exports[key] === 'function') adapter[key] = exports[key];
    });
    if (exports.home) adapter.home = async function () {
      var rows = await exports.home();
      if (catalogError && !index.size) throw catalogError;
      return Array.isArray(rows) ? rows.map(function (r) { return Object.assign({}, r, { id: r.ref || r.id, items: items(r.items), more: !!exports.browse && !!r.ref }); }) : [];
    };
    if (exports.browse) adapter.browse = async function (ref, cursor) { return page(await exports.browse(ref, cursor)); };
    if (exports.search) adapter.search = async function (q, cursor) { return page(await exports.search({ q: q, cursor: cursor })); };
    // Solo si falta portada normal. Cada página se pide al abrirla dentro del plugin.
    if (!adapter.home && typeof exports.liveChannels === 'function') {
      async function livePage(categoryId, cursor) {
        return page(await exports.liveChannels({ categoryId: categoryId, cursor: cursor }));
      }
      adapter.home = async function () {
        var categories = exports.liveCategories ? await exports.liveCategories() : [];
        var seen = new Set(), rows = [];
        var groups = (Array.isArray(categories) ? categories : []).filter(function (c) {
          if (!c || !c.id || c.playlist || seen.has(String(c.id))) return false;
          seen.add(String(c.id));
          return true;
        });
        if (!groups.length) groups.push({ id: '', title: 'En vivo' });
        var problem;
        for (var group of groups.slice(0, 12)) {
          try {
            var result = await livePage(group.id, null);
            rows.push({ id: 'live:' + group.id, title: group.title || 'En vivo', more: !!result.next,
              items: Array.isArray(result) ? result : result.items });
          } catch (e) { problem = e; }
        }
        if (!rows.length && problem) throw problem;
        return rows;
      };
      adapter.browse = function (id, cursor) { return livePage(id.slice(5), cursor); };
    }
    if (!adapter.search && typeof exports.liveSearch === 'function') {
      adapter.search = async function (q) { return page(await exports.liveSearch({ query: q })); };
    }
    if (exports.details) adapter.details = async function (ref) { var d = await exports.details(ref); return d ? item(d) : null; };
    if (exports.episodes) adapter.episodes = async function (ref) {
      var result = await exports.episodes(ref), list = Array.isArray(result) ? result : result && result.episodes;
      return Array.isArray(list) ? list.map(function (e) { return Object.assign({}, e, { id: e.ref || e.id, episode: e.number || e.episode, durationSec: e.durationMs > 0 ? Math.round(e.durationMs / 1000) : e.durationSec }); }) : [];
    };
    if (exports.resolve) adapter.resolve = async function (ref) {
      var r = await exports.resolve(ref);
      if (!r || r.drm || r.signContext) throw new Error('Fuente Kino no compatible.');
      return Object.assign({}, r, { durationSec: r.durationMs > 0 ? Math.round(r.durationMs / 1000) : r.durationSec });
    };
    if (!adapter.resolve && !(env.provider && Object.keys(adapter).some(function (k) { return k.startsWith("proto_"); }))) throw new Error('El módulo Kino no exporta resolve.');
    if (!adapter.home && adapter.search) adapter.home = function () { return []; };
    // La caja caduca por inactividad. También se puede reanudar sin visitar la portada.
    if (useCatalog && typeof exports.ensureCatalog === 'function') {
      var pending;
      Object.keys(adapter).forEach(function (key) {
        var run = adapter[key];
        adapter[key] = async function () {
          if (!index.size) {
            if (!pending) pending = Promise.resolve().then(function () { return exports.ensureCatalog(); });
            var state;
            try { state = await pending; } finally { pending = null; }
            if (!state || !state.ready) throw catalogError || new Error('No se pudo preparar el catálogo. Intenta de nuevo.');
          }
          return run.apply(null, arguments);
        };
      });
    }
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
        if (m.engine === 'kino') plugin = loadKino(String(m.code), m.catalog, m.apiVersion, m);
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
              function (err) { post({ t: 'result', id: m.id, ok: false, category: errorCategory(err), error: errText(err) }); });
    } else if (m.t === 'fetched') {
      var w = waits[m.id];
      if (!w) return;
      delete waits[m.id];
      if (m.ok) w.res(m); else w.rej(Object.assign(new Error(m.error || 'No se pudo conectar.'), { code: m.code || 'network' }));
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
