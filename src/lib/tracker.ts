/**
 * Object / person tracking by selection: the user places a mask over the subject, and the
 * tracker follows that region through the clip (template matching on a small grayscale copy of
 * each frame), writing mask keyframes so the mask — spotlight, blur, highlight ring… — follows it.
 * Fully local: no upload, no network.
 */
import type { MaskKeyframe, MediaAsset, TimelineClip } from '../types/editor';
import { openFrameReader } from './frameGrab';

export interface TrackOptions {
  projectW: number;
  projectH: number;
  /** Seconds between analysed frames. */
  step?: number;
  onProgress?: (p: number) => void;
  signal?: AbortSignal;
}

const AW = 200; // analysis width in px

function toGray(data: Uint8ClampedArray, w: number, h: number): Float32Array {
  const g = new Float32Array(w * h);
  for (let i = 0, j = 0; j < g.length; i += 4, j++) g[j] = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
  return g;
}

/** Sum of absolute differences of a template against `img` at (ox, oy) — sampled every 2 px. */
function sad(img: Float32Array, iw: number, tpl: Float32Array, ts: number, ox: number, oy: number, limit: number): number {
  let s = 0;
  for (let y = 0; y < ts; y += 2) {
    const row = (oy + y) * iw + ox;
    const trow = y * ts;
    for (let x = 0; x < ts; x += 2) s += Math.abs(img[row + x] - tpl[trow + x]);
    if (s > limit) return s;
  }
  return s;
}

function cut(img: Float32Array, iw: number, x0: number, y0: number, ts: number): Float32Array {
  const t = new Float32Array(ts * ts);
  for (let y = 0; y < ts; y++) for (let x = 0; x < ts; x++) t[y * ts + x] = img[(y0 + y) * iw + x0 + x];
  return t;
}

/**
 * Tracks the clip's current mask region from the clip-local time `fromLocal` to the end of the clip.
 * Returns mask keyframes (clip-local times) or null when the media cannot be read.
 */
export async function trackMaskRegion(
  clip: TimelineClip,
  asset: MediaAsset,
  fromLocal: number,
  opts: TrackOptions,
): Promise<MaskKeyframe[] | null> {
  const reader = await openFrameReader(asset);
  if (!reader || !reader.width || !reader.height) return null;
  try {
    const { projectW: W, projectH: H } = opts;
    const step = opts.step ?? 0.1;
    // Media rect on the canvas (contain fit + clip transform, rotation ignored).
    const srcRatio = reader.width / reader.height;
    let drawW = W;
    let drawH = W / srcRatio;
    if (drawH > H) {
      drawH = H;
      drawW = H * srcRatio;
    }
    const sc = clip.transform.scale || 1;
    drawW *= sc;
    drawH *= sc;
    const left = W / 2 + ((clip.transform.x || 0) / 100) * (W / 2) - drawW / 2;
    const top = H / 2 + ((clip.transform.y || 0) / 100) * (H / 2) - drawH / 2;
    const toA = (px: number, py: number) => [((px - left) / drawW) * AW, ((py - top) / drawH) * (AW / srcRatio)];
    const fromA = (ax: number, ay: number) => [left + (ax / AW) * drawW, top + (ay / (AW / srcRatio)) * drawH];

    const m = clip.mask;
    const baseR = Math.min(W, H) * 0.36 * ((m.scale || 100) / 100);
    const [ax0, ay0] = toA((m.x / 100) * W, (m.y / 100) * H);
    const ts = Math.max(10, Math.min(64, Math.round((baseR / drawW) * AW * 1.1))) | 0;
    const half = ts / 2;
    const search = Math.round(ts * 0.6 + 6);

    const speed = clip.speed || 1;
    const srcAt = (local: number) => (clip.trimStart || 0) + local * speed;
    const end = clip.duration;
    const frames = Math.max(1, Math.floor((end - fromLocal) / step));

    let f = await reader.read(srcAt(fromLocal), AW);
    if (!f) return null;
    let img = toGray(f.data, f.w, f.h);
    let cx = Math.max(half, Math.min(f.w - half - 1, ax0));
    let cy = Math.max(half, Math.min(f.h - half - 1, ay0));
    let tpl = cut(img, f.w, Math.round(cx - half), Math.round(cy - half), ts);
    const firstTpl = tpl;

    const kfs: MaskKeyframe[] = [];
    const push = (time: number) => {
      const [px, py] = fromA(cx, cy);
      kfs.push({
        id: `kf_trk_${kfs.length}_${Math.round(time * 1000)}`,
        time: Math.round(time * 1000) / 1000,
        x: Math.round(((px / W) * 100) * 100) / 100,
        y: Math.round(((py / H) * 100) * 100) / 100,
        scale: m.scale,
        rotation: m.rotation,
        feather: m.feather,
        easing: 'linear',
      });
    };
    push(fromLocal);

    for (let i = 1; i <= frames; i++) {
      if (opts.signal?.aborted) break;
      const t = Math.min(end, fromLocal + i * step);
      f = await reader.read(srcAt(t), AW);
      if (!f) break;
      img = toGray(f.data, f.w, f.h);
      const x0 = Math.round(cx - half);
      const y0 = Math.round(cy - half);
      let best = Infinity;
      let bx = x0;
      let by = y0;
      for (let dy = -search; dy <= search; dy++) {
        const oy = y0 + dy;
        if (oy < 0 || oy + ts >= f.h) continue;
        for (let dx = -search; dx <= search; dx++) {
          const ox = x0 + dx;
          if (ox < 0 || ox + ts >= f.w) continue;
          // Prefer small moves slightly (stabilises flat areas).
          const s = sad(img, f.w, tpl, ts, ox, oy, best) * (1 + (Math.abs(dx) + Math.abs(dy)) * 0.002);
          if (s < best) {
            best = s;
            bx = ox;
            by = oy;
          }
        }
      }
      cx = bx + half;
      cy = by + half;
      // Adapt the template slowly to lighting / pose changes, anchored to the first look.
      const cur = cut(img, f.w, bx, by, ts);
      const next = new Float32Array(tpl.length);
      for (let k = 0; k < next.length; k++) next[k] = tpl[k] * 0.7 + cur[k] * 0.2 + firstTpl[k] * 0.1;
      tpl = next;
      push(t);
      opts.onProgress?.(i / frames);
    }
    return kfs;
  } finally {
    reader.dispose();
  }
}
