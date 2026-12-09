//! Mixer de áudio da prévia e relógio mestre da reprodução.
//!
//! O som da prévia não sai mais de elementos `<audio>` da WebView. Um FFmpeg mixa a timeline a
//! partir da agulha com a mesma cadeia de filtros da exportação e entrega PCM a um buffer que a
//! saída de áudio do sistema (cpal) consome. O relógio é o número de amostras que a placa já
//! tocou, menos a latência que o próprio driver informa: a imagem segue o som que se ouve.
//!
//! - Ao dar play ou saltar, o mixer prepara o som e espera a liberação (`preview_audio_go`), dada
//!   quando o primeiro quadro da nova posição já está pronto (pré-rolagem).
//! - Se faltar som (FFmpeg atrasado), toca silêncio e descarta o mesmo trecho quando ele chegar:
//!   o tempo nunca escorrega em relação à imagem.
//! - Sem dispositivo de saída, a interface volta ao caminho antigo.

use crate::media::{audio_input_args, build_audio_graph_mode, ffmpeg_cmd, AudioClipSpec, AudioMode};
use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use std::collections::VecDeque;
use std::io::Read;
use std::process::Stdio;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Condvar, Mutex, MutexGuard, OnceLock};
use std::time::{Duration, Instant};

type R<T> = Result<T, String>;

/// Som decodificado à frente do que a placa está tocando.
const LEAD_S: f64 = 0.3;
/// Som mínimo pronto para começar a tocar depois de um play ou salto.
const START_S: f64 = 0.06;

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

struct Clock {
    /// Tempo da timeline no primeiro sample desta reprodução.
    origin: f64,
    /// Quadros (amostras por canal) já entregues à placa desde o início desta reprodução.
    played: u64,
    /// Quadros que faltaram (silêncio tocado) e serão descartados quando chegarem.
    skip: u64,
    /// A reprodução começou a contar (liberada e com som suficiente).
    started: bool,
    /// Liberação dada pela interface (pré-rolagem de imagem concluída).
    released: bool,
    /// Momento do último callback e quantos quadros já tinham sido tocados antes dele.
    cb_at: Option<Instant>,
    cb_played: u64,
    /// Atraso entre o callback e a saída real do som, informado pelo driver.
    latency: f64,
}

struct Shared {
    rate: AtomicU64,
    channels: AtomicU64,
    /// Estéreo intercalado (L, R) na taxa da placa.
    ring: Mutex<VecDeque<f32>>,
    generation: AtomicU64,
    playing: AtomicBool,
    /// O FFmpeg desta reprodução terminou (fim da timeline).
    eof: AtomicBool,
    clock: Mutex<Clock>,
    device_ok: AtomicBool,
    device_error: Mutex<Option<String>>,
    ready: Mutex<bool>,
    ready_cv: Condvar,
}

impl Shared {
    fn rate(&self) -> f64 {
        self.rate.load(Ordering::Relaxed).max(8000) as f64
    }
}

fn shared() -> &'static Arc<Shared> {
    static SHARED: OnceLock<Arc<Shared>> = OnceLock::new();
    SHARED.get_or_init(|| {
        let s = Arc::new(Shared {
            rate: AtomicU64::new(48000),
            channels: AtomicU64::new(2),
            ring: Mutex::new(VecDeque::new()),
            generation: AtomicU64::new(0),
            playing: AtomicBool::new(false),
            eof: AtomicBool::new(false),
            clock: Mutex::new(Clock {
                origin: 0.0,
                played: 0,
                skip: 0,
                started: false,
                released: false,
                cb_at: None,
                cb_played: 0,
                latency: 0.0,
            }),
            device_ok: AtomicBool::new(false),
            device_error: Mutex::new(None),
            ready: Mutex::new(false),
            ready_cv: Condvar::new(),
        });
        let worker = s.clone();
        let _ = std::thread::Builder::new()
            .name("gcp-preview-audio".into())
            .spawn(move || output_thread(worker));
        // Espera a placa abrir (ou falhar) para saber a taxa antes do primeiro play.
        let mut ready = lock(&s.ready);
        let deadline = Instant::now() + Duration::from_secs(3);
        while !*ready && Instant::now() < deadline {
            ready = s
                .ready_cv
                .wait_timeout(ready, Duration::from_millis(100))
                .map(|(g, _)| g)
                .unwrap_or_else(|e| e.into_inner().0);
        }
        drop(ready);
        s
    })
}

/// Escreve `frames` quadros no buffer de saída (`channels` canais) a partir do estéreo do mixer.
fn fill(s: &Shared, out: &mut [f32], channels: usize, latency: Option<Duration>) {
    let frames = out.len() / channels.max(1);
    out.fill(0.0);
    if !s.playing.load(Ordering::Acquire) {
        return;
    }
    let Ok(mut ring) = s.ring.try_lock() else {
        // O alimentador está mexendo no buffer: este pedaço sai em silêncio e é descontado.
        let mut c = lock(&s.clock);
        if c.started {
            c.cb_at = Some(Instant::now());
            c.cb_played = c.played;
            c.played += frames as u64;
            c.skip += frames as u64;
        }
        return;
    };
    let mut c = lock(&s.clock);
    if let Some(l) = latency {
        // O driver informa o atraso do pedaço atual, que varia com o enchimento do buffer
        // da placa: a média móvel dá um relógio estável sem perder a latência real.
        let l = l.as_secs_f64().min(1.0);
        c.latency = if c.latency <= 0.0 { l } else { c.latency * 0.95 + l * 0.05 };
    }
    if !c.started {
        let enough = ring.len() / 2 >= (START_S * s.rate()) as usize || s.eof.load(Ordering::Acquire);
        if !(c.released && enough) {
            return;
        }
        c.started = true;
    }
    // Descarta o som que deveria ter tocado durante uma falta anterior.
    let drop_n = (c.skip as usize).min(ring.len() / 2);
    ring.drain(..drop_n * 2);
    c.skip -= drop_n as u64;
    let available = ring.len() / 2;
    let take = available.min(frames);
    for (i, frame) in out.chunks_mut(channels.max(1)).take(take).enumerate() {
        let _ = i;
        let l = ring.pop_front().unwrap_or(0.0);
        let r = ring.pop_front().unwrap_or(0.0);
        match frame.len() {
            1 => frame[0] = 0.5 * (l + r),
            _ => {
                frame[0] = l;
                frame[1] = r;
            }
        }
    }
    if take < frames && !s.eof.load(Ordering::Acquire) {
        c.skip += (frames - take) as u64;
    }
    c.cb_at = Some(Instant::now());
    c.cb_played = c.played;
    c.played += frames as u64;
}

fn output_thread(s: Arc<Shared>) {
    let opened = (|| -> R<cpal::Stream> {
        let host = cpal::default_host();
        let device = host.default_output_device().ok_or("nenhuma saída de áudio")?;
        let config = device.default_output_config().map_err(|e| e.to_string())?;
        let rate = config.sample_rate().0;
        let channels = config.channels() as usize;
        s.rate.store(rate as u64, Ordering::Relaxed);
        s.channels.store(channels as u64, Ordering::Relaxed);
        let err_s = s.clone();
        let on_err = move |e: cpal::StreamError| {
            *lock(&err_s.device_error) = Some(e.to_string());
            err_s.device_ok.store(false, Ordering::Release);
        };
        let stream_config: cpal::StreamConfig = config.clone().into();
        let latency_of = |info: &cpal::OutputCallbackInfo| {
            let ts = info.timestamp();
            ts.playback.duration_since(&ts.callback)
        };
        let stream = match config.sample_format() {
            cpal::SampleFormat::F32 => {
                let s2 = s.clone();
                device.build_output_stream(
                    &stream_config,
                    move |out: &mut [f32], info: &cpal::OutputCallbackInfo| fill(&s2, out, channels, latency_of(info)),
                    on_err,
                    None,
                )
            }
            cpal::SampleFormat::I16 => {
                let s2 = s.clone();
                let mut tmp: Vec<f32> = Vec::new();
                device.build_output_stream(
                    &stream_config,
                    move |out: &mut [i16], info: &cpal::OutputCallbackInfo| {
                        tmp.resize(out.len(), 0.0);
                        fill(&s2, &mut tmp, channels, latency_of(info));
                        for (o, v) in out.iter_mut().zip(&tmp) {
                            *o = (v.clamp(-1.0, 1.0) * i16::MAX as f32) as i16;
                        }
                    },
                    on_err,
                    None,
                )
            }
            cpal::SampleFormat::I32 => {
                let s2 = s.clone();
                let mut tmp: Vec<f32> = Vec::new();
                device.build_output_stream(
                    &stream_config,
                    move |out: &mut [i32], info: &cpal::OutputCallbackInfo| {
                        tmp.resize(out.len(), 0.0);
                        fill(&s2, &mut tmp, channels, latency_of(info));
                        for (o, v) in out.iter_mut().zip(&tmp) {
                            *o = (v.clamp(-1.0, 1.0) as f64 * i32::MAX as f64) as i32;
                        }
                    },
                    on_err,
                    None,
                )
            }
            other => return Err(format!("formato de saída não suportado: {other:?}")),
        }
        .map_err(|e| e.to_string())?;
        stream.play().map_err(|e| e.to_string())?;
        Ok(stream)
    })();
    let stream = match opened {
        Ok(stream) => {
            s.device_ok.store(true, Ordering::Release);
            crate::preview::debug_line(&format!(
                "audio output open: {} Hz, {} canais",
                s.rate.load(Ordering::Relaxed),
                s.channels.load(Ordering::Relaxed)
            ));
            Some(stream)
        }
        Err(e) => {
            crate::preview::debug_line(&format!("audio output unavailable: {e}"));
            *lock(&s.device_error) = Some(e);
            None
        }
    };
    {
        *lock(&s.ready) = true;
        s.ready_cv.notify_all();
    }
    // O stream não pode mudar de thread: esta thread o mantém aberto enquanto o app viver.
    let _keep = stream;
    loop {
        std::thread::park_timeout(Duration::from_secs(3600));
    }
}

/// Alimenta o buffer com o PCM do FFmpeg desta reprodução até o fim ou até outra reprodução.
fn feeder(s: Arc<Shared>, generation: u64, mut child: std::process::Child) {
    let Some(mut out) = child.stdout.take() else { return };
    let lead = (LEAD_S * s.rate()) as usize * 2;
    let mut bytes = vec![0u8; 16384];
    let mut carry: Vec<u8> = Vec::new();
    loop {
        if s.generation.load(Ordering::Acquire) != generation {
            break;
        }
        if lock(&s.ring).len() >= lead {
            std::thread::sleep(Duration::from_millis(5));
            continue;
        }
        let n = match out.read(&mut bytes) {
            Ok(0) | Err(_) => break,
            Ok(n) => n,
        };
        carry.extend_from_slice(&bytes[..n]);
        let whole = carry.len() / 4 * 4;
        let samples: Vec<f32> = carry[..whole]
            .chunks_exact(4)
            .map(|b| f32::from_le_bytes([b[0], b[1], b[2], b[3]]))
            .collect();
        carry.drain(..whole);
        if s.generation.load(Ordering::Acquire) != generation {
            break;
        }
        lock(&s.ring).extend(samples);
    }
    if s.generation.load(Ordering::Acquire) == generation {
        s.eof.store(true, Ordering::Release);
    }
    let _ = child.kill();
    let _ = child.wait();
}

/// Comando do FFmpeg que mixa `clips` (início relativo à agulha) em PCM estéreo na taxa da placa.
pub(crate) fn mix_command(clips: &[AudioClipSpec], total: f64, rate: u32) -> R<std::process::Command> {
    let mut cmd = ffmpeg_cmd()?;
    cmd.args(["-hide_banner", "-loglevel", "error", "-nostdin"]);
    for c in clips {
        cmd.args(audio_input_args(c, AudioMode::Preview));
    }
    let (graph, label) = build_audio_graph_mode(clips, 0, total, AudioMode::Preview).ok_or("sem áudio")?;
    cmd.args(["-filter_complex", &graph, "-map", &label])
        .args(["-f", "f32le", "-ac", "2", "-ar", &rate.to_string(), "pipe:1"])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    Ok(cmd)
}

/// Saída de áudio própria disponível (há placa de som e ela abriu).
#[tauri::command]
pub fn preview_audio_available() -> bool {
    shared().device_ok.load(Ordering::Acquire)
}

/// Prepara o som a partir de `origin` (tempo da timeline). `hold`: só começa a tocar depois de
/// `preview_audio_go` (pré-rolagem de imagem); sem `hold` começa assim que houver som.
#[tauri::command]
pub async fn preview_audio_play(clips: Vec<AudioClipSpec>, origin: f64, total: f64, hold: Option<bool>) -> R<()> {
    let s = shared().clone();
    if !s.device_ok.load(Ordering::Acquire) {
        return Err(lock(&s.device_error).clone().unwrap_or_else(|| "saída de áudio indisponível".into()));
    }
    let generation = s.generation.fetch_add(1, Ordering::AcqRel) + 1;
    s.playing.store(false, Ordering::Release);
    lock(&s.ring).clear();
    {
        let mut c = lock(&s.clock);
        c.origin = origin.max(0.0);
        c.played = 0;
        c.skip = 0;
        c.started = false;
        c.released = !hold.unwrap_or(false);
        c.cb_at = None;
        c.cb_played = 0;
    }
    let clips: Vec<AudioClipSpec> = clips
        .into_iter()
        .filter(|c| std::path::Path::new(&c.path).is_file() && c.duration > 0.0)
        .collect();
    s.eof.store(clips.is_empty(), Ordering::Release);
    s.playing.store(true, Ordering::Release);
    if clips.is_empty() {
        return Ok(());
    }
    let rate = s.rate.load(Ordering::Relaxed) as u32;
    let child = tauri::async_runtime::spawn_blocking(move || -> R<std::process::Child> {
        mix_command(&clips, total.max(0.1), rate)?
            .spawn()
            .map_err(|e| format!("Não foi possível iniciar o FFmpeg: {e}"))
    })
    .await
    .map_err(|e| e.to_string())??;
    if s.generation.load(Ordering::Acquire) != generation {
        let mut child = child;
        let _ = child.kill();
        let _ = child.wait();
        return Ok(());
    }
    std::thread::Builder::new()
        .name("gcp-preview-audio-feed".into())
        .spawn(move || feeder(s, generation, child))
        .map_err(|e| e.to_string())?;
    Ok(())
}

/// Libera o som preparado com `hold` (o primeiro quadro da posição já está pronto).
#[tauri::command]
pub fn preview_audio_go() {
    lock(&shared().clock).released = true;
}

#[tauri::command]
pub fn preview_audio_stop() {
    let s = shared();
    s.generation.fetch_add(1, Ordering::AcqRel);
    s.playing.store(false, Ordering::Release);
    lock(&s.ring).clear();
    lock(&s.clock).started = false;
}

#[derive(serde::Serialize)]
pub struct AudioPosition {
    /// Tempo da timeline do som que está saindo agora (já descontada a latência).
    pub time: f64,
    /// O som desta reprodução já começou a tocar.
    pub started: bool,
    /// Há som suficiente para começar (útil durante a pré-rolagem).
    pub ready: bool,
    pub latency: f64,
    pub ok: bool,
}

#[tauri::command]
pub fn preview_audio_position() -> AudioPosition {
    let s = shared();
    let rate = s.rate();
    let buffered = lock(&s.ring).len() / 2;
    let c = lock(&s.clock);
    let ready = buffered as f64 >= START_S * rate || s.eof.load(Ordering::Acquire);
    let time = match (c.started, c.cb_at) {
        (true, Some(at)) => {
            let since = at.elapsed().as_secs_f64() * rate;
            let frames = (c.cb_played as f64 + since).min(c.played as f64);
            c.origin + (frames / rate - c.latency).max(0.0)
        }
        _ => c.origin,
    };
    AudioPosition { time, started: c.started, ready, latency: c.latency, ok: s.device_ok.load(Ordering::Acquire) }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// O mixer da prévia começa no ponto da agulha e põe o bipe exatamente no tempo da imagem.
    #[test]
    fn preview_mix_starts_at_the_needle_with_the_beep_on_time() {
        // Bipe de 1 kHz em t = 1,0 s, vídeo começando 0,133 s depois do áudio (como gravadores de tela).
        let out = std::env::temp_dir().join("gcp-preview-mix-test.mkv");
        let ok = ffmpeg_cmd()
            .unwrap()
            .args(["-y", "-loglevel", "error", "-itsoffset", "0.133", "-f", "lavfi", "-i", "color=black:s=64x36:r=30:d=3"])
            .args(["-f", "lavfi", "-i", "aevalsrc='if(between(t,1.0,1.05),sin(2*PI*1000*t),0)':s=48000:d=3"])
            .args(["-map", "0:v", "-map", "1:a", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac"])
            .arg(&out)
            .status()
            .map(|s| s.success())
            .unwrap_or(false);
        if !ok {
            return;
        }
        let path = out.to_string_lossy().to_string();
        // No tempo de vídeo (1º quadro = 0) o bipe está em 1,0 − 0,133 = 0,867 s.
        for (trim, start, expected) in [(0.5, 0.0, 0.367), (0.2, 0.25, 0.917)] {
            let clip = AudioClipSpec {
                path: path.clone(),
                start,
                trim_start: trim,
                duration: 2.0,
                speed: 1.0,
                volume: 1.0,
                pan: 0.0,
                fade_in: 0.0,
                fade_out: 0.0,
                noise_reduction: 0.0,
                reverb: 0.0,
                eq_low: 0.0,
                eq_mid: 0.0,
                eq_high: 0.0,
                reversed: false,
                normalize_lufs: false,
                lufs_gain: 1.0,
                compressor: false,
                voice_isolation: false,
                duck_gain: 0.25,
                duck_intervals: vec![],
            };
            let bytes = mix_command(&[clip], 2.5, 48000).unwrap().output().unwrap().stdout;
            let samples: Vec<f32> = bytes.chunks_exact(4).map(|b| f32::from_le_bytes([b[0], b[1], b[2], b[3]])).collect();
            let first = samples.iter().position(|v| v.abs() > 0.3).expect("bipe") / 2;
            let at = first as f64 / 48000.0;
            assert!((at - expected).abs() < 0.003, "trim {trim}, início {start}: bipe em {at:.4}, esperado {expected}");
        }
    }
}
