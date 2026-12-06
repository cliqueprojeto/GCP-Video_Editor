import { describe, expect, it } from 'vitest';
import { TEXT_TEMPLATES, TRANSITION_PRESETS, VFX_PRESETS } from '../src/lib/presets';
import { DEFAULT_MOTION, MOTION_PRESETS, evaluateMotion } from '../src/lib/motion';
import { PREMIUM_VFX_TYPES } from '../src/lib/vfxPremium';
import { TEXT_EFFECTS } from '../src/lib/textEffects';
import { FONT_LIBRARY } from '../src/lib/fonts';
import { useEditorStore } from '../src/store/editorStore';

describe('v1.3 — premium effects, animation bank, fonts and grouping', () => {
  it('lists every premium effect as a VFX preset', () => {
    const ids = new Set(VFX_PRESETS.map((v) => v.id));
    for (const id of PREMIUM_VFX_TYPES) expect(ids.has(id)).toBe(true);
    expect(VFX_PRESETS.filter((v) => v.premium).length).toBeGreaterThanOrEqual(27);
    expect(TRANSITION_PRESETS.length).toBeGreaterThanOrEqual(37);
    expect(TEXT_TEMPLATES.filter((t) => t.category === 'premium').length).toBeGreaterThanOrEqual(20);
    expect(TEXT_EFFECTS.length).toBeGreaterThanOrEqual(18);
    expect(FONT_LIBRARY.length).toBeGreaterThanOrEqual(24);
  });

  it('animation presets come to rest at the end of an entrance and the start of an exit', () => {
    for (const p of MOTION_PRESETS.filter((m) => m.category === 'in' || m.category === 'out')) {
      const cfg = { ...DEFAULT_MOTION, [p.category]: p.id };
      const atRest = evaluateMotion(cfg, 2, 4);
      expect(Math.abs(atRest.dx)).toBeLessThan(0.001);
      expect(Math.abs(atRest.dy)).toBeLessThan(0.001);
      expect(atRest.scale).toBeCloseTo(1, 3);
      expect(atRest.alpha).toBeCloseTo(1, 3);
    }
    const hidden = evaluateMotion({ ...DEFAULT_MOTION, in: 'fade' }, 0, 4);
    expect(hidden.alpha).toBeLessThan(0.01);
  });

  it('moves a whole group together and adds effect layers', () => {
    const store = useEditorStore.getState();
    store.newProject('16:9', 'Grupo');
    const a = store.addTextClip({ text: 'A' }, 'A', 0);
    const b = store.addTextClip({ text: 'B' }, 'B', 5);
    store.selectClip(a);
    useEditorStore.getState().toggleClipSelection(b);
    expect(useEditorStore.getState().groupClips()).toBe(true);
    useEditorStore.getState().moveClip(a, 2);
    const clips = useEditorStore.getState().project.clips;
    expect(clips.find((c) => c.id === a)!.start).toBeCloseTo(2, 3);
    expect(clips.find((c) => c.id === b)!.start).toBeCloseTo(7, 3);

    const fx = useEditorStore.getState().addEffectClip('explosion', 'Explosão');
    const fxClip = useEditorStore.getState().project.clips.find((c) => c.id === fx)!;
    expect(fxClip.kind).toBe('effect');
    expect(fxClip.vfx.type).toBe('explosion');
  });
});
