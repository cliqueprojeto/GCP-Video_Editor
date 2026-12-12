// Picture/sound sync in the preview, run inside the desktop app by tests/desktop/bench.mjs
// (GCP_BENCH_SCRIPT=av-sync.js). Videos of different formats back to back, two of them with the
// sound detached to the audio track; play, pause, jumps forward and back while playing and a slow
// drag of the needle. Every 100 ms while playing (after settling), each active reader's position is
// compared with the time the needle asks for, and the detached sound with its own video.
import { useEditorStore } from '../../src/store/editorStore';
import { audioEngine } from '../../src/lib/audioEngine';

const report = (r) => fetch('/bench-result?r=' + encodeURIComponent(r));
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const state = () => useEditorStore.getState();

async function until(check, what, ms = 90000) {
  const end = performance.now() + ms;
  while (!(await check())) {
    if (performance.now() > end) throw Error('Tempo esgotado: ' + what);
    await wait(100);
  }
}

function mediaTimeFor(clip, t) {
  const speed = clip.speed || 1;
  return (clip.trimStart || 0) + Math.max(0, (t - clip.start) * speed);
}

const samples = { video: [], audio: [], av: [], shown: [] };
const diag = [];
/** Media time of the frame each video element last presented (what the compositor can draw). */
const presented = new WeakMap();
function watchFrames(video) {
  if (presented.has(video) || !video.requestVideoFrameCallback) return;
  presented.set(video, null);
  const cb = (_now, meta) => {
    presented.set(video, { media: meta.mediaTime, at: performance.now() });
    video.requestVideoFrameCallback(cb);
  };
  video.requestVideoFrameCallback(cb);
}
let settledAfter = 0;
let phase = '';

const trace = [];
const playErrors = [];
const realPlay = HTMLMediaElement.prototype.play;
HTMLMediaElement.prototype.play = function () {
  const p = realPlay.call(this);
  p.catch((err) => {
    if (playErrors.length < 8) playErrors.push(`${this.localName} ${err?.name}: ${String(err?.message).slice(0, 90)} muted=${this.muted}`);
  });
  return p;
};
function traceDetached() {
  const { playing, playhead, project } = state();
  if (trace.length > 400) return;
  const clips = project.clips.filter((c) => new RegExp(window.__traceClip || "vertical25").test(c.name) && playhead >= c.start && playhead <= c.start + c.duration);
  if (clips.length < 2) return;
  const parts = clips.map((c) => {
    const el = window.__gcpPreview?.readers?.get(c.id);
    if (!el) return `${c.kind}:sem leitor`;
    const extra = c.kind !== 'video' && (trace.length < 3 || /do início/.test(phase) && trace.length % 6 === 0)
      ? ` <${el.localName} ${String(el.getAttribute('data-src')).slice(-60)} net${el.networkState} buf${el.buffered.length ? el.buffered.end(el.buffered.length - 1).toFixed(1) : '-'} dur${el.duration?.toFixed?.(2)} err${el.error?.code ?? 0}>`
      : '';
    return extra + `${c.kind}:${((el.currentTime - mediaTimeFor(c, playhead)) * 1000).toFixed(0)}ms` +
      `${el.paused ? ' P' : ''}${el.seeking ? ' S' : ''} rs${el.readyState} rate${el.playbackRate}${el.muted ? ' mudo' : ''}`;
  });
  trace.push(`${phase.slice(0, 12)} t=${playhead.toFixed(2)} ${parts.join(' | ')}`);
}

function sample() {
  traceDetached();
  const { playing, playhead, project } = state();
  if (!playing || performance.now() < settledAfter) return;
  const byId = new Map(project.clips.map((c) => [c.id, c]));
  const at = new Map();
  for (const [clipId, el] of window.__gcpPreview?.readers ?? []) {
    if (!(el instanceof HTMLMediaElement) || el.readyState < 2) continue;
    const clip = byId.get(clipId);
    if (!clip || playhead < clip.start + 0.15 || playhead > clip.start + clip.duration - 0.15) continue;
    const dev = (el.currentTime - mediaTimeFor(clip, playhead)) * 1000;
    const kind = clip.kind === 'video' ? 'video' : 'audio';
    samples[kind].push({ dev, phase, clip: clip.name });
    at.set(clip.assetId + ':' + kind, el.currentTime - mediaTimeFor(clip, playhead));
    if (el instanceof HTMLVideoElement && kind === 'video') {
      watchFrames(el);
      const p = presented.get(el);
      if (p && performance.now() - p.at < 120) {
        samples.shown.push({ dev: (p.media - mediaTimeFor(clip, playhead)) * 1000, phase, clip: clip.name });
      }
      if (diag.length < 12) {
        diag.push(`${clip.name.slice(0, 14)} grafo=${audioEngine.hasClip(clip.id)} atraso=${((audioEngine.getOutputDelay(performance.now()) ?? -1) * 1000).toFixed(0)}ms ` +
          `muted=${el.muted} cur−agulha=${dev.toFixed(0)}ms quadro−agulha=${p ? ((p.media - mediaTimeFor(clip, playhead)) * 1000).toFixed(0) : '?'}ms`);
      }
    }
  }
  for (const [key, v] of at) {
    if (!key.endsWith(':video')) continue;
    const a = at.get(key.replace(':video', ':audio'));
    if (a !== undefined) samples.av.push({ dev: (v - a) * 1000, phase });
  }
}

function stats(list) {
  if (!list.length) return 'sem amostras';
  const abs = list.map((s) => Math.abs(s.dev)).sort((x, y) => x - y);
  const mean = list.reduce((n, s) => n + s.dev, 0) / list.length;
  const p95 = abs[Math.floor(abs.length * 0.95)];
  return `n=${list.length} média ${mean.toFixed(0)} ms, p95 |${p95.toFixed(0)}| ms, máx |${abs[abs.length - 1].toFixed(0)}| ms`;
}

async function play(ms, label) {
  phase = label;
  state().setPlaying(true);
  settledAfter = performance.now() + 400;
  await wait(ms);
}

async function jump(time, label, ms) {
  // What a click on the ruler does while playing: pause, move the needle, resume.
  state().setPlaying(false);
  state().setPlayhead(time);
  await wait(60);
  await play(ms, label);
}

async function main() {
  window.__traceClip = new URLSearchParams(location.search).get('trace') || (await (await fetch('/bench-config')).json()).only || 'vertical25';
  const cfg = await (await fetch('/bench-config')).json();
  await until(() => state().hardwareDetected.ffmpegAvailable, 'detecção do FFmpeg');
  state().newProject();
  state().updateHardwareSettings({ optimizeOnImport: 'auto', previewEngine: cfg.engine });
  await state().importLocalPaths(cfg.videos, true);
  await until(() => state().project.clips.filter((c) => c.kind === 'video').length >= cfg.videos.length, 'importação');

  // 3 s of each video, back to back.
  const { project } = state();
  let t = 0;
  const each = 3;
  const clips = project.clips.map((c) => {
    if (c.kind !== 'video') return c;
    const clip = { ...c, start: t, duration: Math.min(each, c.sourceDuration - 0.5), trimStart: 0.5 };
    t += clip.duration;
    return clip;
  });
  useEditorStore.setState({ project: { ...project, clips } });
  const videos = state().project.clips.filter((c) => c.kind === 'video');
  // Detach the sound of the clips whose audio starts away from the video, and of the AV1 one.
  for (const v of videos.filter((c) => /vertical25|Kablitz/.test(c.name))) state().detachAudio(v.id);
  await until(() => !document.querySelector('.media-prep-chip, .media-prep-head'), 'preparo da mídia', 120000);
  const t0 = performance.now();
  const detachedAssets = new Set(state().project.clips.filter((c) => c.audioDetached).map((c) => c.assetId));
  await until(() => state().project.assets.every((a) => !detachedAssets.has(a.id) || a.audioPath), 'cópia de áudio', 60000);
  await report(`cópias de áudio dos clipes separados prontas em ${((performance.now() - t0) / 1000).toFixed(1)} s`);
  await wait(1500);

  const timer = setInterval(sample, 100);
  state().setPlayhead(0);
  await wait(800);
  await play(4000, 'play contínuo atravessando corte');
  state().setPlaying(false);
  await wait(500);
  await play(2000, 'retomar após pausa');
  await jump(Math.min(t - 2.5, 9.4), 'salto para frente com play', 2200);
  await jump(1.2, 'salto para trás com play', 2200);
  // Slow drag: 30 small steps, then play.
  state().setPlaying(false);
  phase = 'arrasto leve';
  for (let i = 0; i < 30; i++) {
    state().setPlayhead(4.1 + i * 0.033);
    await wait(40);
  }
  await play(2500, 'play após arrasto leve');
  await jump(0, 'do início ao fim', Math.min(20000, t * 1000 + 500));
  state().setPlaying(false);
  clearInterval(timer);

  await report(`motor ${cfg.engine}; clipes: ${videos.map((v) => v.name.slice(0, 22)).join(' | ')}`);
  await report('imagem × agulha: ' + stats(samples.video));
  await report('som separado × agulha: ' + stats(samples.audio));
  await report('A/V (vídeo − som separado do mesmo arquivo): ' + stats(samples.av));
  await report('quadro apresentado × agulha: ' + stats(samples.shown));
  await report(`latência manual ${state().settings.hardware.audioLatencyMs ?? 0} ms`);
  for (const e of playErrors) await report('  play() recusado: ' + e);
  for (const line of trace.filter((l) => /retomar|pausa/.test(l)).slice(0, 25)) await report('  trace ' + line);
  const phases = [...new Set(samples.video.map((s) => s.phase))];
  for (const p of phases) {
    await report(`  ${p}: imagem ${stats(samples.video.filter((s) => s.phase === p))} | A/V ${stats(samples.av.filter((s) => s.phase === p))}`);
  }
  const byClip = [...new Set(samples.video.map((s) => s.clip))];
  for (const c of byClip) await report(`  clipe ${c.slice(0, 30)}: imagem ${stats(samples.video.filter((s) => s.clip === c))}`);
  await report('DONE');
}

main().catch((err) => report('FAIL ' + (err?.stack || err)));
