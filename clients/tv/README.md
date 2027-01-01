# T-Max TV

App de T-Max para **Android TV** (Apple TV más adelante) con React Native TV. Ver `docs/adr/0011-cliente-tv.md`.

- Comparte con la app del celular `clients/ios/src` (datos, reproductor, tipografía) mediante `@shared/…`.
- Pantallas propias para el control remoto en `src/`.
- Compilar: Actions → **App Android TV (T-Max TV)** → artefacto `T-Max-TV-apk`.
- Local: `npm install`, `npm run typecheck`, `EXPO_TV=1 npx expo export --platform android`.

## Publicación

- Se publica con **Publicar versión** (casilla Android TV), solo desde `main`: el APK sale en el Release `tv-v<versión>` y
  el aviso en `tv-latest`, que es lo que lee la TV. Antes hay que subir el número de versión.
- El botón **App Android TV (T-Max TV)** solo compila para probar; ya no le avisa a la TV.
- Los flujos de Android reintentan una vez si Gradle falla por la red.

## Estado (1.14.0)

- **Listas nativas en TV en vivo** (grupos, canales, guía y las dos listas de pantalla completa): las dibuja Android con Kotlin y
  Jetpack Compose (`modules/tmax-tv/…/lists`), no JavaScript. Para el sistema cada lista es una sola pieza que recibe las teclas y mueve su
  propia selección (`TmaxListView.kt`); a JavaScript solo se le avisa dónde quedó y qué se pidió (`src/NativeList.tsx`). Así responde aunque
  JavaScript esté ocupado y la selección no puede saltar a otra columna.
  - Reglas (vueltas en las orillas, conservar la fila al actualizar, recorrer la programación): `ListModel.kt`, sin Android, con pruebas en `src/test`.
  - Los datos viajan en un solo texto por lista (`src/nativeListData.ts`), solo con lo que se ve.
  - Los logos usan el cargador que ya trae React Native (Fresco), guardados del tamaño en que se dibujan.
  - Pasar por un grupo lo abre a los 80 ms (antes 400) y se cancela al regresar.
## Estado (1.15.0)

- **Ajustes en mosaico** (`src/TvSettings.tsx`, piezas en `src/TvOptions.tsx`): 15 cuadros con ícono, nombre y cómo está
  puesto hoy. Cada uno abre su pantalla; Atrás regresa al mismo cuadro. Las opciones son las mismas de antes.
- Las de elegir un valor son filas «‹ valor ›»: ← → cambia, OK pasa al siguiente y a la derecha se explica para qué sirve.
- Cambió de lugar: los subtítulos (idioma y estilo) tienen su cuadro; «Listas y app» se repartió en Listas, Canales y
  grupos, Guía, Apariencia, Desde el celular, Al encender y Espacio. Lo oculto está en Canales y grupos.
- Sin probar todavía en dispositivo.

## Estado (1.13.0)

- **Plugins** (`src/TvPlugins.tsx`): la barra muestra "Plugins" solo si hay alguno encendido. Filas con "Ver más" al
  final, búsqueda con el teclado de la TV, ficha y episodios con el control. Reproduce con el reproductor de VOD.
- Ajustes → Plugins (`src/TvPluginSettings.tsx`): escribir la dirección, encender/apagar, quitar, buscar
  actualizaciones. También desde el celular: "Configurar desde el celular" → pestaña **Plugin**.
- Los títulos de plugins no van a la fila "Continuar viendo" del inicio de Android TV (se reanudan en su pestaña).
- Subtítulos externos de los plugins: en el celular/iPad/PC sí; en la TV todavía no (el reproductor de VOD de la TV
  no carga subtítulos sueltos).
- Sin probar todavía en dispositivo.

## Estado (1.12.5)

- Trakt: al conectar, código QR (qrcode-generator, MIT) que abre `trakt.tv/activate?code=…` en el celular, junto al
  código de 8 dígitos. Si Trakt no rellena el código desde la dirección, se escribe a mano como antes.

## Estado (1.12.4)

- mpv: la calidad ya no depende del aviso de arranque (`onStarted`). Al usar mpv en un canal, un efecto pregunta
  cada 1.5 s (hasta 10 veces) `getMediaInfo` y, si falta, la pista de video (`getTrackList`). Cada resultado (o el
  motivo de que no llegue) queda en Diagnóstico como «mpv calidad…» / «mpv no informó la calidad…».

## Estado (1.12.3)

- mpv: insignias de calidad más robustas. Se pregunta a mpv (getMediaInfo) a los 0.8 s y luego cada 1.5 s hasta 6
  veces; si aún no sabe la resolución, se toma de la pista de video (track-list). Al saberse se avisan a la pantalla
  (TvVideoStatus.badges), aunque la información ya estuviera a la vista. Si nunca llega, queda anotado en Diagnóstico.

## Estado (1.12.2)

- Guía: al pasar a otro grupo, la lista de canales vuelve arriba. Antes conservaba el desplazamiento del grupo
  anterior; si se había bajado hasta el fondo, el primer canal (destino de →) no estaba dibujado y → no entraba.

## Estado (1.12.1)

- Pantalla completa: logo del canal en la lista de canales (←) y en la información de abajo (OK / al cambiar).
- Con mpv también salen las insignias de calidad (SD/HD/Full HD/4K, HDR, fps, códec) y la línea técnica: se pide a
  mpv (`getMediaInfo`) a los 0.8 s y a los 3 s de arrancar.

## Estado (1.12.0)

- **Más rápido al abrir:** el número de canales de cada grupo se guarda al actualizar la lista (migración v8,
  `groups.ch_count`) en vez de contar todos los canales en cada arranque; sin el conteo de "Todos"; los canales del
  último grupo cargan junto con los grupos; la guía pide la descripción recortada y busca por hora de inicio.
  Diagnóstico → "Tiempos de carga" muestra cuánto tarda cada paso (solo en memoria).
- **Idioma de audio:** se recuerda el último elegido en películas/series (por perfil, `tvVodAudio`).
- **Visto / no visto:** botón en la ficha de una película; en series, botón de temporada y mantener OK en un episodio.
- **Logos de la guía:** canales sin logo toman el `<icon>` de su canal en la guía XMLTV (al actualizar la lista).
- **Cambiar nombre** de canales y grupos (se conserva al actualizar; "Usar el nombre de la lista" lo regresa) y
  **modo Mover** (↑ ↓ varias posiciones, OK o Atrás para soltar; deja el grupo o la lista en orden manual).
- **Retraso de subtítulos** (hoja Subtítulos → Sincronía): solo hacia adelante, 0–10 s, por video. ExoPlayer no da el
  texto antes de tiempo; la capa propia (TmaxSubs.kt) guarda los cambios con su posición y los muestra después.
- **Saltar intro y créditos** con TheIntroDB (API pública v4 por número de TMDB): apagado por defecto; "Botón" (OK
  salta) o "Saltar solo". En episodios, los créditos llevan al siguiente.
- **"Continuar viendo" en la pantalla de inicio** (Watch Next del sistema, TvContract; apagado por defecto) y
  **abrir T-Max al encender** (BOOT_COMPLETED y pantalla encendida; necesita "Mostrar sobre otras apps"; apagado).
  Ajustes → Listas y app → Pantalla de inicio de la TV. Ver `modules/tmax-tv/.../TmaxHome.kt`.
- **Búsqueda por voz:** botón 🎤 en Buscar (app de voz del sistema, RecognizerIntent).
- **Trakt** (opcional, con la app de Trakt de la persona): scrobble de películas/episodios y visto a mano.
- Sin probar en la TV todavía (todo lo de arriba).

## Estado (1.11.4)

- Pantalla completa, panel de grupos (← desde los canales): cada lista con su encabezado, igual que en la guía
  (OK = abrir/cerrar), en vez de todos los grupos juntos. Al volver de los canales, la lista del grupo se abre y la
  selección cae en el grupo del que saliste (antes se iba hasta arriba: esa fila aún no estaba dibujada).

## Estado (1.11.3)

- Arreglo: con una lista cerrada (spoiler) debajo de Favoritos/Recientes, ↓ en el último grupo saltaba a Favoritos
  (la vuelta de la lista circular solo contaba grupos) y la lista ya no se podía volver a abrir. Ahora la vuelta
  cuenta todas las filas de la columna, también el nombre de una lista cerrada.

## Estado (1.11.2)

- **Stalker más rápido y más privado** (cambios en el core compartido; el iPhone/iPad los recibe en su siguiente
  versión). Basado en cómo lo hace IPTVnator (MIT), revisado antes de programar:
  - **Enlace fijo:** si el portal marca el canal con `use_http_tmp_link=0` y `use_load_balancing=0` y el `cmd` ya es
    una dirección http(s), se abre directo sin pedir `create_link` (una petición menos al cambiar de canal). Se guarda
    al actualizar la lista; si el enlace falla, el reintento vuelve a pedir `create_link`.
  - **Cookie de la MAC solo al servidor del portal:** a otros servidores de video solo va el User-Agent de la caja.
- mpv tolerante arranca antes: analiza 1.5 s del canal (`demuxer-lavf-analyzeduration`) en vez de 5 s.
- Para que el enlace fijo aplique hay que **actualizar la lista Stalker** una vez.

## Estado (1.11.1)

- **Formato de los canales por lista** (Opciones de la lista → Reproducción y guía): Automático (TS), TS (.ts) o
  HLS (.m3u8). Antes la TV siempre pedía TS y solo probaba HLS si TS no abría. En Xtream cambia el enlace que se
  pide al servidor; en listas M3U solo aplica si los enlaces terminan en .ts o .m3u8 (se cambia la extensión).
  No aplica a Stalker (el portal decide el enlace).

## Estado (1.11.0)

- **mpv tolerante, como VLC** (Ajustes → Reproducción → «mpv tolerante», encendido de fábrica). Cuando un canal va
  por mpv, antes de abrirlo se ponen opciones estándar de mpv/FFmpeg: reconexión automática si el servidor corta
  (`stream-lavf-o reconnect…`, sin reconectar ante errores 4xx), `demuxer-lavf-o fflags=+genpts+discardcorrupt`
  (tiempos que faltan y cuadros dañados) y `audio-stream-silence`. Información técnica muestra «mpv tolerante».
- Para volver a como estaba: poner «Apagado»; el siguiente canal abre sin esas opciones (se mandan vacías).
- El iPhone/iPad no cambia (el componente compartido solo recibe las opciones si la TV se las pasa).

## Estado (1.10.3)

- Subtítulos más chicos: Normal pasa de 5.5 % a 4.4 % del alto de la pantalla (≈ 48 px en 1080p) y hay un paso
  más («Muy chico»). Sigue siendo proporcional: ocupa lo mismo en cualquier tamaño de TV.
- En el reproductor de películas/series, la hoja **Subtítulos** trae ahora «Estilo»: tamaño, fondo, opacidad,
  fuente, color y posición; OK cambia al siguiente valor y se ve al instante (se guarda igual que en Ajustes).
- **Recuerda los subtítulos**: la pista que elijas (o «Sin subtítulos») se aplica sola en las siguientes películas y
  episodios, por perfil (ajuste `tvVodSub`); si nunca elegiste, manda el idioma de Ajustes.

## Estado (1.10.0, correcciones de compilación en 1.10.1 y 1.10.2)

- **Subtítulos con estilo propio** (Ajustes → Películas y series → Subtítulos), guardado por perfil:
  tamaño (Chico/Normal/Grande/Muy grande), fuente (Noto Sans Medium o SemiBold, la del sistema o una agregada),
  color (blanco, amarillo, cian, verde), fondo (contorno, caja o sombra suave), opacidad del fondo y posición, con
  vista previa. Todo en proporción a la altura del video (Normal ≈ 8 % de alto de línea).
- Cómo funciona: ExoPlayer no permite ese estilo, así que T-Max dibuja los subtítulos con una capa propia encima del
  video (`modules/tmax-tv/…/TmaxSubs.kt`), que lee las frases del reproductor con la API pública de Media3 y esconde
  la capa original. Los subtítulos de imagen (PGS/DVB) se pintan como imagen. Por ahora solo en Películas/Series.
- **Agregar fuente**: desde la página del control en el celular («Enviar fuente para subtítulos», .ttf/.otf, máx.
  15 MB). Viaja solo por la red de la casa y se guarda en la TV; se puede quitar desde Ajustes.
- Falta confirmar en la TV (código nativo nuevo).

## Estado (1.9.1)

- Regreso a como estaba en 1.8.8 (lo de 1.9.0 falló en la TV): sin FlashList (no trae los ajustes de selección
  de la lista para TV y el inicio de Películas/Series quedó en blanco) y sin "una lista abierta a la vez" (entrar a un
  grupo con → dejó de funcionar bien). Se queda quitado "Todos los canales".
- Siguiente: probar las alternativas en un "Laboratorio" aparte, con una lista inventada de 52 000 canales, antes de
  tocar las pantallas de verdad.

## Estado (1.9.0)

- Se quitó "Todos los canales" (con listas grandes se cortaba en 5 000 y nadie lo recorría).
- **Una sola lista abierta a la vez** en la columna de canales y en la de Películas/Series: OK en el nombre de la
  lista la abre y cierra la otra (como un spoiler); los grupos de la lista cerrada no se dibujan.
- **FlashList** (`@shopify/flash-list` 2.0.2, MIT) en Películas/Series: el inicio, sus filas y la cuadrícula
  reutilizan las tarjetas que salen de la vista en lugar de crear nuevas (menos memoria y movimiento más fluido).
  La guía de canales sigue con la lista anterior hasta probar esto en la TV.

## Estado (1.8.8)

- Inicio más ligero (la 1.8.7 se sentía lenta): Android vuelve a quitar las filas que no se ven; la fila elegida
  queda un poco abajo para que la de arriba se asome y ↑ la seleccione a la primera. Las filas ya no se
  redibujan cuando el carrusel cambia de título ni al moverse (filas memorizadas y funciones fijas).
- Aviso de versión nueva: al elegir "Actualizar ahora" o "Después" la selección ya no salta a lo más cercano de
  Ajustes; durante la descarga se queda en el aviso y al cerrarlo regresa a "Buscar actualización".

## Estado (1.8.7)

- Quitar de "Continuar viendo": la selección seguía yéndose a los íconos. La fila de tarjetas no se volvía a
  dibujar (le faltaba `extraData`), así que la tarjeta destino nunca recibía la selección. Corregido.
- Al subir por las filas del inicio (y en la cuadrícula), la fila de arriba no se podía seleccionar a la primera:
  Android quitaba de la pantalla las filas ocultas (`removeClippedSubviews`). Ahora se quedan.
- Se quitó el grupo "Todas" de Películas/Series (cargar todo el catálogo usaba demasiada memoria).

## Estado (1.8.6)

- Control desde el celular: confirmado en la TV (1.8.5).
- Al quitar algo de "Continuar viendo", la selección pasa al título de al lado (o a "Ver" si era el único)
  antes de quitarlo; ya no se va a los íconos de la izquierda.
- Actualizar la lista en segundo plano ya no mueve la selección: la cuadrícula de películas/series no se vacía
  (se recarga con los mismos títulos que ya se veían) y la guía de canales conserva la programación mostrada.

## Estado (1.8.5)

- Control desde el celular: vinculaba con el PIN pero **ninguna tecla movía nada**. Las teclas ya no se inyectan
  con `Instrumentation` (en el Hisense no llegaban); se entregan directo a la pantalla de T-Max y, si nadie usa
  una flecha, se mueve la selección como lo hace Android. Falta confirmarlo en la TV.

## Estado (1.8.4)

- "Continuar viendo" en el inicio: **mantener OK** sobre un título abre un menú (Seguir viendo · Quitar de
  Continuar viendo · Cancelar). En series se quita la serie completa.
- Sombreado de los reproductores (canales y películas/series): degradado continuo con SVG en lugar de franjas
  (ya no se ven escalones).

## Estado (1.8.3)

- Inicio de Películas/Series: al entrar al contenido **se esconde la columna de grupos** (queda una orilla con ›);
  con ← se vuelve a abrir.
- Carrusel: ya no da la vuelta (en el N.º 1, ← abre la columna); el **10** ya no se encima con el texto.
- Filas nuevas en lugar de los grupos del proveedor (que siguen en la columna):
  - **Recomendadas para ti**: se calculan en la TV con lo que más ve el perfil (sus grupos favoritos, lo mejor
    calificado que aún no empieza). No se manda nada a ningún servicio.
  - **Por plataforma** ("En …"): solo con llave de TMDB; los nombres los da TMDB (región MX), sin logos.
  - **Por género** (Acción, Suspenso, Documentales, Series cortas…), con TMDB o Cinemeta.
  - Cada fila muestra solo lo que **sí está en tu lista**; si hay menos de 3 títulos, no aparece.

## Estado (1.8.2)

- Arreglo: el inicio de Películas/Series salía vacío en la TV (su lista usaba `flex: 1`; aquí necesita altura fija).

## Estado (1.8.1)

- **Inicio de Películas/Series, opción C** (lienzo: "Películas — inicio C"): la columna de grupos del proveedor queda
  siempre a la izquierda (con "Inicio" arriba); a la derecha:
  - **Carrusel del Top 10** de la semana que está en la lista: número grande, fondo, sinopsis; Ver · Más info · Mi lista.
    Cambia solo cada 8 s; con la selección encima se detiene y ← → pasan de título (OK = ficha).
  - Filas: Continuar viendo, Mi lista, Agregadas recientemente, Mejor calificadas y **todos los grupos del proveedor**
    en su orden, con su número de títulos y "Ver todo ›". Cada fila se carga al acercarse. Pósters con su calificación.
- Sinopsis y fondo del carrusel: **primero los del proveedor**; de TMDB/Cinemeta solo si el proveedor no los trae.
- El texto ya no se sale de los paneles flotantes (lista de canales/grupos y guía).

## Estado (1.8.0)

- **Inicio de Películas y Series** (`src/TvVodHome.tsx`, diseño "Películas — inicio" del lienzo): destacado con fondo
  grande, sinopsis y Ver · Más info · Mi lista · Categorías; filas Continuar viendo, Top 10 de la semana,
  Agregadas recientemente, Mejor calificadas y Mi lista. El destacado sigue a la selección. "Categorías" abre la vista
  de antes; Atrás regresa al inicio. Ajustes → Películas y series → Inicio clásico lo apaga.
- **Top 10 y fondos** (`@shared/data/meta.ts`): Cinemeta (sin llave, en inglés), TMDB (llave de la persona, en español)
  o un servidor de metadatos propio con el mismo formato. Se cruza con el catálogo por id de TMDB o por título y año
  (`meta-match.ts`, con pruebas). Se guarda 12 h. Solo se piden listas de tendencias (ver `docs/security-privacy.md`).
- BD v7: `vod_items.tmdb` y `vod_items.added` (Xtream `added` / `last_modified`), para el cruce y "Agregadas recientemente".
  Hace falta actualizar la lista una vez para llenarlos.
- **¿Continuar o empezar desde el inicio?** al dar OK a una película o episodio ya empezado (también desde
  Continuar viendo, que antes no arrancaba en algunos casos). Continuar salta a la posición cuando el video ya está
  reproduciendo; si el servidor no deja saltar, empieza desde el inicio y lo avisa.
- Botones de los reproductores más chicos; paneles (lista de canales, guía, opciones) flotantes y redondeados.

## Estado (1.7.1)

- Correcciones de Arturo sobre el diseño (lienzo "T-Max TV — pantalla principal", fila "Rediseño 1.7"):
  - **Películas/series:** Audio · Subtítulos | −10 s · ⏯ · +10 s | Velocidad … Más · Siguiente episodio (⏯ siempre
    al centro). Audio, Subtítulos y Velocidad abren su propio panel; Más: Imagen, Dormir, Episodio anterior,
    Reproductor externo, Salir.
  - **Canales:** Pausa · Favorito · Grabar · Multivista · Imagen (panel con los formatos) · Más (Idioma, Subtítulos,
    Solo audio, Reproductor externo; Motor, Buffer y Audio por del canal; Dormir, Información técnica). Información
    del canal más chica.
  - Cada botón muestra su nombre al tener la selección.
  - **Elegir una opción ya no cierra nada:** los paneles se quedan abiertos (y no se esconden solos) hasta Atrás,
    que cierra de uno en uno.
- Íconos nuevos en `@shared/ui/Icon`: `speed`, `multi`, `aspect`.

## Estado (1.7.0)

- **Reproductores rediseñados** (piezas comunes en `src/PlayerUi.tsx`: botón redondo con nombre al tener la selección,
  barra de tiempo que se recorre, panel lateral y sombreado).
- **Películas y series:** sin controles, ← → adelantan/retroceden y OK o ↓ muestran los controles. Arriba el título
  y las insignias; abajo la barra de tiempo (↑ para tomarla y recorrerla con ← →) y solo: −10 s · ⏯ · +10 s ·
  Audio y subtítulos (un panel con las dos listas) · Siguiente episodio · Más (Imagen, Velocidad, Dormir,
  Episodio anterior, Reproductor externo, Salir). En pausa los controles no se esconden.
- **Canales:** la información del canal queda abajo sobre un sombreado; con OK salen los botones Pausa (y −10 s,
  +10 s, Volver al vivo con la pausa en vivo) · Audio y subtítulos · Favorito · Grabar · Más (Imagen, Solo audio,
  Multivista, Reproductor externo; Motor, Buffer y Audio por de este canal; Dormir, Información técnica).
- Atrás cierra por capas: panel → controles → reproductor.

## Estado (1.6.6)

- **Mismo código que el celular/iPad 1.0.** Orden por grupo, favoritos, búsqueda en la guía, películas y series de
  Stalker, perfiles, control parental, formato de imagen, dormir, programas pasados y guía corta de Stalker ahora viven
  en la parte compartida (`clients/ios/src/data`). En `src/` quedan reexportaciones con lo propio de la TV (al cambiar de
  perfil recarga sus ajustes; programas pasados apagados por lista). Sin cambios visibles.
- Una grabación de un canal Stalker se abre directo del archivo (antes intentaba pedirla al portal).

## Estado (1.6.5)

- **Orden de los canales como en Dispatcharr.** Dispatcharr manda los canales de Xtream ya ordenados por su número real
  (con decimales), pero en `num` convierte cada número con decimales en el siguiente entero libre (2000.1 → p. ej.
  2013). Nosotros ordenábamos por `num`. Ahora "Orden de la lista" (predeterminado) es el orden exacto en que llegan
  (`sort: i + 1` en `mapProviderLive`). Hace falta actualizar la lista una vez.
- **Orden por grupo:** mantener OK en un canal → "Ordenar este grupo" (como Ajustes → orden de la lista → número →
  nombre → manual). Mover un canal deja en manual solo ese grupo (`src/groupSort.ts`).
- **Mantener Atrás** en la guía: el canal que suena pasa a pantalla completa (`useBackHold`; el nativo avisa la tecla
  Atrás sin consumirla).

## Estado (1.6.4)

- **Números de canal con decimales:** el núcleo redondeaba `num` de Xtream (y `tvg-chno` de M3U, y el número de
  Stalker) a entero, así 2000.1 quedaba como 2000 y se perdía el orden. Ahora se guardan tal cual (`toNum`) y el orden
  "Por número" / "De la lista" coincide con el del servidor. Hace falta actualizar la lista una vez.
- **OK en un grupo:** la selección se mandaba al primer canal *antes* de que llegaran los canales del grupo nuevo;
  caía en la lista vieja, que luego desaparecía, y la selección se perdía. Ahora se espera a que lleguen
  (`pendingEnter`) y entonces se entra al primer canal. `aimRow` siempre vuelve a pedir el foco.

## Estado (1.6.3)

- Grupos: al pasar por un grupo se abre su lista (tras un momento); → u OK entra a los canales y la selección cae
  siempre en el **primer canal** (antes el destino era un canal de otro grupo y a veces no se podía entrar).
- Orden predeterminado **por número**: 100, 100.1, 100.2… quedan juntos (en el orden de la lista llegaban al final).
  Si ya se había elegido otro orden en Ajustes, se respeta.

## Estado (1.6.2)

- **Recorrer la programación dentro de la guía:** sobre un canal, → avanza de programa en esa fila y toda la guía se
  desplaza en el tiempo (los nombres de canal se quedan fijos); ↑ ↓ cambian de canal en la misma hora; ← regresa y,
  desde el programa actual, vuelve al canal (otra ← = grupos). OK sobre un programa: ahora = ver, después = aviso →
  grabar. Nuevo modo de captura nativo 3 (OK + ← →) para que Android no mueva la selección mientras tanto.

## Estado (1.6.1)

- Pantalla completa: ← abre la lista de canales/grupos **a la izquierda** (como antes) y → abre la **programación
  (EPG) del canal a la derecha**, con lo mismo que en la guía (pasados, avisos, grabar); se esconde a los 8 s.
- En la guía principal, → sobre un canal ya no abre la programación (causaba saltos de selección); está en el menú.
- Grupos: el grupo se abre al pasar con → a los canales, sin importar el orden en que lleguen los eventos (se decide
  cuando la selección entra a la guía).
- Menú del canal: Grabar, Multivista y Reproductor externo regresan al menú principal.

## Estado (1.6.0)

- **Menús compactos por páginas.** Canal: ⏯ (⏪ ⏩ En vivo con pausa) · Favorito · Audio · Subtítulos · Imagen › ·
  Ajustes del canal › · Más ›. Películas/series: ⏪ ⏯ ⏩ · Audio · Subtítulos · Imagen › · Más ›. Atrás vuelve a la
  página principal. Todo se esconde solo a los 8 s sin tocar el control.
- **Imagen 4:3 y 16:9** (además de Ajustar/Llenar/Estirar): caja con esa forma y el video estirado dentro (corrige
  fuentes estiradas); en mpv `video-aspect-override`.
- **Pantalla completa:** ← o → abre la guía de canales **a la derecha** (la información técnica pasó a Más). EN VIVO
  arriba a la izquierda y la hora arriba a la derecha; insignias de calidad (Full HD, fps, códec) en la información.
- **Numeración 1, 2, 3… por grupo** o la de la lista (Ajustes → Listas y app). El número escrito con
  el control usa la misma numeración.
- **Listas circulares:** abajo en el último canal/grupo vuelve al primero y arriba en el primero va al último (guía,
  grupos y listas de pantalla completa).
- **Siguiente episodio solo:** al terminar, "Siguiente en 10 s" con Ver ahora / Salir.
- **Letra grande** (Ajustes → Colores y letra; se aplica al abrir la app) y **fondo difuminado** en las fichas.

## Estado (1.5.0)

- **Cortes al reproducir:** después de un corte, ExoPlayer seguía con solo 1 s de colchón (el parche de expo-video
  ahora pide al menos 5 s o lo que permita el buffer en `bufferForPlaybackAfterRebuffer`), así no se vuelve a trabar
  a los pocos segundos.
- **Controles visibles:** en películas y series, OK muestra ⏪ 10 s · ⏯ · ⏩ 10 s con la barra de avance (se esconden
  solos a los 8 s); en canales, ⏸/▶ al inicio del menú.
- **Ajustes por canal** (`src/channelPrefs.ts`): motor, buffer y audio por canal desde el menú de pantalla completa.
  En Automático la app **aprende**: si un canal solo abrió con mpv, la próxima vez abre directo con mpv.
- **Audio por software** (general o por canal): propiedad `tmax.audio.sw` que lee el parche de expo-video al crear el
  reproductor (`EXTENSION_RENDERER_MODE_PREFER`); el video sigue por hardware.
- **Pausa en vivo** (`/ts` del servidor local, `TmaxRecorder.stream`): al pausar se graba lo que llega y se ve desde el
  archivo como si fuera en vivo, con ⏪ ⏩ (posición estimada por bytes) y "Volver al vivo". Máx. 60 min.
- **Diagnóstico** (Ajustes): estado de cada lista, prueba de respuesta del servidor (solo el origen, sin credenciales),
  últimos avisos, espacio y pantalla. El servidor web atiende cada conexión en su propio hilo.

## Estado (1.4.2)

- **Navegación por niveles en la guía:** íconos → (→) grupos → (→) canales. Pasar por un grupo ya no lo abre: se abre
  con → u OK. Con ← se regresa al nivel anterior y la selección cae en el grupo o canal donde estabas
  (`destinations` de `TVFocusGuideView` apuntando a la fila actual; en la barra, al ícono de la sección).

## Estado (1.4.1)

- **Ajustes por secciones** que se abren con OK (una a la vez; Atrás la cierra): Perfiles y control parental ·
  Reproducción, idioma y AFR · Listas y app (al abrir, fuentes, orden y actualización, guía, ocultos, almacenamiento,
  celular, colores). Acerca de queda suelto abajo.
- **Topes arriba/abajo** (`TrapV`): rail, grupos, guía, categorías y pósters. Al llegar al final de una lista la
  selección se queda ahí (antes brincaba a los grupos y cambiaba de grupo solo).
- **Foco de un solo uso** (`useFirstFocus`) en las listas de pantalla completa, Programación, categorías, pósters,
  multivista y ocultos: una lista que se vuelve a dibujar ya no se roba la selección. Al volver de una ficha, la
  selección regresa al póster que se abrió.

## Estado (1.4.0)

- **Buscar en la guía** (`src/guideSearch.ts`): Buscar también muestra en qué canal y a qué hora pasa un programa
  (guía guardada: XMLTV/Xtream), con Ver, Aviso y Grabar. Estrella para marcar favoritos desde Buscar.
- **Imagen: Ajustar / Llenar / Estirar** (`src/fit.ts`): por canal desde el menú de pantalla completa, y uno general
  para películas y series. ExoPlayer con `contentFit`; mpv con `keepaspect`/`panscan`.
- **Al abrir la app:** opción de entrar directo al último canal en pantalla completa (Ajustes).
- **Reordenar Favoritos:** en el grupo Favoritos, "Mover arriba/abajo" cambia su propio orden (`fav_sort`).
- **Solo audio:** tapa la imagen con negro y deja el sonido (menú de pantalla completa).
- **Programas pasados en Stalker (experimental):** para canales con archivo (`tv_archive`), la guía del día se pide con
  `epg/get_simple_data_table` y lo marcado como grabado se abre con `tv_archive/create_link` (`auto /media/<id>.mpg`).
- **Respaldo al celular** (`src/backup.ts`, página `/control`): descargar y restaurar listas, favoritos, perfiles,
  bloqueos y ajustes. Ver `docs/security-privacy.md` (el archivo lleva las contraseñas).

## Estado (1.3.3)

- **La selección ya no salta sola a la guía.** Las filas de la guía tenían `hasTVPreferredFocus` siempre activo: cada vez
  que la lista se volvía a dibujar (cambio de grupo al pasar por él, guía que llega, desplazamiento) la fila "preferida"
  se robaba el foco aunque estuvieras en los íconos o en los grupos, y OK abría el canal. Ahora el foco se "arma" solo
  cuando se pide (al abrir, al salir de pantalla completa, OK en un grupo, número de canal, mover canal) y se desarma
  en cuanto una fila lo recibe. Al cerrar un menú de la guía la selección vuelve al canal.
- Perfiles: opción "Al abrir: entrar con el último perfil" (si ese perfil tiene PIN, igual lo pide).

## Estado (1.3.2)

- Vista previa de la guía más grande (400×225 puntos).
- Menús de la guía (canal, grupo, Programación): panel a la derecha de arriba abajo, con el resto oscurecido.
- Pantalla completa: una sola columna a la izquierda — grupos **o** canales, nunca las dos encimadas.
- Ficha de serie: año, géneros, calificación, número de temporadas y episodios, sinopsis y el resumen del episodio
  con foco. Los títulos de episodio ya no repiten el nombre de la serie ni el `S01E01`.
- Ícono y banner nuevos (azul sobre gris oscuro). El banner va en 640×360 en `drawable-xhdpi` para verse nítido.

## Estado (1.3.1)

- **Foco encerrado en menús y paneles** (`FocusTrap` en `src/ui.tsx`, con `TVFocusGuideView` y `trapFocus*`): menú del
  canal y del grupo, Programación, listas de pantalla completa, barra de opciones del video, Opciones de la lista,
  canales ocultos, teclado de PIN, diálogos y selector de multivista. Las flechas ya no sacan la selección del panel.
- En Ajustes, al abrir un panel se esconde lo de atrás (no se encima nada).
- Menú de pantalla completa más corto: sin Buffer (está en Ajustes), Detalle (→) ni Volver a la guía (Atrás).
- Botones de la ficha de película/serie pasan a otra línea si no caben; claves estables en los menús (el foco no salta
  cuando cambia el texto de un botón).

## Estado (1.3.0)

- **Cuadros automáticos (AFR)** (Ajustes; `src/afr.ts`, `setFrameRate` nativo): en pantalla completa con ExoPlayer se
  elige el modo de pantalla de la misma resolución cuya frecuencia sea múltiplo exacto de los cuadros del video
  (`preferredDisplayModeId`). Al salir vuelve al modo normal. Ajustes muestra las frecuencias que ofrece la pantalla.
- **Multivista** (`src/TvMulti.tsx`): 2 o 4 canales con ExoPlayer y buffer bajo; suena el cuadro con foco; OK = elegir
  canal (grupo → canal); "Ver en grande" abre el que suena. Se entra desde el menú de pantalla completa.
- **Grabaciones** (`src/tvRec.ts`, `TmaxRecorder.kt`, sección "Grabaciones" en la barra): copia el flujo tal cual a un
  `.ts` en la memoria USB o de la TV (`getExternalFilesDirs`, sin permisos). MPEG-TS continuo con reconexión, y HLS
  (variante de mayor calidad, segmentos nuevos cada media duración; las listas cifradas no se graban). Solo con la app
  abierta; si se cerró, al volver dentro del horario sigue en el mismo archivo. Usa la tabla `recordings` compartida.
  Grabar: menú de pantalla completa, menú de la guía ("Grabar ahora") u OK dos veces en un programa futuro (AVISO → GRABAR).

## Estado (1.2.0)

- **Perfiles** (`src/profiles.ts`, Ajustes → Perfiles): favoritos, recientes, avance de películas/series, último canal e
  idioma por persona. Las tablas de siempre guardan el perfil activo; al cambiar, lo del que sale va a `tv_profile_stash`
  y entra lo del otro en una transacción (el resto del código no cambia). Lo existente queda en "Principal".
  Con más de un perfil sale "¿Quién está viendo?" al abrir; cada perfil puede tener PIN.
- **Perfil infantil:** no ve nada bloqueado; Ajustes, Agregar y salir del perfil piden el PIN de control parental.
- **Control parental** (`src/parental.ts`): bloquear grupos y canales (menú de la guía) y categorías de películas/series
  (Opciones de la lista → Manejar grupos → "Bloquear con PIN"). Lo bloqueado no aparece en ningún lado hasta escribir el
  PIN ("Mostrar lo bloqueado" dura hasta cerrar la app). Teclado de PIN para el control: `src/PinPad.tsx`.
- **Control desde el celular:** el celular se vincula una sola vez con el PIN (`/pair`) y luego usa una clave guardada.
  Antes cada tecla llevaba el PIN, que cambia en cada arranque, y 5 teclas con el PIN viejo bloqueaban un minuto.
- Opciones de la lista: las listas M3U ahora también muestran sus categorías de películas y series.

## Estado (1.1.0)

- **Películas y series de listas M3U** (`packages/core/src/m3u-vod.ts`, `mapM3uVod`): al actualizar, lo que la lista marca
  como película o serie (tvg-type, rutas `/movie/` y `/series/`, o archivos .mp4/.mkv…) sale de TV en vivo y pasa a
  Películas y Series, con sus grupos como categorías. Los episodios se agrupan por nombre (`S01E02`, `1x02`). La película
  guarda su enlace en `ext` y la serie sus episodios en `extra`. También aplica al celular (sin probar en dispositivo).
- **Buscar en el catálogo Stalker** (`vodSearch` en el núcleo, `stalkerSearch`): el buscador también pregunta a los
  portales por películas y series que nunca se han abierto.
- **Control desde el celular** (`http://IP:8888/control`): flechas, OK, mantener OK, atrás, CH±, números, pausa e Info,
  y un campo para escribir en el buscador. Las teclas se inyectan en nativo (`Instrumentation`) como las del control.
- Películas: si el servidor responde con error al abrir, se pide un enlace nuevo y se reintenta 2 veces; las listas
  Xtream/M3U mandan su User-Agent propio también en películas y episodios.

## Estado (1.0.0)

- **Idioma preferido** (Ajustes → Idioma; `src/lang.ts`): al abrir un canal, película o episodio se elige solo el audio y
  los subtítulos en español o inglés si vienen (ExoPlayer por código de idioma o nombre de pista; mpv con `alang`/`slang`).
- **Temporizador para dormir** (`src/sleep.ts`): en el menú del video (canal y película) "Dormir" 30/60/90/120 min.
  Aviso el último minuto; al terminar la app deja la pantalla en negro sin video ("Seguir viendo" para volver).
- **Velocidad** en películas y series: 0,5× a 2× desde las opciones del reproductor.
- **Respaldo .ts ↔ .m3u8**: si un canal Xtream (o un enlace M3U que termina en .ts/.m3u8) no abre, ExoPlayer prueba el
  otro formato antes de pasar a mpv (`swapStreamExt`, opción `alternate` de `resolvePlayback`).
- **Guía configurable** (Ajustes → Guía): horas guardadas hacia atrás (6 h a 7 días, útil para programas pasados) y hacia
  adelante (1,5 a 7 días) con `setEpgWindow` de la parte compartida; aviso de recordatorios al empezar o 1/5/10 min antes.
- **Películas y series por lista** (Opciones de la lista): ocultar las películas o las series de una lista en todas partes
  (categorías, Todas, Favoritos, Continuar viendo, Buscar). En la ficha: "Quitar de Continuar viendo".
- **Colores** (Ajustes → Colores; `src/accent.ts`): seis acentos; se aplican al arrancar, antes de cargar las pantallas.

## Estado (0.9.4)

- **Guía XMLTV con lector nativo** (`modules/tmax-tv`: `epgDownload/epgOpen/epgRead/epgClose`; `src/epgNative.ts`):
  se baja a un archivo y se lee en partes de 256 KB, descomprimiendo **.gz** (Android) y **.xz** (XZ for Java) al vuelo,
  según sus primeros bytes. La guía nunca está entera en memoria; el archivo se borra al terminar. Solo se guardan los
  programas de 6 h atrás a 36 h adelante. En el celular sigue el lector anterior (avisa si la guía viene comprimida).

## Estado (0.9.3)

- **Espacio en la TV** (`src/storage.ts`): al abrir se borran los `.apk` de actualizaciones ya descargadas (cada uno
  ocupaba ~100 MB en la caché y era la causa principal de que la app creciera); una vez al día se borra la guía de hace
  más de 7 días y se compacta la base (`VACUUM`). Ajustes → Almacenamiento muestra el tamaño y permite vaciar la caché.
- Ajustes → Ocultos ya no lista todo: muestra cuántos hay y los canales ocultos se ven en un panel aparte.

## Estado (0.9.2)

- **Opciones de cada lista** en un panel a la derecha (`src/TvListOptions.tsx`, `src/listPrefs.ts`): activar/desactivar;
  manejar grupos de TV en vivo, Películas y Series (orden de la lista / nombre / manual con ▲▼, mostrar u ocultar uno,
  todos o ninguno, y "mostrar grupos nuevos"); actualizar sola (propio o el general), al abrir la app o ahora; User-Agent;
  guía XMLTV externa; programas pasados (Xtream); datos de conexión; borrar. Categorías de Películas/Series ocultas y
  su orden: tabla local `tv_vod_cats`.

## Estado (0.9.1)

- Stalker VOD: lectura como IPTVnator (MIT): títulos sin `cmd` en la lista, categoría también en `genre`, archivos por
  `movie_id` y episodios por temporada. Si el portal falla se ve el motivo en la cuadrícula.
- **Opciones de cada lista** (Ajustes → Fuentes → Opciones): activar/desactivar, borrar, guía XMLTV externa (también para
  Stalker) y mostrar/ocultar sus grupos.

## Estado (0.9.0)

- **Películas y series de Stalker** (`src/stalkerVod.ts`; núcleo: `StalkerClient.vodCategories/vodPage/vodSeasons/vodLink`).
  El catálogo no se descarga: categorías y páginas (≈14 títulos) se piden al portal al entrar y al bajar. Películas usa
  el módulo `vod` del portal (incluye series, que abren su ficha de serie); Series usa el módulo `series` si el portal lo
  tiene. Un título abierto se guarda en `vod_items` (BD v6, columna `extra` con el comando del portal) para Continuar
  viendo y Favoritos. Los enlaces se piden al portal al reproducir (son temporales).
- Pendiente: películas y series de listas M3U; buscar dentro del catálogo Stalker (solo encuentra lo ya abierto).

## Estado (0.8.1)

- Guía de canales **Stalker** sin XMLTV: se pide al portal la guía corta (`get_short_epg`, `StalkerClient.shortEpg`) de
  los canales que se ven en pantalla, de uno en uno, y se guarda 20 min en memoria (`src/stalkerEpg.ts`).
- Pantalla completa: los grupos (← otra vez) salen a la izquierda de los canales; paneles más opacos.
- Más fluida: la columna de grupos ya no se vuelve a dibujar al moverse por la guía.

## Estado (0.8.0)

- **Programación de un canal** (→ sobre un canal en la guía): programas pasados, el de ahora y lo que sigue (24 h).
  OK en uno de ahora = verlo · en uno que sigue = recordatorio (la TV avisa al empezar, con la app abierta) ·
  en uno pasado = verlo, si el canal lo guarda (catch-up; por ahora listas Xtream, `src/catchup.ts`).
- Arreglado: la lista de canales de pantalla completa salía vacía (las listas usan altura fija; con `flex` no se
  dibujaban en la TV). Mismo arreglo en Películas/Series.

## Estado (0.7.0)

- **Se actualiza desde la TV** (0.6): el flujo publica el `.apk` y el aviso `tv-latest`; Ajustes → Buscar actualización.
- **Buscar** (ícono de lupa): canales (o número), películas y series a la vez.
- **Ocultar y ordenar:** mantener OK sobre un grupo (mover arriba/abajo, ocultar) o sobre un canal (mover, ocultar).
  Orden de canales "Manual" en Ajustes. Lo oculto se vuelve a mostrar en Ajustes → Ocultos.
- **Actualizar listas solas:** cada 6, 8, 12 o 24 horas, o solo a mano (Ajustes). Se revisa al abrir y cada 10 min.
- **Audio AC3/E-AC3/DTS** por software (FFmpeg de Jellyfin) cuando la TV no lo decodifica.

## Estado (0.5.0)

- **Películas y Series** (`src/TvVod.tsx`, `src/TvVodPlayer.tsx`): categorías por lista, Continuar viendo, Favoritos,
  carteles, ficha de película y de serie (temporadas y episodios) y reproductor con avance guardado (el mismo que el
  celular). Reproductor: OK = pausa · ← → = retroceder/adelantar (más rápido si se mantiene) · ↓ o mantener OK = opciones.
- Barra de íconos con todo junto arriba: TV en vivo, Películas, Series, Actualizar, Agregar lista, Ajustes (diseño de Arturo).
- En pantalla completa, OK abre los ajustes del canal en **una sola línea abajo** (← → para recorrerla).
- Arreglado: listas que se salían de su cuadro.

## Estado (0.4.0)

- Disposición con casi todo a la izquierda: barra de íconos (TV en vivo, Actualizar, Agregar fuente, Ajustes),
  listas y grupos con **cada fuente por separado** (se abre y se cierra con OK), y los menús y paneles de pantalla
  completa salen del lado izquierdo.
- Más rápida con listas grandes: las filas de la guía se dibujan una sola vez y no se vuelven a dibujar al mover la
  selección; la guía de un grupo se consulta solo cuando te detienes en él.
- Arreglado: el ícono de Ajustes (OK lo tomaba la guía); textos que se salían de los menús.
- Diagnóstico: el detalle (→) muestra el último error de ExoPlayer del canal (para los canales HEVC que no abren).

## Estado (0.3.0)

- **Una sola pantalla, como las apps de TV conocidas:** grupos a la izquierda, vista previa del canal con los datos del
  programa arriba y la guía por horas abajo. OK en un canal = se ve en la vista previa; OK otra vez = pantalla completa.
  Atrás en pantalla completa = regresa a la guía y el video sigue en la vista previa. Al abrir la app vuelve el último canal.
- **Control remoto leído directo de Android** (`MainActivity.dispatchKeyEvent` → `modules/tmax-tv`, plugin `plugins/tv-keys.js`).
  En pantalla completa (0.3.1): OK o Menú = información del programa y ajustes del canal · ← = lista de canales,
  ← otra vez = grupos · → = detalle del programa y del video · ↑/↓ y CH± = cambiar canal · números = ir al canal ·
  Atrás = cerrar / volver a la guía. En la guía: OK = ver en la vista previa (otra vez = pantalla completa) ·
  mantener OK o Menú = menú del canal · Atrás dos veces = salir. En la guía la app solo se queda con OK cuando hay un
  canal seleccionado (para distinguir OK de mantener OK). La info técnica (→) muestra la última tecla recibida.
- **Video:** ExoPlayer (expo-video) con un parche (`patches/`, aplicado por `patch-package` y compilado desde código con
  `expo.autolinking.android.buildFromSource`) que arranca canales sin cuadros IDR, corta conexiones muertas y reconecta si
  el video se congela; valores tomados de ARVIO (Apache-2.0, ver `AVISOS-DE-TERCEROS.md`). mpv queda de respaldo.
- **Tamaños de TV** (`src/tvTheme.ts`): letra y filas más chicas que en el celular.
- Ajustes: motor, buffer, orden de canales, estado de fuentes y configurar desde el celular (puerto 8888 + PIN).

Probado en dispositivo real: 0.2.0 reproduce con ExoPlayer en la Hisense; los botones dentro del reproductor no
funcionaban (motivo del cambio a teclas nativas). Lo de 0.3.0 está sin probar.
