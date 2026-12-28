# T-Max PC

**La misma app de la TV y el iPad, para Windows, Mac y Linux.** No es una copia: usa el mismo código de
`clients/ios` (pantallas, listas, guía, películas y series, TMDB, Trakt, perfiles, Mis programas…). Cada arreglo
que se haga para el iPad le llega también a la PC.

## Cómo funciona

- **Pantallas:** la app del iPad (React Native) dibujada con *react-native-web* dentro de una ventana de **Tauri**.
- **Piezas nativas:** lo que en el iPad habla con el sistema tiene su versión de PC en `shims/` (Metro las cambia solo
  al compilar para web):
  | En el iPad | En la PC |
  |---|---|
  | expo-sqlite | SQLite en Rust (`src-tauri/src/db.rs`) |
  | expo-mpv | mpv dentro de la ventana (`tauri-plugin-libmpv`), un solo mpv detrás de la página |
  | expo-file-system / sharing | archivos en Rust + "Guardar como…" |
  | expo-notifications | avisos del sistema mientras T-Max PC está abierta |
  | expo-media-library ("guardar en Fotos") | copiar a la carpeta Videos/T-Max |
  | expo-secure-store | almacenamiento de la ventana (sin cifrar, como el respaldo) |
  | react-native-webview (caja de los plugins) | iframe con `sandbox="allow-scripts"` |
- **Red:** todo lo que va a otros servidores sale por Rust (sin las reglas del navegador; con el User-Agent/cookie que
  Stalker necesita). Directo de la PC a tus servidores: no hay servidores de T-Max.
- **Ojo en Windows (`pc/net.ts`):** ahí la página habla con Rust por `http://ipc.localhost`. Esas direcciones nunca se
  desvían; de 0.2.0 a 0.3.1 sí, se llamaban a sí mismas sin fin y la app no abría ("Out of Memory"). Arreglado en 0.3.2.
  El Action abre la app en un Windows real antes de terminar (`scripts/smoke.py`).
- **Nunca leer propiedades de mpv con formato `node`:** `libmpv-wrapper` rompe la memoria y se cierra el programa
  (pasaba al entrar a pantalla completa, hasta 0.3.2). Las pistas se leen como texto JSON (`trackList` en el shim).
- **Cierres inesperados (0.3.3):** cada paso del video se escribe al disco (`src-tauri/src/session.rs`). Si T-Max se cierra
  de golpe, al volver a abrir sus últimos pasos salen en Ajustes → Diagnóstico, y en esa sesión mpv lleva un registro
  detallado (`mpv.log`, en la carpeta de caché de la app; puede traer direcciones de tu lista: no lo publiques).
- **Prueba del Action:** reproduce un video y entra y sale de pantalla completa en un Windows real.
- **Guía (EPG), desde 0.3.1:** Rust la baja a un archivo temporal y la app la lee por pedazos (`src-tauri/src/epg.rs`,
  `pc/epgReader.ts`), como en la TV. Antes se cargaba entera: con guías
  grandes gastaba mucha memoria o la guía se perdía sin aviso. También abre `.gz` y `.xz`.
- **Lo exclusivo de PC** va detrás de un puente (`clients/ios/src/platform/pc.ts`), para que el código compartido no
  dependa de Tauri.

## Lo que la PC tiene de más (Ajustes → Computadora)

- **Motor de video:** mpv dentro de T-Max, **VLC** en su ventana o mpv en su ventana (para canales que fallen).
- **Opciones de mpv:** decodificación por hardware, segundos de buffer y opciones extra (nombre=valor).
- **Atajos de teclado** a tu gusto (canal arriba/abajo, salir, pantalla completa, silencio, pausa, adelantar…).
- **Pantalla completa** de verdad (todo el monitor) al abrir un canal, película o plugin, desde 0.3.4; se apaga aquí.
  Se entra y sale con el botón, doble clic en el video o la tecla F; Escape sale del video y la ventana regresa a su
  tamaño (`clients/ios/src/platform/usePcFullscreen.ts`).
- **Exportar para la TV** (formato de T-Max TV) además del respaldo normal para iPhone/iPad/Android. Lleva también
  los plugins instalados (la TV los vuelve a bajar).

Como en el iPad: **Ajustes → Plugins** y la pestaña **Plugins** (ver `docs/plugins.md`).

## Por ahora no (en PC)

- Multivista (un solo mpv por ventana).
- Imagen en ventana (PiP).
- Video integrado en Mac y Linux: el plugin de mpv solo está probado en Windows; en Mac/Linux, si no sale el video,
  usa VLC o mpv en su ventana (Ajustes → Computadora).
- Actualización automática.
- Los avisos (¿Quitar…?) usan el diálogo de la computadora (antes, en la PC, no salían).

## Compilar

GitHub → **Actions → "App PC (T-Max)" → Run workflow**. Instaladores en **Artifacts** (14 días; es para probar).
Para publicarla: **Publicar versión**, casilla Computadora (Release `pc-v<versión>`). Archivos:

| Sistema | Archivo | Notas |
|---|---|---|
| Windows | `T-Max PC_…_x64-setup.exe` (o `.msi`) | mpv ya incluido |
| Mac | `.dmg` (hecho para Mac Intel; en Mac con chip Apple corre con Rosetta) | instala mpv con `brew install mpv`; si no sale el video, usa VLC |
| Linux | `.deb` o `.AppImage` | necesita `libmpv2` (`sudo apt install libmpv2`) |

No están firmados: en Windows "Más información → Ejecutar de todas formas"; en Mac
`xattr -cr "/Applications/T-Max PC.app"`.

## Desarrollo

```
cd clients/pc
npm install
npx tauri-plugin-libmpv-api setup-lib   # baja mpv para el video
npm run tauri dev
```

Estado (0.2.0): compilada y probada en Linux sin video (interfaz, base de datos, agregar una lista M3U de prueba,
grupos, canales y vista previa). Sin probar todavía en Windows ni Mac, ni el video con mpv.
