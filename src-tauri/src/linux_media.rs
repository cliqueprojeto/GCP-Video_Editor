// GStreamer can seek HTTP byte ranges on local files even when its WebKit
// backend cannot open an asset:// URI. Each URL grants access to one file.
use axum::{
    body::Body,
    extract::{Path, State},
    http::{header, Request, StatusCode},
    response::{IntoResponse, Response},
    routing::get,
    Router,
};
use std::{
    collections::HashMap,
    path::PathBuf,
    sync::{Arc, RwLock},
};
use tokio::{net::TcpListener, sync::OnceCell};
use tower::ServiceExt;
use tower_http::services::ServeFile;
use uuid::Uuid;

type Files = Arc<RwLock<HashMap<Uuid, PathBuf>>>;
struct Server {
    port: u16,
    files: Files,
}
static SERVER: OnceCell<Server> = OnceCell::const_new();

async fn serve(
    State(files): State<Files>,
    Path(id): Path<Uuid>,
    request: Request<Body>,
) -> Response {
    let Some(path) = files.read().ok().and_then(|map| map.get(&id).cloned()) else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let Ok(response) = ServeFile::new(path).oneshot(request).await;
    let mut response = response.into_response();
    response
        .headers_mut()
        .insert(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*".parse().unwrap());
    response
        .headers_mut()
        .insert(header::X_CONTENT_TYPE_OPTIONS, "nosniff".parse().unwrap());
    response
}

#[tauri::command]
pub async fn linux_media_url(app: tauri::AppHandle, path: PathBuf) -> Result<String, String> {
    use tauri::Manager;
    let path = path.canonicalize().map_err(|e| e.to_string())?;
    let in_cache = app
        .path()
        .app_local_data_dir()
        .is_ok_and(|dir| path.starts_with(dir));
    if !path.is_file() || !(in_cache || app.asset_protocol_scope().is_allowed(&path)) {
        return Err("Arquivo de mídia inacessível".into());
    }
    let server = SERVER
        .get_or_try_init(|| async {
            let listener = TcpListener::bind(("127.0.0.1", 0)).await?;
            let port = listener.local_addr()?.port();
            let files = Files::default();
            let router = Router::new()
                .route("/{id}", get(serve))
                .with_state(files.clone());
            tauri::async_runtime::spawn(async move {
                let _ = axum::serve(listener, router).await;
            });
            Ok::<_, std::io::Error>(Server { port, files })
        })
        .await
        .map_err(|e| e.to_string())?;
    let mut files = server.files.write().map_err(|e| e.to_string())?;
    let id = files
        .iter()
        .find(|(_, existing)| **existing == path)
        .map(|(id, _)| *id)
        .unwrap_or_else(|| {
            let id = Uuid::new_v4();
            files.insert(id, path);
            id
        });
    Ok(format!("http://127.0.0.1:{}/{id}", server.port))
}
