import type { MaskEasing, TimelineClip, TransformConfig, TransformKeyframe } from '../types/editor';

export const TRANSFORM_FIELDS = ['x', 'y', 'scale', 'rotation', 'opacity'] as const;

export function easeKeyframe(easing: MaskEasing | undefined, progress: number): number {
  const t = Math.max(0, Math.min(1, progress));
  if (easing === 'linear') return t;
  if (easing === 'ease-out') return 1 - (1 - t) ** 3;
  if (easing === 'spring') {
    if (t === 0 || t === 1) return t;
    return (1 - Math.exp(-4.6 * t) * Math.cos(Math.PI * 1.85 * t)) /
      (1 - Math.exp(-4.6) * Math.cos(Math.PI * 1.85));
  }
  return t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
}

export function frameTolerance(fps: number): number {
  return 0.5 / (fps || 30);
}

export function clipTime(clip: TimelineClip, playhead: number): number {
  return Math.max(0, Math.min(clip.duration, playhead - clip.start));
}

export function canEditVisualAt(clip: TimelineClip, playhead: number): boolean {
  return !['audio', 'voiceover', 'sfx', 'effect'].includes(clip.kind) &&
    playhead >= clip.start && playhead <= clip.start + clip.duration;
}

export function autoTransformKeyframes(clip: TimelineClip): boolean {
  return clip.autoTransformKeyframe ?? !['video', 'image'].includes(clip.kind);
}

export function transformValues(transform: TransformConfig): TransformKeyframe['values'] {
  const { x, y, scale, rotation, opacity } = transform;
  return { x, y, scale, rotation, opacity };
}

export function evaluateTransform(clip: TimelineClip, time: number): TransformConfig {
  const keys = clip.transformKeyframes;
  if (!keys?.length) return clip.transform;

  const index = keys.findIndex(key => key.time >= time);
  if (index === 0) return { ...clip.transform, ...keys[0].values };
  if (index < 0) return { ...clip.transform, ...keys[keys.length - 1].values };
  const left = keys[index - 1];
  const right = keys[index];
  const t = easeKeyframe(left.easing, (time - left.time) / (right.time - left.time || 1));
  const values = { ...left.values };
  for (const key of TRANSFORM_FIELDS) values[key] += (right.values[key] - values[key]) * t;
  return { ...clip.transform, ...values };
}

/** Preserve the animation at the same source times after a split or a left trim. */
export function rebaseClipKeyframes(clip: TimelineClip, offset: number): TimelineClip {
  if (!clip.transformKeyframes?.length && !clip.mask?.keyframes?.length) return clip;
  const shift = <T extends { time: number }>(key: T): T => ({ ...key, time: key.time - offset });
  return {
    ...clip,
    transformKeyframes: clip.transformKeyframes?.map(shift),
    mask: { ...clip.mask, keyframes: clip.mask?.keyframes?.map(shift) },
  };
}
