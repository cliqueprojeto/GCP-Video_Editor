// Sets up a timeline with a transition, effects and a mask, opens the Layers tab and the clip menu,
// so the screen can be captured (GCP_BENCH_SCRIPT=ui-check.js). Reports SHOT <name> and waits.
import { useEditorStore } from '../../src/store/editorStore';
import { useUiStore } from '../../src/store/uiStore';
import { defaultMask } from '../../src/lib/presets';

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

async function main() {
  const cfg = await (await fetch('/bench-config')).json();
  await until(() => state().hardwareDetected.ffmpegAvailable, 'FFmpeg');
  state().newProject();
  useUiStore.getState().setProjectsOpen?.(false);
  document.querySelector('.modal-backdrop .btn-close, [aria-label="Fechar"]')?.click();
  await state().importLocalPaths(cfg.videos, true);
  await until(() => state().project.clips.filter((c) => c.kind === 'video').length >= cfg.videos.length, 'importação');
  const videos = state().project.clips.filter((c) => c.kind === 'video');
  const clip = videos[1];
  state().updateClipTransition(clip.id, 'in', { type: 'cross-dissolve', duration: 0.7 });
  state().updateClipVfx(clip.id, { type: 'glitch-rgb', intensity: 60 });
  state().updateClip(clip.id, { mask: { ...defaultMask(), shape: 'circle' }, fxHidden: ['mask'] });
  state().selectClip(clip.id);
  state().setPlayhead(clip.start + 0.3);
  useUiStore.getState().setInspectorTab('layers');
  await wait(2500);
  useUiStore.getState().setProjectsOpen(false);
  await wait(400);
  await report('SHOT camadas');
  await wait(6000);

  // Right click on the selected clip in the timeline.
  const el = [...document.querySelectorAll('.tl-clip.selected')][0];
  const r = el.getBoundingClientRect();
  el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: r.left + r.width / 2, clientY: r.top + 20 }));
  await wait(1200);
  await report('SHOT menu');
  await wait(6000);
  document.querySelector('.ctx-scrim')?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
  await wait(300);
  // Real click on the ⇄ button of the transition pill: the transition goes to the end of the clip.
  document.querySelector('.tl-clip.selected .tl-trans-edge.in .tl-edge-move')?.click();
  await wait(400);
  let c = state().project.clips.find((x) => x.id === clip.id);
  await report(`após ⇄: entrada=${c.transitionIn.type} saída=${c.transitionOut.type}`);
  document.querySelector('.tl-clip.selected .tl-trans-edge.out .tl-edge-move:nth-of-type(2)')?.click();
  await wait(400);
  c = state().project.clips.find((x) => x.id === clip.id);
  await report(`após ⇔: entrada=${c.transitionIn.type} saída=${c.transitionOut.type}`);
  state().undo();
  state().undo();
  await wait(300);
  c = state().project.clips.find((x) => x.id === clip.id);
  await report(`após 2× desfazer: entrada=${c.transitionIn.type} saída=${c.transitionOut.type}`);
  await wait(800);
  await report('SHOT final');
  await wait(5000);
  await report('DONE');
}

main().catch((err) => report('FAIL ' + (err?.stack || err)));
