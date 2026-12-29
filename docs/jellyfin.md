# Jellyfin en T-Max

Un tipo más de lista: el servidor Jellyfin de la propia persona. Trae solo películas y series (sin canales ni guía).
Es para el contenido propio; T-Max habla directo con el servidor y no pasa por ningún otro lado.

## Dónde está cada cosa

| Qué | Dónde |
|---|---|
| Rutas del servidor, lectura de datos y la regla para emparejar avance | `packages/core/src/jellyfin.ts` (sin red: la plataforma pone `send`) |
| Listas, actualizar, versiones, compartir lo visto | `clients/ios/src/data/jellyfin.ts` (iPhone, iPad, Android, Android TV y las dos PC) |
| Formularios | `SettingsScreen.tsx`, `TvAddSource.tsx`, `phone.ts` (TV desde el celular), `PantallaFuente.qml` |
| Pruebas | `packages/core/test/jellyfin.test.ts` y `poc/pc-qt/prueba/jellyfin.py` (servidor inventado, estricto y con memoria) |

Roku no lo tiene: su código es aparte.

## Decisiones

- **Código propio.** Los clientes oficiales son GPL-2.0 o MPL-2.0 y no se copió nada de ellos; solo se consultaron las rutas públicas del
  servidor (10.9, 10.11 y 12.4). Mínimo: Jellyfin 10.9.
- **Solo el inicio de sesión nuevo** (`Authorization: MediaBrowser …`): Jellyfin 12 apagó el viejo, también en servidores actualizados.
- **La contraseña no se guarda.** Se usa una vez y se guarda el permiso (token) en el almacén seguro. Va en los respaldos, como las
  contraseñas de las otras listas. Al borrar la lista no se cierra la sesión en el servidor, porque el mismo permiso puede estar en otro aparato
  que se configuró con un respaldo; se quita en Jellyfin → Panel → Dispositivos.
- **Al reproductor se le manda la cabecera sin comas** (solo `Token`): algunos reproductores parten las cabeceras por comas.
- **Se pide el archivo original** (`static=true`). El servidor solo convierte si la persona puso un tope de calidad en esa lista y el archivo lo pasa,
  o si es un disco (DVD o Blu-ray en carpetas).
- **Compartir lo visto está apagado por defecto** y se enciende por lista, con aviso. Vale para el perfil de T-Max que estaba en uso, porque la lista
  entra al servidor con un solo usuario: así lo que vea otro perfil no se mezcla.
  - De ida: avance, visto o no visto y favoritos. Sin conexión se queda en espera y se manda después.
  - De vuelta: al actualizar, al abrir el inicio de Películas o Series (máximo cada minuto) y al abrir una ficha.
  - Gana lo más reciente. La primera vez se compara todo y lo que solo estaba en T-Max se manda; no se borra.
- **Intro y créditos:** si el servidor los tiene marcados (10.10 o más nuevo) se usan esos; si no, se sigue como antes. Respeta el ajuste «Saltar intro».

## Pendiente o sin probar

- Probado con un servidor inventado. **Falta un servidor real en cada aparato** antes de marcarlo como compatible.
- Android TV (ExoPlayer) todavía no muestra los subtítulos que van en un archivo aparte; los que van dentro del video, sí.
- Colecciones, música, fotos y canales en vivo de Jellyfin no se muestran.
