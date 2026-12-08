import { indexClipIntervals } from '../src/lib/clipIntervals';
import type { TimelineClip } from '../src/types/editor';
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

describe('consulta de clipes na prévia', () => {
  const clip = (id: string, start: number, duration: number) => ({ id, start, duration }) as TimelineClip;

  it('preserva a ordem do projeto para sobreposições e distingue o fim da mídia do fim visual', () => {
    const clips = [clip('overlay', 0, 30), clip('second', 5, 5), clip('first', 0, 5)];
    const query = indexClipIntervals(clips);
    expect(query(5)).toEqual([clips[0], clips[1]]);
    expect(query(5, 5, true)).toEqual(clips);
    expect(query(2, 5)).toEqual(clips);
    expect(query(31)).toEqual([]);
  });

  it('localiza clipes curtos depois de uma camada longa em um projeto grande', () => {
    const background = clip('background', 0, 2000);
    const cuts = Array.from({ length: 1000 }, (_, index) => clip(String(index), index * 2, 1));
    const query = indexClipIntervals([background, ...cuts]);
    expect(query(1650, 1653)).toEqual([background, cuts[825], cuts[826]]);
    expect(indexClipIntervals([])(10)).toEqual([]);
  });
});
