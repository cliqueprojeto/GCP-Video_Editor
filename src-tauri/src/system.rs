use serde::Serialize;
use sha2::{Digest, Sha256};
use std::io::Write;
use std::path::{Path, PathBuf};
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
    pub total_ram_mb: u64,
    pub gpu_name: String,
    pub gpu_adapters: Vec<String>,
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
pub async fn hardware_info() -> HardwareInfo {
    tauri::async_runtime::spawn_blocking(hardware_info_sync)
        .await
        .unwrap_or_else(|_| hardware_info_sync())
}

fn hardware_info_sync() -> HardwareInfo {
    let cpu_threads = std::thread::available_parallelism()
        .map(|n| n.get())
        .unwrap_or(4);
    let (ffmpeg_available, gpu_encoders) = crate::media::detect_gpu_encoders();
    let ffprobe_available = ffmpeg_available && crate::media::has_ffprobe();
    let recommended_encoder = gpu_encoders
        .iter()
        .find(|e| e.starts_with("h264_"))
        .cloned()
        .unwrap_or_else(|| "libx264".to_string());
    let gpu_adapters = gpu_adapters();
    HardwareInfo {
        cpu_threads,
        gpu_encoders,
        recommended_encoder,
        ffmpeg_available,
        ffprobe_available,
        total_ram_mb: total_ram_mb(),
        gpu_name: gpu_adapters.join(" · "),
        gpu_adapters,
    }
}

fn command_text(bin: &str, args: &[&str]) -> String {
    crate::media::quiet_command(bin)
        .args(args)
        .stderr(std::process::Stdio::null())
        .output()
        .ok()
        .filter(|o| o.status.success())
        .map(|o| String::from_utf8_lossy(&o.stdout).to_string())
        .unwrap_or_default()
}

/// Memória física total (MB) para ajustar automaticamente cache, proxies e qualidade do preview.
fn total_ram_mb() -> u64 {
    match std::env::consts::OS {
        "linux" | "android" => std::fs::read_to_string("/proc/meminfo")
            .ok()
            .and_then(|t| {
                t.lines()
                    .find(|l| l.starts_with("MemTotal:"))
                    .and_then(|l| l.split_whitespace().nth(1))
                    .and_then(|kb| kb.parse::<u64>().ok())
            })
            .map(|kb| kb / 1024)
            .unwrap_or(0),
        "macos" => command_text("sysctl", &["-n", "hw.memsize"])
            .trim()
            .parse::<u64>()
            .map(|b| b / 1024 / 1024)
            .unwrap_or(0),
        "windows" => command_text(
            "powershell",
            &[
                "-NoProfile",
                "-Command",
                "(Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory",
            ],
        )
        .trim()
        .parse::<u64>()
        .map(|b| b / 1024 / 1024)
        .unwrap_or(0),
        _ => 0,
    }
}

fn gpu_vendor(id: &str) -> Option<&'static str> {
    match id.trim().trim_start_matches("0x") {
        "1002" => Some("AMD"),
        "8086" => Some("Intel"),
        "10de" => Some("NVIDIA"),
        _ => None,
    }
}

fn linux_gpu_adapters(pci_root: &Path, lspci: &str) -> Vec<String> {
    let mut names = std::collections::BTreeMap::new();
    for line in lspci.lines() {
        let Some((address, description)) = line.split_once(' ') else {
            continue;
        };
        if description.starts_with("VGA compatible controller")
            || description.starts_with("3D controller")
            || description.starts_with("Display controller")
        {
            if let Some((_, model)) = description.split_once(": ") {
                names.insert(address.to_string(), model.to_string());
            }
        }
    }
    if let Ok(devices) = pci_root.read_dir() {
        for device in devices.flatten() {
            let path = device.path();
            let class = std::fs::read_to_string(path.join("class")).unwrap_or_default();
            if !class.starts_with("0x03") {
                continue;
            }
            let vendor_id = std::fs::read_to_string(path.join("vendor")).unwrap_or_default();
            let device_id = std::fs::read_to_string(path.join("device")).unwrap_or_default();
            if let Some(vendor) = gpu_vendor(&vendor_id) {
                names.entry(device.file_name().to_string_lossy().into_owned())
                    .or_insert_with(|| format!("{} (PCI {}:{})", vendor, vendor_id.trim().trim_start_matches("0x"), device_id.trim().trim_start_matches("0x")));
            }
        }
    }
    names.into_values().collect()
}

fn gpu_adapters() -> Vec<String> {
    let mut names = match std::env::consts::OS {
        "linux" => linux_gpu_adapters(Path::new("/sys/bus/pci/devices"), &command_text("lspci", &["-D", "-nn"])),
        "macos" => command_text("system_profiler", &["SPDisplaysDataType"])
            .lines()
            .filter_map(|line| line.trim().strip_prefix("Chipset Model:").map(str::trim).map(str::to_owned))
            .collect(),
        "windows" => command_text(
            "powershell",
            &[
                "-NoProfile",
                "-Command",
                "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; Get-CimInstance Win32_VideoController | ForEach-Object { $_.Name }",
            ],
        )
        .lines().map(str::trim).filter(|line| !line.is_empty()).map(str::to_owned).collect(),
        _ => Vec::new(),
    };
    if std::env::consts::OS != "linux" {
        names.dedup();
    }
    names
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
    } else {
        "tar".into()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_hybrid_graphics_with_and_without_lspci() {
        let root = std::env::temp_dir().join(format!("gcp-gpu-test-{}", std::process::id()));
        for (slot, vendor, device, class) in [
            ("0000:00:02.0", "8086", "4680", "030000"),
            ("0000:01:00.0", "10de", "2684", "030200"),
            ("0000:02:00.0", "1002", "73bf", "030000"),
            ("0000:03:00.0", "1002", "ab28", "040300"),
        ] {
            let path = root.join(slot);
            std::fs::create_dir_all(&path).unwrap();
            std::fs::write(path.join("vendor"), format!("0x{vendor}\n")).unwrap();
            std::fs::write(path.join("device"), format!("0x{device}\n")).unwrap();
            std::fs::write(path.join("class"), format!("0x{class}\n")).unwrap();
        }
        assert_eq!(linux_gpu_adapters(&root, ""), [
            "Intel (PCI 8086:4680)", "NVIDIA (PCI 10de:2684)", "AMD (PCI 1002:73bf)",
        ]);
        assert_eq!(linux_gpu_adapters(&root, "0000:00:02.0 VGA compatible controller [0300]: Intel UHD Graphics [8086:4680]"), [
            "Intel UHD Graphics [8086:4680]", "NVIDIA (PCI 10de:2684)", "AMD (PCI 1002:73bf)",
        ]);
        std::fs::remove_dir_all(root).unwrap();
    }
}

#[tauri::command]
pub fn read_text_file(path: String) -> R<String> {
    std::fs::read_to_string(&path).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn write_text_file(path: String, content: String) -> R<()> {
    use std::io::Write;
    let target = std::path::Path::new(&path);
    let dir = target.parent().filter(|parent| !parent.as_os_str().is_empty())
        .unwrap_or_else(|| std::path::Path::new("."));
    let mut temporary = tempfile::NamedTempFile::new_in(dir).map_err(|e| e.to_string())?;
    temporary.write_all(content.as_bytes()).map_err(|e| e.to_string())?;
    temporary.as_file().sync_all().map_err(|e| e.to_string())?;
    temporary.persist(target).map_err(|e| e.to_string())?;
    Ok(())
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

/// Grava bytes recebidos crus pelo IPC (sem base64), para arquivos grandes como vídeos exportados.
#[tauri::command]
pub async fn write_binary_raw(request: tauri::ipc::Request<'_>) -> R<()> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("conteúdo inválido".into());
    };
    let path = request
        .headers()
        .get("x-path")
        .and_then(|v| v.to_str().ok())
        .map(|v| {
            use base64::Engine;
            base64::engine::general_purpose::STANDARD
                .decode(v)
                .ok()
                .and_then(|b| String::from_utf8(b).ok())
                .unwrap_or_default()
        })
        .filter(|p| !p.is_empty())
        .ok_or("caminho de destino ausente")?;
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
            install_macos_dmg(&path)?;
            app.exit(0);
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
            let executable = std::env::current_exe().map_err(|e| e.to_string())?;
            if kind == "tar" || args.is_empty() {
                // After replacing the binary, /proc/self/exe still points to the old inode.
                install_portable_tar(&path, &executable)?;
                Command::new(&executable).spawn().map_err(|e| e.to_string())?;
                app.exit(0);
                return Ok(());
            }
            let ok = !args.is_empty()
                && Command::new("pkexec")
                    .args(&args)
                    .status()
                    .map(|s| s.success())
                    .unwrap_or(false);
            if ok {
                Command::new(executable).spawn().map_err(|e| e.to_string())?;
                app.exit(0);
            } else {
                return Err("O gerenciador de pacotes não concluiu a instalação. Confira a autorização do sistema e tente novamente.".into());
            }
        }
    }
    Ok(())
}

fn install_macos_dmg(archive: &str) -> R<()> {
    use std::fs;
    use std::path::Path;
    use std::process::Command;
    use std::time::{SystemTime, UNIX_EPOCH};

    let executable = std::env::current_exe().map_err(|e| e.to_string())?;
    let bundle = executable
        .ancestors()
        .find(|dir| dir.extension().is_some_and(|ext| ext == "app"))
        .ok_or("Instale o aplicativo na pasta Aplicativos antes de atualizá-lo.")?;
    let parent = bundle.parent().ok_or("Pasta do aplicativo indisponível.")?;
    let name = bundle.file_name().ok_or("Nome do aplicativo indisponível.")?;
    let timestamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|e| e.to_string())?
        .as_nanos();
    let update_dir = parent.join(format!(".gcp-video-editor-update-{timestamp}"));
    fs::create_dir(&update_dir).map_err(|e| e.to_string())?;

    let mount = update_dir.join("image");
    let staged = update_dir.join("new.app");
    let backup = update_dir.join("previous.app");
    let run = |command: &mut Command| -> R<()> {
        let output = command.output().map_err(|e| e.to_string())?;
        if output.status.success() {
            return Ok(());
        }
        Err(String::from_utf8_lossy(&output.stderr).trim().to_owned())
    };
    let read_identifier = |app: &Path| -> R<String> {
        let output = Command::new("/usr/libexec/PlistBuddy")
            .args(["-c", "Print :CFBundleIdentifier"])
            .arg(app.join("Contents/Info.plist"))
            .output()
            .map_err(|e| e.to_string())?;
        if !output.status.success() {
            return Err("Identificador do pacote macOS indisponível.".into());
        }
        Ok(String::from_utf8_lossy(&output.stdout).trim().to_owned())
    };

    let result = (|| -> R<()> {
        fs::create_dir(&mount).map_err(|e| e.to_string())?;
        run(Command::new("/usr/bin/hdiutil")
            .args(["attach", "-readonly", "-nobrowse", "-mountpoint"])
            .arg(&mount)
            .arg(archive))?;
        let copy = (|| -> R<()> {
            let source = mount.join(name);
            if read_identifier(&source)? != read_identifier(bundle)? {
                return Err("O pacote baixado pertence a outro aplicativo.".into());
            }
            run(Command::new("/usr/bin/ditto").arg(&source).arg(&staged))
        })();
        let detach = run(Command::new("/usr/bin/hdiutil").arg("detach").arg(&mount));
        copy?;
        detach?;

        fs::rename(bundle, &backup).map_err(|e| e.to_string())?;
        if let Err(error) = fs::rename(&staged, bundle) {
            fs::rename(&backup, bundle).map_err(|restore| {
                format!("Falha ao restaurar o aplicativo em {}: {restore}", backup.display())
            })?;
            return Err(error.to_string());
        }
        if let Err(error) = run(Command::new("/usr/bin/open").arg("-n").arg(bundle)) {
            fs::rename(bundle, &staged).map_err(|e| e.to_string())?;
            fs::rename(&backup, bundle).map_err(|restore| {
                format!("Falha ao restaurar o aplicativo em {}: {restore}", backup.display())
            })?;
            return Err(error);
        }
        Ok(())
    })();
    // Preserve the previous bundle if recovery itself failed.
    if result.is_ok() || !backup.exists() {
        // A failed detach must never lead to recursively traversing a mounted volume.
        if !mount.exists() || fs::remove_dir(&mount).is_ok() {
            let _ = fs::remove_dir_all(&update_dir);
        }
    }
    result
}

/// Atualiza o pacote universal (.tar.gz): extrai a nova versão e substitui o executável atual
/// no mesmo lugar (sem desinstalar e sem precisar de senha quando instalado em ~/.local).
fn install_portable_tar(archive: &str, exe: &Path) -> R<()> {
    use std::process::Command;
    let dir = std::env::temp_dir().join("gcp-video-editor-update").join("extract");
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let ok = Command::new("tar")
        .arg("-xzf")
        .arg(archive)
        .arg("-C")
        .arg(&dir)
        .status()
        .map(|s| s.success())
        .unwrap_or(false);
    if !ok {
        return Err("falha ao extrair a atualização".into());
    }
    let new_bin = std::fs::read_dir(&dir)
        .map_err(|e| e.to_string())?
        .flatten()
        .map(|e| e.path().join("gcp-video-editor"))
        .find(|p| p.is_file())
        .ok_or("executável não encontrado no pacote")?;
    // Renomear o binário em execução é permitido no Linux; o novo entra no mesmo caminho.
    let backup = exe.with_extension("old");
    let _ = std::fs::remove_file(&backup);
    let replaced = std::fs::rename(exe, &backup)
        .and_then(|_| std::fs::copy(&new_bin, exe).map(|_| ()))
        .is_ok();
    if replaced {
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = std::fs::set_permissions(exe, std::fs::Permissions::from_mode(0o755));
        }
        let _ = std::fs::remove_file(&backup);
        return Ok(());
    }
    let _ = std::fs::rename(&backup, exe);
    // Instalação de sistema (/usr/local): pede autorização via pkexec.
    let ok = Command::new("pkexec")
        .arg("install")
        .arg("-m755")
        .arg(&new_bin)
        .arg(exe)
        .status()
        .map(|s| s.success())
        .unwrap_or(false);
    if ok {
        Ok(())
    } else {
        Err("sem permissão para substituir o executável".into())
    }
}
