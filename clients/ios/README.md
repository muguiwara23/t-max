# T-Max para iPhone / iPad

App React Native (Expo SDK 57) con reproducción por **libmpv** (`expo-mpv` / MPVKit) y el núcleo compartido `@tmax/core`.

**Todo corre en el dispositivo:** fuentes, canales y guía en SQLite local; contraseñas y MAC en el Keychain. El iPad habla directo con las fuentes del usuario. No hay cuentas, servidores de T-Max ni telemetría.

## Instalar y actualizar desde FlareStore o AltStore

`Publicar versión` (casilla iPhone y iPad) actualiza una fuente con formato AltStore (la leen FlareStore, AltStore,
SideStore, Feather…). Dirección fija, siempre apunta a la última versión publicada para iPhone y iPad:

    https://github.com/muguiwara23/t-max/releases/latest/download/altstore.json

- **FlareStore:** pestaña de repositorios → agregar repositorio → pegar la dirección.
- **AltStore / SideStore:** Fuentes → + → pegar la dirección.

La IPA va sin firmar: la app de instalación la firma con el certificado de la persona.

## v1.5.0

- **Ajustes en mosaico:** cuadros (`src/ui/Tiles.tsx`) en lugar de la columna de categorías. Cada uno abre su pantalla y
  la flecha (o Atrás en Android) regresa. Perfiles y Control parental van aparte, y también Reproductor y Subtítulos.
  Mismas opciones de antes. La comparte T-Max PC anterior.

## v1.3.0

- **Plugins:** Ajustes → Plugins → pegar la dirección del manifiesto (`.json`). Aparece la pestaña **Plugins** con
  las filas, búsqueda, ficha y episodios del plugin; se reproduce con el reproductor de siempre (avance guardado,
  subtítulos del plugin, siguiente episodio). Sin plugins, la app se ve igual que antes. Formato: `docs/plugins.md`.
- Cada plugin corre encerrado (`react-native-webview`, MIT): sin red propia, solo los sitios de su manifiesto, sin ver
  listas, contraseñas ni la base de datos. Se buscan versiones nuevas una vez al día.
- Primer plugin: Internet Archive (dominio público). Se retiró del repositorio el 2026-12-29.
- No aparece en el perfil infantil. Los plugins viajan en el respaldo (se vuelven a bajar al restaurar).
- T-MaxPro: plugins integrados desde el secreto `TMAX_PRO_PLUGINS` (no se pueden quitar).
- Incluye lo de 1.2.2 (no se llegó a publicar). Sin probar todavía en dispositivo.

## v1.2.2

- Reproductor único: el contenedor del video ya no cambia de "forma" al agrandar (React Native podía mover la vista de
  mpv de lugar y el video recargaba).
- Diagnóstico: anota "Reproductor creado" y "Pantalla completa con el mismo video" para confirmar que no recarga.
- Sin probar todavía en dispositivo.

## v1.2.1

- **Sin "Todas las listas":** TV en vivo siempre muestra una sola lista (la última que usaste, o la primera).
  Las listas ya no se mezclan al abrir la app.
- **Un solo reproductor:** la ventanita y la pantalla completa son el mismo video (`ui/VideoStage.tsx`), así que
  agrandar o regresar ya no vuelve a cargar el canal. Con Stalker también evita pedirle al portal dos enlaces
  seguidos, que algunos portales rechazan.
- **Degradado en lugar de caja:** en pantalla completa (TV en vivo, películas y series) la información va sobre un
  degradado negro de lado a lado (`ui/Scrim.tsx`, con react-native-svg; sin librerías nuevas).
- Sin probar todavía en dispositivo.

## v1.2.0 (más de T-Max TV, en iPhone/iPad y Android)

- **Trakt** (opcional, Ajustes → Películas y series): con la app de Trakt de la persona (Client ID/Secret). Sin QR:
  «Conectar» copia el código (expo-clipboard) y abre `trakt.tv/activate` en el navegador; el código también se ve
  grande. Scrobble en el reproductor de películas/series y visto/no visto a mano.
- **Saltar intro y créditos** (TheIntroDB; apagado / botón / saltar solo), en el reproductor de películas/series.
- **Visto / no visto** por temporada completa (además de película y episodio, que ya estaban).
- **Cambiar nombre** de canales (✏️ en pantalla completa; «Cambiar nombre» en el panel del iPad) y de grupos
  (Editar grupos → ✏️). Se conserva al actualizar la lista.
- **Idioma de audio recordado:** el último que elegiste va primero (por perfil).
- Lo compartido con TV 1.12: grupos que abren más rápido (conteos guardados), logos de la guía.

## v1.1.0 (lo de T-Max TV, en iPhone/iPad y Android)

- **mpv tolerante** (Ajustes → Reproductor y subtítulos; encendido): mismas opciones que en la TV. Si el servidor corta,
  FFmpeg vuelve a conectar solo; salta cuadros dañados y pone silencio en vez de chasquidos. Canales, películas/series
  y multivista. La receta vive en `src/data/playerPrefs.ts` y la TV la usa de ahí.
- **Stalker más rápido** (núcleo compartido): canales con enlace fijo sin `create_link` y la cookie de la MAC solo
  al portal. Listas M3U respetan el formato TS/HLS elegido en la fuente.
- **Subtítulos:** tamaño *Muy chico*, colores celeste y verde, fondo **Sombra suave** (caja difuminada de libass:
  `opaque-box` + `sub-blur`), **opacidad** del fondo y, en el reproductor de películas/series, **retraso**
  (±0.1/0.5 s, solo ese video) y **Estilo** (se ve al momento y se guarda). El estilo general ahora es de cada perfil.
  La letra sigue siendo la del sistema.
- **Inicio de Películas y Series** (chip «Inicio», el primero): Top 10 de la semana que está en tu lista,
  Recomendadas para ti (calculado en el equipo), Mi lista, Agregadas recientemente, Mejor calificadas y filas por
  plataforma y género. Fuente en Ajustes → Películas y series (Cinemeta, TMDB con tu llave o tu servidor). Los
  portales Stalker siguen con sus categorías.
- El respaldo no guarda las copias de las filas de TMDB/Cinemeta.
- Pendiente de probar en el iPhone/iPad y en Android celular (en especial la Sombra suave).

## v1.0.1 (Etapa 5B: Android celular y tableta)

- Los textos ya no dicen «iPad» en todos lados: dicen iPhone, iPad o «equipo» (Android) según donde corra, y los permisos apuntan al lugar correcto de Ajustes en cada sistema.
- Revisado para Android: menús con 3 opciones como máximo (límite de Android), botón Atrás, multivista en tabletas.
- Pendiente de probar en un Android real.

## v1.0 (Etapa 5A, parte 3: reproductor)

- **Idioma preferido** de audio y subtítulos (Ajustes → Reproductor y subtítulos; es de cada perfil). mpv elige la pista al abrir cada video; en el reproductor se puede cambiar.
- **Más opciones** (botón ⚙ en ambos reproductores): formato de imagen (Ajustar, Llenar, Estirar, **4:3**, 16:9; se recuerda por canal y uno para películas/series), **dormir** (30–120 min; aviso 1 minuto antes y pantalla en negro), velocidad en películas/series y **multivista** en iPad.
- **Siguiente episodio** con cuenta regresiva de 20 s (Ver ahora / Cancelar).
- **Programas pasados:** Xtream (canales con catch-up) y Stalker (experimental, lo que el portal tenga grabado) desde la guía o la búsqueda; se abren con barra de tiempo.
- **Stalker sin guía XMLTV:** al elegir un canal se pide al portal lo que pasa ahora y después.
- **Multivista (iPad):** dos canales lado a lado; se oye el del marco de color. Usa 2 conexiones del proveedor.
- Las insignias de calidad (4K/HD, HDR, audio, formato) ya estaban en la línea de datos técnicos.
- Misma lógica que T-Max TV (formato, dormir, programas pasados, guía corta de Stalker en la parte compartida).
- Pendiente de probar en el iPhone/iPad.

## v0.9 (Etapa 5A, parte 2: perfiles y control parental)

- **Perfiles:** cada persona con sus favoritos, recientes, avance de películas/series e idioma. «¿Quién está viendo?» al abrir, o entrar directo con el último perfil (si tiene PIN, igual lo pide). Ajustes → Perfiles y control parental.
- **PIN por perfil** y **perfil infantil:** no ve nada bloqueado, no puede editar listas y pide el PIN de control parental para entrar a Ajustes o salir de él.
- **Bloquear con PIN:** grupos (Editar en Grupos), canales (Editar dentro de un grupo) y categorías de películas/series (chip «Bloquear categoría»). Lo bloqueado no aparece en ningún lado, tampoco al buscar, hasta escribir el PIN.
- El respaldo ahora incluye perfiles, bloqueos, canales ocultos y su orden manual.
- Misma lógica que T-Max TV (parte compartida); cada equipo guarda su propia configuración.
- Pendiente de probar en el iPhone/iPad.

## v0.8 (Etapa 5A, parte 1: listas como en T-Max TV)

- **Numeración por grupo:** cada grupo empieza en 1 (Ajustes → Canales; «De la lista» muestra el número del proveedor).
- **Orden de canales:** general en Ajustes → Canales y propio por grupo con el botón «Orden» (lista, número, nombre o manual con flechas). «Orden de la lista» respeta el orden de Dispatcharr.
- **Reordenar favoritos:** en Favoritos → «Orden».
- **Buscar en la guía:** la búsqueda de TV en vivo también muestra programas («En la guía»): ver si está en vivo, o Recordarme / Grabar.
- **Películas y Series de portales Stalker:** categorías y páginas se piden al portal; búsqueda en su catálogo; lo que abres queda en Continuar viendo y Favoritos.
- Películas y series de **listas M3U** (llegan al actualizar la lista).
- La lógica nueva es la misma de T-Max TV (parte compartida en `src/data`).
- Pendiente de probar en el iPhone/iPad y en Android celular.

## v0.2

- Ajustes → Fuentes: Xtream, M3U y Stalker (agregar, activar, actualizar, editar, borrar).
- TV en vivo: Grupos → canales → Atrás; Favoritos y Recientes; búsqueda por nombre o número; vista previa; ficha "Ahora" y "A continuación".
- Guía por canales con línea de "ahora" y desplazamiento por horas.
- Reproductor a pantalla completa: canal anterior/siguiente, pausa, audio, subtítulos y lista de canales.
- Ajustes → Reproductor: formato TS / M3U8 / automático. Acerca de: borrar todos los datos.

## v0.4

- **Mis programas:** "Recordarme" desde la guía o "A continuación"; el iPad avisa un minuto antes y al tocar el aviso abre el canal.
- **DVR:** grabar lo que estás viendo (botón en el reproductor) o programar desde la guía. Graba con mpv (`stream-record`) sin recodificar; MP4 pasa solo a **Fotos**, MKV se queda en la app. Solo con T-Max abierto (límite de iOS).
- **Ajustes por fuente:** formato, User-Agent, corrección de hora de la guía, actualizar sola y estilo de subtítulos propio.
- **Subtítulos:** estilo general (tamaño, color, fondo, altura, negritas).
- **Respaldo:** exportar/importar todo a un archivo (incluye contraseñas en texto normal, por decisión del usuario).
- Pendiente de probar en el iPad real: grabación MP4 → Fotos y grabación programada con reproductor oculto.

## v0.3

- **Películas y Series** (fuentes Xtream): el catálogo se descarga al actualizar la fuente y se guarda en el iPad.
  - Pestañas por fuente, "Continuar viendo", categorías, Favoritos, cuadrícula de pósters y búsqueda.
  - Ficha de película y de serie con datos del proveedor (se piden al abrirla). Temporadas, episodios y avance por episodio.
- Reproductor de películas/episodios: barra de tiempo, –10 s / +30 s, audio, subtítulos, siguiente episodio; guarda dónde te quedaste (visto al 95 %).
- Stalker: la sesión del portal se renueva cada 20 min o cuando el portal la rechaza.
- Pendiente: películas/series de Stalker y M3U; metadatos TMDB opcionales (ADR-0009).

## Obtener el `.ipa`

GitHub → Actions → **App iOS (T-Max)** → la ejecución verde más reciente → artefacto **T-Max-ipa-sin-firmar**. Firmar con Flarestore.

## Desarrollo

```bash
npm ci
npm run typecheck
npm test
npx expo export --platform ios   # verifica el empaquetado JS
```
