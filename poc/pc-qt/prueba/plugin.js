// Plugin inventado para la prueba automática: usa a propósito lo que el motor de Qt no entiende (async, campos privados, ?.)
// e intenta salirse de su caja.
class Sitio {
  #base = null;
  async base() { return this.#base ??= new URL('..', tmax.settings.get('sitio') || 'BASE/plugin/x/').href; }
  async pide(que) {
    const u = new URL('datos.json', await this.base());
    u.searchParams.set('q', que);
    const r = await tmax.fetch(u.href);
    if (!r.ok) throw new Error(`El sitio respondió ${r.status}`);
    return r.json();
  }
}
const sitio = new Sitio();
const titulo = (n) => ({ id: `t/${n}?ñ`, type: n % 5 === 0 ? 'series' : 'movie', title: `Obra ${n}`, poster: `BASE/cartel/${n}.png`, year: 1950 + n });
async function encerrado() {
  let fuera = 'no salió';
  try { await tmax.fetch('https://otro-sitio.test/'); fuera = 'SALIÓ'; } catch {}
  return [fuera, typeof fetch, typeof XMLHttpRequest, typeof nativo, typeof require, typeof process, typeof std].join(' ');
}
tmax.register({
  async home() {
    const d = await sitio.pide('inicio');
    await new Promise((ok) => setTimeout(ok, 50));
    return [{ id: 'obras', title: d.fila, more: true, items: [1, 2, 3, 4, 5].map(titulo) }, { id: 'otras', title: 'Otras', items: [6, 7].map(titulo) }];
  },
  async browse(_fila, cursor) { const p = Number(cursor ?? 0); return { items: Array.from({ length: 30 }, (_, i) => titulo(p * 30 + i + 1)), next: p < 2 ? String(p + 1) : null }; },
  async search(t) { if (t === 'vueltas') for (;;) {} return [{ ...titulo(9), title: `Encontré ${t}` }]; },
  async details(id) { return { ...titulo(Number(/\d+/.exec(id)[0])), description: await encerrado(), genres: ['Drama'] }; },
  async episodes() { return [1, 2].map((n) => ({ id: `ep${n}`, season: 1, episode: n, title: `Parte ${n}` })); },
  async resolve(id) { tmax.log('abre', id); return { url: `BASE/plugin/${encodeURIComponent(id)}/c.m3u8`, subtitles: [{ url: 'BASE/plugin/s.srt', lang: 'es', label: 'Español aparte' }] }; },
});
