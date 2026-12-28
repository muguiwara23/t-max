# T-Max PC propia con Qt (prueba)

Prueba de la decisión [ADR-0012](../../docs/adr/0012-pc-propia-qt.md): T-Max PC sin ventana web, con el video dentro de la
misma pantalla que los botones y pensada para control remoto. **No reemplaza a T-Max PC** ni toca sus listas: guarda lo
suyo aparte y se puede borrar sin más.

## Probarla
GitHub → Actions → **App PC propia con Qt (prueba)** → la última ejecución → **Artifacts**:
- **Windows:** `T-Max-Qt-Windows` → descomprimir la carpeta completa → abrir `tmax-qt.exe` (no se instala).
- **Lubuntu/Ubuntu 24.04 o más nuevo:** `T-Max-Qt-Linux` → `sudo apt install ./T-Max-Qt-Linux.deb`. Usa el Qt y el mpv del sistema.

**Con el mouse** se hace todo: clic en un canal lo pone, clic en el video lo agranda, moverlo muestra los botones, la rueda
sobre el video cambia el volumen, la estrella marca favoritos y el botón «atrás» del mouse regresa. En una película un
clic pausa. La pantalla se acomoda sola a lo último que se usó: mouse, o teclado y control.

| Botón | Qué hace |
|---|---|
| Flechas, OK, Atrás (Esc) | Moverse, elegir, regresar. En pantalla completa: ↑ ↓ cambian de canal, ← abre la lista, OK muestra los botones |
| En una película o episodio | ← → adelantan o regresan 10 segundos (apretado, más rápido); OK pausa y muestra los botones; Atrás los esconde y otra vez Atrás sale |
| E | Guía: ↑ ↓ canales, ← → horas, OK para ver lo que está al aire (el video sigue en la esquina) |
| G | 4 canales a la vez (el sonido sigue al cuadro marcado) |
| D | Poner o quitar de Favoritos |
| P | Ventana flotante (se arrastra; doble clic u OK para regresar) |
| I | Datos: resolución, cuadros perdidos, si decodifica la tarjeta de video |
| M / Menú | Menú → **Control**: ver qué manda cada botón del control y asignarlo |
| F, A, S, Espacio, + − | Pantalla completa, audio, subtítulos, pausa, volumen |

## Cómo está hecha
- `js/cerebro.ts` usa `packages/core` **sin cambios**; corre en el motor de JavaScript de Qt, en su propio hilo (`src/cerebro.cpp`).
- `src/guia.cpp`: la guía (XMLTV, también .gz) se lee en C++ mientras baja, porque el motor de JavaScript de Qt tardaba
  minutos con una grande. Mismas reglas que el núcleo: `prueba-guia` la compara con `contracts/fixtures/xmltv`. El
  emparejado con los canales sí es el del núcleo. Se guarda en disco y se renueva cada 6 horas (de 3 h atrás a 48 h adelante).
- `src/catalogo.cpp`: películas y series. Se piden la primera vez que se entra a esas secciones y se guardan 12 horas. Los
  carteles se guardan en disco (hasta 150 MB).
- `src/avance.cpp`: por dónde iba cada película o episodio, lo visto y «Mi lista» (`avance.json`, sin direcciones de video ni
  contraseñas). Desde dónde continuar, cuándo cuenta como vista y qué episodio toca son las reglas de iPad y TV
  (`clients/ios/src/data/vod-mapping.ts`, sin cambios).
- Portales Stalker: el cliente es el del núcleo (`stalker.ts`). Las direcciones son claves `tmax:…` y el enlace de verdad se
  pide en cada conexión (`MpvItem::pideEnlace`), porque caduca. La señal de vida sale solo mientras se ve algo. La guía corta
  se pide de los canales a la vista, de uno en uno. El catálogo llega por páginas (`Catalogo::mas`).
- Favoritos y Recientes: van en `avance.json` por lista, con una clave por canal (sin direcciones).
- `src/registro.cpp`: si la app se cierra sola, al volver a abrir lo avisa y deja `cierre-anterior.txt` con los últimos
  pasos. Sin direcciones ni contraseñas; no se manda a ningún lado.
- `js/mapa.js`: un `Map`/`Set` rápido; el de Qt busca uno por uno.
- `src/mpvitem.cpp`: cada video es una pieza de la pantalla con su propio mpv. Cambiar de tamaño no reconecta.
- `src/control.cpp`: todo botón se vuelve una acción; las pantallas (`qml/`) solo conocen acciones.
- `qml/PruebaAuto.qml` + `prueba/correr.py`: se recorre sola y revisa que la imagen salga bien (se corre en Windows y Linux).
- Compilar aquí: `npm ci && npm run preparar && cmake -B build -G Ninja && cmake --build build`.
- `TMAX_REGISTRO=<carpeta>` guarda el registro de mpv (trae direcciones: no publicarlo). `TMAX_DESDE="nombre del paso"` empieza la prueba automática ahí.
  `TMAX_MPV="nombre=valor;…"` prueba ajustes.

## Límites conocidos
- Una lista a la vez (Xtream, M3U o portal Stalker). Sin plugins, perfiles ni grabación.
- Stalker: probado con un portal inventado; falta uno real. Muchos portales dejan ver un solo canal a la vez por MAC, así que
  «4 canales» puede no servir ahí. Sin programas pasados.
- Las películas de una lista M3U no traen sinopsis ni reparto: se ve lo que trae la lista.
- El avance no se comparte con iPad, TV ni con la otra T-Max PC.
- Guía: sin recordatorios ni programas pasados; no lee guías `.xz`; si la lista M3U trae varias, usa la primera.
- La lista y su contraseña (o MAC) se guardan sin cifrar en esta computadora, igual que en T-Max PC.
- HDR se ve convertido a color normal. HDR real necesita otra forma de dibujar.
- En Linux con X11, algunos controles mandan botones con números altos que el sistema no pasa a los programas. Si en la
  pantalla **Control** no aparece nada al apretar uno, es eso, y se arregla con una regla del sistema.
- Sin tarjeta de video usa escalado simple: el fino sale rayado con los gráficos por software de Mesa (también en mpv solo).
