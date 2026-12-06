/**
 * Premium procedural visual effects (fire, explosions, lightning, short circuit, hacker terminal…).
 *
 * Every effect is deterministic for a given time (no Math.random), so the preview, the detached
 * window and the exported video render exactly the same frames.
 */

export type PremiumVfxType =
  | 'fire'
  | 'embers'
  | 'smoke'
  | 'fog'
  | 'snow-storm'
  | 'bubbles'
  | 'falling-leaves'
  | 'explosion'
  | 'shockwave'
  | 'fireworks'
  | 'electric-sparks'
  | 'lightning'
  | 'energy-aura'
  | 'hacker-terminal'
  | 'matrix-rain'
  | 'hologram'
  | 'scanner'
  | 'night-vision'
  | 'thermal'
  | 'light-leak'
  | 'lens-flare'
  | 'god-rays'
  | 'sparkles'
  | 'disco-lights'
  | 'confetti'
  | 'hearts'
  | 'old-film';

export const PREMIUM_VFX_TYPES: PremiumVfxType[] = [
  'fire', 'embers', 'smoke', 'fog', 'snow-storm', 'bubbles', 'falling-leaves', 'explosion', 'shockwave',
  'fireworks', 'electric-sparks', 'lightning', 'energy-aura', 'hacker-terminal', 'matrix-rain', 'hologram',
  'scanner', 'night-vision', 'thermal', 'light-leak', 'lens-flare', 'god-rays', 'sparkles', 'disco-lights',
  'confetti', 'hearts', 'old-film',
];

const TAU = Math.PI * 2;

function rnd(i: number, s: number): number {
  const v = Math.sin(i * 127.1 + s * 311.7) * 43758.5453123;
  return v - Math.floor(v);
}
const frac = (v: number) => v - Math.floor(v);
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const easeOut = (p: number) => 1 - Math.pow(1 - clamp01(p), 3);

const scratch = new Map<string, { canvas: HTMLCanvasElement | OffscreenCanvas; ctx: CanvasRenderingContext2D }>();
function getScratch(key: string, w: number, h: number) {
  let s = scratch.get(key);
  if (!s) {
    const canvas =
      typeof document !== 'undefined' ? document.createElement('canvas') : (new OffscreenCanvas(w, h) as OffscreenCanvas);
    const ctx = canvas.getContext('2d') as CanvasRenderingContext2D | null;
    if (!ctx) return null;
    s = { canvas, ctx };
    scratch.set(key, s);
  }
  if (s.canvas.width !== w || s.canvas.height !== h) {
    s.canvas.width = w;
    s.canvas.height = h;
  } else {
    s.ctx.setTransform(1, 0, 0, 1, 0, 0);
    s.ctx.clearRect(0, 0, w, h);
  }
  s.ctx.filter = 'none';
  s.ctx.globalAlpha = 1;
  s.ctx.globalCompositeOperation = 'source-over';
  return s;
}

function copyLayer(layer: CanvasImageSource & { width: number; height: number }, key = 'pvfx-copy') {
  const c = getScratch(key, layer.width, layer.height);
  if (!c) return null;
  c.ctx.drawImage(layer, 0, 0);
  return c;
}

/* ---------------------------------------------------------------- fire family */

function drawFire(ctx: CanvasRenderingContext2D, w: number, h: number, k: number, t: number) {
  const u = Math.min(w, h);
  // Hot glow along the bottom edge
  const glow = ctx.createLinearGradient(0, h, 0, h * (1 - 0.45 * k));
  glow.addColorStop(0, `rgba(255,120,20,${(0.55 * k).toFixed(3)})`);
  glow.addColorStop(1, 'rgba(255,60,0,0)');
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.fillStyle = glow;
  ctx.fillRect(0, h * (1 - 0.45 * k), w, h * 0.45 * k);
  const count = Math.floor(70 + k * 170);
  for (let i = 0; i < count; i++) {
    const life = frac(t * (0.55 + rnd(i, 1) * 0.6) + rnd(i, 2));
    const baseX = rnd(i, 3) * w;
    const sway = Math.sin(t * 3 + i) * u * 0.02 * life;
    const x = baseX + sway + (rnd(i, 4) - 0.5) * u * 0.05 * life;
    const y = h + u * 0.04 - life * h * (0.22 + 0.5 * k) * (0.6 + rnd(i, 5) * 0.6);
    const r = u * (0.035 + rnd(i, 6) * 0.05) * (1 - life * 0.75) * (0.6 + k * 0.6);
    const a = (1 - life) * 0.55;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    const hot = life < 0.25;
    g.addColorStop(0, hot ? `rgba(255,250,210,${a})` : `rgba(255,200,80,${a})`);
    g.addColorStop(0.4, `rgba(255,${Math.round(150 - life * 110)},20,${a * 0.8})`);
    g.addColorStop(1, 'rgba(200,20,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, Math.max(1, r), 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

function drawEmbers(ctx: CanvasRenderingContext2D, w: number, h: number, k: number, t: number) {
  const u = Math.min(w, h);
  const count = Math.floor(30 + k * 120);
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < count; i++) {
    const life = frac(t * (0.12 + rnd(i, 1) * 0.2) + rnd(i, 2));
    const x = (rnd(i, 3) + Math.sin(t * 1.4 + i * 1.7) * 0.03) * w;
    const y = h * (1.05 - life * 1.15);
    const r = u * (0.002 + rnd(i, 4) * 0.005);
    const flick = 0.55 + 0.45 * Math.sin(t * 12 + i * 3.1);
    ctx.shadowColor = 'rgba(255,140,30,0.9)';
    ctx.shadowBlur = r * 6;
    ctx.fillStyle = `rgba(255,${Math.round(150 + rnd(i, 5) * 90)},60,${(flick * (1 - life) * 0.95).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(x, y, Math.max(0.8, r), 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

function drawSmoke(ctx: CanvasRenderingContext2D, w: number, h: number, k: number, t: number) {
  const u = Math.min(w, h);
  const count = Math.floor(10 + k * 26);
  ctx.save();
  for (let i = 0; i < count; i++) {
    const life = frac(t * (0.05 + rnd(i, 1) * 0.06) + rnd(i, 2));
    const x = (rnd(i, 3) + Math.sin(t * 0.4 + i) * 0.06 + life * 0.08) * w;
    const y = h * (1.15 - life * 1.3);
    const r = u * (0.12 + life * 0.35) * (0.7 + rnd(i, 4) * 0.6);
    const a = Math.sin(life * Math.PI) * 0.22 * k;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    const tone = Math.round(150 + rnd(i, 5) * 60);
    g.addColorStop(0, `rgba(${tone},${tone},${tone},${a.toFixed(3)})`);
    g.addColorStop(1, `rgba(${tone},${tone},${tone},0)`);
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  ctx.restore();
}

function drawFog(ctx: CanvasRenderingContext2D, w: number, h: number, k: number, t: number) {
  ctx.save();
  ctx.fillStyle = `rgba(210,220,230,${(0.12 * k).toFixed(3)})`;
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 9; i++) {
    const x = frac(rnd(i, 1) + t * (0.01 + rnd(i, 2) * 0.02)) * w * 1.6 - w * 0.3;
    const y = h * (0.35 + rnd(i, 3) * 0.6);
    const rx = w * (0.35 + rnd(i, 4) * 0.3);
    const ry = h * (0.1 + rnd(i, 5) * 0.1);
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(1, ry / rx);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
    g.addColorStop(0, `rgba(230,236,242,${(0.32 * k).toFixed(3)})`);
    g.addColorStop(1, 'rgba(230,236,242,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, TAU);
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

function drawSnowStorm(ctx: CanvasRenderingContext2D, w: number, h: number, k: number, t: number) {
  const u = Math.min(w, h);
  const count = Math.floor(120 + k * 380);
  ctx.save();
  ctx.fillStyle = `rgba(225,235,250,${(0.1 * k).toFixed(3)})`;
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < count; i++) {
    const depth = 0.4 + rnd(i, 1) * 0.6;
    const x = frac(rnd(i, 2) + t * 0.18 * depth + Math.sin(t * 2 + i) * 0.01) * w;
    const y = frac(rnd(i, 3) + t * 0.32 * depth) * h;
    const r = u * 0.003 * depth * (1 + rnd(i, 4) * 1.5);
    ctx.fillStyle = `rgba(255,255,255,${(0.45 + depth * 0.5).toFixed(2)})`;
    ctx.beginPath();
    ctx.ellipse(x, y, Math.max(0.8, r * 1.6), Math.max(0.8, r), 0.5, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

function drawBubbles(ctx: CanvasRenderingContext2D, w: number, h: number, k: number, t: number) {
  const u = Math.min(w, h);
  const count = Math.floor(12 + k * 40);
  ctx.save();
  for (let i = 0; i < count; i++) {
    const life = frac(t * (0.06 + rnd(i, 1) * 0.08) + rnd(i, 2));
    const r = u * (0.012 + rnd(i, 3) * 0.035);
    const x = (rnd(i, 4) + Math.sin(t * 1.2 + i) * 0.02) * w;
    const y = h + r - life * (h + r * 2);
    ctx.strokeStyle = `rgba(220,245,255,${(0.55 * k + 0.2).toFixed(2)})`;
    ctx.lineWidth = Math.max(1, r * 0.08);
    ctx.fillStyle = 'rgba(180,230,255,0.08)';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    ctx.beginPath();
    ctx.arc(x - r * 0.35, y - r * 0.35, r * 0.18, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

function drawLeaves(ctx: CanvasRenderingContext2D, w: number, h: number, k: number, t: number) {
  const u = Math.min(w, h);
  const colors = ['#e2711d', '#c1121f', '#f4a261', '#bc6c25', '#e9c46a'];
  const count = Math.floor(12 + k * 36);
  ctx.save();
  for (let i = 0; i < count; i++) {
    const life = frac(t * (0.07 + rnd(i, 1) * 0.08) + rnd(i, 2));
    const x = (rnd(i, 3) + Math.sin(t * 1.1 + i * 2) * 0.06) * w;
    const y = life * (h * 1.1) - h * 0.05;
    const s = u * (0.012 + rnd(i, 4) * 0.018);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(t * (1 + rnd(i, 5) * 2) + i);
    ctx.scale(1, 0.55 + 0.45 * Math.sin(t * 3 + i));
    ctx.fillStyle = colors[i % colors.length];
    ctx.beginPath();
    ctx.ellipse(0, 0, s * 1.8, s, 0, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = 'rgba(60,30,10,0.5)';
    ctx.lineWidth = Math.max(0.6, s * 0.12);
    ctx.beginPath();
    ctx.moveTo(-s * 1.8, 0);
    ctx.lineTo(s * 1.8, 0);
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
}

/* ---------------------------------------------------------------- explosive */

function drawExplosion(
  ctx: CanvasRenderingContext2D,
  layer: HTMLCanvasElement,
  w: number,
  h: number,
  k: number,
  t: number,
) {
  const u = Math.min(w, h);
  const period = 2.6;
  const cycle = Math.floor(t / period);
  const p = frac(t / period);
  const cx = w * (0.3 + rnd(cycle, 1) * 0.4);
  const cy = h * (0.4 + rnd(cycle, 2) * 0.25);
  // Camera shake during the blast
  if (p < 0.35) {
    const copy = copyLayer(layer);
    if (copy) {
      const amp = u * 0.025 * k * (1 - p / 0.35);
      ctx.save();
      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(copy.canvas, Math.sin(t * 90) * amp, Math.cos(t * 70) * amp);
      ctx.restore();
    }
  }
  ctx.save();
  // Flash
  if (p < 0.08) {
    ctx.fillStyle = `rgba(255,240,210,${((1 - p / 0.08) * 0.85 * k).toFixed(3)})`;
    ctx.fillRect(0, 0, w, h);
  }
  // Smoke ring
  if (p > 0.12) {
    const sp = (p - 0.12) / 0.88;
    for (let i = 0; i < 14; i++) {
      const ang = (i / 14) * TAU + rnd(cycle, i);
      const d = u * (0.12 + sp * 0.32 * k);
      const x = cx + Math.cos(ang) * d * (0.6 + rnd(i, cycle) * 0.5);
      const y = cy + Math.sin(ang) * d * 0.7 - sp * u * 0.12;
      const r = u * (0.08 + sp * 0.12);
      const a = (1 - sp) * 0.45 * k;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `rgba(70,60,55,${a.toFixed(3)})`);
      g.addColorStop(1, 'rgba(40,35,30,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
  }
  // Fireball
  if (p < 0.6) {
    const fp = p / 0.6;
    const R = u * (0.08 + easeOut(fp) * 0.3) * (0.6 + k * 0.6);
    const a = 1 - fp;
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 9; i++) {
      const ang = rnd(cycle, i + 10) * TAU;
      const d = R * 0.45 * rnd(i, cycle + 3);
      const x = cx + Math.cos(ang) * d;
      const y = cy + Math.sin(ang) * d - fp * u * 0.05;
      const r = R * (0.55 + rnd(i, cycle + 4) * 0.5);
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `rgba(255,255,230,${(a * 0.9).toFixed(3)})`);
      g.addColorStop(0.25, `rgba(255,210,90,${(a * 0.8).toFixed(3)})`);
      g.addColorStop(0.6, `rgba(255,100,20,${(a * 0.55).toFixed(3)})`);
      g.addColorStop(1, 'rgba(160,20,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, TAU);
      ctx.fill();
    }
  }
  // Debris sparks with gravity
  const n = Math.floor(30 + k * 60);
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < n; i++) {
    const ang = rnd(i, cycle + 7) * TAU;
    const speed = u * (0.4 + rnd(i, cycle + 8) * 0.9);
    const tt = p * period * 0.6;
    const x = cx + Math.cos(ang) * speed * tt;
    const y = cy + Math.sin(ang) * speed * tt + 0.5 * u * 1.4 * tt * tt;
    const a = clamp01(1 - p * 1.4);
    if (a <= 0) continue;
    ctx.fillStyle = `rgba(255,${Math.round(170 + rnd(i, 3) * 80)},80,${a.toFixed(3)})`;
    ctx.fillRect(x, y, Math.max(1, u * 0.004), Math.max(1, u * 0.004));
  }
  ctx.restore();
}

function drawShockwave(
  ctx: CanvasRenderingContext2D,
  layer: HTMLCanvasElement,
  w: number,
  h: number,
  k: number,
  t: number,
) {
  const period = 1.8;
  const p = frac(t / period);
  const cx = w / 2;
  const cy = h / 2;
  const R = Math.hypot(w, h) * 0.6 * easeOut(p);
  const band = Math.min(w, h) * 0.07;
  const copy = copyLayer(layer);
  ctx.save();
  if (copy && R > 2) {
    // Refraction: the ring area shows the picture slightly magnified.
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, R + band, 0, TAU);
    ctx.arc(cx, cy, Math.max(0, R - band), 0, TAU, true);
    ctx.clip();
    const s = 1 + 0.06 * k * (1 - p);
    ctx.translate(cx, cy);
    ctx.scale(s, s);
    ctx.drawImage(copy.canvas, -cx, -cy);
    ctx.restore();
  }
  ctx.strokeStyle = `rgba(255,255,255,${((1 - p) * 0.55 * k).toFixed(3)})`;
  ctx.lineWidth = Math.max(1, band * 0.25);
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, TAU);
  ctx.stroke();
  ctx.restore();
}

function drawFireworks(ctx: CanvasRenderingContext2D, w: number, h: number, k: number, t: number) {
  const u = Math.min(w, h);
  const palette = ['255,80,80', '255,210,80', '120,220,255', '190,120,255', '120,255,160', '255,140,220'];
  const rockets = Math.floor(3 + k * 5);
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let j = 0; j < rockets; j++) {
    const period = 2.2 + rnd(j, 1) * 1.4;
    const local = t + rnd(j, 2) * period;
    const cycle = Math.floor(local / period);
    const p = frac(local / period);
    const bx = w * (0.15 + rnd(j, cycle + 3) * 0.7);
    const by = h * (0.18 + rnd(j, cycle + 4) * 0.3);
    const color = palette[(j + cycle) % palette.length];
    if (p < 0.3) {
      const lp = p / 0.3;
      const y = h - (h - by) * easeOut(lp);
      ctx.strokeStyle = `rgba(255,220,180,${(0.8 * (1 - lp * 0.5)).toFixed(2)})`;
      ctx.lineWidth = Math.max(1, u * 0.003);
      ctx.beginPath();
      ctx.moveTo(bx, y);
      ctx.lineTo(bx, y + u * 0.06);
      ctx.stroke();
    } else {
      const bp = (p - 0.3) / 0.7;
      const n = 46;
      const a = clamp01(1 - bp);
      for (let i = 0; i < n; i++) {
        const ang = (i / n) * TAU + rnd(i, cycle) * 0.1;
        const d = u * 0.22 * easeOut(bp) * (0.8 + rnd(i, j) * 0.3);
        const x = bx + Math.cos(ang) * d;
        const y = by + Math.sin(ang) * d + u * 0.08 * bp * bp;
        ctx.fillStyle = `rgba(${color},${a.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(x, y, Math.max(0.8, u * 0.004 * (1 - bp * 0.5)), 0, TAU);
        ctx.fill();
      }
      if (bp < 0.15) {
        const g = ctx.createRadialGradient(bx, by, 0, bx, by, u * 0.2);
        g.addColorStop(0, `rgba(${color},${(0.35 * (1 - bp / 0.15)).toFixed(3)})`);
        g.addColorStop(1, `rgba(${color},0)`);
        ctx.fillStyle = g;
        ctx.fillRect(bx - u * 0.2, by - u * 0.2, u * 0.4, u * 0.4);
      }
    }
  }
  ctx.restore();
}

function jaggedPath(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  seed: number,
  depth: number,
  rough: number,
): Array<[number, number]> {
  let pts: Array<[number, number]> = [
    [x1, y1],
    [x2, y2],
  ];
  for (let d = 0; d < depth; d++) {
    const next: Array<[number, number]> = [pts[0]];
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, ay] = pts[i];
      const [bx, by] = pts[i + 1];
      const len = Math.hypot(bx - ax, by - ay);
      const nx = -(by - ay) / (len || 1);
      const ny = (bx - ax) / (len || 1);
      const off = (rnd(seed + i, d + 1) - 0.5) * len * rough;
      next.push([(ax + bx) / 2 + nx * off, (ay + by) / 2 + ny * off], [bx, by]);
    }
    pts = next;
  }
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (const [x, y] of pts.slice(1)) ctx.lineTo(x, y);
  return pts;
}

function drawLightning(ctx: CanvasRenderingContext2D, w: number, h: number, k: number, t: number) {
  const u = Math.min(w, h);
  const period = 1.6;
  const cycle = Math.floor(t / period);
  const p = frac(t / period);
  ctx.save();
  // Storm tint
  ctx.fillStyle = `rgba(10,20,45,${(0.25 * k).toFixed(3)})`;
  ctx.fillRect(0, 0, w, h);
  const strike = p < 0.22 && (p < 0.06 || (p > 0.1 && p < 0.16));
  if (strike) {
    ctx.fillStyle = `rgba(200,220,255,${(0.35 * k).toFixed(3)})`;
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'lighter';
    const x1 = w * (0.2 + rnd(cycle, 1) * 0.6);
    const x2 = x1 + (rnd(cycle, 2) - 0.5) * w * 0.3;
    const y2 = h * (0.65 + rnd(cycle, 3) * 0.35);
    ctx.strokeStyle = 'rgba(190,220,255,0.95)';
    ctx.shadowColor = 'rgba(120,170,255,1)';
    ctx.shadowBlur = u * 0.04;
    ctx.lineWidth = Math.max(1.5, u * 0.006);
    ctx.lineJoin = 'round';
    ctx.beginPath();
    const pts = jaggedPath(ctx, x1, -5, x2, y2, cycle * 13, 6, 0.55);
    ctx.stroke();
    // Branches
    ctx.lineWidth = Math.max(1, u * 0.0025);
    for (let b = 0; b < 3; b++) {
      const [sx, sy] = pts[Math.floor(pts.length * (0.25 + rnd(cycle, b + 5) * 0.5))];
      ctx.beginPath();
      jaggedPath(ctx, sx, sy, sx + (rnd(cycle, b + 9) - 0.5) * w * 0.25, sy + h * 0.2, cycle * 7 + b, 4, 0.6);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function drawElectricSparks(ctx: CanvasRenderingContext2D, w: number, h: number, k: number, t: number) {
  const u = Math.min(w, h);
  const frame = Math.floor(t * 18);
  ctx.save();
  // Power flicker
  if (rnd(frame, 1) > 0.78) {
    ctx.fillStyle = `rgba(0,0,0,${(0.35 * k).toFixed(3)})`;
    ctx.fillRect(0, 0, w, h);
  }
  ctx.globalCompositeOperation = 'lighter';
  const sources = Math.floor(1 + k * 3);
  for (let s = 0; s < sources; s++) {
    const sx = w * (0.15 + rnd(s, 2) * 0.7);
    const sy = h * (0.2 + rnd(s, 3) * 0.55);
    const active = rnd(frame + s * 7, 4) > 0.35;
    if (!active) continue;
    // Arcs
    ctx.strokeStyle = 'rgba(180,220,255,0.95)';
    ctx.shadowColor = 'rgba(90,160,255,1)';
    ctx.shadowBlur = u * 0.03;
    ctx.lineWidth = Math.max(1, u * 0.0035);
    for (let a = 0; a < 3; a++) {
      const ang = rnd(frame, s * 10 + a) * TAU;
      const len = u * (0.05 + rnd(frame, s * 20 + a) * 0.12);
      ctx.beginPath();
      jaggedPath(ctx, sx, sy, sx + Math.cos(ang) * len, sy + Math.sin(ang) * len, frame * 3 + a + s, 4, 0.8);
      ctx.stroke();
    }
    ctx.shadowBlur = 0;
    // Core glow
    const g = ctx.createRadialGradient(sx, sy, 0, sx, sy, u * 0.08);
    g.addColorStop(0, 'rgba(255,255,255,0.9)');
    g.addColorStop(0.3, 'rgba(140,190,255,0.5)');
    g.addColorStop(1, 'rgba(60,120,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(sx - u * 0.08, sy - u * 0.08, u * 0.16, u * 0.16);
    // Falling sparks
    for (let i = 0; i < 18; i++) {
      const life = frac(t * 1.6 + rnd(i, s + 30));
      const ang = -Math.PI / 2 + (rnd(i, s + 31) - 0.5) * 2.4;
      const v = u * (0.3 + rnd(i, s + 32) * 0.5);
      const x = sx + Math.cos(ang) * v * life;
      const y = sy + Math.sin(ang) * v * life + u * 1.2 * life * life;
      ctx.fillStyle = `rgba(255,${Math.round(200 + rnd(i, 5) * 55)},140,${(1 - life).toFixed(3)})`;
      ctx.fillRect(x, y, Math.max(1, u * 0.004), Math.max(1, u * 0.004));
    }
  }
  ctx.restore();
}

function drawEnergyAura(
  ctx: CanvasRenderingContext2D,
  layer: HTMLCanvasElement,
  w: number,
  h: number,
  k: number,
  t: number,
) {
  const copy = getScratch('pvfx-aura', w, h);
  if (!copy) return;
  const pulse = 0.6 + 0.4 * Math.sin(t * 5);
  copy.ctx.filter = `blur(${Math.round(8 + 20 * k * pulse)}px) saturate(3) hue-rotate(${Math.round(t * 40) % 360}deg)`;
  copy.ctx.drawImage(layer, 0, 0);
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  ctx.globalAlpha = 0.35 + 0.45 * k * pulse;
  ctx.drawImage(copy.canvas, 0, 0);
  ctx.restore();
}

/* ---------------------------------------------------------------- tech */

const TERMINAL_LINES = [
  '$ ssh root@10.0.13.37 -p 2222',
  'Connecting… handshake OK',
  '$ sudo ./bypass --firewall --stealth',
  '[####------] decrypting keys 41%',
  '[#########-] decrypting keys 93%',
  '> nmap -sV 192.168.0.0/24',
  '  22/tcp open  ssh   OpenSSH 9.6',
  '  443/tcp open https nginx',
  '$ inject payload.bin --target core',
  'Uploading 4.2 MB … done',
  '>> ACCESS GRANTED <<',
  '$ tail -f /var/log/mainframe.log',
  '0x7f3a 0x00ff 0xdead 0xbeef 0xc0de',
  'Trace route masked through 7 proxies',
];

function drawHackerTerminal(ctx: CanvasRenderingContext2D, w: number, h: number, k: number, t: number) {
  const u = Math.min(w, h);
  const pw = w * (0.42 + 0.14 * k);
  const ph = h * (0.5 + 0.12 * k);
  const px = w * 0.04;
  const py = h - ph - h * 0.06;
  const fs = Math.max(8, Math.round(u * 0.026));
  ctx.save();
  ctx.fillStyle = 'rgba(2,10,6,0.82)';
  ctx.strokeStyle = 'rgba(57,255,120,0.55)';
  ctx.lineWidth = Math.max(1, u * 0.002);
  ctx.beginPath();
  ctx.roundRect(px, py, pw, ph, u * 0.012);
  ctx.fill();
  ctx.stroke();
  // Title bar
  ctx.fillStyle = 'rgba(57,255,120,0.15)';
  ctx.fillRect(px, py, pw, fs * 1.6);
  ['#ff5f56', '#ffbd2e', '#27c93f'].forEach((c, i) => {
    ctx.fillStyle = c;
    ctx.beginPath();
    ctx.arc(px + fs * (0.9 + i * 0.9), py + fs * 0.8, fs * 0.28, 0, TAU);
    ctx.fill();
  });
  ctx.fillStyle = 'rgba(57,255,120,0.9)';
  ctx.font = `600 ${Math.round(fs * 0.8)}px "JetBrains Mono","Fira Code",monospace`;
  ctx.fillText('root@gcp-mainframe: ~', px + fs * 3.5, py + fs * 1.1);
  // Typed lines
  ctx.font = `${fs}px "JetBrains Mono","Fira Code","Courier New",monospace`;
  ctx.shadowColor = 'rgba(57,255,120,0.8)';
  ctx.shadowBlur = fs * 0.5;
  const lineH = fs * 1.35;
  const maxLines = Math.max(3, Math.floor((ph - fs * 2.2) / lineH));
  const cps = 26; // characters per second
  let budget = Math.floor(t * cps);
  const typed: string[] = [];
  let idx = 0;
  while (budget > 0 && idx < 400) {
    const line = TERMINAL_LINES[idx % TERMINAL_LINES.length];
    if (budget >= line.length) {
      typed.push(line);
      budget -= line.length + 6; // short pause after each line
    } else {
      typed.push(line.slice(0, budget));
      budget = 0;
    }
    idx++;
  }
  const visible = typed.slice(-maxLines);
  visible.forEach((line, i) => {
    const granted = line.includes('GRANTED');
    ctx.fillStyle = granted ? 'rgba(255,255,255,0.95)' : 'rgba(80,255,140,0.92)';
    ctx.fillText(line, px + fs * 0.7, py + fs * 2.6 + i * lineH, pw - fs * 1.4);
  });
  // Cursor
  if (Math.floor(t * 2.5) % 2 === 0) {
    const last = visible[visible.length - 1] ?? '';
    const cx = px + fs * 0.7 + ctx.measureText(last).width + 2;
    const cy = py + fs * 2.6 + (visible.length - 1) * lineH - fs * 0.85;
    ctx.fillStyle = 'rgba(80,255,140,0.95)';
    ctx.fillRect(Math.min(cx, px + pw - fs), cy, fs * 0.55, fs);
  }
  ctx.shadowBlur = 0;
  // Scanlines on the terminal
  ctx.fillStyle = 'rgba(0,0,0,0.18)';
  for (let y = py; y < py + ph; y += 3) ctx.fillRect(px, y, pw, 1);
  ctx.restore();
}

const MATRIX_GLYPHS = 'アイウエオカキクケコサシスセソタチツテトナニヌネノ0123456789ABCDEF';

function drawMatrixRain(ctx: CanvasRenderingContext2D, w: number, h: number, k: number, t: number) {
  const fs = Math.max(8, Math.round(Math.min(w, h) * 0.03));
  const cols = Math.ceil(w / fs);
  ctx.save();
  ctx.fillStyle = `rgba(0,12,4,${(0.35 + 0.35 * k).toFixed(3)})`;
  ctx.fillRect(0, 0, w, h);
  ctx.font = `${fs}px "JetBrains Mono",monospace`;
  ctx.textAlign = 'center';
  const rows = Math.ceil(h / fs) + 1;
  for (let c = 0; c < cols; c++) {
    if (rnd(c, 1) > 0.45 + 0.5 * k) continue;
    const speed = 6 + rnd(c, 2) * 12;
    const len = Math.floor(8 + rnd(c, 3) * 18);
    const head = Math.floor(frac(t * speed / rows + rnd(c, 4)) * (rows + len));
    for (let j = 0; j < len; j++) {
      const row = head - j;
      if (row < 0 || row > rows) continue;
      const glyph = MATRIX_GLYPHS[Math.floor(rnd(c * 31 + row, Math.floor(t * 8 + j)) * MATRIX_GLYPHS.length)];
      const a = j === 0 ? 1 : (1 - j / len) * 0.85;
      ctx.fillStyle = j === 0 ? `rgba(220,255,230,${a})` : `rgba(40,255,110,${a.toFixed(3)})`;
      ctx.fillText(glyph, c * fs + fs / 2, row * fs);
    }
  }
  ctx.restore();
}

function drawHologram(
  ctx: CanvasRenderingContext2D,
  layer: HTMLCanvasElement,
  w: number,
  h: number,
  k: number,
  t: number,
) {
  const copy = copyLayer(layer);
  if (!copy) return;
  ctx.save();
  ctx.clearRect(0, 0, w, h);
  ctx.globalAlpha = 0.7 + 0.25 * Math.sin(t * 9) * k;
  ctx.filter = 'grayscale(1) brightness(1.25) contrast(1.1)';
  ctx.drawImage(copy.canvas, 0, 0);
  ctx.filter = 'none';
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-atop';
  ctx.fillStyle = `rgba(40,200,255,${(0.45 + 0.3 * k).toFixed(3)})`;
  ctx.fillRect(0, 0, w, h);
  // Glitch slices
  const frame = Math.floor(t * 14);
  if (rnd(frame, 3) > 0.7) {
    const sy = rnd(frame, 4) * h;
    const sh = h * 0.05;
    ctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(copy.canvas, 0, sy, w, sh, (rnd(frame, 5) - 0.5) * w * 0.06 * k, sy, w, sh);
  }
  // Scanlines
  ctx.globalCompositeOperation = 'source-atop';
  ctx.fillStyle = 'rgba(0,30,60,0.35)';
  const off = (t * 40) % 4;
  for (let y = off; y < h; y += 4) ctx.fillRect(0, y, w, 1.5);
  ctx.restore();
}

function drawScanner(ctx: CanvasRenderingContext2D, w: number, h: number, k: number, t: number) {
  const u = Math.min(w, h);
  const p = 0.5 - 0.5 * Math.cos(t * 1.6);
  const y = p * h;
  ctx.save();
  // Grid
  ctx.strokeStyle = `rgba(0,255,200,${(0.08 * k).toFixed(3)})`;
  ctx.lineWidth = 1;
  const step = u / 12;
  ctx.beginPath();
  for (let x = 0; x < w; x += step) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
  }
  for (let yy = 0; yy < h; yy += step) {
    ctx.moveTo(0, yy);
    ctx.lineTo(w, yy);
  }
  ctx.stroke();
  // Beam trail
  const g = ctx.createLinearGradient(0, y - u * 0.18, 0, y);
  g.addColorStop(0, 'rgba(0,255,200,0)');
  g.addColorStop(1, `rgba(0,255,200,${(0.3 * k).toFixed(3)})`);
  ctx.fillStyle = g;
  ctx.fillRect(0, y - u * 0.18, w, u * 0.18);
  ctx.globalCompositeOperation = 'lighter';
  ctx.shadowColor = 'rgba(0,255,200,1)';
  ctx.shadowBlur = u * 0.03;
  ctx.fillStyle = 'rgba(180,255,240,0.95)';
  ctx.fillRect(0, y - 1, w, Math.max(2, u * 0.004));
  ctx.restore();
}

function drawNightVision(
  ctx: CanvasRenderingContext2D,
  layer: HTMLCanvasElement,
  w: number,
  h: number,
  k: number,
  t: number,
) {
  const copy = copyLayer(layer);
  if (!copy) return;
  ctx.save();
  ctx.clearRect(0, 0, w, h);
  ctx.filter = `grayscale(1) brightness(${(1.3 + 0.5 * k).toFixed(2)}) contrast(1.25)`;
  ctx.drawImage(copy.canvas, 0, 0);
  ctx.filter = 'none';
  ctx.globalCompositeOperation = 'multiply';
  ctx.fillStyle = 'rgb(70,255,90)';
  ctx.fillRect(0, 0, w, h);
  ctx.globalCompositeOperation = 'source-over';
  // Noise
  const frame = Math.floor(t * 24);
  ctx.fillStyle = 'rgba(200,255,200,0.12)';
  for (let i = 0; i < 400 * k; i++) {
    ctx.fillRect(rnd(i, frame) * w, rnd(frame, i) * h, 1.5, 1.5);
  }
  // Goggle vignette
  const cx = w / 2;
  const cy = h / 2;
  const r = Math.min(w, h) * 0.62;
  const g = ctx.createRadialGradient(cx, cy, r * 0.6, cx, cy, Math.hypot(cx, cy));
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(0.35, 'rgba(0,0,0,0.7)');
  g.addColorStop(1, 'rgba(0,0,0,1)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
}

const THERMAL_STOPS: Array<[number, number, number]> = [
  [10, 0, 40],
  [60, 0, 140],
  [190, 0, 160],
  [255, 60, 30],
  [255, 170, 0],
  [255, 255, 160],
];

function drawThermal(ctx: CanvasRenderingContext2D, layer: HTMLCanvasElement, w: number, h: number, k: number) {
  const sw = Math.max(32, Math.min(320, Math.round(w / 4)));
  const sh = Math.max(18, Math.round((sw * h) / w));
  const small = getScratch('pvfx-thermal', sw, sh);
  if (!small) return;
  small.ctx.drawImage(layer, 0, 0, sw, sh);
  let img: ImageData;
  try {
    img = small.ctx.getImageData(0, 0, sw, sh);
  } catch {
    return; // tainted canvas
  }
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const lum = (d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114) / 255;
    const pos = lum * (THERMAL_STOPS.length - 1);
    const a = Math.floor(pos);
    const b = Math.min(THERMAL_STOPS.length - 1, a + 1);
    const f = pos - a;
    d[i] = THERMAL_STOPS[a][0] + (THERMAL_STOPS[b][0] - THERMAL_STOPS[a][0]) * f;
    d[i + 1] = THERMAL_STOPS[a][1] + (THERMAL_STOPS[b][1] - THERMAL_STOPS[a][1]) * f;
    d[i + 2] = THERMAL_STOPS[a][2] + (THERMAL_STOPS[b][2] - THERMAL_STOPS[a][2]) * f;
  }
  small.ctx.putImageData(img, 0, 0);
  ctx.save();
  ctx.globalAlpha = 0.45 + 0.55 * k;
  ctx.globalCompositeOperation = 'source-atop';
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(small.canvas, 0, 0, w, h);
  ctx.restore();
}

/* ---------------------------------------------------------------- light */

function drawLightLeak(ctx: CanvasRenderingContext2D, w: number, h: number, k: number, t: number) {
  const blobs: Array<[string, number]> = [
    ['255,120,40', 0],
    ['255,60,90', 1],
    ['255,200,90', 2],
  ];
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  for (const [color, i] of blobs) {
    const x = w * (0.5 + 0.55 * Math.sin(t * 0.35 + i * 2.1));
    const y = h * (0.5 + 0.45 * Math.cos(t * 0.27 + i * 1.3));
    const r = Math.max(w, h) * (0.45 + 0.15 * Math.sin(t * 0.5 + i));
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(${color},${(0.5 * k).toFixed(3)})`);
    g.addColorStop(1, `rgba(${color},0)`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }
  ctx.restore();
}

function drawLensFlare(ctx: CanvasRenderingContext2D, w: number, h: number, k: number, t: number) {
  const u = Math.min(w, h);
  const sx = w * (0.2 + 0.15 * Math.sin(t * 0.3));
  const sy = h * (0.22 + 0.08 * Math.cos(t * 0.4));
  const cx = w / 2;
  const cy = h / 2;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const g = ctx.createRadialGradient(sx, sy, 0, sx, sy, u * 0.35);
  g.addColorStop(0, `rgba(255,250,235,${(0.95 * k).toFixed(3)})`);
  g.addColorStop(0.15, `rgba(255,220,160,${(0.45 * k).toFixed(3)})`);
  g.addColorStop(1, 'rgba(255,180,90,0)');
  ctx.fillStyle = g;
  ctx.fillRect(sx - u * 0.35, sy - u * 0.35, u * 0.7, u * 0.7);
  // Anamorphic streak
  const sg = ctx.createLinearGradient(0, sy, w, sy);
  sg.addColorStop(0, 'rgba(120,180,255,0)');
  sg.addColorStop(sx / w, `rgba(170,210,255,${(0.55 * k).toFixed(3)})`);
  sg.addColorStop(1, 'rgba(120,180,255,0)');
  ctx.fillStyle = sg;
  ctx.fillRect(0, sy - u * 0.006, w, u * 0.012);
  // Ghosts along the axis through the centre
  const ghosts: Array<[number, number, string]> = [
    [0.6, 0.05, '120,255,200'],
    [1.2, 0.03, '255,140,220'],
    [1.5, 0.08, '140,180,255'],
    [1.9, 0.02, '255,230,140'],
  ];
  for (const [d, r, color] of ghosts) {
    const gx = sx + (cx - sx) * d;
    const gy = sy + (cy - sy) * d;
    const gg = ctx.createRadialGradient(gx, gy, 0, gx, gy, u * r * 2);
    gg.addColorStop(0, `rgba(${color},${(0.3 * k).toFixed(3)})`);
    gg.addColorStop(0.7, `rgba(${color},${(0.12 * k).toFixed(3)})`);
    gg.addColorStop(1, `rgba(${color},0)`);
    ctx.fillStyle = gg;
    ctx.beginPath();
    ctx.arc(gx, gy, u * r * 2, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

function drawGodRays(ctx: CanvasRenderingContext2D, w: number, h: number, k: number, t: number) {
  const ox = w * 0.15;
  const oy = -h * 0.1;
  const len = Math.hypot(w, h) * 1.2;
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  for (let i = 0; i < 9; i++) {
    const base = 0.25 + i * 0.13 + Math.sin(t * 0.4 + i) * 0.03;
    const spread = 0.025 + rnd(i, 1) * 0.04;
    const a = (0.12 + 0.1 * Math.sin(t * 0.8 + i * 1.7)) * k;
    const g = ctx.createLinearGradient(ox, oy, ox + Math.cos(base) * len, oy + Math.sin(base) * len);
    g.addColorStop(0, `rgba(255,240,200,${a.toFixed(3)})`);
    g.addColorStop(1, 'rgba(255,240,200,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(ox, oy);
    ctx.lineTo(ox + Math.cos(base - spread) * len, oy + Math.sin(base - spread) * len);
    ctx.lineTo(ox + Math.cos(base + spread) * len, oy + Math.sin(base + spread) * len);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

function star4(ctx: CanvasRenderingContext2D, x: number, y: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x, y - r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.quadraticCurveTo(x, y, x, y + r);
  ctx.quadraticCurveTo(x, y, x - r, y);
  ctx.quadraticCurveTo(x, y, x, y - r);
  ctx.fill();
}

function drawSparkles(ctx: CanvasRenderingContext2D, w: number, h: number, k: number, t: number) {
  const u = Math.min(w, h);
  const count = Math.floor(18 + k * 50);
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < count; i++) {
    const tw = Math.max(0, Math.sin(t * (2 + rnd(i, 1) * 3) + i * 4.7));
    if (tw < 0.05) continue;
    const x = rnd(i, 2) * w;
    const y = rnd(i, 3) * h;
    const r = u * (0.01 + rnd(i, 4) * 0.025) * tw;
    ctx.fillStyle = `rgba(255,${Math.round(230 + rnd(i, 5) * 25)},200,${(tw * 0.95).toFixed(3)})`;
    ctx.shadowColor = 'rgba(255,240,200,0.9)';
    ctx.shadowBlur = r * 2;
    star4(ctx, x, y, r);
  }
  ctx.restore();
}

function drawDiscoLights(ctx: CanvasRenderingContext2D, w: number, h: number, k: number, t: number) {
  const colors = ['255,40,120', '40,200,255', '160,80,255', '255,220,40', '60,255,140'];
  ctx.save();
  ctx.fillStyle = `rgba(5,0,15,${(0.3 * k).toFixed(3)})`;
  ctx.fillRect(0, 0, w, h);
  ctx.globalCompositeOperation = 'screen';
  for (let i = 0; i < 5; i++) {
    const x = w * (0.5 + 0.45 * Math.sin(t * (0.9 + i * 0.2) + i * 1.3));
    const y = h * (0.5 + 0.4 * Math.cos(t * (0.7 + i * 0.25) + i));
    const r = Math.min(w, h) * 0.28;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(${colors[i]},${(0.55 * k).toFixed(3)})`);
    g.addColorStop(1, `rgba(${colors[i]},0)`);
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  ctx.restore();
}

function drawConfetti(ctx: CanvasRenderingContext2D, w: number, h: number, k: number, t: number) {
  const u = Math.min(w, h);
  const colors = ['#ff4d6d', '#ffd166', '#06d6a0', '#118ab2', '#c77dff', '#ff9f1c'];
  const count = Math.floor(50 + k * 150);
  ctx.save();
  for (let i = 0; i < count; i++) {
    const life = frac(t * (0.12 + rnd(i, 1) * 0.12) + rnd(i, 2));
    const x = (rnd(i, 3) + Math.sin(t * 2 + i) * 0.03) * w;
    const y = life * h * 1.1 - h * 0.05;
    const s = u * (0.008 + rnd(i, 4) * 0.008);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(t * (2 + rnd(i, 5) * 4) + i);
    ctx.scale(1, Math.cos(t * 6 + i));
    ctx.fillStyle = colors[i % colors.length];
    ctx.fillRect(-s, -s * 0.5, s * 2, s);
    ctx.restore();
  }
  ctx.restore();
}

function heartPath(ctx: CanvasRenderingContext2D, x: number, y: number, s: number) {
  ctx.beginPath();
  ctx.moveTo(x, y + s * 0.3);
  ctx.bezierCurveTo(x, y, x - s * 0.5, y - s * 0.1, x - s * 0.5, y + s * 0.3);
  ctx.bezierCurveTo(x - s * 0.5, y + s * 0.6, x, y + s * 0.8, x, y + s);
  ctx.bezierCurveTo(x, y + s * 0.8, x + s * 0.5, y + s * 0.6, x + s * 0.5, y + s * 0.3);
  ctx.bezierCurveTo(x + s * 0.5, y - s * 0.1, x, y, x, y + s * 0.3);
  ctx.fill();
}

function drawHearts(ctx: CanvasRenderingContext2D, w: number, h: number, k: number, t: number) {
  const u = Math.min(w, h);
  const count = Math.floor(10 + k * 30);
  ctx.save();
  for (let i = 0; i < count; i++) {
    const life = frac(t * (0.08 + rnd(i, 1) * 0.1) + rnd(i, 2));
    const x = (rnd(i, 3) + Math.sin(t * 1.5 + i) * 0.04) * w;
    const y = h * (1.05 - life * 1.15);
    const s = u * (0.025 + rnd(i, 4) * 0.04);
    const a = Math.sin(life * Math.PI);
    ctx.fillStyle = `rgba(255,${Math.round(60 + rnd(i, 5) * 80)},${Math.round(110 + rnd(i, 6) * 60)},${(a * 0.9).toFixed(3)})`;
    heartPath(ctx, x, y, s);
  }
  ctx.restore();
}

function drawOldFilm(
  ctx: CanvasRenderingContext2D,
  layer: HTMLCanvasElement,
  w: number,
  h: number,
  k: number,
  t: number,
) {
  const copy = copyLayer(layer);
  if (!copy) return;
  const frame = Math.floor(t * 18);
  const jitter = (rnd(frame, 1) - 0.5) * h * 0.012 * k;
  ctx.save();
  ctx.clearRect(0, 0, w, h);
  ctx.filter = `sepia(${(0.5 + 0.5 * k).toFixed(2)}) contrast(1.15) brightness(${(0.95 + rnd(frame, 2) * 0.12).toFixed(2)})`;
  ctx.drawImage(copy.canvas, 0, jitter);
  ctx.filter = 'none';
  // Scratches
  ctx.strokeStyle = 'rgba(255,250,235,0.35)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 3; i++) {
    if (rnd(frame, i + 3) < 0.55) continue;
    const x = rnd(frame, i + 4) * w;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + (rnd(frame, i + 5) - 0.5) * 6, h);
    ctx.stroke();
  }
  // Dust
  ctx.fillStyle = 'rgba(20,15,10,0.6)';
  for (let i = 0; i < 25 * k; i++) {
    const r = 0.6 + rnd(i, frame) * 2.4;
    ctx.beginPath();
    ctx.arc(rnd(frame, i * 3) * w, rnd(i * 3, frame) * h, r, 0, TAU);
    ctx.fill();
  }
  // Vignette
  const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.hypot(w, h) / 2);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, `rgba(20,10,0,${(0.65 * k).toFixed(3)})`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
}

/**
 * Draws a premium effect onto `ctx` (the layer's own context). `layer` is the canvas behind `ctx`,
 * used by the effects that transform the picture itself. Returns false for unknown types.
 */
export function drawPremiumVfx(
  ctx: CanvasRenderingContext2D,
  layer: HTMLCanvasElement,
  type: string,
  intensity: number,
  t: number,
): boolean {
  const w = layer.width;
  const h = layer.height;
  const k = clamp01(intensity);
  switch (type as PremiumVfxType) {
    case 'fire':
      drawFire(ctx, w, h, k, t);
      drawEmbers(ctx, w, h, k * 0.6, t);
      return true;
    case 'embers':
      drawEmbers(ctx, w, h, k, t);
      return true;
    case 'smoke':
      drawSmoke(ctx, w, h, k, t);
      return true;
    case 'fog':
      drawFog(ctx, w, h, k, t);
      return true;
    case 'snow-storm':
      drawSnowStorm(ctx, w, h, k, t);
      return true;
    case 'bubbles':
      drawBubbles(ctx, w, h, k, t);
      return true;
    case 'falling-leaves':
      drawLeaves(ctx, w, h, k, t);
      return true;
    case 'explosion':
      drawExplosion(ctx, layer, w, h, k, t);
      return true;
    case 'shockwave':
      drawShockwave(ctx, layer, w, h, k, t);
      return true;
    case 'fireworks':
      drawFireworks(ctx, w, h, k, t);
      return true;
    case 'electric-sparks':
      drawElectricSparks(ctx, w, h, k, t);
      return true;
    case 'lightning':
      drawLightning(ctx, w, h, k, t);
      return true;
    case 'energy-aura':
      drawEnergyAura(ctx, layer, w, h, k, t);
      return true;
    case 'hacker-terminal':
      drawHackerTerminal(ctx, w, h, k, t);
      return true;
    case 'matrix-rain':
      drawMatrixRain(ctx, w, h, k, t);
      return true;
    case 'hologram':
      drawHologram(ctx, layer, w, h, k, t);
      return true;
    case 'scanner':
      drawScanner(ctx, w, h, k, t);
      return true;
    case 'night-vision':
      drawNightVision(ctx, layer, w, h, k, t);
      return true;
    case 'thermal':
      drawThermal(ctx, layer, w, h, k);
      return true;
    case 'light-leak':
      drawLightLeak(ctx, w, h, k, t);
      return true;
    case 'lens-flare':
      drawLensFlare(ctx, w, h, k, t);
      return true;
    case 'god-rays':
      drawGodRays(ctx, w, h, k, t);
      return true;
    case 'sparkles':
      drawSparkles(ctx, w, h, k, t);
      return true;
    case 'disco-lights':
      drawDiscoLights(ctx, w, h, k, t);
      return true;
    case 'confetti':
      drawConfetti(ctx, w, h, k, t);
      return true;
    case 'hearts':
      drawHearts(ctx, w, h, k, t);
      return true;
    case 'old-film':
      drawOldFilm(ctx, layer, w, h, k, t);
      return true;
    default:
      return false;
  }
}
