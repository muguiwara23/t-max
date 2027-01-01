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
| O | Opciones de lo marcado (canal, grupo, categoría o título). Con el mouse: clic derecho o «…» |
| B | Buscar en canales, guía, películas y series |
| R | Grabar el canal, o dejar de grabarlo |
| P | Ventana flotante (se arrastra; doble clic u OK para regresar) |
| I | Datos: resolución, cuadros perdidos, si decodifica la tarjeta de video |
| M / Menú | Menú. En **Ajustes → Control remoto**: ver qué manda cada botón del control y asignarlo |
| F, A, S, Espacio, + − | Pantalla completa, audio, subtítulos, pausa, volumen |

**Ajustes** es un mosaico de 15 cuadros: clic, flechas y OK, o el control; Esc o Atrás regresa al mismo cuadro y después sale.

## Cómo está hecha
- **Usa la misma parte de datos de iPad y TV, sin cambiarla**: `clients/ios/src/data` (listas, grupos, canales, películas,
  portales, respaldos, perfiles, control parental, avisos) y, de la TV, sus opciones por lista y su respaldo. `js/cerebro.ts`
  solo junta lo que pide cada pantalla. Un arreglo allá llega aquí al volver a compilar; al revés, un cambio allá puede
  romper esto: el flujo de Qt también corre cuando cambia esa carpeta.
- `js/piezas/`: lo que en el iPad es del aparato (base de datos, contraseñas, red, relojes, avisos) aquí lo pone Qt.
  `js/preparar.mjs` hace el cambio al armar. Corre en el motor de JavaScript de Qt, en su propio hilo (`src/cerebro.cpp`).
- `src/base.cpp`: SQLite (`tmax.db`, las mismas tablas) y las contraseñas (`llaves.json`).
- `src/guia.cpp`: la guía (XMLTV, también .gz) se lee en C++ mientras baja, porque el motor de JavaScript de Qt tardaba
  minutos con una grande. Mismas reglas que el núcleo: `prueba-guia` la compara con `contracts/fixtures/xmltv`. El
  emparejado con los canales sí es el compartido. Un archivo por lista.
- Las direcciones de lo que se reproduce son claves `tmax:…`: la de verdad se pide en cada conexión (`MpvItem::pideEnlace`),
  porque las de los portales caducan. Antes de pedir otra se cuelga la anterior: muchos servidores dejan una sola a la vez.
- `src/cajas.cpp` + `js/caja.js`: cada plugin corre encerrado en su propio motor (QuickJS-ng), en otro hilo, sin red ni
  archivos, con tope de memoria y de tiempo. Lo administra el mismo `clients/ios/src/plugins/runtime.ts` de las otras apps.
- `js/grabar.ts` + `src/grabador.cpp`: grabaciones en `.mkv`, sin volver a codificar. Cada una usa un mpv escondido; si el
  proveedor deja una sola conexión, graba el mismo video que se está viendo (y cambiar de canal la termina).
- `js/extras.ts`: recomendaciones, saltar intro, Trakt y aviso de versión, con las reglas compartidas.
- `src/registro.cpp`: si la app se cierra sola, al volver a abrir lo avisa y deja `cierre-anterior.txt` con los últimos
  pasos. Sin direcciones ni contraseñas; no se manda a ningún lado.
- `js/mapa.js`: un `Map`/`Set` rápido (el de Qt busca uno por uno) y las funciones que a ese motor le faltan.
- `src/mpvitem.cpp`: cada video es una pieza de la pantalla con su propio mpv. Cambiar de tamaño no reconecta.
- `src/control.cpp`: todo botón se vuelve una acción; las pantallas (`qml/`) solo conocen acciones.
- `qml/PruebaAuto.qml` + `prueba/correr.py`: se recorre sola y revisa que la imagen salga bien (se corre en Windows y Linux).
- Compilar aquí: `npm ci && npm run preparar && cmake -B build -G Ninja && cmake --build build`.
- `TMAX_REGISTRO=<carpeta>` guarda el registro de mpv (trae direcciones: no publicarlo). `TMAX_DESDE="nombre del paso"` empieza la prueba automática ahí; `TMAX_DESDE=ESFUERZO` hace la prueba de esfuerzo.
  `TMAX_MPV="nombre=valor;…"` prueba ajustes.

## Límites conocidos
- Las grabaciones programadas necesitan que T-Max esté abierta a esa hora.
- Las filas de recomendaciones no salen en portales Stalker (no dan su catálogo completo).
- Stalker: muchos portales dejan ver un solo canal a la vez por MAC, así que
  «4 canales» puede no servir ahí.
- Las películas de una lista M3U no traen sinopsis ni reparto: se ve lo que trae la lista.
- El avance no se comparte solo con iPad ni TV: se lleva y se trae con el respaldo. Solo las listas de Jellyfin lo comparten, si se enciende (`docs/jellyfin.md`).
- Los avisos de programas salen solo con T-Max abierta.
- Guía: no lee guías `.xz`; si la lista M3U trae varias, usa la primera.
- La lista y su contraseña (o MAC) se guardan sin cifrar en esta computadora, igual que en T-Max PC.
- HDR se ve convertido a color normal. HDR real necesita otra forma de dibujar.
- En Linux con X11, algunos controles mandan botones con números altos que el sistema no pasa a los programas. Si en la
  pantalla **Control** no aparece nada al apretar uno, es eso, y se arregla con una regla del sistema.
- Sin tarjeta de video usa escalado simple: el fino sale rayado con los gráficos por software de Mesa (también en mpv solo).
