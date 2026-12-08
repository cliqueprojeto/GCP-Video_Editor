import { describe, expect, it } from 'vitest';
import { snapEdge, snapMove } from '../src/lib/timelineSnap';

describe('timeline magnetism', () => {
  const points = [0, 2, 4.9, 10];

  it('pulls the nearest edge within a pixel distance that follows the zoom', () => {
    // 100 px/s: 10 px = 0.1 s. Start 4.85 sits 0.05 s from the cut at 4.9.
    expect(snapMove(4.85, 3, points, 100, 30)).toEqual({ time: 4.9, guide: 4.9 });
    // The end edge (6.95 + 3 = 9.95) aligns to 10 instead.
    expect(snapMove(6.95, 3, points, 100, 30)).toEqual({ time: 7, guide: 10 });
    // Zoomed out (20 px/s) the same 0.3 s is within reach; zoomed in (400 px/s) it is not.
    expect(snapMove(4.6, 1, points, 20, 30).guide).toBe(4.9);
    expect(snapMove(4.6, 1, points, 400, 30).guide).toBeNull();
  });

  it('lands on the frame grid when nothing is near', () => {
    const r = snapMove(6.012, 1, points, 400, 30);
    expect(r.guide).toBeNull();
    expect(Math.round(r.time * 30)).toBeCloseTo(r.time * 30, 9);
  });

  it('snaps a trimmed edge', () => {
    expect(snapEdge(1.97, points, 100, 30)).toEqual({ time: 2, guide: 2 });
    expect(snapEdge(3, points, 100, 30).guide).toBeNull();
  });
});
