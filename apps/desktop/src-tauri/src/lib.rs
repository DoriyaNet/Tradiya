use tauri::Manager;
use tauri_plugin_notification::NotificationExt;

const MAX_SKIN_FILE_BYTES: u64 = 20 * 1024 * 1024;
const MAX_SKIN_TOTAL_BYTES: u64 = 100 * 1024 * 1024;
const BASE64_TABLE: &[u8; 64] =
    b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

#[derive(serde::Serialize, serde::Deserialize)]
struct SkinDiskFile {
    path: String,
    base64: String,
}

fn base64_encode(input: &[u8]) -> String {
    if input.is_empty() {
        return String::new();
    }
    let mut out = String::with_capacity(((input.len() + 2) / 3) * 4);
    for chunk in input.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = if chunk.len() > 1 { chunk[1] as u32 } else { 0 };
        let b2 = if chunk.len() > 2 { chunk[2] as u32 } else { 0 };
        let n = (b0 << 16) | (b1 << 8) | b2;

        out.push(BASE64_TABLE[((n >> 18) & 0x3F) as usize] as char);
        out.push(BASE64_TABLE[((n >> 12) & 0x3F) as usize] as char);
        if chunk.len() > 1 {
            out.push(BASE64_TABLE[((n >> 6) & 0x3F) as usize] as char);
        } else {
            out.push('=');
        }
        if chunk.len() > 2 {
            out.push(BASE64_TABLE[(n & 0x3F) as usize] as char);
        } else {
            out.push('=');
        }
    }
    out
}

fn base64_decode_char(b: u8) -> Result<u8, String> {
    match b {
        b'A'..=b'Z' => Ok(b - b'A'),
        b'a'..=b'z' => Ok(b - b'a' + 26),
        b'0'..=b'9' => Ok(b - b'0' + 52),
        b'+' => Ok(62),
        b'/' => Ok(63),
        _ => Err(format!("Invalid base64 character: 0x{b:02X}")),
    }
}

fn base64_decode(input: &str) -> Result<Vec<u8>, String> {
    let cleaned: Vec<u8> = input
        .bytes()
        .filter(|b| !b.is_ascii_whitespace())
        .collect();
    if cleaned.is_empty() {
        return Ok(Vec::new());
    }
    if cleaned.len() % 4 != 0 {
        return Err("Invalid base64 length".to_string());
    }

    let mut out = Vec::with_capacity((cleaned.len() / 4) * 3);
    let last_chunk_start = cleaned.len() - 4;
    for (idx, chunk) in cleaned.chunks_exact(4).enumerate() {
        let is_last = idx * 4 == last_chunk_start;
        let has_pad = chunk.iter().any(|&b| b == b'=');
        if has_pad && !is_last {
            return Err("Invalid base64 padding position".to_string());
        }
        if chunk[0] == b'=' || chunk[1] == b'=' {
            return Err("Invalid base64 padding".to_string());
        }
        let v0 = base64_decode_char(chunk[0])?;
        let v1 = base64_decode_char(chunk[1])?;
        match (chunk[2], chunk[3]) {
            (b'=', b'=') => {
                out.push((v0 << 2) | (v1 >> 4));
            }
            (_, b'=') => {
                let v2 = base64_decode_char(chunk[2])?;
                out.push((v0 << 2) | (v1 >> 4));
                out.push((v1 << 4) | (v2 >> 2));
            }
            (b'=', _) => {
                return Err("Invalid base64 padding".to_string());
            }
            (c2, c3) => {
                let v2 = base64_decode_char(c2)?;
                let v3 = base64_decode_char(c3)?;
                out.push((v0 << 2) | (v1 >> 4));
                out.push((v1 << 4) | (v2 >> 2));
                out.push((v2 << 6) | v3);
            }
        }
    }
    Ok(out)
}

fn skins_root_dir(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Failed to resolve app data dir: {e}"))?
        .join("Skins");
    std::fs::create_dir_all(&dir)
        .map_err(|e| format!("Failed to create Skins directory: {e}"))?;
    Ok(dir)
}

fn validate_folder_name(name: &str) -> Result<String, String> {
    if name.trim().is_empty() {
        return Err("Folder name must not be empty".to_string());
    }
    if name == "." || name == ".." {
        return Err("Invalid folder name".to_string());
    }
    if name
        .chars()
        .any(|c| matches!(c, '/' | '\\' | ':') || c.is_control())
    {
        return Err("Folder name contains invalid characters".to_string());
    }
    let mut components = std::path::Path::new(name).components();
    match (components.next(), components.next()) {
        (Some(std::path::Component::Normal(_)), None) => Ok(name.to_string()),
        _ => Err("Invalid folder name".to_string()),
    }
}

fn validate_relative_path(path: &str) -> Result<std::path::PathBuf, String> {
    if path.is_empty() {
        return Err("Relative path must not be empty".to_string());
    }
    if path.starts_with('/') || path.starts_with('\\') {
        return Err("Absolute paths are not allowed".to_string());
    }
    if path.contains(':') {
        return Err("Drive prefixes and colons are not allowed in relative paths".to_string());
    }
    if path.chars().any(char::is_control) {
        return Err("Relative path contains control characters".to_string());
    }

    let mut clean = std::path::PathBuf::new();
    for segment in path.split(['/', '\\']) {
        if segment.is_empty() {
            return Err("Relative path contains empty segment".to_string());
        }
        if segment == "." || segment == ".." {
            return Err("Relative path traversal is not allowed".to_string());
        }
        clean.push(segment);
    }

    if clean.as_os_str().is_empty() {
        return Err("Relative path must not be empty".to_string());
    }
    if clean
        .components()
        .any(|c| !matches!(c, std::path::Component::Normal(_)))
    {
        return Err("Relative path contains invalid components".to_string());
    }
    Ok(clean)
}

fn collect_skin_files(
    dir: &std::path::Path,
    rel_prefix: &str,
    total_bytes: &mut u64,
    out: &mut Vec<SkinDiskFile>,
) -> Result<(), String> {
    for entry_res in std::fs::read_dir(dir).map_err(|e| format!("Failed to read directory: {e}"))? {
        let entry = entry_res.map_err(|e| format!("Failed to read directory entry: {e}"))?;
        let name = entry.file_name().to_string_lossy().into_owned();
        if name.starts_with('.') {
            continue;
        }
        let file_type = entry
            .file_type()
            .map_err(|e| format!("Failed to inspect entry '{name}': {e}"))?;
        let rel_path = if rel_prefix.is_empty() {
            name.clone()
        } else {
            format!("{rel_prefix}/{name}")
        };
        let entry_path = entry.path();
        if file_type.is_dir() {
            collect_skin_files(&entry_path, &rel_path, total_bytes, out)?;
        } else if file_type.is_file() {
            let meta = entry
                .metadata()
                .map_err(|e| format!("Failed to stat '{rel_path}': {e}"))?;
            let file_len = meta.len();
            if file_len > MAX_SKIN_FILE_BYTES {
                return Err(format!("Skin file exceeds 20 MB limit: {rel_path}"));
            }
            let next_total = total_bytes
                .checked_add(file_len)
                .ok_or_else(|| "Skin folder size overflow".to_string())?;
            if next_total > MAX_SKIN_TOTAL_BYTES {
                return Err("Skin folder exceeds 100 MB total limit".to_string());
            }
            let bytes = std::fs::read(&entry_path)
                .map_err(|e| format!("Failed to read '{rel_path}': {e}"))?;
            let actual_len = bytes.len() as u64;
            if actual_len > MAX_SKIN_FILE_BYTES {
                return Err(format!("Skin file exceeds 20 MB limit: {rel_path}"));
            }
            *total_bytes = total_bytes
                .checked_add(actual_len)
                .ok_or_else(|| "Skin folder size overflow".to_string())?;
            if *total_bytes > MAX_SKIN_TOTAL_BYTES {
                return Err("Skin folder exceeds 100 MB total limit".to_string());
            }
            out.push(SkinDiskFile {
                path: rel_path,
                base64: base64_encode(&bytes),
            });
        }
    }
    Ok(())
}

#[derive(serde::Serialize)]
struct HttpProxyResponse {
    status: u16,
    body: String,
}

#[tauri::command]
async fn proxy_http_request(
    method: String,
    url: String,
    proxy_url: Option<String>,
    headers: Option<std::collections::HashMap<String, String>>,
    body: Option<String>,
) -> Result<HttpProxyResponse, String> {
    let parsed_method =
        reqwest::Method::from_bytes(method.trim().to_uppercase().as_bytes())
            .map_err(|e| format!("Invalid HTTP method: {e}"))?;

    let mut builder = reqwest::Client::builder();
    if let Some(proxy) = proxy_url.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        let reqwest_proxy = reqwest::Proxy::all(proxy).map_err(|e| e.to_string())?;
        builder = builder.proxy(reqwest_proxy);
    }

    let client = builder.build().map_err(|e| e.to_string())?;
    let mut request = client.request(parsed_method, &url);
    if let Some(hdrs) = headers {
        for (k, v) in hdrs {
            if !k.trim().is_empty() {
                request = request.header(&k, &v);
            }
        }
    }
    if let Some(b) = body {
        request = request.body(b);
    }

    let response = request.send().await.map_err(|e| e.to_string())?;
    let status = response.status().as_u16();
    let text = response.text().await.map_err(|e| e.to_string())?;
    Ok(HttpProxyResponse { status, body: text })
}

#[tauri::command]
async fn proxy_http_get(
    url: String,
    proxy_url: Option<String>,
    headers: Option<std::collections::HashMap<String, String>>,
) -> Result<String, String> {
    let mut builder = reqwest::Client::builder();
    if let Some(proxy) = proxy_url.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        let reqwest_proxy = reqwest::Proxy::all(proxy).map_err(|e| e.to_string())?;
        builder = builder.proxy(reqwest_proxy);
    }

    let client = builder.build().map_err(|e| e.to_string())?;
    let mut request = client.get(&url);
    if let Some(hdrs) = headers {
        for (k, v) in hdrs {
            if !k.trim().is_empty() {
                request = request.header(&k, &v);
            }
        }
    }
    let response = request.send().await.map_err(|e| e.to_string())?;
    let response = response.error_for_status().map_err(|e| e.to_string())?;
    response.text().await.map_err(|e| e.to_string())
}

#[tauri::command]
fn send_native_notification(
    app: tauri::AppHandle,
    title: String,
    body: String,
) -> Result<(), String> {
    app.notification()
        .builder()
        .title(title)
        .body(body)
        .show()
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn window_minimize(window: tauri::Window) -> Result<(), String> {
    window.minimize().map_err(|e| e.to_string())
}

#[tauri::command]
fn window_toggle_maximize(window: tauri::Window) -> Result<bool, String> {
    let maximized = window.is_maximized().map_err(|e| e.to_string())?;
    if maximized {
        window.unmaximize().map_err(|e| e.to_string())?;
        Ok(false)
    } else {
        window.maximize().map_err(|e| e.to_string())?;
        Ok(true)
    }
}

#[tauri::command]
fn window_is_maximized(window: tauri::Window) -> Result<bool, String> {
    window.is_maximized().map_err(|e| e.to_string())
}

#[tauri::command]
fn window_close(window: tauri::Window) -> Result<(), String> {
    window.close().map_err(|e| e.to_string())
}

#[tauri::command]
fn skins_get_dir(app: tauri::AppHandle) -> Result<String, String> {
    let dir = skins_root_dir(&app)?;
    Ok(dir.to_string_lossy().into_owned())
}

#[tauri::command]
fn skins_list_folders(app: tauri::AppHandle) -> Result<Vec<String>, String> {
    let root = skins_root_dir(&app)?;
    let mut folders = Vec::new();
    for entry_res in
        std::fs::read_dir(&root).map_err(|e| format!("Failed to list Skins directory: {e}"))?
    {
        let entry = entry_res.map_err(|e| format!("Failed to read Skins entry: {e}"))?;
        let name = entry.file_name().to_string_lossy().into_owned();
        if name.starts_with('.') {
            continue;
        }
        let file_type = entry
            .file_type()
            .map_err(|e| format!("Failed to inspect Skins entry '{name}': {e}"))?;
        if file_type.is_dir() {
            folders.push(name);
        }
    }
    folders.sort();
    Ok(folders)
}

#[tauri::command]
fn skins_read_folder(
    app: tauri::AppHandle,
    folder_name: String,
) -> Result<Vec<SkinDiskFile>, String> {
    let valid_folder = validate_folder_name(&folder_name)?;
    let folder_dir = skins_root_dir(&app)?.join(&valid_folder);
    let meta = std::fs::symlink_metadata(&folder_dir)
        .map_err(|e| format!("Skin folder not found '{valid_folder}': {e}"))?;
    if !meta.file_type().is_dir() {
        return Err(format!("Skin target is not a directory: {valid_folder}"));
    }

    let mut files = Vec::new();
    let mut total_bytes = 0u64;
    collect_skin_files(&folder_dir, "", &mut total_bytes, &mut files)?;
    files.sort_by(|a, b| a.path.cmp(&b.path));
    Ok(files)
}

#[tauri::command]
fn skins_write_folder(
    app: tauri::AppHandle,
    folder_name: String,
    files: Vec<SkinDiskFile>,
) -> Result<String, String> {
    let valid_folder = validate_folder_name(&folder_name)?;
    let mut prepared = Vec::with_capacity(files.len());
    let mut total_bytes = 0u64;
    for file in files {
        let rel_path = validate_relative_path(&file.path)?;
        let bytes = base64_decode(&file.base64)
            .map_err(|e| format!("Invalid base64 for '{}': {e}", file.path))?;
        let file_len = bytes.len() as u64;
        if file_len > MAX_SKIN_FILE_BYTES {
            return Err(format!("Skin file exceeds 20 MB limit: {}", file.path));
        }
        total_bytes = total_bytes
            .checked_add(file_len)
            .ok_or_else(|| "Skin folder size overflow".to_string())?;
        if total_bytes > MAX_SKIN_TOTAL_BYTES {
            return Err("Skin folder exceeds 100 MB total limit".to_string());
        }
        prepared.push((rel_path, bytes));
    }

    let folder_dir = skins_root_dir(&app)?.join(&valid_folder);
    std::fs::create_dir_all(&folder_dir)
        .map_err(|e| format!("Failed to create skin folder '{valid_folder}': {e}"))?;
    for (rel_path, bytes) in prepared {
        let target = folder_dir.join(&rel_path);
        if let Some(parent) = target.parent() {
            std::fs::create_dir_all(parent)
                .map_err(|e| format!("Failed to create parent directory: {e}"))?;
        }
        std::fs::write(&target, &bytes)
            .map_err(|e| format!("Failed to write skin file '{}': {e}", rel_path.display()))?;
    }
    Ok(folder_dir.to_string_lossy().into_owned())
}

#[tauri::command]
fn skins_delete_folder(app: tauri::AppHandle, folder_name: String) -> Result<(), String> {
    let valid_folder = validate_folder_name(&folder_name)?;
    let folder_dir = skins_root_dir(&app)?.join(&valid_folder);
    match std::fs::symlink_metadata(&folder_dir) {
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(format!("Failed to inspect skin folder '{valid_folder}': {e}")),
        Ok(meta) if meta.file_type().is_dir() => std::fs::remove_dir_all(&folder_dir)
            .map_err(|e| format!("Failed to delete skin folder '{valid_folder}': {e}")),
        Ok(_) => Err(format!("Skin target is not a directory: {valid_folder}")),
    }
}

#[tauri::command]
fn skins_open_dir(app: tauri::AppHandle, folder_name: Option<String>) -> Result<(), String> {
    let root = skins_root_dir(&app)?;
    let target = match folder_name {
        Some(name) => {
            let valid_folder = validate_folder_name(&name)?;
            let dir = root.join(&valid_folder);
            let meta = std::fs::symlink_metadata(&dir)
                .map_err(|e| format!("Skin folder not found '{valid_folder}': {e}"))?;
            if !meta.file_type().is_dir() {
                return Err(format!("Skin target is not a directory: {valid_folder}"));
            }
            dir
        }
        None => root,
    };

    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("explorer")
            .arg(&target)
            .spawn()
            .map_err(|e| format!("Failed to open directory: {e}"))?;
        Ok(())
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(&target)
            .spawn()
            .map_err(|e| format!("Failed to open directory: {e}"))?;
        Ok(())
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        std::process::Command::new("xdg-open")
            .arg(&target)
            .spawn()
            .map_err(|e| format!("Failed to open directory: {e}"))?;
        Ok(())
    }
    #[cfg(not(any(target_os = "windows", unix)))]
    {
        let _ = target;
        Err("Opening directories is not supported on this platform".to_string())
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_notification::init())
        .invoke_handler(tauri::generate_handler![
            proxy_http_get,
            proxy_http_request,
            send_native_notification,
            window_minimize,
            window_toggle_maximize,
            window_is_maximized,
            window_close,
            skins_get_dir,
            skins_list_folders,
            skins_read_folder,
            skins_write_folder,
            skins_delete_folder,
            skins_open_dir
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
