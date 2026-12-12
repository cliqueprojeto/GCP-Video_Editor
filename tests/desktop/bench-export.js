// Export benchmark scenarios, run inside the desktop app by tests/desktop/bench.mjs.
import { invoke } from '@tauri-apps/api/core';
import { useEditorStore } from '../../src/store/editorStore';
import { renderWithFfmpeg } from '../../src/lib/nativeRender';

const report = (r) => fetch('/bench-result?r=' + encodeURIComponent(r));
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const state = () => useEditorStore.getState();

async function until(check, what, ms = 60000) {
  const end = performance.now() + ms;
  while (!(await check())) {
    if (performance.now() > end) throw Error('Tempo esgotado: ' + what);
    await wait(100);
  }
}

/** Places the first `seconds / n` of each video back to back on the main track. */
function sequence(seconds) {
  const { project } = state();
  const clips = project.clips.filter((c) => c.kind === 'video');
  const each = seconds / clips.length;
  let t = 0;
  const placed = new Set();
  const next = project.clips.map((c) => {
    if (c.kind !== 'video') return c;
    const clip = { ...c, start: t, duration: Math.min(each, c.sourceDuration - c.trimStart) };
    t += clip.duration;
    placed.add(clip.id);
    return clip;
  });
  // Audio clips detached on import follow their video.
  useEditorStore.setState({ project: { ...project, clips: next } });
  return t;
}

async function exportScenario(name, end, cfg) {
  const out = `${cfg.outDir}/${name}.mp4`;
  const t0 = performance.now();
  let firstFrameAt = 0;
  let stats = null;
  await renderWithFfmpeg(
    state().project,
    {
      outputPath: out,
      width: 1920,
      height: 1080,
      fps: 30,
      format: 'mp4',
      encoder: cfg.encoder,
      videoBitrateKbps: 8000,
      audioBitrateKbps: 192,
      audioOnly: false,
      startTime: 0,
      endTime: end,
    },
    (p) => {
      if (p.stage === 'rendering' && !firstFrameAt) firstFrameAt = performance.now();
      if (p.stats) stats = p.stats;
    },
    new AbortController().signal,
  );
  const secs = (performance.now() - t0) / 1000;
  const probe = await invoke('probe_media', { path: out });
  const frames = Math.round(end * 30);
  await report(
    `${name}: ${secs.toFixed(1)} s para ${end.toFixed(1)} s de vídeo ` +
      `(${(frames / secs).toFixed(1)} qps, ${(end / secs).toFixed(2)}× tempo real, ` +
      `preparo ${firstFrameAt ? ((firstFrameAt - t0) / 1000).toFixed(1) : '?'} s) → ` +
      `${probe.duration.toFixed(2)} s, ${(probe.size_bytes / 1048576).toFixed(1)} MB` +
      (stats ? ` · ${JSON.stringify(stats)}` : ''),
  );
}

async function main() {
  const cfg = await (await fetch('/bench-config')).json();
  await until(() => state().hardwareDetected.ffmpegAvailable, 'detecção do FFmpeg');
  state().newProject();
  state().updateHardwareSettings({ optimizeOnImport: 'off', previewEngine: 'webview' });
  await state().importLocalPaths(cfg.videos, true);
  await until(() => state().project.clips.filter((c) => c.kind === 'video').length >= cfg.videos.length, 'importação');
  const end = sequence(cfg.seconds);
  const base = structuredClone(state().project);
  const run = (n) => !cfg.only || cfg.only.split(',').includes(n);

  if (run('cortes')) await exportScenario('cortes', end, cfg);

  if (run('transicao')) {
    useEditorStore.setState({ project: structuredClone(base) });
    const videos = state().project.clips.filter((c) => c.kind === 'video');
    if (videos[1]) state().updateClipTransition(videos[1].id, 'in', { type: 'cross-dissolve', duration: 0.7 });
    await exportScenario('transicao', end, cfg);
  }

  if (run('titulo')) {
    useEditorStore.setState({ project: structuredClone(base) });
    const videos = state().project.clips.filter((c) => c.kind === 'video');
    if (videos[1]) state().updateClipTransition(videos[1].id, 'in', { type: 'cross-dissolve', duration: 0.7 });
    state().addTextClip(undefined, 'Título de teste', 0);
    await exportScenario('titulo', end, cfg);
  }
  if (run('composto')) {
    // Same timeline with an invisible text over everything: every frame goes through the compositor,
    // to compare its picture with the direct path.
    useEditorStore.setState({ project: structuredClone(base) });
    state().addTextClip(undefined, ' ', 0);
    const text = state().project.clips.find((c) => c.kind === 'text');
    state().updateClip(text.id, { duration: end, transform: { ...text.transform, opacity: 0 } });
    await exportScenario('composto', end, cfg);
  }
  await report('DONE');
}

main().catch((err) => report('FAIL ' + (err?.stack || err)));
