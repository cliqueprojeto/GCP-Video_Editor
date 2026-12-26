import { useEditorStore } from '../../src/store/editorStore';
import { getPlatformInfo, readTextFileNative, writeTextFileNative } from '../../src/lib/platform';
import { checkPermissions } from '../../src/lib/permissions';
import { saveProjectToLibrary, loadProjectRecovery } from '../../src/lib/localDb';

const log = message => fetch('/test-result?result=' + encodeURIComponent(message));
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const state = () => useEditorStore.getState();
const video = () => document.querySelector('video[data-src]');
function assert(condition, message) { if (!condition) throw Error(message); }
async function until(check, reason) {
  const end = performance.now() + 15000;
  while (!(await check())) {
    if (performance.now() >= end) throw Error(typeof reason === 'function' ? reason() : reason);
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


/** Samples the playhead and every reader every 250 ms, to explain a slow or stuck cut. */
function tracePlayback() {
  const started = performance.now();
  const samples = [];
  const timer = setInterval(() => {
    const readers = [...document.querySelectorAll('video[data-src]')].map(v =>
      (v.dataset.src || '').slice(-14) + ':' + (v.paused ? 'P' : '>') + v.readyState + (v.seeking ? 'S' : '') + '@' + v.currentTime.toFixed(2));
    samples.push(Math.round(performance.now() - started) + 'ms t=' + state().playhead.toFixed(2) + ' [' + readers.join(' ') + ']');
  }, 250);
  return { stop: () => clearInterval(timer), text: () => samples.join(' | ') };
}

async function verifyNativePreview(path) {
  const scrubPath = await (await fetch('/test-scrub-path')).json();
  const { previewEngine, optimizeOnImport } = state().settings.hardware;
  state().newProject();
  state().updateHardwareSettings({ previewEngine: 'native', optimizeOnImport: 'off' });
  await state().importLocalPaths([scrubPath, path], true);
  const [scrubClip, otherClip] = state().project.clips;
  const preview = () => window.__gcpPreview;
  const stage = () => document.querySelector('.stage-canvas-wrap canvas');
  const center = () => { const i = (9 * 32 + 16) * 3; return pixels(stage()).slice(i, i + 3); };
  const shows = (color) => {
    const rgb = center();
    if (color === 'black') return Math.max(...rgb) < 25;
    if (color === 'white') return Math.min(...rgb) > 215;
    const channel = ['red', 'green', 'blue'].indexOf(color);
    return rgb[channel] > 80 && rgb.every((value, i) => i === channel || rgb[channel] - value > 65);
  };
  state().setPlayhead(0.2);
  await until(() => preview()?.mode === 'native' && shows('red'), () => 'Motor nativo: quadro vermelho ' + center() + ' modo ' + preview()?.mode);
  state().setPlayhead(0.73342);
  assert(state().splitAtPlayhead(scrubClip.id), 'Corte no motor nativo');
  const nativeSeeks = [];
  for (const [time, color] of [[0.75, 'green'], [1.65, 'blue'], [0.42, 'red'], [2.5, 'white'], [1.12, 'black'], [0.55, 'green']]) {
    const started = performance.now();
    state().setPlayhead(time);
    await until(() => shows(color), () => 'Motor nativo: quadro incorreto em ' + time + ': ' + center());
    nativeSeeks.push(Math.round(performance.now() - started));
  }
  for (const time of [2.7, 1.8, 0.26, 1.35, 0.62]) {
    state().setPlayhead(time);
    await wait(18);
  }
  await until(() => shows('green'), 'Motor nativo: o último ponto do arraste não foi exibido');
  assert(Object.keys(state().transcodingAssets).length === 0, 'Motor nativo disparou conversão durante o arraste');
  const detachedWindow = new BroadcastChannel('gcp-test-preview');
  let detachedSample;
  detachedWindow.onmessage = ({ data }) => { detachedSample = data; };
  const showsDetached = (channel) => {
    detachedWindow.postMessage('sample');
    const rgb = detachedSample?.rgb;
    return rgb && rgb[channel] > 80 && rgb.every((value, i) => i === channel || rgb[channel] - value > 65);
  };
  try {
    const originalStage = stage();
    document.querySelector('[title^="Destacar preview"]').click();
    await until(() => showsDetached(1), 'Preview externo não apresentou o quadro verde');
    assert(!detachedSample.hasPlaybackEngine && detachedSample.mediaReaders === 0,
      'Preview externo abriu seu próprio motor ou leitor');
    assert(!stage().getClientRects().length, 'Preview encaixado ainda visível');
    state().setPlayhead(1.65);
    await until(() => showsDetached(2), 'Preview externo não acompanhou a busca do quadro azul');
    state().setPlayhead(0.1);
    await until(() => showsDetached(0), 'Preview externo não voltou ao quadro vermelho');
    state().setPlaying(true);
    await until(() => showsDetached(1), 'Preview externo não atualizou o quadro durante a reprodução');
    state().setPlaying(false);
    document.querySelector('.preview-detached-placeholder button').click();
    await until(() => stage()?.getClientRects().length, 'O preview não voltou à janela principal');
    assert(stage() === originalStage, 'Recolher a prévia recriou o compositor');
    await log('Preview externo apresentou quadros da janela principal sem criar leitores ou relógio próprios');
  } finally {
    detachedWindow.close();
  }
  const secondStart = state().project.clips.find(c => c.assetId === otherClip.assetId).start;
  state().setPlayhead(Math.max(0, secondStart - 0.6));
  await wait(300);
  const presentedBefore = preview().presented;
  const crossStart = performance.now();
  state().setPlaying(true);
  await until(() => state().playhead > secondStart + 0.8, () => 'Motor nativo parou no corte em ' + state().playhead.toFixed(3));
  const crossMs = Math.round(performance.now() - crossStart);
  const presented = preview().presented - presentedBefore;
  state().setPlaying(false);
  assert(!shows('red') && Math.max(...center()) > 30, 'Motor nativo não mostrou o segundo arquivo: ' + center());
  assert(presented > 15, 'Motor nativo apresentou poucos quadros: ' + presented);
  assert(crossMs < 3500, 'Motor nativo demorou ' + crossMs + ' ms para atravessar o corte');
  const firstAudioTime = secondStart + 1.4;
  state().setPlayhead(firstAudioTime);
  await wait(300);
  state().setPlaying(true);
  // Com placa de som, o mixer nativo toca o som da timeline e é o relógio; sem ela, o leitor do WebView.
  const { invoke } = await import('@tauri-apps/api/core');
  const mixer = await invoke('preview_audio_available').catch(() => false);
  if (mixer) {
    let heard;
    const poll = async () => (heard = await invoke('preview_audio_position'));
    await until(async () => (await poll()).started && state().playhead > firstAudioTime + 0.25,
      'Motor nativo não retomou o som do mixer após a busca');
    for (let i = 0; i < 6; i++) {
      await poll();
      assert(Math.abs(heard.time - state().playhead) < 0.16,
        'Motor nativo perdeu sincronia com o mixer: ' + heard.time.toFixed(3) + ' × ' + state().playhead.toFixed(3));
      await wait(80);
    }
  } else {
    const sound = () => [...document.querySelectorAll('audio[data-active="true"], video[data-active="true"]')]
      .find(reader => !reader.paused && !reader.muted && !reader.seeking);
    await until(() => sound() && state().playhead > firstAudioTime + 0.25,
      'Motor nativo não retomou áudio e vídeo após a busca');
    for (let i = 0; i < 6; i++) {
      const reader = sound();
      assert(reader && Math.abs(reader.currentTime - (state().playhead - secondStart)) < 0.16,
        'Motor nativo perdeu sincronia com o leitor de áudio');
      await wait(80);
    }
  }
  state().setPlaying(false);
  await log('Motor nativo: quadros exatos em ' + nativeSeeks.join(', ') + ' ms; corte entre arquivos em ' + crossMs + ' ms com ' + presented + ' quadros');
  state().updateHardwareSettings({ previewEngine, optimizeOnImport });
}

async function verifyEditor(path, platform) {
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
    let delta = 255;
    await until(() => {
      const frame = pixels(video());
      const preview = pixels(document.querySelector('.stage-canvas-wrap canvas'));
      delta = frame.reduce((sum, p, i) => sum + Math.abs(p - preview[i]), 0) / frame.length;
      return delta < 15 && Math.max(...preview) > 30;
    }, () => 'Prévia divergente em ' + t + ', erro ' + delta);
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
  assert(await saveProjectToLibrary(state().project), "Registrar projeto na biblioteca");
  state().newProject();
  assert(state().project.assets.length === 0 && state().project.clips.length === 0, 'Novo projeto');
  assert(await state().openLibraryProject(id), 'Reabertura');
  assert(state().project.clips.length === 2, 'Clipes após reabertura');
  await log('Corte, desfazer, limpeza, projeto vazio e reabertura aprovados');
  const outputPath = await (await fetch('/test-export-path')).json();
  if (outputPath) {
    const ffmpeg = await (await import('@tauri-apps/api/core')).invoke('detect_ffmpeg');
    assert(ffmpeg.available, 'FFmpeg indisponível para verificar a exportação');
    const { renderWithFfmpeg } = await import('../../src/lib/nativeRender');
    await renderWithFfmpeg(state().project, {
      outputPath, width: 320, height: 180, fps: 12, format: 'mp4', encoder: 'libx264',
      videoBitrateKbps: 1200, audioBitrateKbps: 96, audioOnly: false, startTime: 1, endTime: 3,
    }, () => {}, new AbortController().signal);
    // The exported picture must be the video itself, not the black background.
    const { invoke } = await import('@tauri-apps/api/core');
    const still = async (file, time) => {
      const image = new Image();
      image.src = await invoke('extract_frame_jpeg', { path: file, timeSec: time, maxWidth: 160 });
      await image.decode();
      return pixels(image);
    };
    const exported = await still(outputPath, 1);
    const original = await still(path, 2);
    const exportDelta = exported.reduce((sum, p, i) => sum + Math.abs(p - original[i]), 0) / exported.length;
    assert(Math.max(...exported) > 30, 'Exportação saiu sem o vídeo (quadro preto)');
    assert(exportDelta < 25, 'Exportação com quadro diferente do vídeo original, erro ' + exportDelta.toFixed(1));
    await log('Exportação MP4 pelo FFmpeg com o vídeo correto, erro ' + exportDelta.toFixed(1));
    const selectionPath = outputPath.replace(/(\.mp4)?$/i, '-selecao.mp4');
    await renderWithFfmpeg(state().project, {
      outputPath: selectionPath, width: 320, height: 180, fps: 12, format: 'mp4', encoder: 'libx264',
      videoBitrateKbps: 1200, audioBitrateKbps: 96, audioOnly: false, startTime: 0, endTime: 3,
      segments: [{ start: 0.5, end: 1.5 }, { start: 2.5, end: 3.5 }],
    }, () => {}, new AbortController().signal);
    const probe = await invoke('probe_media', { path: selectionPath });
    assert(Math.abs(probe.duration - 2) < 0.3, 'Exportação da seleção com duração ' + probe.duration);
    const joined = await still(selectionPath, 1.25);
    const source = await still(path, 2.75);
    const joinDelta = joined.reduce((sum, p, i) => sum + Math.abs(p - source[i]), 0) / joined.length;
    assert(joinDelta < 25, 'Seleção exportada fora do trecho, erro ' + joinDelta.toFixed(1));
    await log('Exportação da seleção: trechos unidos em ' + probe.duration.toFixed(2) + ' s');
  }
  state().newProject();
  state().updateHardwareSettings({ autoTune: false, proxyResolution: 720, optimizeOnImport: 'auto', previewEngine: 'webview' });
  const scrubPath = await (await fetch('/test-scrub-path')).json();
  await state().importLocalPaths([scrubPath], true);
  state().setPlayhead(0.2);
  const asset = state().project.assets[0];
  const scrubReaders = () => [...document.querySelectorAll('video[data-src]')]
    .filter(element => element.dataset.src === asset.src);
  const scrubReader = () => scrubReaders()[0];
  const previewCanvas = () => document.querySelector('.stage-canvas-wrap canvas');
  const centerPixel = () => {
    const i = (9 * 32 + 16) * 3;
    return pixels(previewCanvas()).slice(i, i + 3);
  };
  const matches = (color) => {
    const rgb = centerPixel();
    if (color === 'black') return Math.max(...rgb) < 25;
    if (color === 'white') return Math.min(...rgb) > 215;
    const channel = ['red', 'green', 'blue'].indexOf(color);
    return rgb[channel] > 80 && rgb.every((value, i) => i === channel || rgb[channel] - value > 65);
  };
  await until(() => scrubReader()?.readyState >= 2 && matches('red'), () => 'Quadro vermelho original: ' + centerPixel());
  const reader = scrubReader();
  const [clip] = state().project.clips;
  state().setPlayhead(0.73342);
  assert(state().splitAtPlayhead(clip.id), 'Corte de teste');
  assert(state().project.assets.length === 1 && state().project.assets[0].id === asset.id &&
    state().project.clips.every(part => part.assetId === asset.id), 'O corte duplicou a origem');
  assert(Math.abs(state().project.clips[1].trimStart - 0.73342) < 1e-9, 'O corte arredondou a posição');
  const seekTimes = [];
  for (const [time, color] of [
    [0.75, 'green'], [1.2, 'black'], [1.65, 'blue'],
    [0.42, 'red'], [2.5, 'white'], [1.12, 'black'], [0.55, 'green'],
  ]) {
    const before = performance.now();
    state().setPlayhead(time);
    await until(() => scrubReader()?.readyState >= 2 && !scrubReader().seeking &&
      Math.abs(scrubReader().currentTime - time) < 0.015 && matches(color), () => 'Quadro incorreto em ' + time + ': ' + centerPixel());
    assert(state().project.assets[0].src === asset.src &&
      Object.keys(state().transcodingAssets).length === 0, 'Disparou conversão durante o corte ou arraste');
    assert(scrubReader() === reader && scrubReaders().length === 1, 'Reabriu o decodificador ao cruzar o corte');
    seekTimes.push(Math.round(performance.now() - before));
  }
  for (const time of [2.7, 1.8, 0.26, 1.35, 0.62]) {
    state().setPlayhead(time);
    await wait(18);
  }
  await until(() => Math.abs(scrubReader().currentTime - 0.62) < 0.015 && !scrubReader().seeking &&
    matches('green'), 'O último ponto do arraste não foi exibido');
  await log('Cortes, quadros conhecidos (incluindo preto) e arraste com um leitor: ' + seekTimes.join(', ') + ' ms');
  state().setPlaying(true);
  await until(() => state().playhead > 0.83, 'Retomada a partir do quadro verde');
  state().setPlaying(false);
  const pausedAt = state().playhead;
  await wait(120);
  assert(state().playhead === pausedAt, 'A agulha saiu da posição ao pausar');
  state().setPlayhead(0.2);
  await until(() => matches('red') && !scrubReader().seeking, 'Voltar ao quadro vermelho depois de pausar');
  state().setPlayhead(0.62);
  await until(() => matches('green') && !scrubReader().seeking, 'Voltar ao quadro verde depois de pausar');
  const frameBeforeStep = Math.floor(0.62 * state().project.fps + 1e-6);
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', cancelable: true }));
  assert(Math.round(state().playhead * state().project.fps) === frameBeforeStep + 1,
    'A seta direita pulou um quadro');
  state().setPlaying(true);
  await until(() => state().playhead > 0.82, 'Reprodução após voltar e avançar um quadro');
  state().setPlaying(false);
  await log('Pausa, retorno a quadros conhecidos, seta direita e retomada aprovados');
  // Two different files in sequence: playback must cross the cut by itself, without pause/play.
  state().newProject();
  await state().importLocalPaths([path, scrubPath], true);
  await until(() => Object.keys(state().transcodingAssets).length === 0, 'Preparação da sequência');
  const [firstClip, secondClip] = state().project.clips;
  assert(secondClip && secondClip.assetId !== firstClip.assetId &&
    Math.abs(secondClip.start - firstClip.start - firstClip.duration) < 0.05, 'Sequência de arquivos distintos');
  // An export Out point left at the old end must not pause previews of appended edits.
  state().setOutPoint(secondClip.start);
  state().setPlayhead(Math.max(0, secondClip.start - 0.8));
  await until(() => video()?.readyState >= 2 && !video().seeking, 'Primeiro clipe da sequência');
  const playStart = performance.now();
  const crossTrace = tracePlayback();
  state().setPlaying(true);
  await until(() => state().playhead > secondClip.start + 0.8,
    () => 'Reprodução parou no corte entre arquivos em ' + state().playhead.toFixed(3));
  assert(state().playing && state().project.outPoint === secondClip.start, 'A reprodução parou no ponto de saída');
  state().setOutPoint(null);
  const crossMs = Math.round(performance.now() - playStart);
  crossTrace.stop();
  const nextSrc = state().project.assets.find(item => item.id === secondClip.assetId)?.src;
  await until(() => [...document.querySelectorAll('video[data-src]')].some(element =>
    element.dataset.src === nextSrc && !element.paused && element.currentTime > (secondClip.trimStart || 0) + 0.3),
    'O segundo vídeo não está tocando após o corte');
  assert(crossMs < 4500, 'Corte entre arquivos demorou ' + crossMs + ' ms; corte em ' + secondClip.start.toFixed(2) + '; ' + crossTrace.text());
  state().setPlaying(false);
  await log('Sequência de vídeos distintos atravessou o corte sem pausa em ' + crossMs + ' ms' + (crossMs > 2500 ? '; ' + crossTrace.text() : ''));

  // Masks, effects and transitions over several videos: a masked copy of the second file on
  // another video track (overlapping the cut), a VFX on the first clip and a transition on the
  // second must not stop playback either.
  const before = new Set(state().project.clips.map(c => c.id));
  state().duplicateClip(secondClip.id);
  const copy = state().project.clips.find(c => !before.has(c.id));
  assert(copy && state().moveClipToTrack(copy.id, 'new'), 'Cópia da camada');
  const copyId = state().project.clips.find(c => !before.has(c.id)).id;
  state().moveClip(copyId, Math.max(0, secondClip.start - 0.5));
  state().updateClipMask(copyId, { shape: 'circle', scale: 40 });
  state().updateClipVfx(firstClip.id, { type: 'glitch-rgb' });
  state().updateClipTransition(secondClip.id, 'in', { type: 'cross-dissolve', duration: 0.4 });
  state().setPlayhead(Math.max(0, secondClip.start - 1));
  await until(() => video()?.readyState >= 2 && !video().seeking, 'Camadas com máscara e efeito');
  const layeredStart = performance.now();
  const layeredTrace = tracePlayback();
  state().setPlaying(true);
  await until(() => state().playhead > secondClip.start + 0.8,
    () => 'Reprodução com máscara e efeito parou em ' + state().playhead.toFixed(3));
  const layeredMs = Math.round(performance.now() - layeredStart);
  layeredTrace.stop();
  state().setPlaying(false);
  assert(layeredMs < 5000, 'Corte com máscara e efeito demorou ' + layeredMs + ' ms; ' + layeredTrace.text());
  // Export: the masked copy and the original of the same file each get their own frame.
  const { loadFrameSources } = await import('../../src/lib/nativeRender');
  const frameSources = await loadFrameSources(state().project);
  try {
    const at = secondClip.start + 0.2;
    await frameSources.sync(at);
    const own = frameSources.map.get(secondClip.id);
    const masked = frameSources.map.get(copyId);
    const copyClip = state().project.clips.find(c => c.id === copyId);
    assert(own && masked && own !== masked, 'Exportação compartilhou o leitor entre as camadas');
    assert(Math.abs(own.currentTime - (secondClip.trimStart + 0.2)) < 0.02 &&
      Math.abs(masked.currentTime - (copyClip.trimStart + at - copyClip.start)) < 0.02,
      'Exportação posicionou as camadas no quadro errado');
  } finally {
    frameSources.dispose();
  }
  await log('Máscara, efeito e transição sobre vários vídeos: corte em ' + layeredMs + ' ms; exportação com um leitor por camada');
  const { renderFrame } = await import('../../src/lib/compositor');
  const { DEFAULT_MOTION } = await import('../../src/lib/motion');
  const frame = document.createElement('canvas');
  frame.width = 320;
  frame.height = 180;
  const context = frame.getContext('2d');
  const brightCenter = time => {
    renderFrame(context, state().project, time, new Map());
    const points = context.getImageData(0, 0, frame.width, frame.height).data;
    let total = 0;
    let count = 0;
    for (let i = 0; i < points.length; i += 4) {
      if (Math.max(points[i], points[i + 1], points[i + 2]) > 95) {
        total += i / 4 % frame.width;
        count++;
      }
    }
    return count ? total / count / frame.width : NaN;
  };
  state().newProject();
  const title = state().addTextClip({ text: 'GCP', fontSize: 112, color: '#ffffff', animationIn: 'none', animationOut: 'none' }, 'GCP', 0);
  state().setPlayhead(1);
  state().updateClipTransform(title, { x: 40 });
  const textMid = brightCenter(0.5);
  const textEnd = brightCenter(1);
  assert(textMid > 0.55 && textEnd > 0.63, 'Texto interpolado no compositor: ' + textMid + ', ' + textEnd);
  state().updateClipMask(title, { shape: 'circle', x: 0, scale: 12 });
  assert(Number.isNaN(brightCenter(1)), 'Máscara não recortou o texto');
  state().newProject();
  const shape = state().addShapeClip('rect', {
    fillColor: '#fff', widthPct: 100, heightPct: 100, animation: 'none',
  }, 0);
  state().updateClipMask(shape, { shape: 'circle', scale: 42, motion: { ...DEFAULT_MOTION, path: 'pan-lr' } });
  assert(brightCenter(1) < 0.45 && brightCenter(3) > 0.55, 'Animação da biblioteca na máscara');
  await log('Transformação interpolada, máscara no texto e animação da máscara aprovadas');
  if (outputPath) {
    const projectPath = outputPath + '.gcpvid';
    const saved = { ...state().project, name: 'Projeto no disco' };
    await writeTextFileNative(projectPath, JSON.stringify(saved));
    state().newProject();
    assert(await saveProjectToLibrary(saved, projectPath), 'Registrar arquivo em projetos recentes');
    assert(await state().openLibraryProject(saved.id), 'Abrir .gcpvid dos projetos recentes');
    assert(!state().projectDirty && state().projectFilePath === projectPath, 'O projeto aberto veio do arquivo');
    state().setProjectName('Alterações para salvar');
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    await getCurrentWindow().close();
    const dialog = () => document.querySelector('.project-save-dialog[open]');
    const choose = label => [...dialog().querySelectorAll('button')].find(button => button.textContent === label).click();
    await until(dialog, 'Aviso ao fechar a janela nativa');
    choose('Cancelar');
    await until(() => !dialog(), 'Cancelar fechamento');
    assert(state().projectDirty && state().project.name === 'Alterações para salvar', 'Cancelar preserva a edição');
    document.querySelector('button[aria-label="Fechar projeto"]').click();
    await until(dialog, 'Aviso ao fechar o projeto');
    choose('Salvar');
    await until(() => !dialog() && state().project.id !== saved.id, 'Salvar antes de fechar');
    assert(JSON.parse(await readTextFileNative(projectPath)).name === 'Alterações para salvar',
      'Salvar atualizou o .gcpvid original');
    assert((await loadProjectRecovery())?.project.id !== saved.id, 'O projeto salvo saiu da recuperação');
    await until(() => document.querySelector('.project-card button[title="Abrir"]'), 'Arquivo salvo em recentes');
    const recent = [...document.querySelectorAll('.project-card')].find(card => card.textContent.includes('Alterações para salvar'));
    assert(recent, 'O arquivo salvo apareceu em Projetos recentes');
    recent.querySelector('.project-thumb').click();
    await until(() => state().project.id === saved.id && !state().projectDirty, 'Reabrir projeto salvo');
    state().setProjectName('Alteração para descartar');
    document.querySelector('button[aria-label="Fechar projeto"]').click();
    await until(dialog, 'Confirmar descarte');
    choose('Descartar alterações');
    await until(() => !dialog() && state().project.id !== saved.id, 'Fechar descartando alterações');
    assert(JSON.parse(await readTextFileNative(projectPath)).name === 'Alterações para salvar', 'Descartar preserva o arquivo');
    await log('Projetos recentes, X da janela, cancelar, salvar e descartar confirmados');
  }
}

if (location.hash.startsWith('#preview')) {
  const monitor = new BroadcastChannel('gcp-test-preview');
  monitor.onmessage = () => {
    const canvas = document.querySelector('.detached-preview canvas');
    if (!canvas) return;
    const i = (9 * 32 + 16) * 3;
    monitor.postMessage({
      rgb: pixels(canvas).slice(i, i + 3),
      mediaReaders: document.querySelectorAll('video[data-src], audio[data-src]').length,
      hasPlaybackEngine: Boolean(window.__gcpPreview),
    });
  };
} else try {
  state().setLang('pt', true);
  // The checks below read the WebView <video> readers: they cover the compatibility engine.
  // The native frame server (FFmpeg per source) is checked in its own section further down.
  state().updateHardwareSettings({ previewEngine: 'webview' });
  const platform = await getPlatformInfo();
  if (platform.os === 'macos') {
    // Without the guide on top, the checks below see only the editor's own dialogs.
    state().updatePermissions({ macGuide: true });
    const permissions = await checkPermissions();
    for (const kind of ['mic', 'camera', 'media', 'notify']) {
      assert(['granted', 'denied', 'prompt'].includes(permissions[kind]), 'Permissão ' + kind + ': ' + permissions[kind]);
    }
    assert(navigator.mediaDevices?.getUserMedia, 'WebView sem acesso a microfone');
    await log('Permissões nativas (' + platform.arch + '): ' + JSON.stringify(permissions));
  }
  const path = await (await fetch('/test-media-path')).json();
  await until(() => document.querySelector('.stage-canvas-wrap canvas'), 'Editor não abriu');
  await until(() => document.querySelector('[aria-label="Projetos recentes"]'), 'Seletor de projetos ao iniciar');
  document.querySelector('[aria-label="Projetos recentes"] button[aria-label="Fechar"]').click();
  const originalCanvas = document.querySelector('.stage-canvas-wrap canvas');
  document.querySelector('button[title="Tela cheia (Esc para sair)"]').click();
  await until(() => document.querySelector('.preview-stage.preview-fullscreen .preview-fs-btn'), 'Entrada em tela cheia');
  assert(document.querySelector('.stage-canvas-wrap canvas') === originalCanvas, 'Tela cheia recriou a prévia');
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
  await until(() => !document.querySelector('.preview-stage.preview-fullscreen'), 'Esc não encerrou a tela cheia');
  document.querySelector('button[title="Tela cheia (Esc para sair)"]').click();
  await until(() => document.querySelector('.preview-fs-btn'), 'Segunda entrada em tela cheia');
  document.querySelector('.preview-fs-btn').click();
  await until(() => !document.querySelector('.preview-stage.preview-fullscreen'), 'Botão não encerrou a tela cheia');
  assert(document.querySelector('.stage-canvas-wrap canvas') === originalCanvas, 'Saída de tela cheia recriou a prévia');
  await log('Tela cheia, Esc e botão de saída aprovados');
  const previewOnly = await (await fetch('/test-preview-only')).json();
  if (platform.os !== 'android') {
    await until(() => state().hardwareDetected.ffmpegChecked, 'Detecção do FFmpeg não terminou');
    if (previewOnly) assert(state().hardwareDetected.ffmpegAvailable, 'FFmpeg indisponível para o motor nativo');
    if (state().hardwareDetected.ffmpegAvailable) await verifyNativePreview(path);
  }
  if (!previewOnly) await verifyEditor(path, platform);
  await log('PASS');
} catch (error) {
  await log('FAIL ' + error + '; ' + (error.stack || '') + '; mídia ' + JSON.stringify({
    readyState: video()?.readyState, code: video()?.error?.code, time: video()?.currentTime,
  }));
}
