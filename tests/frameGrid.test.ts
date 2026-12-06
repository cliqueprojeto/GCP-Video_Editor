import { describe, expect, it } from 'vitest';
import { formatRulerLabel, frameAt, rulerStep, snapToFrame } from '../src/lib/frameGrid';
import { useEditorStore } from '../src/store/editorStore';

describe('agulha no grid de quadros', () => {
  it('arredonda para o quadro mais próximo e identifica o quadro exibido', () => {
    expect(snapToFrame(1.01, 30)).toBeCloseTo(1, 9);
    expect(snapToFrame(1.02, 30)).toBeCloseTo(31 / 30, 9);
    expect(snapToFrame(-3, 30)).toBe(0);
    for (let frame = 0; frame < 3000; frame++) expect(frameAt(snapToFrame(frame / 29.97, 29.97), 29.97)).toBe(frame);
  });

  it('régua desce até quadros individuais no zoom máximo', () => {
    expect(rulerStep(68, 30)).toBe(2);
    expect(rulerStep(1600, 30)).toBeCloseTo(2 / 30, 9);
    expect(formatRulerLabel(1 + 15 / 30, 30, 1 / 30)).toBe('00:01:15');
    expect(formatRulerLabel(65, 30, 5)).toBe('01:05');
  });

  it('avançar quadro a quadro não acumula erro', () => {
    const state = useEditorStore.getState();
    state.setPlayhead(0);
    for (let i = 0; i < 900; i++) useEditorStore.getState().stepFrames(1);
    const fps = useEditorStore.getState().project.fps || 30;
    expect(frameAt(useEditorStore.getState().playhead, fps)).toBe(900);
    expect(useEditorStore.getState().playhead).toBe(900 / fps);
  });
});
