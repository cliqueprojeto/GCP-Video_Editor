/**
 * Chroma key / color-select background removal and replacement.
 *
 * Runs on a downscaled copy of the clip frame (max 1280 px wide in the preview, full size up to
 * 1920 px when exporting), so it stays real time on phones.
 */
import type { KeyConfig } from '../types/editor';

export const DEFAULT_KEY: KeyConfig = {
  enabled: false,
  mode: 'chroma',
  color: '#00ff00',
  similarity: 38,
  smoothness: 12,
  spill: 50,
  bgMode: 'transparent',
  bgColor: '#0f172a',
  invert: false,
};

let maxKeyWidth = 1280;
/** The exporter raises the processing size so the final video keeps full detail. */
export function setChromaKeyQuality(maxWidth: number) {
  maxKeyWidth = Math.max(320, Math.min(3840, Math.round(maxWidth)));
}

type Scratch = { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D };
let scratch: Scratch | null = null;
let bgScratch: Scratch | null = null;
let blurScratch: Scratch | null = null;
function getCanvas(cur: Scratch | null, w: number, h: number): Scratch | null {
  if (typeof document === 'undefined') return null;
  if (!cur) {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D | null;
    if (!ctx) return null;
    cur = { canvas, ctx };
  }
  if (cur.canvas.width !== w || cur.canvas.height !== h) {
    cur.canvas.width = w;
    cur.canvas.height = h;
  }
  cur.ctx.setTransform(1, 0, 0, 1, 0, 0);
  cur.ctx.globalAlpha = 1;
  cur.ctx.globalCompositeOperation = 'source-over';
  cur.ctx.filter = 'none';
  return cur;
}

export function hexToRgb(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return [0, 255, 0];
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgbToHex(r: number, g: number, b: number): string {
  return `#${[r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`;
}

const cb = (r: number, g: number, b: number) => -0.168736 * r - 0.331264 * g + 0.5 * b;
const cr = (r: number, g: number, b: number) => 0.5 * r - 0.418688 * g - 0.081312 * b;

/** Applies the key in place on RGBA pixel data. Exported for tests. */
export function keyPixels(data: Uint8ClampedArray, key: KeyConfig): void {
  const [kr, kg, kb] = hexToRgb(key.color);
  const kCb = cb(kr, kg, kb);
  const kCr = cr(kr, kg, kb);
  const sim = Math.max(0.001, key.similarity / 100);
  const smooth = Math.max(0.001, key.smoothness / 100);
  const spill = Math.max(0, Math.min(1, key.spill / 100));
  // Dominant channel of the key color (for spill suppression)
  const dom = kg >= kr && kg >= kb ? 1 : kb >= kr ? 2 : 0;
  const invert = !!key.invert;

  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    let d: number;
    switch (key.mode) {
      case 'color': {
        const dr = r - kr;
        const dg = g - kg;
        const db = b - kb;
        d = Math.sqrt(dr * dr + dg * dg + db * db) / 441.7;
        break;
      }
      case 'luma-dark':
        d = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
        break;
      case 'luma-light':
        d = 1 - (0.299 * r + 0.587 * g + 0.114 * b) / 255;
        break;
      default: {
        const dCb = cb(r, g, b) - kCb;
        const dCr = cr(r, g, b) - kCr;
        d = Math.sqrt(dCb * dCb + dCr * dCr) / 255;
      }
    }
    // 0 inside the key (removed), 1 outside (kept)
    let a = (d - sim * 0.5) / (smooth * 0.5);
    a = a < 0 ? 0 : a > 1 ? 1 : a;
    if (invert) a = 1 - a;
    if (a <= 0) {
      data[i + 3] = 0;
      continue;
    }
    if (spill > 0 && (key.mode === 'chroma' || key.mode === 'color')) {
      const c0 = dom === 0 ? r : dom === 1 ? g : b;
      const o1 = dom === 0 ? g : r;
      const o2 = dom === 2 ? g : dom === 1 ? b : b;
      const limit = Math.max(o1, o2);
      if (c0 > limit) {
        const nv = c0 - (c0 - limit) * spill;
        if (dom === 0) data[i] = nv;
        else if (dom === 1) data[i + 1] = nv;
        else data[i + 2] = nv;
      }
    }
    data[i + 3] = Math.round(data[i + 3] * a);
  }
}

/**
 * Returns a canvas with the keyed media (and its replacement background, if any) at the size it
 * will be drawn, or null if keying is off or impossible.
 */
export function renderKeyedSource(
  source: CanvasImageSource,
  drawW: number,
  drawH: number,
  key: KeyConfig | undefined,
): HTMLCanvasElement | null {
  if (!key?.enabled) return null;
  const ratio = drawH / Math.max(1, drawW);
  const w = Math.max(2, Math.round(Math.min(drawW, maxKeyWidth)));
  const h = Math.max(2, Math.round(w * ratio));
  scratch = getCanvas(scratch, w, h);
  if (!scratch) return null;
  const { ctx, canvas } = scratch;
  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(source, 0, 0, w, h);
  let img: ImageData;
  try {
    img = ctx.getImageData(0, 0, w, h);
  } catch {
    return null; // tainted media: draw unkeyed rather than crash
  }
  keyPixels(img.data, key);
  ctx.putImageData(img, 0, 0);

  if (key.bgMode === 'transparent') return canvas;

  bgScratch = getCanvas(bgScratch, w, h);
  if (!bgScratch) return canvas;
  const b = bgScratch.ctx;
  b.clearRect(0, 0, w, h);
  if (key.bgMode === 'blur') {
    // 1/4-scale blur is 30x-60x faster on WebKitGTK/Cairo CPU rasterizers and visually identical.
    const bw = Math.max(32, Math.round(w * 0.25));
    const bh = Math.max(18, Math.round(h * 0.25));
    blurScratch = getCanvas(blurScratch, bw, bh);
    if (blurScratch) {
      const r = Math.max(1.5, Math.round(bw / 55));
      blurScratch.ctx.clearRect(0, 0, bw, bh);
      blurScratch.ctx.filter = `blur(${r}px) brightness(0.9)`;
      blurScratch.ctx.drawImage(source, -bw * 0.06, -bh * 0.06, bw * 1.12, bh * 1.12);
      blurScratch.ctx.filter = 'none';
      b.imageSmoothingEnabled = true;
      b.drawImage(blurScratch.canvas, 0, 0, w, h);
    } else {
      b.filter = `blur(${Math.max(4, Math.round(w / 60))}px) brightness(0.9)`;
      b.drawImage(source, -w * 0.05, -h * 0.05, w * 1.1, h * 1.1);
      b.filter = 'none';
    }
  } else {
    b.fillStyle = key.bgColor || '#000000';
    b.fillRect(0, 0, w, h);
  }
  b.drawImage(canvas, 0, 0);
  return bgScratch.canvas;
}

/**
 * Guesses the background color from the frame border (most common chroma among the edge pixels).
 * Used by the "detect background automatically" button.
 */
export function detectBackgroundColor(source: CanvasImageSource, srcW: number, srcH: number): string | null {
  const w = 96;
  const h = Math.max(2, Math.round((w * srcH) / Math.max(1, srcW)));
  const s = getCanvas(null, w, h);
  if (!s) return null;
  s.ctx.drawImage(source, 0, 0, w, h);
  let data: Uint8ClampedArray;
  try {
    data = s.ctx.getImageData(0, 0, w, h).data;
  } catch {
    return null;
  }
  const buckets = new Map<number, { n: number; r: number; g: number; b: number }>();
  const add = (x: number, y: number) => {
    const i = (y * w + x) * 4;
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const k = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5);
    const e = buckets.get(k) ?? { n: 0, r: 0, g: 0, b: 0 };
    e.n++;
    e.r += r;
    e.g += g;
    e.b += b;
    buckets.set(k, e);
  };
  const band = Math.max(2, Math.round(w * 0.06));
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (x < band || x >= w - band || y < band || y >= h - band) add(x, y);
    }
  }
  let best: { n: number; r: number; g: number; b: number } | null = null;
  for (const e of buckets.values()) if (!best || e.n > best.n) best = e;
  if (!best) return null;
  return rgbToHex(best.r / best.n, best.g / best.n, best.b / best.n);
}
