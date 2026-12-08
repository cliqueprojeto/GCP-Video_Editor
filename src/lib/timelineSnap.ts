/**
 * Magnetic alignment on the timeline: while a clip is dragged or trimmed, its edges are pulled
 * to the edges of the clips on every other track, the needle, markers, In/Out and zero. The pull
 * distance is measured in screen pixels, so it feels the same at every zoom level, and the
 * matched time is returned so the timeline can draw a vertical guide across all tracks.
 */
import type { ProjectData } from '../types/editor';
import { snapToFrame } from './frameGrid';

/** Pull distance in screen pixels. */
export const SNAP_PX = 10;

export interface SnapResult {
  /** Snapped time (the start for a move, the edge itself for a trim). */
  time: number;
  /** Time of the aligned edge, for the vertical guide; null when nothing was matched. */
  guide: number | null;
}

/** Every time an edge can align to, except the edges of the clips being moved. */
export function snapTargets(project: ProjectData, playhead: number, exclude: Set<string>): number[] {
  const points = new Set<number>([0, playhead]);
  for (const marker of project.markers) points.add(marker.time);
  if (project.inPoint != null) points.add(project.inPoint);
  if (project.outPoint != null) points.add(project.outPoint);
  for (const clip of project.clips) {
    if (exclude.has(clip.id)) continue;
    points.add(clip.start);
    points.add(clip.start + clip.duration);
  }
  return [...points].filter((value) => Number.isFinite(value)).sort((a, b) => a - b);
}

function closest(points: number[], time: number): { point: number; distance: number } | null {
  let lo = 0;
  let hi = points.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (points[mid] < time) lo = mid + 1;
    else hi = mid;
  }
  let best: { point: number; distance: number } | null = null;
  for (const i of [lo - 1, lo]) {
    const point = points[i];
    if (point === undefined) continue;
    const distance = Math.abs(point - time);
    if (!best || distance < best.distance) best = { point, distance };
  }
  return best;
}

/**
 * Snaps a moved clip: whichever of its start or end edge is nearest to a target wins. Without a
 * match the start lands on the project's frame grid.
 */
export function snapMove(
  start: number,
  duration: number,
  points: number[],
  pxPerSec: number,
  fps: number,
): SnapResult {
  const threshold = SNAP_PX / Math.max(1e-6, pxPerSec);
  const head = closest(points, start);
  const tail = closest(points, start + duration);
  const headHit = head && head.distance <= threshold ? head : null;
  const tailHit = tail && tail.distance <= threshold ? tail : null;
  if (headHit && (!tailHit || headHit.distance <= tailHit.distance)) {
    return { time: Math.max(0, headHit.point), guide: headHit.point };
  }
  if (tailHit && tailHit.point - duration >= 0) {
    return { time: tailHit.point - duration, guide: tailHit.point };
  }
  return { time: snapToFrame(Math.max(0, start), fps), guide: null };
}

/** Snaps one edge (trimming): to a target within reach, else to the frame grid. */
export function snapEdge(time: number, points: number[], pxPerSec: number, fps: number): SnapResult {
  const threshold = SNAP_PX / Math.max(1e-6, pxPerSec);
  const hit = closest(points, time);
  if (hit && hit.distance <= threshold) return { time: hit.point, guide: hit.point };
  return { time: snapToFrame(Math.max(0, time), fps), guide: null };
}
