// Se usa exclusivamente la superficie de la ventana existente. Sin destino válido
// se cancela el arranque: nunca se deja a mpv elegir una ventana independiente.
use raw_window_handle::{HasWindowHandle, RawWindowHandle};

#[tauri::command]
pub fn plugin_surface(window: tauri::WebviewWindow) -> Result<String, String> {
    let unavailable = "No se puede integrar el video en la ventana principal.";
    if window.label() != "main" { return Err(unavailable.into()); }
    let handle = window.window_handle().map_err(|_| unavailable)?;
    let id = match handle.as_raw() {
        RawWindowHandle::Win32(w) => w.hwnd.get() as i64,
        RawWindowHandle::AppKit(w) => w.ns_view.as_ptr() as i64,
        RawWindowHandle::Xcb(w) => i64::from(w.window.get()),
        RawWindowHandle::Xlib(w) => w.window as i64,
        _ => return Err(unavailable.into()),
    };
    if id <= 0 { return Err(unavailable.into()); }
    Ok(id.to_string())
}
