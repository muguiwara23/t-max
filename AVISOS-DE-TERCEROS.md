# Avisos de terceros

T-Max es software libre (GPL-3.0). Algunas partes se basan en proyectos de código abierto con licencias compatibles.
Cada entrada indica qué se tomó, de dónde y bajo qué licencia (ver `docs/adr/0005-desarrollo-limpio-y-repo-publico.md`).

## IPTVnator — MIT

- **Origen:** https://github.com/4gray/iptvnator
- **Qué se tomó (adaptado a TypeScript sin dependencias):** flujo de inicio de sesión Stalker (handshake con `prehash`,
  `get_profile` con identidad MAG250 completa y `metrics`, `do_auth` para portales con usuario), parámetros del perfil
  del decodificador, codificación del parámetro `cmd`, cabeceras/cookie (`SN`, `__cfduid`), derivación de `device_id`,
  detección de respuestas de rechazo y de conflicto de aparato, y la cadencia del watchdog según `watchdog_timeout`.
- **También (2026-12-01):** lectura del videoclub Stalker: id en `id`/`stream_id`/`movie_id`, títulos y carteles en varios
  campos, `cmd` opcional, categoría también en `genre`, y resolución de archivos (`/media/file_<id>.mpg`) para películas y
  episodios por temporada (`get_ordered_list` con `movie_id`/`season_id`/`episode_id`).
- **También (2026-12-07):** reglas para abrir canales en vivo: el enlace fijo sin `create_link` cuando
  `use_http_tmp_link` y `use_load_balancing` vienen en 0 y el `cmd` es http(s) que no apunta a localhost
  (`stalker-link-semantics.utils.ts`), y mandar la cookie de la MAC solo al mismo host del portal
  (`stalker-live-playback.utils.ts`). Reescrito, no copiado.
- **Dónde:** `packages/core/src/stalker.ts`.

```
MIT License

Copyright (c) 2019-2026 4gray

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
documentation files (the "Software"), to deal in the Software without restriction, including without limitation the
rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit
persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the
Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE
WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
```

## Componentes de terceros incluidos al compilar

- **libmpv / MPVKit** (LGPL-2.1+ / GPL según configuración), **FFmpeg** (LGPL/GPL), **expo-mpv** (GPL-3.0): reproductor del iPad.

## ARVIO — Apache-2.0

- **Origen:** https://github.com/ProdigyV21/ARVIO (revisado el 2026-11-29, commit `1d7126d`). Copyright 2024 ARVIO.
- **Qué se tomó (adaptado, en Kotlin dentro de un parche a `expo-video`, y como valores en TypeScript):**
  - Arranque del video en cualquier cuadro clave de MPEG-TS/HLS (`FLAG_ALLOW_NON_IDR_KEYFRAMES`) y preparación HLS desde el primer segmento.
  - Tiempos de conexión de red para canales en vivo (conexión 8 s, lectura 15 s) y detección de buffer/imagen congelados (12 s / 8 s).
  - Perfil de buffer para TVs con poca memoria (≈30 s, tope en MB, prioridad al tamaño y no al tiempo).
- **Dónde:** `clients/tv/patches/expo-video+57.0.5.patch`, `clients/tv/src/tvPrefs.ts` (`exoBuffer`), `clients/tv/src/TvVideo.tsx`.
- No se tomaron logotipos, nombre, textos, diseño visual ni sus servicios en la nube.

```
Licensed under the Apache License, Version 2.0 (the "License"); you may not use this file except in compliance with
the License. You may obtain a copy of the License at

    http://www.apache.org/licenses/LICENSE-2.0

Unless required by applicable law or agreed to in writing, software distributed under the License is distributed on
an "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied. See the License for the
specific language governing permissions and limitations under the License.
```

## jellyfin-androidx-media (decodificador FFmpeg para Media3) — GPL-3.0

- **Origen:** https://github.com/jellyfin/jellyfin-androidx-media (licencia GPL-3.0 verificada en el repositorio, 2026-12-01).
  Se usa la biblioteca publicada `org.jellyfin.media3:media3-ffmpeg-decoder:1.9.0+1` (incluye FFmpeg con los decodificadores
  de audio flac, alac, pcm, mp3, aac, ac3, eac3, dca, mlp y truehd).
- **Para qué:** que T-Max TV reproduzca el audio AC3/E-AC3/DTS de algunos canales en TVs que no lo decodifican.
- **Dónde:** dependencia añadida a `expo-video` mediante `clients/tv/patches/expo-video+57.0.5.patch`.
- Sin cambios en su código. La licencia completa: https://www.gnu.org/licenses/gpl-3.0.html

## XZ for Java (org.tukaani:xz 1.10) — dominio público / 0BSD

- **Origen:** https://tukaani.org/xz/java.html · https://github.com/tukaani-project/xz-java (sin restricciones de licencia).
- **Para qué:** abrir guías XMLTV comprimidas en `.xz` en T-Max TV (las `.gz` usan el descompresor que trae Android).
- **Dónde:** dependencia de `clients/tv/modules/tmax-tv/android/build.gradle`. Sin cambios en su código.

## Noto Sans Medium y Noto Sans SemiBold — SIL Open Font License 1.1

- **Origen:** fuentes Noto de Google (versión 2.000; "Copyright 2015 Google Inc. All Rights Reserved."). La licencia
  OFL 1.1 viene declarada dentro de los propios archivos (tabla `name`) y se verificó el 2026-12-06.
- **Para qué:** letra de los subtítulos en T-Max TV (elegible en Ajustes → Películas y series → Subtítulos).
- **Dónde:** `clients/tv/modules/tmax-tv/android/src/main/assets/fonts/` (`NotoSans-Medium.ttf`, `NotoSans-SemiBold.ttf`),
  con la licencia completa en `OFL.txt` junto a ellas. Sin cambios en las fuentes.

## qrcode-generator (QR Code Generator for JavaScript) — MIT

- **Origen:** paquete npm `qrcode-generator` 2.0.4, de github.com/kazuhikoarase/qrcode-generator.
  "Copyright (c) 2009 Kazuhiko Arase" — licencia MIT (declarada en el paquete y en la cabecera de `dist/qrcode.js`;
  verificada el 2026-12-13). "QR Code" es marca registrada de DENSO WAVE INCORPORATED.
- **Para qué:** el código QR de la pantalla para conectar Trakt en T-Max TV (abre la página de activación).
- **Dónde:** dependencia de `clients/tv` (sin cambios); se dibuja con react-native-svg en `clients/tv/src/QrCode.tsx`.

## tauri-plugin-libmpv — MPL-2.0 (dependencia de T-Max PC)

- **Origen:** https://github.com/nini22P/tauri-plugin-libmpv (licencia verificada en el repositorio: Mozilla Public License 2.0).
- **Qué se usa:** se instala como dependencia (crate de Rust y paquete `tauri-plugin-libmpv-api`), sin modificarlo. Mete el
  video de mpv en la ventana de T-Max PC.
- **Dónde:** `clients/pc/src-tauri/Cargo.toml`, `clients/pc/package.json`, `clients/pc/shims/expo-mpv/index.tsx`.

## libmpv-wrapper — LGPL-2.1 (binario incluido en T-Max PC)

- **Origen:** https://github.com/nini22P/libmpv-wrapper (licencia verificada en el repositorio: GNU LGPL 2.1).
- **Qué se usa:** la librería compilada (`libmpv-wrapper.dll/.so/.dylib`) que descarga el Action al compilar y va junto al
  programa. No se modifica.

## mpv (libmpv) — LGPL-2.1+ (binario incluido en T-Max PC para Windows)

- **Origen:** https://mpv.io — en Windows se incluye `libmpv-2.dll` de las compilaciones "lgpl" de
  https://github.com/zhongfly/mpv-winbuild, que descarga el Action al compilar. En Mac y Linux se usa el mpv instalado en
  el sistema. No se modifica.

## Plugin "Internet Archive" (kino-plugin-archive) — Apache-2.0

- **Origen:** https://github.com/kinotvapp/kino-plugin-archive (licencia Apache 2.0 verificada en el repositorio el
  2026-12-27, commit `f56df3a`). Copyright 2026 kinotvapp.
- **Qué se tomó (adaptado):** la lógica de datos del plugin (búsquedas en archive.org, filtros de dominio público por
  edad, elegir el mejor mp4, subtítulos, orden de episodios) y las funciones de orden por parecido de su SDK
  (`sdk/kino-rank.mjs`). Se cambió a la API de plugins de T-Max; su pantalla propia no se tomó.
- **Dónde:** `plugins/internet-archive/plugin.js`, con su `NOTICE` y `LICENSE-APACHE-2.0` en la misma carpeta. Ese
  plugin se distribuye bajo Apache 2.0 (no forma parte del código GPL de la app: se descarga aparte).

## react-native-webview — MIT

- **Origen:** paquete npm `react-native-webview` 13.16.1 (github.com/react-native-webview/react-native-webview).
- **Para qué:** la "caja" invisible donde corre el código de cada plugin, sin red propia (`clients/ios/src/ui/PluginHost.tsx`).
- **Dónde:** dependencia de `clients/ios` y `clients/tv`, sin cambios. En T-Max PC se cambia por un iframe
  (`clients/pc/shims/react-native-webview.tsx`).

## flate2 y liblzma (crates de Rust) — MIT / Apache-2.0

- **Origen:** paquetes `flate2` y `liblzma` de crates.io; `liblzma` incluye liblzma de XZ Utils (0BSD).
- **Para qué:** abrir guías XMLTV comprimidas (`.gz` y `.xz`) en T-Max PC, sin cargarlas enteras en la memoria.
- **Dónde:** dependencias de `clients/pc/src-tauri/Cargo.toml`, sin cambios.

## Qt 6 — LGPL-3.0 / GPL-3.0 (solo en la prueba `poc/pc-qt`)

- **Origen:** https://www.qt.io (módulos Core, Gui, Qml, Quick, Network, OpenGL y Svg), sin cambios.
- **Para qué:** las pantallas de la prueba de T-Max PC propia. En Linux se usa el del sistema; en Windows sus librerías van
  junto al programa como archivos aparte (se pueden cambiar), copiadas por `windeployqt`.

## QuickJS-ng 0.19.0 — MIT (solo en la prueba `poc/pc-qt`)

- **Origen:** https://github.com/quickjs-ng/quickjs (commit `1be9d97`, licencia revisada en su repositorio el 2026-12-28).
- **Para qué:** el motor de JavaScript donde corren encerrados los plugins. Va dentro del programa, sin cambios.

```
The MIT License (MIT)

Copyright (c) 2017-2026 Fabrice Bellard
Copyright (c) 2017-2024 Charlie Gordon
Copyright (c) 2023-2026 Ben Noordhuis
Copyright (c) 2023-2026 Saúl Ibarra Corretgé

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
documentation files (the "Software"), to deal in the Software without restriction, including without limitation the
rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit
persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the
Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE
WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
```

## Cabeceras de mpv (`client.h`, `render.h`, `render_gl.h`) — ISC

- **Origen:** https://github.com/mpv-player/mpv, versión 0.37 (carpeta `libmpv`), con su aviso de copyright, sin cambios.
- **Dónde:** `poc/pc-qt/terceros/mpv/`. Solo describen cómo hablar con mpv; la librería se carga al abrir la app.
