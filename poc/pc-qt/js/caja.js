// Lo que la caja de un plugin tiene de "página" (js/cajas en C++): mensajes, relojes y lo de siempre para textos y direcciones.
// No hay red, archivos ni nada de T-Max: el código de sandbox.ts manda y recibe textos por aquí.
(function (g) {
  'use strict';
  var enviar = g.__enviar, reloj = g.__reloj, parar = g.__pararReloj, oyen = [], relojes = {}, vueltas = {};
  delete g.__enviar; delete g.__reloj; delete g.__pararReloj;
  var fija = function (n, v) { Object.defineProperty(g, n, { value: v, enumerable: false }); };
  g.window = g.self = g;
  fija('ReactNativeWebView', Object.freeze({ postMessage: function (s) { enviar(String(s)); } }));
  g.addEventListener = function (t, f) { if (t === 'message' && typeof f === 'function') oyen.push(f); };
  g.removeEventListener = function (t, f) { oyen = oyen.filter(function (x) { return x !== f; }); };
  g.document = { addEventListener: function () {}, removeEventListener: function () {} };
  fija('__llega', function (s) { oyen.slice().forEach(function (f) { f({ data: s }); }); });
  fija('__suena', function (id) {
    var f = relojes[id];
    delete relojes[id];
    if (vueltas[id]) { var v = vueltas[id]; delete vueltas[id]; if (v.no) return; v.id = reloj(v.ms); relojes[v.id] = f; vueltas[v.id] = v; }
    if (f) f();
  });
  g.setTimeout = function (f, ms) { var a = [].slice.call(arguments, 2), id = reloj(Number(ms) || 0); relojes[id] = function () { f.apply(null, a); }; return id; };
  g.clearTimeout = function (id) { if (id && typeof id === 'object') { id.no = true; id = id.id; } if (relojes[id]) { delete relojes[id]; delete vueltas[id]; parar(id); } };
  g.setInterval = function (f, ms) { var v = { ms: Math.max(4, Number(ms) || 0), no: false }; v.id = reloj(v.ms); relojes[v.id] = f; vueltas[v.id] = v; return v; };
  g.clearInterval = g.clearTimeout;
  var nada = function () {};
  g.console = { log: nada, info: nada, warn: nada, error: nada, debug: nada };

  // ---------- Textos ----------
  function TextEncoder() {}
  TextEncoder.prototype.encoding = 'utf-8';
  TextEncoder.prototype.encode = function (t) {
    var s = unescape(encodeURIComponent(String(t === undefined ? '' : t).replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '\ufffd'))), r = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) r[i] = s.charCodeAt(i);
    return r;
  };
  function TextDecoder() {}
  TextDecoder.prototype.encoding = 'utf-8';
  TextDecoder.prototype.decode = function (b) {
    if (!b) return '';
    var a = b instanceof ArrayBuffer ? new Uint8Array(b) : new Uint8Array(b.buffer, b.byteOffset, b.byteLength), r = '', i = 0;
    while (i < a.length) {
      var c = a[i++], n = c < 0x80 ? 0 : c >= 0xc2 && c < 0xe0 ? 1 : c >= 0xe0 && c < 0xf0 ? 2 : c >= 0xf0 && c < 0xf5 ? 3 : -1, p = n < 1 ? c : c & (0x3f >> n);
      for (var k = 0; k < n; k++) { if ((a[i] & 0xc0) !== 0x80) { n = -1; break; } p = (p << 6) | (a[i++] & 0x3f); }
      r += n < 0 ? '\ufffd' : String.fromCodePoint(p);
    }
    return r.charCodeAt(0) === 0xfeff ? r.slice(1) : r;
  };
  g.TextEncoder = TextEncoder; g.TextDecoder = TextDecoder;

  // ---------- Direcciones ----------
  var cod = function (t) { return encodeURIComponent(t).replace(/%20/g, '+').replace(/[!'()~]/g, function (c) { return '%' + c.charCodeAt(0).toString(16).toUpperCase(); }); };
  var dec = function (t) { t = t.replace(/\+/g, ' '); try { return decodeURIComponent(t); } catch (e) { return t; } };
  class URLSearchParams {
    #l = []; #avisa = null;
    constructor(x, avisa) {
      this.#avisa = avisa || null;
      if (x === undefined || x === null) return;
      if (typeof x === 'string') { x = x.replace(/^\?/, ''); if (x) x.split('&').forEach((p) => { if (!p) return; var i = p.indexOf('='); this.#l.push(i < 0 ? [dec(p), ''] : [dec(p.slice(0, i)), dec(p.slice(i + 1))]); }); }
      else if (typeof x[Symbol.iterator] === 'function') for (var e of x) this.#l.push([String(e[0]), String(e[1])]);
      else Object.keys(x).forEach((k) => this.#l.push([k, String(x[k])]));
    }
    #ya() { if (this.#avisa) this.#avisa(this.toString()); }
    get size() { return this.#l.length; }
    get(k) { var e = this.#l.find((x) => x[0] === String(k)); return e ? e[1] : null; }
    getAll(k) { return this.#l.filter((x) => x[0] === String(k)).map((x) => x[1]); }
    has(k) { return this.#l.some((x) => x[0] === String(k)); }
    append(k, v) { this.#l.push([String(k), String(v)]); this.#ya(); }
    delete(k) { this.#l = this.#l.filter((x) => x[0] !== String(k)); this.#ya(); }
    set(k, v) { var i = this.#l.findIndex((x) => x[0] === String(k)); if (i < 0) this.#l.push([String(k), String(v)]); else { this.#l[i][1] = String(v); this.#l = this.#l.filter((x, j) => j <= i || x[0] !== String(k)); } this.#ya(); }
    sort() { this.#l.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)); this.#ya(); }
    forEach(f, yo) { this.#l.forEach((x) => f.call(yo, x[1], x[0], this)); }
    *entries() { for (var x of this.#l) yield [x[0], x[1]]; }
    *keys() { for (var x of this.#l) yield x[0]; }
    *values() { for (var x of this.#l) yield x[1]; }
    [Symbol.iterator]() { return this.entries(); }
    toString() { return this.#l.map((x) => cod(x[0]) + '=' + cod(x[1])).join('&'); }
  }
  var PUERTO = { 'http:': '80', 'https:': '443' };
  var partes = function (t) {
    var m = /^([a-z][a-z0-9+.-]*:)\/\/(?:([^\/?#:@]*)(?::([^\/?#@]*))?@)?(\[[0-9a-f:.]+\]|[^\/?#:]*)(?::(\d*))?([^?#]*)(\?[^#]*)?(#.*)?$/i.exec(t);
    return m && m[4] ? { protocol: m[1].toLowerCase(), username: m[2] || '', password: m[3] || '', hostname: m[4].toLowerCase(), port: m[5] && m[5] !== PUERTO[m[1].toLowerCase()] ? m[5] : '', pathname: m[6] || '/', search: m[7] && m[7] !== '?' ? m[7] : '', hash: m[8] && m[8] !== '#' ? m[8] : '' } : null;
  };
  var enderezar = function (r) { var o = []; r.split('/').forEach(function (p, i, a) { if (p === '..' || p === '.') { if (p === '..' && o.length > 1) o.pop(); if (i === a.length - 1) o.push(''); } else o.push(p); }); return o.join('/').replace(/^(?!\/)/, '/'); };
  var limpia = function (t) { return t.replace(/[\s"<>`{}\u0080-\uffff]+/g, function (c) { try { return encodeURIComponent(c); } catch (e) { return ''; } }); };
  class URL {
    #p; #q;
    constructor(t, base) {
      t = String(t).trim();
      var p = partes(t);
      if (!p && base !== undefined) {
        var b = partes(String(base));
        if (b && !/^[a-z][a-z0-9+.-]*:/i.test(t)) {
          var o = b.protocol + '//' + b.hostname + (b.port ? ':' + b.port : '');
          p = t.slice(0, 2) === '//' ? partes(b.protocol + t) : partes(t[0] === '/' ? o + t : t[0] === '?' ? o + b.pathname + t : t[0] === '#' || !t ? o + b.pathname + b.search + t : o + b.pathname.replace(/[^\/]*$/, '') + t);
        }
      }
      if (!p) throw new TypeError('Invalid URL: ' + t);
      p.pathname = limpia(enderezar(p.pathname)); p.search = limpia(p.search); p.hash = limpia(p.hash);
      this.#p = p; this.#nuevo();
    }
    #nuevo() { this.#q = new URLSearchParams(this.#p.search, (s) => { this.#p.search = s ? '?' + s : ''; }); }
    static canParse(t, b) { try { new URL(t, b); return true; } catch (e) { return false; } }
    get protocol() { return this.#p.protocol; }
    get username() { return this.#p.username; }
    get password() { return this.#p.password; }
    get hostname() { return this.#p.hostname; } set hostname(v) { this.#p.hostname = String(v).toLowerCase(); }
    get port() { return this.#p.port; } set port(v) { this.#p.port = String(v); }
    get host() { return this.#p.hostname + (this.#p.port ? ':' + this.#p.port : ''); }
    get origin() { return this.#p.protocol + '//' + this.host; }
    get pathname() { return this.#p.pathname; } set pathname(v) { v = String(v); this.#p.pathname = limpia(v[0] === '/' ? v : '/' + v); }
    get search() { return this.#p.search; } set search(v) { v = String(v).replace(/^\?/, ''); this.#p.search = v ? '?' + limpia(v) : ''; this.#nuevo(); }
    get hash() { return this.#p.hash; } set hash(v) { v = String(v).replace(/^#/, ''); this.#p.hash = v ? '#' + limpia(v) : ''; }
    get searchParams() { return this.#q; }
    get href() { var p = this.#p; return p.protocol + '//' + (p.username ? p.username + (p.password ? ':' + p.password : '') + '@' : '') + this.host + p.pathname + p.search + p.hash; }
    toString() { return this.href; }
    toJSON() { return this.href; }
  }
  g.URL = URL; g.URLSearchParams = URLSearchParams;
})(globalThis);
