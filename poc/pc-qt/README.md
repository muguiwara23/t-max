# T-Max PC propia con Qt (prueba)

Prueba de la decisión [ADR-0012](../../docs/adr/0012-pc-propia-qt.md): T-Max PC sin ventana web, con el video dentro de la
misma pantalla que los botones y pensada para control remoto. **No reemplaza a T-Max PC** ni toca sus listas: guarda lo
suyo aparte y se puede borrar sin más.

## Probarla
GitHub → Actions → **App PC propia con Qt (prueba)** → la última ejecución → **Artifacts**:
- **Windows:** `T-Max-Qt-Windows` → descomprimir la carpeta completa → abrir `tmax-qt.exe` (no se instala).
- **Lubuntu/Ubuntu 24.04 o más nuevo:** `T-Max-Qt-Linux` → `sudo apt install ./T-Max-Qt-Linux.deb`. Usa el Qt y el mpv del sistema.

| Botón | Qué hace |
|---|---|
| Flechas, OK, Atrás (Esc) | Moverse, elegir, regresar. En pantalla completa: ↑ ↓ cambian de canal, ← abre la lista, OK muestra los botones |
| E | Guía: ↑ ↓ canales, ← → horas, OK para ver lo que está al aire (el video sigue en la esquina) |
| G | 4 canales a la vez (el sonido sigue al cuadro marcado) |
| P | Ventana flotante (se arrastra; doble clic u OK para regresar) |
| I | Datos: resolución, cuadros perdidos, si decodifica la tarjeta de video |
| M / Menú | Menú → **Control**: ver qué manda cada botón del control y asignarlo |
| F, A, S, Espacio, + − | Pantalla completa, audio, subtítulos, pausa, volumen |

## Cómo está hecha
- `js/cerebro.ts` usa `packages/core` **sin cambios**; corre en el motor de JavaScript de Qt, en su propio hilo (`src/cerebro.cpp`).
- `src/guia.cpp`: la guía (XMLTV, también .gz) se lee en C++ mientras baja, porque el motor de JavaScript de Qt tardaba
  minutos con una grande. Mismas reglas que el núcleo: `prueba-guia` la compara con `contracts/fixtures/xmltv`. El
  emparejado con los canales sí es el del núcleo. Se guarda en disco y se renueva cada 6 horas (de 3 h atrás a 48 h adelante).
- `js/mapa.js`: un `Map`/`Set` rápido; el de Qt busca uno por uno.
- `src/mpvitem.cpp`: cada video es una pieza de la pantalla con su propio mpv. Cambiar de tamaño no reconecta.
- `src/control.cpp`: todo botón se vuelve una acción; las pantallas (`qml/`) solo conocen acciones.
- `qml/PruebaAuto.qml` + `prueba/correr.py`: se recorre sola y revisa que la imagen salga bien (se corre en Windows y Linux).
- Compilar aquí: `npm ci && npm run preparar && cmake -B build -G Ninja && cmake --build build`.
- `TMAX_REGISTRO=<carpeta>` guarda el registro de mpv (trae direcciones: no publicarlo). `TMAX_MPV="nombre=valor;…"` prueba ajustes.

## Límites conocidos
- Solo TV en vivo con Xtream o M3U. Sin películas, series, Stalker, plugins, perfiles ni grabación.
- Guía: sin recordatorios ni programas pasados; no lee guías `.xz`; si la lista M3U trae varias, usa la primera.
- La lista y su contraseña se guardan sin cifrar en esta computadora, igual que en T-Max PC.
- HDR se ve convertido a color normal. HDR real necesita otra forma de dibujar.
- En Linux con X11, algunos controles mandan botones con números altos que el sistema no pasa a los programas. Si en la
  pantalla **Control** no aparece nada al apretar uno, es eso, y se arregla con una regla del sistema.
- Sin tarjeta de video usa escalado simple: el fino sale rayado con los gráficos por software de Mesa (también en mpv solo).
