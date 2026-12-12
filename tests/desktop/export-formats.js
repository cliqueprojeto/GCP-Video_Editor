// Export of videos in different formats back to back, run inside the desktop app by
// tests/desktop/bench.mjs (GCP_BENCH_SCRIPT=export-formats.js). Each input has a white flash and
// a beep at the same instant every second; tests/desktop/av-offsets.py measures them afterwards.
// Two exports: plain cuts (FFmpeg direct path) and the same timeline under a title (compositor),
// plus one with the sound of a clip detached to the audio track.
import { invoke } from '@tauri-apps/api/core';
import { useEditorStore } from '../../src/store/editorStore';
import { renderWithFfmpeg } from '../../src/lib/nativeRender';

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

async function exportTo(name, cfg, end) {
  const out = `${cfg.outDir}/${name}.mp4`;
  const t0 = performance.now();
  let stats = null;
  await renderWithFfmpeg(
    state().project,
    {
      outputPath: out, width: 1920, height: 1080, fps: 30, format: 'mp4', encoder: cfg.encoder,
      videoBitrateKbps: 8000, audioBitrateKbps: 192, audioOnly: false, startTime: 0, endTime: end,
    },
    (p) => { if (p.stats) stats = p.stats; },
    new AbortController().signal,
  );
  const secs = (performance.now() - t0) / 1000;
  const probe = await invoke('probe_media', { path: out });
  await report(
    `${name}: ${secs.toFixed(1)} s → ${probe.duration.toFixed(3)} s, ${probe.width}×${probe.height} ` +
      `${probe.fps.toFixed(2)} fps, áudio ${probe.has_audio}` +
      (stats ? `, ${stats.directFrames} quadros diretos de ${Math.round(end * 30)}` : ''),
  );
}

async function main() {
  const cfg = await (await fetch('/bench-config')).json();
  await until(() => state().hardwareDetected.ffmpegAvailable, 'detecção do FFmpeg');
  state().newProject();
  state().updateHardwareSettings({ optimizeOnImport: 'auto', previewEngine: 'webview' });
  await state().importLocalPaths(cfg.videos, true);
  await until(() => state().project.clips.filter((c) => c.kind === 'video').length >= cfg.videos.length, 'importação');

  // 0.5 s → 3.5 s of each file (flashes at 1, 2 and 3 s of the source), back to back.
  const { project } = state();
  let t = 0;
  const layout = [];
  const clips = project.clips.map((c) => {
    if (c.kind !== 'video') return c;
    const clip = { ...c, start: t, duration: 3, trimStart: 0.5 };
    layout.push(`${c.name}@${t.toFixed(2)}`);
    t += 3;
    return clip;
  });
  useEditorStore.setState({ project: { ...project, clips } });
  const base = structuredClone(state().project);
  await report('ordem: ' + layout.join(' '));

  await exportTo('formatos-direto', cfg, t);

  useEditorStore.setState({ project: structuredClone(base) });
  state().addTextClip(undefined, 'Título sobre tudo', 0);
  const text = state().project.clips.find((c) => c.kind === 'text');
  state().updateClip(text.id, { duration: t });
  await exportTo('formatos-composto', cfg, t);

  useEditorStore.setState({ project: structuredClone(base) });
  const vert = state().project.clips.find((c) => c.kind === 'video' && /vert/.test(c.name));
  if (vert) state().detachAudio(vert.id);
  await exportTo('formatos-audio-separado', cfg, t);
  await report('DONE');
}

main().catch((err) => report('FAIL ' + (err?.stack || err)));
