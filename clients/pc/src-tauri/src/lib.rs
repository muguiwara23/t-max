// T-Max PC: solo un cascarón. Todo lo demás (listas, grupos, respaldos) está en TypeScript (../src).
// Plugins: http (pedir listas sin las restricciones del navegador), dialog y fs (abrir/guardar respaldos).
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .run(tauri::generate_context!())
        .expect("no se pudo abrir T-Max PC");
}
