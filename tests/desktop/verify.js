import { useEditorStore, flushLibrarySave } from '../../src/store/editorStore';
import { getPlatformInfo } from '../../src/lib/platform';

const log = message => fetch('/test-result?result=' + encodeURIComponent(message));
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const state = () => useEditorStore.getState();
const video = () => document.querySelector('video[data-src]');
function assert(condition, message) { if (!condition) throw Error(message); }
async function until(check, reason) {
  const end = performance.now() + 15000;
  while (!check()) {
    assert(performance.now() < end, reason);
    await wait(40);
  }
}
function pixels(source) {
  const canvas = document.createElement('canvas');
  canvas.width = 32;
  canvas.height = 18;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(source, 0, 0, 32, 18);
  return [...ctx.getImageData(0, 0, 32, 18).data].filter((_, i) => i % 4 !== 3);
}

try {
  const platform = await getPlatformInfo();
  const path = await (await fetch('/test-media-path')).json();
  await until(() => document.querySelector('.stage-canvas-wrap canvas'), 'Editor não abriu');
  state().newProject();
  state().setPlayhead(25);
  await state().importLocalPaths([path, path], true);
  const { assets, clips, id } = state().project;
  const duration = assets[0].duration;
  assert(clips.length === 2 && clips[0].start === 0 && clips[1].start === clips[0].duration, 'Ordem de importação');
  assert(duration > 3 && duration !== 10 && assets[0].localPath === path, 'Duração/original incorreto');
  await log(platform.os + ': importação, duração e sequência aprovadas');
  for (const t of [0.25, duration * 0.5, duration - 1.5]) {
    state().setPlayhead(t);
    await until(() => video()?.videoWidth && !video().seeking && Math.abs(video().currentTime - t) < 0.12, 'Busca em ' + t);
    await wait(250);
    const frame = pixels(video());
    const preview = pixels(document.querySelector('.stage-canvas-wrap canvas'));
    const delta = frame.reduce((sum, p, i) => sum + Math.abs(p - preview[i]), 0) / frame.length;
    assert(delta < 15 && Math.max(...preview) > 30, 'Prévia divergente em ' + t + ' erro ' + delta);
    state().setPlaying(true);
    await until(() => state().playhead > t + 0.65, 'Reprodução travada em ' + t);
    const drift = Math.abs(state().playhead - video().currentTime);
    assert(drift < 0.16, 'Agulha atrasada ' + drift);
    state().setPlaying(false);
    await log('Prévia em ' + t.toFixed(2) + 's, diferença ' + Math.round(drift * 1000) + 'ms');
  }
  state().setPlayhead(1);
  assert(state().splitAtPlayhead(clips[0].id), 'Corte');
  state().undo();
  assert(state().project.clips.length === 2, 'Desfazer');
  state().clearMediaLibrary();
  assert(state().project.assets.every(asset => asset.hiddenFromLibrary), 'Limpeza da biblioteca');
  await flushLibrarySave();
  state().newProject();
  assert(state().project.assets.length === 0 && state().project.clips.length === 0, 'Novo projeto');
  assert(await state().openLibraryProject(id), 'Reabertura');
  assert(state().project.clips.length === 2, 'Clipes após reabertura');
  await log('Corte, desfazer, limpeza, projeto vazio e reabertura aprovados');
  const outputPath = await (await fetch('/test-export-path')).json();
  if (outputPath) {
    const { renderWithFfmpeg } = await import('../../src/lib/nativeRender');
    await renderWithFfmpeg(state().project, {
      outputPath, width: 320, height: 180, fps: 12, format: 'mp4', encoder: 'libx264',
      videoBitrateKbps: 1200, audioBitrateKbps: 96, audioOnly: false, startTime: 1, endTime: 3,
    }, () => {}, new AbortController().signal);
    await log('Exportação MP4 pelo FFmpeg concluída');
  }
  await log('PASS');
} catch (error) {
  await log('FAIL ' + error + '; ' + (error.stack || '') + '; mídia ' + JSON.stringify({
    readyState: video()?.readyState, code: video()?.error?.code, time: video()?.currentTime,
  }));
}
