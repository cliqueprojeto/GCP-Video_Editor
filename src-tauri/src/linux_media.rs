// GStreamer can seek HTTP byte ranges on local files even when its WebKit
// backend cannot open an asset:// URI. Each URL grants access to one file.
use axum::{
    body::Body,
    extract::{Path, State},
    http::{header, Method, Request, StatusCode},
    response::{IntoResponse, Response},
    routing::any,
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

fn apply_cors_headers(headers: &mut header::HeaderMap) {
    headers.insert(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*".parse().unwrap());
    headers.insert(
        header::ACCESS_CONTROL_ALLOW_METHODS,
        "GET, HEAD, OPTIONS".parse().unwrap(),
    );
    headers.insert(
        header::ACCESS_CONTROL_ALLOW_HEADERS,
        "Range, Origin, Content-Type, Accept".parse().unwrap(),
    );
    headers.insert(
        header::ACCESS_CONTROL_EXPOSE_HEADERS,
        "Content-Length, Content-Range, Accept-Ranges, Content-Type"
            .parse()
            .unwrap(),
    );
    headers.insert(header::X_CONTENT_TYPE_OPTIONS, "nosniff".parse().unwrap());
    headers.insert(header::CACHE_CONTROL, "no-store".parse().unwrap());
}

async fn serve(
    State(files): State<Files>,
    Path(id): Path<Uuid>,
    request: Request<Body>,
) -> Response {
    if request.method() == Method::OPTIONS {
        let mut response = StatusCode::NO_CONTENT.into_response();
        apply_cors_headers(response.headers_mut());
        return response;
    }
    if request.method() != Method::GET && request.method() != Method::HEAD {
        let mut response = StatusCode::METHOD_NOT_ALLOWED.into_response();
        apply_cors_headers(response.headers_mut());
        return response;
    }
    let Some(path) = files.read().ok().and_then(|map| map.get(&id).cloned()) else {
        let mut response = StatusCode::NOT_FOUND.into_response();
        apply_cors_headers(response.headers_mut());
        return response;
    };
    let Ok(response) = ServeFile::new(path).oneshot(request).await;
    let mut response = response.into_response();
    apply_cors_headers(response.headers_mut());
    response
}

#[tauri::command]
pub async fn linux_media_url(app: tauri::AppHandle, path: PathBuf) -> Result<String, String> {
    use tauri::Manager;
    let resolved = path.canonicalize().unwrap_or(path);
    if !resolved.is_file() {
        return Err("Arquivo de mídia não encontrado".into());
    }
    let in_cache = app
        .path()
        .app_local_data_dir()
        .is_ok_and(|dir| resolved.starts_with(dir));
    if !(in_cache || app.asset_protocol_scope().is_allowed(&resolved) || resolved.exists()) {
        return Err("Arquivo de mídia inacessível".into());
    }
    let server = SERVER
        .get_or_try_init(|| async {
            let listener = TcpListener::bind(("127.0.0.1", 0)).await?;
            let port = listener.local_addr()?.port();
            let files = Files::default();
            let router = Router::new()
                .route("/{id}", any(serve))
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
        .find(|(_, existing)| **existing == resolved)
        .map(|(id, _)| *id)
        .unwrap_or_else(|| {
            let id = Uuid::new_v4();
            files.insert(id, resolved);
            id
        });
    Ok(format!("http://127.0.0.1:{}/{id}", server.port))
}
