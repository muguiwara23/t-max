// Una ventana local por reproducción. La etiqueta es también la clave de libmpv.
// La cola viaja una sola vez por memoria, nunca en la URL o en disco.
use std::sync::Mutex;
use tauri::{Emitter, Manager, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

const PLAYER: &str = "plugin-player";

#[derive(Default)]
pub struct Pending(Mutex<Option<serde_json::Value>>);

#[tauri::command]
pub async fn open_plugin_player(window: WebviewWindow, request: serde_json::Value) -> Result<(), String> {
    if window.label() != "main" || window.get_webview_window(PLAYER).is_some() {
        return Err("La ventana de plugins ya está abierta.".into());
    }
    let pending = window.state::<Pending>();
    {
        let mut slot = pending.0.lock().map_err(|_| "No disponible")?;
        if slot.is_some() { return Err("Ya se está abriendo.".into()); }
        *slot = Some(request);
    }
    let result = WebviewWindowBuilder::new(window.app_handle(), PLAYER, WebviewUrl::App("index.html".into()))
        .title("T-Max · Plugins")
        .inner_size(1120.0, 700.0)
        .min_inner_size(640.0, 400.0)
        .center()
        .transparent(true)
        .build();
    if result.is_err() {
        pending.0.lock().map_err(|_| "No disponible")?.take();
        return Err("No se pudo abrir la ventana del reproductor.".into());
    }
    Ok(())
}

#[tauri::command]
pub fn take_plugin_queue(window: WebviewWindow, pending: State<'_, Pending>) -> Result<serde_json::Value, String> {
    if window.label() != PLAYER { return Err("Ventana incorrecta.".into()); }
    pending.0.lock().map_err(|_| "No disponible")?.take().ok_or_else(|| "Sesión vencida.".into())
}

#[tauri::command]
pub async fn close_plugin_player(window: WebviewWindow) -> Result<(), String> {
    if window.label() != PLAYER && window.label() != "main" { return Err("Ventana incorrecta.".into()); }
    if let Some(player) = window.get_webview_window(PLAYER) {
        // close permite a tauri-plugin-libmpv destruir la instancia antes de cerrar.
        player.close().map_err(|_| "No se pudo cerrar el reproductor.")?;
    }
    Ok(())
}

pub fn destroyed(app: &tauri::AppHandle, label: &str) {
    if label == PLAYER {
        if let Ok(mut slot) = app.state::<Pending>().0.lock() { slot.take(); }
        let _ = app.emit_to("main", "plugin-player-closed", ());
    } else if label == "main" {
        if let Some(player) = app.get_webview_window(PLAYER) { let _ = player.close(); }
    }
}
