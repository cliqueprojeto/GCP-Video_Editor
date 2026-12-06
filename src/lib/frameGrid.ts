/**
 * Frame-accurate timeline helpers: the needle lands on the project's frame grid,
 * the ruler adapts down to single frames and precision dragging slows the needle.
 */

/** Timeline zoom limits in pixels per second. The top end gives tens of pixels per frame. */
export const MIN_ZOOM = 16;
export const MAX_ZOOM = 1600;

/** Pointer travel is divided by this while Shift is held on the needle (fine scrubbing). */
export const FINE_SCRUB_FACTOR = 8;

/** Rounds a time to the nearest frame start of the project (clean, drift-free values). */
export function snapToFrame(time: number, fps: number): number {
  const rate = fps > 0 ? fps : 30;
  if (!Number.isFinite(time) || time <= 0) return 0;
  return Math.round(time * rate) / rate;
}

/** Frame index (0-based) that is on screen at a timeline time. */
export function frameAt(time: number, fps: number): number {
  const rate = fps > 0 ? fps : 30;
  return Math.max(0, Math.floor(time * rate + 1e-6));
}

/** Label spacing for the ruler: the smallest step that keeps labels ~70px apart. */
export function rulerStep(pxPerSec: number, fps: number, minGapPx = 70): number {
  const rate = fps > 0 ? fps : 30;
  const frameSteps = [1, 2, 5, 10, 15].map((frames) => frames / rate).filter((step) => step < 1);
  const steps = [...frameSteps, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300];
  return steps.find((step) => step * pxPerSec >= minGapPx) ?? steps[steps.length - 1];
}

/** Ruler label: mm:ss on whole seconds, mm:ss:ff when the step goes below one second. */
export function formatRulerLabel(time: number, fps: number, step: number): string {
  const rate = fps > 0 ? fps : 30;
  const frame = Math.round(time * rate);
  const seconds = Math.floor(frame / rate);
  const mm = String(Math.floor(seconds / 60)).padStart(2, '0');
  const ss = String(seconds % 60).padStart(2, '0');
  if (step >= 1) return `${mm}:${ss}`;
  return `${mm}:${ss}:${String(Math.round(frame - seconds * rate)).padStart(2, '0')}`;
}

/**
 * Seeks land this far after a frame's start. Container timestamps are rounded to their own
 * time base, so a seek exactly on k/fps can fall a hair before frame k and show frame k-1.
 * One millisecond stays inside the frame up to 120 fps.
 */
export const FRAME_SEEK_EPSILON = 0.001;
