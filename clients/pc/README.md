# T-Max PC (configurador)

App para **Windows, Mac y Linux** para armar tus listas con teclado y mouse y pasarlas a los aparatos con un archivo.
No reproduce video (por ahora): solo configura.

## Qué hace (0.1.0)

- **Listas:** agregar, editar, probar y borrar listas Xtream/Dispatcharr, M3U y Stalker (con opciones avanzadas de Stalker).
- **Grupos:** ocultar/mostrar (uno por uno o todos), cambiar el nombre (doble clic o ✎), ordenar como vienen, por
  nombre o a mano (↑ ↓).
- **Canales:** ocultar, cambiar el nombre, ordenar a mano dentro del grupo y marcar favoritos (★), con su orden.
- **Ajustes de cada lista:** formato (TS/HLS), actualizar sola cada X horas, User-Agent, guía propia y ajuste de hora.
- **Abrir un respaldo** de la TV o del iPad/iPhone/Android, editarlo y volver a exportarlo.
- **Exportar** en el formato que ya lee cada app (no hubo que cambiar nada en ellas):
  - **Para la TV** (`T-Max-TV-config-….json`): en la PC, abre en el navegador la página de "Configurar desde el
    celular" de la TV (misma red Wi-Fi) → **Restaurar** → elige el archivo.
  - **Para iPhone, iPad y Android** (`T-Max-config-….json`): pasa el archivo al aparato (AirDrop, Archivos, USB…) →
    Ajustes → Respaldo → **Restaurar**.

Los identificadores de grupo y de canal se calculan con el **mismo código** que usan las apps (`packages/core` +
`clients/ios/src/data/mapping.ts`), así que lo que se edita aquí coincide exactamente en los aparatos.

La PC guarda tu configuración solo en esta computadora. Las contraseñas y la MAC van tal cual dentro del archivo que
exportas (igual que el respaldo de las apps): guárdalo en un lugar seguro.

## Compilar

GitHub → **Actions → "App PC (T-Max)" → Run workflow**. Los instaladores quedan en **Artifacts** (14 días):

| Sistema | Archivo |
|---|---|
| Windows | `T-Max PC_…_x64-setup.exe` (o `.msi`) |
| Mac (chip Apple e Intel) | `T-Max PC_…_universal.dmg` |
| Linux | `.AppImage` o `.deb` |

No están firmados:
- **Windows:** "Windows protegió su PC" → **Más información → Ejecutar de todas formas**.
- **Mac:** si dice que "está dañada" o "no se puede abrir", en Terminal: `xattr -cr "/Applications/T-Max PC.app"` y
  ábrela de nuevo (o clic derecho → Abrir).

## Desarrollo

```
cd clients/pc
npm install
npm test            # importar/exportar en los dos formatos
npm run tauri dev   # app de escritorio (necesita Rust)
```

Tecnología: Tauri 2 (cascarón en Rust, ~10 MB) + React + TypeScript. Plugins: `http` (pedir listas sin las reglas del
navegador y con el User-Agent/cookie que Stalker necesita), `dialog` y `fs` (abrir/guardar respaldos).
Sin servidores, sin analítica: la PC se conecta directo a tus servidores.

Estado: compilado y probado en Linux (interfaz con una lista de prueba). Sin probar todavía en Windows ni Mac.
