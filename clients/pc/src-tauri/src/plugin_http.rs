// Solo para consultas de plugins con permiso temporal. Sin cookies ni proxy. Hasta tres saltos del mismo origen, sin repetir formularios.
use std::net::{IpAddr, ToSocketAddrs};
use tauri_plugin_http::reqwest;

fn public(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v) => {
            let [a, b, c, _] = v.octets();
            !(v.is_private() || v.is_loopback() || v.is_link_local() || v.is_documentation()
                || a == 0 || a >= 224 || (a == 100 && (64..128).contains(&b))
                || (a == 192 && ((b == 0 && c == 0) || (b == 88 && c == 99)))
                || (a == 198 && (18..=19).contains(&b)))
        }
        IpAddr::V6(v) => {
            let [a, b, ..] = v.segments();
            (0x2000..0x4000).contains(&a) && a != 0x2002 && a != 0x3fff
                && !(a == 0x2001 && (b < 0x200 || b == 0xdb8))
        }
    }
}

// El cliente convierte POST en GET para 301/302/303. Nunca repetir un cuerpo en 307/308.
fn allow_redirect(post: bool, status: u16, hops: usize, origin: &reqwest::Url, next: &reqwest::Url) -> bool {
    hops <= 3 && (!post || hops > 1 || matches!(status, 301 | 302 | 303))
        && origin.origin() == next.origin() && next.username().is_empty()
        && next.password().is_none() && next.as_str().len() <= 8192
}

fn allowed_header(name: &str, value: &str) -> bool {
    if !(1..=512).contains(&value.len()) || !value.bytes().all(|b| (32..=126).contains(&b)) {
        return false;
    }
    match name {
        "User-Agent" => value.as_bytes()[0].is_ascii_alphanumeric()
            && value.bytes().all(|b| b.is_ascii_alphanumeric() || b" ()+._;/,:-".contains(&b)),
        "Accept" | "Accept-Language" => value.bytes().all(|b| b.is_ascii_alphanumeric() || b"*+.,;/= _-".contains(&b)),
        "Origin" | "Referer" => {
            let Ok(url) = reqwest::Url::parse(value) else { return false };
            let Some(domain) = url.domain() else { return false };
            let suffix = domain.rsplit('.').next().unwrap_or("");
            let slash = if name == "Referer" { "/" } else { "" };
            value == format!("https://{domain}{slash}") && domain.contains('.')
                && domain.split('.').all(|part| (1..=63).contains(&part.len())
                    && !part.starts_with('-') && !part.ends_with('-')
                    && part.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-'))
                && suffix.len() >= 2 && suffix.bytes().all(|b| b.is_ascii_alphabetic())
                && !matches!(suffix, "localhost" | "local" | "internal" | "lan" | "home" | "arpa" | "onion")
        }
        _ => false,
    }
}

// Incluir un marcador que pueda haber empezado en el bloque anterior.
fn marker_end(bytes: &[u8], previous: usize, marker: &[u8]) -> Option<usize> {
    if marker.is_empty() { return None; }
    let start = previous.saturating_sub(marker.len() - 1);
    bytes[start..].windows(marker.len()).position(|part| part.eq_ignore_ascii_case(marker))
        .map(|pos| start + pos + marker.len())
}

#[tauri::command]
pub async fn plugin_request(url: String, form: Option<String>, timeout_ms: u64, max_bytes: Option<usize>, range_end: Option<usize>, public_headers: Option<std::collections::BTreeMap<String, String>>, head: bool, manual: bool, stop_at: Option<String>) -> Result<serde_json::Value, String> {
    let denied = "Consulta de plugin bloqueada";
    let failed = "No se pudo consultar el sitio";
    let limit = max_bytes.unwrap_or(8 * 1024 * 1024);
    if max_bytes.is_some() && !(1..=2_000_000).contains(&limit) {
        return Err(denied.into());
    }
    if range_end.is_some_and(|n| form.is_some() || max_bytes.is_none() || n >= limit) {
        return Err(denied.into());
    }
    if head && (form.is_some() || range_end.is_some()) {
        return Err(denied.into());
    }
    if stop_at.as_ref().is_some_and(|m| !(1..=32).contains(&m.len()) || !m.bytes().all(|b| (32..=126).contains(&b))) {
        return Err(denied.into());
    }
    let fields = public_headers.unwrap_or_default();
    if fields.len() > 5 || fields.iter().any(|(k, v)| !allowed_header(k, v)) {
        return Err(denied.into());
    }
    let parsed = reqwest::Url::parse(&url).map_err(|_| denied)?;
    if url.len() > 8192 || parsed.scheme() != "https" || parsed.port_or_known_default() != Some(443)
        || !parsed.username().is_empty() || parsed.password().is_some() {
        return Err(denied.into());
    }
    let host = parsed.domain().ok_or(denied)?.to_owned();
    let name = host.clone();
    let addresses = tauri::async_runtime::spawn_blocking(move || {
        (name.as_str(), 443).to_socket_addrs().map(|it| it.collect::<Vec<_>>())
    }).await.map_err(|_| failed)?.map_err(|_| "plugin_dns")?;
    if addresses.is_empty() || addresses.iter().any(|s| !public(s.ip())) {
        return Err(denied.into());
    }
    // Conservar el nombre para TLS, fijar las IP ya revisadas para la conexión.
    let origin = parsed.clone();
    let post = form.is_some();
    let redirects = reqwest::redirect::Policy::custom(move |attempt| {
        if !manual && allow_redirect(post, attempt.status().as_u16(), attempt.previous().len(), &origin, attempt.url()) {
            attempt.follow()
        } else {
            attempt.stop()
        }
    });
    let client = reqwest::Client::builder()
        .no_proxy()
        .referer(false)
        .redirect(redirects)
        .resolve_to_addrs(&host, &addresses)
        .timeout(std::time::Duration::from_millis(timeout_ms.clamp(500, 30000)))
        .build().map_err(|_| failed)?;
    let mut request = match form {
        Some(body) => {
            if body.len() > 65536 || !body.bytes().all(|b| (32..=126).contains(&b)) {
                return Err(denied.into());
            }
            client.post(parsed)
                .header("Content-Type", "application/x-www-form-urlencoded")
                .body(body)
        }
        None if head => client.head(parsed),
        None => {
            let get = client.get(parsed);
            match range_end {
                Some(n) => get.header("Range", format!("bytes=0-{n}")),
                None => get,
            }
        }
    };
    for (key, value) in fields {
        request = request.header(key.as_str(), value);
    }
    let mut response = request.send().await.map_err(|e| {
        if e.is_timeout() { "plugin_timeout" }
        else if e.is_connect() { "plugin_connect" }
        else { failed }
    })?;
    let status = response.status();
    if status.is_redirection() && !manual {
        return Err("plugin_redirect".into());
    }
    let mut headers = std::collections::BTreeMap::new();
    for name in ["content-type", "content-range", "content-length", "accept-ranges"] {
        if let Some(value) = response.headers().get(name).and_then(|v| v.to_str().ok()) {
            if value.len() <= 512 {
                headers.insert(name, value.to_owned());
            }
        }
    }
    if manual && status.is_redirection() {
        if let Some(next) = response.headers().get("location").and_then(|v| v.to_str().ok())
            .and_then(|v| response.url().join(v).ok()) {
            if allow_redirect(false, status.as_u16(), 1, response.url(), &next) {
                headers.insert("location", next.to_string());
            }
        }
    }
    let mut bytes = Vec::new();
    let mut truncated = false;
    while let Some(chunk) = response.chunk().await.map_err(|e| if e.is_timeout() { "plugin_timeout" } else { "plugin_read" })? {
        let previous = bytes.len();
        let take = (limit - previous).min(chunk.len());
        bytes.extend_from_slice(&chunk[..take]);
        if let Some(end) = stop_at.as_ref().and_then(|m| marker_end(&bytes, previous, m.as_bytes())) {
            if end < bytes.len() || take < chunk.len() {
                bytes.truncate(end);
                truncated = true;
                break;
            }
            // Si el marcador coincide con el fin de bloque, comprobar si hay más datos.
            if response.chunk().await.map_err(|_| "plugin_read")?.is_some() { truncated = true; }
            break;
        }
        if take < chunk.len() {
            if max_bytes.is_none() { return Err("plugin_size".into()); }
            truncated = true;
            break;
        }
    }
    let (body, binary) = match String::from_utf8(bytes) {
        Ok(text) => (text, false),
        Err(e) => (e.into_bytes().into_iter().map(char::from).collect::<String>(), true),
    };
    Ok(serde_json::json!({ "url": response.url().as_str(), "status": status.as_u16(), "headers": headers, "truncated": truncated, "body": body, "binary": binary }))
}

#[cfg(test)]
mod tests {
    #[test]
    fn marker_across_chunks() {
        assert_eq!(super::marker_end(b"abc</HeAd>tail", 6, b"</head>"), Some(10));
        assert_eq!(super::marker_end(b"abc", 0, b"abcd"), None);
        assert_eq!(super::marker_end(b"prefix", 3, b"x"), Some(6));
    }

    #[test]
    fn solo_cabeceras_publicas() {
        assert!(super::allowed_header("Referer", "https://medio.test/"));
        assert!(super::allowed_header("Accept-Language", "es-MX,es;q=0.9"));
        assert!(super::allowed_header("User-Agent", "Demo/1.0 (Video)"));
        for name in ["Cookie", "Host", "Authorization", "Range", "Content-Type"] {
            assert!(!super::allowed_header(name, "demo"));
        }
        for value in ["https://medio.test/a", "https://medio.test/?q=x", "https://127.0.0.1/",
                      "https://a.local/", "https://medio.test:444/", "https://a@medio.test/"] {
            assert!(!super::allowed_header("Referer", value));
        }
        assert!(!super::allowed_header("User-Agent", "Demo\r\nX: y"));
    }

    #[test]
    fn formulario_sin_reenvio() {
        let a = super::reqwest::Url::parse("https://medio.test/form").unwrap();
        let b = a.join("/video").unwrap();
        for status in [301, 302, 303] {
            assert!(super::allow_redirect(true, status, 1, &a, &b));
        }
        for status in [307, 308] {
            assert!(!super::allow_redirect(true, status, 1, &a, &b));
            assert!(super::allow_redirect(false, status, 1, &a, &b));
        }
        assert!(!super::allow_redirect(true, 303, 4, &a, &b));
        for other in ["https://otro.test/a", "http://medio.test/a", "https://medio.test:444/a"] {
            assert!(!super::allow_redirect(true, 303, 1, &a, &a.join(other).unwrap()));
        }
    }

    #[test]
    fn red_publica() {
        for ip in ["::1", "::ffff:127.0.0.1", "fc00::1", "fe80::1", "2001:db8::1", "2002::1",
                   "127.0.0.1", "100.64.0.1", "169.254.169.254", "10.0.0.1", "192.168.0.1", "224.0.0.1"] {
            assert!(!super::public(ip.parse().unwrap()));
        }
        assert!(super::public("93.184.216.34".parse().unwrap()));
    }
}
