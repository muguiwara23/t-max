// T-Max PC: cascarón en Rust. La app es la misma del iPad (react-native-web); aquí solo van las piezas que el
// navegador no tiene: base de datos SQLite, archivos, abrir VLC/mpv externos y el video con mpv (plugin libmpv).
mod db;
mod epg;
mod files;
mod plugin_http;
mod plugin_player;
mod session;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_libmpv::init())
        .manage(plugin_player::Pending::default())
        .manage(db::Dbs::default())
        .manage(epg::Epgs::default())
        .manage(session::Session::default())
        .setup(|app| {
            session::start(app.handle());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            plugin_player::open_plugin_player,
            plugin_player::take_plugin_queue,
            plugin_player::close_plugin_player,
            plugin_http::plugin_request,
            db::db_open,
            db::db_exec,
            db::db_run,
            db::db_all,
            epg::epg_open,
            epg::epg_read,
            epg::epg_close,
            files::app_dirs,
            files::fs_stat,
            files::fs_remove,
            files::fs_mkdir,
            files::fs_write_text,
            files::fs_read_text,
            files::fs_copy,
            files::copy_to_videos,
            files::open_external,
            session::session_step,
            session::session_crash,
            session::session_test_video,
        ])
        .build(tauri::generate_context!())
        .expect("no se pudo abrir T-Max PC")
        .run(|app, event| {
            if let tauri::RunEvent::WindowEvent { label, event: tauri::WindowEvent::Destroyed, .. } = &event {
                plugin_player::destroyed(app, label);
            }
            if let tauri::RunEvent::Exit = event {
                session::end(app);
            }
        });
}
