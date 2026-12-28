# Reglas del proyecto T-Max

Lee esto antes de tocar el repositorio.

## Contexto

- Dueño: Arturo. No programa; Claude escribe el código. Explica cada paso en español, pide confirmación antes de cambios grandes y presenta el plan completo antes de ejecutar.
- Uso personal/familiar con instalación manual. No hay publicación en tiendas.
- **El repositorio es PÚBLICO.** Todo lo que entra aquí lo puede ver cualquiera.

## Prohibido

1. Código, recursos, textos, layouts, iconos o assets de apps **cerradas o decompiladas** (p. ej. TiviMate), y logos, nombres o marca de cualquier otra app (Nuvio, AerioTV, IPTVnator…).
   - **Sí se permite** reutilizar código de proyectos de **código abierto** con licencia compatible con GPL-3.0 (MIT, BSD, Apache-2.0, LGPL, GPL-3.0; AGPL-3.0 solo en archivos marcados como tales). Condiciones: conservar su aviso de copyright, registrarlo en `AVISOS-DE-TERCEROS.md`, citar el origen en un comentario del archivo y en el mensaje del commit.
   - Antes de reutilizar, verificar la licencia en el repositorio original (no fiarse de lo que diga un tercero).
2. Credenciales, URLs con usuario/contraseña, MACs reales de portales, tokens o dominios reales de proveedores — en código, fixtures, logs, issues o commits. Usar dominios `*.test` / `*.invalid` y datos inventados.
3. Backend propio, proxy, analítica, crash reporting remoto, Firebase/Supabase o similares.
4. Eludir DRM o controles de acceso.
5. Actualizar SDKs o dependencias mayores sin correr la matriz de pruebas.
6. Marcar una función o plataforma como "compatible" sin prueba en dispositivo real.

## Estructura

- `docs/` — arquitectura, ADRs, compatibilidad, seguridad, backlog.
- `contracts/` — JSON Schema, fixtures sintéticos y casos dorados que todos los clientes deben pasar.
- `packages/core` — dominio en TypeScript puro (sin dependencias): parsers M3U/XMLTV, clientes Xtream/Stalker, emparejado EPG, redacción. La red se inyecta (`HttpClient`); el núcleo nunca llama a `fetch` ni a servidores.
- `poc/` — pruebas de viabilidad desechables (Fase 0). No son la app final.
- `clients/ios` — app React Native (Expo) para iPhone/iPad; consume `@tmax/core` vía `file:` y Metro (`metro.config.js`).
- `clients/tv` — T-Max TV (Android TV; Apple TV después) con React Native TV (`react-native-tvos`). Comparte `clients/ios/src` (datos, reproductor, tipografía) vía Metro (`@shared/…`); pantallas propias para control remoto.
- `clients/roku` — BrightScript.
- `clients/pc` — T-Max PC (Windows, Mac, Linux): la MISMA app de `clients/ios` (App.tsx y `src/`) dibujada con react-native-web dentro de Tauri. Las piezas nativas del iPad se cambian por su versión de PC en `clients/pc/shims/` (vía Metro, solo al compilar para web): SQLite en Rust, archivos, avisos y video con mpv (`tauri-plugin-libmpv`). Lo exclusivo de PC va detrás de `clients/ios/src/platform/pc.ts` (puente), para que el código compartido no dependa de Tauri.
- `clients/` — (futuro) `tv-web` (Tizen + webOS).
- `plugins/` — plugins oficiales en el formato de T-Max (manifiesto + `plugin.js`; ver `docs/plugins.md`). Cada uno con su licencia. La app los instala desde la dirección de su manifiesto; corren encerrados (sin red propia, solo los sitios de su manifiesto).

No crear carpetas vacías para fases futuras.

## Compilación

- Todo se compila en GitHub Actions (repo público → runners estándar gratuitos).
- iOS se entrega como `.ipa` **sin firmar**; Arturo lo firma con Flarestore.

## Ramas

- `main`: solo lo que Arturo ya probó. Se publica únicamente desde ahí (los plugins también se actualizan desde `main`).
- Cada cambio va en su rama corta (`pc/…`, `tv/…`, `ios/…`, `core/…`, `prueba/…`). Arturo la compila eligiéndola en
  "Run workflow" y, cuando confirma que funciona, se une a `main` con `git merge --no-ff` y se borra.
- Si toca código compartido (`packages/core`, `clients/ios/src`), decirle qué otras apps hay que revisar antes de unir.
- `cherry-pick` solo para adelantar un arreglo urgente. Sin ramas permanentes por plataforma.
- Los documentos y reglas que no cambian ninguna app pueden ir directo a `main`.

## Commits

- Mensajes en español, cortos y descriptivos.
- Revisar `git diff --cached` en busca de secretos antes de cada commit.
