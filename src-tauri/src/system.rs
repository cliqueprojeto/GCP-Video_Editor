use serde::Serialize;
use sha2::{Digest, Sha256};
use std::io::Write;
use std::path::PathBuf;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};

type R<T> = Result<T, String>;

#[derive(Serialize)]
pub struct PlatformInfo {
    pub os: String,
    pub arch: String,
    pub package: String,
    pub version: String,
}

#[derive(Serialize)]
pub struct HardwareInfo {
    pub cpu_threads: usize,
    pub gpu_encoders: Vec<String>,
    pub recommended_encoder: String,
    pub ffmpeg_available: bool,
    pub ffprobe_available: bool,
}

#[tauri::command]
pub fn platform_info() -> PlatformInfo {
    PlatformInfo {
        os: std::env::consts::OS.to_string(),
        arch: std::env::consts::ARCH.to_string(),
        package: detect_linux_package(),
        version: env!("CARGO_PKG_VERSION").to_string(),
    }
}

#[tauri::command]
pub fn hardware_info() -> HardwareInfo {
    let cpu_threads = std::thread::available_parallelism()
        .map(|n| n.get())
        .unwrap_or(4);
    let (ffmpeg_available, gpu_encoders) = crate::media::detect_gpu_encoders();
    let ffprobe_available = crate::media::has_binary("ffprobe");
    let recommended_encoder = gpu_encoders
        .first()
        .cloned()
        .unwrap_or_else(|| "libx264".to_string());
    HardwareInfo {
        cpu_threads,
        gpu_encoders,
        recommended_encoder,
        ffmpeg_available,
        ffprobe_available,
    }
}

fn detect_linux_package() -> String {
    if std::env::consts::OS != "linux" {
        return std::env::consts::OS.to_string();
    }
    let exe = std::env::current_exe()
        .ok()
        .map(|p| p.to_string_lossy().to_string())
        .unwrap_or_default();
    let ok = |bin: &str, args: &[&str]| {
        std::process::Command::new(bin)
            .args(args)
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .status()
            .map(|s| s.success())
            .unwrap_or(false)
    };
    if !exe.is_empty() && ok("pacman", &["-Qo", &exe]) {
        "arch".into()
    } else if !exe.is_empty() && ok("dpkg", &["-S", &exe]) {
        "deb".into()
    } else if !exe.is_empty() && ok("rpm", &["-qf", &exe]) {
        "rpm".into()
    } else if ok("pacman", &["--version"]) {
        "arch".into()
    } else if ok("dpkg", &["--version"]) {
        "deb".into()
    } else if ok("rpm", &["--version"]) {
        "rpm".into()
    } else {
        "tar".into()
    }
}

#[tauri::command]
pub fn read_text_file(path: String) -> R<String> {
    std::fs::read_to_string(&path).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn write_text_file(path: String, content: String) -> R<()> {
    if let Some(parent) = std::path::Path::new(&path).parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    std::fs::write(&path, content).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn write_binary_file(path: String, data_base64: String) -> R<()> {
    use base64::Engine;
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(data_base64)
        .map_err(|e| e.to_string())?;
    if let Some(parent) = std::path::Path::new(&path).parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    std::fs::write(&path, bytes).map_err(|e| e.to_string())
}

// ------------------------------------------------------------ atualizações

#[derive(Clone, Serialize)]
struct Progress {
    received: u64,
    total: u64,
}

/// Baixa o instalador da release, confere o SHA-256 publicado e devolve o caminho local.
#[tauri::command]
pub async fn update_download(
    app: AppHandle,
    url: String,
    sha256_url: String,
    file_name: String,
) -> R<String> {
    use tauri_plugin_http::reqwest;
    let client = reqwest::Client::builder()
        .user_agent("GCP-Video-Editor-Updater")
        .build()
        .map_err(|e| e.to_string())?;

    let expected = client
        .get(&sha256_url)
        .send()
        .await
        .map_err(|e| e.to_string())?
        .error_for_status()
        .map_err(|e| e.to_string())?
        .text()
        .await
        .map_err(|e| e.to_string())?;
    let expected = expected
        .split_whitespace()
        .next()
        .unwrap_or("")
        .to_lowercase();
    if expected.len() != 64 {
        return Err("checksum SHA-256 inválido".into());
    }

    let mut resp = client
        .get(&url)
        .send()
        .await
        .map_err(|e| e.to_string())?
        .error_for_status()
        .map_err(|e| e.to_string())?;
    let total = resp.content_length().unwrap_or(0);
    let safe_name: String = file_name
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || "._-".contains(*c))
        .collect();
    let dir: PathBuf = std::env::temp_dir().join("gcp-video-editor-update");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let path = dir.join(if safe_name.is_empty() {
        "update.bin".to_string()
    } else {
        safe_name
    });
    let mut file = std::fs::File::create(&path).map_err(|e| e.to_string())?;
    let mut hasher = Sha256::new();
    let mut received: u64 = 0;
    let mut last_emit = Instant::now();
    while let Some(chunk) = resp.chunk().await.map_err(|e| e.to_string())? {
        hasher.update(&chunk);
        file.write_all(&chunk).map_err(|e| e.to_string())?;
        received += chunk.len() as u64;
        if last_emit.elapsed() > Duration::from_millis(120) {
            let _ = app.emit("update-progress", Progress { received, total });
            last_emit = Instant::now();
        }
    }
    file.flush().map_err(|e| e.to_string())?;
    let _ = app.emit("update-progress", Progress { received, total });
    let got = hex::encode(hasher.finalize());
    if got != expected {
        let _ = std::fs::remove_file(&path);
        return Err(format!(
            "SHA-256 não confere (esperado {expected}, obtido {got})"
        ));
    }
    Ok(path.to_string_lossy().to_string())
}

/// Instala o pacote baixado por cima da versão atual, sem desinstalar nem perder projetos.
#[tauri::command]
pub fn update_install(app: AppHandle, path: String, kind: String) -> R<()> {
    use std::process::Command;
    match std::env::consts::OS {
        "windows" => {
            Command::new(&path).spawn().map_err(|e| e.to_string())?;
            app.exit(0);
        }
        "macos" => {
            Command::new("open")
                .arg(&path)
                .spawn()
                .map_err(|e| e.to_string())?;
        }
        _ => {
            let args: Vec<String> = match kind.as_str() {
                "arch" => vec!["pacman".into(), "-U".into(), "--noconfirm".into(), path.clone()],
                "deb" => vec!["apt-get".into(), "install".into(), "-y".into(), path.clone()],
                "rpm" => {
                    if Command::new("dnf").arg("--version").output().is_ok() {
                        vec!["dnf".into(), "install".into(), "-y".into(), path.clone()]
                    } else {
                        vec![
                            "zypper".into(),
                            "--non-interactive".into(),
                            "install".into(),
                            path.clone(),
                        ]
                    }
                }
                _ => vec![],
            };
            let ok = !args.is_empty()
                && Command::new("pkexec")
                    .args(&args)
                    .status()
                    .map(|s| s.success())
                    .unwrap_or(false);
            if ok {
                if let Ok(exe) = std::env::current_exe() {
                    let _ = Command::new(exe).spawn();
                }
                app.exit(0);
            } else {
                Command::new("xdg-open")
                    .arg(&path)
                    .spawn()
                    .map_err(|e| e.to_string())?;
            }
        }
    }
    Ok(())
}
