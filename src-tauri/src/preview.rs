//! Servidor de quadros da prévia.
//!
//! A prévia não depende mais do `<video>` da WebView para mostrar a imagem no desktop. Cada fonte
//! de vídeo da timeline ganha um fio próprio com um FFmpeg que decodifica em sequência, já no
//! tamanho da prévia, e guarda os quadros em JPEG num cache limitado. A interface pede o quadro de
//! um índice (tempo × taxa de quadros) e recebe exatamente aquele quadro:
//!
//! - avançar alguns segundos reaproveita o decodificador aberto, sem nova busca;
//! - voltar ou saltar reinicia o FFmpeg um pouco antes do alvo, e os quadros vizinhos ficam no
//!   cache para as setas e para o retorno a pontos já visitados;
//! - o pedido mais recente vence: pedidos que ficaram para trás voltam vazios na hora;
//! - durante a reprodução o fio decodifica adiante da agulha, então o corte para outro arquivo
//!   encontra os primeiros quadros prontos.
//!
//! Nada disso roda no fio da interface: cada fonte tem o seu, e o FFmpeg usa os próprios.

use crate::media::{exact_frame_args, ffmpeg_cmd};
use std::collections::{BTreeMap, HashMap, VecDeque};
use std::io::Read;
use std::process::{Child, ChildStdout, Stdio};
use std::sync::{Arc, Condvar, Mutex, MutexGuard};
use std::time::{Duration, Instant};

type R<T> = Result<T, String>;

/// Fontes abertas ao mesmo tempo (cada uma é um fio e, quando ativa, um FFmpeg).
const MAX_SOURCES: usize = 12;
/// Limite do cache de JPEGs por fonte.
const CACHE_BYTES: usize = 64 << 20;
/// Uma fonte sem pedidos por este tempo encerra o FFmpeg e o fio.
const IDLE_EXIT: Duration = Duration::from_secs(40);

/// Diagnóstico: `GCP_DEBUG=1 gcp-video-editor` mostra no terminal o que a prévia faz.
pub fn debug_enabled() -> bool {
    static ON: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
    *ON.get_or_init(|| std::env::var_os("GCP_DEBUG").is_some_and(|v| !v.is_empty() && v != "0"))
}

macro_rules! dbg_log {
    ($($arg:tt)*) => {
        if debug_enabled() {
            eprintln!("[gcp-preview] {}", format!($($arg)*));
        }
    };
}

/// Linha de diagnóstico de outro módulo (só com `GCP_DEBUG`).
pub fn debug_line(line: &str) {
    dbg_log!("{line}");
}

/// Linha de diagnóstico vinda da interface. Devolve se o diagnóstico está ligado.
#[tauri::command]
pub fn debug_log(line: Option<String>) -> bool {
    if let Some(line) = line {
        dbg_log!("{line}");
    }
    debug_enabled()
}

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

#[derive(Default)]
pub struct PreviewFrames {
    sources: Mutex<HashMap<String, Arc<Source>>>,
}

struct Source {
    lane: String,
    path: String,
    max_w: u32,
    max_h: u32,
    rate: f64,
    state: Mutex<Shared>,
    cv: Condvar,
}

struct Shared {
    cache: BTreeMap<i64, Arc<Vec<u8>>>,
    bytes: usize,
    /// Índice pedido por último e quantos quadros decodificar adiante dele.
    want: i64,
    ahead: i64,
    seq: u64,
    /// Primeiro índice produzido pelo FFmpeg em execução e o próximo que ele vai entregar.
    start: i64,
    next: i64,
    running: bool,
    /// Primeiro índice depois do fim do arquivo, quando já conhecido.
    end: Option<i64>,
    failed: Option<String>,
    closed: bool,
    touched: Instant,
}

impl Shared {
    fn new() -> Self {
        Shared {
            cache: BTreeMap::new(),
            bytes: 0,
            want: 0,
            ahead: 0,
            seq: 0,
            start: 0,
            next: 0,
            running: false,
            end: None,
            failed: None,
            closed: false,
            touched: Instant::now(),
        }
    }

    /// Último índice que existe no arquivo (quando o fim é conhecido).
    fn last_index(&self) -> Option<i64> {
        self.end.map(|e| e - 1)
    }

    fn frame_for(&self, index: i64) -> Option<Arc<Vec<u8>>> {
        let index = match self.last_index() {
            Some(last) if index > last => last,
            _ => index,
        };
        if index < 0 {
            return None;
        }
        self.cache.get(&index).cloned()
    }

    /// Primeiro quadro que falta entre o pedido e o fim da janela adiante.
    fn first_missing(&self) -> Option<i64> {
        let mut from = self.want.max(0);
        let mut to = from + self.ahead.max(0);
        if let Some(last) = self.last_index() {
            if last < 0 {
                return None;
            }
            from = from.min(last);
            to = to.min(last);
        }
        (from..=to).find(|i| !self.cache.contains_key(i))
    }

    fn insert(&mut self, index: i64, frame: Arc<Vec<u8>>) {
        self.bytes += frame.len();
        if let Some(old) = self.cache.insert(index, frame) {
            self.bytes -= old.len();
        }
        while self.bytes > CACHE_BYTES && self.cache.len() > 1 {
            let (Some((&first, _)), Some((&last, _))) =
                (self.cache.first_key_value(), self.cache.last_key_value())
            else {
                break;
            };
            let victim = if (self.want - first).abs() >= (last - self.want).abs() { first } else { last };
            if let Some(old) = self.cache.remove(&victim) {
                self.bytes -= old.len();
            }
        }
    }
}

struct Decoder {
    child: Child,
    out: ChildStdout,
    /// Últimas linhas de erro do FFmpeg (para explicar uma falha em vez de tomá-la por fim do arquivo).
    errors: Arc<Mutex<VecDeque<String>>>,
    buf: Vec<u8>,
    scan: usize,
    chunk: Vec<u8>,
}

impl Decoder {
    fn spawn(src: &Source, start: i64) -> R<Decoder> {
        let (seek, timing) = exact_frame_args(&src.path, start as f64 / src.rate, src.rate);
        let filter = format!(
            "{timing},scale=w='min(iw,{w})':h='min(ih,{h})':force_original_aspect_ratio=decrease:force_divisible_by=2:flags=fast_bilinear,format=yuvj420p",
            w = src.max_w,
            h = src.max_h,
        );
        // Poucos fios por fonte: o primeiro quadro sai antes (o paralelismo por quadros atrasa a
        // saída) e várias fontes dividem a CPU sem disputa.
        let threads = std::thread::available_parallelism()
            .map(|n| (n.get() / 2).clamp(2, 3))
            .unwrap_or(2)
            .to_string();
        let mut cmd = ffmpeg_cmd()?;
        cmd.args(["-hide_banner", "-loglevel", "error", "-nostdin", "-threads", &threads]);
        if let Some(seek) = &seek {
            cmd.args(["-ss", &seek]);
        }
        cmd.arg("-i")
            .arg(&src.path)
            .args(["-an", "-sn", "-dn", "-vf", &filter])
            .args(["-strict", "unofficial", "-c:v", "mjpeg", "-q:v", "6", "-f", "image2pipe", "pipe:1"])
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        dbg_log!("decoder start lane={} index={} seek={:?} file={}", src.lane, start, seek, src.path);
        let mut child = cmd.spawn().map_err(|e| {
            dbg_log!("ffmpeg spawn error: {e}");
            format!("Não foi possível iniciar o FFmpeg: {e}")
        })?;
        let errors: Arc<Mutex<VecDeque<String>>> = Arc::default();
        if let Some(err) = child.stderr.take() {
            let tag = std::path::Path::new(&src.path).file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
            let sink = errors.clone();
            std::thread::spawn(move || {
                use std::io::BufRead;
                for line in std::io::BufReader::new(err).lines().map_while(Result::ok) {
                    dbg_log!("ffmpeg {tag}: {line}");
                    let mut tail = lock(&sink);
                    if tail.len() == 6 {
                        tail.pop_front();
                    }
                    tail.push_back(line);
                }
            });
        }
        let out = child.stdout.take().ok_or("saída do FFmpeg indisponível")?;
        Ok(Decoder { child, out, errors, buf: Vec::with_capacity(1 << 20), scan: 0, chunk: vec![0; 1 << 16] })
    }

    /// Próximo JPEG completo. O codificador do FFmpeg não grava miniaturas, e nos dados
    /// comprimidos todo FF é seguido de 00 ou de um marcador RSTn: FF D9 só aparece no fim.
    fn next_frame(&mut self) -> Option<Vec<u8>> {
        loop {
            let from = self.scan.saturating_sub(1);
            if let Some(pos) = self.buf[from..].windows(2).position(|w| w == [0xFF, 0xD9]) {
                let end = from + pos + 2;
                self.scan = 0;
                return Some(self.buf.drain(..end).collect());
            }
            self.scan = self.buf.len();
            match self.out.read(&mut self.chunk) {
                Ok(0) | Err(_) => return None,
                Ok(n) => self.buf.extend_from_slice(&self.chunk[..n]),
            }
        }
    }
}

impl Drop for Decoder {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

/// Duração do vídeo em segundos (ffprobe), ou `None` quando não se sabe.
fn video_duration(path: &str) -> Option<f64> {
    let (_, ffprobe) = crate::media::tools()?;
    let out = crate::media::quiet_command(ffprobe)
        .args(["-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1"])
        .arg(path)
        .output()
        .ok()?;
    String::from_utf8_lossy(&out.stdout).trim().parse::<f64>().ok().filter(|d| d.is_finite() && *d > 0.0)
}

enum Step {
    Exit,
    Read,
    Restart(i64),
}

fn worker(src: Arc<Source>) {
    let mut decoder: Option<Decoder> = None;
    let duration = video_duration(&src.path);
    // Avançar até este número de quadros sai mais barato que reiniciar a busca.
    let far = (src.rate * 2.5).max(40.0) as i64;
    let back_jump = (src.rate * 0.5).max(8.0) as i64;
    loop {
        let step = {
            let mut s = lock(&src.state);
            loop {
                if s.closed || s.touched.elapsed() > IDLE_EXIT {
                    s.closed = true;
                    s.running = false;
                    src.cv.notify_all();
                    break Step::Exit;
                }
                if s.failed.is_some() {
                    s = src.cv.wait_timeout(s, Duration::from_secs(5)).map(|(g, _)| g).unwrap_or_else(|e| e.into_inner().0);
                    continue;
                }
                let Some(missing) = s.first_missing() else {
                    s = src.cv.wait_timeout(s, Duration::from_secs(5)).map(|(g, _)| g).unwrap_or_else(|e| e.into_inner().0);
                    continue;
                };
                if s.running && decoder.is_some() && missing >= s.next && missing <= s.next + far {
                    break Step::Read;
                }
                // Para trás (ou fora do trecho aberto): recomeça um pouco antes, deixando os
                // quadros anteriores no cache para a seta esquerda e para o arraste de volta.
                let behind = if s.running && missing < s.start { back_jump } else { 3 };
                break Step::Restart((missing - behind).max(0));
            }
        };
        match step {
            Step::Exit => return,
            Step::Restart(start) => {
                decoder = None;
                match Decoder::spawn(&src, start) {
                    Ok(d) => {
                        decoder = Some(d);
                        let mut s = lock(&src.state);
                        s.start = start;
                        s.next = start;
                        s.running = true;
                    }
                    Err(e) => {
                        dbg_log!("decoder failed lane={} file={}: {e}", src.lane, src.path);
                        let mut s = lock(&src.state);
                        s.failed = Some(e);
                        s.running = false;
                        src.cv.notify_all();
                    }
                }
            }
            Step::Read => {
                let frame = decoder.as_mut().and_then(|d| d.next_frame());
                let stderr_tail = match (&frame, decoder.as_mut()) {
                    (None, Some(d)) => {
                        // Espera o FFmpeg terminar para ler a mensagem de erro inteira.
                        let _ = d.child.wait();
                        std::thread::sleep(Duration::from_millis(20));
                        lock(&d.errors).iter().cloned().collect::<Vec<_>>().join(" | ")
                    }
                    _ => String::new(),
                };
                let mut s = lock(&src.state);
                match frame {
                    Some(bytes) if bytes.len() > 128 => {
                        let index = s.next;
                        s.next += 1;
                        s.insert(index, Arc::new(bytes));
                    }
                    _ => {
                        dbg_log!("decoder ended lane={} start={} next={} file={}", src.lane, s.start, s.next, src.path);
                        // Parar longe do fim conhecido do arquivo é falha do FFmpeg, não fim do vídeo:
                        // tomá-la por fim deixava a prévia sem imagem para sempre.
                        let stopped_at = s.next as f64 / src.rate;
                        let early = duration.is_some_and(|d| stopped_at < d - 1.0);
                        if early || (duration.is_none() && s.next == s.start && !stderr_tail.is_empty()) {
                            let why = if stderr_tail.is_empty() { "sem mensagem".to_string() } else { stderr_tail };
                            dbg_log!("decoder FAILED early at {stopped_at:.3}s of {duration:?} file={}: {why}", src.path);
                            s.failed = Some(format!("O FFmpeg parou antes do fim do vídeo: {why}"));
                            s.running = false;
                            decoder = None;
                            src.cv.notify_all();
                            continue;
                        }
                        if s.next == s.start {
                            if s.start == 0 {
                                s.failed = Some("O FFmpeg não decodificou nenhum quadro deste arquivo.".into());
                            } else {
                                // A busca passou do fim: o último quadro existe antes de `start`.
                                let end = s.end.map_or(s.start, |e| e.min(s.start));
                                s.end = Some(end);
                            }
                        } else {
                            s.end = Some(s.next);
                        }
                        s.running = false;
                        decoder = None;
                    }
                }
                src.cv.notify_all();
            }
        }
    }
}

impl PreviewFrames {
    fn source(&self, lane: &str, path: &str, max_w: u32, max_h: u32, rate: f64) -> R<Arc<Source>> {
        let key = format!("{lane}\u{1f}{path}\u{1f}{max_w}x{max_h}@{rate:.4}");
        let mut sources = lock(&self.sources);
        sources.retain(|_, s| !lock(&s.state).closed);
        if let Some(src) = sources.get(&key) {
            return Ok(src.clone());
        }
        if !std::path::Path::new(path).is_file() {
            return Err("Arquivo de vídeo não encontrado.".into());
        }
        // Uma fonte nova substitui o mesmo trajeto em outro tamanho e, no limite, a mais antiga.
        let replaced: Vec<String> = sources
            .iter()
            .filter(|(_, s)| s.lane == lane && s.path == path)
            .map(|(k, _)| k.clone())
            .collect();
        for k in replaced {
            if let Some(old) = sources.remove(&k) {
                close(&old);
            }
        }
        while sources.len() >= MAX_SOURCES {
            let Some(oldest) = sources
                .iter()
                .min_by_key(|(_, s)| lock(&s.state).touched)
                .map(|(k, _)| k.clone())
            else {
                break;
            };
            if let Some(old) = sources.remove(&oldest) {
                close(&old);
            }
        }
        let src = Arc::new(Source {
            lane: lane.to_string(),
            path: path.to_string(),
            max_w: max_w.clamp(16, 3840),
            max_h: max_h.clamp(16, 2160),
            rate,
            state: Mutex::new(Shared::new()),
            cv: Condvar::new(),
        });
        let worker_src = src.clone();
        std::thread::Builder::new()
            .name("gcp-preview-decoder".into())
            .spawn(move || worker(worker_src))
            .map_err(|e| e.to_string())?;
        sources.insert(key, src.clone());
        Ok(src)
    }
}

fn close(src: &Source) {
    lock(&src.state).closed = true;
    src.cv.notify_all();
}

/// Pede o quadro `index` (tempo do arquivo × `rate`) e espera por ele até `wait_ms`.
/// Quando `anchor` é informado (reprodução/pré-aquecimento), `s.want` acompanha a agulha em vez
/// de saltar adiante em pedidos paralelos, evitando pular quadros ou reiniciar o FFmpeg à toa.
/// Resposta vazia: o pedido foi superado por outro mais recente ou o tempo acabou.
fn request(src: &Source, index: i64, anchor: Option<i64>, ahead: i64, wait: Duration) -> R<Vec<u8>> {
    let deadline = Instant::now() + wait;
    let mut s = lock(&src.state);
    if let Some(err) = &s.failed {
        return Err(err.clone());
    }
    s.touched = Instant::now();
    let max_ahead = (src.rate * 4.0) as i64;
    let base = anchor.unwrap_or(index).max(0);
    let needed_ahead = ((index - base).max(0) + ahead.max(0)).clamp(0, max_ahead);
    let mine = if anchor.is_some() {
        // Reprodução/pré-aquecimento: pedidos paralelos dentro da janela atual não derrubam uns aos outros.
        let in_same_window = base >= s.want && base <= s.want + s.ahead;
        if base != s.want {
            if !in_same_window || base > s.want {
                s.seq += 1;
                s.want = base;
            }
            s.ahead = needed_ahead.max(ahead.clamp(0, max_ahead));
        } else {
            s.ahead = s.ahead.max(needed_ahead);
        }
        s.seq
    } else {
        // Scrubbing pausado: o último ponto pedido sempre vence imediatamente.
        s.seq += 1;
        s.want = base;
        s.ahead = needed_ahead;
        s.seq
    };
    src.cv.notify_all();
    loop {
        if let Some(frame) = s.frame_for(index) {
            return Ok(frame.as_ref().clone());
        }
        if let Some(err) = &s.failed {
            return Err(err.clone());
        }
        let floor = if s.running { s.start.min(s.want) } else { s.want };
        let reachable = index >= floor && index <= s.want + s.ahead;
        if s.closed || (s.seq != mine && !reachable) {
            return Ok(Vec::new());
        }
        let now = Instant::now();
        if now >= deadline {
            return Ok(Vec::new());
        }
        s = src
            .cv
            .wait_timeout(s, deadline - now)
            .map(|(g, _)| g)
            .unwrap_or_else(|e| e.into_inner().0);
    }
}

/// JPEG do quadro pedido para a prévia (vazio quando superado ou fora do tempo de espera).
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn preview_frame(
    webview: tauri::Webview,
    state: tauri::State<'_, PreviewFrames>,
    lane: String,
    path: String,
    max_width: u32,
    max_height: u32,
    rate: f64,
    index: i64,
    anchor: Option<i64>,
    ahead: Option<i64>,
    wait_ms: Option<u64>,
) -> R<tauri::ipc::Response> {
    let rate = if rate.is_finite() { rate.clamp(1.0, 120.0) } else { 30.0 };
    // Cada janela (editor e prévia destacada no outro monitor) tem os próprios decodificadores:
    // tamanhos diferentes não se substituem e a liberação de uma não encerra os da outra.
    let lane = window_lane(webview.label(), &lane);
    let src = state.source(&lane, &path, max_width, max_height, rate).inspect_err(|e| {
        dbg_log!("preview_frame source error lane={lane} file={path}: {e}");
    })?;
    let wait = Duration::from_millis(wait_ms.unwrap_or(4000).min(15000));
    let bytes = tauri::async_runtime::spawn_blocking(move || {
        request(&src, index, anchor, ahead.unwrap_or(6), wait)
    })
        .await
        .map_err(|e| e.to_string())??;
    Ok(tauri::ipc::Response::new(bytes))
}

fn window_lane(window: &str, lane: &str) -> String {
    format!("{window}\u{1e}{lane}")
}

/// Encerra as fontes cujas pistas não estão mais na timeline visível.
#[tauri::command]
pub fn preview_release(webview: tauri::Webview, state: tauri::State<'_, PreviewFrames>, keep: Vec<String>) {
    let prefix = window_lane(webview.label(), "");
    let keep: Vec<String> = keep.iter().map(|k| window_lane(webview.label(), k)).collect();
    let mut sources = lock(&state.sources);
    sources.retain(|_, s| {
        let alive = !s.lane.starts_with(&prefix) || keep.iter().any(|k| *k == s.lane);
        if !alive {
            close(s);
        }
        alive
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    /// Vídeo com GOP longo e B-frames (como um MKV de câmera), 2 s a 30 qps.
    fn sample() -> Option<PathBuf> {
        let out = std::env::temp_dir().join("gcp-preview-frames-test.mkv");
        let ok = ffmpeg_cmd()
            .ok()?
            .args(["-y", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=s=320x180:r=30:d=2"])
            .args(["-c:v", "libx264", "-g", "300", "-bf", "3", "-pix_fmt", "yuv420p"])
            .arg(&out)
            .status()
            .ok()?
            .success();
        ok.then_some(out)
    }

    fn open(path: &std::path::Path) -> Arc<Source> {
        let src = Arc::new(Source {
            lane: "t".into(),
            path: path.to_string_lossy().to_string(),
            max_w: 160,
            max_h: 90,
            rate: 30.0,
            state: Mutex::new(Shared::new()),
            cv: Condvar::new(),
        });
        let w = src.clone();
        std::thread::spawn(move || worker(w));
        src
    }

    #[test]
    fn serves_exact_frames_forward_backward_and_past_the_end() {
        let Some(path) = sample() else { return };
        let src = open(&path);
        let wait = Duration::from_secs(10);
        let mut frames = Vec::new();
        for i in [0, 1, 2, 30, 31, 45, 44, 43, 10, 59] {
            let f = request(&src, i, None, 4, wait).unwrap();
            assert!(f.len() > 128 && f[..2] == [0xFF, 0xD8] && f[f.len() - 2..] == [0xFF, 0xD9], "quadro {i}");
            frames.push((i, f));
        }
        // Cada índice tem a sua imagem; o mesmo índice pedido de novo vem do cache, idêntico.
        for (k, (i, f)) in frames.iter().enumerate() {
            for (j, g) in frames.iter().skip(k + 1).map(|(j, g)| (j, g)) {
                assert_eq!(i == j, f == g, "quadros {i} e {j}");
            }
        }
        let again = request(&src, 44, None, 0, wait).unwrap();
        assert_eq!(again, frames.iter().find(|(i, _)| *i == 44).unwrap().1);
        // Depois do fim fica o último quadro do arquivo.
        let tail = request(&src, 200, None, 0, wait).unwrap();
        assert_eq!(tail, request(&src, 59, None, 0, wait).unwrap());
        // Um pedido superado por outro distante volta vazio em vez de segurar a fila.
        let s2 = src.clone();
        let old = std::thread::spawn(move || request(&s2, 5, None, 0, Duration::from_secs(10)));
        std::thread::sleep(Duration::from_millis(2));
        let _ = request(&src, 50, None, 0, wait);
        let _ = old.join().unwrap().unwrap();
        // Pedidos paralelos de reprodução com o mesmo anchor entregam TODOS os quadros (incluindo o primeiro!).
        let handles: Vec<_> = (20..26)
            .map(|idx| {
                let s = src.clone();
                std::thread::spawn(move || (idx, request(&s, idx, Some(20), 15, wait).unwrap()))
            })
            .collect();
        for handle in handles {
            let (idx, bytes) = handle.join().unwrap();
            assert!(bytes.len() > 128 && bytes[..2] == [0xFF, 0xD8], "pedido paralelo pulou quadro {idx}");
        }
        close(&src);
    }
}

#[cfg(test)]
mod timing_tests {
    use crate::media::{exact_frame_args, ffmpeg_cmd};
    use std::process::Stdio;

    /// MKV com áudio AAC (o contêiner começa antes do vídeo); o quadro n tem luminância 16 + 7·(n mod 30).
    fn sample() -> Option<std::path::PathBuf> {
        let out = std::env::temp_dir().join("gcp-exact-frame-test.mkv");
        let ok = ffmpeg_cmd()
            .ok()?
            .args(["-y", "-loglevel", "error", "-f", "lavfi", "-i"])
            .arg("nullsrc=s=64x36:r=30:d=4,geq=lum='mod(N\\,30)*7+16':cb=128:cr=128")
            .args(["-f", "lavfi", "-i", "sine=f=440:d=4", "-c:v", "libx264", "-g", "120", "-bf", "3"])
            .args(["-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest"])
            .arg(&out)
            .status()
            .ok()?
            .success();
        ok.then_some(out)
    }

    fn frames(path: &str, origin: f64, count: usize) -> Vec<f64> {
        let (seek, timing) = exact_frame_args(path, origin, 30.0);
        let mut cmd = ffmpeg_cmd().unwrap();
        cmd.args(["-v", "error"]);
        if let Some(seek) = seek {
            cmd.args(["-ss", &seek]);
        }
        let out = cmd
            .arg("-i")
            .arg(path)
            .args(["-an", "-vf", &format!("{timing},format=gray"), "-frames:v", &count.to_string(), "-f", "rawvideo", "-"])
            .stderr(Stdio::null())
            .output()
            .unwrap();
        out.stdout
            .chunks(64 * 36)
            .map(|f| (f.iter().map(|&v| v as f64).sum::<f64>() / f.len() as f64) / (7.0 * 255.0 / 219.0))
            .collect()
    }

    #[test]
    fn output_frame_j_is_source_frame_origin_plus_j() {
        let Some(path) = sample() else { return };
        let path = path.to_string_lossy().to_string();
        for first in [0i64, 1, 31, 69, 90] {
            let got = frames(&path, first as f64 / 30.0, 4);
            assert_eq!(got.len(), 4, "origem {first}");
            for (j, n) in got.iter().enumerate() {
                let expected = ((first + j as i64) % 30) as f64;
                assert!((n - expected).abs() < 0.3, "origem {first}: saída {j} mostrou o quadro {n:.2}, esperado {expected}");
            }
        }
    }
}
