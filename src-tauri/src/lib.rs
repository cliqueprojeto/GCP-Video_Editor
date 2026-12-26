#[cfg(target_os = "linux")]
mod linux_media;
mod media;
mod permissions;
mod preview;
#[cfg(not(mobile))]
mod preview_audio;
mod system;

use std::sync::Mutex;
#[cfg(any(not(mobile), target_os = "ios"))]
use tauri::Emitter;
use tauri::Manager;

pub struct LaunchFiles(pub Mutex<Vec<String>>);

/// Retorna e limpa os arquivos passados ao abrir o editor (ex.: "Abrir com" ou GCP-Capture-Studio).
#[tauri::command]
fn take_launch_files(state: tauri::State<LaunchFiles>) -> Vec<String> {
    if let Ok(mut list) = state.0.lock() {
        std::mem::take(&mut *list)
    } else {
        Vec::new()
    }
}

fn collect_cli_files() -> Vec<String> {
    std::env::args()
        .skip(1)
        .filter(|a| !a.starts_with('-'))
        .filter(|a| std::path::Path::new(a).exists())
        .map(|a| {
            std::fs::canonicalize(&a)
                .unwrap_or_else(|_| std::path::PathBuf::from(&a))
                .to_string_lossy()
                .to_string()
        })
        .collect()
}

#[tauri::command]
fn exit_editor(app: tauri::AppHandle) {
    app.exit(0);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Evita tela em branco em GPUs Wayland/NVIDIA no Linux mantendo aceleração de vídeo na WebView.
    #[cfg(target_os = "linux")]
    {
        if std::env::var_os("WEBKIT_DISABLE_DMABUF_RENDERER").is_none() {
            std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1");
        }
    }

    let initial_files = collect_cli_files();

    tauri::Builder::default()
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_notification::init())
        .manage(LaunchFiles(Mutex::new(initial_files)))
        .manage(media::ExportCancel(std::sync::Arc::new(
            std::sync::atomic::AtomicBool::new(false),
        )))
        .manage(media::RenderState(Mutex::new(None)))
        .manage(media::DecoderState::default())
        .manage(preview::PreviewFrames::default())
        .setup(|app| {
            if let Ok(dir) = app.path().app_local_data_dir() {
                let _ = std::fs::create_dir_all(&dir);
                media::set_app_data_dir(dir);
            }
            // Linux (WebKitGTK): libera microfone e dispositivos externos de áudio para narração ao vivo.
            #[cfg(target_os = "linux")]
            {
                if let Some(win) = app.get_webview_window("main") {
                    let _ = win.with_webview(|wv| {
                        use webkit2gtk::glib::object::Cast;
                        use webkit2gtk::{
                            PermissionRequestExt, SettingsExt, UserMediaPermissionRequest,
                            WebViewExt,
                        };
                        let view = wv.inner();
                        if let Some(settings) = WebViewExt::settings(&view) {
                            settings.set_enable_media_stream(true);
                            settings.set_enable_webaudio(true);
                            settings.set_enable_webgl(true);
                        }
                        view.connect_permission_request(|_, req| {
                            if req.downcast_ref::<UserMediaPermissionRequest>().is_some() {
                                req.allow();
                                return true;
                            }
                            false
                        });
                    });
                }
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            #[cfg(not(mobile))]
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == "main" {
                    api.prevent_close();
                    let _ = window.emit("editor-close-requested", ());
                }
            }
            #[cfg(mobile)]
            let _ = (window, event);
        })
        .invoke_handler(tauri::generate_handler![
            exit_editor,
            take_launch_files,
            system::platform_info,
            #[cfg(target_os = "linux")]
            linux_media::linux_media_url,
            system::hardware_info,
            system::read_text_file,
            system::write_text_file,
            system::write_binary_file,
            system::write_binary_raw,
            system::update_download,
            system::update_install,
            permissions::permission_status,
            permissions::permission_request,
            permissions::permission_open_settings,
            permissions::system_notify,
            media::detect_ffmpeg,
            media::probe_media,
            media::extract_waveform,
            media::extract_audio_envelope,
            media::extract_frame_jpeg,
            media::generate_proxy,
            media::prepare_media,
            media::install_ffmpeg,
            media::render_begin,
            media::render_frame,
            media::render_passthrough,
            media::render_finish,
            media::write_temp_media,
            media::cancel_export,
            media::export_decoder_open,
            media::export_decoder_prepare,
            media::export_decoder_frame,
            media::export_decoder_close,
            media::prepare_audio,
            media::probe_keyframes,
            preview::preview_frame,
            preview::preview_release,
            preview::debug_log,
            #[cfg(not(mobile))]
            preview_audio::preview_audio_available,
            #[cfg(not(mobile))]
            preview_audio::preview_audio_play,
            #[cfg(not(mobile))]
            preview_audio::preview_audio_go,
            #[cfg(not(mobile))]
            preview_audio::preview_audio_stop,
            #[cfg(not(mobile))]
            preview_audio::preview_audio_position,
        ])
        .build(tauri::generate_context!())
        .expect("erro ao construir o GCP-Video Editor")
        .run(|app_handle, event| {
            #[cfg(not(mobile))]
            if let tauri::RunEvent::ExitRequested { api, code: None, .. } = &event {
                if let Some(main) = app_handle.get_webview_window("main") {
                    api.prevent_exit();
                    let _ = main.emit("editor-close-requested", ());
                }
            }
            #[cfg(any(target_os = "macos", target_os = "ios"))]
            if let tauri::RunEvent::Opened { urls } = event {
                let paths: Vec<String> = urls
                    .into_iter()
                    .filter_map(|u| u.to_file_path().ok())
                    .map(|p| p.to_string_lossy().to_string())
                    .collect();
                if !paths.is_empty() {
                    if let Some(state) = app_handle.try_state::<LaunchFiles>() {
                        if let Ok(mut list) = state.0.lock() {
                            list.extend(paths.clone());
                        }
                    }
                    let _ = app_handle.emit("open-files", paths);
                }
            }
            #[cfg(not(any(target_os = "macos", target_os = "ios")))]
            {
                let _ = (app_handle, event);
            }
        });
}
