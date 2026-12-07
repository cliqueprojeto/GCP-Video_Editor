import { describe, expect, it } from 'vitest';
import { exportFrameTimes, normalizeSegments } from '../src/lib/nativeRender';
import { useUiStore } from '../src/store/uiStore';

describe('export of selected stretches', () => {
  it('sorts and merges overlapping or touching clips', () => {
    expect(
      normalizeSegments([
        { start: 10, end: 12 },
        { start: 2, end: 4 },
        { start: 3.5, end: 5 },
        { start: 5, end: 6 },
        { start: 8, end: 8 },
      ]),
    ).toEqual([
      { start: 2, end: 6 },
      { start: 10, end: 12 },
    ]);
  });

  it('joins the stretches back to back, frame by frame', () => {
    const times = exportFrameTimes([{ start: 1, end: 1.1 }, { start: 5, end: 5.1 }], 30);
    expect(times).toHaveLength(6);
    expect(times[0]).toBe(1);
    expect(times[2]).toBeCloseTo(1 + 2 / 30);
    expect(times[3]).toBe(5);
  });

  it('opens the export window on the whole project unless a range is asked for', () => {
    useUiStore.getState().openExport('selection');
    expect(useUiStore.getState().exportRange).toBe('selection');
    useUiStore.getState().openModal('export', false);
    useUiStore.getState().openModal('export');
    expect(useUiStore.getState().exportRange).toBe('all');
  });
});
