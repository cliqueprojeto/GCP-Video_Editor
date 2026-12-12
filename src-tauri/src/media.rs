//! Camada nativa de mídia do GCP-Video Editor: localização do FFmpeg em todos os sistemas,
//! detecção *verificada* de encoders de GPU, conversão de formatos que a WebView não decodifica,
//! proxies para 4K e o pipeline de renderização final (quadros compostos + mixagem de áudio).

use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, VecDeque};
use std::io::{BufRead, BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};

type R<T> = Result<T, String>;

pub struct ExportCancel(pub Arc<AtomicBool>);

/// Sessão de renderização ativa (FFmpeg recebendo quadros pelo stdin).
pub struct RenderState(pub Mutex<Option<RenderSession>>);

pub struct RenderSession {
    child: Child,
    stdin: Option<ChildStdin>,
    stderr_tail: Arc<Mutex<VecDeque<String>>>,
    output_path: String,
    frames: u64,
    temp_files: Vec<PathBuf>,
}

// ------------------------------------------------------------------ binários

static APP_DATA_DIR: OnceLock<PathBuf> = OnceLock::new();
static TOOL_CACHE: Mutex<Option<(PathBuf, PathBuf)>> = Mutex::new(None);
static VERIFIED_ENCODERS: Mutex<Option<Vec<String>>> = Mutex::new(None);
static VERIFIED_VAAPI_DEVICES: Mutex<BTreeMap<String, String>> = Mutex::new(BTreeMap::new());

pub fn set_app_data_dir(dir: PathBuf) {
    let _ = APP_DATA_DIR.set(dir);
}

fn exe_name(base: &str) -> String {
    if cfg!(windows) {
        format!("{base}.exe")
    } else {
        base.to_string()
    }
}

/// Cria um `Command` sem abrir janela de console no Windows.
pub fn quiet_command<S: AsRef<std::ffi::OsStr>>(program: S) -> Command {
    #[allow(unused_mut)]
    let mut cmd = Command::new(program);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd
}

fn runs(bin: &Path) -> bool {
    quiet_command(bin)
        .arg("-version")
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .map(|s| s.success())
        .unwrap_or(false)
}

fn candidate_dirs() -> Vec<PathBuf> {
    let mut dirs: Vec<PathBuf> = Vec::new();
    if let Some(d) = APP_DATA_DIR.get() {
        dirs.push(d.join("ffmpeg").join("bin"));
        dirs.push(d.join("ffmpeg"));
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(parent) = exe.parent() {
            dirs.push(parent.to_path_buf());
            // FFmpeg embutido no instalador do Windows ($INSTDIR\ffmpeg).
            dirs.push(parent.join("ffmpeg"));
            // macOS: GCP-Video Editor.app/Contents/MacOS -> Contents/Resources(/ffmpeg)
            dirs.push(parent.join("../Resources/ffmpeg"));
            dirs.push(parent.join("../Resources"));
        }
    }
    if let Some(path) = std::env::var_os("PATH") {
        dirs.extend(std::env::split_paths(&path));
    }
    if cfg!(target_os = "macos") {
        // Apps abertos pelo Finder não herdam o PATH do Homebrew/MacPorts.
        for d in ["/opt/homebrew/bin", "/usr/local/bin", "/opt/local/bin", "/usr/bin"] {
            dirs.push(PathBuf::from(d));
        }
    } else if cfg!(windows) {
        dirs.push(PathBuf::from(r"C:\ffmpeg\bin"));
        dirs.push(PathBuf::from(r"C:\Program Files\ffmpeg\bin"));
        dirs.push(PathBuf::from(r"C:\ProgramData\chocolatey\bin"));
        if let Some(local) = std::env::var_os("LOCALAPPDATA") {
            dirs.push(PathBuf::from(&local).join(r"Microsoft\WinGet\Links"));
        }
        if let Some(home) = std::env::var_os("USERPROFILE") {
            dirs.push(PathBuf::from(home).join(r"scoop\shims"));
        }
    } else {
        for d in ["/usr/bin", "/usr/local/bin", "/snap/bin", "/var/lib/flatpak/exports/bin"] {
            dirs.push(PathBuf::from(d));
        }
    }
    dirs
}

fn find_tool(base: &str) -> Option<PathBuf> {
    let name = exe_name(base);
    for dir in candidate_dirs() {
        let p = dir.join(&name);
        if p.is_file() && (runs(&p) || (release_quarantine(&dir) && runs(&p))) {
            return Some(p);
        }
    }
    None
}

/// macOS: o app baixado vem marcado com quarentena e o sistema recusa executar o FFmpeg embutido
/// (ou baixado) até a marca sair. Devolve true quando havia o que liberar.
fn release_quarantine(dir: &Path) -> bool {
    if !cfg!(target_os = "macos") {
        return false;
    }
    quiet_command("xattr")
        .args(["-dr", "com.apple.quarantine"])
        .arg(dir)
        .status()
        .map(|s| s.success())
        .unwrap_or(false)
}

/// Caminhos resolvidos de ffmpeg e ffprobe (em cache).
pub fn tools() -> Option<(PathBuf, PathBuf)> {
    if let Ok(cache) = TOOL_CACHE.lock() {
        if let Some(t) = cache.as_ref() {
            return Some(t.clone());
        }
    }
    let ffmpeg = find_tool("ffmpeg")?;
    let ffprobe = ffmpeg
        .parent()
        .map(|d| d.join(exe_name("ffprobe")))
        .filter(|p| p.is_file())
        .or_else(|| find_tool("ffprobe"))
        .unwrap_or_else(|| PathBuf::from(exe_name("ffprobe")));
    let pair = (ffmpeg, ffprobe);
    if let Ok(mut cache) = TOOL_CACHE.lock() {
        *cache = Some(pair.clone());
    }
    Some(pair)
}

fn reset_tool_cache() {
    if let Ok(mut c) = TOOL_CACHE.lock() {
        *c = None;
    }
    if let Ok(mut c) = VERIFIED_ENCODERS.lock() {
        *c = None;
    }
    if let Ok(mut devices) = VERIFIED_VAAPI_DEVICES.lock() {
        devices.clear();
    }
}

pub(crate) fn ffmpeg_cmd() -> R<Command> {
    let (ffmpeg, _) = tools().ok_or_else(|| {
        "FFmpeg não encontrado. Instale pelo botão em Configurações › Hardware ou pelo gerenciador de pacotes do sistema.".to_string()
    })?;
    Ok(quiet_command(ffmpeg))
}

/// Quanto o primeiro quadro de vídeo fica depois do início do arquivo, na linha do tempo que o
/// FFmpeg usa para `-ss` (ele desconta o início do contêiner). MKV e MP4 com áudio AAC costumam
/// começar o contêiner antes do vídeo (pré-roll do codificador): sem compensar, a busca e o filtro
/// `fps` entregam o quadro anterior e repetem o primeiro.
pub(crate) fn video_start_offset(path: &str) -> f64 {
    static CACHE: Mutex<BTreeMap<String, f64>> = Mutex::new(BTreeMap::new());
    if let Some(v) = CACHE.lock().ok().and_then(|c| c.get(path).copied()) {
        return v;
    }
    let Some((_, ffprobe)) = tools() else { return 0.0 };
    let out = quiet_command(ffprobe)
        .args(["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=start_time:format=start_time", "-of", "default=nw=1"])
        .arg(path)
        .output();
    let Ok(out) = out else { return 0.0 };
    let text = String::from_utf8_lossy(&out.stdout);
    let (mut stream, mut format) = (None, None);
    for line in text.lines() {
        // A ordem é stream e depois format.
        if let Some(v) = line.strip_prefix("start_time=").and_then(|v| v.trim().parse::<f64>().ok()) {
            if stream.is_none() { stream = Some(v) } else { format = Some(v) }
        }
    }
    let offset = match (stream, format) {
        (Some(s), Some(f)) if (s - f).is_finite() => (s - f).clamp(0.0, 10.0),
        _ => 0.0,
    };
    if let Ok(mut c) = CACHE.lock() {
        c.insert(path.to_string(), offset);
    }
    offset
}

/// Quanto o áudio começa depois do primeiro quadro de vídeo (negativo: começa antes), em segundos,
/// ambos na linha do tempo do contêiner. É a origem comum de tempo do editor: o tempo 0 de um
/// clipe é o primeiro quadro de vídeo, e o áudio precisa ser alinhado a ele.
pub(crate) fn audio_start_rel_video(path: &str) -> f64 {
    static CACHE: Mutex<BTreeMap<String, f64>> = Mutex::new(BTreeMap::new());
    if let Some(v) = CACHE.lock().ok().and_then(|c| c.get(path).copied()) {
        return v;
    }
    let rel = probe_audio_start_rel_video(path);
    if let Ok(mut c) = CACHE.lock() {
        c.insert(path.to_string(), rel);
    }
    rel
}

fn probe_audio_start_rel_video(path: &str) -> f64 {
    let Some((_, ffprobe)) = tools() else { return 0.0 };
    let out = quiet_command(ffprobe)
        .args(["-v", "error", "-show_entries", "stream=codec_type,start_time", "-of", "csv=p=0"])
        .arg(path)
        .output();
    let Ok(out) = out else { return 0.0 };
    let (mut video, mut audio) = (None, None);
    for line in String::from_utf8_lossy(&out.stdout).lines() {
        let mut it = line.split(',');
        let (Some(a), Some(b)) = (it.next(), it.next()) else { continue };
        let Ok(start) = b.trim().parse::<f64>() else { continue };
        match a.trim() {
            "video" if video.is_none() => video = Some(start),
            "audio" if audio.is_none() => audio = Some(start),
            _ => {}
        }
    }
    match (video, audio) {
        (Some(v), Some(a)) if (a - v).is_finite() => (a - v).clamp(-10.0, 10.0),
        _ => 0.0,
    }
}

/// Filtro que faz o primeiro instante do áudio coincidir com o primeiro quadro de vídeo:
/// preenche com silêncio quando o áudio começa depois e descarta o que vem antes do vídeo.
pub(crate) fn audio_align_filter(rel: f64) -> String {
    if rel > 0.0005 {
        let ms = (rel * 1000.0).round() as u64;
        format!("adelay={ms}:all=1,asetpts=PTS-STARTPTS")
    } else if rel < -0.0005 {
        format!("asetpts=PTS-STARTPTS,atrim=start={:.6},asetpts=PTS-STARTPTS", -rel)
    } else {
        "asetpts=PTS-STARTPTS".to_string()
    }
}

/// Argumentos de busca e de filtro que fazem o quadro `j` da saída ser o quadro do tempo
/// `origin + j / rate` do vídeo, contado do primeiro quadro, igual a uma leitura contínua desde o
/// início do arquivo, qualquer que seja o ponto de busca.
///
/// Antes, `setpts=PTS-STARTPTS` zerava o tempo no primeiro quadro *depois* da busca: a cadência
/// de conversão de fps (24 → 30, por exemplo) mudava de fase e cada trecho começado no meio de um
/// clipe podia mostrar o quadro vizinho (até um quadro de origem de atraso). Agora o tempo é
/// deslocado pelo instante exato pedido. O filtro `fps` descarta tempos negativos, então o
/// deslocamento soma `m` quadros inteiros (o grade continua alinhada) e o `select` corta em `m`.
/// O viés (5% de quadro, no mínimo 1,5 ms) decide sempre do mesmo lado os empates de cadência (24 → 30),
/// que o arredondamento da base de tempo do arquivo (1 ms no MKV) decidiria ora para um lado, ora para outro.
pub(crate) fn exact_frame_args(path: &str, origin: f64, rate: f64) -> (Option<String>, String) {
    let rate = if rate.is_finite() && rate > 0.0 { rate } else { 30.0 };
    let origin = origin.max(0.0);
    let offset = video_start_offset(path);
    // Pré-rolagem: o quadro que cobre `origin` pode começar antes dele.
    const MARGIN: f64 = 0.2;
    let x = origin + offset - MARGIN;
    let seek = (origin > 0.0005 && x > 0.0).then_some(x);
    exact_frame_args_with(origin, rate, offset, seek)
}

pub(crate) fn exact_frame_args_with(origin: f64, rate: f64, offset: f64, seek: Option<f64>) -> (Option<String>, String) {
    // Tempo que o FFmpeg dá ao quadro `origin` (ele já desconta o início do contêiner e a busca).
    let d = origin + offset - seek.unwrap_or(0.0);
    let m = (d * rate).ceil().max(0.0) as i64 + 1;
    let shift = d - (0.05 / rate).max(0.0015);
    let timing = format!(
        "setpts=PTS-{shift:.6}/TB+{m}/({rate:.6}*TB),fps={rate:.6},select=gte(t\\,{cut:.6}),setpts=PTS-STARTPTS",
        cut = (m as f64 - 0.5) / rate,
    );
    (seek.map(|s| format!("{s:.6}")), timing)
}

pub fn has_ffprobe() -> bool {
    tools().map(|(_, p)| runs(&p)).unwrap_or(false)
}

// --------------------------------------------------------- encoders de GPU

const GPU_CANDIDATES: [&str; 10] = [
    "h264_nvenc",
    "hevc_nvenc",
    "h264_videotoolbox",
    "hevc_videotoolbox",
    "h264_qsv",
    "hevc_qsv",
    "h264_amf",
    "hevc_amf",
    "h264_vaapi",
    "hevc_vaapi",
];

fn vaapi_devices() -> Vec<String> {
    let mut devices: Vec<_> = std::fs::read_dir("/dev/dri").into_iter().flatten().flatten()
        .filter(|item| item.file_name().to_string_lossy().starts_with("renderD"))
        .map(|item| item.path().to_string_lossy().into_owned())
        .collect();
    devices.sort();
    devices
}

fn vaapi_device(encoder: &str) -> Option<String> {
    let _ = detect_gpu_encoders();
    VERIFIED_VAAPI_DEVICES.lock().ok()?.get(encoder).cloned()
}

/// Faz um encode real de 0,2 s: um encoder só é oferecido se a GPU de fato o suportar
/// (builds do FFmpeg listam NVENC/AMF mesmo em máquinas sem a placa correspondente).
fn encoder_works(enc: &str, device: Option<&str>) -> bool {
    let Ok(mut cmd) = ffmpeg_cmd() else { return false };
    cmd.args(["-hide_banner", "-loglevel", "error"]);
    if let Some(device) = device {
        cmd.args(["-vaapi_device", device]);
    }
    cmd.args(["-f", "lavfi", "-i", "color=c=black:s=320x240:r=30:d=0.2"]);
    if enc.ends_with("_vaapi") {
        cmd.args(["-vf", "format=nv12,hwupload"]);
    } else if enc.ends_with("_qsv") {
        cmd.args(["-pix_fmt", "nv12"]);
    } else {
        cmd.args(["-pix_fmt", "yuv420p"]);
    }
    cmd.args(["-c:v", enc, "-frames:v", "4", "-f", "null", "-"]);
    let Ok(mut child) = cmd.stdout(Stdio::null()).stderr(Stdio::null()).spawn() else {
        return false;
    };
    let started = Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(status)) => return status.success(),
            Ok(None) if started.elapsed() > Duration::from_secs(8) => {
                let _ = child.kill();
                let _ = child.wait();
                return false;
            }
            Ok(None) => std::thread::sleep(Duration::from_millis(40)),
            Err(_) => return false,
        }
    }
}

/// (ffmpeg disponível, encoders de GPU verificados em ordem de preferência)
pub fn detect_gpu_encoders() -> (bool, Vec<String>) {
    let Ok(mut cmd) = ffmpeg_cmd() else {
        return (false, Vec::new());
    };
    if let Ok(cache) = VERIFIED_ENCODERS.lock() {
        if let Some(list) = cache.as_ref() {
            return (true, list.clone());
        }
    }
    let listed = match cmd.args(["-hide_banner", "-encoders"]).output() {
        Ok(o) if o.status.success() => String::from_utf8_lossy(&o.stdout).to_string(),
        _ => return (false, Vec::new()),
    };
    let available: std::collections::HashSet<_> = listed.lines()
        .filter_map(|line| line.split_whitespace().nth(1)).collect();
    let devices = vaapi_devices();
    let mut found = Vec::new();
    let mut verified_devices = BTreeMap::new();
    for enc in GPU_CANDIDATES {
        if !available.contains(enc) {
            continue;
        }
        if enc.ends_with("_vaapi") {
            if let Some(device) = devices.iter().find(|device| encoder_works(enc, Some(device))) {
                verified_devices.insert(enc.to_owned(), device.clone());
                found.push(enc.to_owned());
            }
        } else if encoder_works(enc, None) {
            found.push(enc.to_owned());
        }
    }
    if let Ok(mut cache) = VERIFIED_VAAPI_DEVICES.lock() {
        *cache = verified_devices;
    }
    if let Ok(mut cache) = VERIFIED_ENCODERS.lock() {
        *cache = Some(found.clone());
    }
    (true, found)
}

#[derive(Serialize)]
pub struct FfmpegInfo {
    pub available: bool,
    pub version: String,
    pub path: String,
    pub gpu_encoders: Vec<String>,
}

#[tauri::command]
pub async fn detect_ffmpeg() -> FfmpegInfo {
    tauri::async_runtime::spawn_blocking(|| {
        reset_tool_cache();
        let (available, gpu_encoders) = detect_gpu_encoders();
        let path = tools()
            .map(|(p, _)| p.to_string_lossy().to_string())
            .unwrap_or_default();
        let version = if available {
            ffmpeg_cmd()
                .ok()
                .and_then(|mut c| c.arg("-version").output().ok())
                .and_then(|o| String::from_utf8_lossy(&o.stdout).lines().next().map(|s| s.to_string()))
                .unwrap_or_default()
        } else {
            String::new()
        };
        FfmpegInfo {
            available,
            version,
            path,
            gpu_encoders,
        }
    })
    .await
    .unwrap_or(FfmpegInfo {
        available: false,
        version: String::new(),
        path: String::new(),
        gpu_encoders: Vec::new(),
    })
}

// --------------------------------------------------------- instalação FFmpeg

#[derive(Clone, Serialize)]
struct InstallProgress {
    received: u64,
    total: u64,
    stage: String,
}

/// Baixa uma build estática do FFmpeg para a pasta do aplicativo (Windows, macOS e Linux),
/// sem exigir privilégios de administrador.
#[tauri::command]
pub async fn install_ffmpeg(app: AppHandle) -> R<String> {
    use tauri_plugin_http::reqwest;
    let base = APP_DATA_DIR
        .get()
        .cloned()
        .ok_or("pasta de dados do aplicativo indisponível")?;
    let target = base.join("ffmpeg");
    let _ = std::fs::remove_dir_all(&target);
    std::fs::create_dir_all(target.join("bin")).map_err(|e| e.to_string())?;

    let downloads: Vec<(&str, &str)> = match (std::env::consts::OS, std::env::consts::ARCH) {
        ("windows", _) => vec![(
            "https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-win64-gpl.zip",
            "ffmpeg.zip",
        )],
        ("linux", "aarch64") => vec![(
            "https://johnvansickle.com/ffmpeg/releases/ffmpeg-release-arm64-static.tar.xz",
            "ffmpeg.tar.xz",
        )],
        ("linux", _) => vec![(
            "https://johnvansickle.com/ffmpeg/releases/ffmpeg-release-amd64-static.tar.xz",
            "ffmpeg.tar.xz",
        )],
        // Compilações nativas por arquitetura (as do evermeet.cx são só Intel e não abrem em Mac
        // com Apple Silicon sem o Rosetta). Os instaladores do macOS já trazem as mesmas.
        ("macos", "aarch64") => vec![
            ("https://ffmpeg.martin-riedl.de/download/macos/arm64/1795207104_9.1/ffmpeg.zip", "ffmpeg.zip"),
            ("https://ffmpeg.martin-riedl.de/download/macos/arm64/1795207104_9.1/ffprobe.zip", "ffprobe.zip"),
        ],
        ("macos", _) => vec![
            ("https://ffmpeg.martin-riedl.de/download/macos/amd64/1795212433_9.1/ffmpeg.zip", "ffmpeg.zip"),
            ("https://ffmpeg.martin-riedl.de/download/macos/amd64/1795212433_9.1/ffprobe.zip", "ffprobe.zip"),
        ],
        _ => return Err("Instalação automática indisponível neste sistema.".into()),
    };

    let client = reqwest::Client::builder()
        .user_agent("GCP-Video-Editor")
        .build()
        .map_err(|e| e.to_string())?;

    for (url, file_name) in downloads {
        let mut resp = client
            .get(url)
            .send()
            .await
            .map_err(|e| e.to_string())?
            .error_for_status()
            .map_err(|e| e.to_string())?;
        let total = resp.content_length().unwrap_or(0);
        let archive = target.join(file_name);
        let mut file = std::fs::File::create(&archive).map_err(|e| e.to_string())?;
        let mut received = 0u64;
        let mut last = Instant::now();
        while let Some(chunk) = resp.chunk().await.map_err(|e| e.to_string())? {
            file.write_all(&chunk).map_err(|e| e.to_string())?;
            received += chunk.len() as u64;
            if last.elapsed() > Duration::from_millis(150) {
                let _ = app.emit(
                    "ffmpeg-install-progress",
                    InstallProgress {
                        received,
                        total,
                        stage: "downloading".into(),
                    },
                );
                last = Instant::now();
            }
        }
        drop(file);
        let _ = app.emit(
            "ffmpeg-install-progress",
            InstallProgress {
                received,
                total,
                stage: "extracting".into(),
            },
        );
        let status = if cfg!(target_os = "macos") {
            quiet_command("ditto").arg("-x").arg("-k").arg(&archive).arg(&target).status()
        } else {
            // Windows 10+ inclui o bsdtar (tar.exe), que também extrai .zip.
            quiet_command("tar").arg("-xf").arg(&archive).arg("-C").arg(&target).status()
        };
        if !status.map(|s| s.success()).unwrap_or(false) {
            return Err("Falha ao extrair o FFmpeg baixado.".into());
        }
        let _ = std::fs::remove_file(&archive);
    }

    // Move ffmpeg/ffprobe encontrados em subpastas para ffmpeg/bin.
    for tool in ["ffmpeg", "ffprobe"] {
        let name = exe_name(tool);
        if let Some(found) = find_file(&target, &name, 4) {
            let dest = target.join("bin").join(&name);
            if found != dest {
                let _ = std::fs::rename(&found, &dest).or_else(|_| std::fs::copy(&found, &dest).map(|_| ()));
            }
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                let _ = std::fs::set_permissions(&dest, std::fs::Permissions::from_mode(0o755));
            }
        }
    }
    #[cfg(target_os = "macos")]
    {
        let _ = quiet_command("xattr").args(["-dr", "com.apple.quarantine"]).arg(&target).status();
        // Em Apple Silicon só rodam binários assinados; a assinatura ad hoc basta.
        for tool in ["ffmpeg", "ffprobe"] {
            let _ = quiet_command("codesign")
                .args(["--force", "--sign", "-"])
                .arg(target.join("bin").join(tool))
                .status();
        }
    }
    reset_tool_cache();
    let (ok, _) = detect_gpu_encoders();
    if !ok {
        return Err("O FFmpeg foi baixado, mas não pôde ser executado neste sistema.".into());
    }
    Ok(target.join("bin").join(exe_name("ffmpeg")).to_string_lossy().to_string())
}

fn find_file(dir: &Path, name: &str, depth: u32) -> Option<PathBuf> {
    let entries = std::fs::read_dir(dir).ok()?;
    let mut subdirs = Vec::new();
    for e in entries.flatten() {
        let p = e.path();
        if p.is_file() && p.file_name().map(|n| n == name).unwrap_or(false) {
            return Some(p);
        }
        if p.is_dir() {
            subdirs.push(p);
        }
    }
    if depth == 0 {
        return None;
    }
    subdirs.into_iter().find_map(|d| find_file(&d, name, depth - 1))
}

// ----------------------------------------------------------------- probe

#[derive(Serialize)]
pub struct MediaProbe {
    pub path: String,
    pub duration: f64,
    pub width: u32,
    pub height: u32,
    pub fps: f64,
    pub has_video: bool,
    pub has_audio: bool,
    pub codec: String,
    pub size_bytes: u64,
}

#[tauri::command]
pub async fn probe_media(path: String) -> R<MediaProbe> {
    tauri::async_runtime::spawn_blocking(move || probe_media_sync(path))
        .await
        .map_err(|e| e.to_string())?
}

fn probe_media_sync(path: String) -> R<MediaProbe> {
    let size_bytes = std::fs::metadata(&path).map(|m| m.len()).unwrap_or(0);
    let (_, ffprobe) = tools().ok_or("ffprobe indisponível")?;
    let out = quiet_command(ffprobe)
        .args(["-v", "quiet", "-print_format", "json", "-show_format", "-show_streams"])
        .arg(&path)
        .output()
        .map_err(|e| format!("ffprobe indisponível: {e}"))?;
    if !out.status.success() {
        return Err("Falha ao inspecionar arquivo de mídia".into());
    }
    let val: serde_json::Value = serde_json::from_slice(&out.stdout).map_err(|e| e.to_string())?;
    let duration = val["format"]["duration"]
        .as_str()
        .and_then(|s| s.parse::<f64>().ok())
        .unwrap_or(0.0);

    let mut width = 0u32;
    let mut height = 0u32;
    let mut fps = 30.0f64;
    let mut has_video = false;
    let mut has_audio = false;
    let mut codec = String::new();

    if let Some(streams) = val["streams"].as_array() {
        for s in streams {
            match s["codec_type"].as_str() {
                Some("video") if !has_video => {
                    // Capas embutidas (MP3/M4A) não são vídeo.
                    if s["disposition"]["attached_pic"].as_i64() == Some(1) {
                        continue;
                    }
                    has_video = true;
                    width = s["width"].as_u64().unwrap_or(0) as u32;
                    height = s["height"].as_u64().unwrap_or(0) as u32;
                    // Vídeos de celular gravados em retrato trazem rotação nos metadados.
                    let rotation = s["tags"]["rotate"]
                        .as_str()
                        .and_then(|r| r.parse::<i64>().ok())
                        .or_else(|| {
                            s["side_data_list"].as_array().and_then(|l| {
                                l.iter().find_map(|d| d["rotation"].as_i64())
                            })
                        })
                        .unwrap_or(0);
                    if rotation.abs() % 180 == 90 {
                        std::mem::swap(&mut width, &mut height);
                    }
                    codec = s["codec_name"].as_str().unwrap_or("").to_string();
                    if let Some(rate) = s["avg_frame_rate"].as_str().or(s["r_frame_rate"].as_str()) {
                        let parts: Vec<&str> = rate.split('/').collect();
                        if parts.len() == 2 {
                            if let (Ok(num), Ok(den)) = (parts[0].parse::<f64>(), parts[1].parse::<f64>()) {
                                if den > 0.0 && num > 0.0 {
                                    fps = (num / den).clamp(1.0, 240.0);
                                }
                            }
                        }
                    }
                }
                Some("audio") => {
                    has_audio = true;
                    if codec.is_empty() {
                        codec = s["codec_name"].as_str().unwrap_or("").to_string();
                    }
                }
                _ => {}
            }
        }
    }

    Ok(MediaProbe {
        path,
        duration,
        width,
        height,
        fps,
        has_video,
        has_audio,
        codec,
        size_bytes,
    })
}

/// Extrai picos normalizados de forma de onda (0.0..1.0) sem carregar o arquivo na RAM.
#[tauri::command]
pub async fn extract_waveform(path: String, samples: Option<usize>) -> R<Vec<f32>> {
    tauri::async_runtime::spawn_blocking(move || {
        let target = samples.unwrap_or(160).clamp(32, 16_384);
        let mut child = ffmpeg_cmd()?
            .args(["-v", "error", "-i"])
            .arg(&path)
            .args(["-vn", "-ac", "1", "-ar", "2000", "-f", "s16le", "pipe:1"])
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|e| format!("ffmpeg indisponível: {e}"))?;
        let mut raw = Vec::new();
        if let Some(mut out) = child.stdout.take() {
            let _ = out.read_to_end(&mut raw);
        }
        let status = child.wait().map_err(|e| e.to_string())?;
        if !status.success() || raw.len() < 2 {
            return Ok(Vec::new());
        }
        let pcm: Vec<i16> = raw.chunks_exact(2).map(|c| i16::from_le_bytes([c[0], c[1]])).collect();
        let bins = target.min(pcm.len());
        let peaks = (0..bins)
            .map(|i| {
                let from = i * pcm.len() / bins;
                let to = (i + 1) * pcm.len() / bins;
                let peak = pcm[from..to].iter().map(|&s| (s as i32).unsigned_abs()).max().unwrap_or(0);
                (peak as f32 / 32768.0).min(1.0)
            })
            .collect();
        Ok(peaks)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Envelope de intensidade sonora (RMS, `rate` valores por segundo) usado para sincronizar
/// automaticamente áudio e vídeo. Lê o áudio em fluxo, sem carregar o arquivo na RAM.
#[tauri::command]
pub async fn extract_audio_envelope(path: String, rate: Option<u32>, max_seconds: Option<u32>) -> R<Vec<f32>> {
    tauri::async_runtime::spawn_blocking(move || {
        const SAMPLE_RATE: usize = 8000;
        let rate = rate.unwrap_or(100).clamp(10, 200) as usize;
        let hop = SAMPLE_RATE / rate;
        let limit = max_seconds.unwrap_or(1800).clamp(10, 7200).to_string();
        let mut child = ffmpeg_cmd()?
            .args(["-v", "error", "-t", limit.as_str(), "-i"])
            .arg(&path)
            .args(["-vn", "-ac", "1", "-ar", "8000", "-f", "s16le", "pipe:1"])
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|e| format!("ffmpeg indisponível: {e}"))?;
        let mut envelope = Vec::new();
        if let Some(mut out) = child.stdout.take() {
            let mut buf = vec![0u8; hop * 2 * 256];
            let mut filled = 0usize;
            loop {
                let n = out.read(&mut buf[filled..]).unwrap_or(0);
                if n == 0 {
                    break;
                }
                filled += n;
                let whole = filled / (hop * 2) * (hop * 2);
                for window in buf[..whole].chunks_exact(hop * 2) {
                    let energy: f64 = window
                        .chunks_exact(2)
                        .map(|c| {
                            let v = i16::from_le_bytes([c[0], c[1]]) as f64 / 32768.0;
                            v * v
                        })
                        .sum();
                    envelope.push((energy / hop as f64).sqrt() as f32);
                }
                buf.copy_within(whole..filled, 0);
                filled -= whole;
            }
        }
        let _ = child.wait();
        Ok(envelope)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Extrai um único quadro JPEG (em data URL base64) de um vídeo local em `time_sec`.
/// Usado para miniaturas instantâneas na biblioteca de mídia e como garantia anti-tela-preta
/// quando a WebView/GStreamer atrasa a decodificação de um quadro pausado.
#[tauri::command]
pub async fn extract_frame_jpeg(
    path: String,
    time_sec: f64,
    max_width: Option<u32>,
    exact: Option<bool>,
) -> R<String> {
    tauri::async_runtime::spawn_blocking(move || {
        use base64::Engine;
        let t = if time_sec.is_finite() && time_sec > 0.0 { time_sec } else { 0.0 };
        let mw = max_width.unwrap_or(960).clamp(120, 1920);
        let vf = format!("scale='min({mw},iw)':-2:flags=fast_bilinear");
        let ts = format!("{t:.3}");
        let mut child = ffmpeg_cmd()?
            .args(["-v", "error", "-ss", &ts, "-i"])
            .arg(&path)
            .args([
                "-frames:v", "1",
                "-vf", &vf,
                "-q:v", "4",
                "-f", "image2pipe",
                "-vcodec", "mjpeg",
                "pipe:1",
            ])
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|e| format!("ffmpeg indisponível: {e}"))?;
        let mut buf = Vec::new();
        if let Some(mut out) = child.stdout.take() {
            let _ = out.read_to_end(&mut buf);
        }
        let _ = child.wait();
        // Se -ss depois do último keyframe retornou vazio, tenta quadro 0 como fallback seguro.
        if buf.len() < 128 && t > 0.05 && !exact.unwrap_or(false) {
            let mut retry = ffmpeg_cmd()?
                .args(["-v", "error", "-i"])
                .arg(&path)
                .args([
                    "-frames:v", "1",
                    "-vf", &vf,
                    "-q:v", "4",
                    "-f", "image2pipe",
                    "-vcodec", "mjpeg",
                    "pipe:1",
                ])
                .stdout(Stdio::piped())
                .stderr(Stdio::null())
                .spawn()
                .map_err(|e| format!("ffmpeg indisponível: {e}"))?;
            buf.clear();
            if let Some(mut out) = retry.stdout.take() {
                let _ = out.read_to_end(&mut buf);
            }
            let _ = retry.wait();
        }
        if buf.len() < 128 {
            return Err("Quadro indisponível".into());
        }
        let b64 = base64::engine::general_purpose::STANDARD.encode(&buf);
        Ok(format!("data:image/jpeg;base64,{b64}"))
    })
    .await
    .map_err(|e| e.to_string())?
}

// ------------------------------------------------- proxy / compatibilidade

fn cache_dir(sub: &str) -> R<PathBuf> {
    let base = APP_DATA_DIR
        .get()
        .cloned()
        .unwrap_or_else(std::env::temp_dir)
        .join(sub);
    std::fs::create_dir_all(&base).map_err(|e| e.to_string())?;
    Ok(base)
}

fn stable_key(path: &str, extra: &str) -> String {
    use sha2::{Digest, Sha256};
    let meta = std::fs::metadata(path).ok();
    let size = meta.as_ref().map(|m| m.len()).unwrap_or(0);
    let mtime = meta
        .and_then(|m| m.modified().ok())
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let mut h = Sha256::new();
    h.update(format!("{path}|{size}|{mtime}|{extra}"));
    hex::encode(&h.finalize()[..10])
}

/// Converte qualquer vídeo (HEVC, ProRes, DNxHD, AVI, WMV, FLV, MTS, MPEG-2, VOB, 3GP...) em um
/// arquivo que a WebView reproduz: H.264/AAC em MP4 ou, onde não houver H.264 (WebKitGTK sem
/// gst-libav), VP8/Opus em WebM. Também gera proxies leves para 4K. O resultado fica em cache.
#[tauri::command]
pub async fn prepare_media(
    app: AppHandle,
    input_path: String,
    max_height: Option<u32>,
    container: Option<String>,
    gpu: Option<bool>,
    threads: Option<u32>,
) -> R<String> {
    static PROXY_JOB: Mutex<()> = Mutex::new(());
    tauri::async_runtime::spawn_blocking(move || {
        let _job = PROXY_JOB.lock().map_err(|e| e.to_string())?;
        let h = max_height.unwrap_or(720).clamp(240, 2160);
        // Em segundo plano (durante a reprodução) usa 2 threads para não disputar a CPU com a prévia;
        // na preparação antes da edição a interface informa quantas threads a máquina pode ceder.
        let threads = threads.unwrap_or(2).clamp(1, 16).to_string();
        let filter_threads = threads.parse::<u32>().unwrap_or(2).min(4).to_string();
        let webm = container.as_deref() == Some("webm");
        let ext = if webm { "webm" } else { "mp4" };
        let dir = cache_dir("proxies")?;
        let stem: String = Path::new(&input_path)
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("clip")
            .chars()
            .filter(|c| c.is_alphanumeric() || "-_".contains(*c))
            .take(40)
            .collect();
        let out_path = dir.join(format!("{stem}_{}_{h}p.{ext}", stable_key(&input_path, &format!("preview-v2-{ext}"))));
        if out_path.is_file() && std::fs::metadata(&out_path).map(|m| m.len() > 1024).unwrap_or(false) {
            return Ok(out_path.to_string_lossy().to_string());
        }
        let tmp = out_path.with_extension(format!("part.{ext}"));
        let total = probe_media_sync(input_path.clone()).map(|p| p.duration).unwrap_or(0.0);

        let scale = format!("scale=-2:'min({h},ih)':flags=fast_bilinear,format=yuv420p");
        let mut attempts: Vec<Vec<String>> = Vec::new();
        if webm {
            attempts.push(
                [
                    "-c:v", "libvpx", "-deadline", "realtime", "-cpu-used", "8", "-b:v", "5M", "-crf", "14",
                    "-qmin", "4", "-qmax", "38", "-row-mt", "1", "-c:a", "libopus", "-b:a", "128k",
                ]
                .iter()
                .map(|s| s.to_string())
                .collect(),
            );
            attempts.push(
                [
                    "-c:v", "libvpx", "-deadline", "realtime", "-cpu-used", "8", "-b:v", "5M",
                    "-c:a", "libvorbis", "-q:a", "4",
                ]
                .iter()
                .map(|s| s.to_string())
                .collect(),
            );
            attempts.push(
                [
                    "-c:v", "libvpx-vp9", "-deadline", "realtime", "-cpu-used", "8", "-b:v", "0", "-crf", "28",
                    "-row-mt", "1", "-c:a", "libopus", "-b:a", "128k",
                ]
                .iter()
                .map(|s| s.to_string())
                .collect(),
            );
        } else {
            if gpu.unwrap_or(true) {
                let (_, encs) = detect_gpu_encoders();
                for enc in encs.iter().filter(|e| e.starts_with("h264_") && !e.ends_with("_vaapi")) {
                    attempts.push(vec![
                        "-c:v".into(), enc.clone(), "-b:v".into(), "8M".into(), "-pix_fmt".into(), "yuv420p".into(),
                        "-c:a".into(), "aac".into(), "-b:a".into(), "160k".into(),
                    ]);
                }
            }
            attempts.push(
                [
                    "-c:v", "libx264", "-profile:v", "main", "-level:v", "4.1", "-pix_fmt", "yuv420p",
                    "-preset", "veryfast", "-crf", "20", "-tune", "fastdecode",
                    "-c:a", "aac", "-b:a", "160k",
                ]
                .iter()
                .map(|s| s.to_string())
                .collect(),
            );
            attempts.push(
                [
                    "-c:v", "libopenh264", "-b:v", "6M", "-pix_fmt", "yuv420p",
                    "-c:a", "aac", "-b:a", "160k",
                ]
                .iter()
                .map(|s| s.to_string())
                .collect(),
            );
        }

        let mut last_err = String::from("falha desconhecida");
        for codec_args in attempts {
            let mut cmd = ffmpeg_cmd()?;
            cmd.args(["-y", "-hide_banner", "-loglevel", "error", "-progress", "pipe:1"])
                .args(["-threads", threads.as_str(), "-i"])
                .arg(&input_path)
                .args(["-filter_threads", filter_threads.as_str(), "-map", "0:v:0", "-map", "0:a:0?", "-vf", &scale])
                .args(["-threads", threads.as_str(), "-g", "12"])
                .args(&codec_args)
                .args(["-ac", "2", "-ar", "48000"]);
            if webm {
                cmd.args(["-lag-in-frames", "0"]);
            } else {
                cmd.args(["-bf", "0"]);
            }
            if !webm {
                cmd.args(["-movflags", "+faststart"]);
            }
            cmd.arg(&tmp);
            match run_with_progress(&app, cmd, total, "proxy-progress", None) {
                Ok(()) => {
                    std::fs::rename(&tmp, &out_path).map_err(|e| e.to_string())?;
                    return Ok(out_path.to_string_lossy().to_string());
                }
                Err(e) => {
                    last_err = e;
                    let _ = std::fs::remove_file(&tmp);
                }
            }
        }
        Err(format!("Não foi possível converter o arquivo: {last_err}"))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Maior intervalo entre quadros-chave (segundos) nos primeiros 30 s do vídeo, lido dos pacotes
/// sem decodificar. Arquivos de câmera, gravação de tela e download costumam ter GOP de vários
/// segundos: cada salto da agulha decodifica desde o quadro-chave anterior. Esses ganham uma
/// cópia de edição em segundo plano.
#[tauri::command]
pub async fn probe_keyframes(path: String) -> R<f64> {
    tauri::async_runtime::spawn_blocking(move || {
        let (_, ffprobe) = tools().ok_or("FFmpeg não encontrado.")?;
        let out = quiet_command(ffprobe)
            .args(["-v", "error", "-select_streams", "v:0", "-read_intervals", "%+30"])
            .args(["-show_entries", "packet=pts_time,dts_time,flags", "-of", "csv=p=0"])
            .arg(&path)
            .output()
            .map_err(|e| e.to_string())?;
        let text = String::from_utf8_lossy(&out.stdout);
        let mut keys: Vec<f64> = Vec::new();
        let mut last = 0.0f64;
        for line in text.lines() {
            let mut cols = line.split(',');
            let pts = cols.next().and_then(|v| v.parse::<f64>().ok());
            let dts = cols.next().and_then(|v| v.parse::<f64>().ok());
            let flags = cols.next().unwrap_or("");
            let Some(t) = pts.or(dts) else { continue };
            last = last.max(t);
            if flags.contains('K') {
                keys.push(t);
            }
        }
        if keys.is_empty() {
            return Ok(0.0);
        }
        keys.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
        let mut gap = keys.windows(2).map(|w| w[1] - w[0]).fold(0.0f64, f64::max);
        // Um único quadro-chave no trecho lido: o GOP é pelo menos o resto do trecho.
        gap = gap.max(last - keys[keys.len() - 1]);
        Ok(gap)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Extrai a trilha de áudio de um vídeo para um arquivo só de áudio (AAC em M4A ou Opus em Ogg).
/// A prévia toca o som por esse arquivo: buscas de áudio são instantâneas e o decodificador de
/// vídeo da WebView não participa da reprodução. O resultado fica em cache.
#[tauri::command]
pub async fn prepare_audio(input_path: String, format: Option<String>) -> R<String> {
    tauri::async_runtime::spawn_blocking(move || {
        static AUDIO_JOB: Mutex<()> = Mutex::new(());
        let _job = AUDIO_JOB.lock().map_err(|e| e.to_string())?;
        let ogg = format.as_deref() == Some("ogg");
        let ext = if ogg { "ogg" } else { "m4a" };
        let dir = cache_dir("audio")?;
        let stem: String = Path::new(&input_path)
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("audio")
            .chars()
            .filter(|c| c.is_alphanumeric() || "-_".contains(*c))
            .take(40)
            .collect();
        let out_path = dir.join(format!("{stem}_{}.{ext}", stable_key(&input_path, &format!("audio-v3-{ext}"))));
        if out_path.is_file() && std::fs::metadata(&out_path).map(|m| m.len() > 256).unwrap_or(false) {
            return Ok(out_path.to_string_lossy().to_string());
        }
        let tmp = out_path.with_extension(format!("part.{ext}"));
        let attempts: Vec<Vec<&str>> = if ogg {
            vec![
                vec!["-c:a", "libvorbis", "-q:a", "6", "-ar", "48000"],
                vec!["-c:a", "libopus", "-b:a", "160k", "-ar", "48000"],
            ]
        } else {
            vec![vec!["-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-movflags", "+faststart"]]
        };
        let mut last_err = String::from("sem trilha de áudio");
        let align = audio_align_filter(audio_start_rel_video(&input_path));
        for codec in attempts {
            let out = ffmpeg_cmd()?
                .args(["-y", "-hide_banner", "-loglevel", "error", "-nostdin", "-i"])
                .arg(&input_path)
                .args(["-vn", "-sn", "-dn", "-map", "0:a:0", "-ac", "2", "-af", &align])
                .args(&codec)
                .args(["-f", if ogg { "ogg" } else { "mp4" }])
                .arg(&tmp)
                .output()
                .map_err(|e| e.to_string())?;
            if out.status.success() && std::fs::metadata(&tmp).map(|m| m.len() > 256).unwrap_or(false) {
                std::fs::rename(&tmp, &out_path).map_err(|e| e.to_string())?;
                return Ok(out_path.to_string_lossy().to_string());
            }
            last_err = String::from_utf8_lossy(&out.stderr).lines().last().unwrap_or("falha").to_string();
            let _ = std::fs::remove_file(&tmp);
        }
        Err(format!("Não foi possível extrair o áudio: {last_err}"))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Mantido por compatibilidade com versões anteriores da interface.
#[tauri::command]
pub async fn generate_proxy(app: AppHandle, input_path: String, max_height: Option<u32>) -> R<String> {
    prepare_media(app, input_path, max_height, Some("mp4".into()), Some(true), None).await
}

#[derive(Clone, Serialize)]
struct JobProgress {
    percent: f64,
    time_sec: f64,
    stage: String,
}

fn spawn_stderr_tail(child: &mut Child) -> Arc<Mutex<VecDeque<String>>> {
    let tail = Arc::new(Mutex::new(VecDeque::with_capacity(24)));
    if let Some(stderr) = child.stderr.take() {
        let t = tail.clone();
        std::thread::spawn(move || {
            for line in BufReader::new(stderr).lines().map_while(Result::ok) {
                if let Ok(mut q) = t.lock() {
                    if q.len() >= 20 {
                        q.pop_front();
                    }
                    q.push_back(line);
                }
            }
        });
    }
    tail
}

fn tail_text(tail: &Arc<Mutex<VecDeque<String>>>) -> String {
    tail.lock()
        .map(|q| q.iter().rev().take(4).cloned().collect::<Vec<_>>().into_iter().rev().collect::<Vec<_>>().join(" | "))
        .unwrap_or_default()
}

fn run_with_progress(
    app: &AppHandle,
    mut cmd: Command,
    total: f64,
    event: &str,
    cancel: Option<Arc<AtomicBool>>,
) -> R<()> {
    let mut child = cmd
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("Não foi possível iniciar o FFmpeg: {e}"))?;
    let tail = spawn_stderr_tail(&mut child);
    if let Some(stdout) = child.stdout.take() {
        for line in BufReader::new(stdout).lines().map_while(Result::ok) {
            if cancel.as_ref().map(|c| c.load(Ordering::SeqCst)).unwrap_or(false) {
                let _ = child.kill();
                let _ = child.wait();
                return Err("Operação cancelada pelo usuário.".into());
            }
            if let Some(rest) = line.strip_prefix("out_time_us=") {
                if let Ok(us) = rest.trim().parse::<f64>() {
                    let sec = us / 1_000_000.0;
                    let percent = if total > 0.0 { (sec / total * 100.0).clamp(0.0, 99.5) } else { 0.0 };
                    let _ = app.emit(
                        event,
                        JobProgress {
                            percent,
                            time_sec: sec,
                            stage: "encoding".into(),
                        },
                    );
                }
            }
        }
    }
    let status = child.wait().map_err(|e| e.to_string())?;
    if status.success() {
        Ok(())
    } else {
        Err(tail_text(&tail))
    }
}

// --------------------------------------------------- renderização final

#[derive(Deserialize, Clone)]
pub struct DuckInterval {
    pub start: f64,
    pub end: f64,
}

#[derive(Deserialize, Clone)]
pub struct AudioClipSpec {
    pub path: String,
    /// Início na linha do tempo, relativo ao início da exportação (s)
    pub start: f64,
    /// Ponto de entrada no arquivo de origem (s)
    pub trim_start: f64,
    /// Duração visível na linha do tempo (s)
    pub duration: f64,
    pub speed: f64,
    pub volume: f64,
    pub pan: f64,
    pub fade_in: f64,
    pub fade_out: f64,
    pub noise_reduction: f64,
    pub reverb: f64,
    pub eq_low: f64,
    pub eq_mid: f64,
    pub eq_high: f64,
    pub reversed: bool,
    #[serde(default)]
    pub normalize_lufs: bool,
    #[serde(default = "default_one")]
    pub lufs_gain: f64,
    #[serde(default)]
    pub compressor: bool,
    #[serde(default)]
    pub voice_isolation: bool,
    #[serde(default = "default_duck_gain")]
    pub duck_gain: f64,
    #[serde(default)]
    pub duck_intervals: Vec<DuckInterval>,
}

fn default_one() -> f64 {
    1.0
}

fn default_duck_gain() -> f64 {
    0.25
}

#[derive(Deserialize)]
pub struct RenderRequest {
    pub output_path: String,
    pub width: u32,
    pub height: u32,
    pub fps: f64,
    pub format: String,
    pub encoder: String,
    pub video_bitrate_kbps: u32,
    pub audio_bitrate_kbps: u32,
    pub audio_only: bool,
    pub total_duration: f64,
    pub audio_clips: Vec<AudioClipSpec>,
}

fn atempo_chain(speed: f64) -> Vec<String> {
    let mut s = speed.clamp(0.0625, 16.0);
    let mut out = Vec::new();
    while s > 2.0 {
        out.push("atempo=2.0".to_string());
        s /= 2.0;
    }
    while s < 0.5 {
        out.push("atempo=0.5".to_string());
        s /= 0.5;
    }
    if (s - 1.0).abs() > 0.001 {
        out.push(format!("atempo={s:.4}"));
    }
    out
}

/// Exportação lê cada arquivo do início e corta no filtro (exato, inclusive invertido).
/// Prévia busca direto no ponto de entrada (`-ss`), para começar a tocar na hora em qualquer posição.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub(crate) enum AudioMode {
    Export,
    Preview,
}

fn clip_src_len(c: &AudioClipSpec) -> f64 {
    let speed = if c.speed > 0.0 { c.speed } else { 1.0 };
    (c.duration * speed).max(0.02)
}

/// Argumentos de entrada do FFmpeg para um clipe de áudio.
pub(crate) fn audio_input_args(c: &AudioClipSpec, mode: AudioMode) -> Vec<String> {
    if mode == AudioMode::Preview && !c.reversed {
        // O tempo 0 do clipe é o primeiro quadro de vídeo: no contêiner ele fica `video_start_offset` adiante.
        let ss = c.trim_start.max(0.0) + video_start_offset(&c.path);
        return vec![
            "-ss".into(),
            format!("{ss:.6}"),
            "-t".into(),
            format!("{:.6}", clip_src_len(c) + 0.25),
            "-i".into(),
            c.path.clone(),
        ];
    }
    vec!["-i".into(), c.path.clone()]
}

pub(crate) fn build_audio_graph(clips: &[AudioClipSpec], first_input: usize, total: f64) -> Option<(String, String)> {
    build_audio_graph_mode(clips, first_input, total, AudioMode::Export)
}

pub(crate) fn build_audio_graph_mode(
    clips: &[AudioClipSpec],
    first_input: usize,
    total: f64,
    mode: AudioMode,
) -> Option<(String, String)> {
    if clips.is_empty() {
        return None;
    }
    let mut parts = Vec::new();
    let mut labels = Vec::new();
    for (i, c) in clips.iter().enumerate() {
        let idx = first_input + i;
        let speed = if c.speed > 0.0 { c.speed } else { 1.0 };
        let src_len = clip_src_len(c);
        let mut f: Vec<String> = if mode == AudioMode::Preview && !c.reversed {
            // A entrada já começa no ponto de entrada; silêncio completa um áudio que começa depois do vídeo.
            vec![
                "aresample=async=1:first_pts=0".into(),
                format!("atrim=duration={src_len:.4}"),
                "asetpts=PTS-STARTPTS".into(),
            ]
        } else {
            // Mesma origem da prévia e da imagem: o primeiro quadro de vídeo.
            vec![
                audio_align_filter(audio_start_rel_video(&c.path)),
                format!("atrim=start={:.4}:duration={:.4}", c.trim_start.max(0.0), src_len),
                "asetpts=PTS-STARTPTS".into(),
            ]
        };
        f.push("aformat=sample_rates=48000:channel_layouts=stereo".into());
        if c.reversed {
            f.push("areverse".into());
        }
        f.extend(atempo_chain(speed));
        if c.noise_reduction > 0.05 {
            f.push(format!("afftdn=nr={:.1}", (c.noise_reduction * 40.0).clamp(5.0, 45.0)));
        }
        if c.voice_isolation {
            f.push("highpass=f=135".into());
            f.push("lowpass=f=6800".into());
            f.push("equalizer=f=2800:t=q:w=1.1:g=3.5".into());
        }
        if c.eq_low.abs() > 0.5 {
            f.push(format!("equalizer=f=120:t=o:w=1.5:g={:.1}", c.eq_low));
        }
        if c.eq_mid.abs() > 0.5 {
            f.push(format!("equalizer=f=1000:t=o:w=1.5:g={:.1}", c.eq_mid));
        }
        if c.eq_high.abs() > 0.5 {
            f.push(format!("equalizer=f=6000:t=o:w=1.5:g={:.1}", c.eq_high));
        }
        if c.compressor {
            f.push("acompressor=threshold=-18dB:ratio=4:attack=5:release=150".into());
        }
        if c.reverb > 0.05 {
            f.push(format!("aecho=0.8:0.88:60:{:.2}", (0.2 + c.reverb * 0.55).min(0.8)));
        }
        if c.normalize_lufs {
            // loudnorm segura segundos de áudio antes de soltar a saída: na prévia usa o ganho estimado.
            if c.duration >= 3.0 && mode == AudioMode::Export {
                f.push("loudnorm=I=-14:TP=-1.5:LRA=11".into());
            } else {
                f.push(format!("volume={:.3}", c.lufs_gain.clamp(0.25, 3.8)));
            }
        }
        if c.pan.abs() > 0.01 {
            let p = c.pan.clamp(-1.0, 1.0);
            let l = (1.0 - p).min(1.0);
            let r = (1.0 + p).min(1.0);
            f.push(format!("pan=stereo|c0={l:.3}*c0|c1={r:.3}*c1"));
        }
        f.push(format!("volume={:.3}", c.volume.clamp(0.0, 4.0)));
        if !c.duck_intervals.is_empty() {
            let dg = c.duck_gain.clamp(0.1, 0.95);
            let conds: Vec<String> = c
                .duck_intervals
                .iter()
                .take(64)
                .map(|iv| format!("between(t,{:.3},{:.3})", iv.start.max(0.0), iv.end.max(iv.start)))
                .collect();
            if !conds.is_empty() {
                f.push(format!("volume='if({}, {dg:.3}, 1)':eval=frame", conds.join("+")));
            }
        }
        if c.fade_in > 0.02 {
            f.push(format!("afade=t=in:st=0:d={:.3}", c.fade_in.min(c.duration)));
        }
        if c.fade_out > 0.02 {
            let st = (c.duration - c.fade_out).max(0.0);
            f.push(format!("afade=t=out:st={st:.3}:d={:.3}", c.fade_out.min(c.duration)));
        }
        let delay_ms = (c.start.max(0.0) * 1000.0).round() as u64;
        if delay_ms > 0 {
            if mode == AudioMode::Preview {
                // O adelay do FFmpeg 6 solta o silêncio inicial sem PTS e o amix nunca termina:
                // na prévia o atraso vem do carimbo de tempo e o aresample preenche com silêncio.
                f.push(format!("asetpts=PTS-STARTPTS+{:.6}/TB", c.start.max(0.0)));
                f.push("aresample=async=1:min_hard_comp=0:first_pts=0".into());
            } else {
                f.push(format!("adelay={delay_ms}|{delay_ms}"));
            }
        }
        let label = format!("a{i}");
        parts.push(format!("[{idx}:a]{}[{label}]", f.join(",")));
        labels.push(format!("[{label}]"));
    }
    let mix = format!(
        "{}amix=inputs={}:duration=longest:dropout_transition=0:normalize=0,apad,atrim=duration={:.3},alimiter=limit=0.97:latency=1[aout]",
        labels.join(""),
        clips.len(),
        total.max(0.1)
    );
    parts.push(mix);
    Some((parts.join(";"), "[aout]".into()))
}

fn video_codec_args(req: &RenderRequest) -> (Vec<String>, Vec<String>, String) {
    // (args antes das entradas, args de codec, filtro final de pixel)
    let fmt = req.format.as_str();
    let mut pre = Vec::new();
    let mut codec = Vec::new();
    let mut pix = "format=yuv420p".to_string();
    let bitrate = req.video_bitrate_kbps.max(300);

    match fmt {
        "webm" => {
            codec.extend(
                ["-c:v", "libvpx-vp9", "-deadline", "realtime", "-cpu-used", "6", "-row-mt", "1"]
                    .iter()
                    .map(|s| s.to_string()),
            );
            codec.extend(["-b:v".into(), format!("{bitrate}k")]);
        }
        "gif" => {
            pix = "split[g0][g1];[g0]palettegen=stats_mode=diff[pal];[g1][pal]paletteuse=dither=bayer:bayer_scale=4".into();
        }
        _ => {
            let mut enc = req.encoder.clone();
            if enc.is_empty() || enc == "auto" {
                let (_, gpus) = detect_gpu_encoders();
                enc = gpus
                    .iter()
                    .find(|e| e.starts_with("h264_"))
                    .cloned()
                    .unwrap_or_else(|| "libx264".into());
            }
            if enc.ends_with("_vaapi") {
                if let Some(dev) = vaapi_device(&enc) {
                    pre.extend(["-vaapi_device".into(), dev]);
                    pix = "format=nv12,hwupload".into();
                } else {
                    enc = "libx264".into();
                }
            } else if enc.ends_with("_qsv") {
                pix = "format=nv12".into();
            }
            codec.extend(["-c:v".into(), enc.clone()]);
            if enc == "libx264" || enc == "libx265" {
                codec.extend(["-preset".into(), "faster".into()]);
            }
            if enc.contains("hevc") || enc == "libx265" {
                codec.extend(["-tag:v".into(), "hvc1".into()]);
            }
            codec.extend([
                "-b:v".into(),
                format!("{bitrate}k"),
                "-maxrate".into(),
                format!("{}k", (bitrate as f64 * 1.3) as u32),
                "-bufsize".into(),
                format!("{}k", bitrate * 2),
            ]);
        }
    }
    (pre, codec, pix)
}

fn audio_codec_args(req: &RenderRequest) -> Vec<String> {
    let br = format!("{}k", req.audio_bitrate_kbps.max(64));
    match req.format.as_str() {
        "wav" => vec!["-c:a".into(), "pcm_s16le".into()],
        "flac" => vec!["-c:a".into(), "flac".into()],
        "mp3" => vec!["-c:a".into(), "libmp3lame".into(), "-b:a".into(), br],
        "ogg" => vec!["-c:a".into(), "libvorbis".into(), "-b:a".into(), br],
        "webm" => vec!["-c:a".into(), "libopus".into(), "-b:a".into(), br],
        _ => vec!["-c:a".into(), "aac".into(), "-b:a".into(), br],
    }
}

/// Inicia a renderização: o FFmpeg recebe os quadros já compostos (todos os efeitos, textos,
/// transições, máscaras, stickers e desenhos) por `render_frame` e mistura o áudio nativamente.
#[tauri::command]
pub async fn render_begin(
    state: tauri::State<'_, RenderState>,
    cancel: tauri::State<'_, ExportCancel>,
    req: RenderRequest,
) -> R<()> {
    cancel.0.store(false, Ordering::SeqCst);
    if let Ok(mut guard) = state.0.lock() {
        if let Some(mut old) = guard.take() {
            drop(old.stdin.take());
            let _ = old.child.kill();
        }
    }

    let total = req.total_duration.max(0.1);
    let mut args: Vec<String> = vec!["-y".into(), "-hide_banner".into(), "-loglevel".into(), "error".into()];
    let (pre, vcodec, pix) = video_codec_args(&req);
    args.extend(pre);

    let mut input_count = 0usize;
    if !req.audio_only {
        args.extend([
            "-f".into(),
            "image2pipe".into(),
            "-c:v".into(),
            "mjpeg".into(),
            "-framerate".into(),
            format!("{:.3}", req.fps.clamp(1.0, 120.0)),
            "-i".into(),
            "pipe:0".into(),
        ]);
        input_count += 1;
    }

    let valid_audio: Vec<AudioClipSpec> = req
        .audio_clips
        .iter()
        .filter(|c| Path::new(&c.path).is_file() && c.duration > 0.0)
        .cloned()
        .collect();
    for c in &valid_audio {
        args.extend(["-i".into(), c.path.clone()]);
    }
    let audio_graph = build_audio_graph(&valid_audio, input_count, total);

    let mut filters: Vec<String> = Vec::new();
    if !req.audio_only {
        let w = req.width.max(16) / 2 * 2;
        let h = req.height.max(16) / 2 * 2;
        filters.push(format!("[0:v]scale={w}:{h}:flags=lanczos,setsar=1,{pix}[vout]"));
    }
    let audio_label = match &audio_graph {
        Some((g, label)) => {
            filters.push(g.clone());
            Some(label.clone())
        }
        None => None,
    };
    if !filters.is_empty() {
        args.extend(["-filter_complex".into(), filters.join(";")]);
    }
    if !req.audio_only {
        args.extend(["-map".into(), "[vout]".into()]);
        if req.format == "gif" {
            args.extend(["-loop".into(), "0".into()]);
        } else {
            args.extend(vcodec);
            args.extend(["-r".into(), format!("{:.3}", req.fps.clamp(1.0, 120.0))]);
        }
    }
    if let Some(label) = audio_label {
        if req.format != "gif" {
            args.extend(["-map".into(), label]);
            args.extend(audio_codec_args(&req));
            args.extend(["-ar".into(), "48000".into()]);
        }
    } else if req.audio_only {
        // Exportação somente áudio sem nenhum clipe audível: gera silêncio na duração do projeto.
        args.extend([
            "-f".into(),
            "lavfi".into(),
            "-t".into(),
            format!("{total:.3}"),
            "-i".into(),
            "anullsrc=r=48000:cl=stereo".into(),
        ]);
        args.extend(audio_codec_args(&req));
    }
    if matches!(req.format.as_str(), "mp4" | "mov" | "m4a") {
        args.extend(["-movflags".into(), "+faststart".into()]);
    }
    if req.audio_only {
        args.push("-vn".into());
    }
    args.extend(["-t".into(), format!("{total:.3}")]);
    args.push(req.output_path.clone());

    let mut child = ffmpeg_cmd()?
        .args(&args)
        .stdin(if req.audio_only { Stdio::null() } else { Stdio::piped() })
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("Não foi possível iniciar o FFmpeg: {e}"))?;
    let stdin = child.stdin.take();
    let stderr_tail = spawn_stderr_tail(&mut child);

    let session = RenderSession {
        child,
        stdin,
        stderr_tail,
        output_path: req.output_path.clone(),
        frames: 0,
        temp_files: Vec::new(),
    };
    state
        .0
        .lock()
        .map_err(|e| e.to_string())?
        .replace(session);
    Ok(())
}

/// Recebe um quadro JPEG (corpo binário cru do IPC) e o envia ao FFmpeg.
#[tauri::command]
pub async fn render_frame(
    request: tauri::ipc::Request<'_>,
    state: tauri::State<'_, RenderState>,
    cancel: tauri::State<'_, ExportCancel>,
) -> R<u64> {
    if cancel.0.load(Ordering::SeqCst) {
        return Err("Exportação cancelada pelo usuário.".into());
    }
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("quadro inválido".into());
    };
    let mut guard = state.0.lock().map_err(|e| e.to_string())?;
    let session = guard.as_mut().ok_or("nenhuma renderização ativa")?;
    if let Ok(Some(_)) = session.child.try_wait() {
        return Err(format!("O FFmpeg encerrou: {}", tail_text(&session.stderr_tail)));
    }
    let stdin = session.stdin.as_mut().ok_or("entrada do FFmpeg fechada")?;
    stdin
        .write_all(bytes)
        .map_err(|e| format!("Falha ao enviar quadro ao FFmpeg ({e}): {}", tail_text(&session.stderr_tail)))?;
    session.frames += 1;
    Ok(session.frames)
}

/// Fecha a entrada de quadros e aguarda o FFmpeg finalizar o arquivo.
#[tauri::command]
pub async fn render_finish(app: AppHandle, state: tauri::State<'_, RenderState>) -> R<String> {
    let session = state.0.lock().map_err(|e| e.to_string())?.take();
    let Some(mut session) = session else {
        return Err("nenhuma renderização ativa".into());
    };
    drop(session.stdin.take());
    let result = tauri::async_runtime::spawn_blocking(move || {
        let status = session.child.wait();
        for f in &session.temp_files {
            let _ = std::fs::remove_file(f);
        }
        match status {
            Ok(s) if s.success() => Ok(session.output_path.clone()),
            Ok(_) => Err(format!(
                "O FFmpeg encerrou com erro: {}",
                tail_text(&session.stderr_tail)
            )),
            Err(e) => Err(e.to_string()),
        }
    })
    .await
    .map_err(|e| e.to_string())?;
    if result.is_ok() {
        let _ = app.emit(
            "export-progress",
            JobProgress {
                percent: 100.0,
                time_sec: 0.0,
                stage: "done".into(),
            },
        );
    }
    result
}

/// Trecho da timeline que não precisa do compositor: um único vídeo em tela cheia, sem efeitos,
/// ou só a cor de fundo. Como no Drift, esses quadros vão do decodificador direto ao codificador,
/// sem passar pela WebView (antes, cada quadro era JPEG → canvas → JPEG de novo).
#[derive(Deserialize)]
pub struct PassthroughRun {
    /// Vídeo de origem; `None` gera só a cor de fundo (intervalos vazios da timeline).
    path: Option<String>,
    /// Tempo, no arquivo, do primeiro quadro do trecho.
    origin: f64,
    /// Quadros por segundo lidos do arquivo (fps do projeto ÷ velocidade do clipe).
    rate: f64,
    frames: u64,
    /// Tamanho da imagem já escalada (encaixe do compositor × escala do clipe).
    draw_w: u32,
    draw_h: u32,
    out_w: u32,
    out_h: u32,
    background: String,
}

#[derive(Clone, Serialize)]
struct PassthroughProgress {
    frames: u64,
}

fn ffmpeg_color(hex: &str) -> String {
    let h = hex.trim().trim_start_matches('#');
    if h.len() == 6 && h.chars().all(|c| c.is_ascii_hexdigit()) {
        format!("0x{h}")
    } else {
        "0x09090b".into()
    }
}

/// Lê JPEGs concatenados (image2pipe) e entrega um por vez; `on_frame` devolve false para parar.
fn read_jpeg_stream<Rd: Read>(mut input: Rd, mut on_frame: impl FnMut(Vec<u8>) -> bool) {
    let mut buf: Vec<u8> = Vec::with_capacity(1 << 20);
    let mut chunk = vec![0u8; 1 << 16];
    let mut scan = 0usize;
    loop {
        let n = match input.read(&mut chunk) {
            Ok(0) | Err(_) => return,
            Ok(n) => n,
        };
        buf.extend_from_slice(&chunk[..n]);
        // Cada JPEG termina em FF D9; nos dados comprimidos todo FF é seguido de 00 ou de RSTn.
        loop {
            let start = scan.saturating_sub(1);
            let Some(pos) = buf[start..].windows(2).position(|w| w == [0xFF, 0xD9]) else {
                scan = buf.len();
                break;
            };
            let end = start + pos + 2;
            let frame: Vec<u8> = buf.drain(..end).collect();
            scan = 0;
            if !on_frame(frame) {
                return;
            }
        }
    }
}

pub(crate) fn passthrough_args(run: &PassthroughRun, fps: f64) -> Vec<String> {
    let w = run.out_w.clamp(16, 8192) / 2 * 2;
    let h = run.out_h.clamp(16, 8192) / 2 * 2;
    let bg = ffmpeg_color(&run.background);
    let mut args: Vec<String> = vec!["-hide_banner".into(), "-loglevel".into(), "error".into(), "-nostdin".into()];
    match &run.path {
        Some(path) => {
            let rate = if run.rate.is_finite() { run.rate.clamp(0.5, 480.0) } else { fps };
            let (seek, timing) = exact_frame_args(path, run.origin.max(0.0), rate);
            if let Some(seek) = seek {
                args.extend(["-ss".into(), seek]);
            }
            // Same size and place as the compositor (contain fit × zoom, centered). In 4:2:0 the
            // scale, crop and pad only take even values, so an odd size or offset (1906×970 on a
            // 1080p frame: bars of 51 px) is laid out in RGB and converted once at the end.
            let dw = run.draw_w.clamp(2, 16384);
            let dh = run.draw_h.clamp(2, 16384);
            let (cw, ch) = (dw.min(w), dh.min(h));
            let (cx, cy) = ((dw - cw) / 2, (dh - ch) / 2);
            let (px, py) = ((w - cw) / 2, (h - ch) / 2);
            let even = [dw, dh, cw, ch, cx, cy, px, py].iter().all(|v| v % 2 == 0);
            let rgb = if even { "" } else { "format=rgb24," };
            let vf = format!(
                "{timing},{rgb}scale={dw}:{dh}:flags=bicubic,crop={cw}:{ch}:{cx}:{cy},\
                 pad={w}:{h}:{px}:{py}:color={bg},setsar=1,format=yuvj420p"
            );
            args.extend(["-i".into(), path.clone(), "-an".into(), "-sn".into(), "-dn".into(), "-vf".into(), vf]);
        }
        None => {
            args.extend([
                "-f".into(),
                "lavfi".into(),
                "-i".into(),
                format!("color=c={bg}:s={w}x{h}:r={fps:.6}"),
                "-vf".into(),
                "format=yuvj420p".into(),
            ]);
        }
    }
    args.extend([
        "-frames:v".into(),
        run.frames.max(1).to_string(),
        "-c:v".into(),
        "mjpeg".into(),
        "-q:v".into(),
        "2".into(),
        "-f".into(),
        "image2pipe".into(),
        "pipe:1".into(),
    ]);
    args
}

/// Envia `run.frames` quadros ao codificador da renderização ativa, decodificados e enquadrados
/// pelo próprio FFmpeg. Se o arquivo acabar antes, repete o último quadro (como o compositor).
/// Devolve 0, sem enviar nada, quando o FFmpeg não consegue ler o trecho.
#[tauri::command]
pub async fn render_passthrough(
    app: AppHandle,
    run: PassthroughRun,
    fps: f64,
) -> R<u64> {
    let args = passthrough_args(&run, fps);
    if std::env::var_os("GCP_DEBUG").is_some() {
        eprintln!("[export] trecho direto: {}", args.join(" "));
    }
    let total = run.frames.max(1);
    tauri::async_runtime::spawn_blocking(move || -> R<u64> {
        use tauri::Manager;
        let render = app.state::<RenderState>();
        let cancel = app.state::<ExportCancel>();
        let mut child = ffmpeg_cmd()?
            .args(&args)
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .map_err(|e| format!("Não foi possível iniciar o FFmpeg: {e}"))?;
        let stdout = child.stdout.take().ok_or("saída do FFmpeg indisponível")?;
        let tail = spawn_stderr_tail(&mut child);
        let mut written = 0u64;
        let mut last: Option<Vec<u8>> = None;
        let mut failure: Option<String> = None;
        let send = |frame: &[u8]| -> R<()> {
            if cancel.0.load(Ordering::SeqCst) {
                return Err("Exportação cancelada pelo usuário.".into());
            }
            let mut guard = render.0.lock().map_err(|e| e.to_string())?;
            let session = guard.as_mut().ok_or("nenhuma renderização ativa")?;
            let stdin = session.stdin.as_mut().ok_or("entrada do FFmpeg fechada")?;
            stdin
                .write_all(frame)
                .map_err(|e| format!("Falha ao enviar quadro ao FFmpeg ({e}): {}", tail_text(&session.stderr_tail)))?;
            session.frames += 1;
            Ok(())
        };
        read_jpeg_stream(stdout, |frame| {
            if let Err(e) = send(&frame) {
                failure = Some(e);
                return false;
            }
            written += 1;
            if written % 15 == 0 {
                let _ = app.emit("render-passthrough-progress", PassthroughProgress { frames: written });
            }
            last = Some(frame);
            written < total
        });
        let _ = child.kill();
        let _ = child.wait();
        if let Some(e) = failure {
            return Err(e);
        }
        // Nada foi enviado: quem chamou compõe o trecho pelo caminho normal.
        let Some(last) = last else {
            eprintln!("[export] trecho direto sem quadros, usando o compositor: {}", tail_text(&tail));
            return Ok(0);
        };
        while written < total {
            send(&last)?;
            written += 1;
        }
        Ok(written)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn cancel_export(state: tauri::State<ExportCancel>, render: tauri::State<RenderState>) {
    state.0.store(true, Ordering::SeqCst);
    if let Ok(mut guard) = render.0.lock() {
        if let Some(mut s) = guard.take() {
            drop(s.stdin.take());
            let _ = s.child.kill();
            let _ = s.child.wait();
            let _ = std::fs::remove_file(&s.output_path);
        }
    }
}

/// Grava um arquivo temporário (áudio de narração, efeitos sonoros ou mídia sem caminho em disco)
/// para que o FFmpeg possa mixá-lo na exportação.
#[tauri::command]
pub async fn write_temp_media(request: tauri::ipc::Request<'_>) -> R<String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("conteúdo inválido".into());
    };
    let ext = request
        .headers()
        .get("x-ext")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("bin")
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .take(5)
        .collect::<String>();
    let dir = cache_dir("render-temp")?;
    use sha2::{Digest, Sha256};
    let name = format!("{}.{ext}", hex::encode(&Sha256::digest(bytes)[..12]));
    let path = dir.join(name);
    if !path.is_file() {
        std::fs::write(&path, bytes).map_err(|e| e.to_string())?;
    }
    Ok(path.to_string_lossy().to_string())
}

// ------------------------------------------------------------------ decodificação para exportação
//
// A exportação lia o vídeo por elementos <video> da WebView, reposicionados a cada quadro. Em
// várias WebViews o quadro não chega ao canvas (sai preto) e cada busca custa centenas de
// milissegundos. Aqui o FFmpeg decodifica cada clipe em sequência, já redimensionado, e entrega os
// quadros como JPEG; um fio separado lê adiante enquanto o compositor trabalha.

use std::collections::HashMap;
use std::sync::atomic::AtomicU32;
use std::sync::mpsc::{sync_channel, Receiver, RecvTimeoutError};

#[derive(Default)]
pub struct DecoderState {
    next_id: AtomicU32,
    decoders: Mutex<HashMap<u32, Arc<Mutex<ExportDecoder>>>>,
}

struct ExportDecoder {
    path: String,
    max_w: u32,
    max_h: u32,
    rate: f64,
    origin: f64,
    next_index: i64,
    last_index: i64,
    last: Option<Arc<Vec<u8>>>,
    ended: bool,
    child: Option<Child>,
    rx: Option<Receiver<Vec<u8>>>,
}

impl ExportDecoder {
    fn stop(&mut self) {
        self.rx = None;
        if let Some(mut child) = self.child.take() {
            let _ = child.kill();
            let _ = child.wait();
        }
    }

    fn start(&mut self, origin: f64) -> R<()> {
        self.stop();
        let origin = origin.max(0.0);
        let (seek, timing) = exact_frame_args(&self.path, origin, self.rate);
        let scale = format!(
            "{timing},scale=w='min(iw,{w})':h='min(ih,{h})':force_original_aspect_ratio=decrease:force_divisible_by=2:flags=bicubic,format=yuvj420p",
            w = self.max_w.max(16),
            h = self.max_h.max(16),
        );
        let mut cmd = ffmpeg_cmd()?;
        cmd.args(["-hide_banner", "-loglevel", "error", "-nostdin"]);
        if let Some(seek) = seek {
            cmd.args(["-ss", &seek]);
        }
        cmd.args(["-i", &self.path, "-an", "-sn", "-dn", "-vf", &scale])
            .args(["-c:v", "mjpeg", "-q:v", "2", "-f", "image2pipe", "pipe:1"])
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::null());
        let mut child = cmd
            .spawn()
            .map_err(|e| format!("Não foi possível iniciar o FFmpeg: {e}"))?;
        let stdout = child.stdout.take().ok_or("saída do FFmpeg indisponível")?;
        let (tx, rx) = sync_channel::<Vec<u8>>(8);
        std::thread::spawn(move || read_jpeg_stream(stdout, |frame| tx.send(frame).is_ok()));
        self.child = Some(child);
        self.rx = Some(rx);
        self.origin = origin;
        self.next_index = 0;
        self.last_index = -1;
        self.ended = false;
        Ok(())
    }

    /// Quadro mais próximo do tempo `t` (segundos do arquivo de origem).
    fn frame_at(&mut self, t: f64) -> R<Option<Arc<Vec<u8>>>> {
        let t = t.max(0.0);
        let mut idx = ((t - self.origin) * self.rate).round() as i64;
        let far = (self.rate * 3.0).max(30.0) as i64;
        if self.rx.is_none() || idx < self.last_index || idx > self.next_index + far {
            self.start(t)?;
            idx = 0;
        }
        if idx == self.last_index || (self.ended && self.last.is_some()) {
            return Ok(self.last.clone());
        }
        while self.next_index <= idx {
            let Some(rx) = self.rx.as_ref() else { break };
            match rx.recv_timeout(Duration::from_secs(30)) {
                Ok(bytes) => {
                    self.last = Some(Arc::new(bytes));
                    self.last_index = self.next_index;
                    self.next_index += 1;
                }
                Err(RecvTimeoutError::Disconnected) => {
                    // Fim do arquivo: mantém o último quadro (clipe esticado até o fim da mídia).
                    self.ended = true;
                    break;
                }
                Err(RecvTimeoutError::Timeout) => {
                    return Err("O FFmpeg não entregou o quadro do vídeo a tempo.".into());
                }
            }
        }
        Ok(self.last.clone())
    }
}

impl Drop for ExportDecoder {
    fn drop(&mut self) {
        self.stop();
    }
}

/// Abre um leitor de quadros para a exportação. `rate` é o número de quadros por segundo do
/// arquivo de origem que a exportação vai pedir (fps do projeto ÷ velocidade do clipe).
#[tauri::command]
pub fn export_decoder_open(
    state: tauri::State<'_, DecoderState>,
    path: String,
    max_width: u32,
    max_height: u32,
    rate: f64,
) -> R<u32> {
    if !Path::new(&path).is_file() {
        return Err("Arquivo de vídeo não encontrado.".into());
    }
    tools().ok_or("FFmpeg não encontrado.")?;
    let id = state.next_id.fetch_add(1, Ordering::SeqCst) + 1;
    let decoder = ExportDecoder {
        path,
        max_w: max_width.clamp(16, 8192),
        max_h: max_height.clamp(16, 8192),
        rate: if rate.is_finite() { rate.clamp(0.5, 480.0) } else { 30.0 },
        origin: 0.0,
        next_index: 0,
        last_index: -1,
        last: None,
        ended: false,
        child: None,
        rx: None,
    };
    state
        .decoders
        .lock()
        .map_err(|e| e.to_string())?
        .insert(id, Arc::new(Mutex::new(decoder)));
    Ok(id)
}

fn decoder(state: &DecoderState, id: u32) -> R<Arc<Mutex<ExportDecoder>>> {
    state
        .decoders
        .lock()
        .map_err(|e| e.to_string())?
        .get(&id)
        .cloned()
        .ok_or_else(|| "leitor de vídeo encerrado".into())
}

/// Inicia a decodificação em `time` sem esperar (o clipe começa em breve).
#[tauri::command]
pub async fn export_decoder_prepare(
    state: tauri::State<'_, DecoderState>,
    id: u32,
    time: f64,
) -> R<()> {
    let dec = decoder(&state, id)?;
    tauri::async_runtime::spawn_blocking(move || {
        let mut d = dec.lock().map_err(|e| e.to_string())?;
        if d.rx.is_none() {
            d.start(time)?;
        }
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// JPEG do quadro em `time` (vazio quando o arquivo não tem quadro nesse ponto).
#[tauri::command]
pub async fn export_decoder_frame(
    state: tauri::State<'_, DecoderState>,
    id: u32,
    time: f64,
) -> R<tauri::ipc::Response> {
    let dec = decoder(&state, id)?;
    let bytes = tauri::async_runtime::spawn_blocking(move || {
        let mut d = dec.lock().map_err(|e| e.to_string())?;
        d.frame_at(time)
    })
    .await
    .map_err(|e| e.to_string())??;
    Ok(tauri::ipc::Response::new(
        bytes.map(|b| b.as_ref().clone()).unwrap_or_default(),
    ))
}

#[tauri::command]
pub fn export_decoder_close(state: tauri::State<'_, DecoderState>, ids: Vec<u32>) {
    let removed: Vec<_> = match state.decoders.lock() {
        Ok(mut map) => ids.iter().filter_map(|id| map.remove(id)).collect(),
        Err(_) => return,
    };
    drop(removed);
}

#[cfg(test)]
mod export_decoder_tests {
    use super::*;

    fn sample() -> Option<PathBuf> {
        let out = std::env::temp_dir().join("gcp-export-decoder-test.mp4");
        let ok = ffmpeg_cmd()
            .ok()?
            .args(["-y", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=s=640x360:r=30:d=4"])
            .args(["-c:v", "libx264", "-pix_fmt", "yuv420p"])
            .arg(&out)
            .status()
            .ok()?
            .success();
        ok.then_some(out)
    }

    fn open(path: &Path, rate: f64) -> ExportDecoder {
        ExportDecoder {
            path: path.to_string_lossy().to_string(),
            max_w: 320,
            max_h: 320,
            rate,
            origin: 0.0,
            next_index: 0,
            last_index: -1,
            last: None,
            ended: false,
            child: None,
            rx: None,
        }
    }

    /// Vídeo de 24 fps em que o quadro `n` tem cinza 16 + 9·(n mod 24), em MKV com áudio AAC
    /// (contêiner que costuma começar antes do vídeo).
    fn indexed_sample() -> Option<PathBuf> {
        let out = std::env::temp_dir().join("gcp-export-indexed-24.mkv");
        let ok = ffmpeg_cmd()
            .ok()?
            .args(["-y", "-loglevel", "error", "-f", "lavfi", "-i"])
            .arg("color=black:s=64x64:r=24,format=gray,geq=lum='16+mod(N\\,24)*9',format=yuv420p")
            .args(["-f", "lavfi", "-i", "sine=f=440:r=48000", "-t", "8"])
            .args(["-c:v", "libx264", "-qp", "0", "-bf", "3", "-g", "48", "-c:a", "aac", "-shortest"])
            .arg(&out)
            .status()
            .ok()?
            .success();
        ok.then_some(out)
    }

    fn frame_indexes(path: &Path, origin: f64, rate: f64, frames: usize) -> Vec<u8> {
        let p = path.to_string_lossy();
        let (seek, timing) = exact_frame_args(&p, origin, rate);
        let mut cmd = ffmpeg_cmd().unwrap();
        cmd.args(["-loglevel", "error"]);
        if let Some(seek) = seek {
            cmd.args(["-ss", &seek]);
        }
        let out = cmd
            .args(["-i", &p, "-an", "-vf", &format!("{timing},format=gray")])
            .args(["-frames:v", &frames.to_string(), "-f", "rawvideo", "-"])
            .output()
            .unwrap();
        out.stdout
            .chunks(64 * 64)
            .map(|f| (((f[32 * 64 + 32] as f64 - 16.0) / 9.0).round() as i64).rem_euclid(24) as u8)
            .collect()
    }

    #[test]
    fn passthrough_layout_matches_the_compositor() {
        let run = |dw: u32, dh: u32| PassthroughRun {
            path: Some("/x.mp4".into()), origin: 0.0, rate: 30.0, frames: 1,
            draw_w: dw, draw_h: dh, out_w: 1920, out_h: 1080, background: "#000000".into(),
        };
        let vf = |r: &PassthroughRun| {
            let a = passthrough_args(r, 30.0);
            a[a.iter().position(|x| x == "-vf").unwrap() + 1].clone()
        };
        // 16:9 source: even layout, no RGB detour.
        let v = vf(&run(1920, 1080));
        assert!(!v.contains("rgb24") && v.contains("crop=1920:1080:0:0") && v.contains("pad=1920:1080:0:0"), "{v}");
        // 1906×970 fitted to 1920×977: bars of 51 px above, laid out in RGB.
        let v = vf(&run(1920, 977));
        assert!(v.contains("format=rgb24") && v.contains("scale=1920:977") && v.contains("pad=1920:1080:0:51"), "{v}");
        // Zoomed past the frame: centered crop.
        let v = vf(&run(2304, 1296));
        assert!(v.contains("crop=1920:1080:192:108"), "{v}");
    }

    #[test]
    fn starting_mid_clip_matches_a_continuous_read() {
        let Some(path) = indexed_sample() else { return };
        for rate in [30.0, 24.0, 25.0, 60.0] {
            let full = frame_indexes(&path, 0.0, rate, 160);
            assert_eq!(full.len(), 160);
            for k in [1usize, 2, 7, 21, 45, 90] {
                let part = frame_indexes(&path, k as f64 / rate, rate, 20);
                assert_eq!(part, full[k..k + 20], "{rate} fps, início no quadro {k}");
            }
        }
    }

    #[test]
    fn decodes_sequential_frames_seeks_and_holds_the_last_frame() {
        let Some(path) = sample() else { return };
        let mut d = open(&path, 30.0);
        let mut distinct = 0;
        let mut prev: Option<Arc<Vec<u8>>> = None;
        for k in 0..30 {
            let f = d.frame_at(1.0 + k as f64 / 30.0).unwrap().expect("frame");
            assert_eq!(&f[..2], &[0xFF, 0xD8]);
            assert_eq!(&f[f.len() - 2..], &[0xFF, 0xD9]);
            if prev.as_ref().map_or(true, |p| !Arc::ptr_eq(p, &f)) {
                distinct += 1;
            }
            prev = Some(f);
        }
        assert_eq!(distinct, 30);
        // Backwards: restarts at the requested time.
        assert!(d.frame_at(0.2).unwrap().is_some());
        assert!((d.origin - 0.2).abs() < 1e-6);
        // Past the end: keeps the last decoded frame.
        assert!(d.frame_at(3.9).unwrap().is_some());
        assert!(d.frame_at(3.99).unwrap().is_some());
        // Half speed asks for 60 source frames per second.
        let mut slow = open(&path, 60.0);
        for k in 0..20 {
            assert!(slow.frame_at(k as f64 / 60.0).unwrap().is_some());
        }
    }
}

#[cfg(test)]
mod audio_align_tests {
    use super::*;

    #[test]
    fn align_filter_covers_delay_trim_and_none() {
        assert_eq!(audio_align_filter(0.0), "asetpts=PTS-STARTPTS");
        assert_eq!(audio_align_filter(0.076), "adelay=76:all=1,asetpts=PTS-STARTPTS");
        assert_eq!(
            audio_align_filter(-0.154),
            "asetpts=PTS-STARTPTS,atrim=start=0.154000,asetpts=PTS-STARTPTS"
        );
    }
}
