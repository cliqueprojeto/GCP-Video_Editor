import { describe, expect, it } from 'vitest';
import {
  effectiveClip,
  listClipEffects,
  moveTransitionPatch,
  removeEffectPatch,
  setEffectHiddenPatch,
} from '../src/lib/clipEffects';
import { isPlainVideoAt, plainFrameAt } from '../src/lib/compositor';
import { exportFrameTimes, MIN_DIRECT_FRAMES, planExportRuns } from '../src/lib/nativeRender';
import {
  defaultAudioDsp,
  defaultColorGrade,
  defaultMask,
  defaultTransform,
  defaultVfx,
} from '../src/lib/presets';
import type { MediaAsset, ProjectData, TimelineClip } from '../src/types/editor';

function makeClip(overrides: Partial<TimelineClip>): TimelineClip {
  return {
    id: overrides.id ?? 'c1',
    trackId: overrides.trackId ?? 'v1',
    assetId: overrides.assetId ?? 'a1',
    kind: overrides.kind ?? 'video',
    name: overrides.name ?? 'Clip',
    start: overrides.start ?? 0,
    duration: overrides.duration ?? 5,
    trimStart: overrides.trimStart ?? 0,
    sourceDuration: overrides.sourceDuration ?? 10,
    speed: overrides.speed ?? 1,
    transform: defaultTransform(),
    color: defaultColorGrade(),
    mask: defaultMask(),
    vfx: defaultVfx(),
    transitionIn: { type: 'none', duration: 0.5 },
    transitionOut: { type: 'none', duration: 0.5 },
    audio: defaultAudioDsp(),
    ...overrides,
  };
}

const asset = (id: string, w = 1920, h = 1080): MediaAsset => ({
  id,
  name: id,
  kind: 'video',
  src: '',
  localPath: `/v/${id}.mp4`,
  duration: 10,
  width: w,
  height: h,
  fps: 30,
  hasAudio: true,
});

function project(clips: TimelineClip[], assets = [asset('a1'), asset('a2')]): ProjectData {
  return {
    id: 'p',
    name: 'p',
    version: '1',
    updatedAt: 0,
    aspectRatio: '16:9',
    width: 1920,
    height: 1080,
    fps: 30,
    backgroundColor: '#000000',
    tracks: [
      { id: 'v1', name: 'V1', kind: 'video', muted: false, solo: false, locked: false, hidden: false, volume: 1, height: 60 },
      { id: 'o1', name: 'O1', kind: 'overlay', muted: false, solo: false, locked: false, hidden: false, volume: 1, height: 60 },
    ],
    clips,
    assets,
    markers: [],
    inPoint: null,
    outPoint: null,
  };
}

describe('v1.14 — transições nos dois lados', () => {
  const withIn = makeClip({ transitionIn: { type: 'cross-dissolve', duration: 0.7 } });

  it('move a transição da entrada para a saída', () => {
    const next = { ...withIn, ...moveTransitionPatch(withIn, 'in', 'out') };
    expect(next.transitionIn.type).toBe('none');
    expect(next.transitionOut).toEqual({ type: 'cross-dissolve', duration: 0.7 });
  });

  it('espelha nos dois lados', () => {
    const next = { ...withIn, ...moveTransitionPatch(withIn, 'in', 'both') };
    expect(next.transitionIn.type).toBe('cross-dissolve');
    expect(next.transitionOut.type).toBe('cross-dissolve');
  });

  it('troca de lado quando os dois lados já têm transição', () => {
    const both = makeClip({
      transitionIn: { type: 'cross-dissolve', duration: 0.7 },
      transitionOut: { type: 'dip-black', duration: 0.4 },
    });
    const next = { ...both, ...moveTransitionPatch(both, 'in', 'out') };
    expect(next.transitionOut).toEqual({ type: 'cross-dissolve', duration: 0.7 });
    expect(next.transitionIn).toEqual({ type: 'dip-black', duration: 0.4 });
  });
});

describe('v1.14 — camadas de efeitos', () => {
  const fx = makeClip({
    transitionIn: { type: 'cross-dissolve', duration: 0.7 },
    vfx: { type: 'glitch-rgb', intensity: 60, speed: 1 },
    mask: { ...defaultMask(), shape: 'circle' },
    color: { ...defaultColorGrade(), presetId: 'noir-bw' },
    audio: { ...defaultAudioDsp(), compressor: true, volume: 0.6 },
  });

  it('lista transições, VFX, cor, máscara e áudio na ordem de aplicação', () => {
    expect(listClipEffects(fx).map((e) => e.key)).toEqual(['transitionIn', 'vfx', 'color', 'mask', 'audioFx']);
    expect(listClipEffects(makeClip({}))).toEqual([]);
  });

  it('remove um efeito sem mexer nos outros e mantém volume e pan', () => {
    const noMask = { ...fx, ...removeEffectPatch(fx, 'mask') };
    expect(noMask.mask.shape).toBe('none');
    expect(noMask.vfx.type).toBe('glitch-rgb');
    const noAudioFx = { ...fx, ...removeEffectPatch(fx, 'audioFx') };
    expect(noAudioFx.audio.compressor).toBe(false);
    expect(noAudioFx.audio.volume).toBe(0.6);
  });

  it('oculta sem perder os ajustes e mostra de novo igual', () => {
    const hidden = { ...fx, ...setEffectHiddenPatch(fx, 'vfx', true) };
    expect(hidden.vfx.type).toBe('glitch-rgb');
    expect(listClipEffects(hidden).find((e) => e.key === 'vfx')?.hidden).toBe(true);
    const eff = effectiveClip(hidden);
    expect(eff.vfx.type).toBe('none');
    expect(eff.mask.shape).toBe('circle');
    expect(effectiveClip(hidden)).toBe(eff); // cache
    const shown = { ...hidden, ...setEffectHiddenPatch(hidden, 'vfx', false) };
    expect(shown.fxHidden).toBeUndefined();
    expect(effectiveClip(shown).vfx).toEqual(fx.vfx);
  });
});

describe('v1.14 — exportação direta pelo FFmpeg', () => {
  it('reconhece quadros que o compositor só copiaria', () => {
    const clip = makeClip({ transitionOut: { type: 'cross-dissolve', duration: 1 } });
    expect(isPlainVideoAt(clip, 2)).toBe(true);
    expect(isPlainVideoAt(clip, 4.5)).toBe(false); // dentro da transição de saída
    expect(isPlainVideoAt({ ...clip, transform: { ...clip.transform, x: 10 } }, 2)).toBe(false);
    expect(isPlainVideoAt({ ...clip, color: { ...clip.color, presetId: 'noir-bw' } }, 2)).toBe(false);
    // Efeito oculto não conta.
    const hidden = { ...clip, mask: { ...defaultMask(), shape: 'circle' as const } };
    expect(plainFrameAt(project([hidden]), 2, 1920, 1080, () => ({ w: 1920, h: 1080 }))).toBeNull();
    const hiddenMask = { ...hidden, fxHidden: ['mask'] };
    expect(plainFrameAt(project([hiddenMask]), 2, 1920, 1080, () => ({ w: 1920, h: 1080 }))?.clip?.id).toBe('c1');
  });

  it('um texto por cima obriga o compositor; um vídeo que cobre a tela esconde o de baixo', () => {
    const base = makeClip({ duration: 10 });
    const text = makeClip({ id: 't', kind: 'text', trackId: 'o1', start: 2, duration: 2 });
    const size = () => ({ w: 1920, h: 1080 });
    expect(plainFrameAt(project([base, text]), 3, 1920, 1080, size)).toBeNull();
    const over = makeClip({ id: 'c2', trackId: 'o1', assetId: 'a2', start: 2, duration: 2 });
    expect(plainFrameAt(project([base, over]), 3, 1920, 1080, size)?.clip?.id).toBe('c2');
    // Vertical sobre horizontal não cobre a tela: o de baixo aparece nas laterais.
    expect(plainFrameAt(project([base, over]), 3, 1920, 1080, (c) => (c.id === 'c2' ? { w: 1080, h: 1920 } : size()))).toBeNull();
  });

  it('divide a exportação em trechos diretos e compostos', () => {
    const a = makeClip({ id: 'c1', duration: 4, transitionOut: { type: 'none', duration: 0.5 } });
    const b = makeClip({ id: 'c2', assetId: 'a2', start: 4, duration: 4, transitionIn: { type: 'cross-dissolve', duration: 1 } });
    const p = project([a, b]);
    const times = exportFrameTimes([{ start: 0, end: 8 }], 30);
    const runs = planExportRuns(p, times, 30, 1920, 1080);
    expect(runs.reduce((n, r) => n + r.count, 0)).toBe(240);
    expect(runs.map((r) => [r.mode, r.clip?.id ?? null])).toEqual([
      ['direct', 'c1'],
      ['compose', null],
      ['direct', 'c2'],
    ]);
    // A transição de 1 s do segundo clipe vai para o compositor.
    expect(runs[1].count).toBeGreaterThanOrEqual(30);
    expect(runs.every((r) => r.mode === 'compose' || r.count >= MIN_DIRECT_FRAMES)).toBe(true);
  });

  it('intervalos vazios saem direto com a cor de fundo', () => {
    const a = makeClip({ id: 'c1', start: 2, duration: 2 });
    const runs = planExportRuns(project([a]), exportFrameTimes([{ start: 0, end: 4 }], 30), 30, 1920, 1080);
    expect(runs[0]).toMatchObject({ mode: 'direct', clip: null });
    expect(runs[runs.length - 1]).toMatchObject({ mode: 'direct' });
  });
});
