// Plugin inventado para las pruebas: usa todas las funciones que T-Max le puede pedir a un plugin (docs/plugins.md).
const BASE = 'https://ejemplo.test';
async function pide(ruta) {
  const r = await tmax.fetch(BASE + ruta);
  if (!r.ok) throw new Error('El sitio respondió ' + r.status);
  return r.json();
}
const ficha = (x) => ({ id: x.id, type: x.partes ? 'series' : 'movie', title: x.nombre, year: x.anio });
tmax.register({
  async home() { return [{ id: 'todo', title: tmax.settings.get('titulo') || 'Todo', more: true, items: (await pide('/lista')).map(ficha) }]; },
  async browse(_fila, cursor) { const n = Number(cursor || 0); return { items: (await pide('/lista?p=' + n)).map(ficha), next: n < 1 ? String(n + 1) : null }; },
  async search(texto) { return (await pide('/lista')).filter((x) => x.nombre.toLowerCase().includes(texto.toLowerCase())).map(ficha); },
  async episodes(id) { return (await pide('/partes?id=' + id)).map((n) => ({ id: id + '/' + n, season: 1, episode: n, title: 'Parte ' + n })); },
  async resolve(id) { return { url: 'https://video.ejemplo.test/' + id + '.mp4', durationSec: 60, subtitles: [{ url: BASE + '/s.srt', lang: 'es', label: 'Español' }] }; },
});
