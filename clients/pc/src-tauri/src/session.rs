// Registro de cierres inesperados. Si mpv o Windows cierran el programa de golpe, la página no alcanza a anotar
// nada; por eso cada paso importante se escribe aquí en el momento. Al abrir otra vez, si la sesión anterior no
// terminó bien, sus últimos pasos salen en Ajustes → Diagnóstico. Todo se queda en esta computadora.
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use tauri::{AppHandle, Manager, State};

#[derive(Default)]
pub struct Session {
    dir: Mutex<Option<PathBuf>>,
    last: Mutex<Option<Crash>>,
}

#[derive(serde::Serialize, Clone, Debug, PartialEq)]
pub struct Crash {
    steps: Vec<String>,
    mpv: Vec<String>,
}

fn tail(path: &Path, n: usize, keep: impl Fn(&str) -> bool) -> Vec<String> {
    let text = fs::read(path).map(|b| String::from_utf8_lossy(&b).into_owned()).unwrap_or_default();
    let mut v: Vec<String> = text.lines().filter(|l| !l.trim().is_empty() && keep(l)).map(|l| l.chars().take(300).collect()).collect();
    v.split_off(v.len().saturating_sub(n))
}

/// Empieza una sesión en `dir`. Devuelve los últimos pasos si la anterior se cerró de golpe.
fn begin(dir: &Path) -> Option<Crash> {
    let _ = fs::create_dir_all(dir);
    let (open, steps, mpv) = (dir.join("sesion-abierta"), dir.join("pasos.log"), dir.join("mpv.log"));
    let crash = open.exists().then(|| Crash {
        steps: tail(&steps, 12, |_| true),
        // De mpv solo avisos y errores.
        mpv: tail(&mpv, 10, |l| l.contains("[w]") || l.contains("[e]") || l.contains("[f]")),
    });
    for (a, b) in [(&steps, "pasos-anterior.log"), (&mpv, "mpv-anterior.log")] {
        if a.exists() {
            let _ = fs::rename(a, dir.join(b));
        }
    }
    let _ = fs::write(open, "");
    crash
}

pub fn start(app: &AppHandle) {
    let Ok(dir) = app.path().app_cache_dir() else { return };
    let s = app.state::<Session>();
    if let Ok(mut l) = s.last.lock() {
        *l = begin(&dir);
    }
    if let Ok(mut d) = s.dir.lock() {
        *d = Some(dir);
    };
}

/// La app se cerró bien.
pub fn end(app: &AppHandle) {
    if let Some(d) = app.state::<Session>().dir.lock().ok().and_then(|d| d.clone()) {
        let _ = fs::remove_file(d.join("sesion-abierta"));
    }
}

/// Anota un paso en el disco en este momento.
#[tauri::command]
pub fn session_step(s: State<Session>, text: String) {
    if let Some(d) = s.dir.lock().ok().and_then(|d| d.clone()) {
        if let Ok(mut f) = OpenOptions::new().create(true).append(true).open(d.join("pasos.log")) {
            let _ = writeln!(f, "{}", text.replace(['\r', '\n'], " "));
        }
    }
}

/// Lo último que pasó antes de un cierre inesperado (una sola vez por sesión).
#[tauri::command]
pub fn session_crash(s: State<Session>) -> Option<Crash> {
    s.last.lock().ok().and_then(|mut l| l.take())
}

/// Video para la prueba automática de GitHub (scripts/smoke.py). Sin esa variable no hace nada.
#[tauri::command]
pub fn session_test_video() -> Option<String> {
    std::env::var("TMAX_PRUEBA_VIDEO").ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detecta_el_cierre_de_golpe() {
        let d = std::env::temp_dir().join(format!("tmax-sesion-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        assert_eq!(begin(&d), None);
        fs::write(d.join("pasos.log"), "uno\ndos\n").unwrap();
        fs::write(d.join("mpv.log"), "[1][v][a] nada\n[2][e][b] falló\n").unwrap();
        // Sin cerrar bien: la siguiente vez salen los pasos y los errores de mpv.
        let c = begin(&d).unwrap();
        assert_eq!(c.steps, ["uno", "dos"]);
        assert_eq!(c.mpv, ["[2][e][b] falló"]);
        assert!(!d.join("pasos.log").exists());
        fs::remove_file(d.join("sesion-abierta")).unwrap();
        assert_eq!(begin(&d), None);
        let _ = fs::remove_dir_all(&d);
    }
}
