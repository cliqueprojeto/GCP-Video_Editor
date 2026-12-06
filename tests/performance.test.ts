import { describe, expect, it } from 'vitest';
import {
  previewChromaKeyWidth,
  previewMaxEdge,
  previewScale,
  previewVfxDensity,
} from '../src/lib/hardwareTuning';
import { drawPremiumVfx, PREMIUM_VFX_TYPES } from '../src/lib/vfxPremium';

function createMockCanvas2d(width: number, height: number) {
  let fillCalls = 0;
  let shadowBlurs = 0;
  const ctx: Record<string, unknown> = {
    canvas: { width, height },
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    filter: 'none',
    fillStyle: '#000',
    strokeStyle: '#fff',
    lineWidth: 1,
    lineJoin: 'miter',
    lineCap: 'butt',
    font: '12px sans-serif',
    textAlign: 'left',
    imageSmoothingEnabled: true,
    shadowColor: 'transparent',
    set shadowBlur(v: number) {
      if (v > 0) shadowBlurs += 1;
    },
    get shadowBlur() {
      return 0;
    },
    save() {},
    restore() {},
    setTransform() {},
    translate() {},
    rotate() {},
    scale() {},
    clearRect() {},
    fillRect() {
      fillCalls += 1;
    },
    strokeRect() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    quadraticCurveTo() {},
    bezierCurveTo() {},
    arc() {},
    ellipse() {},
    roundRect() {},
    clip() {},
    fill() {
      fillCalls += 1;
    },
    stroke() {},
    fillText() {},
    measureText: () => ({ width: 40 }),
    drawImage() {},
    createLinearGradient: () => ({ addColorStop() {} }),
    createRadialGradient: () => ({ addColorStop() {} }),
    createPattern: () => ({}),
    getImageData: (_x: number, _y: number, w: number, h: number) => ({
      data: new Uint8ClampedArray(w * h * 4),
      width: w,
      height: h,
    }),
    putImageData() {},
  };
  return {
    canvas: { width, height } as HTMLCanvasElement,
    ctx: ctx as unknown as CanvasRenderingContext2D,
    getFillCalls: () => fillCalls,
    getShadowBlurs: () => shadowBlurs,
  };
}

describe('GCP-Video Editor — Preview Performance & Light Rendering Engine', () => {
  it('enforces true 25% scale and 480px max edge in Ultra leve preview while keeping full fidelity for export', () => {
    expect(previewScale('quarter')).toBe(0.25);
    expect(previewMaxEdge('quarter')).toBe(480);
    expect(previewVfxDensity('quarter')).toBeLessThanOrEqual(0.45);
    expect(previewChromaKeyWidth('quarter')).toBeLessThanOrEqual(400);

    expect(previewScale('half')).toBe(0.5);
    expect(previewMaxEdge('half')).toBe(854);
    expect(previewVfxDensity('half')).toBeLessThan(1);

    expect(previewScale('full')).toBe(1);
    expect(previewMaxEdge('full')).toBe(1920);
    expect(previewVfxDensity(undefined)).toBe(1);
  });

  it('renders every premium VFX with ZERO expensive CPU shadowBlur calls', () => {
    const prevDoc = (globalThis as { document?: unknown }).document;
    (globalThis as { document?: unknown }).document = {
      createElement: () => {
        const m = createMockCanvas2d(64, 64);
        return {
          width: 64,
          height: 64,
          getContext: () => m.ctx,
        };
      },
    };
    try {
      for (const type of PREMIUM_VFX_TYPES) {
        const mock = createMockCanvas2d(480, 270);
        const ok = drawPremiumVfx(mock.ctx, mock.canvas, type, 0.9, 1.4, 0.42);
        expect(ok).toBe(true);
        expect(mock.getShadowBlurs()).toBe(0);
      }
    } finally {
      (globalThis as { document?: unknown }).document = prevDoc;
    }
  });

  it('batches heavy particle effects (snow-storm and fireworks) into a tiny number of fill calls', () => {
    const snow = createMockCanvas2d(480, 270);
    drawPremiumVfx(snow.ctx, snow.canvas, 'snow-storm', 1.0, 2.3, 0.42);
    // 1 tint rect + 3 depth buckets = 4 fill calls (down from 500+!)
    expect(snow.getFillCalls()).toBeLessThanOrEqual(6);

    const fw = createMockCanvas2d(480, 270);
    drawPremiumVfx(fw.ctx, fw.canvas, 'fireworks', 1.0, 1.5, 0.42);
    // Batched bursts: <= 16 fill calls (down from 368+!)
    expect(fw.getFillCalls()).toBeLessThanOrEqual(16);
  });
});
