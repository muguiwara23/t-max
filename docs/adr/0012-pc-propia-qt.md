# ADR-0012: T-Max PC propia (sin ventana web), con Qt

**Estado:** En desarrollo en la rama `prueba/qt`; a Arturo le gustó más que la actual (2026-12-28) · **Fecha:** 2026-12-28 · **Decide:** Arturo

## Contexto
T-Max PC (0.3.x) es la app del iPad dibujada en una ventana web (Tauri) con el video de mpv **detrás**. Funciona en
Windows, pero esa base estorba para lo que falta: varios canales a la vez, ventana flotante, HDR/4K, y Linux, donde el
video tapa los botones. Arturo además quiere usarla en un Linux ligero (Lubuntu) con un control remoto Bluetooth.

## Decisión (por confirmar con la prueba)
App aparte con **Qt 6 (QML + C++)** y **libmpv** dibujando dentro de la misma escena que los botones.
- Las pantallas son propias, pensadas primero para control remoto y teclado; el ratón también sirve.
- El **cerebro no se reescribe**: `packages/core` (listas, Xtream, Stalker, guía) corre dentro del motor de JavaScript de Qt.
  Excepción: leer el archivo de la guía va en C++ por velocidad, validado con `contracts/fixtures/xmltv`.
- La T-Max PC actual no se toca y sigue siendo la que se publica hasta que Arturo decida.

## Qué tiene que demostrar la prueba (`poc/pc-qt`)
1. Lista de canales manejada solo con flechas, OK y Atrás.
2. Video con botones encima, en Windows y en Linux.
3. Cuatro canales a la vez.
4. Ventana flotante sin que el canal se vuelva a conectar.
5. Pantalla que diga qué manda cada botón del control y permita asignarlo.
6. `packages/core` corriendo dentro de Qt con una lista grande.
7. 4K comparado con la versión actual. HDR real queda para después: necesita otra forma de dibujar.

## Opciones consideradas
- **A. Seguir con la ventana web:** un solo diseño para iPad y PC, pero lo de arriba sale a parches o no sale.
- **B. Qt (en prueba):** una sola app para Windows, Linux y Mac, ligera y con el video integrado. Costo: las pantallas de PC
  se hacen aparte de las del iPad; una función nueva con pantalla se dibuja dos veces.
- **C. Una app nativa por sistema:** lo máximo en cada uno, a cambio de hacer y mantener tres.
