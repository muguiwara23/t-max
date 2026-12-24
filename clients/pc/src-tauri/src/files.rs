// Archivos para la app: carpetas propias, respaldos, grabaciones y abrir un reproductor externo (VLC o mpv).
use std::path::PathBuf;
use std::process::Command;

use tauri::{AppHandle, Manager};

#[derive(serde::Serialize)]
pub struct Dirs {
    data: String,
    cache: String,
    videos: String,
}

#[tauri::command]
pub fn app_dirs(app: AppHandle) -> Result<Dirs, String> {
    let p = app.path();
    let data = p.app_data_dir().map_err(|e| e.to_string())?;
    let cache = p.app_cache_dir().map_err(|e| e.to_string())?;
    let videos = p.video_dir().map(|v| v.join("T-Max")).unwrap_or_else(|_| data.join("videos"));
    for d in [&data, &cache] {
        let _ = std::fs::create_dir_all(d);
    }
    let s = |x: &PathBuf| x.to_string_lossy().into_owned();
    Ok(Dirs { data: s(&data), cache: s(&cache), videos: s(&videos) })
}

#[derive(serde::Serialize)]
pub struct Stat {
    exists: bool,
    size: u64,
    dir: bool,
}

#[tauri::command]
pub fn fs_stat(path: String) -> Stat {
    match std::fs::metadata(&path) {
        Ok(m) => Stat { exists: true, size: m.len(), dir: m.is_dir() },
        Err(_) => Stat { exists: false, size: 0, dir: false },
    }
}

#[tauri::command]
pub fn fs_remove(path: String) -> Result<(), String> {
    let p = PathBuf::from(&path);
    if p.is_dir() {
        std::fs::remove_dir_all(p).map_err(|e| e.to_string())
    } else if p.exists() {
        std::fs::remove_file(p).map_err(|e| e.to_string())
    } else {
        Ok(())
    }
}

#[tauri::command]
pub fn fs_mkdir(path: String) -> Result<(), String> {
    std::fs::create_dir_all(path).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn fs_write_text(path: String, text: String) -> Result<(), String> {
    if let Some(parent) = PathBuf::from(&path).parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    std::fs::write(path, text).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn fs_read_text(path: String) -> Result<String, String> {
    std::fs::read_to_string(path).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn fs_copy(from: String, to: String) -> Result<(), String> {
    std::fs::copy(from, to).map(|_| ()).map_err(|e| e.to_string())
}

/// "Guardar en Videos" (lo que en el iPad es "guardar en Fotos").
#[tauri::command]
pub fn copy_to_videos(app: AppHandle, path: String) -> Result<String, String> {
    let videos = app.path().video_dir().map(|v| v.join("T-Max")).map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&videos).map_err(|e| e.to_string())?;
    let src = PathBuf::from(&path);
    let name = src.file_name().ok_or("archivo sin nombre")?;
    let dest = videos.join(name);
    std::fs::copy(&src, &dest).map_err(|e| e.to_string())?;
    Ok(dest.to_string_lossy().into_owned())
}

fn find_player(player: &str) -> Option<PathBuf> {
    let mut candidates: Vec<PathBuf> = Vec::new();
    if player == "vlc" {
        #[cfg(target_os = "windows")]
        {
            for base in ["C:\\Program Files\\VideoLAN\\VLC", "C:\\Program Files (x86)\\VideoLAN\\VLC"] {
                candidates.push(PathBuf::from(base).join("vlc.exe"));
            }
        }
        #[cfg(target_os = "macos")]
        candidates.push(PathBuf::from("/Applications/VLC.app/Contents/MacOS/VLC"));
        candidates.push(PathBuf::from("vlc"));
    } else {
        #[cfg(target_os = "macos")]
        {
            candidates.push(PathBuf::from("/opt/homebrew/bin/mpv"));
            candidates.push(PathBuf::from("/usr/local/bin/mpv"));
            candidates.push(PathBuf::from("/Applications/mpv.app/Contents/MacOS/mpv"));
        }
        candidates.push(PathBuf::from("mpv"));
    }
    candidates.into_iter().find(|c| c.components().count() == 1 || c.exists())
}

/// Abre el canal en VLC o en mpv aparte (para canales que no abren dentro de T-Max, o si se prefiere).
#[tauri::command]
pub fn open_external(player: String, url: String, user_agent: Option<String>, title: Option<String>) -> Result<(), String> {
    let exe = find_player(&player).ok_or_else(|| format!("No encontré {player} instalado."))?;
    let mut cmd = Command::new(&exe);
    if player == "vlc" {
        if let Some(t) = title.filter(|s| !s.is_empty()) {
            cmd.arg(format!("--meta-title={t}"));
        }
        cmd.arg(&url);
        // Opciones del elemento: van después de la dirección.
        if let Some(ua) = user_agent.filter(|s| !s.is_empty()) {
            cmd.arg(format!(":http-user-agent={ua}"));
        }
    } else {
        if let Some(ua) = user_agent.filter(|s| !s.is_empty()) {
            cmd.arg(format!("--user-agent={ua}"));
        }
        if let Some(t) = title.filter(|s| !s.is_empty()) {
            cmd.arg(format!("--force-media-title={t}"));
        }
        cmd.arg(&url);
    }
    cmd.spawn().map(|_| ()).map_err(|_| format!("No se pudo abrir {player}. ¿Está instalado?"))
}
