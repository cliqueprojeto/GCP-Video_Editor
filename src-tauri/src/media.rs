use serde::{Deserialize, Serialize};
use std::io::{BufRead, BufReader};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use tauri::{AppHandle, Emitter};

type R<T> = Result<T, String>;

pub struct ExportCancel(pub Arc<AtomicBool>);

pub fn has_binary(bin: &str) -> bool {
    Command::new(bin)
        .arg("-version")
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .map(|s| s.success())
        .unwrap_or(false)
}

pub fn detect_gpu_encoders() -> (bool, Vec<String>) {
    let out = match Command::new("ffmpeg")
        .args(["-hide_banner", "-encoders"])
        .output()
    {
        Ok(o) if o.status.success() => String::from_utf8_lossy(&o.stdout).to_string(),
        _ => return (false, Vec::new()),
    };

    let candidates = [
        "h264_nvenc",
        "hevc_nvenc",
        "h264_vaapi",
        "hevc_vaapi",
        "h264_qsv",
        "hevc_qsv",
        "h264_amf",
        "hevc_amf",
        "h264_videotoolbox",
        "hevc_videotoolbox",
    ];
    let mut found = Vec::new();
    for enc in candidates {
        if out.contains(enc) {
            found.push(enc.to_string());
        }
    }
    (true, found)
}

#[derive(Serialize)]
pub struct FfmpegInfo {
    pub available: bool,
    pub version: String,
    pub gpu_encoders: Vec<String>,
}

#[tauri::command]
pub fn detect_ffmpeg() -> FfmpegInfo {
    let (available, gpu_encoders) = detect_gpu_encoders();
    let version = if available {
        Command::new("ffmpeg")
            .arg("-version")
            .output()
            .ok()
            .and_then(|o| {
                String::from_utf8_lossy(&o.stdout)
                    .lines()
                    .next()
                    .map(|s| s.to_string())
            })
            .unwrap_or_default()
    } else {
        String::new()
    };
    FfmpegInfo {
        available,
        version,
        gpu_encoders,
    }
}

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
pub fn probe_media(path: String) -> R<MediaProbe> {
    let size_bytes = std::fs::metadata(&path).map(|m| m.len()).unwrap_or(0);
    let out = Command::new("ffprobe")
        .args([
            "-v",
            "quiet",
            "-print_format",
            "json",
            "-show_format",
            "-show_streams",
            &path,
        ])
        .output()
        .map_err(|e| format!("ffprobe indisponível: {e}"))?;

    if !out.status.success() {
        return Err("Falha ao inspecionar arquivo de mídia".into());
    }

    let val: serde_json::Value =
        serde_json::from_slice(&out.stdout).map_err(|e| e.to_string())?;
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
                    has_video = true;
                    width = s["width"].as_u64().unwrap_or(0) as u32;
                    height = s["height"].as_u64().unwrap_or(0) as u32;
                    codec = s["codec_name"].as_str().unwrap_or("").to_string();
                    if let Some(rate) = s["r_frame_rate"].as_str() {
                        let parts: Vec<&str> = rate.split('/').collect();
                        if parts.len() == 2 {
                            if let (Ok(num), Ok(den)) =
                                (parts[0].parse::<f64>(), parts[1].parse::<f64>())
                            {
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

/// Extrai picos normalizados de forma de onda (0.0..1.0) para exibir na linha do tempo.
#[tauri::command]
pub fn extract_waveform(path: String, samples: Option<usize>) -> R<Vec<f32>> {
    let target = samples.unwrap_or(160).clamp(32, 800);
    let out = Command::new("ffmpeg")
        .args([
            "-v",
            "error",
            "-i",
            &path,
            "-ac",
            "1",
            "-ar",
            "4000",
            "-f",
            "s16le",
            "pipe:1",
        ])
        .output()
        .map_err(|e| format!("ffmpeg indisponível: {e}"))?;

    if !out.status.success() || out.stdout.len() < 4 {
        return Ok(vec![0.25; target]);
    }

    let pcm: Vec<i16> = out
        .stdout
        .chunks_exact(2)
        .map(|c| i16::from_le_bytes([c[0], c[1]]))
        .collect();
    let chunk_size = (pcm.len() / target).max(1);
    let mut peaks = Vec::with_capacity(target);
    for chunk in pcm.chunks(chunk_size).take(target) {
        let max_val = chunk
            .iter()
            .map(|&s| (s as i32).unsigned_abs())
            .max()
            .unwrap_or(0) as f32;
        peaks.push((max_val / 32768.0).clamp(0.03, 1.0));
    }
    Ok(peaks)
}

/// Gera vídeo proxy otimizado (720p ultrarrápido) para edição fluida de arquivos 4K com economia de RAM.
#[tauri::command]
pub async fn generate_proxy(input_path: String, max_height: Option<u32>) -> R<String> {
    let h = max_height.unwrap_or(720).clamp(360, 1080);
    let dir = std::env::temp_dir().join("gcp-video-editor-proxies");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let stem = std::path::Path::new(&input_path)
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("clip");
    let out_path = dir.join(format!("{stem}_proxy_{h}p.mp4"));
    let out_str = out_path.to_string_lossy().to_string();

    let status = Command::new("ffmpeg")
        .args([
            "-y",
            "-i",
            &input_path,
            "-vf",
            &format!("scale=-2:{h}"),
            "-c:v",
            "libx264",
            "-preset",
            "ultrafast",
            "-crf",
            "26",
            "-c:a",
            "aac",
            "-b:a",
            "128k",
            "-movflags",
            "+faststart",
            &out_str,
        ])
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .map_err(|e| e.to_string())?;

    if !status.success() {
        return Err("Falha ao gerar mídia proxy".into());
    }
    Ok(out_str)
}

#[derive(Deserialize)]
pub struct ExportClipSpec {
    pub path: String,
    pub trim_start: f64,
    pub duration: f64,
    pub speed: f64,
    pub volume: f64,
    pub muted: bool,
    pub brightness: f64,
    pub contrast: f64,
    pub saturation: f64,
    pub noise_reduction: f64,
    pub reverb: f64,
    pub eq_low: f64,
    pub eq_mid: f64,
    pub eq_high: f64,
}

#[derive(Deserialize)]
pub struct ExportRequest {
    pub output_path: String,
    pub width: u32,
    pub height: u32,
    pub fps: u32,
    pub format: String,
    pub encoder: String,
    pub video_bitrate_kbps: u32,
    pub audio_bitrate_kbps: u32,
    pub audio_only: bool,
    pub total_duration: f64,
    pub clips: Vec<ExportClipSpec>,
    pub subtitle_srt_path: Option<String>,
    pub overlay_png_path: Option<String>,
}

#[derive(Clone, Serialize)]
struct ExportProgress {
    percent: f64,
    time_sec: f64,
    stage: String,
}

#[tauri::command]
pub fn cancel_export(state: tauri::State<ExportCancel>) {
    state.0.store(true, Ordering::SeqCst);
}

#[tauri::command]
pub async fn export_video(
    app: AppHandle,
    cancel: tauri::State<'_, ExportCancel>,
    req: ExportRequest,
) -> R<String> {
    cancel.0.store(false, Ordering::SeqCst);
    let cancel_flag = cancel.0.clone();

    if req.clips.is_empty() {
        return Err("Adicione pelo menos um clipe de mídia com arquivo local para exportar via FFmpeg.".into());
    }

    let first = &req.clips[0];
    let mut args: Vec<String> = vec!["-y".into(), "-progress".into(), "pipe:1".into()];

    for clip in &req.clips {
        if clip.trim_start > 0.0 {
            args.push("-ss".into());
            args.push(format!("{:.3}", clip.trim_start));
        }
        if clip.duration > 0.0 {
            args.push("-t".into());
            args.push(format!("{:.3}", clip.duration));
        }
        args.push("-i".into());
        args.push(clip.path.clone());
    }

    if let Some(ref png) = req.overlay_png_path {
        if std::path::Path::new(png).exists() {
            args.push("-i".into());
            args.push(png.clone());
        }
    }

    if req.audio_only {
        let mut af: Vec<String> = Vec::new();
        if first.noise_reduction > 0.05 {
            let nr = (first.noise_reduction * 40.0).clamp(5.0, 45.0);
            af.push(format!("afftdn=nr={nr:.1}"));
        }
        if first.eq_low.abs() > 0.5 {
            af.push(format!("equalizer=f=120:width_type=o:width=1.5:g={:.1}", first.eq_low));
        }
        if first.eq_mid.abs() > 0.5 {
            af.push(format!("equalizer=f=1000:width_type=o:width=1.5:g={:.1}", first.eq_mid));
        }
        if first.eq_high.abs() > 0.5 {
            af.push(format!("equalizer=f=6000:width_type=o:width=1.5:g={:.1}", first.eq_high));
        }
        if first.reverb > 0.05 {
            let decay = (0.2 + first.reverb * 0.55).min(0.8);
            af.push(format!("aecho=0.8:0.88:60:{decay:.2}"));
        }
        af.push(format!("volume={:.2}", if first.muted { 0.0 } else { first.volume }));
        args.push("-vn".into());
        args.push("-af".into());
        args.push(af.join(","));
        match req.format.as_str() {
            "wav" => {
                args.extend(["-c:a".into(), "pcm_s16le".into()]);
            }
            "flac" => {
                args.extend(["-c:a".into(), "flac".into()]);
            }
            _ => {
                args.extend([
                    "-c:a".into(),
                    "libmp3lame".into(),
                    "-b:a".into(),
                    format!("{}k", req.audio_bitrate_kbps.max(96)),
                ]);
            }
        }
        args.push(req.output_path.clone());
    } else {
        let mut vf: Vec<String> = vec![format!(
            "scale={}:{}:force_original_aspect_ratio=decrease,pad={}:{}:(ow-iw)/2:(oh-ih)/2:black,setsar=1",
            req.width, req.height, req.width, req.height
        )];

        if (first.brightness.abs() > 0.01)
            || ((first.contrast - 1.0).abs() > 0.01)
            || ((first.saturation - 1.0).abs() > 0.01)
        {
            vf.push(format!(
                "eq=brightness={:.2}:contrast={:.2}:saturation={:.2}",
                first.brightness.clamp(-0.8, 0.8),
                first.contrast.clamp(0.2, 2.5),
                first.saturation.clamp(0.0, 3.0)
            ));
        }

        if (first.speed - 1.0).abs() > 0.02 {
            let pts = (1.0 / first.speed.clamp(0.25, 8.0)).clamp(0.125, 4.0);
            vf.push(format!("setpts={pts:.4}*PTS"));
        }

        if let Some(ref srt) = req.subtitle_srt_path {
            if std::path::Path::new(srt).exists() {
                let escaped = srt.replace('\\', "/").replace(':', "\\:");
                vf.push(format!("subtitles='{escaped}'"));
            }
        }

        args.push("-vf".into());
        args.push(vf.join(","));
        args.push("-r".into());
        args.push(req.fps.clamp(15, 120).to_string());

        let mut af: Vec<String> = Vec::new();
        if first.noise_reduction > 0.05 {
            let nr = (first.noise_reduction * 40.0).clamp(5.0, 45.0);
            af.push(format!("afftdn=nr={nr:.1}"));
        }
        if first.eq_low.abs() > 0.5 {
            af.push(format!("equalizer=f=120:width_type=o:width=1.5:g={:.1}", first.eq_low));
        }
        if first.eq_mid.abs() > 0.5 {
            af.push(format!("equalizer=f=1000:width_type=o:width=1.5:g={:.1}", first.eq_mid));
        }
        if first.eq_high.abs() > 0.5 {
            af.push(format!("equalizer=f=6000:width_type=o:width=1.5:g={:.1}", first.eq_high));
        }
        if first.reverb > 0.05 {
            let decay = (0.2 + first.reverb * 0.55).min(0.8);
            af.push(format!("aecho=0.8:0.88:60:{decay:.2}"));
        }
        if (first.speed - 1.0).abs() > 0.02 {
            af.push(format!("atempo={:.2}", first.speed.clamp(0.5, 2.0)));
        }
        af.push(format!("volume={:.2}", if first.muted { 0.0 } else { first.volume }));
        args.push("-af".into());
        args.push(af.join(","));

        if req.format == "gif" {
            args.extend(["-loop".into(), "0".into()]);
        } else {
            let vcodec = if req.encoder.is_empty() || req.encoder == "auto" {
                let (_, gpus) = detect_gpu_encoders();
                gpus.first().cloned().unwrap_or_else(|| "libx264".into())
            } else {
                req.encoder.clone()
            };
            args.extend(["-c:v".into(), vcodec.clone()]);
            if vcodec == "libx264" || vcodec == "libx265" {
                args.extend(["-preset".into(), "medium".into(), "-pix_fmt".into(), "yuv420p".into()]);
            }
            if req.video_bitrate_kbps > 0 {
                args.extend([
                    "-b:v".into(),
                    format!("{}k", req.video_bitrate_kbps),
                    "-maxrate".into(),
                    format!("{}k", (req.video_bitrate_kbps as f64 * 1.25) as u32),
                    "-bufsize".into(),
                    format!("{}k", req.video_bitrate_kbps * 2),
                ]);
            }
            let acodec = if req.format == "webm" { "libopus" } else { "aac" };
            args.extend([
                "-c:a".into(),
                acodec.into(),
                "-b:a".into(),
                format!("{}k", req.audio_bitrate_kbps.max(64)),
            ]);
            if req.format == "mp4" || req.format == "mov" {
                args.extend(["-movflags".into(), "+faststart".into()]);
            }
        }
        args.push(req.output_path.clone());
    }

    let mut child = Command::new("ffmpeg")
        .args(&args)
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| format!("Não foi possível iniciar o FFmpeg: {e}"))?;

    let total = req.total_duration.max(0.5);
    if let Some(stdout) = child.stdout.take() {
        let reader = BufReader::new(stdout);
        for line in reader.lines().map_while(Result::ok) {
            if cancel_flag.load(Ordering::SeqCst) {
                let _ = child.kill();
                return Err("Exportação cancelada pelo usuário.".into());
            }
            if let Some(rest) = line.strip_prefix("out_time_us=") {
                if let Ok(us) = rest.trim().parse::<f64>() {
                    let sec = us / 1_000_000.0;
                    let pct = ((sec / total) * 100.0).clamp(0.0, 99.5);
                    let _ = app.emit(
                        "export-progress",
                        ExportProgress {
                            percent: pct,
                            time_sec: sec,
                            stage: "encoding".into(),
                        },
                    );
                }
            }
        }
    }

    let status = child.wait().map_err(|e| e.to_string())?;
    if !status.success() {
        return Err("O FFmpeg encerrou com erro durante a renderização.".into());
    }

    let _ = app.emit(
        "export-progress",
        ExportProgress {
            percent: 100.0,
            time_sec: total,
            stage: "done".into(),
        },
    );
    Ok(req.output_path)
}
