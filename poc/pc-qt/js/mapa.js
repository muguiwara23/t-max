// El Map y el Set del motor de JavaScript de Qt buscan uno por uno: con 52 mil canales, emparejar la guía tardaba más
// de medio minuto. Estos usan un objeto como índice (así sí es rápido) y se portan igual. Va antes de todo lo demás.
var globalThis = this;
(function (g) {
  function Tabla(it) {
    this.clear();
    if (it) for (var e of it) this.set(e[0], e[1]);
  }
  // Los objetos como llave no caben en el índice: esos sí se buscan uno por uno (casi no se usan).
  function lugar(t, k) {
    var c = typeof k;
    if ((c === 'object' && k !== null) || c === 'function' || c === 'symbol') return t._k.indexOf(k);
    var i = t._i[c[0] + c[1] + k];
    return i === undefined ? -1 : i;
  }
  var HUECO = {};
  var P = Tabla.prototype;
  P.clear = function () { this._i = Object.create(null); this._k = []; this._v = []; this.size = 0; };
  P.has = function (k) { return lugar(this, k) >= 0; };
  P.get = function (k) { var i = lugar(this, k); return i < 0 ? undefined : this._v[i]; };
  P.set = function (k, v) {
    var i = lugar(this, k);
    if (i >= 0) { this._v[i] = v; return this; }
    var c = typeof k;
    if (!((c === 'object' && k !== null) || c === 'function' || c === 'symbol')) this._i[c[0] + c[1] + k] = this._k.length;
    this._k.push(k); this._v.push(v); this.size++;
    return this;
  };
  P['delete'] = function (k) {
    var i = lugar(this, k);
    if (i < 0) return false;
    delete this._i[(typeof k)[0] + (typeof k)[1] + k];
    this._k[i] = HUECO; this._v[i] = undefined; this.size--;
    return true;
  };
  P.forEach = function (f, yo) { for (var i = 0; i < this._k.length; i++) if (this._k[i] !== HUECO) f.call(yo, this._v[i], this._k[i], this); };
  P.entries = function* () { for (var i = 0; i < this._k.length; i++) if (this._k[i] !== HUECO) yield [this._k[i], this._v[i]]; };
  P.keys = function* () { for (var i = 0; i < this._k.length; i++) if (this._k[i] !== HUECO) yield this._k[i]; };
  P.values = function* () { for (var i = 0; i < this._k.length; i++) if (this._k[i] !== HUECO) yield this._v[i]; };
  P[Symbol.iterator] = P.entries;

  function Conjunto(it) { this._t = new Tabla(); this.size = 0; if (it) for (var e of it) this.add(e); }
  var S = Conjunto.prototype;
  S.add = function (k) { this._t.set(k, k); this.size = this._t.size; return this; };
  S.has = function (k) { return this._t.has(k); };
  S['delete'] = function (k) { var r = this._t['delete'](k); this.size = this._t.size; return r; };
  S.clear = function () { this._t.clear(); this.size = 0; };
  S.forEach = function (f, yo) { this._t.forEach(function (v) { f.call(yo, v, v, this); }, this); };
  S.values = S.keys = function () { return this._t.keys(); };
  S.entries = function () { return this._t.entries(); };
  S[Symbol.iterator] = S.values;
  g.Map = Tabla;
  g.Set = Conjunto;
})(this);
// El motor de Qt tampoco trae Promise.finally (lo usa el cliente de portales).
if (!Promise.prototype.finally) {
  Promise.prototype.finally = function (f) {
    return this.then(
      function (v) { return Promise.resolve(f()).then(function () { return v; }); },
      function (e) { return Promise.resolve(f()).then(function () { throw e; }); });
  };
}
if (!Object.fromEntries) Object.fromEntries = function (it) { var o = {}; for (var e of it) o[e[0]] = e[1]; return o; };
if (!Array.prototype.flat) Array.prototype.flat = function () { return [].concat.apply([], this); };
if (!Array.prototype.flatMap) Array.prototype.flatMap = function (f) { return [].concat.apply([], this.map(f)); };
if (typeof nativo !== 'undefined') {
  if (typeof setTimeout === 'undefined') {
    globalThis.setTimeout = function (f, ms) { return nativo.despues(ms || 0, f); };
    globalThis.clearTimeout = function (id) { if (id) nativo.cancelar(id); };
    globalThis.setInterval = function (f, ms) {
      var h = { id: 0, no: false };
      (function otra() { h.id = nativo.despues(ms, function () { if (h.no) return; f(); otra(); }); })();
      return h;
    };
    globalThis.clearInterval = function (h) { if (h) { h.no = true; nativo.cancelar(h.id); } };
  }
  // Solo lo que se usa: la zona de esta computadora y una fecha en la zona del servidor (programas pasados).
  if (typeof Intl === 'undefined') globalThis.Intl = {
    DateTimeFormat: function (_l, o) {
      var zona = (o && o.timeZone) || nativo.zona;
      return {
        resolvedOptions: function () { return { timeZone: zona }; },
        formatToParts: function (d) {
          var p = JSON.parse(nativo.partes(d.getTime(), zona) || 'null');
          if (!p) throw new RangeError('zona desconocida');
          return [['year', p.y], ['month', p.mo], ['day', p.d], ['hour', p.h], ['minute', p.mi]].map(function (x) { return { type: x[0], value: String(x[1]) }; });
        } };
    } };
}
