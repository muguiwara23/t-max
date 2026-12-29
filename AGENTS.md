# Reglas del proyecto T-Max

Las siguen **todas** las IAs que trabajen aquí (Claude, Codex u otra). Es el único archivo de reglas: `CLAUDE.md` solo
apunta a este. Si una regla cambia, se cambia aquí. Léelo completo antes de tocar el repositorio.

## Contexto

- Dueño: Arturo. No programa: el código lo escriben las IAs. Explícale en español y sin tecnicismos;
  presenta el plan completo y espera su "sí" antes de cambios grandes.
- Uso personal/familiar con instalación manual. No hay publicación en tiendas.
- **El repositorio es PÚBLICO.** Todo lo que entra aquí lo puede ver cualquiera.

## Prohibido

1. Código, recursos, textos, layouts, iconos o assets de apps **cerradas o decompiladas** (p. ej. TiviMate), y logos, nombres o marca de cualquier otra app (Nuvio, AerioTV, IPTVnator…).
   - **Sí se permite** reutilizar código de proyectos de **código abierto** con licencia compatible con GPL-3.0 (MIT, BSD, Apache-2.0, LGPL, GPL-3.0; AGPL-3.0 solo en archivos marcados como tales). Condiciones: conservar su aviso de copyright, registrarlo en `AVISOS-DE-TERCEROS.md`, citar el origen en un comentario del archivo y en el mensaje del commit.
   - Antes de reutilizar, verificar la licencia en el repositorio original (no fiarse de lo que diga un tercero).
2. Credenciales, URLs con usuario/contraseña, MACs reales de portales, tokens o dominios reales de proveedores — en código, fixtures, logs, issues o commits. Usar dominios `*.test` / `*.invalid` y datos inventados.
3. Backend propio, proxy, analítica, crash reporting remoto, Firebase/Supabase o similares.
4. Eludir DRM o controles de acceso. Tampoco plugins o conectores que saquen contenido de servicios sin permiso (firmas
   copiadas, cuentas compartidas, buscadores de enlaces en sitios no autorizados).
5. Actualizar SDKs o dependencias mayores sin correr la matriz de pruebas.
6. Marcar una función o plataforma como "compatible" sin prueba en dispositivo real.
7. Subir la llave de firma (keystore) o los archivos de T-MaxPro con listas adentro. T-MaxPro nunca va en un Release.

## Ramas

- `main`: solo lo que Arturo ya probó. Se publica únicamente desde ahí (los plugins también se actualizan desde `main`).
- Nada de desarrollar funciones directo en `main`. Cada cambio va en su rama corta: `pc/…`, `tv/…`, `ios/…`, `core/…`,
  `roku/…`, `proyecto/…`, `prueba/…`.
- Arturo compila la rama eligiéndola en "Run workflow". Cuando confirma que funciona, se une a `main` con
  `git merge --no-ff` y se borra. **Nadie une una función sin su aprobación.**
- `cherry-pick` solo para adelantar un arreglo urgente y aislado. Sin ramas permanentes por plataforma.
- Los documentos que no cambian ninguna app ni estas reglas pueden ir directo a `main`.

## Dos IAs en el mismo repositorio

- **Una rama la trabaja una sola IA.** La otra puede revisarla y opinar, no subirle cambios, salvo que Arturo lo pida.
- Antes de empezar: `git fetch`, ver las ramas abiertas (`git branch -r`) y no abrir otra para lo mismo.
- Rama nueva siempre desde `origin/main` al día. Nunca `push --force` a `main` ni a la rama de la otra IA.
- No rehacer, renombrar ni reordenar código ajeno a la tarea: hace chocar las ramas.
- Lo que la otra necesite saber (decisiones, pendientes) queda en el repositorio (`docs/` o el mensaje del commit), no
  solo en el chat.

## Cada cambio dice a quién afecta

- `packages/core` y `clients/ios/src` los comparten iPhone, iPad, Android, Android TV y las dos PC. Si se tocan, el mensaje del
  commit lleva una línea `Afecta: …` y a Arturo se le dice qué apps revisar antes de unir.
- Los plugins de `plugins/` llegan solos a todos los aparatos al entrar a `main`: subir la versión de su manifiesto.
- Los Actions **Revisar todas las apps** y **App PC con Qt** corren solos en cada rama (el segundo, si se tocó algo que usa). En rojo no se une. En verde solo significa que compila y
  pasa las pruebas, no que esté probado.
- Referencia mínima para probar en Android: **Android 9**.

## Lo que ya funciona se cuida

- Las funciones de IPTV que ya existen (Xtream, M3U, Stalker, guía, grabación, respaldos) no se quitan ni se cambian como
  efecto secundario de otra tarea.
- Trabajando en plugins o extensiones no se toca el reproductor (mpv/ExoPlayer, `expo-mpv`, `tauri-plugin-libmpv`).
- Base de datos y ajustes: solo migraciones que agregan. Nada de borrar o rehacer tablas, listas, favoritos o avance de la
  persona. Los respaldos viejos se tienen que seguir pudiendo restaurar.
- Todo corre en el aparato. Una función que mande datos fuera va apagada por defecto y con aviso.

## Estructura

- `docs/` — arquitectura, ADRs, compatibilidad, seguridad, backlog.
- `contracts/` — JSON Schema, fixtures sintéticos y casos dorados que todos los clientes deben pasar.
- `packages/core` — dominio en TypeScript puro (sin dependencias): parsers M3U/XMLTV, clientes Xtream/Stalker, emparejado EPG, redacción. La red se inyecta (`HttpClient`); el núcleo nunca llama a `fetch` ni a servidores.
- `poc/` — pruebas de viabilidad desechables (Fase 0). No son la app final. Excepción: `poc/pc-qt` (abajo).
- `poc/pc-qt` — T-Max PC **nueva**, con Qt (Windows y Linux; ver su `README.md` y ADR-0012). Aprobada por Arturo; va a reemplazar a `clients/pc`, que sigue siendo la publicada mientras tanto. Pantallas propias, pero **la misma parte de datos y de plugins del iPad** (`clients/ios/src/data`, `clients/ios/src/plugins`) corriendo en el motor de JavaScript de Qt: si esa parte pide algo nuevo de `react-native` o Expo, hay que agregarlo en `poc/pc-qt/js/piezas/`.
- `clients/ios` — app React Native (Expo) para iPhone/iPad; consume `@tmax/core` vía `file:` y Metro (`metro.config.js`).
- `clients/tv` — T-Max TV (Android TV; Apple TV después) con React Native TV (`react-native-tvos`). Comparte `clients/ios/src` (datos, reproductor, tipografía) vía Metro (`@shared/…`); pantallas propias para control remoto.
- `clients/roku` — BrightScript.
- `clients/pc` — T-Max PC (Windows, Mac, Linux): la MISMA app de `clients/ios` (App.tsx y `src/`) dibujada con react-native-web dentro de Tauri. Las piezas nativas del iPad se cambian por su versión de PC en `clients/pc/shims/` (vía Metro, solo al compilar para web): SQLite en Rust, archivos, avisos y video con mpv (`tauri-plugin-libmpv`). Lo exclusivo de PC va detrás de `clients/ios/src/platform/pc.ts` (puente), para que el código compartido no dependa de Tauri.
- `clients/` — (futuro) `tv-web` (Tizen + webOS).
- `plugins/` — (vacía por ahora, por eso no existe) plugins propios en el formato de T-Max (manifiesto + `plugin.js`; ver `docs/plugins.md`). Cada uno con su licencia. La app los instala desde la dirección de su manifiesto; corren encerrados (sin red propia, solo los sitios de su manifiesto).

No crear carpetas vacías para fases futuras.
- `scripts/publicar.mjs` — publicar cada app y armar los avisos de versión.

## Compilar, revisar y publicar

- Todo se compila en GitHub Actions (repo público → máquinas estándar gratuitas) y **lo lanza Arturo**: avisarle cuando toque.
- Los botones **App iOS / Android / Android TV / PC / Roku** compilan para probar (también una rama). No publican.
- **Publicar versión** (solo desde `main`): Arturo marca las apps que quiera; cada una sale en su propio Release
  (`ios-v…`, `android-v…`, `tv-v…`, `pc-v…`, `roku-v…`). Antes hay que subir el número de versión de **esa** app.
- Si el último commit de `main` cambió `.github/workflows`, GitHub puede negarse a crear la etiqueta («403 Resource not
  accessible by integration»): antes de publicar, que haya un commit después que no toque los flujos.
- iOS se entrega como `.ipa` **sin firmar**; Arturo lo firma con Flarestore. Compilar en Mac Intel (`macos-15-intel`).
- Revisar en local lo que se tocó: `npm test` (raíz) y, en cada `clients/…`, `npm run typecheck` y `npm test`.

| App | Dónde está su versión |
|---|---|
| iPhone, iPad y Android | `clients/ios/app.json` (`version`, `buildNumber`, `versionCode`) y `clients/ios/src/version.ts` |
| Android TV | `clients/tv/app.json` (`version`, `versionCode`) y `clients/tv/src/version.ts` |
| PC | `clients/pc/package.json` y `package-lock.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, `pc/bootstrap.ts` |
| PC nueva (Qt) | `poc/pc-qt/CMakeLists.txt` (`project(… VERSION …)`) |
| Roku | `clients/roku/manifest` |

## Commits

- Mensajes en español, cortos y descriptivos.
- Revisar `git diff --cached` en busca de secretos antes de cada commit.
