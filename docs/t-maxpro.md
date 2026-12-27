# T-MaxPro (listas integradas)

T-MaxPro es la misma app que T-Max, pero:

- trae las listas ya puestas: se abre y va directo a los canales;
- no deja agregar, editar, ver ni respaldar listas (no se ven la dirección, el usuario ni la contraseña);
- no busca actualizaciones en los Releases públicos (instalaría la app normal);
- tiene otro nombre e identificador (`com.muguiwara23.tmax.pro`, `com.muguiwara23.tmax.tv.pro`), así que puede
  convivir con T-Max en el mismo aparato.
- **acomoda solos los canales** de todas las listas en 4 secciones (ver abajo).

Las listas **nunca** están en el repositorio: viven en un secreto de GitHub y solo se meten en la copia que compila el
Action. En el repositorio, `clients/ios/src/edition.json` siempre dice `{ "pro": null }` (una prueba lo revisa).

## 1. Poner el secreto (una vez, o cada vez que cambies las listas)

GitHub → tu repositorio → **Settings → Secrets and variables → Actions → New repository secret**

- **Name:** `TMAX_PRO_LISTAS`
- **Secret:** el JSON con tus listas (plantilla abajo).

Para cambiarlo después: en esa misma página, el lápiz junto a `TMAX_PRO_LISTAS`.

### Plugins integrados (opcional)

Otro secreto (o una **variable**, en la pestaña *Variables* de esa misma página), aparte de las listas:

- **Name:** `TMAX_PRO_PLUGINS`
- **Valor:** la dirección del manifiesto de cada plugin, **una por línea**. Por ejemplo, el de Internet Archive:

  ```
  https://raw.githubusercontent.com/muguiwara23/t-max/main/plugins/internet-archive/manifest.json
  ```

Al abrir, T-MaxPro instala esos plugins sola (necesita internet la primera vez) y aparece la pestaña **Plugins**.
Nadie los puede quitar ni agregar otros desde la app; en Ajustes → Plugins solo se ven. Si quitas una dirección del
secreto y vuelves a compilar, ese plugin se borra al abrir. Una vez al día se buscan versiones nuevas de cada plugin.
Sin este secreto, T-MaxPro funciona igual, sin pestaña Plugins.

## 2. Compilar

GitHub → **Actions → "T-MaxPro (listas integradas)" → Run workflow**, y eliges `todas`, `android-tv`, `android` o `ios`.

Al terminar, los archivos quedan abajo en la página de esa ejecución (**Artifacts**):
`T-MaxPro-TV-apk`, `T-MaxPro-android-apk`, `T-MaxPro-ipa-sin-firmar`. **Se borran solos en 1 día.**

Aviso: el repositorio es público. Mientras existen, cualquier persona con cuenta de GitHub podría bajarlos, y quien
tenga el APK o la IPA puede sacar las listas de adentro. Por eso conviene usar en tu servidor un usuario solo para
T-MaxPro: si se filtra, lo borras y listo.

## 3. Plantilla del secreto

Puedes poner una o varias listas. Los datos de ejemplo son inventados (`*.test`): cámbialos por los tuyos.

```json
{
  "listas": [
    {
      "nombre": "Principal",
      "tipo": "dispatcharr",
      "servidor": "https://iptv.ejemplo.test",
      "usuario": "familia",
      "contrasena": "cambia-esto",
      "formato": "hls"
    },
    {
      "nombre": "Lista M3U",
      "tipo": "m3u",
      "url": "https://lista.ejemplo.test/canales.m3u",
      "epg": "https://guia.ejemplo.test/guia.xml"
    },
    {
      "nombre": "Portal",
      "tipo": "stalker",
      "portal": "http://portal.ejemplo.test/c/",
      "mac": "00:1A:79:00:00:00"
    }
  ],
  "actualizar_horas": 24
}
```

| Campo | Para qué |
|---|---|
| `tipo` | `dispatcharr` o `xtream` (son lo mismo), `m3u` o `stalker` |
| `nombre` | Lo que se ve en las pestañas de listas (opcional) |
| `servidor`, `usuario`, `contrasena` | Xtream / Dispatcharr |
| `url` | Lista M3U |
| `portal`, `mac` | Stalker |
| `epg` | Guía XMLTV propia (opcional) |
| `formato` | `hls`, `ts` o `auto` (opcional; si no, el de la app) |
| `pais` | País de la lista para los canales que no dicen de dónde son: `MX`, `LATAM`, `US`, `ES` o `UK` (opcional) |
| `actualizar_horas` | Cada cuántas horas se actualizan solas las listas al abrir (0 = nunca; 24 si no se pone) |

Si el secreto falta o está mal escrito, el Action falla al principio con un aviso que dice qué campo falta (sin
mostrar nunca tus datos).

## Cómo cambia las listas en los aparatos

Al abrir, la app compara sus listas con las que trae adentro. Si compilaste con un secreto distinto, las reemplaza
y las vuelve a descargar. Los favoritos y nombres propios de los canales se conservan mientras la lista siga en la
misma posición dentro de `listas`.

## Canales acomodados solos

Cada vez que se actualiza una lista, T-MaxPro junta los canales de **todas** las listas y arma:

| Sección | Qué lleva |
|---|---|
| **México** | Todo lo de México, incluidos los deportes |
| **Latinoamérica** | Todo lo latino (y de cada país latinoamericano), incluidos los deportes |
| **Deportes** | Solo deportes de México, EE. UU., España y Reino Unido |
| **Entretenimiento** | Lo de México y Latinoamérica que no es deporte |

- Un canal puede salir en dos secciones (un deporte mexicano va en México y en Deportes).
- Lo que no entra en ninguna sección no se muestra.
- El país se lee del nombre del canal ("US |", "MX:", "[ES]", "USA ESPN"…) y, si no lo trae, del nombre del grupo, en
  cualquier idioma (Mexico, Mexican, Mexique, MX, Latino, Latin, LatinAmerica…). Si tampoco, se usa `pais` de la lista.
- Los nombres se limpian ("US | ESPN HD" → "ESPN") y los repetidos se juntan: se queda la mejor calidad.
- Las reglas están en `clients/ios/src/data/lineup-model.ts` (con pruebas en `clients/ios/test/lineup.test.ts`).
- T-Max normal no cambia: esto solo existe en T-MaxPro.
