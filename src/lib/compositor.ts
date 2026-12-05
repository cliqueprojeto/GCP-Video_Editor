import type {
  ColorGrade,
  DrawingStroke,
  IconStyleConfig,
  MaskConfig,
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

export type MediaSource =
  | HTMLVideoElement
  | HTMLImageElement
  | HTMLCanvasElement
  | ImageBitmap;

export type MediaMap = Map<string, MediaSource> | Record<string, MediaSource>;

export interface RenderOptions {
  previewScale?: number;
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
  time: number
): void {
  // Warm / Cool temperature tint overlay
  const temp = clamp(color.temperature || 0, -100, 100);
  if (Math.abs(temp) > 1) {
    ctx.save();
    ctx.globalCompositeOperation = 'soft-light';
    ctx.globalAlpha = Math.abs(temp) / 210;
    ctx.fillStyle = temp > 0 ? '#ff9d3b' : '#3ba8ff';
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }

  // Green / Magenta tint overlay
  const tint = clamp(color.tint || 0, -100, 100);
  if (Math.abs(tint) > 1) {
    ctx.save();
    ctx.globalCompositeOperation = 'soft-light';
    ctx.globalAlpha = Math.abs(tint) / 240;
    ctx.fillStyle = tint > 0 ? '#ff4fd8' : '#39e58c';
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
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

function drawFilmGrain(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  intensity: number,
  time: number
): void {
  const frameSeed = Math.floor(time * 24);
  const count = Math.min(2400, Math.floor(450 + intensity * 1600));
  const dotSize = Math.max(1, Math.round(Math.min(w, h) / 420));
  ctx.save();
  for (let i = 0; i < count; i++) {
    const rx = hash2d(i * 1.13, frameSeed * 0.71);
    const ry = hash2d(i * 2.41, frameSeed * 1.37);
    const lum = hash2d(i * 3.7, frameSeed * 2.1) > 0.5 ? 255 : 0;
    const alpha = intensity * (0.08 + hash2d(i, frameSeed) * 0.16);
    ctx.fillStyle = `rgba(${lum},${lum},${lum},${alpha.toFixed(3)})`;
    ctx.fillRect(rx * w, ry * h, dotSize, dotSize);
  }
  ctx.restore();
}

/* -------------------------------------------------------------------------- */
/* Real-time Masks (10 shapes + scale, x/y, rotation, feather blur, invert)   */
/* -------------------------------------------------------------------------- */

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
  const cx = (clamp(mask.x, 0, 100) / 100) * w;
  const cy = (clamp(mask.y, 0, 100) / 100) * h;
  const scale = clamp(mask.scale || 100, 10, 200) / 100;
  const rotRad = ((mask.rotation || 0) * Math.PI) / 180;
  const baseR = (Math.min(w, h) * 0.36) * scale;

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
  w: number,
  h: number,
  mask: MaskConfig
): void {
  if (!mask || mask.shape === 'none') return;
  const maskScratch = getScratchCanvas('mask', w, h);
  if (!maskScratch) return;

  const { canvas: maskCanvas, ctx: mCtx } = maskScratch;
  const featherPx = (clamp(mask.feather || 0, 0, 100) / 100) * Math.min(w, h) * 0.08;
  if (featherPx > 0.5) {
    mCtx.filter = `blur(${featherPx.toFixed(1)}px)`;
  }

  mCtx.fillStyle = '#ffffff';
  traceMaskShape(mCtx, mask, w, h);
  mCtx.fill();

  layerCtx.save();
  layerCtx.globalCompositeOperation = mask.invert
    ? 'destination-out'
    : 'destination-in';
  layerCtx.drawImage(maskCanvas, 0, 0);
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
  extraGlitch = 0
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
      const copy = getScratchCanvas('vfx-copy', w, h);
      if (!copy) break;
      copy.ctx.drawImage(layerCanvas, 0, 0);
      const shift = Math.max(2, w * 0.012 * inten) * (0.85 + 0.15 * Math.sin(t * 6));

      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.22 * inten;
      ctx.drawImage(copy.canvas, shift, 0);
      ctx.drawImage(copy.canvas, -shift, 0);
      ctx.restore();

      ctx.save();
      ctx.globalCompositeOperation = 'color';
      const grad = ctx.createLinearGradient(0, 0, w, 0);
      grad.addColorStop(0, `rgba(255,40,90,${(0.18 * inten).toFixed(3)})`);
      grad.addColorStop(0.5, 'rgba(0,0,0,0)');
      grad.addColorStop(1, `rgba(0,220,255,${(0.18 * inten).toFixed(3)})`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
      break;
    }

    case 'vhs-retro': {
      // Scanlines + warm tape tint + tracking bar
      ctx.save();
      ctx.fillStyle = `rgba(0, 0, 0, ${(0.22 * inten).toFixed(3)})`;
      const step = Math.max(3, Math.round(h / 180));
      for (let y = 0; y < h; y += step * 2) {
        ctx.fillRect(0, y, w, step);
      }
      // Rolling VHS tracking line
      const barY = ((t * 0.22) % 1) * h;
      const barH = Math.max(6, h * 0.045);
      const grad = ctx.createLinearGradient(0, barY, 0, barY + barH);
      grad.addColorStop(0, 'rgba(255,255,255,0)');
      grad.addColorStop(0.5, `rgba(255,255,255,${(0.24 * inten).toFixed(3)})`);
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, barY, w, barH);
      ctx.restore();
      drawFilmGrain(ctx, w, h, inten * 0.65, t);
      break;
    }

    case 'film-grain': {
      drawFilmGrain(ctx, w, h, inten, t);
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
      grad.addColorStop(1, `rgba(0,0,0,${(inten * (0.45 + pulse * 0.45)).toFixed(3)})`);
      ctx.save();
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
      break;
    }

    case 'cinema-flicker': {
      const flick = hash2d(Math.floor(t * 24), 17.3);
      const darkAlpha = flick * 0.24 * inten;
      ctx.save();
      ctx.fillStyle = `rgba(0,0,0,${darkAlpha.toFixed(3)})`;
      ctx.fillRect(0, 0, w, h);
      // Vertical hairline film scratch
      if (flick > 0.72) {
        const sx = hash2d(Math.floor(t * 12), 91.1) * w;
        ctx.strokeStyle = `rgba(255,255,255,${(0.22 * inten).toFixed(3)})`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(sx, 0);
        ctx.lineTo(sx + (flick - 0.5) * 4, h);
        ctx.stroke();
      }
      ctx.restore();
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
      grad.addColorStop(0, 'rgba(255,255,230,0.08)');
      grad.addColorStop(0.55, 'rgba(0,0,0,0.12)');
      grad.addColorStop(1, `rgba(0,0,0,${(0.45 + inten * 0.45).toFixed(3)})`);
      ctx.save();
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
      break;
    }

    case 'neon-glow': {
      const copy = getScratchCanvas('vfx-copy', w, h);
      if (!copy) break;
      copy.ctx.filter = `blur(${(6 + inten * 18).toFixed(1)}px) saturate(2.1) brightness(1.15)`;
      copy.ctx.drawImage(layerCanvas, 0, 0);
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      ctx.globalAlpha = clamp(0.25 + inten * 0.55, 0, 0.85);
      ctx.drawImage(copy.canvas, 0, 0);
      ctx.restore();
      break;
    }

    case 'snow': {
      const count = Math.floor(35 + inten * 130);
      ctx.save();
      for (let i = 0; i < count; i++) {
        const seedX = hash2d(i, 1.7);
        const seedY = hash2d(i, 3.9);
        const radius = (1.2 + hash2d(i, 8.1) * 3.6) * (w / 1280);
        const fallSpeed = 0.08 + hash2d(i, 5.2) * 0.16;
        const px = ((seedX + Math.sin(t * 1.3 + i) * 0.03) % 1 + 1) % 1 * w;
        const py = ((seedY + t * fallSpeed) % 1) * h;
        const alpha = 0.35 + hash2d(i, 9.4) * 0.55;
        ctx.fillStyle = `rgba(255,255,255,${alpha.toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(px, py, Math.max(1, radius), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
      break;
    }

    case 'rain': {
      const count = Math.floor(45 + inten * 160);
      const dropLen = Math.max(10, h * 0.035);
      ctx.save();
      ctx.strokeStyle = `rgba(195, 225, 255, ${(0.25 + inten * 0.4).toFixed(2)})`;
      ctx.lineWidth = Math.max(1, w / 1000);
      ctx.beginPath();
      for (let i = 0; i < count; i++) {
        const sx = hash2d(i, 2.3);
        const sy = hash2d(i, 6.7);
        const speed = 0.7 + hash2d(i, 4.1) * 0.7;
        const x = ((sx + t * 0.12) % 1) * w;
        const y = ((sy + t * speed) % 1) * h;
        ctx.moveTo(x, y);
        ctx.lineTo(x - dropLen * 0.18, y + dropLen);
      }
      ctx.stroke();
      ctx.restore();
      break;
    }

    case 'bokeh': {
      const count = Math.floor(14 + inten * 32);
      const palette = [
        '255, 210, 140',
        '140, 215, 255',
        '255, 155, 210',
        '170, 255, 200',
        '255, 245, 200',
      ];
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      for (let i = 0; i < count; i++) {
        const bx = ((hash2d(i, 11.1) + Math.sin(t * 0.3 + i) * 0.04) % 1 + 1) % 1 * w;
        const by = ((hash2d(i, 22.3) + Math.cos(t * 0.25 + i) * 0.04) % 1 + 1) % 1 * h;
        const r = Math.min(w, h) * (0.02 + hash2d(i, 33.7) * 0.055);
        const pulse = 0.5 + 0.5 * Math.sin(t * 1.6 + i * 2.1);
        const color = palette[i % palette.length];
        const grad = ctx.createRadialGradient(bx, by, r * 0.1, bx, by, r);
        grad.addColorStop(0, `rgba(${color},${(0.24 * inten * pulse).toFixed(3)})`);
        grad.addColorStop(0.75, `rgba(${color},${(0.14 * inten * pulse).toFixed(3)})`);
        grad.addColorStop(1, `rgba(${color},0)`);
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(bx, by, r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
      break;
    }

    case 'halftone': {
      const spacing = Math.max(6, Math.round(14 - inten * 6));
      const dotR = spacing * (0.18 + inten * 0.22);
      ctx.save();
      ctx.fillStyle = `rgba(0, 0, 0, ${(0.22 + inten * 0.28).toFixed(2)})`;
      for (let y = 0; y < h; y += spacing) {
        const offsetX = (Math.floor(y / spacing) % 2) * (spacing / 2);
        for (let x = offsetX; x < w; x += spacing) {
          ctx.beginPath();
          ctx.arc(x, y, dotR, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
      break;
    }

    default:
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

function drawTextOverlay(
  ctx: CanvasRenderingContext2D,
  clip: TimelineClip,
  localTime: number,
  w: number,
  h: number
): void {
  const style: TextStyleConfig | undefined = clip.textStyle;
  if (!style || !style.text) return;

  const anim = evaluateElementAnimation(
    style.animationIn || 'none',
    style.animationOut || 'none',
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
    const chars = Math.max(1, Math.ceil(style.text.length * anim.typewriterRatio));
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
  for (const line of lines) {
    const mw = ctx.measureText(line).width + Math.max(0, line.length - 1) * (style.letterSpacing || 0);
    if (mw > maxMeasuredW) maxMeasuredW = mw;
  }

  const cx = w / 2 + ((clip.transform.x || 0) / 100) * (w / 2) + anim.offsetX + anim.glitchJitterX;
  const defaultY = clip.kind === 'subtitle' ? h * 0.84 : h * 0.5;
  const cy =
    (clip.transform.y === 0 && clip.kind === 'subtitle'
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

  ctx.lineJoin = 'round';
  ctx.lineWidth = (style.strokeWidth || 0) * scaleFactor * 2;
  ctx.strokeStyle = style.strokeColor || '#000000';

  lines.forEach((line, lineIdx) => {
    const y = -totalHeight / 2 + lineHeight * (lineIdx + 0.5);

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

      if ((style.strokeWidth || 0) > 0) {
        ctx.strokeText(line, x, y);
      }
      ctx.fillStyle = style.color || '#ffffff';
      ctx.fillText(line, x, y);
    }
  });

  ctx.restore();
}

/* -------------------------------------------------------------------------- */
/* Sticker / Emoji Renderer                                                   */
/* -------------------------------------------------------------------------- */

function drawStickerOverlay(
  ctx: CanvasRenderingContext2D,
  clip: TimelineClip,
  localTime: number,
  w: number,
  h: number
): void {
  const emoji = clip.stickerEmoji;
  if (!emoji) return;

  const anim = evaluateElementAnimation('pop', 'fade', localTime, clip.duration, w, h);
  const size = Math.min(w, h) * 0.17;
  const cx = w / 2 + ((clip.transform.x || 0) / 100) * (w / 2) + anim.offsetX;
  const cy = h / 2 + ((clip.transform.y || 0) / 100) * (h / 2) + anim.offsetY;

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate((((clip.transform.rotation || 0) + anim.rotationDeg) * Math.PI) / 180);
  const sc = (clip.transform.scale || 1) * anim.scale;
  ctx.scale(clip.transform.flipH ? -sc : sc, clip.transform.flipV ? -sc : sc);
  ctx.globalAlpha = clamp((clip.transform.opacity ?? 1) * anim.alpha, 0, 1);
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

  const anim = evaluateElementAnimation(
    icon.animation || 'pop',
    'fade',
    localTime,
    clip.duration,
    w,
    h
  );
  const scaleFactor = Math.min(w, h) / 720;
  const r = 56 * scaleFactor;
  const cx = w / 2 + ((clip.transform.x || 0) / 100) * (w / 2) + anim.offsetX;
  const cy = h / 2 + ((clip.transform.y || 0) / 100) * (h / 2) + anim.offsetY;

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate((((clip.transform.rotation || 0) + anim.rotationDeg) * Math.PI) / 180);
  const sc = (clip.transform.scale || 1) * anim.scale;
  ctx.scale(clip.transform.flipH ? -sc : sc, clip.transform.flipV ? -sc : sc);
  ctx.globalAlpha = clamp((clip.transform.opacity ?? 1) * anim.alpha, 0, 1);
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
/* Vector Shapes Renderer (10 shapes incl. blur-censor & animated progress)   */
/* -------------------------------------------------------------------------- */

function drawShapeOverlay(
  ctx: CanvasRenderingContext2D,
  clip: TimelineClip,
  localTime: number,
  w: number,
  h: number
): void {
  const shape: ShapeStyleConfig | undefined = clip.shapeStyle;
  if (!shape) return;

  const anim = evaluateElementAnimation(
    shape.animation || 'fade',
    'fade',
    localTime,
    clip.duration,
    w,
    h
  );
  const scaleFactor = Math.min(w, h) / 720;
  const sw = (clamp(shape.widthPct || 25, 2, 100) / 100) * w;
  const sh = (clamp(shape.heightPct || 15, 2, 100) / 100) * h;
  const cx = w / 2 + ((clip.transform.x || 0) / 100) * (w / 2) + anim.offsetX;
  const cy = h / 2 + ((clip.transform.y || 0) / 100) * (h / 2) + anim.offsetY;
  const sc = (clip.transform.scale || 1) * anim.scale;

  // Blur censor pixelates/blurs the exact background region directly on the output canvas
  if (shape.shape === 'blur-censor') {
    const bw = Math.max(8, Math.round(sw * sc));
    const bh = Math.max(8, Math.round(sh * sc));
    const bx = Math.round(cx - bw / 2);
    const by = Math.round(cy - bh / 2);
    const pixelFactor = Math.max(6, Math.round(Math.min(bw, bh) / 10));
    const tw = Math.max(4, Math.floor(bw / pixelFactor));
    const th = Math.max(4, Math.floor(bh / pixelFactor));
    const tiny = getScratchCanvas('censor-tiny', tw, th);
    if (tiny && ctx.canvas) {
      tiny.ctx.drawImage(ctx.canvas, bx, by, bw, bh, 0, 0, tw, th);
      ctx.save();
      ctx.globalAlpha = clamp((clip.transform.opacity ?? 1) * (shape.opacity ?? 1) * anim.alpha, 0, 1);
      traceRoundedRectPath(ctx, bx, by, bw, bh, 8 * scaleFactor);
      ctx.clip();
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(tiny.canvas, 0, 0, tw, th, bx, by, bw, bh);
      ctx.restore();
    }
    return;
  }

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate((((clip.transform.rotation || 0) + anim.rotationDeg) * Math.PI) / 180);
  ctx.scale(clip.transform.flipH ? -sc : sc, clip.transform.flipV ? -sc : sc);
  ctx.globalAlpha = clamp(
    (clip.transform.opacity ?? 1) * (shape.opacity ?? 1) * anim.alpha,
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

  switch (shape.shape) {
    case 'rect':
      if (hasFill) ctx.fillRect(-sw / 2, -sh / 2, sw, sh);
      if ((shape.strokeWidth || 0) > 0) ctx.strokeRect(-sw / 2, -sh / 2, sw, sh);
      break;

    case 'rounded-box':
      traceRoundedRectPath(ctx, -sw / 2, -sh / 2, sw, sh, Math.min(sw, sh) * 0.22);
      if (hasFill) ctx.fill();
      if ((shape.strokeWidth || 0) > 0) ctx.stroke();
      break;

    case 'circle':
      ctx.beginPath();
      ctx.ellipse(0, 0, sw / 2, sh / 2, 0, 0, Math.PI * 2);
      if (hasFill) ctx.fill();
      if ((shape.strokeWidth || 0) > 0) ctx.stroke();
      break;

    case 'star': {
      const rx = sw / 2;
      const ry = sh / 2;
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const mult = i % 2 === 0 ? 1 : 0.44;
        const a = (i * Math.PI) / 5 - Math.PI / 2;
        const px = Math.cos(a) * rx * mult;
        const py = Math.sin(a) * ry * mult;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      if (hasFill) ctx.fill();
      if ((shape.strokeWidth || 0) > 0) ctx.stroke();
      break;
    }

    case 'arrow': {
      const head = Math.min(sw * 0.35, sh * 0.7);
      ctx.beginPath();
      ctx.moveTo(-sw / 2, 0);
      ctx.lineTo(sw / 2 - head * 0.3, 0);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(sw / 2, 0);
      ctx.lineTo(sw / 2 - head, -head * 0.62);
      ctx.lineTo(sw / 2 - head, head * 0.62);
      ctx.closePath();
      ctx.fillStyle = shape.strokeColor || '#22d3ee';
      ctx.fill();
      break;
    }

    case 'curved-arrow': {
      const head = Math.min(sw * 0.28, sh * 0.55);
      ctx.beginPath();
      ctx.moveTo(-sw / 2, sh * 0.35);
      ctx.quadraticCurveTo(0, -sh * 0.65, sw / 2 - head * 0.25, sh * 0.15);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(sw / 2, sh * 0.25);
      ctx.lineTo(sw / 2 - head * 0.95, sh * 0.28 - head * 0.55);
      ctx.lineTo(sw / 2 - head * 0.3, sh * 0.25 - head * 0.95);
      ctx.closePath();
      ctx.fillStyle = shape.strokeColor || '#22d3ee';
      ctx.fill();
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
      if (hasFill) ctx.fill();
      if ((shape.strokeWidth || 0) > 0) ctx.stroke();
      break;
    }

    case 'highlight-frame': {
      const corner = Math.min(sw, sh) * 0.22;
      const x0 = -sw / 2;
      const y0 = -sh / 2;
      const x1 = sw / 2;
      const y1 = sh / 2;
      ctx.beginPath();
      // Top-left
      ctx.moveTo(x0, y0 + corner);
      ctx.lineTo(x0, y0);
      ctx.lineTo(x0 + corner, y0);
      // Top-right
      ctx.moveTo(x1 - corner, y0);
      ctx.lineTo(x1, y0);
      ctx.lineTo(x1, y0 + corner);
      // Bottom-right
      ctx.moveTo(x1, y1 - corner);
      ctx.lineTo(x1, y1);
      ctx.lineTo(x1 - corner, y1);
      // Bottom-left
      ctx.moveTo(x0 + corner, y1);
      ctx.lineTo(x0, y1);
      ctx.lineTo(x0, y1 - corner);
      ctx.stroke();
      break;
    }

    case 'progress-bar': {
      const progress = clip.duration > 0 ? clamp(localTime / clip.duration, 0, 1) : 0.5;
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
  opacity = 1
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
  ctx.globalAlpha = clamp(opacity, 0, 1);
  ctx.drawImage(scratch.canvas, 0, 0);
  ctx.restore();
}

/* -------------------------------------------------------------------------- */
/* Video / Image Visual Clip Layer Compositor                                 */
/* -------------------------------------------------------------------------- */

function drawVisualMediaClip(
  outCtx: CanvasRenderingContext2D,
  clip: TimelineClip,
  source: MediaSource,
  time: number,
  localTime: number,
  w: number,
  h: number
): void {
  if (!isMediaReady(source)) return;

  const layer = getScratchCanvas('clip-layer', w, h);
  if (!layer) return;
  const { canvas: layerCanvas, ctx: lCtx } = layer;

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

  const cx = w / 2 + ((clip.transform.x || 0) / 100) * (w / 2) + trState.offsetX + vfxMove.dx;
  const cy = h / 2 + ((clip.transform.y || 0) / 100) * (h / 2) + trState.offsetY + vfxMove.dy;
  const finalScale = (clip.transform.scale || 1) * trState.scale * vfxMove.scale;
  const finalRotRad =
    (((clip.transform.rotation || 0) + trState.rotationDeg + vfxMove.rotDeg) *
      Math.PI) /
    180;

  // Draw media with CSS color grade + blur transition filter
  lCtx.save();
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
  }

  lCtx.filter = buildCssColorFilter(clip.color, trState.blurPx);
  lCtx.translate(cx, cy);
  lCtx.rotate(finalRotRad);
  lCtx.scale(
    clip.transform.flipH ? -finalScale : finalScale,
    clip.transform.flipV ? -finalScale : finalScale
  );
  lCtx.drawImage(source, -drawW / 2, -drawH / 2, drawW, drawH);
  lCtx.restore();

  // Temperature, tint, vignette & film grain overlays
  drawColorOverlays(lCtx, w, h, clip.color, time);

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

  // Real-time VFX pass
  applyPostVfxToLayer(lCtx, layerCanvas, clip.vfx, time, trState.glitchAmount);

  // Real-time Mask pass (isolated to this clip's offscreen layer)
  if (clip.mask && clip.mask.shape !== 'none') {
    applyMaskToLayer(lCtx, w, h, clip.mask);
  }

  // Composite onto master frame canvas
  outCtx.save();
  outCtx.globalAlpha = clamp((clip.transform.opacity ?? 1) * trState.alpha, 0, 1);
  outCtx.globalCompositeOperation = clip.transform.blendMode || 'source-over';
  outCtx.drawImage(layerCanvas, 0, 0);
  outCtx.restore();
}

/* -------------------------------------------------------------------------- */
/* Main Real-Time Frame Compositor                                            */
/* -------------------------------------------------------------------------- */

function getTrackVisualOrder(track: TimelineTrack, index: number): number {
  const kindRank: Record<TimelineTrack['kind'], number> = {
    video: 0,
    overlay: 1000,
    subtitle: 2000,
    audio: -1000,
    voiceover: -1000,
  };
  return (kindRank[track.kind] ?? 0) + index;
}

function getClipKindRank(kind: TimelineClip['kind']): number {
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
    default:
      return -1;
  }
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

  // Filter active visual clips at `time`
  const activeClips = project.clips.filter((clip) => {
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
  });

  activeClips.sort((a, b) => {
    const oa = trackMap.get(a.trackId)?.order ?? 0;
    const ob = trackMap.get(b.trackId)?.order ?? 0;
    if (oa !== ob) return oa - ob;
    return getClipKindRank(a.kind) - getClipKindRank(b.kind);
  });

  for (const clip of activeClips) {
    const localTime = clamp(time - clip.start, 0, clip.duration);

    if (clip.kind === 'video' || clip.kind === 'image') {
      const source =
        getMediaEntry(mediaMap, clip.id) ?? getMediaEntry(mediaMap, clip.assetId);
      if (source) {
        drawVisualMediaClip(ctx, clip, source, time, localTime, w, h);
      }
    } else if (clip.kind === 'shape') {
      drawShapeOverlay(ctx, clip, localTime, w, h);
    } else if (clip.kind === 'drawing') {
      drawFreehandLayer(ctx, clip.strokes ?? [], w, h, clip.transform.opacity ?? 1);
    } else if (clip.kind === 'sticker') {
      drawStickerOverlay(ctx, clip, localTime, w, h);
    } else if (clip.kind === 'icon') {
      drawIconOverlay(ctx, clip, localTime, w, h);
    } else if (clip.kind === 'text' || clip.kind === 'subtitle') {
      drawTextOverlay(ctx, clip, localTime, w, h);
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
    setTimeout(finish, 180);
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

  const videoStream = exportCanvas.captureStream(fps);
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

  const frameIntervalMs = 1000 / fps;
  const exportStartedAt = performance.now();

  try {
    for (let frame = 0; frame < totalFrames; frame++) {
      if (signal?.aborted) {
        throw new DOMException('Export cancelled by user.', 'AbortError');
      }

      const currentTime = startTime + frame / fps;

      // Synchronize active video elements to exact frame timestamp
      const activeVideos = project.clips.filter(
        (c) =>
          c.kind === 'video' &&
          currentTime >= c.start &&
          currentTime <= c.start + c.duration
      );
      for (const vClip of activeVideos) {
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

      onProgress?.({
        progress: clamp((frame + 1) / totalFrames, 0, 0.99),
        currentFrame: frame + 1,
        totalFrames,
        timeSeconds: currentTime,
        stage: 'rendering',
      });

      // Pace recording smoothly against real-time clock so captureStream timestamps match audio
      const targetElapsed = (frame + 1) * frameIntervalMs;
      const waitMs = targetElapsed - (performance.now() - exportStartedAt);
      if (waitMs > 2) {
        await new Promise((r) => setTimeout(r, Math.min(waitMs, frameIntervalMs)));
      } else {
        await new Promise((r) => setTimeout(r, 0));
      }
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
