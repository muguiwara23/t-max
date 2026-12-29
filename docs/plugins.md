# Plugins de T-Max

Un plugin agrega contenido (películas, series) en su propia pestaña **Plugins**. Funciona igual en iPhone/iPad,
Android, Android TV y T-Max PC. Roku no tiene plugins.

## Para quien los usa

- **Agregar:** Ajustes → Plugins → pegar la dirección del manifiesto (termina en `.json`) → **Revisar** → **Instalar**.
  En la TV también se puede mandar desde el celular ("Configurar desde el celular" → pestaña **Plugin**).
- La pestaña **Plugins** aparece solo si hay alguno encendido, y nunca en el perfil infantil.
- **Actualizaciones:** una vez al día T-Max revisa el manifiesto de cada plugin y, si la versión es más nueva, lo baja.
- **Respaldos:** el respaldo (y "Exportar para la TV" de la PC) guarda la dirección, si está encendido y sus opciones.
  Al restaurar se vuelven a bajar.
- **T-MaxPro:** los plugins vienen del secreto `TMAX_PRO_PLUGINS` (ver `docs/t-maxpro.md`) y no se pueden quitar.

## Seguridad: la caja

El código del plugin corre **encerrado** en una página invisible (WebView; en T-Max PC con Qt, un motor de JavaScript aparte sin red ni archivos; en la otra T-Max PC, un iframe con
`sandbox="allow-scripts"`). Esa página:

- **no tiene red propia** (Content-Security-Policy `default-src 'none'`): todo lo que pide pasa por `tmax.fetch`, y
  T-Max solo deja conectarse a los sitios de su lista `hosts`;
- **no ve** las listas, contraseñas, MAC, la base de datos ni la pantalla de T-Max;
- solo puede mandar a reproducir enlaces (y subtítulos) de sus sitios `hosts`;
- no navega, no abre ventanas ni formularios.

Lo que contesta el plugin se revisa antes de dibujarlo (`packages/core/src/plugins.ts`): lo inválido se descarta.
Una caja sin uso se cierra sola a los 10 minutos.

T-Max no incluye ni recomienda plugins que eludan pagos o controles de acceso de otros servicios (regla 4 de
`CLAUDE.md`). Lo que muestre cada plugin es responsabilidad de quien lo hizo.

## Para quien los escribe

### Manifiesto (`manifest.json`)

```json
{
  "tmaxPlugin": 1,
  "id": "mi-plugin",
  "name": "Mi plugin",
  "version": "1.0.0",
  "description": "Qué trae (una línea).",
  "author": "Quién lo hizo",
  "homepage": "https://ejemplo.test/mi-plugin",
  "entry": "plugin.js",
  "icon": "icon.png",
  "hosts": ["ejemplo.test", "*.cdn.ejemplo.test"],
  "settings": [
    { "key": "url1", "label": "Dirección (opcional)", "type": "url", "hint": "https://…" }
  ]
}
```

- `id`: minúsculas, números, punto o guion. Si cambia, es otro plugin.
- `entry` e `icon`: relativos al manifiesto (o direcciones completas).
- `hosts`: los únicos sitios a los que podrá conectarse y desde los que podrá reproducir. `*.dominio` = subdominios.
  Máximo 20. `localhost` vale para probar.
- `version`: T-Max compara por números (`1.2.10` > `1.2.9`) para actualizar.
- `settings` (opcional): hasta 12 campos de texto que la persona llena en Ajustes → Plugins.

### Código (`plugin.js`)

Un archivo de JavaScript normal (sin `import`/`export`). Al final llama a `tmax.register` con sus funciones; todas
pueden ser `async`:

```js
tmax.register({
  async home() { return [{ id: 'nuevas', title: 'Lo nuevo', more: true, items: [/* títulos */] }]; },
  async browse(rowId, cursor) { return { items: [], next: null }; }, // "Ver más" (cursor null = primera página)
  async search(text) { return [/* títulos */]; },
  async details(id) { return { /* título completo */ }; },          // opcional
  async episodes(seriesId) { return [{ id: 'e1', season: 1, episode: 1, title: 'Piloto' }]; },
  async resolve(id) { return { url: 'https://cdn.ejemplo.test/v.mp4', subtitles: [{ url: '…/v.es.srt', lang: 'es', label: 'Español' }] }; },
});
```

Un **título**: `{ id, type: 'movie' | 'series', title, poster?, backdrop?, year?, description?, genres? }`.
Las películas se reproducen con `resolve(id)`; las series piden `episodes(id)` y cada episodio se reproduce con
`resolve(idDelEpisodio)`. `resolve` puede devolver `headers` (p. ej. `Referer`) y `durationSec`.

Lo que el plugin tiene a la mano:

| | |
|---|---|
| `tmax.fetch(url, { method, headers, body })` | GET/POST/HEAD solo a `hosts`. Devuelve `{ ok, status, url, headers, text(), json() }`. Máx. 8 MB, 30 s. |
| `tmax.settings.get(clave)` | lo que la persona escribió en sus opciones (texto, `''` si nada). |
| `tmax.storage.get(clave)` / `.set(clave, valor)` | textos que el plugin guarda para sí (hasta 300 claves). |
| `tmax.log(...)` | línea en Ajustes → Diagnóstico (máx. 30 por arranque). |

Errores: lanza `new Error('texto en español')`; T-Max lo muestra tal cual.

### Probarlo

En `clients/ios/test/plugins.test.ts` hay una caja de prueba en Node (sin internet) con un plugin inventado
(`clients/ios/test/fixtures/plugin`) que sirve de ejemplo. Para probar en la app, sirve la carpeta con `python3 -m http.server` y agrega
`http://<tu-ip>:8000/manifest.json` (con tu IP en `hosts`).

## Pendiente de diseñar

Acordado con Arturo como dirección; todavía no existe. Se diseña aquí antes de programarlo.

- **Catálogos independientes:** cada plugin conserva sus filas, su búsqueda y su avance; quitar uno no afecta a los demás.
- **Una sola búsqueda** para los conectores por dirección (enlaces directos de servidores de la persona).
- **Arranque sin red de plugins:** abrir la app no espera ni consulta a ningún plugin; se piden al entrar a su pestaña.
- **Formatos de otros proyectos:** solo lo común (buscar, filas, detalles, episodios y reproducir), sin sus pantallas propias.
