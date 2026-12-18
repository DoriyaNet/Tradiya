use tauri_plugin_notification::NotificationExt;

#[tauri::command]
async fn proxy_http_get(url: String, proxy_url: Option<String>) -> Result<String, String> {
    let mut builder = reqwest::Client::builder();
    if let Some(proxy) = proxy_url.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        let reqwest_proxy = reqwest::Proxy::all(proxy).map_err(|e| e.to_string())?;
        builder = builder.proxy(reqwest_proxy);
    }

    let client = builder.build().map_err(|e| e.to_string())?;
    let response = client.get(&url).send().await.map_err(|e| e.to_string())?;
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

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_notification::init())
        .invoke_handler(tauri::generate_handler![
            proxy_http_get,
            send_native_notification
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
