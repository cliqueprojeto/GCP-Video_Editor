/**
 * Automatic reframing when the project's aspect ratio changes (e.g. a horizontal recording turned
 * into a vertical video for social media, or the other way around).
 *
 * Modes:
 * - `smart`: fills the frame and centers the crop on the subject. A few frames of each clip are
 *   decoded by the native preview server and the crop window with the most visual detail
 *   (edge energy, with a mild bias to the center) is chosen.
 * - `fill`: fills the frame with a centered crop.
 * - `fit`: shows the whole picture (bars where the ratios differ).
 * - `blur`: shows the whole picture over a blurred, enlarged copy of itself.
 * - `keep`: changes only the canvas.
 *
 * Only full-frame clips on video tracks are touched: picture-in-picture, logos and stickers keep
 * the transform the user gave them.
 */
import type { MediaAsset, ProjectData, TimelineClip } from '../types/editor';

export type ReframeMode = 'smart' | 'fill' | 'fit' | 'blur' | 'keep';

/** Scale over the contain-fit that makes a `srcW×srcH` picture cover a `w×h` canvas. */
export function coverScale(srcW: number, srcH: number, w: number, h: number): number {
  if (!(srcW > 0 && srcH > 0 && w > 0 && h > 0)) return 1;
  const src = srcW / srcH;
  const dst = w / h;
  return Math.max(src / dst, dst / src);
}

/** Size of the contain-fit drawing of the picture on the canvas (what scale 1 means). */
function containSize(srcW: number, srcH: number, w: number, h: number): { dw: number; dh: number } {
  const src = srcW / Math.max(1, srcH);
  const dst = w / Math.max(1, h);
  return src > dst ? { dw: w, dh: w / src } : { dw: h * src, dh: h };
}

/**
 * Transform offset (the `x`/`y` percent of half the canvas) that puts the subject at relative
 * position `cx, cy` (0..1 of the source picture) in the middle, without uncovering the canvas.
 */
export function subjectOffset(
  cx: number,
  cy: number,
  srcW: number,
  srcH: number,
  w: number,
  h: number,
  scale: number,
): { x: number; y: number } {
  const { dw, dh } = containSize(srcW, srcH, w, h);
  const drawnW = dw * scale;
  const drawnH = dh * scale;
  const maxX = Math.max(0, (drawnW - w) / 2);
  const maxY = Math.max(0, (drawnH - h) / 2);
  const ox = Math.max(-maxX, Math.min(maxX, -(cx - 0.5) * drawnW));
  const oy = Math.max(-maxY, Math.min(maxY, -(cy - 0.5) * drawnH));
  const round = (v: number) => Math.round(v * 100) / 100;
  return { x: round((ox / (w / 2)) * 100) || 0, y: round((oy / (h / 2)) * 100) || 0 };
}

/**
 * Center (0..1) of the most detailed window of `windowFraction` of the picture along one axis.
 * `energy` holds one value per column (or row).
 */
export function bestWindowCenter(energy: number[], windowFraction: number): number {
  const n = energy.length;
  if (!n) return 0.5;
  const win = Math.max(1, Math.min(n, Math.round(n * windowFraction)));
  if (win >= n) return 0.5;
  // A gentle center prior keeps flat pictures centered and breaks ties toward the middle.
  const weighted = energy.map((value, i) => value * (1 - 0.35 * Math.abs((i + 0.5) / n - 0.5)));
  let sum = 0;
  for (let i = 0; i < win; i++) sum += weighted[i];
  let best = sum;
  let bestStart = 0;
  for (let start = 1; start + win <= n; start++) {
    sum += weighted[start + win - 1] - weighted[start - 1];
    if (sum > best + 1e-9) {
      best = sum;
      bestStart = start;
    }
  }
  const total = weighted.reduce((a, b) => a + b, 0);
  if (total <= 1e-9) return 0.5;
  return (bestStart + win / 2) / n;
}

/** Edge energy per column and per row of an RGBA picture. */
export function edgeEnergy(data: Uint8ClampedArray, width: number, height: number): { cols: number[]; rows: number[] } {
  const cols = new Array<number>(width).fill(0);
  const rows = new Array<number>(height).fill(0);
  const lum = (i: number) => data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = (y * width + x) * 4;
      const gx = lum(i + 4) - lum(i - 4);
      const gy = lum(i + width * 4) - lum(i - width * 4);
      const g = Math.abs(gx) + Math.abs(gy);
      cols[x] += g;
      rows[y] += g;
    }
  }
  return { cols, rows };
}

/** Whether a clip is a full-frame layer (fit or fill) that reframing should adapt. */
export function isFullFrame(clip: TimelineClip, asset: MediaAsset | undefined, project: ProjectData): boolean {
  if (clip.kind !== 'video' && clip.kind !== 'image') return false;
  const track = project.tracks.find((tr) => tr.id === clip.trackId);
  if (track?.kind !== 'video') return false;
  const s = clip.transform.scale || 1;
  const cover = asset ? coverScale(asset.width, asset.height, project.width, project.height) : 1;
  const nearFit = Math.abs(s - 1) < 0.03;
  const nearFill = Math.abs(s - cover) < 0.03 * cover;
  return (nearFit || nearFill) && Math.abs(clip.transform.rotation || 0) < 0.5;
}

/**
 * Reframes the full-frame clips of `project` for a canvas of `w×h`. `subjects` gives, per clip id,
 * the subject center measured by the smart mode.
 */
export function reframeClips(
  project: ProjectData,
  w: number,
  h: number,
  mode: ReframeMode,
  subjects: Map<string, { cx: number; cy: number }> = new Map(),
): TimelineClip[] {
  if (mode === 'keep') return project.clips;
  const assets = new Map(project.assets.map((asset) => [asset.id, asset]));
  return project.clips.map((clip) => {
    const asset = clip.assetId ? assets.get(clip.assetId) : undefined;
    if (!asset || !isFullFrame(clip, asset, project)) return clip;
    const fill = mode === 'smart' || mode === 'fill';
    const scale = fill ? Math.round(coverScale(asset.width, asset.height, w, h) * 1000) / 1000 : 1;
    const subject = mode === 'smart' ? subjects.get(clip.id) : undefined;
    const offset = subject && fill
      ? subjectOffset(subject.cx, subject.cy, asset.width, asset.height, w, h, scale)
      : { x: 0, y: 0 };
    const before = clip.transform.scale || 1;
    const ratio = scale / before;
    return {
      ...clip,
      backdrop: mode === 'blur' ? 'blur' : undefined,
      transform: { ...clip.transform, scale, x: offset.x, y: offset.y },
      transformKeyframes: clip.transformKeyframes?.map((kf) => ({
        ...kf,
        values: {
          ...kf.values,
          scale: Math.round(kf.values.scale * ratio * 1000) / 1000,
          x: kf.values.x + offset.x - (clip.transform.x || 0),
          y: kf.values.y + offset.y - (clip.transform.y || 0),
        },
      })),
    };
  });
}

/**
 * Subject center of a clip: frames at 25 %, 50 % and 75 % of it, decoded small by the native
 * preview server, scored by edge energy. Undefined where the native decoder is not available.
 */
export async function measureSubject(
  clip: TimelineClip,
  asset: MediaAsset,
  w: number,
  h: number,
): Promise<{ cx: number; cy: number } | undefined> {
  const path = asset.proxyPath || asset.localPath;
  if (!path || asset.kind !== 'video') return undefined;
  const { invoke } = await import('@tauri-apps/api/core');
  const rate = 10;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return undefined;
  const cols: number[] = [];
  const rows: number[] = [];
  for (const at of [0.25, 0.5, 0.75]) {
    const media = (clip.trimStart || 0) + clip.duration * (clip.speed || 1) * at;
    try {
      const bytes = await invoke<ArrayBuffer>('preview_frame', {
        lane: `reframe-${clip.id}`,
        path,
        maxWidth: 192,
        maxHeight: 192,
        rate,
        index: Math.max(0, Math.floor(media * rate)),
        ahead: 0,
        waitMs: 8000,
      });
      if (!bytes || !bytes.byteLength) continue;
      const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }));
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      ctx.drawImage(bitmap, 0, 0);
      bitmap.close();
      const { cols: c, rows: r } = edgeEnergy(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height);
      c.forEach((value, i) => { cols[i] = (cols[i] || 0) + value; });
      r.forEach((value, i) => { rows[i] = (rows[i] || 0) + value; });
    } catch {
      // A frame that cannot be decoded only weakens the estimate.
    }
  }
  // The `reframe-…` decoders close by themselves once idle.
  if (!cols.length) return undefined;
  const scale = coverScale(asset.width, asset.height, w, h);
  const { dw, dh } = containSize(asset.width, asset.height, w, h);
  // Fraction of the picture that stays visible on each axis after the cover crop.
  const visibleX = Math.min(1, w / (dw * scale));
  const visibleY = Math.min(1, h / (dh * scale));
  return {
    cx: visibleX < 0.999 ? bestWindowCenter(cols, visibleX) : 0.5,
    cy: visibleY < 0.999 ? bestWindowCenter(rows, visibleY) : 0.5,
  };
}
