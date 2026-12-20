use tauri_plugin_notification::NotificationExt;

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
            window_close
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
