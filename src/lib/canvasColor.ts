/**
 * Cross-platform Canvas 2D color grading and pixel effects.
 *
 * WebKitGTK (Linux) and older WebViews silently ignore `CanvasRenderingContext2D.filter`,
 * which previously made color presets such as Noir B&W, Sepia Classic, temperature shifts,
 * and blur/hologram/night-vision effects invisible on the preview and exported frames.
 *
 * This module performs fast, exact per-pixel color grading directly on ImageData so every
 * filter and effect matches its preview faithfully across Linux, Windows, macOS, and Android.
 */
import type { ColorGrade } from '../types/editor';

const clamp255 = (v: number): number => (v <= 0 ? 0 : v >= 255 ? 255 : v);
const clamp = (v: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, v));

let cachedCtxFilterSupport: boolean | null = null;

/**
 * Probes whether the runtime Canvas 2D implementation actually applies `ctx.filter`.
 */
export function supportsCanvasFilter(): boolean {
  if (cachedCtxFilterSupport !== null) return cachedCtxFilterSupport;
  if (typeof document === 'undefined') {
    cachedCtxFilterSupport = false;
    return false;
  }
  try {
    const c = document.createElement('canvas');
    c.width = 2;
    c.height = 2;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      cachedCtxFilterSupport = false;
      return false;
    }
    ctx.filter = 'grayscale(1)';
    ctx.fillStyle = '#ff0000';
    ctx.fillRect(0, 0, 2, 2);
    const px = ctx.getImageData(0, 0, 1, 1).data;
    // If grayscale(1) actually worked, red (255,0,0) becomes neutral gray (r === g === b).
    cachedCtxFilterSupport = Math.abs(px[0] - px[1]) <= 3 && Math.abs(px[1] - px[2]) <= 3 && px[0] < 200;
  } catch {
    cachedCtxFilterSupport = false;
  }
  return cachedCtxFilterSupport;
}

/**
 * Returns true if the given ColorGrade modifies pixels away from identity.
 */
export function hasActiveColorGrade(color: ColorGrade | undefined): boolean {
  if (!color) return false;
  const preset = (color.presetId || '').toLowerCase();
  if (preset && preset !== 'original' && preset !== 'none') return true;
  return (
    Math.abs(color.exposure || 0) > 0.5 ||
    Math.abs(color.contrast || 0) > 0.5 ||
    Math.abs(color.saturation || 0) > 0.5 ||
    Math.abs(color.temperature || 0) > 0.5 ||
    Math.abs(color.tint || 0) > 0.5 ||
    Math.abs(color.highlights || 0) > 0.5 ||
    Math.abs(color.shadows || 0) > 0.5 ||
    Math.abs(color.vibrance || 0) > 0.5 ||
    Math.abs(color.hue || 0) > 0.5 ||
    (color.sharpen || 0) > 1
  );
}

/**
 * Pure pixel buffer processor (also unit-testable in Node without a DOM canvas).
 * Modifies an RGBA Uint8ClampedArray in-place according to `color`.
 */
export function applyColorGradeToPixels(
  data: Uint8ClampedArray,
  color: ColorGrade,
): void {
  const preset = (color.presetId || '').toLowerCase();
  const isNoir =
    preset.includes('noir') ||
    preset.includes('bw') ||
    preset.includes('mono') ||
    (color.saturation ?? 0) <= -99;
  const sepiaAmount =
    preset === 'sepia-classic'
      ? 0.85
      : preset === 'vintage-1978'
        ? 0.36
        : preset === 'kodak-gold'
          ? 0.22
          : preset === 'vhs-retro'
            ? 0.16
            : preset.includes('sepia')
              ? 0.78
              : preset.includes('vintage')
                ? 0.28
                : 0;
  const isTealOrange = preset === 'cinema-teal-orange';
  const isCyberpunk = preset === 'cyberpunk-neon';
  const isBleach = preset === 'bleach-bypass';
  const isMatte = preset === 'moody-matte' || preset === 'matte-fade';

  // Exposure: photographic gain curve
  const exposureGain = Math.pow(2, clamp(color.exposure || 0, -100, 100) / 85);
  // Contrast around midpoint 128
  const contrastFactor = clamp(1 + (color.contrast || 0) / 85, 0.2, 2.8);
  // Saturation multiplier
  const satMult = isNoir ? 0 : clamp(1 + (color.saturation || 0) / 100, 0, 2.8);
  // Vibrance boost (stronger on less-saturated colors)
  const vibranceAmt = isNoir ? 0 : clamp(color.vibrance || 0, -100, 100) / 100;
  // Temperature (warm = +R/-B, cool = -R/+B)
  const tempNorm = clamp(color.temperature || 0, -100, 100) / 100;
  const tempR = 1 + tempNorm * 0.26;
  const tempG = 1 + tempNorm * 0.04;
  const tempB = 1 - tempNorm * 0.28;
  // Tint (magenta = +R/-G/+B, green = -R/+G/-B)
  const tintNorm = clamp(color.tint || 0, -100, 100) / 100;
  const tintR = 1 + tintNorm * 0.14;
  const tintG = 1 - tintNorm * 0.22;
  const tintB = 1 + tintNorm * 0.14;

  const rGain = exposureGain * tempR * tintR;
  const gGain = exposureGain * tempG * tintG;
  const bGain = exposureGain * tempB * tintB;

  const shadowsAmt = clamp(color.shadows || 0, -100, 100) / 100;
  const highlightsAmt = clamp(color.highlights || 0, -100, 100) / 100;
  const hasTone = Math.abs(shadowsAmt) > 0.01 || Math.abs(highlightsAmt) > 0.01;

  // Hue rotation matrix (exact Rodrigues rotation around (1,1,1) in RGB space)
  const hueDeg = clamp(color.hue || 0, -180, 180);
  const hasHue = !isNoir && Math.abs(hueDeg) > 0.5;
  let h00 = 1, h01 = 0, h02 = 0;
  let h10 = 0, h11 = 1, h12 = 0;
  let h20 = 0, h21 = 0, h22 = 1;
  if (hasHue) {
    const rad = (hueDeg * Math.PI) / 180;
    const cosA = Math.cos(rad);
    const sinA = Math.sin(rad);
    h00 = 0.213 + cosA * 0.787 - sinA * 0.213;
    h01 = 0.715 - cosA * 0.715 - sinA * 0.715;
    h02 = 0.072 - cosA * 0.072 + sinA * 0.928;
    h10 = 0.213 - cosA * 0.213 + sinA * 0.143;
    h11 = 0.715 + cosA * 0.285 + sinA * 0.140;
    h12 = 0.072 - cosA * 0.072 - sinA * 0.283;
    h20 = 0.213 - cosA * 0.213 - sinA * 0.787;
    h21 = 0.715 - cosA * 0.715 + sinA * 0.715;
    h22 = 0.072 + cosA * 0.928 + sinA * 0.072;
  }

  const matteLift = isMatte ? (preset === 'matte-fade' ? 24 : 16) : 0;
  const len = data.length;

  for (let i = 0; i < len; i += 4) {
    if (data[i + 3] === 0) continue;

    let r = data[i] * rGain;
    let g = data[i + 1] * gGain;
    let b = data[i + 2] * bGain;

    // Highlights & Shadows tonal curve
    if (hasTone) {
      const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      const clum = lum < 0 ? 0 : lum > 1 ? 1 : lum;
      const shadowW = (1 - clum) * (1 - clum);
      const highW = clum * clum;
      const delta = (shadowsAmt * shadowW * 68) + (highlightsAmt * highW * 68);
      r += delta;
      g += delta;
      b += delta;
    }

    // Contrast
    if (Math.abs(contrastFactor - 1) > 0.005) {
      r = (r - 128) * contrastFactor + 128;
      g = (g - 128) * contrastFactor + 128;
      b = (b - 128) * contrastFactor + 128;
    }

    // Split-toning signature looks so cinema presets visibly match their name
    if (isTealOrange) {
      const lum = clamp((0.299 * r + 0.587 * g + 0.114 * b) / 255, 0, 1);
      const sh = (1 - lum) * (1 - lum);
      const hi = lum * lum;
      // Push shadows toward cinema teal and highlights/skin toward warm orange
      r += hi * 28 - sh * 20;
      g += sh * 10 + hi * 6;
      b += sh * 32 - hi * 22;
    } else if (isCyberpunk) {
      const lum = clamp((0.299 * r + 0.587 * g + 0.114 * b) / 255, 0, 1);
      const sh = 1 - lum;
      // Deep cyan shadows + vibrant magenta highlights
      r += lum * 32 - sh * 14;
      g -= Math.abs(lum - 0.5) * 16;
      b += sh * 36 + lum * 22;
    } else if (isBleach) {
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      // Silver-retention overlay blend
      const ov = lum < 128 ? (2 * lum * lum) / 255 : 255 - (2 * (255 - lum) * (255 - lum)) / 255;
      r = r * 0.62 + ov * 0.38;
      g = g * 0.62 + ov * 0.38;
      b = b * 0.62 + ov * 0.38;
    }

    // Hue rotation
    if (hasHue) {
      const nr = r * h00 + g * h01 + b * h02;
      const ng = r * h10 + g * h11 + b * h12;
      const nb = r * h20 + g * h21 + b * h22;
      r = nr;
      g = ng;
      b = nb;
    }

    // Saturation & Vibrance (or pure Noir grayscale)
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    if (isNoir) {
      r = lum;
      g = lum;
      b = lum;
    } else {
      let s = satMult;
      if (Math.abs(vibranceAmt) > 0.01) {
        const maxC = r > g ? (r > b ? r : b) : (g > b ? g : b);
        const minC = r < g ? (r < b ? r : b) : (g < b ? g : b);
        const curSat = maxC > 1 ? (maxC - minC) / maxC : 0;
        s += vibranceAmt * (1 - curSat) * 0.85;
      }
      if (Math.abs(s - 1) > 0.005) {
        r = lum + (r - lum) * s;
        g = lum + (g - lum) * s;
        b = lum + (b - lum) * s;
      }
    }

    // Sepia matrix
    if (sepiaAmount > 0.01) {
      const sr = r * 0.393 + g * 0.769 + b * 0.189;
      const sg = r * 0.349 + g * 0.686 + b * 0.168;
      const sb = r * 0.272 + g * 0.534 + b * 0.131;
      const inv = 1 - sepiaAmount;
      r = r * inv + sr * sepiaAmount;
      g = g * inv + sg * sepiaAmount;
      b = b * inv + sb * sepiaAmount;
    }

    // Matte lifted blacks
    if (matteLift > 0) {
      const scale = (255 - matteLift) / 255;
      r = matteLift + r * scale;
      g = matteLift + g * scale;
      b = matteLift + b * scale;
    }

    data[i] = clamp255(r);
    data[i + 1] = clamp255(g);
    data[i + 2] = clamp255(b);
  }
}

/**
 * Fast unsharp-like clarity pass for sharpen > 0 (3x3 center-weighted kernel).
 */
function applySharpenPass(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  amount: number,
): void {
  const k = clamp(amount / 100, 0, 1) * 0.75;
  if (k < 0.04 || w < 3 || h < 3) return;
  const copy = new Uint8ClampedArray(data);
  const stride = w * 4;
  for (let y = 1; y < h - 1; y++) {
    const row = y * stride;
    for (let x = 1; x < w - 1; x++) {
      const i = row + x * 4;
      if (copy[i + 3] === 0) continue;
      for (let c = 0; c < 3; c++) {
        const center = copy[i + c];
        const avg =
          (copy[i - 4 + c] + copy[i + 4 + c] + copy[i - stride + c] + copy[i + stride + c]) * 0.25;
        data[i + c] = clamp255(center + (center - avg) * k * 2.2);
      }
    }
  }
}

/**
 * Applies the full color grade to a Canvas 2D context in-place.
 * Returns true if applied via pixel processing, or false if the canvas was tainted/unreadable.
 */
export function applyColorGradeToCanvas(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  color: ColorGrade,
  skipSharpen = false,
): boolean {
  if (!hasActiveColorGrade(color) || w <= 0 || h <= 0) return false;
  let img: ImageData;
  try {
    img = ctx.getImageData(0, 0, w, h);
  } catch {
    return false;
  }
  applyColorGradeToPixels(img.data, color);
  if (!skipSharpen && (color.sharpen || 0) > 8 && w * h <= 1920 * 1080) {
    applySharpenPass(img.data, w, h, color.sharpen);
  }
  ctx.putImageData(img, 0, 0);
  return true;
}

/**
 * Cross-platform separable box blur on an RGBA ImageData buffer (works even when ctx.filter is ignored).
 */
export function boxBlurImageData(
  img: ImageData,
  radius: number,
): void {
  const r = Math.max(1, Math.min(24, Math.round(radius)));
  const { width: w, height: h, data } = img;
  if (w < 2 || h < 2) return;
  const tmp = new Uint8ClampedArray(data.length);
  const div = r * 2 + 1;

  // Horizontal pass
  for (let y = 0; y < h; y++) {
    const row = y * w * 4;
    let sr = 0, sg = 0, sb = 0, sa = 0;
    for (let dx = -r; dx <= r; dx++) {
      const cx = clamp(dx, 0, w - 1);
      const idx = row + cx * 4;
      sr += data[idx];
      sg += data[idx + 1];
      sb += data[idx + 2];
      sa += data[idx + 3];
    }
    for (let x = 0; x < w; x++) {
      const out = row + x * 4;
      tmp[out] = sr / div;
      tmp[out + 1] = sg / div;
      tmp[out + 2] = sb / div;
      tmp[out + 3] = sa / div;
      const remX = clamp(x - r, 0, w - 1);
      const addX = clamp(x + r + 1, 0, w - 1);
      const rIdx = row + remX * 4;
      const aIdx = row + addX * 4;
      sr += data[aIdx] - data[rIdx];
      sg += data[aIdx + 1] - data[rIdx + 1];
      sb += data[aIdx + 2] - data[rIdx + 2];
      sa += data[aIdx + 3] - data[rIdx + 3];
    }
  }

  // Vertical pass
  for (let x = 0; x < w; x++) {
    let sr = 0, sg = 0, sb = 0, sa = 0;
    for (let dy = -r; dy <= r; dy++) {
      const cy = clamp(dy, 0, h - 1);
      const idx = (cy * w + x) * 4;
      sr += tmp[idx];
      sg += tmp[idx + 1];
      sb += tmp[idx + 2];
      sa += tmp[idx + 3];
    }
    for (let y = 0; y < h; y++) {
      const out = (y * w + x) * 4;
      data[out] = sr / div;
      data[out + 1] = sg / div;
      data[out + 2] = sb / div;
      data[out + 3] = sa / div;
      const remY = clamp(y - r, 0, h - 1);
      const addY = clamp(y + r + 1, 0, h - 1);
      const rIdx = (remY * w + x) * 4;
      const aIdx = (addY * w + x) * 4;
      sr += tmp[aIdx] - tmp[rIdx];
      sg += tmp[aIdx + 1] - tmp[rIdx + 1];
      sb += tmp[aIdx + 2] - tmp[rIdx + 2];
      sa += tmp[aIdx + 3] - tmp[rIdx + 3];
    }
  }
}

/**
 * Applies a pixel-level monochrome/tint/contrast/sepia/glow transform on a canvas
 * without relying on `ctx.filter`. Used by VFX (hologram, night-vision, old-film, neon-glow, energy-aura).
 */
export function applyPixelTintTransform(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  opts: {
    grayscale?: boolean;
    sepia?: number;
    brightness?: number;
    contrast?: number;
    saturate?: number;
    hueDeg?: number;
    blurRadius?: number;
  },
): boolean {
  if (w <= 0 || h <= 0) return false;
  let img: ImageData;
  try {
    img = ctx.getImageData(0, 0, w, h);
  } catch {
    return false;
  }
  const d = img.data;
  const br = opts.brightness ?? 1;
  const ct = opts.contrast ?? 1;
  const sat = opts.grayscale ? 0 : (opts.saturate ?? 1);
  const sep = opts.sepia ?? 0;
  const hueDeg = opts.hueDeg ?? 0;
  const hasHue = !opts.grayscale && Math.abs(hueDeg) > 0.5;
  let h00 = 1, h01 = 0, h02 = 0;
  let h10 = 0, h11 = 1, h12 = 0;
  let h20 = 0, h21 = 0, h22 = 1;
  if (hasHue) {
    const rad = (hueDeg * Math.PI) / 180;
    const cosA = Math.cos(rad);
    const sinA = Math.sin(rad);
    h00 = 0.213 + cosA * 0.787 - sinA * 0.213;
    h01 = 0.715 - cosA * 0.715 - sinA * 0.715;
    h02 = 0.072 - cosA * 0.072 + sinA * 0.928;
    h10 = 0.213 - cosA * 0.213 + sinA * 0.143;
    h11 = 0.715 + cosA * 0.285 + sinA * 0.140;
    h12 = 0.072 - cosA * 0.072 - sinA * 0.283;
    h20 = 0.213 - cosA * 0.213 - sinA * 0.787;
    h21 = 0.715 - cosA * 0.715 + sinA * 0.715;
    h22 = 0.072 + cosA * 0.928 + sinA * 0.072;
  }

  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] === 0) continue;
    let r = d[i] * br;
    let g = d[i + 1] * br;
    let b = d[i + 2] * br;
    if (Math.abs(ct - 1) > 0.005) {
      r = (r - 128) * ct + 128;
      g = (g - 128) * ct + 128;
      b = (b - 128) * ct + 128;
    }
    if (hasHue) {
      const nr = r * h00 + g * h01 + b * h02;
      const ng = r * h10 + g * h11 + b * h12;
      const nb = r * h20 + g * h21 + b * h22;
      r = nr;
      g = ng;
      b = nb;
    }
    if (opts.grayscale || Math.abs(sat - 1) > 0.005) {
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      r = lum + (r - lum) * sat;
      g = lum + (g - lum) * sat;
      b = lum + (b - lum) * sat;
    }
    if (sep > 0.01) {
      const sr = r * 0.393 + g * 0.769 + b * 0.189;
      const sg = r * 0.349 + g * 0.686 + b * 0.168;
      const sb = r * 0.272 + g * 0.534 + b * 0.131;
      const inv = 1 - sep;
      r = r * inv + sr * sep;
      g = g * inv + sg * sep;
      b = b * inv + sb * sep;
    }
    d[i] = clamp255(r);
    d[i + 1] = clamp255(g);
    d[i + 2] = clamp255(b);
  }

  if (opts.blurRadius && opts.blurRadius >= 1) {
    boxBlurImageData(img, opts.blurRadius);
  }
  ctx.putImageData(img, 0, 0);
  return true;
}
