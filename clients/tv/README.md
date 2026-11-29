# T-Max TV

App de T-Max para **Android TV** (Apple TV más adelante) con React Native TV. Ver `docs/adr/0011-cliente-tv.md`.

- Comparte con la app del celular `clients/ios/src` (datos, reproductor, tipografía) mediante `@shared/…`.
- Pantallas propias para el control remoto en `src/`.
- Compilar: Actions → **App Android TV (T-Max TV)** → artefacto `T-Max-TV-apk`.
- Local: `npm install`, `npm run typecheck`, `EXPO_TV=1 npx expo export --platform android`.

## Estado (0.2.0)

- **Video:** dos motores. ExoPlayer (Media3, vía `expo-video`) usa el chip de la TV; mpv queda de respaldo.
  En *Automático* se intenta ExoPlayer y, si el canal no abre, mpv. Buffer: sin buffer, bajo, medio, alto.
- **Control remoto:** OK = lista de canales · ← = lista, otra vez = grupos · → = info del programa ·
  mantener OK o Menú = menú rápido · ↑/↓ y CH± = cambiar canal · números = ir al canal ·
  Atrás = muestra la lista; con la lista abierta, sale del canal · en el inicio, Atrás dos veces = salir.
- **Menú rápido:** favorito, audio, subtítulos, motor, buffer, abrir en reproductor externo, info técnica.
- **Ajustes:** motor, buffer, orden de canales (lista / nombre / número), fuentes con su estado
  (canales, grupos, programas de guía, último error), y **configurar desde el celular**: la TV muestra
  `http://IP:8888` y un PIN de 4 dígitos; solo red local, se apaga al cerrar la app, 5 PIN fallidos = 1 min de bloqueo.
- Módulo nativo propio: `modules/tmax-tv` (servidor local y teclas numéricas) + `plugins/tv-keys.js`.

Probado en dispositivo real: arranque y reproducción básica (Hisense, 0.1.3). Lo de 0.2.0 está sin probar.
