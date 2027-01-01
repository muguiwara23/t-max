# Seguridad y privacidad

## Principios

- Sin cuenta, sin backend, sin telemetría, sin publicidad.
- La app solo hace peticiones de red a las fuentes que el usuario añadió.
- Los datos viven en el dispositivo y se pueden borrar todos desde Ajustes.

## Secretos

Se consideran secretos: contraseñas Xtream, MACs y tokens de Stalker, permisos (tokens) de Jellyfin, URLs con credenciales embebidas y cabeceras de autenticación.

| Plataforma | Almacenamiento seguro |
|---|---|
| iOS | Keychain |
| Tizen / webOS | Por definir en la Fase 0; si solo existe IndexedDB, cifrar con WebCrypto y documentar que la protección es menor |
| Roku | `roRegistry` (cifrado y aislado por desarrollador) |

## Redacción obligatoria

Ningún log, error, diagnóstico exportado o captura debe contener secretos. `core` expone una función `redact()` que:

- Reemplaza `username` y `password` en URLs Xtream (`/live/<user>/<pass>/…` y en query) por `***`.
- Oculta cabeceras `Authorization` y `Cookie`.
- Muestra la MAC enmascarada (`00:1A:79:**:**:**`).

Hay pruebas unitarias que verifican que ningún fixture con credenciales falsas aparezca sin redactar en los logs.

## Repositorio público

Ver ADR-0005. Antes de cada commit se revisa que no haya credenciales, dominios reales de proveedores ni datos personales.

## Copias de seguridad

- Archivo JSON local (`tmax-backup` v1) que el usuario guarda con la hoja de Compartir de iOS (Archivos, AirDrop…). Nunca se envía a ningún servidor.
- **Decisión de Arturo (2026-11-22):** el respaldo incluye contraseñas y MAC **en texto normal** para poder pasarlo entre dispositivos sin pasos extra. La app lo advierte antes de exportar.
- Cifrado opcional con contraseña del usuario (AES-256-GCM) queda en el backlog.
- Nunca se suben respaldos reales al repositorio; los de prueba usan datos inventados.

## Control parental

- PIN local, guardado como hash con sal.
- Bloquea canales o grupos.

## Roku: página para configurar desde el celular (v0.2)

- El Roku abre un servidor HTTP propio en el puerto 8888, **solo mientras T-Max está abierto** y solo alcanzable desde la red local (no hay proxy ni servidor externo).
- Sirve una única página para **agregar** fuentes; nunca muestra contraseñas ni URLs guardadas (solo tipo y nombre).
- Guardar exige el PIN de 4 dígitos que se ve en la TV (Ajustes) y cambia en cada arranque; tras 5 PIN incorrectos se bloquea 1 minuto.
- HTTP sin cifrar dentro de la red local: quien comparta la Wi-Fi podría ver los datos en tránsito. Es la misma exposición que ya tienen las fuentes Xtream/M3U en `http://`.

## T-Max TV: página para configurar desde el celular (TV 0.2)

- Igual que en Roku: servidor HTTP propio en el puerto 8888, solo mientras T-Max TV está abierta y solo en la red local.
- PIN de 4 dígitos que cambia en cada arranque; tras 5 PIN incorrectos se bloquea 1 minuto. El formulario solo **agrega** fuentes: nunca muestra las que ya están guardadas.
- Las contraseñas llegan por HTTP sin cifrar dentro de la red de la casa (mismo riesgo aceptado que en Roku). Las credenciales se guardan en el almacén cifrado de Android (SecureStore).
- "Abrir en reproductor externo" entrega la URL del canal (que puede llevar credenciales del proveedor) a la app que el usuario elija; se avisa en la documentación.
- **Control desde el celular (TV 1.1):** `/control` es una página con botones; cada botón manda `POST /key` (o `/text` para
  buscar) con el mismo PIN y el mismo bloqueo por intentos. La tecla se inyecta con `Instrumentation`, que Android solo
  permite hacia ventanas de la propia app: no puede controlar otras apps ni el sistema. El texto solo llena el buscador.
- **Vincular el celular (TV 1.2):** el PIN se escribe una vez en `/pair`; la TV entrega una clave aleatoria de 128 bits
  que el celular guarda en su navegador y la TV en su base local (máximo 6; "Olvidar celulares vinculados" las borra).
  Las teclas con una clave desconocida no cuentan como intentos de PIN.

## T-Max TV: perfiles y control parental (TV 1.2)

- Todo vive solo en la TV (tablas `tv_profile_stash`, `tv_locks` y ajustes locales). El PIN de control parental y los
  PIN de perfil se guardan en la base local sin cifrar: protegen de los niños, no de alguien con acceso a la TV por ADB.
- Lo bloqueado se filtra en la app (guía, búsqueda, películas y series); no se toca la lista del proveedor.
- **Celular/iPad (0.9):** misma lógica y mismas tablas, guardadas solo en ese equipo (la TV y el iPad no se sincronizan).
  El respaldo del celular (archivo JSON) incluye los PIN, los bloqueos y los datos de cada perfil en texto normal,
  igual que las contraseñas de las fuentes: hay que guardarlo en un lugar privado.

## Actualizaciones (0.7 / Roku 0.3)

- **Sin servidor propio.** El flujo manual "Publicar versión" crea un Release por app en este repositorio público, y deja los avisos (`versions.json`, `altstore.json`) en el Release "T-Max · Descargas".
- **Revisión:** cada app descarga ese `versions.json` como máximo una vez al día (y con "Buscar ahora"). No se envía ningún dato del usuario; GitHub ve la IP como en cualquier descarga. Solo se aceptan enlaces que apunten a `github.com/muguiwara23/t-max/`.
- **Android:** baja el `.apk` y abre el instalador del sistema; la persona confirma "Instalar". Los `.apk` se firman con la llave propia de T-Max (secretos `TMAX_KEYSTORE_*` de GitHub); la llave nunca entra al repositorio. Sin esos secretos se firma con la llave de depuración de React Native (pública: no protege contra suplantación).
- **iPhone/iPad:** solo aviso y enlace; se firma con Flarestore como siempre.
- **Enviar a Roku:** desde el celular, en la misma red, se sube el `.zip` al instalador de desarrollador del Roku (`http://IP/plugin_install`, Digest con usuario `rokudev`). La IP y la contraseña de desarrollador se guardan en el almacén cifrado del aparato (SecureStore).

## T-Max TV: actualizarse desde la TV (TV 0.6)

- El flujo "Publicar versión" (casilla Android TV) publica el `.apk`, firmado con la llave propia, en un Release `tv-vX.Y.Z`
  y el aviso `tv.json` en el Release `tv-latest`. "App Android TV (T-Max TV)" solo compila para probar: no avisa a la TV.
- La TV solo descarga ese `tv.json` (una vez al día o desde Ajustes → Buscar actualización); no envía ningún dato. Solo
  acepta enlaces de descarga de `github.com/muguiwara23/t-max/releases/download/`.
- La instalación la confirma la persona en el instalador de Android; Android solo la acepta si el `.apk` está firmado con
  la misma llave que la app instalada.

## T-Max TV: grabaciones (TV 1.3)

- Se guardan solo en la TV o en su memoria USB, dentro de la carpeta de la app (`Android/data/<paquete>/files/grabaciones`):
  sin permisos de almacenamiento y sin subir nada a ningún lado. Android las borra si se desinstala la app.
- El grabador usa el mismo enlace y cabeceras que el reproductor (puede llevar credenciales del proveedor); no se
  escriben en registros. "Borrar" solo acepta rutas dentro de esa carpeta.

## T-Max TV: respaldo al celular (TV 1.4)

- Solo desde un celular vinculado (clave de `/pair`). `POST /backup` pide a la app armar el respaldo y el celular lo
  recoge una sola vez en `GET /backup.json`; `POST /restore` recibe el archivo (hasta 20 MB) y la app lo aplica.
- **El archivo incluye las contraseñas de las listas en texto claro** (para poder restaurarlas). La página lo avisa;
  hay que guardarlo en un lugar privado. No pasa por ningún servidor: va directo TV ↔ celular en la red local.

## T-Max TV: pausa en vivo (TV 1.5)

- Al pausar, el grabador guarda el canal en un archivo de la carpeta de grabaciones y el reproductor lo lee desde
  `GET /ts` del servidor local. `/ts` **solo responde a la propia TV (127.0.0.1)** y pide el identificador de esa
  pausa. El archivo se borra al volver al vivo, al cambiar de canal o al salir; máximo 60 minutos.

## T-Max TV: Top 10 y fondos de películas/series (TV 1.8)

- El inicio de Películas/Series pide **solo la lista de lo popular de la semana** a la fuente elegida en
  Ajustes → Películas y series, directo desde la TV (sin servidor de T-Max). No se manda qué ve la persona,
  qué hay en su lista ni sus búsquedas; el cruce con el catálogo se hace en la TV.
- Fuentes: Cinemeta (`v3-cinemeta.strem.io`, sin llave; las imágenes de fondo pueden venir de
  `images.metahub.space`), TMDB (`api.themoviedb.org` + `image.tmdb.org`, con la llave de la persona) o un
  servidor de metadatos propio con el mismo formato (dirección que escribe la persona).
- La llave de TMDB y la dirección del servidor se guardan solo en la base de datos de la TV (tabla `settings`),
  nunca en el repositorio. Igual que las contraseñas de las fuentes, viajan en el respaldo al celular.
- El servicio elegido ve la IP de la casa, como cualquier sitio que se visita.
- Desde 1.8.3 también pide listas públicas **por plataforma** (TMDB `watch/providers` y `discover`, región MX) y
  **por género** (TMDB `discover` o Cinemeta por género). Son las mismas listas para todo el mundo; las
  peticiones no llevan nada de lo que ve la persona. Se guardan en la TV (7 días plataformas, 12 h filas) y no
  entran al respaldo.
- "Recomendadas para ti" se calcula **solo en la TV** con el historial local del perfil (grupos más vistos);
  ese historial nunca sale del equipo.
- Atribución que pide TMDB, visible en Ajustes y bajo el Top 10: "This product uses the TMDB API but is not
  endorsed or certified by TMDB."

## iPhone/iPad y Android: inicio de películas/series (1.1.0)

- Lo mismo que la TV (sección anterior): solo listas públicas de popularidad, por plataforma y por género, pedidas
  directo desde el equipo a Cinemeta, TMDB (llave de la persona) o su servidor; el cruce con el catálogo y
  "Recomendadas para ti" se hacen en el equipo. La llave y la dirección se guardan en la base local (`settings`)
  y viajan en el respaldo, como las contraseñas; las copias de las filas no.
- Atribución de TMDB en Ajustes → Películas y series y al final del inicio cuando TMDB es la fuente.

## T-Max TV: fuentes para subtítulos (TV 1.10)

- La página del control en el celular puede mandar una fuente (.ttf/.otf, máx. 15 MB) a la TV (`POST /font`). Igual que
  el respaldo, solo la acepta de un celular ya vinculado con el PIN (su clave va en la dirección) y viaja solo por la
  red de la casa; no pasa por ningún servidor.
- La TV revisa que el archivo sea de verdad una fuente (cabecera TrueType u OpenType) y lo guarda en su carpeta
  privada (`files/fonts`), con un nombre limpio (sin rutas). Se borra desde Ajustes → Películas y series → Subtítulos.
- Las fuentes agregadas no entran al respaldo.

## Stalker: a quién se mandan los datos de la caja (core, 2026-12-07)

- La cookie con la MAC (y el resto de la identidad de la caja) solo se manda al servidor de video si es el **mismo
  host** que el portal (aunque cambie el puerto) y sin bajar de https a http. A cualquier otro servidor solo va el
  User-Agent de la caja: su permiso ya viaja dentro del enlace que dio el portal. Regla tomada de IPTVnator (MIT).

## T-Max TV 1.12: saltar intro, Trakt, pantalla de inicio y voz

- **Saltar intro y créditos (TheIntroDB):** apagado por defecto. Encendido, al abrir una película o un episodio se
  pide `https://api.theintrodb.org/v4/media` con el número de TMDB del título (y temporada, episodio y duración).
  TheIntroDB ve eso y la IP de la casa; no se manda nada más ni se usa llave. Aviso en Ajustes → Películas y series.
- **Trakt:** opcional, desconectado por defecto. T-Max no trae llave (repositorio público): la persona crea su propia
  app en trakt.tv y pega Client ID/Secret en la TV. Se guardan con los tokens en el almacén seguro del equipo
  (`expo-secure-store`, clave `tmax.trakt`), nunca en el repositorio, en registros ni en el respaldo. Conectado, se
  manda a la cuenta de la persona qué película/episodio ve (número de TMDB, temporada/episodio) y su avance
  (`/scrobble/*`) y lo que marca como visto (`/sync/history`). Desconectar revoca el token.
- **"Continuar viendo" en la pantalla de inicio:** apagado por defecto. Encendido, los títulos a medias se escriben en
  la fila Watch Next del sistema (TvProvider de Android, solo en la TV; permiso `WRITE_EPG_DATA`). Cualquiera que use
  la TV los ve en el inicio; al abrirlos desde ahí, T-Max respeta los bloqueos del control parental. Apagarlo borra
  lo que T-Max puso.
- **Abrir al encender:** apagado por defecto; usa `RECEIVE_BOOT_COMPLETED` y necesita "Mostrar sobre otras apps"
  (`SYSTEM_ALERT_WINDOW`), que da la persona (Ajustes de Android o una vez por adb).
- **Búsqueda por voz:** la escucha la app de voz del sistema (en Android TV, de Google), que procesa el audio según
  sus propias reglas; T-Max no graba audio ni pide el permiso de micrófono, solo recibe el texto.

## iPhone/iPad y Android 1.2: saltar intro y Trakt

- Lo mismo que en la TV (sección anterior): TheIntroDB apagado por defecto; Trakt opcional con la app de Trakt de la
  persona, llaves y tokens en el almacén seguro del equipo. Al conectar, el código de Trakt se copia al portapapeles
  del equipo (para pegarlo en trakt.tv/activate) y se abre esa página en el navegador.

## Plugins (celular 1.3, TV 1.13, PC 0.3)

- El código de cada plugin corre en una caja sin red propia (WebView o iframe con CSP `default-src 'none'`); todo lo
  que pide pasa por la app, que solo lo deja ir a los sitios del manifiesto (`hosts`). Lo mismo para el enlace a
  reproducir y sus subtítulos.
- La caja no recibe listas, contraseñas, MAC, tokens ni la base de datos: solo el texto buscado, los ids de sus propios
  títulos y sus propias opciones y datos guardados.
- No hay servidor de T-Max de por medio: el plugin y su contenido se bajan directo de donde diga su manifiesto.
- Sin telemetría: los registros del plugin van solo a Diagnóstico, en el aparato. Detalles en `docs/plugins.md`.
