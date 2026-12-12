import type {
  AnimatedButtonStyle,
  ColorGrade,
  DrawingStroke,
  IconStyleConfig,
  KeycapTheme,
  MaskConfig,
  TransformConfig,
  MaskShape,
  ProjectData,
  ShapeStyleConfig,
  TextAnimationType,
  TextStyleConfig,
  TimelineClip,
  TimelineTrack,
  TransitionConfig,
  VfxConfig,
} from '../types/editor';
import { computeClipGainEnvelope } from './audioEngine';
import { drawPremiumVfx } from './vfxPremium';
import { drawTextWithEffect } from './textEffects';
import { drawVideoFrameOverlay } from './videoFrames';
import { renderKeyedSource } from './chromaKey';
import { easeKeyframe, evaluateTransform } from './keyframes';
import { applyMotionToTransform, evaluateMotion, hasMotion } from './motion';
import { previewVfxDensity } from './hardwareTuning';
import { effectiveClip } from './clipEffects';
import {
  applyColorGradeToCanvas,
  applyPixelTintTransform,
  hasActiveColorGrade,
  supportsCanvasFilter,
} from './canvasColor';

export type MediaSource =
  | HTMLVideoElement
  | HTMLImageElement
  | HTMLCanvasElement
  | ImageBitmap;

export type MediaMap = Map<string, MediaSource> | Record<string, MediaSource>;

export interface RenderOptions {
  candidateClips?: readonly TimelineClip[];
  previewScale?: number;
  previewQuality?: 'full' | 'half' | 'quarter';
  isPlaying?: boolean;
  showSafeGuides?: boolean;
  selectedClipId?: string | null;
  activeStroke?: DrawingStroke | null;
  skipOverlays?: boolean;
}

export interface CanvasExportOptions {
  width?: number;
  height?: number;
  fps?: number;
  videoBitrateKbps?: number;
  audioBitrateKbps?: number;
  format?: 'webm' | 'mp4';
  startTime?: number;
  endTime?: number;
  /** Positions every visible clip's own decoder for a frame (see loadFrameSources). */
  prepareFrame?: (time: number) => Promise<void>;
}

export interface CanvasExportResult {
  blob: Blob;
  url: string;
  mimeType: string;
  duration: number;
  sizeBytes: number;
}

export interface ExportProgressInfo {
  progress: number; // 0..1
  currentFrame: number;
  totalFrames: number;
  timeSeconds: number;
  stage: 'preparing' | 'rendering' | 'finalizing';
}

const clamp = (v: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, v));

const easeInOutCubic = (t: number): number => {
  const x = clamp(t, 0, 1);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
};

const easeOutBack = (t: number): number => {
  const x = clamp(t, 0, 1);
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
};

const easeOutBounce = (t: number): number => {
  let x = clamp(t, 0, 1);
  const n1 = 7.5625;
  const d1 = 2.75;
  if (x < 1 / d1) return n1 * x * x;
  if (x < 2 / d1) {
    x -= 1.5 / d1;
    return n1 * x * x + 0.75;
  }
  if (x < 2.5 / d1) {
    x -= 2.25 / d1;
    return n1 * x * x + 0.9375;
  }
  x -= 2.625 / d1;
  return n1 * x * x + 0.984375;
};

/**
 * Deterministic hash noise in [0, 1) from numeric coordinates.
 */
function hash2d(x: number, y: number): number {
  const s = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453123;
  return s - Math.floor(s);
}

function getMediaEntry(
  mediaMap: MediaMap,
  key?: string
): MediaSource | undefined {
  if (!key) return undefined;
  if (mediaMap instanceof Map) {
    return mediaMap.get(key);
  }
  return mediaMap[key];
}

function getMediaDimensions(source: MediaSource): { w: number; h: number } {
  if (typeof HTMLVideoElement !== 'undefined' && source instanceof HTMLVideoElement) {
    return { w: source.videoWidth || 1280, h: source.videoHeight || 720 };
  }
  if (typeof HTMLImageElement !== 'undefined' && source instanceof HTMLImageElement) {
    return { w: source.naturalWidth || source.width || 1280, h: source.naturalHeight || source.height || 720 };
  }
  return { w: source.width || 1280, h: source.height || 720 };
}

function isMediaReady(source: MediaSource): boolean {
  if (typeof HTMLVideoElement !== 'undefined' && source instanceof HTMLVideoElement) {
    return source.readyState >= 2 && source.videoWidth > 0;
  }
  if (typeof HTMLImageElement !== 'undefined' && source instanceof HTMLImageElement) {
    return source.complete && source.naturalWidth > 0;
  }
  return true;
}

/* -------------------------------------------------------------------------- */
/* Reusable offscreen scratch canvases (avoids per-frame GC allocation)       */
/* -------------------------------------------------------------------------- */

const scratchPool: Record<string, HTMLCanvasElement> = {};

function getScratchCanvas(
  key: string,
  width: number,
  height: number
): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null {
  if (typeof document === 'undefined') return null;
  let canvas = scratchPool[key];
  if (!canvas) {
    canvas = document.createElement('canvas');
    scratchPool[key] = canvas;
  }
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.filter = 'none';
  ctx.clearRect(0, 0, w, h);
  return { canvas, ctx };
}

/* -------------------------------------------------------------------------- */
/* Color Grading helpers                                                      */
/* -------------------------------------------------------------------------- */

function buildCssColorFilter(color: ColorGrade, extraBlurPx = 0): string {
  const parts: string[] = [];
  const brightness = clamp(1 + (color.exposure || 0) / 100 + (color.highlights || 0) * 0.002 + (color.shadows || 0) * 0.0018, 0.1, 3.0);
  const contrast = clamp(1 + (color.contrast || 0) / 100 + (color.sharpen || 0) * 0.0025, 0.1, 3.0);
  const saturate = clamp(1 + (color.saturation || 0) / 100 + (color.vibrance || 0) * 0.0045, 0, 3.5);
  const hue = clamp(color.hue || 0, -180, 180);

  if (Math.abs(brightness - 1) > 0.005) parts.push(`brightness(${brightness.toFixed(3)})`);
  if (Math.abs(contrast - 1) > 0.005) parts.push(`contrast(${contrast.toFixed(3)})`);
  if (Math.abs(saturate - 1) > 0.005) parts.push(`saturate(${saturate.toFixed(3)})`);
  if (Math.abs(hue) > 0.5) parts.push(`hue-rotate(${hue.toFixed(1)}deg)`);

  // Built-in creative preset accents
  const preset = (color.presetId || '').toLowerCase();
  if (preset.includes('sepia') || preset.includes('vintage') || preset.includes('retro')) {
    parts.push('sepia(0.32)');
  } else if (preset.includes('noir') || preset.includes('bw') || preset.includes('mono')) {
    parts.push('grayscale(1)');
  }

  if (extraBlurPx > 0.2) {
    parts.push(`blur(${extraBlurPx.toFixed(1)}px)`);
  }

  return parts.length > 0 ? parts.join(' ') : 'none';
}

function drawColorOverlays(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  color: ColorGrade,
  time: number,
  skipTempTint = false
): void {
  if (!skipTempTint) {
    // Warm / Cool temperature tint overlay (fallback when canvas is tainted)
    const temp = clamp(color.temperature || 0, -100, 100);
    if (Math.abs(temp) > 1) {
      ctx.save();
      ctx.globalCompositeOperation = 'soft-light';
      ctx.globalAlpha = Math.abs(temp) / 180;
      ctx.fillStyle = temp > 0 ? '#ff9d3b' : '#3ba8ff';
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    }

    // Green / Magenta tint overlay
    const tint = clamp(color.tint || 0, -100, 100);
    if (Math.abs(tint) > 1) {
      ctx.save();
      ctx.globalCompositeOperation = 'soft-light';
      ctx.globalAlpha = Math.abs(tint) / 210;
      ctx.fillStyle = tint > 0 ? '#ff4fd8' : '#39e58c';
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    }
  }

  // Vignette radial gradient
  const vig = clamp(color.vignette || 0, 0, 100);
  if (vig > 1) {
    ctx.save();
    const cx = w / 2;
    const cy = h / 2;
    const outerR = Math.hypot(cx, cy);
    const innerR = outerR * (0.48 - (vig / 100) * 0.22);
    const grad = ctx.createRadialGradient(cx, cy, Math.max(1, innerR), cx, cy, outerR);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, `rgba(0,0,0,${((vig / 100) * 0.85).toFixed(3)})`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }

  // Procedural deterministic film grain
  const grain = clamp(color.grain || 0, 0, 100);
  if (grain > 1) {
    drawFilmGrain(ctx, w, h, grain / 100, time);
  }
}

let grainTileCanvas: HTMLCanvasElement | null = null;
function getGrainTile(): HTMLCanvasElement | null {
  if (grainTileCanvas) return grainTileCanvas;
  if (typeof document === 'undefined') return null;
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const gctx = c.getContext('2d');
  if (!gctx) return null;
  const img = gctx.createImageData(size, size);
  const d = img.data;
  for (let i = 0; i < size * size; i++) {
    const v = hash2d(i * 1.13, (i % size) * 2.41);
    const p = i * 4;
    if (v > 0.62) {
      d[p] = 255;
      d[p + 1] = 255;
      d[p + 2] = 255;
      d[p + 3] = Math.round((v - 0.62) * 320);
    } else if (v < 0.38) {
      d[p] = 0;
      d[p + 1] = 0;
      d[p + 2] = 0;
      d[p + 3] = Math.round((0.38 - v) * 320);
    } else {
      d[p + 3] = 0;
    }
  }
  gctx.putImageData(img, 0, 0);
  grainTileCanvas = c;
  return c;
}

function drawFilmGrain(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  intensity: number,
  time: number
): void {
  const tile = getGrainTile();
  if (!tile) return;
  const frameSeed = Math.floor(time * 24);
  const ox = Math.floor(hash2d(frameSeed, 1.7) * tile.width);
  const oy = Math.floor(hash2d(frameSeed, 4.3) * tile.height);
  const pat = ctx.createPattern(tile, 'repeat');
  if (!pat) return;
  ctx.save();
  ctx.globalAlpha = clamp(intensity * 0.42, 0, 0.75);
  ctx.translate(-ox, -oy);
  ctx.fillStyle = pat;
  ctx.fillRect(ox, oy, w, h);
  ctx.restore();
}

/* -------------------------------------------------------------------------- */
/* Real-time Masks (Cutout + Focus Masks + Keyframe Animation & Easing)       */
/* -------------------------------------------------------------------------- */

export function evaluateMaskAtTime(
  mask: MaskConfig,
  localTime: number
): { x: number; y: number; scale: number; rotation: number; feather: number } {
  const base = {
    x: mask.x,
    y: mask.y,
    scale: mask.scale,
    rotation: mask.rotation,
    feather: mask.feather,
  };

  if (!mask.keyframes || mask.keyframes.length === 0) {
    return base;
  }

  const sorted = [...mask.keyframes].sort((a, b) => a.time - b.time);
  const first = sorted[0];
  if (sorted.length === 1 || localTime <= first.time) {
    return {
      x: first.x,
      y: first.y,
      scale: first.scale,
      rotation: first.rotation,
      feather: first.feather,
    };
  }

  const last = sorted[sorted.length - 1];
  if (localTime >= last.time) {
    return {
      x: last.x,
      y: last.y,
      scale: last.scale,
      rotation: last.rotation,
      feather: last.feather,
    };
  }

  let k0 = first;
  let k1 = last;
  for (let i = 0; i < sorted.length - 1; i++) {
    if (localTime >= sorted[i].time && localTime <= sorted[i + 1].time) {
      k0 = sorted[i];
      k1 = sorted[i + 1];
      break;
    }
  }

  const span = k1.time - k0.time;
  if (span <= 1e-6) {
    return {
      x: k1.x,
      y: k1.y,
      scale: k1.scale,
      rotation: k1.rotation,
      feather: k1.feather,
    };
  }

  const rawT = clamp((localTime - k0.time) / span, 0, 1);
  const e = easeKeyframe(k0.easing, rawT);

  return {
    x: k0.x + (k1.x - k0.x) * e,
    y: k0.y + (k1.y - k0.y) * e,
    scale: Math.max(5, k0.scale + (k1.scale - k0.scale) * e),
    rotation: k0.rotation + (k1.rotation - k0.rotation) * e,
    feather: clamp(k0.feather + (k1.feather - k0.feather) * e, 0, 100),
  };
}

function isFocusMaskShape(shape: MaskShape): boolean {
  return (
    shape === 'focus-spotlight' ||
    shape === 'focus-pill' ||
    shape === 'focus-frame' ||
    shape === 'focus-loupe'
  );
}

function traceRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function traceMaskShape(
  ctx: CanvasRenderingContext2D,
  mask: MaskConfig,
  w: number,
  h: number
): void {
  const cx = (clamp(mask.x, -25, 125) / 100) * w;
  const cy = (clamp(mask.y, -25, 125) / 100) * h;
  const scale = clamp(mask.scale || 100, 5, 250) / 100;
  const rotRad = ((mask.rotation || 0) * Math.PI) / 180;
  const baseR = Math.min(w, h) * 0.36 * scale;

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rotRad);

  switch (mask.shape) {
    case 'circle': {
      ctx.beginPath();
      ctx.arc(0, 0, baseR, 0, Math.PI * 2);
      ctx.closePath();
      break;
    }
    case 'oval': {
      ctx.beginPath();
      ctx.ellipse(0, 0, baseR * 1.35, baseR * 0.82, 0, 0, Math.PI * 2);
      ctx.closePath();
      break;
    }
    case 'rounded': {
      const rw = w * 0.65 * scale;
      const rh = h * 0.65 * scale;
      traceRoundedRectPath(ctx, -rw / 2, -rh / 2, rw, rh, Math.min(rw, rh) * 0.16);
      break;
    }
    case 'star': {
      const spikes = 5;
      const outer = baseR * 1.15;
      const inner = baseR * 0.48;
      ctx.beginPath();
      for (let i = 0; i < spikes * 2; i++) {
        const r = i % 2 === 0 ? outer : inner;
        const a = (i * Math.PI) / spikes - Math.PI / 2;
        const px = Math.cos(a) * r;
        const py = Math.sin(a) * r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      break;
    }
    case 'heart': {
      const s = baseR * 1.1;
      ctx.beginPath();
      ctx.moveTo(0, s * 0.82);
      ctx.bezierCurveTo(-s * 1.15, s * 0.2, -s * 1.1, -s * 0.78, 0, -s * 0.25);
      ctx.bezierCurveTo(s * 1.1, -s * 0.78, s * 1.15, s * 0.2, 0, s * 0.82);
      ctx.closePath();
      break;
    }
    case 'split-h': {
      ctx.beginPath();
      ctx.rect(-w * 1.5, -h * 1.5, w * 3, h * 1.5);
      ctx.closePath();
      break;
    }
    case 'split-v': {
      ctx.beginPath();
      ctx.rect(-w * 1.5, -h * 1.5, w * 1.5, h * 3);
      ctx.closePath();
      break;
    }
    case 'diagonal': {
      ctx.beginPath();
      ctx.moveTo(-w * 1.5, -h * 1.5);
      ctx.lineTo(w * 1.5, -h * 1.5);
      ctx.lineTo(-w * 1.5, h * 1.5);
      ctx.closePath();
      break;
    }
    case 'filmstrip': {
      const fw = w * 0.92 * scale;
      const fh = h * 0.56 * scale;
      traceRoundedRectPath(ctx, -fw / 2, -fh / 2, fw, fh, Math.min(fw, fh) * 0.04);
      break;
    }
    case 'focus-spotlight': {
      const spotR = baseR * 0.82;
      ctx.beginPath();
      ctx.arc(0, 0, spotR, 0, Math.PI * 2);
      ctx.closePath();
      break;
    }
    case 'focus-pill': {
      const pw = w * 0.44 * scale;
      const ph = h * 0.18 * scale;
      traceRoundedRectPath(ctx, -pw / 2, -ph / 2, pw, ph, ph / 2);
      break;
    }
    case 'focus-frame': {
      const fw = w * 0.48 * scale;
      const fh = h * 0.34 * scale;
      traceRoundedRectPath(ctx, -fw / 2, -fh / 2, fw, fh, Math.min(fw, fh) * 0.08);
      break;
    }
    case 'focus-loupe': {
      const loupeR = baseR * 0.76;
      ctx.beginPath();
      ctx.arc(0, 0, loupeR, 0, Math.PI * 2);
      ctx.closePath();
      break;
    }
    default: {
      ctx.beginPath();
      ctx.rect(-w, -h, w * 2, h * 2);
      ctx.closePath();
      break;
    }
  }

  ctx.restore();
}

function applyMaskToLayer(
  layerCtx: CanvasRenderingContext2D,
  layerCanvas: HTMLCanvasElement,
  w: number,
  h: number,
  mask: MaskConfig,
  localTime: number,
  duration: number,
): void {
  if (!mask || mask.shape === 'none') return;

  const evaluated = evaluateMaskAtTime(mask, localTime);
  const motion = hasMotion(mask.motion) ? evaluateMotion(mask.motion, localTime, duration) : undefined;
  const alpha = motion?.alpha ?? 1;
  const resolvedMask: MaskConfig = {
    ...mask, ...evaluated,
    x: evaluated.x + (motion?.dx ?? 0) / 2,
    y: evaluated.y + (motion?.dy ?? 0) / 2,
    scale: evaluated.scale * (motion?.scale ?? 1),
    rotation: evaluated.rotation + (motion?.rot ?? 0),
  };

  if (isFocusMaskShape(resolvedMask.shape)) {
    if (alpha <= 0.002) return;
    const dimAlpha = clamp((resolvedMask.dimOutside ?? 65) / 100, 0, 0.98) * alpha;
    const scaleFactor = Math.min(w, h) / 720;

    // 1. For focus-loupe, capture clean copy and draw 1.38x magnified glass view inside circle
    if (resolvedMask.shape === 'focus-loupe') {
      const srcCopy = getScratchCanvas('focus-loupe-src', w, h);
      if (srcCopy) {
        srcCopy.ctx.drawImage(layerCanvas, 0, 0);
        const cx = (clamp(resolvedMask.x, -25, 125) / 100) * w;
        const cy = (clamp(resolvedMask.y, -25, 125) / 100) * h;
        const scale = clamp(resolvedMask.scale || 100, 5, 250) / 100;
        const loupeR = Math.min(w, h) * 0.36 * scale * 0.76;

        layerCtx.save();
        traceMaskShape(layerCtx, resolvedMask, w, h);
        layerCtx.clip();

        // 1.38x zoomed-in loupe view centered on (cx, cy)
        layerCtx.save();
        layerCtx.translate(cx, cy);
        layerCtx.scale(1.38, 1.38);
        layerCtx.globalAlpha = alpha;
        layerCtx.drawImage(srcCopy.canvas, -cx, -cy);
        layerCtx.restore();

        // Subtle glass optical sheen and inner rim depth
        layerCtx.save();
        layerCtx.translate(cx, cy);
        layerCtx.globalAlpha = alpha;
        const sheen = layerCtx.createRadialGradient(
          -loupeR * 0.28,
          -loupeR * 0.3,
          Math.max(1, loupeR * 0.04),
          0,
          0,
          Math.max(2, loupeR)
        );
        sheen.addColorStop(0, 'rgba(255, 255, 255, 0.20)');
        sheen.addColorStop(0.38, 'rgba(255, 255, 255, 0.03)');
        sheen.addColorStop(0.84, 'rgba(0, 0, 0, 0)');
        sheen.addColorStop(1, 'rgba(0, 0, 0, 0.26)');
        layerCtx.fillStyle = sheen;
        layerCtx.beginPath();
        layerCtx.arc(0, 0, loupeR, 0, Math.PI * 2);
        layerCtx.fill();

        // Subtle top-left glass reflection arc
        const rimW = Math.max(1.5, 2.2 * scaleFactor);
        layerCtx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
        layerCtx.lineWidth = rimW;
        layerCtx.lineCap = 'round';
        layerCtx.beginPath();
        layerCtx.arc(0, 0, Math.max(1, loupeR - rimW * 1.4), -Math.PI * 0.82, -Math.PI * 0.18);
        layerCtx.stroke();
        layerCtx.restore();

        layerCtx.restore();
      }
    }

    // 2. Darken outside area (or inside if inverted) with soft feathered mask edge
    if (dimAlpha > 0.005) {
      const featherPx = (clamp(resolvedMask.feather || 0, 0, 100) / 100) * Math.min(w, h) * 0.06;
      const useQuarterMask = featherPx > 0.5;
      const mw = useQuarterMask ? Math.max(32, Math.round(w * 0.25)) : w;
      const mh = useQuarterMask ? Math.max(18, Math.round(h * 0.25)) : h;
      const maskScratch = getScratchCanvas('mask', mw, mh);
      const dimScratch = getScratchCanvas('focus-dim', w, h);
      if (maskScratch && dimScratch) {
        const { canvas: maskCanvas, ctx: mCtx } = maskScratch;
        const { canvas: dimCanvas, ctx: dCtx } = dimScratch;

        if (useQuarterMask) {
          mCtx.filter = `blur(${Math.max(1, featherPx * 0.25).toFixed(1)}px)`;
        }
        mCtx.fillStyle = '#ffffff';
        traceMaskShape(mCtx, resolvedMask, mw, mh);
        mCtx.fill();
        mCtx.filter = 'none';

        dCtx.fillStyle = `rgba(0, 0, 0, ${dimAlpha.toFixed(3)})`;
        dCtx.fillRect(0, 0, w, h);
        dCtx.globalCompositeOperation = resolvedMask.invert
          ? 'destination-in'
          : 'destination-out';
        dCtx.imageSmoothingEnabled = true;
        dCtx.drawImage(maskCanvas, 0, 0, w, h);

        layerCtx.save();
        layerCtx.globalCompositeOperation = 'source-over';
        layerCtx.drawImage(dimCanvas, 0, 0);
        layerCtx.restore();
      }
    }

    // 3. Draw crisp glowing focus border ring (fast multi-pass glow without slow CPU shadowBlur)
    const ringWidth = clamp(resolvedMask.ringWidth ?? 4, 0, 24);
    const ringColor = resolvedMask.ringColor || '#fbbf24';
    if (ringWidth > 0.1) {
      const lw = ringWidth * scaleFactor;
      layerCtx.save();
      layerCtx.globalAlpha = alpha;
      layerCtx.lineJoin = 'round';
      layerCtx.lineCap = 'round';

      if (resolvedMask.shape === 'focus-loupe') {
        layerCtx.strokeStyle = 'rgba(0, 0, 0, 0.36)';
        layerCtx.lineWidth = lw + 6 * scaleFactor;
        traceMaskShape(layerCtx, resolvedMask, w, h);
        layerCtx.stroke();
      }

      // Soft outer halo stroke
      layerCtx.globalAlpha = 0.28 * alpha;
      layerCtx.strokeStyle = ringColor;
      layerCtx.lineWidth = lw * 2.8;
      traceMaskShape(layerCtx, resolvedMask, w, h);
      layerCtx.stroke();

      // Crisp inner ring
      layerCtx.globalAlpha = alpha;
      layerCtx.lineWidth = Math.max(1, lw);
      layerCtx.stroke();
      layerCtx.restore();
    }

    return;
  }

  // Standard cutout mask (makes outside transparent, or inside if inverted)
  const featherPx = (clamp(resolvedMask.feather || 0, 0, 100) / 100) * Math.min(w, h) * 0.08;
  const useQuarterMask = featherPx > 0.5;
  const mw = useQuarterMask ? Math.max(32, Math.round(w * 0.25)) : w;
  const mh = useQuarterMask ? Math.max(18, Math.round(h * 0.25)) : h;
  const maskScratch = getScratchCanvas('mask', mw, mh);
  if (!maskScratch) return;

  const { canvas: maskCanvas, ctx: mCtx } = maskScratch;
  if (useQuarterMask) {
    mCtx.filter = `blur(${Math.max(1, featherPx * 0.25).toFixed(1)}px)`;
  }

  mCtx.fillStyle = '#ffffff';
  traceMaskShape(mCtx, resolvedMask, mw, mh);
  mCtx.fill();
  mCtx.filter = 'none';

  layerCtx.save();
  layerCtx.globalCompositeOperation = resolvedMask.invert
    ? 'destination-out'
    : 'destination-in';
  layerCtx.imageSmoothingEnabled = true;
  layerCtx.drawImage(maskCanvas, 0, 0, w, h);
  if (alpha < 1) {
    layerCtx.globalCompositeOperation = 'destination-in';
    layerCtx.globalAlpha = alpha;
    layerCtx.fillStyle = '#fff';
    layerCtx.fillRect(0, 0, w, h);
  }
  layerCtx.restore();
}

/* -------------------------------------------------------------------------- */
/* Real-time Transitions (21 smooth procedural transitions)                   */
/* -------------------------------------------------------------------------- */

interface TransitionRenderState {
  alpha: number;
  offsetX: number;
  offsetY: number;
  scale: number;
  rotationDeg: number;
  blurPx: number;
  wipeRect: { x: number; y: number; w: number; h: number } | null;
  irisRadius: number | null;
  overlayColor: string | null;
  overlayAlpha: number;
  glitchAmount: number;
  filmBurnAmount: number;
  /** Builds a clip path (shape reveal transitions). */
  clipPath: ((ctx: CanvasRenderingContext2D) => void) | null;
  lightLeakAmount: number;
}

function computeSingleTransition(
  cfg: TransitionConfig,
  rawProgress: number, // 0 = edge of clip, 1 = fully visible
  isOut: boolean,
  w: number,
  h: number
): TransitionRenderState {
  const base: TransitionRenderState = {
    alpha: 1,
    offsetX: 0,
    offsetY: 0,
    scale: 1,
    rotationDeg: 0,
    blurPx: 0,
    wipeRect: null,
    irisRadius: null,
    clipPath: null,
    lightLeakAmount: 0,
    overlayColor: null,
    overlayAlpha: 0,
    glitchAmount: 0,
    filmBurnAmount: 0,
  };

  if (!cfg || cfg.type === 'none' || rawProgress >= 1) return base;
  const p = easeInOutCubic(rawProgress);
  const inv = 1 - p;
  const dir = isOut ? -1 : 1;

  switch (cfg.type) {
    case 'cross-dissolve':
      base.alpha = p;
      break;
    case 'dip-black':
      base.alpha = Math.min(1, p * 1.15);
      base.overlayColor = '#000000';
      base.overlayAlpha = inv;
      break;
    case 'dip-white':
      base.alpha = Math.min(1, p * 1.15);
      base.overlayColor = '#ffffff';
      base.overlayAlpha = inv;
      break;
    case 'slide-left':
      base.offsetX = inv * w * dir;
      break;
    case 'slide-right':
      base.offsetX = -inv * w * dir;
      break;
    case 'slide-up':
      base.offsetY = inv * h * dir;
      break;
    case 'slide-down':
      base.offsetY = -inv * h * dir;
      break;
    case 'wipe-left':
      base.wipeRect = { x: 0, y: 0, w: w * p, h };
      break;
    case 'wipe-right':
      base.wipeRect = { x: w * inv, y: 0, w: w * p, h };
      break;
    case 'wipe-up':
      base.wipeRect = { x: 0, y: 0, w, h: h * p };
      break;
    case 'wipe-down':
      base.wipeRect = { x: 0, y: h * inv, w, h: h * p };
      break;
    case 'zoom-in':
      base.scale = 0.62 + 0.38 * p;
      base.alpha = p;
      break;
    case 'zoom-out':
      base.scale = 1 + 0.55 * inv;
      base.alpha = p;
      break;
    case 'whip-pan':
      base.offsetX = inv * w * 1.25 * dir;
      base.blurPx = inv * 14;
      break;
    case 'spin':
      base.rotationDeg = inv * 180 * dir;
      base.scale = 0.35 + 0.65 * p;
      base.alpha = p;
      break;
    case 'iris-circle':
      base.irisRadius = Math.hypot(w / 2, h / 2) * p;
      break;
    case 'glitch-cut':
      base.glitchAmount = inv;
      base.alpha = p > 0.15 ? 1 : p / 0.15;
      break;
    case 'flash':
      base.overlayColor = '#ffffff';
      base.overlayAlpha = Math.sin(inv * Math.PI * 0.85) * 0.95;
      base.alpha = Math.min(1, p * 1.4);
      break;
    case 'blur-dissolve':
      base.blurPx = inv * 22;
      base.alpha = p;
      break;
    case 'film-burn':
      base.filmBurnAmount = inv;
      base.alpha = Math.min(1, p * 1.25);
      break;
    case 'diamond': {
      const r = (w + h) * 0.55 * p;
      base.clipPath = (c) => {
        c.moveTo(w / 2, h / 2 - r);
        c.lineTo(w / 2 + r, h / 2);
        c.lineTo(w / 2, h / 2 + r);
        c.lineTo(w / 2 - r, h / 2);
        c.closePath();
      };
      break;
    }
    case 'star-iris': {
      const R = Math.hypot(w, h) * 0.95 * p;
      base.clipPath = (c) => {
        for (let i = 0; i < 10; i++) {
          const a = -Math.PI / 2 + (i * Math.PI) / 5 + p * 0.6;
          const rr = i % 2 === 0 ? R : R * 0.45;
          const x = w / 2 + Math.cos(a) * rr;
          const y = h / 2 + Math.sin(a) * rr;
          if (i === 0) c.moveTo(x, y);
          else c.lineTo(x, y);
        }
        c.closePath();
      };
      break;
    }
    case 'heart-iris': {
      const sz = Math.hypot(w, h) * 1.1 * p;
      base.clipPath = (c) => {
        const cx = w / 2;
        const cy = h / 2 - sz * 0.15;
        c.moveTo(cx, cy + sz * 0.35);
        c.bezierCurveTo(cx - sz * 0.6, cy - sz * 0.05, cx - sz * 0.3, cy - sz * 0.55, cx, cy - sz * 0.25);
        c.bezierCurveTo(cx + sz * 0.3, cy - sz * 0.55, cx + sz * 0.6, cy - sz * 0.05, cx, cy + sz * 0.35);
        c.closePath();
      };
      break;
    }
    case 'clock-wipe': {
      const R = Math.hypot(w, h);
      base.clipPath = (c) => {
        c.moveTo(w / 2, h / 2);
        c.arc(w / 2, h / 2, R, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * p);
        c.closePath();
      };
      break;
    }
    case 'barn-door-h':
      base.clipPath = (c) => c.rect((w * inv) / 2, 0, w * p, h);
      break;
    case 'barn-door-v':
      base.clipPath = (c) => c.rect(0, (h * inv) / 2, w, h * p);
      break;
    case 'blinds': {
      const n = 10;
      const bh = h / n;
      base.clipPath = (c) => {
        for (let i = 0; i < n; i++) c.rect(0, i * bh, w, bh * p);
      };
      break;
    }
    case 'checkerboard': {
      const cols = 8;
      const rows = Math.max(4, Math.round((cols * h) / w));
      const cw = w / cols;
      const ch = h / rows;
      base.clipPath = (c) => {
        for (let yy = 0; yy < rows; yy++) {
          for (let xx = 0; xx < cols; xx++) {
            const delay = ((xx + yy) % 2) * 0.5;
            const k = clamp((rawProgress - delay) * 2, 0, 1);
            if (k > 0) c.rect(xx * cw + (cw * (1 - k)) / 2, yy * ch + (ch * (1 - k)) / 2, cw * k, ch * k);
          }
        }
      };
      break;
    }
    case 'diagonal-wipe': {
      const d = (w + h) * p;
      base.clipPath = (c) => {
        c.moveTo(0, 0);
        c.lineTo(d, 0);
        c.lineTo(0, d);
        c.closePath();
      };
      break;
    }
    case 'zoom-blur':
      base.scale = 1 + 0.9 * inv;
      base.blurPx = inv * 18;
      base.alpha = Math.min(1, p * 1.5);
      break;
    case 'spin-zoom':
      base.rotationDeg = inv * 360 * dir;
      base.scale = 0.1 + 0.9 * p;
      base.alpha = Math.min(1, p * 2);
      break;
    case 'bounce-in': {
      const b = (t: number) => {
        const n1 = 7.5625;
        const d1 = 2.75;
        if (t < 1 / d1) return n1 * t * t;
        if (t < 2 / d1) return n1 * (t -= 1.5 / d1) * t + 0.75;
        if (t < 2.5 / d1) return n1 * (t -= 2.25 / d1) * t + 0.9375;
        return n1 * (t -= 2.625 / d1) * t + 0.984375;
      };
      base.offsetY = -(1 - b(rawProgress)) * h * dir;
      break;
    }
    case 'light-leak':
      base.lightLeakAmount = Math.sin(inv * Math.PI * 0.9);
      base.alpha = Math.min(1, p * 1.3);
      break;
    case 'lightning-flash': {
      const flick = Math.abs(Math.sin(inv * 31)) > 0.55 ? 1 : 0.25;
      base.overlayColor = '#e0e7ff';
      base.overlayAlpha = inv * flick;
      base.offsetX = (Math.sin(inv * 57) * w * 0.012) * inv;
      base.alpha = Math.min(1, p * 1.6);
      break;
    }
    case 'shake-cut':
      base.offsetX = Math.sin(inv * 70) * w * 0.04 * inv;
      base.offsetY = Math.cos(inv * 53) * h * 0.03 * inv;
      base.scale = 1 + 0.08 * inv;
      base.alpha = Math.min(1, p * 3);
      break;
    case 'bubbles-reveal': {
      const R = Math.hypot(w, h) * 0.32;
      base.clipPath = (c) => {
        for (let i = 0; i < 9; i++) {
          const hx = ((Math.sin(i * 12.9898) * 43758.5453) % 1 + 1) % 1;
          const hy = ((Math.sin(i * 78.233) * 43758.5453) % 1 + 1) % 1;
          const delay = (i / 9) * 0.45;
          const k = clamp((rawProgress - delay) / 0.55, 0, 1);
          if (k <= 0) continue;
          const x = hx * w;
          const y = hy * h;
          c.moveTo(x + R * k * 1.4, y);
          c.arc(x, y, R * k * 1.4, 0, Math.PI * 2);
        }
      };
      break;
    }
  }

  return base;
}

function computeClipTransitionState(
  clip: TimelineClip,
  localTime: number,
  w: number,
  h: number
): TransitionRenderState {
  const inDur = Math.min(clip.transitionIn?.duration || 0, clip.duration * 0.5);
  const outDur = Math.min(clip.transitionOut?.duration || 0, clip.duration * 0.5);

  if (clip.transitionIn && clip.transitionIn.type !== 'none' && inDur > 0.01 && localTime < inDur) {
    return computeSingleTransition(clip.transitionIn, localTime / inDur, false, w, h);
  }
  const rem = clip.duration - localTime;
  if (clip.transitionOut && clip.transitionOut.type !== 'none' && outDur > 0.01 && rem < outDur) {
    return computeSingleTransition(clip.transitionOut, rem / outDur, true, w, h);
  }

  return {
    alpha: 1,
    offsetX: 0,
    offsetY: 0,
    scale: 1,
    rotationDeg: 0,
    blurPx: 0,
    wipeRect: null,
    irisRadius: null,
    clipPath: null,
    lightLeakAmount: 0,
    overlayColor: null,
    overlayAlpha: 0,
    glitchAmount: 0,
    filmBurnAmount: 0,
  };
}

/* -------------------------------------------------------------------------- */
/* Real-time VFX (18 deterministic time-animated visual effects)              */
/* -------------------------------------------------------------------------- */

function getPreTransformVfxAdjustments(
  vfx: VfxConfig,
  time: number,
  localTime: number,
  clipDuration: number,
  w: number,
  h: number
): { dx: number; dy: number; scale: number; rotDeg: number } {
  if (!vfx || vfx.type === 'none' || vfx.intensity <= 0) {
    return { dx: 0, dy: 0, scale: 1, rotDeg: 0 };
  }
  const inten = clamp(vfx.intensity, 0, 100) / 100;
  const spd = clamp(vfx.speed || 1, 0.2, 3.0);

  if (vfx.type === 'camera-shake') {
    const t = time * 18 * spd;
    const amp = inten * Math.min(w, h) * 0.028;
    const dx = (Math.sin(t * 1.7) * 0.6 + Math.cos(t * 3.1) * 0.4) * amp;
    const dy = (Math.cos(t * 2.1) * 0.6 + Math.sin(t * 3.7) * 0.4) * amp;
    const rotDeg = Math.sin(t * 2.3) * inten * 2.4;
    return { dx, dy, scale: 1 + inten * 0.06, rotDeg };
  }

  if (vfx.type === 'ken-burns') {
    const prog = clipDuration > 0 ? clamp(localTime / clipDuration, 0, 1) : 0;
    const zoom = 1 + prog * (0.12 + inten * 0.28) * spd * 0.65;
    const panX = (prog - 0.5) * w * 0.06 * inten;
    const panY = (prog - 0.5) * h * 0.03 * inten;
    return { dx: panX, dy: panY, scale: zoom, rotDeg: 0 };
  }

  return { dx: 0, dy: 0, scale: 1, rotDeg: 0 };
}

function applyPostVfxToLayer(
  ctx: CanvasRenderingContext2D,
  layerCanvas: HTMLCanvasElement,
  vfx: VfxConfig,
  time: number,
  extraGlitch = 0,
  density = 1
): void {
  const w = layerCanvas.width;
  const h = layerCanvas.height;

  const activeType =
    extraGlitch > 0.02 && (!vfx || vfx.type === 'none') ? 'glitch-rgb' : vfx?.type;
  if (!activeType || activeType === 'none') return;

  const inten =
    extraGlitch > 0.02 && (!vfx || vfx.type === 'none')
      ? extraGlitch
      : clamp(vfx.intensity || 0, 0, 100) / 100;
  if (inten <= 0.005) return;
  const spd = clamp(vfx?.speed || 1, 0.2, 3.0);
  const t = time * spd;

  switch (activeType) {
    case 'glitch-rgb': {
      const copy = getScratchCanvas('vfx-copy', w, h);
      if (!copy) break;
      copy.ctx.drawImage(layerCanvas, 0, 0);

      const sliceCount = Math.floor(4 + inten * 12);
      const shiftMax = Math.max(4, w * 0.045 * inten);
      const frame = Math.floor(t * 20);

      for (let i = 0; i < sliceCount; i++) {
        const sy = Math.floor(hash2d(i * 3.1, frame) * h);
        const sh = Math.max(4, Math.floor(hash2d(i * 7.3, frame) * (h * 0.14)));
        const dx = (hash2d(i * 5.9, frame) - 0.5) * 2 * shiftMax;
        ctx.drawImage(copy.canvas, 0, sy, w, sh, dx, sy, w, sh);
      }

      // RGB channel split accents
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      ctx.globalAlpha = 0.28 * inten;
      ctx.drawImage(copy.canvas, shiftMax * 0.35, 0);
      ctx.fillStyle = `rgba(255, 0, 90, ${(0.12 * inten).toFixed(3)})`;
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(copy.canvas, -shiftMax * 0.35, 0);
      ctx.fillStyle = `rgba(0, 235, 255, ${(0.12 * inten).toFixed(3)})`;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
      break;
    }

    case 'chromatic': {
      const shiftPx = Math.max(2, Math.round(w * 0.016 * inten * (0.85 + 0.15 * Math.sin(t * 6))));
      let didPixelShift = false;
      try {
        const srcImg = ctx.getImageData(0, 0, w, h);
        const src = srcImg.data;
        const outImg = ctx.createImageData(w, h);
        const dst = outImg.data;
        for (let y = 0; y < h; y++) {
          const row = y * w;
          for (let x = 0; x < w; x++) {
            const i = (row + x) * 4;
            const rx = Math.min(w - 1, x + shiftPx);
            const bx = Math.max(0, x - shiftPx);
            dst[i] = src[(row + rx) * 4];           // Red shifted right
            dst[i + 1] = src[i + 1];                // Green stays centered
            dst[i + 2] = src[(row + bx) * 4 + 2];   // Blue shifted left
            dst[i + 3] = src[i + 3];
          }
        }
        ctx.putImageData(outImg, 0, 0);
        didPixelShift = true;
      } catch {
        didPixelShift = false;
      }
      if (!didPixelShift) {
        const copy = getScratchCanvas('vfx-copy', w, h);
        if (copy) {
          copy.ctx.drawImage(layerCanvas, 0, 0);
          ctx.save();
          ctx.globalCompositeOperation = 'screen';
          ctx.globalAlpha = 0.35 * inten;
          ctx.drawImage(copy.canvas, shiftPx, 0);
          ctx.drawImage(copy.canvas, -shiftPx, 0);
          ctx.restore();
        }
      }
      break;
    }

    case 'vhs-retro': {
      // Authentic VHS: subtle horizontal wobble + chroma bleed + scanlines + rolling tracking bar + grain
      const copy = getScratchCanvas('vfx-copy', w, h);
      if (copy) {
        copy.ctx.drawImage(layerCanvas, 0, 0);
        const wobbleBands = 6;
        const frame = Math.floor(t * 15);
        for (let b = 0; b < wobbleBands; b++) {
          const by = Math.floor((b / wobbleBands) * h);
          const bh = Math.ceil(h / wobbleBands);
          const dx = (hash2d(b * 4.7, frame) - 0.5) * w * 0.012 * inten;
          ctx.drawImage(copy.canvas, 0, by, w, bh, dx, by, w, bh);
        }
      }
      ctx.save();
      // Subtle magenta/cyan tape tint
      ctx.globalCompositeOperation = 'screen';
      ctx.fillStyle = `rgba(110, 45, 160, ${(0.12 * inten).toFixed(3)})`;
      ctx.fillRect(0, 0, w, h);
      ctx.globalCompositeOperation = 'source-over';
      // Crisp scanlines
      ctx.fillStyle = `rgba(0, 0, 0, ${(0.3 * inten).toFixed(3)})`;
      const step = Math.max(2, Math.round(h / 170));
      for (let y = 0; y < h; y += step * 2) {
        ctx.fillRect(0, y, w, step);
      }
      // Rolling VHS tracking distortion bar
      const barY = ((t * 0.24) % 1) * h;
      const barH = Math.max(10, h * 0.065);
      const grad = ctx.createLinearGradient(0, barY, 0, barY + barH);
      grad.addColorStop(0, 'rgba(255,255,255,0)');
      grad.addColorStop(0.5, `rgba(255,255,255,${(0.36 * inten).toFixed(3)})`);
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, barY, w, barH);
      // Retro REC / PLAY indicator stamp
      const fs = Math.max(12, Math.round(Math.min(w, h) * 0.032));
      ctx.font = `700 ${fs}px "JetBrains Mono", monospace`;
      ctx.fillStyle = `rgba(255, 255, 255, ${(0.65 * inten).toFixed(2)})`;
      ctx.fillText('▶ PLAY  SP', w * 0.04, h * 0.08);
      ctx.restore();
      drawFilmGrain(ctx, w, h, Math.min(1, inten * 0.95), t);
      break;
    }

    case 'film-grain': {
      drawFilmGrain(ctx, w, h, Math.min(1, inten * 1.45), t);
      // Warm organic cinema micro-vignette so the grain feels tactile
      ctx.save();
      const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.hypot(w, h) * 0.56);
      g.addColorStop(0, 'rgba(0,0,0,0)');
      g.addColorStop(1, `rgba(18,12,6,${(0.28 * inten).toFixed(3)})`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
      break;
    }

    case 'vignette-pulse': {
      const pulse = 0.55 + 0.45 * Math.sin(t * 4.2);
      const cx = w / 2;
      const cy = h / 2;
      const outer = Math.hypot(cx, cy);
      const inner = outer * (0.42 - pulse * 0.14 * inten);
      const grad = ctx.createRadialGradient(cx, cy, Math.max(1, inner), cx, cy, outer);
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(1, `rgba(0,0,0,${(inten * (0.5 + pulse * 0.45)).toFixed(3)})`);
      ctx.save();
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
      break;
    }

    case 'cinema-flicker': {
      const frame = Math.floor(t * 24);
      const flick = hash2d(frame, 17.3);
      const darkAlpha = flick * 0.36 * inten;
      ctx.save();
      if (flick > 0.55) {
        ctx.fillStyle = `rgba(0,0,0,${darkAlpha.toFixed(3)})`;
        ctx.fillRect(0, 0, w, h);
      } else {
        ctx.globalCompositeOperation = 'screen';
        ctx.fillStyle = `rgba(255,244,218,${((0.55 - flick) * 0.22 * inten).toFixed(3)})`;
        ctx.fillRect(0, 0, w, h);
        ctx.globalCompositeOperation = 'source-over';
      }
      // Vertical hairline film scratches
      if (flick > 0.45) {
        const sx = hash2d(Math.floor(t * 12), 91.1) * w;
        ctx.strokeStyle = `rgba(255,252,235,${(0.36 * inten).toFixed(3)})`;
        ctx.lineWidth = Math.max(1, w / 960);
        ctx.beginPath();
        ctx.moveTo(sx, 0);
        ctx.lineTo(sx + (flick - 0.5) * 6, h);
        ctx.stroke();
      }
      ctx.restore();
      drawFilmGrain(ctx, w, h, inten * 0.65, t);
      break;
    }

    case 'pixelate': {
      const factor = Math.max(2, Math.round(4 + inten * 36));
      const sw = Math.max(8, Math.floor(w / factor));
      const sh = Math.max(8, Math.floor(h / factor));
      const tiny = getScratchCanvas('vfx-tiny', sw, sh);
      if (!tiny) break;
      tiny.ctx.drawImage(layerCanvas, 0, 0, sw, sh);
      ctx.save();
      ctx.imageSmoothingEnabled = false;
      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(tiny.canvas, 0, 0, sw, sh, 0, 0, w, h);
      ctx.restore();
      break;
    }

    case 'mirror-split': {
      const copy = getScratchCanvas('vfx-copy', w, h);
      if (!copy) break;
      copy.ctx.drawImage(layerCanvas, 0, 0);
      const halfW = w / 2;
      ctx.save();
      ctx.translate(w, 0);
      ctx.scale(-1, 1);
      ctx.globalAlpha = clamp(0.4 + inten * 0.6, 0, 1);
      ctx.drawImage(copy.canvas, 0, 0, halfW, h, 0, 0, halfW, h);
      ctx.restore();
      break;
    }

    case 'kaleidoscope': {
      const copy = getScratchCanvas('vfx-copy', w, h);
      if (!copy) break;
      copy.ctx.drawImage(layerCanvas, 0, 0);
      const slices = Math.max(4, Math.round(4 + inten * 6) * 2);
      const cx = w / 2;
      const cy = h / 2;
      const radius = Math.hypot(cx, cy);
      const angleStep = (Math.PI * 2) / slices;

      ctx.save();
      ctx.clearRect(0, 0, w, h);
      for (let i = 0; i < slices; i++) {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(i * angleStep + t * 0.35);
        if (i % 2 === 1) ctx.scale(1, -1);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, radius, 0, angleStep + 0.02);
        ctx.closePath();
        ctx.clip();
        ctx.drawImage(copy.canvas, -cx, -cy);
        ctx.restore();
      }
      ctx.restore();
      break;
    }

    case 'spotlight': {
      const cx = w * (0.5 + Math.sin(t * 0.9) * 0.22);
      const cy = h * (0.5 + Math.cos(t * 0.7) * 0.16);
      const r = Math.min(w, h) * (0.48 - inten * 0.22);
      const grad = ctx.createRadialGradient(cx, cy, r * 0.2, cx, cy, r * 1.45);
      grad.addColorStop(0, 'rgba(255,255,230,0.12)');
      grad.addColorStop(0.55, 'rgba(0,0,0,0.18)');
      grad.addColorStop(1, `rgba(0,0,0,${(0.5 + inten * 0.45).toFixed(3)})`);
      ctx.save();
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
      break;
    }

    case 'neon-glow': {
      // Cross-platform bloom + saturated neon highlights (works on WebKitGTK Linux!)
      const sw = Math.max(32, Math.round(w * 0.25));
      const sh = Math.max(18, Math.round(h * 0.25));
      const copy = getScratchCanvas('vfx-neon', sw, sh);
      if (!copy) break;
      const r = Math.max(2, Math.round((6 + inten * 16) * 0.25));
      copy.ctx.drawImage(layerCanvas, 0, 0, sw, sh);
      applyPixelTintTransform(copy.ctx, sw, sh, {
        saturate: 2.6,
        contrast: 1.35,
        brightness: 1.18,
        blurRadius: r,
      });
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      ctx.globalAlpha = clamp(0.35 + inten * 0.6, 0, 0.92);
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(copy.canvas, 0, 0, w, h);
      // Subtle cyan-magenta neon rim aura
      const neonGrad = ctx.createLinearGradient(0, 0, w, h);
      neonGrad.addColorStop(0, `rgba(34,211,238,${(0.2 * inten).toFixed(3)})`);
      neonGrad.addColorStop(0.5, 'rgba(0,0,0,0)');
      neonGrad.addColorStop(1, `rgba(236,72,153,${(0.22 * inten).toFixed(3)})`);
      ctx.fillStyle = neonGrad;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
      break;
    }

    case 'snow': {
      const count = Math.max(24, Math.floor((45 + inten * 155) * density));
      const buckets = ['rgba(255,255,255,0.58)', 'rgba(255,255,255,0.78)', 'rgba(255,255,255,0.96)'];
      ctx.save();
      for (let b = 0; b < 3; b++) {
        ctx.fillStyle = buckets[b];
        ctx.beginPath();
        for (let i = b; i < count; i += 3) {
          const seedX = hash2d(i, 1.7);
          const seedY = hash2d(i, 3.9);
          const radius = Math.max(1.5, (1.8 + hash2d(i, 8.1) * 4.4) * (w / 1280));
          const fallSpeed = 0.08 + hash2d(i, 5.2) * 0.16;
          const px = (((seedX + Math.sin(t * 1.3 + i) * 0.03) % 1) + 1) % 1 * w;
          const py = ((seedY + t * fallSpeed) % 1) * h;
          ctx.moveTo(px + radius, py);
          ctx.arc(px, py, radius, 0, Math.PI * 2);
        }
        ctx.fill();
      }
      ctx.restore();
      break;
    }

    case 'rain': {
      const count = Math.max(30, Math.floor((60 + inten * 190) * density));
      const dropLen = Math.max(14, h * 0.048);
      ctx.save();
      ctx.strokeStyle = `rgba(205, 232, 255, ${(0.38 + inten * 0.45).toFixed(2)})`;
      ctx.lineWidth = Math.max(1.3, w / 800);
      ctx.beginPath();
      for (let i = 0; i < count; i++) {
        const sx = hash2d(i, 2.3);
        const sy = hash2d(i, 6.7);
        const speed = 0.75 + hash2d(i, 4.1) * 0.75;
        const x = ((sx + t * 0.12) % 1) * w;
        const y = ((sy + t * speed) % 1) * h;
        ctx.moveTo(x, y);
        ctx.lineTo(x - dropLen * 0.2, y + dropLen);
      }
      ctx.stroke();
      ctx.restore();
      break;
    }

    case 'bokeh': {
      const count = Math.max(12, Math.floor((18 + inten * 38) * density));
      const palette = [
        '255, 215, 120',
        '110, 210, 255',
        '255, 130, 200',
        '140, 255, 195',
        '255, 245, 185',
      ];
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      for (let i = 0; i < count; i++) {
        const bx = (((hash2d(i, 11.1) + Math.sin(t * 0.3 + i) * 0.04) % 1) + 1) % 1 * w;
        const by = (((hash2d(i, 22.3) + Math.cos(t * 0.25 + i) * 0.04) % 1) + 1) % 1 * h;
        const r = Math.min(w, h) * (0.028 + hash2d(i, 33.7) * 0.068);
        const pulse = 0.55 + 0.45 * Math.sin(t * 1.6 + i * 2.1);
        const colorIdx = i % palette.length;
        const spriteKey = `bokeh-ring-${colorIdx}`;
        let sprite = scratchPool[spriteKey];
        if (!sprite && typeof document !== 'undefined') {
          sprite = document.createElement('canvas');
          sprite.width = 64;
          sprite.height = 64;
          const sctx = sprite.getContext('2d');
          if (sctx) {
            const g = sctx.createRadialGradient(32, 32, 4, 32, 32, 30);
            g.addColorStop(0, `rgba(${palette[colorIdx]},0.45)`);
            g.addColorStop(0.72, `rgba(${palette[colorIdx]},0.65)`);
            g.addColorStop(0.88, `rgba(${palette[colorIdx]},0.95)`);
            g.addColorStop(1, `rgba(${palette[colorIdx]},0)`);
            sctx.fillStyle = g;
            sctx.fillRect(0, 0, 64, 64);
          }
          scratchPool[spriteKey] = sprite;
        }
        if (sprite) {
          ctx.globalAlpha = clamp(0.45 * inten * pulse, 0, 0.92);
          ctx.drawImage(sprite, bx - r, by - r, r * 2, r * 2);
        }
      }
      ctx.restore();
      break;
    }

    case 'halftone': {
      // Comic halftone dot screen modulated by real scene luminance
      const spacing = Math.max(7, Math.round(15 - inten * 6));
      let imgData: Uint8ClampedArray | null = null;
      try {
        imgData = ctx.getImageData(0, 0, w, h).data;
      } catch {
        imgData = null;
      }
      ctx.save();
      ctx.fillStyle = `rgba(10, 10, 18, ${(0.55 + inten * 0.35).toFixed(2)})`;
      ctx.beginPath();
      for (let y = Math.floor(spacing / 2); y < h; y += spacing) {
        const offsetX = (Math.floor(y / spacing) % 2) * (spacing / 2);
        for (let x = Math.floor(offsetX); x < w; x += spacing) {
          let darkness = 0.55;
          if (imgData) {
            const idx = (y * w + Math.min(w - 1, x)) * 4;
            const lum = (0.299 * imgData[idx] + 0.587 * imgData[idx + 1] + 0.114 * imgData[idx + 2]) / 255;
            darkness = clamp(1 - lum, 0.08, 1);
          }
          const dotR = spacing * 0.48 * darkness * (0.55 + inten * 0.55);
          if (dotR > 0.7) {
            ctx.moveTo(x + dotR, y);
            ctx.arc(x, y, dotR, 0, Math.PI * 2);
          }
        }
      }
      ctx.fill();
      ctx.restore();
      break;
    }

    default:
      drawPremiumVfx(ctx, layerCanvas, activeType, inten, t, density);
      break;
  }
}

/* -------------------------------------------------------------------------- */
/* Overlay Animations (shared by Text, Subtitles, Icons, Shapes, Stickers)    */
/* -------------------------------------------------------------------------- */

interface ElementAnimState {
  alpha: number;
  offsetX: number;
  offsetY: number;
  scale: number;
  rotationDeg: number;
  typewriterRatio: number;
  glitchJitterX: number;
}

function evaluateElementAnimation(
  animIn: TextAnimationType,
  animOut: TextAnimationType,
  localTime: number,
  duration: number,
  w: number,
  h: number
): ElementAnimState {
  const state: ElementAnimState = {
    alpha: 1,
    offsetX: 0,
    offsetY: 0,
    scale: 1,
    rotationDeg: 0,
    typewriterRatio: 1,
    glitchJitterX: 0,
  };

  const inDur = Math.min(0.45, duration * 0.35);
  const outDur = Math.min(0.35, duration * 0.3);

  const applyOne = (anim: TextAnimationType, rawP: number, isOut: boolean) => {
    const p = clamp(rawP, 0, 1);
    const eased = easeInOutCubic(p);
    const inv = 1 - eased;
    const sign = isOut ? -1 : 1;

    switch (anim) {
      case 'fade':
        state.alpha *= eased;
        break;
      case 'pop':
        state.scale *= isOut ? eased : easeOutBack(p);
        state.alpha *= Math.min(1, p * 2.2);
        break;
      case 'slide-up':
        state.offsetY += inv * h * 0.12 * sign;
        state.alpha *= eased;
        break;
      case 'slide-down':
        state.offsetY -= inv * h * 0.12 * sign;
        state.alpha *= eased;
        break;
      case 'slide-left':
        state.offsetX += inv * w * 0.14 * sign;
        state.alpha *= eased;
        break;
      case 'slide-right':
        state.offsetX -= inv * w * 0.14 * sign;
        state.alpha *= eased;
        break;
      case 'bounce':
        state.scale *= isOut ? eased : 0.4 + 0.6 * easeOutBounce(p);
        state.alpha *= Math.min(1, p * 2.5);
        break;
      case 'typewriter':
        if (!isOut) {
          state.typewriterRatio = clamp(localTime / Math.max(0.2, duration * 0.72), 0, 1);
        }
        break;
      case 'glitch':
        state.glitchJitterX = (hash2d(Math.floor(localTime * 30), 4.2) - 0.5) * 26 * inv;
        state.alpha *= p > 0.1 ? 1 : p * 10;
        break;
      case 'zoom':
        state.scale *= isOut ? 1 + inv * 0.6 : 1.65 - 0.65 * eased;
        state.alpha *= eased;
        break;
      case 'spin':
        state.rotationDeg += inv * 180 * sign;
        state.scale *= 0.25 + 0.75 * eased;
        state.alpha *= eased;
        break;
      case 'karaoke':
      case 'none':
      default:
        break;
    }
  };

  if (animIn === 'typewriter') {
    state.typewriterRatio = clamp(localTime / Math.max(0.2, duration * 0.72), 0, 1);
  } else if (animIn !== 'none' && animIn !== 'karaoke' && inDur > 0.01 && localTime < inDur) {
    applyOne(animIn, localTime / inDur, false);
  }

  const rem = duration - localTime;
  if (animOut !== 'none' && animOut !== 'karaoke' && outDur > 0.01 && rem < outDur) {
    applyOne(animOut, rem / outDur, true);
  }

  return state;
}

/* -------------------------------------------------------------------------- */
/* Text & Subtitles Renderer (with pill bg, stroke, shadow, karaoke highlight)*/
/* -------------------------------------------------------------------------- */

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const paragraphs = text.split('\n');
  const lines: string[] = [];

  for (const para of paragraphs) {
    const words = para.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      lines.push('');
      continue;
    }
    let current = words[0];
    for (let i = 1; i < words.length; i++) {
      const test = `${current} ${words[i]}`;
      if (ctx.measureText(test).width <= maxWidth) {
        current = test;
      } else {
        lines.push(current);
        current = words[i];
      }
    }
    lines.push(current);
  }

  return lines.length > 0 ? lines : [''];
}

function drawWritingToolTip(
  ctx: CanvasRenderingContext2D,
  mode: 'chalk-write' | 'brush-write' | 'handwrite' | 'marker-write',
  tipX: number,
  tipY: number,
  fontSize: number,
  color: string,
  accentColor: string,
  localTime: number
): void {
  const s = Math.max(14, fontSize * 0.72);
  const wobbleY = Math.sin(localTime * 28) * s * 0.08;
  const wobbleRot = Math.sin(localTime * 22) * 0.06;
  ctx.save();
  ctx.translate(tipX, tipY + wobbleY);
  ctx.rotate(-0.62 + wobbleRot);

  if (mode === 'chalk-write') {
    // White/colored chalk stick angled against chalkboard + tiny dust puff at tip
    ctx.shadowColor = 'rgba(0,0,0,0.45)';
    ctx.shadowBlur = 4;
    ctx.fillStyle = color || '#f8fafc';
    traceRoundedRectPath(ctx, 0, -s * 0.14, s * 1.15, s * 0.28, s * 0.06);
    ctx.fill();
    ctx.strokeStyle = 'rgba(148,163,184,0.65)';
    ctx.lineWidth = Math.max(1, s * 0.04);
    ctx.stroke();
    // Paper wrapper band
    ctx.fillStyle = '#eab308';
    ctx.fillRect(s * 0.42, -s * 0.14, s * 0.42, s * 0.28);
    // Chalk dust sparkles at tip
    ctx.shadowBlur = 0;
    ctx.fillStyle = color || '#ffffff';
    for (let i = 0; i < 6; i++) {
      const a = localTime * 12 + i * 1.1;
      const dist = s * (0.08 + ((i * 0.17) % 0.26));
      ctx.globalAlpha = 0.55 - i * 0.07;
      ctx.beginPath();
      ctx.arc(-Math.cos(a) * dist * 0.6, Math.sin(a) * dist, Math.max(1, s * 0.035), 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (mode === 'brush-write') {
    // Artist paintbrush: tapered pigment bristles + silver ferrule + wooden handle
    ctx.fillStyle = color || '#f59e0b';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(s * 0.18, -s * 0.17, s * 0.36, -s * 0.12);
    ctx.lineTo(s * 0.36, s * 0.12);
    ctx.quadraticCurveTo(s * 0.18, s * 0.17, 0, 0);
    ctx.closePath();
    ctx.fill();
    // Silver ferrule
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(s * 0.35, -s * 0.12, s * 0.22, s * 0.24);
    // Wooden handle
    ctx.fillStyle = '#92400e';
    traceRoundedRectPath(ctx, s * 0.56, -s * 0.1, s * 0.95, s * 0.2, s * 0.08);
    ctx.fill();
  } else if (mode === 'marker-write') {
    // Chisel-tip whiteboard highlighter marker
    ctx.fillStyle = accentColor || '#facc15';
    ctx.beginPath();
    ctx.moveTo(0, -s * 0.06);
    ctx.lineTo(s * 0.22, -s * 0.13);
    ctx.lineTo(s * 0.22, s * 0.13);
    ctx.lineTo(0, s * 0.09);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(s * 0.21, -s * 0.16, s * 0.18, s * 0.32);
    ctx.fillStyle = accentColor || '#facc15';
    traceRoundedRectPath(ctx, s * 0.38, -s * 0.18, s * 0.92, s * 0.36, s * 0.07);
    ctx.fill();
  } else {
    // Classic educational fountain pen / stylus
    ctx.fillStyle = '#e2e8f0';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(s * 0.32, -s * 0.11);
    ctx.lineTo(s * 0.32, s * 0.11);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = accentColor || '#2563eb';
    traceRoundedRectPath(ctx, s * 0.3, -s * 0.12, s * 1.05, s * 0.24, s * 0.06);
    ctx.fill();
    ctx.fillStyle = '#facc15';
    ctx.fillRect(s * 0.34, -s * 0.12, s * 0.08, s * 0.24);
  }
  ctx.restore();
}

function drawTextOverlay(
  ctx: CanvasRenderingContext2D,
  clip: TimelineClip,
  localTime: number,
  w: number,
  h: number
): void {
  const style: TextStyleConfig | undefined = clip.textStyle;
  if (!style || !style.text) return;

  const isHandwritingAnim =
    style.animationIn === 'chalk-write' ||
    style.animationIn === 'brush-write' ||
    style.animationIn === 'handwrite' ||
    style.animationIn === 'marker-write';

  const anim = evaluateElementAnimation(
    (clip.motion?.in && clip.motion.in !== 'none' && style.animationIn !== 'typewriter') || isHandwritingAnim
      ? 'none'
      : style.animationIn || 'none',
    clip.motion?.out && clip.motion.out !== 'none' ? 'none' : style.animationOut || 'none',
    localTime,
    clip.duration,
    w,
    h
  );

  const scaleFactor = Math.min(w, h) / 720;
  const fontSize = Math.max(12, (style.fontSize || 42) * scaleFactor);
  const fontWeight = style.fontWeight || 700;
  const fontFamily = style.fontFamily || 'Inter, system-ui, sans-serif';

  let visibleText = style.text;
  if (style.animationIn === 'typewriter') {
    const speed = clamp(style.writeSpeed || 1, 0.25, 4);
    const ratio = clamp((localTime * speed) / Math.max(0.4, Math.min(clip.duration * 0.78, 2.4)), 0, 1);
    const chars = Math.max(1, Math.ceil(style.text.length * ratio));
    visibleText = style.text.slice(0, chars);
  }

  ctx.save();
  ctx.font = `${fontWeight} ${fontSize}px ${fontFamily}`;
  ctx.textBaseline = 'middle';

  const maxLineWidth = w * 0.84;
  const lines = wrapTextLines(ctx, visibleText, maxLineWidth);
  const lineHeight = fontSize * (style.lineHeight || 1.24);
  const totalHeight = lines.length * lineHeight;

  let maxMeasuredW = 0;
  const lineWidths: number[] = [];
  for (const line of lines) {
    const mw = ctx.measureText(line).width + Math.max(0, line.length - 1) * (style.letterSpacing || 0);
    lineWidths.push(mw);
    if (mw > maxMeasuredW) maxMeasuredW = mw;
  }

  const cx = w / 2 + ((clip.transform.x || 0) / 100) * (w / 2) + anim.offsetX + anim.glitchJitterX;
  const defaultY = clip.kind === 'subtitle' ? h * 0.84 : h * 0.5;
  const cy =
    (clip.transform.y === 0 && clip.kind === 'subtitle' && !clip.transformKeyframes?.length
      ? defaultY
      : h / 2 + ((clip.transform.y || 0) / 100) * (h / 2)) + anim.offsetY;

  ctx.translate(cx, cy);
  ctx.rotate((((clip.transform.rotation || 0) + anim.rotationDeg) * Math.PI) / 180);
  const sc = (clip.transform.scale || 1) * anim.scale;
  ctx.scale(clip.transform.flipH ? -sc : sc, clip.transform.flipV ? -sc : sc);
  ctx.globalAlpha = clamp((clip.transform.opacity ?? 1) * anim.alpha, 0, 1);
  ctx.globalCompositeOperation = clip.transform.blendMode || 'source-over';

  // Background rounded pill
  if ((style.bgOpacity ?? 0) > 0.01) {
    const padX = fontSize * 0.52;
    const padY = fontSize * 0.3;
    const boxW = maxMeasuredW + padX * 2;
    const boxH = totalHeight + padY * 2;
    ctx.save();
    ctx.globalAlpha *= clamp(style.bgOpacity, 0, 1);
    ctx.fillStyle = style.bgColor || '#000000';
    traceRoundedRectPath(
      ctx,
      -boxW / 2,
      -boxH / 2,
      boxW,
      boxH,
      (style.bgRadius ?? 12) * scaleFactor
    );
    ctx.fill();
    ctx.restore();
  }

  // Drop shadow
  if ((style.shadowBlur ?? 0) > 0.1) {
    ctx.shadowBlur = style.shadowBlur * scaleFactor;
    ctx.shadowColor = style.shadowColor || 'rgba(0,0,0,0.75)';
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 2 * scaleFactor;
  }

  const isKaraoke = style.animationIn === 'karaoke';
  const allWords = visibleText.split(/\s+/).filter(Boolean);
  const karaokeProgress = clip.duration > 0 ? clamp(localTime / clip.duration, 0, 1) : 0;
  const activeWordIdx = Math.min(
    allWords.length - 1,
    Math.floor(karaokeProgress * allWords.length)
  );
  let globalWordCursor = 0;

  // Progressive writing progress across all lines (weighted by visual width)
  const writeSpeed = clamp(style.writeSpeed || 1, 0.25, 4);
  const totalWriteWidth = Math.max(1, lineWidths.reduce((a, b) => a + Math.max(1, b), 0));
  const baseWriteDur = Math.max(0.6, Math.min(clip.duration * 0.82, 1.35 + style.text.length * 0.055));
  const writeProgress = isHandwritingAnim
    ? clamp((localTime * writeSpeed) / baseWriteDur, 0, 1)
    : 1;
  const revealBudget = writeProgress * totalWriteWidth;
  let consumedW = 0;
  let activeTip: { x: number; y: number } | null = null;

  // Automatically pair matching texture effect if none explicitly selected
  const autoEffect =
    style.effect && style.effect !== 'none'
      ? style.effect
      : style.animationIn === 'chalk-write'
        ? 'chalk'
        : style.animationIn === 'brush-write'
          ? 'brush'
          : style.animationIn === 'handwrite'
            ? 'handwritten'
            : style.animationIn === 'marker-write'
              ? 'marker'
              : 'none';

  ctx.lineJoin = 'round';
  ctx.lineWidth = (style.strokeWidth || 0) * scaleFactor * 2;
  ctx.strokeStyle = style.strokeColor || '#000000';

  lines.forEach((line, lineIdx) => {
    const y = -totalHeight / 2 + lineHeight * (lineIdx + 0.5);
    const lw = Math.max(1, lineWidths[lineIdx] || 1);

    if (isKaraoke) {
      const lineWords = line.split(/\s+/).filter(Boolean);
      const spaceW = ctx.measureText(' ').width;
      const lineW = ctx.measureText(line).width;
      let cursorX =
        style.align === 'left'
          ? -maxMeasuredW / 2
          : style.align === 'right'
            ? maxMeasuredW / 2 - lineW
            : -lineW / 2;

      ctx.textAlign = 'left';
      for (const word of lineWords) {
        const wWidth = ctx.measureText(word).width;
        const isHighlighted = globalWordCursor <= activeWordIdx;
        const isCurrent = globalWordCursor === activeWordIdx;

        if (isCurrent) {
          ctx.save();
          ctx.fillStyle = style.highlightColor || '#facc15';
          ctx.globalAlpha *= 0.25;
          traceRoundedRectPath(
            ctx,
            cursorX - 4 * scaleFactor,
            y - fontSize * 0.56,
            wWidth + 8 * scaleFactor,
            fontSize * 1.12,
            6 * scaleFactor
          );
          ctx.fill();
          ctx.restore();
        }

        if ((style.strokeWidth || 0) > 0) {
          ctx.strokeText(word, cursorX, y);
        }
        ctx.fillStyle = isHighlighted
          ? style.highlightColor || '#facc15'
          : style.color || '#ffffff';
        ctx.fillText(word, cursorX, y);

        cursorX += wWidth + spaceW;
        globalWordCursor++;
      }
    } else {
      ctx.textAlign = style.align || 'center';
      const x =
        style.align === 'left'
          ? -maxMeasuredW / 2
          : style.align === 'right'
            ? maxMeasuredW / 2
            : 0;

      const lineStartX =
        style.align === 'left'
          ? x
          : style.align === 'right'
            ? x - lw
            : x - lw / 2;

      let lineRevealFrac = 1;
      if (isHandwritingAnim) {
        lineRevealFrac = clamp((revealBudget - consumedW) / lw, 0, 1);
        consumedW += lw;
        if (lineRevealFrac <= 0.001) return;
        if (lineRevealFrac < 0.999) {
          activeTip = { x: lineStartX + lw * lineRevealFrac, y: y + fontSize * 0.14 };
        }
      }

      ctx.save();
      if (isHandwritingAnim && lineRevealFrac < 0.999) {
        // Slanted hand-stroke clipping edge makes strokes appear organically drawn rather than boxed
        const edgeX = lineStartX + lw * lineRevealFrac;
        const slant = fontSize * 0.18;
        ctx.beginPath();
        ctx.moveTo(lineStartX - fontSize * 0.5, y - lineHeight * 0.72);
        ctx.lineTo(edgeX + slant, y - lineHeight * 0.72);
        ctx.lineTo(edgeX - slant, y + lineHeight * 0.72);
        ctx.lineTo(lineStartX - fontSize * 0.5, y + lineHeight * 0.72);
        ctx.closePath();
        ctx.clip();
      }

      if (autoEffect && autoEffect !== 'none') {
        drawTextWithEffect(ctx, line, x, y, {
          effect: autoEffect,
          color: style.color || '#ffffff',
          effectColor: style.effectColor || style.highlightColor || '#facc15',
          strokeColor: style.strokeColor || '#000000',
          strokeWidth: (style.strokeWidth || 0) * scaleFactor * 2,
          fontSize,
          blockWidth: maxMeasuredW,
          scale: scaleFactor,
          time: localTime,
        });
      } else {
        if ((style.strokeWidth || 0) > 0) {
          ctx.strokeText(line, x, y);
        }
        ctx.fillStyle = style.color || '#ffffff';
        ctx.fillText(line, x, y);
      }
      ctx.restore();
    }
  });

  // Draw animated chalk / brush / pen / marker tip following the live writing point
  if (isHandwritingAnim && activeTip && style.showPen !== false && writeProgress < 0.995) {
    const tip = activeTip as { x: number; y: number };
    drawWritingToolTip(
      ctx,
      style.animationIn as 'chalk-write' | 'brush-write' | 'handwrite' | 'marker-write',
      tip.x,
      tip.y,
      fontSize,
      style.color || '#ffffff',
      style.effectColor || style.highlightColor || '#facc15',
      localTime
    );
  }

  ctx.restore();
}

/* -------------------------------------------------------------------------- */
/* Sticker / Emoji Renderer                                                   */
/* -------------------------------------------------------------------------- */

function getElementGeometry(clip: TimelineClip, time: number, w: number, h: number) {
  const shortEdge = Math.min(w, h);
  const shape = clip.shapeStyle;
  const icon = clip.iconStyle;
  const defaultAnimation = clip.kind === 'shape' ? shape?.animation || 'fade' : icon?.animation || 'pop';
  const anim = evaluateElementAnimation(
    clip.motion?.in && clip.motion.in !== 'none' ? 'none' : defaultAnimation,
    clip.motion?.out && clip.motion.out !== 'none' ? 'none' : 'fade',
    time, clip.duration, w, h,
  );
  const iconRadius = 56 * shortEdge / 720;
  const hasIconBackground = icon?.bgShape && icon.bgShape !== 'none';
  const width = clip.kind === 'shape' && shape
    ? w * clamp(shape.widthPct || 25, 2, 100) / 100
    : clip.kind === 'icon' ? iconRadius * (icon?.bgShape === 'pill' ? 3.3 : hasIconBackground ? 2.5 : 1.56)
      : shortEdge * 0.17;
  const height = clip.kind === 'shape' && shape
    ? h * clamp(shape.heightPct || 15, 2, 100) / 100
    : clip.kind === 'icon' ? iconRadius * (icon?.bgShape === 'pill' ? 2.2 : hasIconBackground ? 2.5 : 1.56)
      : shortEdge * 0.17;
  return {
    x: w / 2 + (clip.transform.x || 0) * w / 200 + anim.offsetX,
    y: h / 2 + (clip.transform.y || 0) * h / 200 + anim.offsetY,
    width, height,
    rotation: (clip.transform.rotation || 0) + anim.rotationDeg,
    scale: (clip.transform.scale || 1) * anim.scale,
    alpha: anim.alpha,
  };
}

export function getPreviewElementBounds(clip: TimelineClip, time: number, width: number, height: number) {
  if (clip.kind !== 'shape' && clip.kind !== 'sticker' && clip.kind !== 'icon') return null;
  const localTime = clamp(time - clip.start, 0, clip.duration);
  let transform = evaluateTransform(clip, localTime);
  if (hasMotion(clip.motion)) {
    transform = applyMotionToTransform(transform, evaluateMotion(clip.motion, localTime, clip.duration));
  }
  const geometry = getElementGeometry({ ...clip, transform }, localTime, width, height);
  return {
    x: geometry.x, y: geometry.y, rotation: geometry.rotation,
    width: geometry.width * geometry.scale, height: geometry.height * geometry.scale,
  };
}

function drawStickerOverlay(
  ctx: CanvasRenderingContext2D,
  clip: TimelineClip,
  localTime: number,
  w: number,
  h: number
): void {
  const emoji = clip.stickerEmoji;
  if (!emoji) return;

  const { x: cx, y: cy, width: size, rotation, scale: sc, alpha } = getElementGeometry(clip, localTime, w, h);

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rotation * Math.PI / 180);
  ctx.scale(clip.transform.flipH ? -sc : sc, clip.transform.flipV ? -sc : sc);
  ctx.globalAlpha = clamp((clip.transform.opacity ?? 1) * alpha, 0, 1);
  ctx.globalCompositeOperation = clip.transform.blendMode || 'source-over';
  ctx.font = `${Math.round(size)}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(emoji, 0, 0);
  ctx.restore();
}

/* -------------------------------------------------------------------------- */
/* Custom Vector Icons Renderer                                               */
/* -------------------------------------------------------------------------- */

function drawVectorIconPath(
  ctx: CanvasRenderingContext2D,
  name: string,
  r: number
): void {
  const key = (name || 'star').toLowerCase();
  ctx.beginPath();

  switch (key) {
    case 'play':
      ctx.moveTo(-r * 0.45, -r * 0.65);
      ctx.lineTo(r * 0.72, 0);
      ctx.lineTo(-r * 0.45, r * 0.65);
      ctx.closePath();
      break;

    case 'pause':
      ctx.rect(-r * 0.52, -r * 0.62, r * 0.34, r * 1.24);
      ctx.rect(r * 0.18, -r * 0.62, r * 0.34, r * 1.24);
      break;

    case 'heart':
      ctx.moveTo(0, r * 0.72);
      ctx.bezierCurveTo(-r * 0.95, r * 0.18, -r * 0.95, -r * 0.68, 0, -r * 0.2);
      ctx.bezierCurveTo(r * 0.95, -r * 0.68, r * 0.95, r * 0.18, 0, r * 0.72);
      ctx.closePath();
      break;

    case 'bolt':
    case 'zap':
      ctx.moveTo(r * 0.12, -r * 0.85);
      ctx.lineTo(-r * 0.55, r * 0.08);
      ctx.lineTo(r * 0.02, r * 0.08);
      ctx.lineTo(-r * 0.16, r * 0.85);
      ctx.lineTo(r * 0.56, -r * 0.12);
      ctx.lineTo(0, -r * 0.12);
      ctx.closePath();
      break;

    case 'check':
    case 'verified':
      ctx.moveTo(-r * 0.65, r * 0.02);
      ctx.lineTo(-r * 0.18, r * 0.52);
      ctx.lineTo(r * 0.7, -r * 0.48);
      break;

    case 'flame':
    case 'fire':
      ctx.moveTo(0, -r * 0.85);
      ctx.bezierCurveTo(r * 0.65, -r * 0.3, r * 0.75, r * 0.45, 0, r * 0.82);
      ctx.bezierCurveTo(-r * 0.75, r * 0.45, -r * 0.65, -r * 0.25, -r * 0.15, -r * 0.48);
      ctx.bezierCurveTo(-r * 0.22, -r * 0.15, 0, -r * 0.45, 0, -r * 0.85);
      ctx.closePath();
      break;

    case 'sparkles':
    case 'sparkle':
      ctx.moveTo(0, -r * 0.85);
      ctx.quadraticCurveTo(r * 0.12, -r * 0.12, r * 0.85, 0);
      ctx.quadraticCurveTo(r * 0.12, r * 0.12, 0, r * 0.85);
      ctx.quadraticCurveTo(-r * 0.12, r * 0.12, -r * 0.85, 0);
      ctx.quadraticCurveTo(-r * 0.12, -r * 0.12, 0, -r * 0.85);
      ctx.closePath();
      break;

    case 'bell':
    case 'subscribe':
      ctx.moveTo(-r * 0.62, r * 0.38);
      ctx.lineTo(-r * 0.46, -r * 0.18);
      ctx.arc(0, -r * 0.18, r * 0.46, Math.PI, 0, false);
      ctx.lineTo(r * 0.62, r * 0.38);
      ctx.closePath();
      ctx.moveTo(-r * 0.16, r * 0.55);
      ctx.arc(0, r * 0.55, r * 0.16, Math.PI, 0, true);
      break;

    case 'camera':
    case 'video':
      traceRoundedRectPath(ctx, -r * 0.75, -r * 0.45, r * 1.1, r * 0.9, r * 0.18);
      ctx.moveTo(r * 0.38, -r * 0.18);
      ctx.lineTo(r * 0.82, -r * 0.45);
      ctx.lineTo(r * 0.82, r * 0.45);
      ctx.lineTo(r * 0.38, r * 0.18);
      ctx.closePath();
      break;

    case 'mic':
    case 'microphone':
      traceRoundedRectPath(ctx, -r * 0.28, -r * 0.75, r * 0.56, r * 0.92, r * 0.28);
      ctx.moveTo(-r * 0.52, -r * 0.05);
      ctx.arc(0, -r * 0.05, r * 0.52, Math.PI, 0, true);
      ctx.moveTo(0, r * 0.47);
      ctx.lineTo(0, r * 0.8);
      ctx.moveTo(-r * 0.32, r * 0.8);
      ctx.lineTo(r * 0.32, r * 0.8);
      break;

    case 'music':
      ctx.moveTo(-r * 0.32, r * 0.45);
      ctx.lineTo(-r * 0.32, -r * 0.55);
      ctx.lineTo(r * 0.52, -r * 0.72);
      ctx.lineTo(r * 0.52, r * 0.28);
      ctx.moveTo(-r * 0.32, r * 0.45);
      ctx.arc(-r * 0.46, r * 0.45, r * 0.18, 0, Math.PI * 2);
      ctx.moveTo(r * 0.52, r * 0.28);
      ctx.arc(r * 0.38, r * 0.28, r * 0.18, 0, Math.PI * 2);
      break;

    case 'crown':
      ctx.moveTo(-r * 0.72, r * 0.48);
      ctx.lineTo(-r * 0.78, -r * 0.35);
      ctx.lineTo(-r * 0.28, r * 0.05);
      ctx.lineTo(0, -r * 0.58);
      ctx.lineTo(r * 0.28, r * 0.05);
      ctx.lineTo(r * 0.78, -r * 0.35);
      ctx.lineTo(r * 0.72, r * 0.48);
      ctx.closePath();
      break;

    case 'shield':
      ctx.moveTo(0, -r * 0.82);
      ctx.lineTo(r * 0.68, -r * 0.52);
      ctx.lineTo(r * 0.58, r * 0.18);
      ctx.quadraticCurveTo(0, r * 0.78, 0, r * 0.85);
      ctx.quadraticCurveTo(0, r * 0.78, -r * 0.58, r * 0.18);
      ctx.lineTo(-r * 0.68, -r * 0.52);
      ctx.closePath();
      break;

    case 'pin':
    case 'location':
      ctx.arc(0, -r * 0.18, r * 0.48, Math.PI * 0.82, Math.PI * 0.18, false);
      ctx.lineTo(0, r * 0.82);
      ctx.closePath();
      break;

    case 'clock':
      ctx.arc(0, 0, r * 0.75, 0, Math.PI * 2);
      ctx.moveTo(0, -r * 0.45);
      ctx.lineTo(0, 0);
      ctx.lineTo(r * 0.36, r * 0.2);
      break;

    case 'arrow-right':
      ctx.moveTo(-r * 0.7, 0);
      ctx.lineTo(r * 0.65, 0);
      ctx.moveTo(r * 0.18, -r * 0.48);
      ctx.lineTo(r * 0.68, 0);
      ctx.lineTo(r * 0.18, r * 0.48);
      break;

    case 'arrow-up':
      ctx.moveTo(0, r * 0.7);
      ctx.lineTo(0, -r * 0.65);
      ctx.moveTo(-r * 0.48, -r * 0.18);
      ctx.lineTo(0, -r * 0.68);
      ctx.lineTo(r * 0.48, -r * 0.18);
      break;

    case 'thumbs-up':
    case 'like':
      ctx.moveTo(-r * 0.65, -r * 0.05);
      ctx.lineTo(-r * 0.22, -r * 0.05);
      ctx.lineTo(0, -r * 0.72);
      ctx.quadraticCurveTo(r * 0.26, -r * 0.72, r * 0.2, -r * 0.15);
      ctx.lineTo(r * 0.66, -r * 0.15);
      ctx.quadraticCurveTo(r * 0.75, r * 0.55, r * 0.45, r * 0.62);
      ctx.lineTo(-r * 0.65, r * 0.62);
      ctx.closePath();
      break;

    case 'rocket':
      ctx.moveTo(0, -r * 0.85);
      ctx.quadraticCurveTo(r * 0.5, -r * 0.2, r * 0.32, r * 0.45);
      ctx.lineTo(r * 0.62, r * 0.72);
      ctx.lineTo(r * 0.16, r * 0.62);
      ctx.lineTo(-r * 0.16, r * 0.62);
      ctx.lineTo(-r * 0.62, r * 0.72);
      ctx.lineTo(-r * 0.32, r * 0.45);
      ctx.quadraticCurveTo(-r * 0.5, -r * 0.2, 0, -r * 0.85);
      ctx.closePath();
      break;

    case 'trophy':
    case 'award':
      ctx.moveTo(-r * 0.55, -r * 0.65);
      ctx.lineTo(r * 0.55, -r * 0.65);
      ctx.quadraticCurveTo(r * 0.48, r * 0.15, 0, r * 0.22);
      ctx.quadraticCurveTo(-r * 0.48, r * 0.15, -r * 0.55, -r * 0.65);
      ctx.moveTo(0, r * 0.22);
      ctx.lineTo(0, r * 0.65);
      ctx.moveTo(-r * 0.38, r * 0.68);
      ctx.lineTo(r * 0.38, r * 0.68);
      break;

    case 'target':
      ctx.arc(0, 0, r * 0.75, 0, Math.PI * 2);
      ctx.moveTo(r * 0.44, 0);
      ctx.arc(0, 0, r * 0.44, 0, Math.PI * 2);
      ctx.moveTo(r * 0.14, 0);
      ctx.arc(0, 0, r * 0.14, 0, Math.PI * 2);
      break;

    case 'bookmark':
      ctx.moveTo(-r * 0.48, -r * 0.74);
      ctx.lineTo(r * 0.48, -r * 0.74);
      ctx.lineTo(r * 0.48, r * 0.74);
      ctx.lineTo(0, r * 0.32);
      ctx.lineTo(-r * 0.48, r * 0.74);
      ctx.closePath();
      break;

    case 'warning':
    case 'alert':
      ctx.moveTo(0, -r * 0.76);
      ctx.lineTo(r * 0.76, r * 0.64);
      ctx.lineTo(-r * 0.76, r * 0.64);
      ctx.closePath();
      ctx.moveTo(0, -r * 0.26);
      ctx.lineTo(0, r * 0.22);
      ctx.moveTo(0, r * 0.42);
      ctx.arc(0, r * 0.42, r * 0.06, 0, Math.PI * 2);
      break;

    case 'star':
    default: {
      const spikes = 5;
      for (let i = 0; i < spikes * 2; i++) {
        const rad = i % 2 === 0 ? r * 0.85 : r * 0.38;
        const a = (i * Math.PI) / spikes - Math.PI / 2;
        const px = Math.cos(a) * rad;
        const py = Math.sin(a) * rad;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      break;
    }
  }
}

function drawIconOverlay(
  ctx: CanvasRenderingContext2D,
  clip: TimelineClip,
  localTime: number,
  w: number,
  h: number
): void {
  const icon: IconStyleConfig | undefined = clip.iconStyle;
  if (!icon) return;

  const { x: cx, y: cy, rotation, scale: sc, alpha } = getElementGeometry(clip, localTime, w, h);
  const scaleFactor = Math.min(w, h) / 720;
  const r = 56 * scaleFactor;

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rotation * Math.PI / 180);
  ctx.scale(clip.transform.flipH ? -sc : sc, clip.transform.flipV ? -sc : sc);
  ctx.globalAlpha = clamp((clip.transform.opacity ?? 1) * alpha, 0, 1);
  ctx.globalCompositeOperation = clip.transform.blendMode || 'source-over';

  if ((icon.glowBlur || 0) > 0) {
    ctx.shadowBlur = icon.glowBlur * scaleFactor;
    ctx.shadowColor = icon.glowColor || icon.strokeColor || '#22d3ee';
  }

  // Background badge shape
  if (icon.bgShape && icon.bgShape !== 'none') {
    ctx.save();
    ctx.fillStyle = icon.bgColor || 'rgba(15, 23, 42, 0.8)';
    if (icon.bgShape === 'circle') {
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.25, 0, Math.PI * 2);
      ctx.fill();
    } else if (icon.bgShape === 'rounded') {
      traceRoundedRectPath(ctx, -r * 1.25, -r * 1.25, r * 2.5, r * 2.5, r * 0.42);
      ctx.fill();
    } else if (icon.bgShape === 'pill') {
      traceRoundedRectPath(ctx, -r * 1.65, -r * 1.1, r * 3.3, r * 2.2, r * 1.1);
      ctx.fill();
    }
    ctx.restore();
  }

  drawVectorIconPath(ctx, icon.iconName, r * 0.78);
  if (icon.fillColor && icon.fillColor !== 'none' && icon.fillColor !== 'transparent') {
    ctx.fillStyle = icon.fillColor;
    ctx.fill();
  }
  if (icon.strokeColor && (icon.strokeWidth ?? 3) > 0) {
    ctx.strokeStyle = icon.strokeColor;
    ctx.lineWidth = (icon.strokeWidth || 3) * scaleFactor;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke();
  }

  ctx.restore();
}

/* -------------------------------------------------------------------------- */
/* Interactive Tutorial Overlay Helpers (Cursors, Ripples, Buttons, Keycaps)  */
/* -------------------------------------------------------------------------- */

function resolveCursorColors(
  shape: ShapeStyleConfig,
  hasFill: boolean
): { fill: string; outline: string } {
  const fill = hasFill ? shape.fillColor : '#ffffff';
  const isDarkFill =
    fill.toLowerCase() === '#000000' ||
    fill.toLowerCase() === '#0f172a' ||
    fill.toLowerCase() === '#111827' ||
    fill.toLowerCase() === '#18181b';
  const outline =
    shape.strokeColor &&
    shape.strokeColor !== 'none' &&
    shape.strokeColor !== 'transparent'
      ? shape.strokeColor
      : isDarkFill
        ? '#ffffff'
        : '#0f172a';
  return { fill, outline };
}

function resolveRippleAccent(
  strokeColor: string | undefined,
  fallback: string
): string {
  if (!strokeColor) return fallback;
  const lc = strokeColor.trim().toLowerCase();
  if (
    lc === 'none' ||
    lc === 'transparent' ||
    lc === '#000' ||
    lc === '#000000' ||
    lc === '#0f172a' ||
    lc === '#111827' ||
    lc === '#fff' ||
    lc === '#ffffff'
  ) {
    return fallback;
  }
  return strokeColor;
}

function drawVectorArrowCursor(
  ctx: CanvasRenderingContext2D,
  tipX: number,
  tipY: number,
  size: number,
  fillColor: string,
  outlineColor: string,
  scaleFactor: number
): void {
  ctx.save();
  ctx.translate(tipX, tipY);

  const tracePointer = () => {
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, size * 0.86);
    ctx.lineTo(size * 0.22, size * 0.65);
    ctx.lineTo(size * 0.39, size * 0.99);
    ctx.lineTo(size * 0.53, size * 0.92);
    ctx.lineTo(size * 0.36, size * 0.58);
    ctx.lineTo(size * 0.66, size * 0.56);
    ctx.closePath();
  };

  // Soft drop shadow
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
  ctx.shadowBlur = Math.max(4 * scaleFactor, size * 0.14);
  ctx.shadowOffsetX = size * 0.03;
  ctx.shadowOffsetY = size * 0.06;
  tracePointer();
  ctx.fillStyle = fillColor;
  ctx.fill();
  ctx.restore();

  // Crisp contrasting outline & clean interior fill
  const lineW = Math.max(2 * scaleFactor, size * 0.068);
  tracePointer();
  ctx.lineWidth = lineW * 1.4;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.strokeStyle = outlineColor;
  ctx.stroke();

  ctx.fillStyle = fillColor;
  ctx.fill();

  ctx.restore();
}

function drawVectorHandCursor(
  ctx: CanvasRenderingContext2D,
  tipX: number,
  tipY: number,
  size: number,
  fillColor: string,
  outlineColor: string,
  scaleFactor: number
): void {
  const s = size;
  ctx.save();
  ctx.translate(tipX, tipY);

  const traceHand = () => {
    ctx.beginPath();
    // Index finger tip centered at (0, 0)
    ctx.moveTo(-s * 0.08, s * 0.06);
    ctx.arc(0, s * 0.08, s * 0.08, Math.PI, 0, false);
    ctx.lineTo(s * 0.08, s * 0.34);
    // Middle finger knuckle
    ctx.arc(s * 0.16, s * 0.34, s * 0.08, Math.PI, 0, false);
    ctx.lineTo(s * 0.24, s * 0.38);
    // Ring finger knuckle
    ctx.arc(s * 0.31, s * 0.38, s * 0.075, Math.PI, 0, false);
    ctx.lineTo(s * 0.385, s * 0.44);
    // Pinky knuckle
    ctx.arc(s * 0.45, s * 0.44, s * 0.065, Math.PI, 0, false);
    // Outer right palm & wrist
    ctx.lineTo(s * 0.515, s * 0.68);
    ctx.quadraticCurveTo(s * 0.51, s * 0.90, s * 0.32, s * 0.95);
    ctx.lineTo(-s * 0.04, s * 0.95);
    ctx.quadraticCurveTo(-s * 0.18, s * 0.92, -s * 0.24, s * 0.76);
    // Thumb extending left
    ctx.lineTo(-s * 0.36, s * 0.54);
    ctx.arc(-s * 0.29, s * 0.48, s * 0.08, Math.PI * 0.85, -Math.PI * 0.18, false);
    ctx.lineTo(-s * 0.08, s * 0.50);
    ctx.closePath();
  };

  // Subtle drop shadow
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.42)';
  ctx.shadowBlur = Math.max(4 * scaleFactor, s * 0.14);
  ctx.shadowOffsetX = s * 0.03;
  ctx.shadowOffsetY = s * 0.06;
  traceHand();
  ctx.fillStyle = fillColor;
  ctx.fill();
  ctx.restore();

  // Crisp outline + fill
  const lineW = Math.max(2 * scaleFactor, s * 0.06);
  traceHand();
  ctx.lineWidth = lineW * 1.35;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.strokeStyle = outlineColor;
  ctx.stroke();

  ctx.fillStyle = fillColor;
  ctx.fill();

  // Subtle internal finger separator lines for vector clarity
  ctx.save();
  ctx.strokeStyle = outlineColor;
  ctx.globalAlpha *= 0.42;
  ctx.lineWidth = Math.max(1.2 * scaleFactor, s * 0.032);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(s * 0.08, s * 0.35);
  ctx.lineTo(s * 0.08, s * 0.54);
  ctx.moveTo(s * 0.24, s * 0.39);
  ctx.lineTo(s * 0.24, s * 0.56);
  ctx.moveTo(s * 0.385, s * 0.45);
  ctx.lineTo(s * 0.385, s * 0.59);
  ctx.stroke();
  ctx.restore();

  ctx.restore();
}

function drawClickRippleRings(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  maxRadius: number,
  color: string,
  progressValues: number[],
  scaleFactor: number
): void {
  ctx.save();
  for (const rawP of progressValues) {
    if (rawP <= 0 || rawP >= 1) continue;
    const eased = 1 - Math.pow(1 - rawP, 2.4);
    const radius = Math.max(2, maxRadius * (0.1 + 0.9 * eased));
    const alpha = Math.pow(1 - rawP, 1.45) * 0.92;
    const lw = Math.max(1.5 * scaleFactor, (1 - rawP * 0.55) * 4.2 * scaleFactor);

    ctx.save();
    ctx.globalAlpha *= clamp(alpha, 0, 1);
    ctx.strokeStyle = color;
    ctx.lineWidth = lw;
    ctx.shadowColor = color;
    ctx.shadowBlur = 10 * scaleFactor;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
}

function drawClickBadge(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  label: string,
  badgeColor: string,
  press: number,
  size: number,
  scaleFactor: number
): void {
  const r = Math.max(11 * scaleFactor, size * 0.21);
  ctx.save();
  ctx.translate(x, y);
  const pulseScale = 1 + press * 0.16;
  ctx.scale(pulseScale, pulseScale);

  // Badge glow + circle
  ctx.shadowColor = badgeColor;
  ctx.shadowBlur = (6 + press * 10) * scaleFactor;
  ctx.fillStyle = badgeColor;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fill();

  // Crisp white ring
  ctx.shadowBlur = 0;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = Math.max(1.5 * scaleFactor, r * 0.16);
  ctx.stroke();

  // Bold label
  ctx.fillStyle = '#ffffff';
  ctx.font = `800 ${Math.round(r * 1.08)}px Inter, system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 0, scaleFactor * 0.6);
  ctx.restore();
}

function computePressEnvelope(phase: number, start: number, peak: number, end: number): number {
  if (phase <= start || phase >= end) return 0;
  if (phase <= peak) {
    return easeInOutCubic((phase - start) / Math.max(0.001, peak - start));
  }
  return 1 - easeInOutCubic((phase - peak) / Math.max(0.001, end - peak));
}

function drawKeycapComboOverlay(
  ctx: CanvasRenderingContext2D,
  shape: ShapeStyleConfig,
  localTime: number,
  sh: number,
  w: number,
  scaleFactor: number
): void {
  const rawLabel = (shape.label || 'Ctrl+Shift+S').trim();
  const keys = rawLabel
    .split('+')
    .map((k) => k.trim())
    .filter(Boolean);
  const finalKeys = keys.length > 0 ? keys : ['Ctrl', 'Shift', 'S'];
  const theme: KeycapTheme = shape.keycapTheme || 'dark-mech';

  const keyH = clamp(sh * 0.7, 44 * scaleFactor, 96 * scaleFactor);
  const bevelDepth = Math.max(5 * scaleFactor, keyH * 0.14);
  const radius = Math.max(7 * scaleFactor, keyH * 0.18);
  const fontSize = Math.round(keyH * 0.37);
  const plusW = keyH * 0.48;

  ctx.save();
  ctx.font = `700 ${fontSize}px "SF Pro Display", Inter, system-ui, sans-serif`;

  const keyWidths = finalKeys.map((label) => {
    const measured = ctx.measureText(label).width;
    return Math.max(keyH * 1.04, measured + keyH * 0.62);
  });

  const totalW =
    keyWidths.reduce((sum, kw) => sum + kw, 0) +
    Math.max(0, finalKeys.length - 1) * plusW;

  // Auto-fit combo width gracefully if very long
  const maxAllowedW = w * 0.88;
  if (totalW > maxAllowedW && totalW > 0) {
    const fit = maxAllowedW / totalW;
    ctx.scale(fit, fit);
  }

  const period = 2.0;
  const phase = (localTime % period) / period;

  // Theme color palette definitions
  const palette = (() => {
    switch (theme) {
      case 'apple-light':
        return {
          topA: '#ffffff',
          topB: '#eef2f7',
          skirt: '#cbd5e1',
          border: '#94a3b8',
          innerHighlight: 'rgba(255, 255, 255, 0.92)',
          legend: '#0f172a',
          plusColor: '#e2e8f0',
          glowColor: 'rgba(59, 130, 246, 0.25)',
          shadowColor: 'rgba(15, 23, 42, 0.34)',
          pressTint: 'rgba(59, 130, 246, 0.12)',
        };
      case 'glass':
        return {
          topA: 'rgba(30, 41, 59, 0.62)',
          topB: 'rgba(15, 23, 42, 0.48)',
          skirt: 'rgba(2, 6, 23, 0.68)',
          border: 'rgba(255, 255, 255, 0.42)',
          innerHighlight: 'rgba(255, 255, 255, 0.24)',
          legend: '#ffffff',
          plusColor: 'rgba(255, 255, 255, 0.78)',
          glowColor: 'rgba(255, 255, 255, 0.28)',
          shadowColor: 'rgba(0, 0, 0, 0.45)',
          pressTint: 'rgba(255, 255, 255, 0.14)',
        };
      case 'neon-cyber':
        return {
          topA: '#13193a',
          topB: '#080b1c',
          skirt: '#040510',
          border: '#22d3ee',
          innerHighlight: 'rgba(244, 114, 182, 0.35)',
          legend: '#f0f9ff',
          plusColor: '#f472b6',
          glowColor: '#22d3ee',
          shadowColor: 'rgba(34, 211, 238, 0.42)',
          pressTint: 'rgba(244, 114, 182, 0.20)',
        };
      case 'dark-mech':
      default:
        return {
          topA: '#263348',
          topB: '#111827',
          skirt: '#030712',
          border: '#475569',
          innerHighlight: 'rgba(56, 189, 248, 0.22)',
          legend: '#f8fafc',
          plusColor: '#38bdf8',
          glowColor: 'rgba(56, 189, 248, 0.36)',
          shadowColor: 'rgba(0, 0, 0, 0.58)',
          pressTint: 'rgba(56, 189, 248, 0.16)',
        };
    }
  })();

  let cursorX = -totalW / 2;
  const baseTopY = -keyH / 2 - bevelDepth * 0.35;

  finalKeys.forEach((label, idx) => {
    const kw = keyWidths[idx];
    // Staggered tactile key press-down then unified release
    const pressStart = 0.1 + idx * 0.045;
    const pressPeak = pressStart + 0.07;
    const holdEnd = 0.48;
    const releaseEnd = 0.6;
    let press = 0;
    if (phase > pressStart && phase < releaseEnd) {
      if (phase < pressPeak) {
        press = easeInOutCubic((phase - pressStart) / Math.max(0.001, pressPeak - pressStart));
      } else if (phase <= holdEnd) {
        press = 1;
      } else {
        press = 1 - easeInOutCubic((phase - holdEnd) / Math.max(0.001, releaseEnd - holdEnd));
      }
    }

    const travelY = press * bevelDepth * 0.68;
    const topY = baseTopY + travelY;
    const neonBorder =
      theme === 'neon-cyber' ? (idx % 2 === 0 ? '#22d3ee' : '#f472b6') : palette.border;

    ctx.save();

    // 1. 3D Keycap housing skirt + drop shadow
    ctx.save();
    ctx.shadowColor = theme === 'neon-cyber' ? neonBorder : palette.shadowColor;
    ctx.shadowBlur = (theme === 'neon-cyber' ? 16 : 12 - press * 5) * scaleFactor;
    ctx.shadowOffsetY = (5 - press * 3) * scaleFactor;
    ctx.fillStyle = palette.skirt;
    traceRoundedRectPath(ctx, cursorX, baseTopY + bevelDepth, kw, keyH, radius);
    ctx.fill();
    ctx.restore();

    // 2. Sculpted top keycap face with vertical bevel gradient
    const faceGrad = ctx.createLinearGradient(cursorX, topY, cursorX, topY + keyH);
    faceGrad.addColorStop(0, palette.topA);
    faceGrad.addColorStop(1, palette.topB);
    ctx.fillStyle = faceGrad;
    traceRoundedRectPath(ctx, cursorX, topY, kw, keyH, radius);
    ctx.fill();

    // Optional press-down luminous tint
    if (press > 0.02) {
      ctx.save();
      ctx.globalAlpha *= press;
      ctx.fillStyle = palette.pressTint;
      traceRoundedRectPath(ctx, cursorX, topY, kw, keyH, radius);
      ctx.fill();
      ctx.restore();
    }

    // Subtle frosted glass diagonal gloss sheen
    if (theme === 'glass') {
      ctx.save();
      traceRoundedRectPath(ctx, cursorX, topY, kw, keyH, radius);
      ctx.clip();
      const gloss = ctx.createLinearGradient(cursorX, topY, cursorX + kw * 0.85, topY + keyH * 0.85);
      gloss.addColorStop(0, 'rgba(255, 255, 255, 0.22)');
      gloss.addColorStop(0.45, 'rgba(255, 255, 255, 0.04)');
      gloss.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = gloss;
      ctx.fillRect(cursorX, topY, kw, keyH);
      ctx.restore();
    }

    // Subtle concave inner dish rim
    const inset = Math.max(3 * scaleFactor, keyH * 0.075);
    ctx.strokeStyle = palette.innerHighlight;
    ctx.lineWidth = Math.max(1, 1.2 * scaleFactor);
    traceRoundedRectPath(
      ctx,
      cursorX + inset,
      topY + inset,
      kw - inset * 2,
      keyH - inset * 2,
      Math.max(3, radius - inset * 0.7)
    );
    ctx.stroke();

    // Crisp outer rim border (glowing in neon-cyber / active press)
    ctx.save();
    ctx.strokeStyle = press > 0.25 && theme === 'dark-mech' ? '#38bdf8' : neonBorder;
    ctx.lineWidth = Math.max(1.5 * scaleFactor, (theme === 'neon-cyber' ? 2.2 : 1.6) * scaleFactor);
    if (theme === 'neon-cyber' || press > 0.2) {
      ctx.shadowColor = theme === 'neon-cyber' ? neonBorder : palette.glowColor;
      ctx.shadowBlur = (theme === 'neon-cyber' ? 12 : 8 * press) * scaleFactor;
    }
    traceRoundedRectPath(ctx, cursorX, topY, kw, keyH, radius);
    ctx.stroke();
    ctx.restore();

    // 3. Key legend text
    ctx.save();
    ctx.fillStyle =
      theme === 'dark-mech' && press > 0.35
        ? '#7dd3fc'
        : theme === 'neon-cyber'
          ? '#ffffff'
          : palette.legend;
    if (theme === 'neon-cyber') {
      ctx.shadowColor = neonBorder;
      ctx.shadowBlur = 8 * scaleFactor;
    }
    ctx.font = `700 ${fontSize}px "SF Pro Display", Inter, system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, cursorX + kw / 2, topY + keyH / 2 + scaleFactor * 0.5);
    ctx.restore();

    ctx.restore();
    cursorX += kw;

    // "+" connector between keycaps
    if (idx < finalKeys.length - 1) {
      ctx.save();
      ctx.fillStyle = palette.plusColor;
      ctx.shadowColor = 'rgba(0, 0, 0, 0.5)';
      ctx.shadowBlur = 4 * scaleFactor;
      ctx.font = `800 ${Math.round(fontSize * 0.95)}px Inter, system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('+', cursorX + plusW / 2, baseTopY + keyH / 2 + bevelDepth * 0.35);
      ctx.restore();
      cursorX += plusW;
    }
  });

  ctx.restore();
}

/* -------------------------------------------------------------------------- */
/* Vector Shapes & Interactive Tutorial Overlays Renderer                     */
/* -------------------------------------------------------------------------- */

function drawShapeOverlay(
  ctx: CanvasRenderingContext2D,
  clip: TimelineClip,
  localTime: number,
  w: number,
  h: number,
  backdrop = ctx.canvas,
): void {
  const shape: ShapeStyleConfig | undefined = clip.shapeStyle;
  if (!shape) return;

  const { x: cx, y: cy, width: sw, height: sh, rotation, scale: sc, alpha } = getElementGeometry(clip, localTime, w, h);
  const scaleFactor = Math.min(w, h) / 720;

  // Blur censor pixelates/blurs the exact background region directly on the output canvas
  if (shape.shape === 'blur-censor') {
    const bw = Math.max(8, Math.round(sw * sc));
    const bh = Math.max(8, Math.round(sh * sc));
    const pixelFactor = Math.max(6, Math.round(Math.min(bw, bh) / 10));
    const tw = Math.max(4, Math.floor(bw / pixelFactor));
    const th = Math.max(4, Math.floor(bh / pixelFactor));
    const tiny = getScratchCanvas('censor-tiny', tw, th);
    if (tiny && ctx.canvas) {
      const angle = rotation * Math.PI / 180;
      const signX = clip.transform.flipH ? -1 : 1;
      const signY = clip.transform.flipV ? -1 : 1;
      // Sample the background in the same rotated coordinates used for the censor.
      tiny.ctx.save();
      tiny.ctx.translate(tw / 2, th / 2);
      tiny.ctx.scale(signX * tw / bw, signY * th / bh);
      tiny.ctx.rotate(-angle);
      tiny.ctx.translate(-cx, -cy);
      tiny.ctx.drawImage(backdrop, 0, 0);
      tiny.ctx.restore();

      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(angle);
      ctx.scale(signX, signY);
      ctx.globalAlpha = clamp((clip.transform.opacity ?? 1) * (shape.opacity ?? 1) * alpha, 0, 1);
      ctx.globalCompositeOperation = clip.transform.blendMode || 'source-over';
      traceRoundedRectPath(ctx, -bw / 2, -bh / 2, bw, bh, 8 * scaleFactor);
      ctx.clip();
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(tiny.canvas, -bw / 2, -bh / 2, bw, bh);
      ctx.restore();
    }
    return;
  }

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rotation * Math.PI / 180);
  ctx.scale(clip.transform.flipH ? -sc : sc, clip.transform.flipV ? -sc : sc);
  ctx.globalAlpha = clamp(
    (clip.transform.opacity ?? 1) * (shape.opacity ?? 1) * alpha,
    0,
    1
  );
  ctx.globalCompositeOperation = clip.transform.blendMode || 'source-over';
  ctx.strokeStyle = shape.strokeColor || '#22d3ee';
  ctx.fillStyle = shape.fillColor || 'rgba(34, 211, 238, 0.2)';
  ctx.lineWidth = Math.max(1, (shape.strokeWidth || 4) * scaleFactor);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const hasFill =
    Boolean(shape.fillColor) &&
    shape.fillColor !== 'none' &&
    shape.fillColor !== 'transparent';

  const drawReveal = Boolean(shape.drawReveal);
  const drawSpeed = clamp(shape.drawSpeed || 1, 0.2, 5);
  const drawP = drawReveal
    ? easeInOutCubic(clamp((localTime * drawSpeed) / 1.2, 0, 1))
    : 1;
  const fillRevealAlpha = drawReveal ? clamp((drawP - 0.55) / 0.45, 0, 1) : 1;

  const paintPathWithReveal = (perimeter: number) => {
    if (hasFill && fillRevealAlpha > 0.005) {
      ctx.save();
      ctx.globalAlpha *= fillRevealAlpha;
      ctx.fill();
      ctx.restore();
    }
    const wantStroke = (shape.strokeWidth || 0) > 0 || (drawReveal && drawP < 0.995);
    if (wantStroke && drawP > 0.002) {
      ctx.save();
      if ((shape.strokeWidth || 0) <= 0) {
        ctx.lineWidth = Math.max(2, 3 * scaleFactor);
      }
      if (drawReveal && drawP < 0.999) {
        const drawn = Math.max(0.5, perimeter * drawP);
        ctx.setLineDash([drawn, Math.max(perimeter * 1.5, 8)]);
      }
      ctx.stroke();
      ctx.restore();
    }
  };

  switch (shape.shape) {
    case 'rect': {
      ctx.beginPath();
      ctx.rect(-sw / 2, -sh / 2, sw, sh);
      paintPathWithReveal(2 * (sw + sh));
      break;
    }

    case 'rounded-box': {
      const rr = Math.min(sw, sh) * 0.22;
      traceRoundedRectPath(ctx, -sw / 2, -sh / 2, sw, sh, rr);
      const perim = 2 * (sw + sh) - 8 * rr + 2 * Math.PI * rr;
      paintPathWithReveal(perim);
      break;
    }

    case 'circle': {
      const a = sw / 2;
      const b = sh / 2;
      // Ramanujan ellipse perimeter approximation
      const hVal = Math.pow(a - b, 2) / Math.max(1, Math.pow(a + b, 2));
      const perim = Math.PI * (a + b) * (1 + (3 * hVal) / (10 + Math.sqrt(Math.max(0.01, 4 - 3 * hVal))));
      ctx.beginPath();
      ctx.ellipse(0, 0, a, b, 0, -Math.PI / 2, Math.PI * 1.5);
      paintPathWithReveal(perim);
      break;
    }

    case 'star': {
      const rx = sw / 2;
      const ry = sh / 2;
      let perim = 0;
      let prevX = 0;
      let prevY = 0;
      let firstX = 0;
      let firstY = 0;
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const mult = i % 2 === 0 ? 1 : 0.44;
        const a = (i * Math.PI) / 5 - Math.PI / 2;
        const px = Math.cos(a) * rx * mult;
        const py = Math.sin(a) * ry * mult;
        if (i === 0) {
          ctx.moveTo(px, py);
          firstX = px;
          firstY = py;
        } else {
          ctx.lineTo(px, py);
          perim += Math.hypot(px - prevX, py - prevY);
        }
        prevX = px;
        prevY = py;
      }
      perim += Math.hypot(firstX - prevX, firstY - prevY);
      ctx.closePath();
      paintPathWithReveal(perim);
      break;
    }

    case 'arrow': {
      const head = Math.min(sw * 0.35, sh * 0.7);
      const shaftP = drawReveal ? clamp(drawP / 0.78, 0, 1) : 1;
      const headP = drawReveal ? clamp((drawP - 0.74) / 0.26, 0, 1) : 1;
      const shaftLen = Math.max(1, sw - head * 0.3);
      if (shaftP > 0.002) {
        ctx.save();
        if (drawReveal && shaftP < 0.999) {
          ctx.setLineDash([Math.max(0.5, shaftLen * shaftP), shaftLen * 1.5]);
        }
        ctx.beginPath();
        ctx.moveTo(-sw / 2, 0);
        ctx.lineTo(sw / 2 - head * 0.3, 0);
        ctx.stroke();
        ctx.restore();
      }

      if (headP > 0.01) {
        ctx.save();
        const tipX = sw / 2;
        ctx.translate(tipX, 0);
        ctx.scale(0.35 + 0.65 * headP, 0.35 + 0.65 * headP);
        ctx.globalAlpha *= headP;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(-head, -head * 0.62);
        ctx.lineTo(-head, head * 0.62);
        ctx.closePath();
        ctx.fillStyle = shape.strokeColor || '#22d3ee';
        ctx.fill();
        ctx.restore();
      }
      break;
    }

    case 'curved-arrow': {
      const head = Math.min(sw * 0.28, sh * 0.55);
      const shaftP = drawReveal ? clamp(drawP / 0.78, 0, 1) : 1;
      const headP = drawReveal ? clamp((drawP - 0.74) / 0.26, 0, 1) : 1;
      const approxCurveLen = Math.hypot(sw, sh * 0.8) * 1.25;
      if (shaftP > 0.002) {
        ctx.save();
        if (drawReveal && shaftP < 0.999) {
          ctx.setLineDash([Math.max(0.5, approxCurveLen * shaftP), approxCurveLen * 1.5]);
        }
        ctx.beginPath();
        ctx.moveTo(-sw / 2, sh * 0.35);
        ctx.quadraticCurveTo(0, -sh * 0.65, sw / 2 - head * 0.25, sh * 0.15);
        ctx.stroke();
        ctx.restore();
      }

      if (headP > 0.01) {
        ctx.save();
        ctx.globalAlpha *= headP;
        ctx.beginPath();
        ctx.moveTo(sw / 2, sh * 0.25);
        ctx.lineTo(sw / 2 - head * 0.95, sh * 0.28 - head * 0.55);
        ctx.lineTo(sw / 2 - head * 0.3, sh * 0.25 - head * 0.95);
        ctx.closePath();
        ctx.fillStyle = shape.strokeColor || '#22d3ee';
        ctx.fill();
        ctx.restore();
      }
      break;
    }

    case 'speech-bubble': {
      const r = Math.min(sw, sh) * 0.22;
      const bodyH = sh * 0.8;
      const top = -sh / 2;
      ctx.beginPath();
      ctx.moveTo(-sw / 2 + r, top);
      ctx.lineTo(sw / 2 - r, top);
      ctx.quadraticCurveTo(sw / 2, top, sw / 2, top + r);
      ctx.lineTo(sw / 2, top + bodyH - r);
      ctx.quadraticCurveTo(sw / 2, top + bodyH, sw / 2 - r, top + bodyH);
      ctx.lineTo(-sw * 0.12, top + bodyH);
      ctx.lineTo(-sw * 0.28, sh / 2);
      ctx.lineTo(-sw * 0.26, top + bodyH);
      ctx.lineTo(-sw / 2 + r, top + bodyH);
      ctx.quadraticCurveTo(-sw / 2, top + bodyH, -sw / 2, top + bodyH - r);
      ctx.lineTo(-sw / 2, top + r);
      ctx.quadraticCurveTo(-sw / 2, top, -sw / 2 + r, top);
      ctx.closePath();
      const perim = 2 * (sw + bodyH) + sh * 0.55;
      paintPathWithReveal(perim);
      break;
    }

    case 'highlight-frame': {
      const corner = Math.min(sw, sh) * 0.22;
      const x0 = -sw / 2;
      const y0 = -sh / 2;
      const x1 = sw / 2;
      const y1 = sh / 2;
      const segLen = corner * 2;
      const corners: Array<Array<[number, number]>> = [
        [[x0, y0 + corner], [x0, y0], [x0 + corner, y0]],
        [[x1 - corner, y0], [x1, y0], [x1, y0 + corner]],
        [[x1, y1 - corner], [x1, y1], [x1 - corner, y1]],
        [[x0 + corner, y1], [x0, y1], [x0, y1 - corner]],
      ];
      corners.forEach((pts, idx) => {
        const localP = drawReveal ? clamp((drawP * 4) - idx, 0, 1) : 1;
        if (localP <= 0.002) return;
        ctx.save();
        if (drawReveal && localP < 0.999) {
          ctx.setLineDash([Math.max(0.5, segLen * localP), segLen * 1.5]);
        }
        ctx.beginPath();
        ctx.moveTo(pts[0][0], pts[0][1]);
        ctx.lineTo(pts[1][0], pts[1][1]);
        ctx.lineTo(pts[2][0], pts[2][1]);
        ctx.stroke();
        ctx.restore();
      });
      break;
    }

    case 'progress-bar': {
      const progress = drawReveal
        ? drawP
        : clip.duration > 0
          ? clamp((localTime * drawSpeed) / clip.duration, 0, 1)
          : 0.5;
      const radius = sh / 2;
      // Track background
      ctx.fillStyle = 'rgba(255,255,255,0.22)';
      traceRoundedRectPath(ctx, -sw / 2, -sh / 2, sw, sh, radius);
      ctx.fill();
      // Animated active fill
      const fillW = Math.max(sh, sw * progress);
      ctx.fillStyle = shape.strokeColor || '#10b981';
      traceRoundedRectPath(ctx, -sw / 2, -sh / 2, Math.min(sw, fillW), sh, radius);
      ctx.fill();
      break;
    }

    case 'mouse-pointer': {
      const size = clamp(Math.min(sw, sh) * 0.78, 32 * scaleFactor, 220 * scaleFactor);
      const { fill, outline } = resolveCursorColors(shape, hasFill);
      drawVectorArrowCursor(ctx, -size * 0.24, -size * 0.36, size, fill, outline, scaleFactor);
      break;
    }

    case 'mouse-hand': {
      const size = clamp(Math.min(sw, sh) * 0.82, 34 * scaleFactor, 220 * scaleFactor);
      const { fill, outline } = resolveCursorColors(shape, hasFill);
      drawVectorHandCursor(ctx, -size * 0.06, -size * 0.44, size, fill, outline, scaleFactor);
      break;
    }

    case 'mouse-click-left':
    case 'mouse-click-right': {
      const isRight = shape.shape === 'mouse-click-right';
      const size = clamp(Math.min(sw, sh) * 0.72, 32 * scaleFactor, 200 * scaleFactor);
      const { fill, outline } = resolveCursorColors(shape, hasFill);
      const accent = resolveRippleAccent(
        shape.strokeColor,
        isRight ? '#f43f5e' : '#38bdf8'
      );

      // Smooth 1.4s looping click cycle
      const period = 1.4;
      const phase = ((localTime % period) + period) % period / period;
      const press = computePressEnvelope(phase, 0.06, 0.13, 0.25);

      const tipX = -size * 0.22;
      const tipY = -size * 0.34;

      // Concentric expanding click ripple rings from cursor tip
      if (shape.clickRipple !== false) {
        const ring1 = (phase - 0.09) / 0.62;
        const ring2 = (phase - 0.21) / 0.62;
        drawClickRippleRings(ctx, tipX, tipY, size * 0.92, accent, [ring1, ring2], scaleFactor);

        // Brief bright click flash dot right at the tip on press
        if (press > 0.05) {
          ctx.save();
          ctx.globalAlpha *= press * 0.78;
          ctx.fillStyle = accent;
          ctx.shadowColor = accent;
          ctx.shadowBlur = 12 * scaleFactor;
          ctx.beginPath();
          ctx.arc(tipX, tipY, size * 0.14 * press, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }

      // Vector pointer with tactile click press scale & micro recoil
      ctx.save();
      ctx.translate(tipX, tipY);
      const pressScale = 1 - 0.14 * press;
      ctx.scale(pressScale, pressScale);
      drawVectorArrowCursor(
        ctx,
        press * 2 * scaleFactor,
        press * 2.5 * scaleFactor,
        size,
        fill,
        outline,
        scaleFactor
      );
      ctx.restore();

      // L / R indicator dot badge
      drawClickBadge(
        ctx,
        tipX + size * 0.68,
        tipY + size * 0.84,
        isRight ? 'R' : 'L',
        accent,
        press,
        size,
        scaleFactor
      );
      break;
    }

    case 'mouse-double-click': {
      const size = clamp(Math.min(sw, sh) * 0.72, 32 * scaleFactor, 200 * scaleFactor);
      const { fill, outline } = resolveCursorColors(shape, hasFill);
      const accent = resolveRippleAccent(shape.strokeColor, '#a855f7');

      // Rapid double-tap cadence over a 1.5s loop
      const period = 1.5;
      const phase = ((localTime % period) + period) % period / period;
      const tap1 = computePressEnvelope(phase, 0.05, 0.10, 0.19);
      const tap2 = computePressEnvelope(phase, 0.23, 0.28, 0.38);
      const press = Math.max(tap1, tap2);

      const tipX = -size * 0.22;
      const tipY = -size * 0.34;

      // Double concentric ripple bursts (2 rings per tap)
      if (shape.clickRipple !== false) {
        const rings = [
          (phase - 0.07) / 0.52,
          (phase - 0.15) / 0.52,
          (phase - 0.25) / 0.55,
          (phase - 0.34) / 0.55,
        ];
        drawClickRippleRings(ctx, tipX, tipY, size * 0.98, accent, rings, scaleFactor);

        if (press > 0.05) {
          ctx.save();
          ctx.globalAlpha *= press * 0.82;
          ctx.fillStyle = accent;
          ctx.shadowColor = accent;
          ctx.shadowBlur = 14 * scaleFactor;
          ctx.beginPath();
          ctx.arc(tipX, tipY, size * 0.15 * press, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }

      // Vector pointer performing rapid double-tap bounce
      ctx.save();
      ctx.translate(tipX, tipY);
      const pressScale = 1 - 0.15 * press;
      ctx.scale(pressScale, pressScale);
      drawVectorArrowCursor(
        ctx,
        press * 2 * scaleFactor,
        press * 2.5 * scaleFactor,
        size,
        fill,
        outline,
        scaleFactor
      );
      ctx.restore();

      // 2x indicator badge
      drawClickBadge(
        ctx,
        tipX + size * 0.7,
        tipY + size * 0.84,
        '2×',
        accent,
        press,
        size,
        scaleFactor
      );
      break;
    }

    case 'button-click': {
      const btnStyle: AnimatedButtonStyle = shape.buttonStyle || 'primary-3d';
      const label = (shape.label || 'Clique aqui').trim() || 'Clique aqui';
      const fontSize = Math.round(clamp(sh * 0.26, 17 * scaleFactor, 36 * scaleFactor));
      ctx.font = `700 ${fontSize}px Inter, system-ui, sans-serif`;
      const textW = ctx.measureText(label).width;

      const hasIcon =
        btnStyle === 'youtube-sub' ||
        btnStyle === 'play-cta' ||
        btnStyle === 'like-btn' ||
        btnStyle === 'dislike-btn' ||
        btnStyle === 'bell-notify' ||
        btnStyle === 'sub-like-bell';
      const iconSpace = btnStyle === 'sub-like-bell' ? fontSize * 3.1 : hasIcon ? fontSize * 1.45 : 0;
      const btnH = clamp(sh * 0.58, 48 * scaleFactor, 96 * scaleFactor);
      const btnW = Math.max(sw * 0.82, textW + iconSpace + btnH * 1.15, 156 * scaleFactor);
      const isPill =
        btnStyle === 'pill-glow' ||
        btnStyle === 'gradient-cta' ||
        btnStyle === 'outline-pulse' ||
        btnStyle === 'like-btn' ||
        btnStyle === 'dislike-btn' ||
        btnStyle === 'bell-notify' ||
        btnStyle === 'sub-like-bell';
      const btnR = isPill ? btnH / 2 : Math.min(btnH * 0.3, 16 * scaleFactor);

      // Synchronized cursor approach + button press + click ripple + shimmer sweep (1.8s cycle)
      const period = 1.8;
      const phase = ((localTime % period) + period) % period / period;
      const press = computePressEnvelope(phase, 0.34, 0.42, 0.56);
      const postClick = phase > 0.38 ? clamp((phase - 0.38) / 0.48, 0, 1) : 0;
      const pulseWave = 0.5 + 0.5 * Math.sin(localTime * 4.5);

      // Cursor approaches corner, taps, and eases back
      let approach = 1;
      if (phase < 0.28) {
        approach = easeInOutCubic(phase / 0.28);
      } else if (phase > 0.68) {
        approach = 1 - easeInOutCubic((phase - 0.68) / 0.32);
      }

      const btnOffsetY = press * 3.8 * scaleFactor;
      const pulseScale =
        btnStyle === 'outline-pulse' || btnStyle === 'pill-glow' || btnStyle === 'like-btn'
          ? 1 + pulseWave * 0.032 + (btnStyle === 'like-btn' ? Math.sin(postClick * Math.PI) * 0.06 : 0)
          : 1;
      const btnScale = (1 - press * 0.036) * pulseScale;
      const baseColor = hasFill ? shape.fillColor : '#2563eb';
      const accentColor =
        shape.accentColor && shape.accentColor !== 'none' && shape.accentColor !== 'transparent'
          ? shape.accentColor
          : shape.strokeColor && shape.strokeColor !== 'none' && shape.strokeColor !== 'transparent'
            ? shape.strokeColor
            : '#38bdf8';
      const borderColor =
        shape.strokeColor && shape.strokeColor !== 'none' && shape.strokeColor !== 'transparent'
          ? shape.strokeColor
          : btnStyle === 'glass-frost'
            ? 'rgba(255, 255, 255, 0.55)'
            : accentColor;
      const textColor =
        shape.textColor && shape.textColor !== 'none' && shape.textColor !== 'transparent'
          ? shape.textColor
          : '#ffffff';
      const rippleColor = resolveRippleAccent(accentColor, '#38bdf8');

      // Animated outer pulse ring for outline-pulse, pill-glow, neon-cyber, bell-notify
      if (
        btnStyle === 'outline-pulse' ||
        btnStyle === 'pill-glow' ||
        btnStyle === 'neon-cyber' ||
        btnStyle === 'bell-notify'
      ) {
        const ringP = (localTime * 0.9) % 1;
        const pad = ringP * btnH * 0.36;
        ctx.save();
        ctx.translate(0, btnOffsetY);
        ctx.globalAlpha *= (1 - ringP) * (btnStyle === 'neon-cyber' ? 0.72 : 0.62);
        ctx.strokeStyle = accentColor;
        ctx.lineWidth = Math.max(1.5, 2.6 * scaleFactor * (1 - ringP * 0.5));
        traceRoundedRectPath(
          ctx,
          -btnW / 2 - pad,
          -btnH / 2 - pad,
          btnW + pad * 2,
          btnH + pad * 2,
          btnR + pad
        );
        ctx.stroke();
        ctx.restore();
      }

      // 1. Elevated UI button styled according to buttonStyle
      ctx.save();
      ctx.translate(0, btnOffsetY);
      ctx.scale(btnScale, btnScale);

      // Base fill & shadow
      ctx.save();
      if (btnStyle === 'neon-cyber') {
        ctx.shadowColor = accentColor;
        ctx.shadowBlur = (22 + pulseWave * 10 - press * 8) * scaleFactor;
        ctx.fillStyle = baseColor;
      } else if (btnStyle === 'glass-frost') {
        ctx.shadowColor = 'rgba(0, 0, 0, 0.42)';
        ctx.shadowBlur = 16 * scaleFactor;
        ctx.shadowOffsetY = (6 - press * 4) * scaleFactor;
        ctx.fillStyle = baseColor;
        ctx.globalAlpha *= 0.62;
      } else if (btnStyle === 'outline-pulse') {
        ctx.shadowColor = accentColor;
        ctx.shadowBlur = 12 * scaleFactor;
        ctx.fillStyle = baseColor;
        ctx.globalAlpha *= 0.24 + press * 0.35;
      } else if (
        btnStyle === 'gradient-cta' ||
        btnStyle === 'pill-glow' ||
        btnStyle === 'youtube-sub' ||
        btnStyle === 'play-cta' ||
        btnStyle === 'like-btn' ||
        btnStyle === 'dislike-btn' ||
        btnStyle === 'bell-notify' ||
        btnStyle === 'sub-like-bell'
      ) {
        ctx.shadowColor = btnStyle === 'pill-glow' ? accentColor : 'rgba(0, 0, 0, 0.45)';
        ctx.shadowBlur = (20 - press * 10) * scaleFactor;
        ctx.shadowOffsetY = (7 - press * 5) * scaleFactor;
        const bgGrad = ctx.createLinearGradient(-btnW / 2, -btnH / 2, btnW / 2, btnH / 2);
        bgGrad.addColorStop(0, baseColor);
        bgGrad.addColorStop(1, accentColor);
        ctx.fillStyle = bgGrad;
      } else {
        // primary-3d
        ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
        traceRoundedRectPath(ctx, -btnW / 2, -btnH / 2 + (5 - press * 3.5) * scaleFactor, btnW, btnH, btnR);
        ctx.fill();
        ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
        ctx.shadowBlur = (18 - press * 11) * scaleFactor;
        ctx.shadowOffsetY = (6 - press * 4) * scaleFactor;
        ctx.fillStyle = baseColor;
      }
      traceRoundedRectPath(ctx, -btnW / 2, -btnH / 2, btnW, btnH, btnR);
      ctx.fill();
      ctx.restore();

      // Glossy bevel + animated light sheen sweep clipped inside the button
      ctx.save();
      traceRoundedRectPath(ctx, -btnW / 2, -btnH / 2, btnW, btnH, btnR);
      ctx.clip();
      if (btnStyle !== 'outline-pulse' && btnStyle !== 'neon-cyber') {
        const grad = ctx.createLinearGradient(0, -btnH / 2, 0, btnH / 2);
        grad.addColorStop(0, btnStyle === 'glass-frost' ? 'rgba(255, 255, 255, 0.38)' : 'rgba(255, 255, 255, 0.26)');
        grad.addColorStop(0.5, 'rgba(255, 255, 255, 0.04)');
        grad.addColorStop(1, 'rgba(0, 0, 0, 0.24)');
        ctx.fillStyle = grad;
        ctx.fillRect(-btnW / 2, -btnH / 2, btnW, btnH);
      }

      // Animated diagonal sheen sweep across the button
      const sweep = ((localTime * 0.72) % 1.4) - 0.2;
      if (sweep >= -0.2 && sweep <= 1.2) {
        const sx = -btnW / 2 + sweep * btnW;
        const swBand = btnW * 0.28;
        const sheen = ctx.createLinearGradient(sx - swBand, -btnH / 2, sx + swBand, btnH / 2);
        sheen.addColorStop(0, 'rgba(255,255,255,0)');
        sheen.addColorStop(0.5, btnStyle === 'neon-cyber' ? 'rgba(255,255,255,0.22)' : 'rgba(255,255,255,0.34)');
        sheen.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = sheen;
        ctx.fillRect(-btnW / 2, -btnH / 2, btnW, btnH);
      }

      // Press illumination flash
      if (press > 0.02) {
        ctx.fillStyle = `rgba(255, 255, 255, ${(press * 0.22).toFixed(3)})`;
        ctx.fillRect(-btnW / 2, -btnH / 2, btnW, btnH);
      }
      ctx.restore();

      // Crisp border rim
      ctx.save();
      ctx.strokeStyle = borderColor;
      ctx.lineWidth = Math.max(
        1.5 * scaleFactor,
        (btnStyle === 'neon-cyber' || btnStyle === 'outline-pulse' ? 3 : 2) * scaleFactor
      );
      if (btnStyle === 'neon-cyber') {
        ctx.shadowColor = borderColor;
        ctx.shadowBlur = 12 * scaleFactor;
      }
      traceRoundedRectPath(ctx, -btnW / 2, -btnH / 2, btnW, btnH, btnR);
      ctx.stroke();
      ctx.restore();

      // Vector icon helpers for Like, Dislike, Bell, Play
      const drawThumb = (r: number, inverted: boolean) => {
        ctx.save();
        if (inverted) ctx.scale(1, -1);
        // Cuff
        ctx.fillRect(-r * 0.92, -r * 0.12, r * 0.36, r * 0.85);
        // Palm & raised thumb
        ctx.beginPath();
        ctx.moveTo(-r * 0.46, -r * 0.08);
        ctx.lineTo(-r * 0.08, -r * 0.88);
        ctx.quadraticCurveTo(r * 0.14, -r * 0.92, r * 0.18, -r * 0.62);
        ctx.lineTo(r * 0.12, -r * 0.22);
        ctx.lineTo(r * 0.72, -r * 0.22);
        ctx.quadraticCurveTo(r * 0.95, -r * 0.22, r * 0.9, r * 0.08);
        ctx.lineTo(r * 0.78, r * 0.56);
        ctx.quadraticCurveTo(r * 0.72, r * 0.74, r * 0.45, r * 0.74);
        ctx.lineTo(-r * 0.46, r * 0.74);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      };

      const drawBell = (r: number, ringAmp: number, withWaves: boolean) => {
        ctx.save();
        const bellSwing = Math.sin(localTime * 28) * 0.32 * ringAmp;
        ctx.rotate(bellSwing);
        // Bell dome
        ctx.beginPath();
        ctx.arc(0, -r * 0.15, r * 0.68, Math.PI, 0);
        ctx.lineTo(r * 0.88, r * 0.58);
        ctx.lineTo(-r * 0.88, r * 0.58);
        ctx.closePath();
        ctx.fill();
        // Top knob + bottom clapper
        ctx.beginPath();
        ctx.arc(0, -r * 0.84, r * 0.18, 0, Math.PI * 2);
        ctx.arc(0, r * 0.78, r * 0.24, 0, Math.PI * 2);
        ctx.fill();
        if (withWaves && ringAmp > 0.12) {
          ctx.strokeStyle = textColor;
          ctx.lineWidth = Math.max(1.5, r * 0.15);
          ctx.globalAlpha *= clamp(ringAmp, 0, 1);
          for (const dir of [-1, 1]) {
            ctx.beginPath();
            ctx.arc(dir * r * 0.72, -r * 0.08, r * 0.48, dir > 0 ? -0.75 : Math.PI - 0.75, dir > 0 ? 0.75 : Math.PI + 0.75);
            ctx.stroke();
          }
        }
        ctx.restore();
      };

      // Optional leading/trailing icons
      let textCenterX = 0;
      if (hasIcon) {
        const totalContentW = iconSpace + textW;
        const iconX = -totalContentW / 2 + fontSize * 0.52;
        textCenterX = btnStyle === 'sub-like-bell' ? -fontSize * 0.62 : iconSpace * 0.46;
        ctx.save();
        ctx.fillStyle = textColor;
        if (btnStyle === 'play-cta') {
          ctx.translate(iconX, 0);
          const pr = fontSize * 0.42;
          ctx.beginPath();
          ctx.moveTo(-pr * 0.65, -pr);
          ctx.lineTo(pr, 0);
          ctx.lineTo(-pr * 0.65, pr);
          ctx.closePath();
          ctx.fill();
        } else if (btnStyle === 'like-btn') {
          ctx.translate(iconX, 0);
          const bounce = 1 + Math.sin(postClick * Math.PI) * 0.36;
          const tilt = -Math.sin(postClick * Math.PI) * 0.32;
          ctx.rotate(tilt);
          ctx.scale(bounce, bounce);
          drawThumb(fontSize * 0.48, false);
          // Sparkle burst on click!
          if (postClick > 0.04 && postClick < 0.95) {
            ctx.save();
            ctx.strokeStyle = '#fde047';
            ctx.lineWidth = Math.max(1.5, 2.2 * scaleFactor);
            ctx.globalAlpha = 1 - postClick;
            for (let s = 0; s < 6; s++) {
              const a = (s * Math.PI) / 3 - Math.PI / 6;
              const r0 = fontSize * (0.55 + postClick * 0.5);
              const r1 = fontSize * (0.78 + postClick * 0.65);
              ctx.beginPath();
              ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
              ctx.lineTo(Math.cos(a) * r1, Math.sin(a) * r1);
              ctx.stroke();
            }
            ctx.restore();
          }
        } else if (btnStyle === 'dislike-btn') {
          ctx.translate(iconX, 0);
          const shake = Math.sin(postClick * Math.PI * 3) * 0.22 * (1 - postClick);
          ctx.rotate(shake);
          ctx.scale(1 + press * 0.14, 1 + press * 0.14);
          drawThumb(fontSize * 0.48, true);
        } else if (btnStyle === 'bell-notify') {
          ctx.translate(iconX, 0);
          const ringAmt = Math.max(0.35 + pulseWave * 0.35, Math.sin(postClick * Math.PI));
          drawBell(fontSize * 0.48, ringAmt, true);
          // Red notification dot badge
          ctx.fillStyle = '#ef4444';
          ctx.beginPath();
          ctx.arc(fontSize * 0.34, -fontSize * 0.34, fontSize * 0.18, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = Math.max(1, 1.5 * scaleFactor);
          ctx.stroke();
        } else if (btnStyle === 'sub-like-bell') {
          // Left play icon + right Like & Bell badges inside the creator bar
          ctx.save();
          ctx.translate(-btnW / 2 + fontSize * 0.85, 0);
          const pr = fontSize * 0.36;
          ctx.beginPath();
          ctx.moveTo(-pr * 0.6, -pr);
          ctx.lineTo(pr, 0);
          ctx.lineTo(-pr * 0.6, pr);
          ctx.closePath();
          ctx.fill();
          ctx.restore();

          // Divider + Like + Bell on right side
          const rx1 = btnW / 2 - fontSize * 2.15;
          const rx2 = btnW / 2 - fontSize * 0.95;
          ctx.save();
          ctx.translate(rx1, 0);
          const likePop = 1 + Math.sin(clamp((phase - 0.35) / 0.3, 0, 1) * Math.PI) * 0.32;
          ctx.scale(likePop, likePop);
          ctx.fillStyle = phase > 0.4 ? '#fde047' : textColor;
          drawThumb(fontSize * 0.4, false);
          ctx.restore();

          ctx.save();
          ctx.translate(rx2, 0);
          const bellRing = phase > 0.48 ? Math.sin(clamp((phase - 0.48) / 0.42, 0, 1) * Math.PI) : 0.25;
          ctx.fillStyle = phase > 0.5 ? '#fde047' : textColor;
          drawBell(fontSize * 0.4, bellRing, true);
          ctx.restore();
        } else {
          // youtube-sub: animated bell icon swinging on press
          ctx.translate(iconX, 0);
          const ringAmt = Math.max(press, Math.sin(postClick * Math.PI));
          drawBell(fontSize * 0.44, ringAmt, true);
        }
        ctx.restore();
      }

      // Button label text
      ctx.fillStyle = textColor;
      ctx.shadowColor = btnStyle === 'neon-cyber' ? accentColor : 'rgba(0, 0, 0, 0.32)';
      ctx.shadowBlur = (btnStyle === 'neon-cyber' ? 8 : 4) * scaleFactor;
      ctx.shadowOffsetY = btnStyle === 'neon-cyber' ? 0 : 1 * scaleFactor;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, textCenterX, scaleFactor * 0.5);
      ctx.restore();

      // 2. Synchronized expanding click ripple on button lower-right corner
      const tapX = btnW * 0.34;
      const tapY = btnH * 0.24 + btnOffsetY;
      if (shape.clickRipple !== false) {
        const r1 = (phase - 0.38) / 0.45;
        const r2 = (phase - 0.48) / 0.45;
        drawClickRippleRings(ctx, tapX, tapY, btnH * 0.92, rippleColor, [r1, r2], scaleFactor);
      }

      // 3. Vector mouse pointer gliding in and tapping button corner
      const cursorSize = clamp(btnH * 0.72, 30 * scaleFactor, 68 * scaleFactor);
      const startOffX = (1 - approach) * cursorSize * 0.85;
      const startOffY = (1 - approach) * cursorSize * 0.75;
      ctx.save();
      ctx.translate(tapX + startOffX, tapY + startOffY);
      const cScale = 1 - press * 0.13;
      ctx.scale(cScale, cScale);
      drawVectorArrowCursor(
        ctx,
        press * 1.8 * scaleFactor,
        press * 2.2 * scaleFactor,
        cursorSize,
        '#ffffff',
        '#0f172a',
        scaleFactor
      );
      ctx.restore();
      break;
    }

    case 'keycap-combo': {
      drawKeycapComboOverlay(ctx, shape, localTime, sh, w, scaleFactor);
      break;
    }

    case 'video-frame': {
      drawVideoFrameOverlay(ctx, shape, sw, sh, localTime, scaleFactor);
      break;
    }
  }

  ctx.restore();
}

/* -------------------------------------------------------------------------- */
/* Freehand Drawing Renderer (quadratic Bezier pen / highlighter / neon)      */
/* -------------------------------------------------------------------------- */

function renderStrokePath(
  ctx: CanvasRenderingContext2D,
  stroke: DrawingStroke,
  w: number,
  h: number
): void {
  const pts = stroke.points;
  if (!pts || pts.length === 0) return;

  const scaleFactor = Math.min(w, h) / 720;
  const lineWidth = Math.max(1.5, (stroke.width || 6) * scaleFactor);

  const traceSmooth = () => {
    ctx.beginPath();
    const p0x = pts[0].x * w;
    const p0y = pts[0].y * h;
    ctx.moveTo(p0x, p0y);
    if (pts.length === 1) {
      ctx.lineTo(p0x + 0.1, p0y + 0.1);
      return;
    }
    for (let i = 1; i < pts.length - 1; i++) {
      const currX = pts[i].x * w;
      const currY = pts[i].y * h;
      const nextX = pts[i + 1].x * w;
      const nextY = pts[i + 1].y * h;
      ctx.quadraticCurveTo(currX, currY, (currX + nextX) / 2, (currY + nextY) / 2);
    }
    const last = pts[pts.length - 1];
    ctx.lineTo(last.x * w, last.y * h);
  };

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (stroke.tool === 'eraser') {
    ctx.globalCompositeOperation = 'destination-out';
    ctx.strokeStyle = 'rgba(0,0,0,1)';
    ctx.lineWidth = lineWidth * 1.8;
    traceSmooth();
    ctx.stroke();
  } else if (stroke.tool === 'highlighter') {
    ctx.globalAlpha = 0.38;
    ctx.strokeStyle = stroke.color || '#facc15';
    ctx.lineWidth = lineWidth * 2.4;
    traceSmooth();
    ctx.stroke();
  } else if (stroke.tool === 'neon') {
    // Outer neon aura
    ctx.shadowColor = stroke.color || '#22d3ee';
    ctx.shadowBlur = lineWidth * 2.6;
    ctx.strokeStyle = stroke.color || '#22d3ee';
    ctx.lineWidth = lineWidth * 1.25;
    traceSmooth();
    ctx.stroke();

    // Bright hot core
    ctx.shadowBlur = lineWidth * 0.8;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = Math.max(1.5, lineWidth * 0.42);
    traceSmooth();
    ctx.stroke();
  } else {
    ctx.strokeStyle = stroke.color || '#ffffff';
    ctx.lineWidth = lineWidth;
    traceSmooth();
    ctx.stroke();
  }

  ctx.restore();
}

function drawFreehandLayer(
  ctx: CanvasRenderingContext2D,
  strokes: DrawingStroke[],
  w: number,
  h: number,
  transform: TransformConfig,
): void {
  if (!strokes || strokes.length === 0) return;
  const scratch = getScratchCanvas('drawing', w, h);
  if (!scratch) {
    for (const s of strokes) renderStrokePath(ctx, s, w, h);
    return;
  }

  for (const stroke of strokes) {
    renderStrokePath(scratch.ctx, stroke, w, h);
  }

  ctx.save();
  ctx.globalAlpha = clamp(transform.opacity, 0, 1);
  ctx.globalCompositeOperation = transform.blendMode;
  ctx.translate(w / 2 + transform.x * w / 200, h / 2 + transform.y * h / 200);
  ctx.rotate(transform.rotation * Math.PI / 180);
  ctx.scale(transform.flipH ? -transform.scale : transform.scale, transform.flipV ? -transform.scale : transform.scale);
  ctx.drawImage(scratch.canvas, -w / 2, -h / 2);
  ctx.restore();
}

/* -------------------------------------------------------------------------- */
/* Video / Image Visual Clip Layer Compositor                                 */
/* -------------------------------------------------------------------------- */

function drawBlurBackdrop(
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource,
  srcRatio: number,
  w: number,
  h: number,
  alpha: number,
): void {
  // Blurring a 1/12-size copy and stretching it back is cheap and already very soft.
  const bw = Math.max(16, Math.round(w / 12));
  const bh = Math.max(16, Math.round(h / 12));
  const scratch = getScratchCanvas('backdrop', bw, bh);
  if (!scratch) return;
  const dstRatio = bw / bh;
  const cw = srcRatio > dstRatio ? bh * srcRatio : bw;
  const chh = srcRatio > dstRatio ? bh : bw / srcRatio;
  scratch.ctx.clearRect(0, 0, bw, bh);
  scratch.ctx.filter = 'blur(2px) brightness(0.72) saturate(1.15)';
  scratch.ctx.drawImage(source, (bw - cw) / 2, (bh - chh) / 2, cw, chh);
  scratch.ctx.filter = 'none';
  ctx.save();
  ctx.globalAlpha = clamp(alpha, 0, 1);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(scratch.canvas, 0, 0, w, h);
  ctx.restore();
}

function drawVisualMediaClip(
  outCtx: CanvasRenderingContext2D,
  clip: TimelineClip,
  source: MediaSource,
  time: number,
  localTime: number,
  w: number,
  h: number,
  vfxDensity = 1
): void {
  if (!isMediaReady(source)) return;

  const trState = computeClipTransitionState(clip, localTime, w, h);
  const vfxMove = getPreTransformVfxAdjustments(
    clip.vfx,
    time,
    localTime,
    clip.duration,
    w,
    h
  );

  // Contain-fit media inside project canvas while preserving aspect ratio
  const { w: srcW, h: srcH } = getMediaDimensions(source);
  const srcRatio = srcW / Math.max(1, srcH);
  const dstRatio = w / Math.max(1, h);
  let drawW = w;
  let drawH = h;
  if (srcRatio > dstRatio) {
    drawW = w;
    drawH = w / srcRatio;
  } else {
    drawH = h;
    drawW = h * srcRatio;
  }

  let pzX = 0;
  let pzY = 0;
  let pzScale = 1;
  if (clip.panZoom?.enabled) {
    const rawT = clamp(localTime / Math.max(0.05, clip.duration), 0, 1);
    const e = clip.panZoom.easing;
    const t =
      e === 'linear'
        ? rawT
        : e === 'ease-out'
          ? 1 - Math.pow(1 - rawT, 3)
          : e === 'spring'
            ? rawT >= 1
              ? 1
              : 1 - Math.exp(-6.5 * rawT) * Math.cos(11 * rawT)
            : rawT < 0.5
              ? 4 * rawT * rawT * rawT
              : 1 - Math.pow(-2 * rawT + 2, 3) / 2;
    pzX = (clip.panZoom.startX + (clip.panZoom.endX - clip.panZoom.startX) * t) / 100 * (w / 2);
    pzY = (clip.panZoom.startY + (clip.panZoom.endY - clip.panZoom.startY) * t) / 100 * (h / 2);
    pzScale = Math.max(0.2, clip.panZoom.startScale + (clip.panZoom.endScale - clip.panZoom.startScale) * t);
  }

  const cx = w / 2 + ((clip.transform.x || 0) / 100) * (w / 2) + pzX + trState.offsetX + vfxMove.dx;
  const cy = h / 2 + ((clip.transform.y || 0) / 100) * (h / 2) + pzY + trState.offsetY + vfxMove.dy;
  const finalScale = (clip.transform.scale || 1) * pzScale * trState.scale * vfxMove.scale;
  const finalRotRad =
    (((clip.transform.rotation || 0) + trState.rotationDeg + vfxMove.rotDeg) *
      Math.PI) /
    180;

  const hasMask = Boolean(clip.mask && clip.mask.shape !== 'none');
  const hasPostVfx =
    (Boolean(clip.vfx && clip.vfx.type !== 'none' && clip.vfx.type !== 'camera-shake' && clip.vfx.type !== 'ken-burns') &&
      (clip.vfx.intensity || 0) > 0.5) ||
    trState.glitchAmount > 0.02;
  const hasPixelColor = hasActiveColorGrade(clip.color);
  const hasColorOverlay =
    Math.abs(clip.color.temperature || 0) > 1 ||
    Math.abs(clip.color.tint || 0) > 1 ||
    (clip.color.vignette || 0) > 1 ||
    (clip.color.grain || 0) > 1;
  const hasTrOverlay =
    Boolean(trState.overlayColor && trState.overlayAlpha > 0.01) ||
    trState.filmBurnAmount > 0.01 ||
    trState.lightLeakAmount > 0.01;
  const finalAlpha = clamp((clip.transform.opacity ?? 1) * trState.alpha, 0, 1);
  const blendMode = clip.transform.blendMode || 'source-over';
  const needsScratchLayer =
    hasMask ||
    hasPostVfx ||
    hasPixelColor ||
    ((hasColorOverlay || hasTrOverlay) && (finalAlpha < 0.995 || blendMode !== 'source-over'));

  // Social-media style backdrop: where the picture does not cover the frame (a horizontal video
  // on a vertical canvas, or the reverse), a blurred, enlarged copy of it fills the bars.
  if (clip.backdrop === 'blur' && (drawW * finalScale < w - 1 || drawH * finalScale < h - 1)) {
    drawBlurBackdrop(outCtx, source as CanvasImageSource, srcRatio, w, h, finalAlpha);
  }

  // 1/4-scale fast blur for blur transitions (Blur Dissolve, Zoom Blur, Whip Pan)
  const keyed = clip.key?.enabled
    ? renderKeyedSource(source as CanvasImageSource, drawW, drawH, clip.key)
    : null;
  let drawSource: MediaSource = keyed ?? source;
  const nativeFilterOk = supportsCanvasFilter();
  let cssFilter = !hasPixelColor && nativeFilterOk ? buildCssColorFilter(clip.color, 0) : 'none';
  if (trState.blurPx > 0.6) {
    const bw = Math.max(32, Math.round(drawW * 0.25));
    const bh = Math.max(18, Math.round(drawH * 0.25));
    const blurScratch = getScratchCanvas('tr-blur', bw, bh);
    if (blurScratch) {
      const scaledBlur = Math.max(1, trState.blurPx * 0.25);
      if (nativeFilterOk) {
        blurScratch.ctx.filter = `blur(${scaledBlur.toFixed(1)}px)`;
        blurScratch.ctx.drawImage(drawSource, 0, 0, bw, bh);
        blurScratch.ctx.filter = 'none';
      } else {
        blurScratch.ctx.drawImage(drawSource, 0, 0, bw, bh);
        applyPixelTintTransform(blurScratch.ctx, bw, bh, { blurRadius: Math.max(1, Math.round(scaledBlur)) });
      }
      drawSource = blurScratch.canvas;
      cssFilter = 'none';
    } else if (nativeFilterOk) {
      cssFilter = buildCssColorFilter(clip.color, trState.blurPx);
    }
  }

  let lCtx: CanvasRenderingContext2D;
  let layerCanvas: HTMLCanvasElement | null = null;
  if (needsScratchLayer) {
    const layer = getScratchCanvas('clip-layer', w, h);
    if (!layer) return;
    layerCanvas = layer.canvas;
    lCtx = layer.ctx;
  } else {
    lCtx = outCtx;
  }

  // Draw media with optional CSS filter + transition clip
  lCtx.save();
  if (!needsScratchLayer) {
    lCtx.globalAlpha = finalAlpha;
    lCtx.globalCompositeOperation = blendMode;
  }
  if (trState.wipeRect) {
    lCtx.beginPath();
    lCtx.rect(
      trState.wipeRect.x,
      trState.wipeRect.y,
      trState.wipeRect.w,
      trState.wipeRect.h
    );
    lCtx.clip();
  } else if (trState.irisRadius !== null) {
    lCtx.beginPath();
    lCtx.arc(w / 2, h / 2, Math.max(0, trState.irisRadius), 0, Math.PI * 2);
    lCtx.clip();
  } else if (trState.clipPath) {
    lCtx.beginPath();
    trState.clipPath(lCtx);
    lCtx.clip();
  }

  if (cssFilter !== 'none') lCtx.filter = cssFilter;
  lCtx.translate(cx, cy);
  lCtx.rotate(finalRotRad);
  lCtx.scale(
    clip.transform.flipH ? -finalScale : finalScale,
    clip.transform.flipV ? -finalScale : finalScale
  );
  lCtx.imageSmoothingEnabled = true;
  lCtx.drawImage(drawSource, -drawW / 2, -drawH / 2, drawW, drawH);
  lCtx.restore();

  // Exact cross-platform pixel color grading (Noir P&B, Sepia, Teal & Orange, exposure, contrast, etc.)
  let pixelColorApplied = false;
  if (hasPixelColor && layerCanvas) {
    pixelColorApplied = applyColorGradeToCanvas(lCtx, w, h, clip.color, vfxDensity < 0.7);
    if (!pixelColorApplied && nativeFilterOk) {
      // Tainted canvas fallback: re-draw with native CSS filter when available
      const fallbackFilter = buildCssColorFilter(clip.color, 0);
      if (fallbackFilter !== 'none') {
        lCtx.save();
        lCtx.clearRect(0, 0, w, h);
        lCtx.filter = fallbackFilter;
        lCtx.translate(cx, cy);
        lCtx.rotate(finalRotRad);
        lCtx.scale(
          clip.transform.flipH ? -finalScale : finalScale,
          clip.transform.flipV ? -finalScale : finalScale
        );
        lCtx.drawImage(drawSource, -drawW / 2, -drawH / 2, drawW, drawH);
        lCtx.restore();
      }
    }
  }

  // Vignette & film grain overlays (plus temperature/tint fallback only if pixel grading did not run)
  if (hasColorOverlay) {
    drawColorOverlays(lCtx, w, h, clip.color, time, pixelColorApplied);
  }

  // Transition flash / dip / film-burn overlays
  if (trState.overlayColor && trState.overlayAlpha > 0.01) {
    lCtx.save();
    lCtx.globalAlpha = clamp(trState.overlayAlpha, 0, 1);
    lCtx.fillStyle = trState.overlayColor;
    lCtx.fillRect(0, 0, w, h);
    lCtx.restore();
  }
  if (trState.filmBurnAmount > 0.01) {
    const fb = trState.filmBurnAmount;
    const grad = lCtx.createRadialGradient(
      w * (0.3 + fb * 0.4),
      h * 0.4,
      w * 0.05,
      w * 0.5,
      h * 0.5,
      Math.hypot(w, h) * 0.7
    );
    grad.addColorStop(0, `rgba(255, 240, 190, ${(fb * 0.95).toFixed(3)})`);
    grad.addColorStop(0.45, `rgba(255, 110, 20, ${(fb * 0.7).toFixed(3)})`);
    grad.addColorStop(1, 'rgba(180, 20, 0, 0)');
    lCtx.save();
    lCtx.globalCompositeOperation = 'screen';
    lCtx.fillStyle = grad;
    lCtx.fillRect(0, 0, w, h);
    lCtx.restore();
  }

  if (trState.lightLeakAmount > 0.01) {
    const k = trState.lightLeakAmount;
    const g = lCtx.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, `rgba(255, 170, 60, ${(0.95 * k).toFixed(3)})`);
    g.addColorStop(0.45, `rgba(255, 80, 120, ${(0.55 * k).toFixed(3)})`);
    g.addColorStop(1, 'rgba(255, 220, 160, 0)');
    lCtx.save();
    lCtx.globalCompositeOperation = 'screen';
    lCtx.fillStyle = g;
    lCtx.fillRect(0, 0, w, h);
    lCtx.restore();
  }

  if (!needsScratchLayer || !layerCanvas) {
    return;
  }

  // Real-time VFX pass
  if (hasPostVfx) {
    applyPostVfxToLayer(lCtx, layerCanvas, clip.vfx, time, trState.glitchAmount, vfxDensity);
  }

  // Real-time Mask pass (isolated to this clip's offscreen layer, evaluated at localTime)
  if (hasMask) {
    applyMaskToLayer(lCtx, layerCanvas, w, h, clip.mask, localTime, clip.duration);
  }

  // Composite onto master frame canvas
  outCtx.save();
  outCtx.globalAlpha = finalAlpha;
  outCtx.globalCompositeOperation = blendMode;
  outCtx.drawImage(layerCanvas, 0, 0);
  outCtx.restore();
}

/* -------------------------------------------------------------------------- */
/* Main Real-Time Frame Compositor                                            */
/* -------------------------------------------------------------------------- */

export function getTrackVisualOrder(track: TimelineTrack, index: number): number {
  const kindRank: Record<TimelineTrack['kind'], number> = {
    video: 0,
    overlay: 1000,
    subtitle: 2000,
    audio: -1000,
    voiceover: -1000,
  };
  return (kindRank[track.kind] ?? 0) + index;
}

export function getClipKindRank(kind: TimelineClip['kind']): number {
  switch (kind) {
    case 'video':
    case 'image':
      return 0;
    case 'shape':
      return 1;
    case 'drawing':
      return 2;
    case 'sticker':
    case 'icon':
      return 3;
    case 'text':
      return 4;
    case 'subtitle':
      return 5;
    case 'effect':
      return 6;
    default:
      return -1;
  }
}

/**
 * Effect (adjustment) layer: runs the clip's VFX over everything already composited.
 * Short automatic fade in/out so the effect never pops.
 */
function drawEffectLayer(
  ctx: CanvasRenderingContext2D,
  clip: TimelineClip,
  localTime: number,
  vfxDensity = 1
): void {
  if (!clip.vfx || clip.vfx.type === 'none') return;
  const fadeIn = Math.min(0.4, clip.duration / 4);
  const fadeOut = Math.min(0.4, clip.duration / 4);
  let k = clamp(clip.transform?.opacity ?? 1, 0, 1);
  if (fadeIn > 0 && localTime < fadeIn) k *= localTime / fadeIn;
  if (fadeOut > 0 && localTime > clip.duration - fadeOut) k *= Math.max(0, (clip.duration - localTime) / fadeOut);
  if (k <= 0.01) return;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.filter = 'none';
  applyPostVfxToLayer(
    ctx,
    ctx.canvas as HTMLCanvasElement,
    { ...clip.vfx, intensity: (clip.vfx.intensity || 0) * k },
    localTime,
    0,
    vfxDensity,
  );
  ctx.restore();
}

/** A frame the compositor would only copy from one video, so FFmpeg can produce it directly. */
export interface PlainFrame {
  /** The video seen at this instant, or null when only the background color shows. */
  clip: TimelineClip | null;
  /** Size of the picture once fitted and scaled, centered on the frame (crop or bars around it). */
  drawW: number;
  drawH: number;
}

/**
 * True when the clip, at `localTime`, is drawn as a plain fitted copy of its media: no transform
 * other than a centered zoom, no animation, keyframes, mask, key, VFX, color or transition.
 * Must stay in step with drawVisualMediaClip: anything that changes pixels there belongs here.
 */
export function isPlainVideoAt(clip: TimelineClip, localTime: number): boolean {
  if (clip.kind !== 'video' || clip.reversed || clip.frozen) return false;
  const tr = clip.transform;
  if (!tr || (tr.x || 0) !== 0 || (tr.y || 0) !== 0 || (tr.rotation || 0) !== 0) return false;
  if (tr.flipH || tr.flipV || (tr.opacity ?? 1) < 0.999) return false;
  if (tr.blendMode && tr.blendMode !== 'source-over') return false;
  if (clip.transformKeyframes?.length || hasMotion(clip.motion) || clip.panZoom?.enabled) return false;
  if (clip.mask && clip.mask.shape !== 'none') return false;
  if (clip.key?.enabled || clip.backdrop === 'blur') return false;
  if (clip.vfx && clip.vfx.type !== 'none' && (clip.vfx.intensity || 0) > 0) return false;
  const c = clip.color;
  if (c && (hasActiveColorGrade(c) || buildCssColorFilter(c, 0) !== 'none' || (c.vignette || 0) > 1 || (c.grain || 0) > 1)) {
    return false;
  }
  const inDur = Math.min(clip.transitionIn?.duration || 0, clip.duration * 0.5);
  const outDur = Math.min(clip.transitionOut?.duration || 0, clip.duration * 0.5);
  if (clip.transitionIn && clip.transitionIn.type !== 'none' && inDur > 0.01 && localTime < inDur) return false;
  if (clip.transitionOut && clip.transitionOut.type !== 'none' && outDur > 0.01 && clip.duration - localTime < outDur) {
    return false;
  }
  return true;
}

/**
 * What `renderFrame` would show at `time` when that is a single plain video (or nothing), else
 * null. `mediaSize` gives the decoded width and height of a clip's media.
 */
export function plainFrameAt(
  project: ProjectData,
  time: number,
  w: number,
  h: number,
  mediaSize: (clip: TimelineClip) => { w: number; h: number } | null,
): PlainFrame | null {
  const order = new Map<string, number>();
  const hidden = new Set<string>();
  project.tracks.forEach((track, idx) => {
    order.set(track.id, getTrackVisualOrder(track, idx));
    if (track.hidden) hidden.add(track.id);
  });
  const active = project.clips.filter(
    (clip) =>
      clip.kind !== 'audio' && clip.kind !== 'voiceover' && clip.kind !== 'sfx' &&
      time >= clip.start && time <= clip.start + clip.duration && !hidden.has(clip.trackId),
  ).map(effectiveClip);
  if (active.length === 0) return { clip: null, drawW: 0, drawH: 0 };
  active.sort((a, b) => {
    const oa = order.get(a.trackId) ?? 0;
    const ob = order.get(b.trackId) ?? 0;
    if (oa !== ob) return oa - ob;
    return getClipKindRank(a.kind) - getClipKindRank(b.kind);
  });
  // The last drawn clip is on top; anything below is hidden only when it covers the frame.
  const top = active[active.length - 1];
  if (!isPlainVideoAt(top, clamp(time - top.start, 0, top.duration))) return null;
  const size = mediaSize(top);
  if (!size || size.w < 2 || size.h < 2) return null;
  const srcRatio = size.w / size.h;
  const scale = Math.abs(top.transform.scale || 1);
  let drawW = srcRatio > w / h ? w : h * srcRatio;
  let drawH = srcRatio > w / h ? w / srcRatio : h;
  drawW *= scale;
  drawH *= scale;
  const covers = drawW >= w - 1 && drawH >= h - 1;
  if (!covers && active.length > 1) return null;
  return { clip: top, drawW: Math.round(drawW), drawH: Math.round(drawH) };
}

/**
 * Renders a complete multi-layer frame of the timeline project onto `ctx` at `time` (seconds).
 */
export function renderFrame(
  ctx: CanvasRenderingContext2D,
  project: ProjectData,
  time: number,
  mediaMap: MediaMap,
  options: RenderOptions = {}
): void {
  const w = ctx.canvas.width || project.width || 1280;
  const h = ctx.canvas.height || project.height || 720;
  const vfxDensity = previewVfxDensity(options.previewQuality);

  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.filter = 'none';

  // Background fill
  ctx.fillStyle = project.backgroundColor || '#09090b';
  ctx.fillRect(0, 0, w, h);

  // Build track lookup and sort order
  const trackMap = new Map<string, { track: TimelineTrack; order: number }>();
  project.tracks.forEach((track, idx) => {
    trackMap.set(track.id, { track, order: getTrackVisualOrder(track, idx) });
  });

  // Filter active visual clips at `time` (hidden effects left out)
  const activeClips = (options.candidateClips ?? project.clips).filter((clip) => {
    if (clip.kind === 'audio' || clip.kind === 'voiceover' || clip.kind === 'sfx') {
      return false;
    }
    if (time < clip.start || time > clip.start + clip.duration) {
      return false;
    }
    const trackMeta = trackMap.get(clip.trackId);
    if (trackMeta?.track.hidden) return false;
    if (
      options.skipOverlays &&
      clip.kind !== 'video' &&
      clip.kind !== 'image'
    ) {
      return false;
    }
    return true;
  }).map(effectiveClip);

  activeClips.sort((a, b) => {
    const oa = trackMap.get(a.trackId)?.order ?? 0;
    const ob = trackMap.get(b.trackId)?.order ?? 0;
    if (oa !== ob) return oa - ob;
    return getClipKindRank(a.kind) - getClipKindRank(b.kind);
  });

  for (const rawClip of activeClips) {
    const localTime = clamp(time - rawClip.start, 0, rawClip.duration);
    let clip = rawClip;
    if (rawClip.transformKeyframes?.length) {
      clip = { ...rawClip, transform: evaluateTransform(rawClip, localTime) };
    }
    if (rawClip.kind !== 'effect' && hasMotion(rawClip.motion)) {
      const m = evaluateMotion(rawClip.motion, localTime, rawClip.duration);
      if (m.alpha <= 0.002) continue;
      clip = {
        ...clip,
        transform: applyMotionToTransform(clip.transform, m, rawClip.kind === 'subtitle' && !rawClip.transformKeyframes?.length),
      };
    }

    if (clip.kind === 'video' || clip.kind === 'image') {
      const source = getMediaEntry(mediaMap, clip.id) ?? getMediaEntry(mediaMap, clip.assetId);
      if (source) drawVisualMediaClip(ctx, clip, source, time, localTime, w, h, vfxDensity);
      continue;
    }
    if (clip.kind === 'effect') {
      drawEffectLayer(ctx, clip, localTime, vfxDensity);
      continue;
    }

    const layer = clip.mask && clip.mask.shape !== 'none' ? getScratchCanvas('masked-overlay', w, h) : null;
    const overlayCtx = layer?.ctx ?? ctx;
    const blendMode = clip.transform.blendMode || 'source-over';
    if (layer && blendMode !== 'source-over') {
      clip = { ...clip, transform: { ...clip.transform, blendMode: 'source-over' } };
    }
    if (clip.kind === 'shape') {
      drawShapeOverlay(overlayCtx, clip, localTime, w, h, ctx.canvas);
    } else if (clip.kind === 'drawing') {
      drawFreehandLayer(overlayCtx, clip.strokes ?? [], w, h, clip.transform);
    } else if (clip.kind === 'sticker') {
      drawStickerOverlay(overlayCtx, clip, localTime, w, h);
    } else if (clip.kind === 'icon') {
      drawIconOverlay(overlayCtx, clip, localTime, w, h);
    } else if (clip.kind === 'text' || clip.kind === 'subtitle') {
      drawTextOverlay(overlayCtx, clip, localTime, w, h);
    }
    if (layer) {
      applyMaskToLayer(overlayCtx, layer.canvas, w, h, clip.mask, localTime, clip.duration);
      ctx.save();
      ctx.globalCompositeOperation = blendMode;
      ctx.drawImage(layer.canvas, 0, 0);
      ctx.restore();
    }
  }

  // Live in-progress freehand stroke preview
  if (options.activeStroke && options.activeStroke.points.length > 0) {
    renderStrokePath(ctx, options.activeStroke, w, h);
  }

  // Optional broadcast title/action safe area guides
  if (options.showSafeGuides) {
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
    ctx.lineWidth = Math.max(1, w / 960);
    ctx.setLineDash([6, 6]);
    ctx.strokeRect(w * 0.05, h * 0.05, w * 0.9, h * 0.9);
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
    ctx.strokeRect(w * 0.1, h * 0.1, w * 0.8, h * 0.8);
    // Center crosshair
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.moveTo(w / 2 - 14, h / 2);
    ctx.lineTo(w / 2 + 14, h / 2);
    ctx.moveTo(w / 2, h / 2 - 14);
    ctx.lineTo(w / 2, h / 2 + 14);
    ctx.stroke();
    ctx.restore();
  }

  ctx.restore();
}

/* -------------------------------------------------------------------------- */
/* Snapshot & Real-Time Browser/Android Canvas Video Exporter                 */
/* -------------------------------------------------------------------------- */

/**
 * Captures the current Canvas frame as a PNG (or JPEG/WebP) Data URL.
 */
export function captureCanvasSnapshot(
  canvas: HTMLCanvasElement,
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp' = 'image/png',
  quality = 0.95
): string {
  return canvas.toDataURL(mimeType, quality);
}

function pickBestVideoMimeType(preferredFormat?: 'webm' | 'mp4'): string {
  if (typeof MediaRecorder === 'undefined') return 'video/webm';
  const mp4Candidates = [
    'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
    'video/mp4;codecs=avc1,mp4a.40.2',
    'video/mp4',
  ];
  const webmCandidates = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm;codecs=vp9',
    'video/webm',
  ];
  const list =
    preferredFormat === 'mp4'
      ? [...mp4Candidates, ...webmCandidates]
      : [...webmCandidates, ...mp4Candidates];

  for (const mime of list) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return 'video/webm';
}

function getProjectDuration(project: ProjectData): number {
  let maxEnd = 0;
  for (const clip of project.clips) {
    const end = clip.start + clip.duration;
    if (end > maxEnd) maxEnd = end;
  }
  return Math.max(0.5, maxEnd);
}

async function seekVideoElement(
  video: HTMLVideoElement,
  targetTime: number
): Promise<void> {
  const safeTarget = clamp(
    targetTime,
    0,
    Number.isFinite(video.duration) && video.duration > 0 ? video.duration - 0.01 : targetTime
  );
  if (Math.abs(video.currentTime - safeTarget) < 0.018 && video.readyState >= 2) {
    return;
  }
  await new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      video.removeEventListener('seeked', finish);
      resolve();
    };
    video.addEventListener('seeked', finish, { once: true });
    try {
      video.currentTime = safeTarget;
    } catch {
      finish();
    }
    setTimeout(finish, 1500);
  });
}

/**
 * Exports the timeline project directly in the browser / Android WebView using an
 * offscreen Canvas, `captureStream(fps)`, mixed Web Audio clips, and `MediaRecorder`.
 */
export async function exportCanvasVideo(
  project: ProjectData,
  mediaMap: MediaMap,
  options: CanvasExportOptions = {},
  onProgress?: (info: ExportProgressInfo) => void,
  signal?: AbortSignal
): Promise<CanvasExportResult> {
  if (typeof document === 'undefined' || typeof MediaRecorder === 'undefined') {
    throw new Error('Canvas MediaRecorder export is unavailable in this environment.');
  }

  const width = options.width || project.width || 1280;
  const height = options.height || project.height || 720;
  const fps = clamp(options.fps || project.fps || 30, 12, 60);
  const startTime = Math.max(0, options.startTime ?? project.inPoint ?? 0);
  const endTime = Math.max(
    startTime + 0.2,
    options.endTime ?? project.outPoint ?? getProjectDuration(project)
  );
  const duration = endTime - startTime;
  const totalFrames = Math.max(1, Math.ceil(duration * fps));

  onProgress?.({
    progress: 0,
    currentFrame: 0,
    totalFrames,
    timeSeconds: startTime,
    stage: 'preparing',
  });

  const exportCanvas = document.createElement('canvas');
  exportCanvas.width = width;
  exportCanvas.height = height;
  const ctx = exportCanvas.getContext('2d');
  if (!ctx) {
    throw new Error('Failed to create 2D context for export canvas.');
  }

  // Manual frame pushing (captureStream(0) + requestFrame) keeps video and audio aligned even
  // when seeking/decoding is slower than real time (Android, large files).
  const manualFrames = typeof (globalThis as { CanvasCaptureMediaStreamTrack?: unknown })
    .CanvasCaptureMediaStreamTrack !== 'undefined';
  const videoStream = exportCanvas.captureStream(manualFrames ? 0 : fps);
  const captureTrack = videoStream.getVideoTracks()[0] as MediaStreamTrack & {
    requestFrame?: () => void;
  };
  const combinedTracks: MediaStreamTrack[] = [...videoStream.getVideoTracks()];

  // Mix all playable audio clips (audio, voiceover, sfx, and video clips with audio) into a Web Audio stream
  let audioCtx: AudioContext | null = null;
  const audioSources: AudioBufferSourceNode[] = [];
  const win = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  const AudioCtxCtor = win.AudioContext ?? win.webkitAudioContext;

  if (AudioCtxCtor) {
    try {
      audioCtx = new AudioCtxCtor();
      const mixDest = audioCtx.createMediaStreamDestination();
      const masterGain = audioCtx.createGain();
      masterGain.gain.value = 1;
      masterGain.connect(mixDest);

      const trackMap = new Map(project.tracks.map((t) => [t.id, t]));
      const hasSolo = project.tracks.some(
        (t) => (t.kind === 'audio' || t.kind === 'voiceover' || t.kind === 'video') && t.solo
      );
      const assetMap = new Map(project.assets.map((a) => [a.id, a]));
      const decodedCache = new Map<string, AudioBuffer>();

      const audioEligibleClips = project.clips.filter((c) => {
        if (c.start + c.duration <= startTime || c.start >= endTime) return false;
        if (c.audio.muted || (c.audio.volume ?? 1) <= 0.001) return false;
        const track = trackMap.get(c.trackId);
        if (!track || track.muted) return false;
        if (hasSolo && !track.solo) return false;
        const asset = c.assetId ? assetMap.get(c.assetId) : undefined;
        if (!asset?.src) return false;
        return (
          c.kind === 'audio' ||
          c.kind === 'voiceover' ||
          c.kind === 'sfx' ||
          (c.kind === 'video' && asset.hasAudio)
        );
      });

      const baseAudioStart = audioCtx.currentTime + 0.08;
      for (const clip of audioEligibleClips) {
        if (signal?.aborted) break;
        const asset = clip.assetId ? assetMap.get(clip.assetId) : undefined;
        if (!asset?.src) continue;
        let buffer = decodedCache.get(asset.src);
        if (!buffer) {
          try {
            const resp = await fetch(asset.src);
            const ab = await resp.arrayBuffer();
            buffer = await audioCtx.decodeAudioData(ab);
            decodedCache.set(asset.src, buffer);
          } catch {
            continue;
          }
        }

        const srcNode = audioCtx.createBufferSource();
        srcNode.buffer = buffer;
        srcNode.playbackRate.value = clamp(clip.speed || 1, 0.25, 4);

        const gainNode = audioCtx.createGain();
        const trackVol = trackMap.get(clip.trackId)?.volume ?? 1;
        const baseGain = clamp((clip.audio.volume ?? 1) * trackVol, 0, 2);

        const clipVisibleStart = Math.max(clip.start, startTime);
        const clipVisibleEnd = Math.min(clip.start + clip.duration, endTime);
        const playDelay = clipVisibleStart - startTime;
        const playDur = Math.max(0.02, clipVisibleEnd - clipVisibleStart);
        const trimOffset =
          (clip.trimStart || 0) + (clipVisibleStart - clip.start) * (clip.speed || 1);

        const startAt = baseAudioStart + playDelay;
        const endAt = startAt + playDur;
        const envStart = computeClipGainEnvelope(clip, clipVisibleStart - clip.start);
        gainNode.gain.setValueAtTime(baseGain * envStart, startAt);
        if (clip.audio.fadeIn > 0.02 && clipVisibleStart === clip.start) {
          gainNode.gain.setValueAtTime(0.001, startAt);
          gainNode.gain.linearRampToValueAtTime(
            baseGain,
            Math.min(endAt, startAt + clip.audio.fadeIn)
          );
        }
        if (clip.audio.fadeOut > 0.02 && clipVisibleEnd === clip.start + clip.duration) {
          gainNode.gain.setValueAtTime(
            baseGain,
            Math.max(startAt, endAt - clip.audio.fadeOut)
          );
          gainNode.gain.linearRampToValueAtTime(0.001, endAt);
        }

        const panner = audioCtx.createStereoPanner();
        panner.pan.value = clamp(clip.audio.pan || 0, -1, 1);

        srcNode.connect(gainNode);
        gainNode.connect(panner);
        panner.connect(masterGain);

        try {
          srcNode.start(startAt, Math.max(0, trimOffset), playDur * (clip.speed || 1));
          audioSources.push(srcNode);
        } catch {
          // ignore out-of-range offset
        }
      }

      if (audioSources.length > 0) {
        combinedTracks.push(...mixDest.stream.getAudioTracks());
      }
    } catch {
      // Proceed video-only if audio decode fails
    }
  }

  const combinedStream = new MediaStream(combinedTracks);
  const mimeType = pickBestVideoMimeType(options.format);
  const recorder = new MediaRecorder(combinedStream, {
    mimeType,
    videoBitsPerSecond: (options.videoBitrateKbps || 6000) * 1000,
    audioBitsPerSecond: (options.audioBitrateKbps || 192) * 1000,
  });

  const chunks: Blob[] = [];
  recorder.ondataavailable = (ev: BlobEvent) => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data);
  };

  const stopPromise = new Promise<Blob>((resolve, reject) => {
    recorder.onstop = () => resolve(new Blob(chunks, { type: mimeType }));
    recorder.onerror = () => reject(new Error('MediaRecorder error during canvas export.'));
  });

  recorder.start(250);
  const canPause = typeof recorder.pause === 'function' && typeof recorder.resume === 'function';

  const frameIntervalMs = 1000 / fps;
  const exportStartedAt = performance.now();

  try {
    for (let frame = 0; frame < totalFrames; frame++) {
      if (signal?.aborted) {
        throw new DOMException('Export cancelled by user.', 'AbortError');
      }

      const currentTime = startTime + frame / fps;
      const frameStartedAt = performance.now();

      // Freeze the recording clock (video + audio) while this frame is being prepared.
      if (frame > 0 && canPause) {
        try {
          recorder.pause();
        } catch {
          /* ignore */
        }
        await audioCtx?.suspend().catch(() => {});
      }

      // Synchronize active video elements to exact frame timestamp
      const activeVideos = project.clips.filter(
        (c) =>
          c.kind === 'video' &&
          currentTime >= c.start &&
          currentTime <= c.start + c.duration
      );
      if (options.prepareFrame) await options.prepareFrame(currentTime);
      else for (const vClip of activeVideos) {
        const media =
          getMediaEntry(mediaMap, vClip.id) ?? getMediaEntry(mediaMap, vClip.assetId);
        if (typeof HTMLVideoElement !== 'undefined' && media instanceof HTMLVideoElement) {
          const speed = clamp(vClip.speed || 1, 0.1, 16);
          const local = (currentTime - vClip.start) * speed;
          const mediaTime = vClip.frozen
            ? vClip.trimStart || 0
            : vClip.reversed
              ? Math.max(0, (vClip.trimStart || 0) + vClip.duration * speed - local)
              : (vClip.trimStart || 0) + local;
          await seekVideoElement(media, mediaTime);
        }
      }

      renderFrame(ctx, project, currentTime, mediaMap);

      if (frame > 0 && canPause) {
        await audioCtx?.resume().catch(() => {});
        try {
          recorder.resume();
        } catch {
          /* ignore */
        }
      }
      if (manualFrames && captureTrack?.requestFrame) captureTrack.requestFrame();

      onProgress?.({
        progress: clamp((frame + 1) / totalFrames, 0, 0.99),
        currentFrame: frame + 1,
        totalFrames,
        timeSeconds: currentTime,
        stage: 'rendering',
      });

      // Each frame occupies exactly one frame interval of recorded time.
      if (canPause) {
        await new Promise((r) => setTimeout(r, frameIntervalMs));
      } else {
        const targetElapsed = (frame + 1) * frameIntervalMs;
        const waitMs = targetElapsed - (performance.now() - exportStartedAt);
        await new Promise((r) => setTimeout(r, Math.max(0, Math.min(waitMs, frameIntervalMs))));
      }
      void frameStartedAt;
    }
  } finally {
    onProgress?.({
      progress: 0.99,
      currentFrame: totalFrames,
      totalFrames,
      timeSeconds: endTime,
      stage: 'finalizing',
    });

    for (const s of audioSources) {
      try {
        s.stop();
      } catch {
        // ignore
      }
    }
    if (recorder.state !== 'inactive') {
      recorder.stop();
    }
    videoStream.getTracks().forEach((t) => t.stop());
    if (audioCtx) {
      await audioCtx.close().catch(() => {});
    }
  }

  const blob = await stopPromise;
  const url = URL.createObjectURL(blob);

  onProgress?.({
    progress: 1,
    currentFrame: totalFrames,
    totalFrames,
    timeSeconds: endTime,
    stage: 'finalizing',
  });

  return {
    blob,
    url,
    mimeType: blob.type || mimeType,
    duration: Number(duration.toFixed(3)),
    sizeBytes: blob.size,
  };
}
