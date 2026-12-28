// Guía XMLTV sin cargarla entera en la memoria: se baja a un archivo temporal y la app la lee por pedazos.
// (Antes la página recibía la guía completa como un solo texto; con guías muy grandes gastaba más de
// 1.5 GB o la guía se perdía sin aviso.) Descomprime .gz y .xz al vuelo. Es lo mismo que hace T-Max TV en Android.
use std::collections::HashMap;
use std::fs::File;
use std::io::{BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::Mutex;
use std::time::Duration;

use tauri::ipc::Response;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_http::reqwest;

type Reader = Box<dyn Read + Send>;

#[derive(Default)]
pub struct Epgs {
    next: AtomicU32,
    open: Mutex<HashMap<u32, (Reader, PathBuf)>>,
}

const MAX_CHUNK: usize = 4 * 1024 * 1024;

/// Abre `r` y, si viene comprimido (se ve en los primeros bytes, no en el nombre), lo descomprime al leer.
/// Hasta dos capas: un .gz que el servidor además manda comprimido.
fn unpack(mut r: Reader, layers: u8) -> std::io::Result<Reader> {
    let mut head = [0u8; 6];
    let mut n = 0;
    while n < head.len() {
        let k = r.read(&mut head[n..])?;
        if k == 0 {
            break;
        }
        n += k;
    }
    let whole: Reader = Box::new(std::io::Cursor::new(head[..n].to_vec()).chain(r));
    if layers == 0 {
        return Ok(whole);
    }
    if n >= 2 && head[..2] == [0x1f, 0x8b] {
        return unpack(Box::new(flate2::read::MultiGzDecoder::new(whole)), layers - 1);
    }
    if n == 6 && head == [0xfd, b'7', b'z', b'X', b'Z', 0] {
        return unpack(Box::new(liblzma::read::XzDecoder::new_multi_decoder(whole)), layers - 1);
    }
    Ok(whole)
}

fn open_file(path: &Path) -> std::io::Result<Reader> {
    unpack(Box::new(BufReader::with_capacity(256 * 1024, File::open(path)?)), 2)
}

/// Lee hasta llenar `max` bytes (o hasta el final). Vacío = se acabó.
fn read_chunk(r: &mut Reader, max: usize) -> std::io::Result<Vec<u8>> {
    let mut out = Vec::with_capacity(max);
    r.by_ref().take(max as u64).read_to_end(&mut out)?;
    Ok(out)
}

async fn download(url: &str, headers: &HashMap<String, String>, path: &Path) -> Result<(), String> {
    let net = |e: reqwest::Error| if e.is_timeout() { "TIMEOUT".to_string() } else { "OFFLINE".to_string() };
    let client = reqwest::Client::builder()
        .user_agent("T-Max-PC")
        .connect_timeout(Duration::from_secs(30))
        .read_timeout(Duration::from_secs(120))
        .build()
        .map_err(net)?;
    // Comprimida si el servidor puede: baja mucho más rápido.
    let mut req = client.get(url).header("Accept-Encoding", "gzip");
    for (k, v) in headers {
        req = req.header(k, v);
    }
    let mut res = req.send().await.map_err(net)?;
    if !res.status().is_success() {
        return Err(format!("HTTP {}", res.status().as_u16()));
    }
    let mut f = File::create(path).map_err(|e| format!("DISK {e}"))?;
    while let Some(b) = res.chunk().await.map_err(net)? {
        f.write_all(&b).map_err(|e| format!("DISK {e}"))?;
    }
    f.flush().map_err(|e| format!("DISK {e}"))
}

/// Baja la guía y la deja lista para leer. Devuelve su número. Error: "HTTP 404", "TIMEOUT", "OFFLINE" o "DISK …".
#[tauri::command]
pub async fn epg_open(app: AppHandle, epgs: State<'_, Epgs>, url: String, headers: HashMap<String, String>) -> Result<u32, String> {
    let id = epgs.next.fetch_add(1, Ordering::Relaxed) + 1;
    let dir = app.path().app_cache_dir().map_err(|e| format!("DISK {e}"))?;
    std::fs::create_dir_all(&dir).map_err(|e| format!("DISK {e}"))?;
    let path = dir.join(format!("guia-{id}.tmp"));
    let opened = match download(&url, &headers, &path).await {
        Ok(()) => open_file(&path).map_err(|e| format!("DISK {e}")),
        Err(e) => Err(e),
    };
    match opened {
        Ok(r) => {
            epgs.open.lock().map_err(|e| e.to_string())?.insert(id, (r, path));
            Ok(id)
        }
        Err(e) => {
            let _ = std::fs::remove_file(&path);
            Err(e)
        }
    }
}

/// Siguiente pedazo de la guía, en bytes (vacío = terminó).
#[tauri::command(async)]
pub fn epg_read(epgs: State<Epgs>, id: u32, max: usize) -> Result<Response, String> {
    let mut map = epgs.open.lock().map_err(|e| e.to_string())?;
    let (r, _) = map.get_mut(&id).ok_or("guía cerrada")?;
    read_chunk(r, max.clamp(1024, MAX_CHUNK)).map(Response::new).map_err(|e| format!("DISK {e}"))
}

/// Cierra la guía y borra su archivo temporal.
#[tauri::command(async)]
pub fn epg_close(epgs: State<Epgs>, id: u32) {
    if let Some((r, path)) = epgs.open.lock().ok().and_then(|mut m| m.remove(&id)) {
        drop(r);
        let _ = std::fs::remove_file(path);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn all(bytes: Vec<u8>) -> Vec<u8> {
        let mut r = unpack(Box::new(std::io::Cursor::new(bytes)), 2).unwrap();
        let mut out = Vec::new();
        loop {
            let c = read_chunk(&mut r, 1000).unwrap();
            if c.is_empty() {
                return out;
            }
            assert!(c.len() <= 1000);
            out.extend(c);
        }
    }

    fn gz(b: &[u8]) -> Vec<u8> {
        let mut e = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::fast());
        e.write_all(b).unwrap();
        e.finish().unwrap()
    }

    #[test]
    fn lee_normal_gz_xz_y_doble() {
        let text = "<tv><programme channel=\"a\">Niño</programme></tv>\n".repeat(500).into_bytes();
        assert_eq!(all(text.clone()), text);
        assert_eq!(all(gz(&text)), text);
        assert_eq!(all(gz(&gz(&text))), text);
        let mut x = liblzma::write::XzEncoder::new(Vec::new(), 1);
        x.write_all(&text).unwrap();
        assert_eq!(all(x.finish().unwrap()), text);
        assert_eq!(all(Vec::new()), Vec::<u8>::new());
        assert_eq!(all(b"<tv".to_vec()), b"<tv".to_vec());
    }
}
