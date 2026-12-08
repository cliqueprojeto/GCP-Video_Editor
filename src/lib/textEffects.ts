/**
 * Font effects for text / subtitle clips (neon, metallic, 3D, glitch, animated gradients…).
 * Drawn on the canvas by the compositor, so preview and export match.
 */
import type { Lang, TextEffectType } from '../types/editor';

export interface TextEffectPreset {
  id: TextEffectType;
  name: Record<Lang, string>;
  /** Suggested secondary color (glow / extrude / outline). */
  color: string;
  premium?: boolean;
  /** CSS used for the chip preview in the inspector. */
  css: Record<string, string>;
}

const n = (pt: string, en: string, es: string) => ({ pt, en, es });

export const TEXT_EFFECTS: TextEffectPreset[] = [
  { id: 'none', name: n('Nenhum', 'None', 'Ninguno'), color: '#000000', css: { color: '#fff' } },
  { id: 'neon', name: n('Neon', 'Neon', 'Neón'), color: '#22d3ee', css: { color: '#e0fbff', textShadow: '0 0 4px #22d3ee, 0 0 10px #22d3ee' } },
  { id: 'gold', name: n('Ouro', 'Gold', 'Oro'), color: '#7c4a03', premium: true, css: { background: 'linear-gradient(180deg,#fff7c2,#f5b942 45%,#a16207 55%,#fde68a)', WebkitBackgroundClip: 'text', color: 'transparent' } },
  { id: 'chrome', name: n('Cromado', 'Chrome', 'Cromado'), color: '#1e293b', premium: true, css: { background: 'linear-gradient(180deg,#fff,#cbd5e1 45%,#334155 52%,#e2e8f0)', WebkitBackgroundClip: 'text', color: 'transparent' } },
  { id: 'fire', name: n('Fogo', 'Fire', 'Fuego'), color: '#f97316', premium: true, css: { background: 'linear-gradient(180deg,#fef08a,#f97316 55%,#b91c1c)', WebkitBackgroundClip: 'text', color: 'transparent' } },
  { id: 'ice', name: n('Gelo', 'Ice', 'Hielo'), color: '#38bdf8', premium: true, css: { background: 'linear-gradient(180deg,#fff,#bae6fd 50%,#0284c7)', WebkitBackgroundClip: 'text', color: 'transparent' } },
  { id: 'gradient', name: n('Degradê', 'Gradient', 'Degradado'), color: '#a855f7', css: { background: 'linear-gradient(90deg,#38bdf8,#a855f7,#f43f5e)', WebkitBackgroundClip: 'text', color: 'transparent' } },
  { id: 'rainbow', name: n('Arco-íris Animado', 'Animated Rainbow', 'Arcoíris Animado'), color: '#ffffff', premium: true, css: { background: 'linear-gradient(90deg,#f43f5e,#f59e0b,#22c55e,#3b82f6,#a855f7)', WebkitBackgroundClip: 'text', color: 'transparent' } },
  { id: 'shine', name: n('Brilho Deslizante', 'Shine Sweep', 'Brillo Deslizante'), color: '#ffffff', premium: true, css: { background: 'linear-gradient(100deg,#94a3b8 40%,#fff 50%,#94a3b8 60%)', WebkitBackgroundClip: 'text', color: 'transparent' } },
  { id: 'extrude-3d', name: n('3D Extrudado', '3D Extrude', '3D Extruido'), color: '#7c2d12', premium: true, css: { color: '#fde047', textShadow: '1px 1px 0 #7c2d12, 2px 2px 0 #7c2d12, 3px 3px 0 #7c2d12' } },
  { id: 'long-shadow', name: n('Sombra Longa', 'Long Shadow', 'Sombra Larga'), color: '#000000', css: { color: '#fff', textShadow: '1px 1px 0 #0006, 2px 2px 0 #0005, 3px 3px 0 #0004, 4px 4px 0 #0003' } },
  { id: 'outline', name: n('Só Contorno', 'Outline Only', 'Solo Contorno'), color: '#ffffff', css: { color: 'transparent', WebkitTextStroke: '1px #fff' } },
  { id: 'double-outline', name: n('Contorno Duplo', 'Double Outline', 'Contorno Doble'), color: '#ec4899', css: { color: '#fff', textShadow: '0 0 0 #000, -1px -1px 0 #ec4899, 1px 1px 0 #ec4899, -1px 1px 0 #ec4899, 1px -1px 0 #ec4899' } },
  { id: 'comic', name: n('Quadrinhos', 'Comic', 'Cómic'), color: '#000000', css: { color: '#facc15', WebkitTextStroke: '1px #000', textShadow: '2px 2px 0 #000' } },
  { id: 'glitch', name: n('Glitch', 'Glitch', 'Glitch'), color: '#22d3ee', premium: true, css: { color: '#fff', textShadow: '-2px 0 #f43f5e, 2px 0 #22d3ee' } },
  { id: 'retro-80s', name: n('Retrô 80s', 'Retro 80s', 'Retro 80s'), color: '#6d28d9', premium: true, css: { background: 'linear-gradient(180deg,#fef08a,#fb923c 45%,#db2777 55%,#7c3aed)', WebkitBackgroundClip: 'text', color: 'transparent' } },
  { id: 'hologram', name: n('Holograma', 'Hologram', 'Holograma'), color: '#67e8f9', premium: true, css: { color: '#a5f3fc', textShadow: '0 0 6px #22d3ee', opacity: '0.85' } },
  { id: 'emboss', name: n('Relevo', 'Emboss', 'Relieve'), color: '#000000', css: { color: '#cbd5e1', textShadow: '-1px -1px 0 #fff, 1px 1px 0 #0008' } },
  { id: 'chalk', name: n('Giz na Lousa', 'Chalkboard', 'Tiza en Pizarra'), color: '#f8fafc', css: { color: '#f8fafc', textShadow: '0 0 2px #fff, 1px 0 1px rgba(255,255,255,0.45), -1px 1px 2px rgba(255,255,255,0.3)', letterSpacing: '0.5px' } },
  { id: 'brush', name: n('Pincel Artístico', 'Art Brush', 'Pincel Artístico'), color: '#f59e0b', css: { color: '#fef08a', textShadow: '1px 1px 0 #f59e0b, 0 0 4px rgba(245,158,11,0.45)' } },
  { id: 'handwritten', name: n('Caneta / Caderno', 'Handwritten Ink', 'Pluma / Cuaderno'), color: '#38bdf8', css: { color: '#e0f2fe', textShadow: '0 1px 1px rgba(15,23,42,0.75)', textDecoration: 'underline' } },
  { id: 'marker', name: n('Marca-Texto', 'Highlighter', 'Resaltador'), color: '#facc15', css: { color: '#0f172a', background: 'rgba(250,204,21,0.88)', padding: '0 4px', borderRadius: '3px' } },
];

/** Draws one line of text with the given effect. The caller set font, alignment and baseline. */
export function drawTextWithEffect(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  opts: {
    effect: TextEffectType;
    color: string;
    effectColor: string;
    strokeColor: string;
    strokeWidth: number; // already scaled (line width)
    fontSize: number;
    blockWidth: number;
    scale: number;
    time: number;
  },
): void {
  const { effect, color, effectColor, fontSize: fs, blockWidth: bw, scale: s, time } = opts;
  const top = y - fs * 0.55;
  const bottom = y + fs * 0.55;
  const left = -bw / 2;
  const right = bw / 2;
  const strokeBase = () => {
    if (opts.strokeWidth > 0) {
      ctx.lineWidth = opts.strokeWidth;
      ctx.strokeStyle = opts.strokeColor;
      ctx.strokeText(text, x, y);
    }
  };
  const vgrad = (stops: Array<[number, string]>) => {
    const g = ctx.createLinearGradient(0, top, 0, bottom);
    for (const [o, c] of stops) g.addColorStop(o, c);
    return g;
  };

  switch (effect) {
    case 'neon': {
      ctx.save();
      ctx.shadowColor = effectColor;
      ctx.lineWidth = Math.max(1.5, fs * 0.05);
      ctx.strokeStyle = effectColor;
      for (const b of [fs * 0.6, fs * 0.3, fs * 0.12]) {
        ctx.shadowBlur = b;
        ctx.strokeText(text, x, y);
      }
      ctx.shadowBlur = fs * 0.08;
      ctx.fillStyle = '#ffffff';
      ctx.fillText(text, x, y);
      ctx.restore();
      return;
    }
    case 'gold':
    case 'chrome':
    case 'fire':
    case 'ice':
    case 'retro-80s': {
      const stops: Record<string, Array<[number, string]>> = {
        gold: [[0, '#fff7c2'], [0.42, '#f5b942'], [0.5, '#a16207'], [0.62, '#d97706'], [1, '#fde68a']],
        chrome: [[0, '#ffffff'], [0.45, '#cbd5e1'], [0.5, '#334155'], [0.6, '#64748b'], [1, '#f1f5f9']],
        fire: [[0, '#fef9c3'], [0.35, '#fde047'], [0.65, '#f97316'], [1, '#b91c1c']],
        ice: [[0, '#ffffff'], [0.5, '#bae6fd'], [1, '#0284c7']],
        'retro-80s': [[0, '#fef08a'], [0.45, '#fb923c'], [0.5, '#db2777'], [1, '#7c3aed']],
      };
      ctx.save();
      if (effect === 'fire' || effect === 'ice') {
        ctx.shadowColor = effectColor;
        ctx.shadowBlur = fs * (effect === 'fire' ? 0.45 + 0.1 * Math.sin(time * 9) : 0.35);
      }
      if (effect === 'retro-80s') {
        const depth = Math.max(2, Math.round(fs * 0.08));
        ctx.fillStyle = effectColor;
        for (let i = depth; i > 0; i--) ctx.fillText(text, x + i * 0.6, y + i);
      }
      if (effect === 'gold' || effect === 'chrome') {
        ctx.lineWidth = Math.max(2, fs * 0.06);
        ctx.strokeStyle = effectColor;
        ctx.strokeText(text, x, y);
      } else strokeBase();
      ctx.fillStyle = vgrad(stops[effect]);
      ctx.fillText(text, x, y);
      ctx.restore();
      return;
    }
    case 'gradient': {
      const g = ctx.createLinearGradient(left, 0, right, 0);
      g.addColorStop(0, color);
      g.addColorStop(1, effectColor);
      strokeBase();
      ctx.fillStyle = g;
      ctx.fillText(text, x, y);
      return;
    }
    case 'rainbow': {
      const g = ctx.createLinearGradient(left, 0, right, 0);
      const shift = (time * 90) % 360;
      for (let i = 0; i <= 6; i++) g.addColorStop(i / 6, `hsl(${(shift + i * 60) % 360} 90% 60%)`);
      strokeBase();
      ctx.fillStyle = g;
      ctx.fillText(text, x, y);
      return;
    }
    case 'shine': {
      strokeBase();
      ctx.fillStyle = color;
      ctx.fillText(text, x, y);
      const span = bw + fs * 4;
      const pos = left - fs * 2 + ((time * 0.6) % 1.4) / 1.4 * span;
      const g = ctx.createLinearGradient(pos - fs, top, pos + fs, bottom);
      g.addColorStop(0, 'rgba(255,255,255,0)');
      g.addColorStop(0.5, 'rgba(255,255,255,0.95)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.save();
      ctx.globalCompositeOperation = 'source-atop';
      ctx.fillStyle = g;
      ctx.fillText(text, x, y);
      ctx.restore();
      return;
    }
    case 'extrude-3d': {
      const depth = Math.max(3, Math.round(fs * 0.12));
      ctx.save();
      ctx.shadowColor = 'transparent';
      ctx.fillStyle = effectColor;
      for (let i = depth; i > 0; i--) ctx.fillText(text, x + i * 0.75, y + i * 0.75);
      ctx.restore();
      strokeBase();
      ctx.fillStyle = color;
      ctx.fillText(text, x, y);
      return;
    }
    case 'long-shadow': {
      const len = Math.max(6, Math.round(fs * 0.5));
      ctx.save();
      ctx.shadowColor = 'transparent';
      for (let i = len; i > 0; i--) {
        ctx.globalAlpha = 0.5 * (1 - i / len) + 0.04;
        ctx.fillStyle = effectColor;
        ctx.fillText(text, x + i, y + i);
      }
      ctx.restore();
      strokeBase();
      ctx.fillStyle = color;
      ctx.fillText(text, x, y);
      return;
    }
    case 'outline': {
      ctx.lineWidth = Math.max(2, opts.strokeWidth || fs * 0.05);
      ctx.strokeStyle = effectColor || color;
      ctx.strokeText(text, x, y);
      return;
    }
    case 'double-outline': {
      ctx.lineWidth = Math.max(4, fs * 0.2);
      ctx.strokeStyle = effectColor;
      ctx.strokeText(text, x, y);
      ctx.lineWidth = Math.max(2, fs * 0.09);
      ctx.strokeStyle = '#000000';
      ctx.strokeText(text, x, y);
      ctx.fillStyle = color;
      ctx.fillText(text, x, y);
      return;
    }
    case 'comic': {
      ctx.save();
      ctx.shadowColor = 'transparent';
      ctx.lineWidth = Math.max(4, fs * 0.14);
      ctx.strokeStyle = effectColor;
      const off = Math.max(2, fs * 0.07);
      ctx.strokeText(text, x + off, y + off);
      ctx.fillStyle = effectColor;
      ctx.fillText(text, x + off, y + off);
      ctx.strokeText(text, x, y);
      ctx.restore();
      ctx.fillStyle = color;
      ctx.fillText(text, x, y);
      return;
    }
    case 'glitch': {
      const f = Math.floor(time * 14);
      const r = Math.sin(f * 78.233) * 43758.5453;
      const k = r - Math.floor(r);
      const off = fs * (0.03 + (k > 0.8 ? 0.08 : 0)) * (s > 0 ? 1 : 1);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = 'rgba(244,63,94,0.85)';
      ctx.fillText(text, x - off, y);
      ctx.fillStyle = effectColor;
      ctx.globalAlpha *= 0.85;
      ctx.fillText(text, x + off, y);
      ctx.restore();
      strokeBase();
      ctx.fillStyle = color;
      ctx.fillText(text, x, y + (k > 0.9 ? fs * 0.04 : 0));
      return;
    }
    case 'hologram': {
      ctx.save();
      ctx.globalAlpha *= 0.78 + 0.18 * Math.sin(time * 23) * Math.sin(time * 7);
      ctx.shadowColor = effectColor;
      ctx.shadowBlur = fs * 0.35;
      ctx.fillStyle = effectColor;
      ctx.fillText(text, x, y);
      ctx.globalCompositeOperation = 'destination-out';
      ctx.shadowBlur = 0;
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      const step = Math.max(2, fs * 0.08);
      const phase = (time * fs * 0.6) % step;
      for (let yy = top + phase; yy < bottom; yy += step) ctx.fillRect(left - fs, yy, bw + fs * 2, step * 0.4);
      ctx.restore();
      return;
    }
    case 'emboss': {
      const d = Math.max(1, fs * 0.03);
      ctx.save();
      ctx.shadowColor = 'transparent';
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.fillText(text, x - d, y - d);
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      ctx.fillText(text, x + d, y + d);
      ctx.restore();
      ctx.fillStyle = color;
      ctx.fillText(text, x, y);
      return;
    }
    case 'chalk': {
      // Multi-pass powdery chalk stroke with fine deterministic dust speckles
      ctx.save();
      const jitter = Math.max(0.6, fs * 0.022);
      ctx.shadowColor = color;
      ctx.shadowBlur = Math.max(1.5, fs * 0.045);
      // Soft smudged base layer
      ctx.globalAlpha *= 0.28;
      ctx.fillStyle = color;
      ctx.fillText(text, x - jitter * 1.4, y + jitter * 0.8);
      ctx.fillText(text, x + jitter * 1.2, y - jitter * 0.7);
      // Textured grainy passes simulating uneven chalk pressure
      const offsets: Array<[number, number, number]> = [
        [0, 0, 0.78],
        [jitter * 0.65, -jitter * 0.45, 0.46],
        [-jitter * 0.55, jitter * 0.5, 0.42],
        [jitter * 0.35, jitter * 0.35, 0.35],
      ];
      ctx.shadowBlur = Math.max(0.8, fs * 0.02);
      for (const [ox, oy, a] of offsets) {
        ctx.save();
        ctx.globalAlpha *= a;
        ctx.fillStyle = color;
        ctx.fillText(text, x + ox, y + oy);
        ctx.restore();
      }
      // Subtle porous chalk outline
      ctx.shadowBlur = 0;
      ctx.lineWidth = Math.max(0.8, fs * 0.026);
      ctx.strokeStyle = color;
      ctx.setLineDash([Math.max(1.2, fs * 0.045), Math.max(1.0, fs * 0.032)]);
      ctx.globalAlpha *= 0.6;
      ctx.strokeText(text, x, y);
      ctx.setLineDash([]);

      // Deterministic chalk dust speckles around text
      const measuredW = ctx.measureText(text).width;
      const startX =
        ctx.textAlign === 'left'
          ? x
          : ctx.textAlign === 'right'
            ? x - measuredW
            : x - measuredW / 2;
      const dustCount = Math.min(48, Math.max(10, Math.round(text.length * 2.5)));
      ctx.fillStyle = color;
      for (let i = 0; i < dustCount; i++) {
        const h1 = Math.sin((i + 1) * 127.1 + text.length * 31.7) * 43758.5453;
        const h2 = Math.sin((i + 1) * 269.5 + text.length * 17.3) * 43758.5453;
        const r1 = h1 - Math.floor(h1);
        const r2 = h2 - Math.floor(h2);
        const px = startX + r1 * measuredW;
        const py = y + (r2 - 0.5) * fs * 0.92;
        ctx.globalAlpha = 0.22 + (r1 * 0.25);
        ctx.fillRect(px, py, Math.max(1, fs * 0.025), Math.max(1, fs * 0.025));
      }
      ctx.restore();
      return;
    }
    case 'brush': {
      // Painterly bristle brush stroke with warm layered pigment & organic edge
      ctx.save();
      const d = Math.max(1, fs * 0.032);
      // Paint dry-brush underlayer in secondary color
      ctx.globalAlpha *= 0.48;
      ctx.fillStyle = effectColor || color;
      ctx.fillText(text, x + d * 1.1, y + d * 0.9);
      ctx.fillText(text, x - d * 0.7, y + d * 0.5);
      // Main rich brush pigment
      ctx.globalAlpha = 1;
      const g = ctx.createLinearGradient(0, top, 0, bottom);
      g.addColorStop(0, color);
      g.addColorStop(0.75, color);
      g.addColorStop(1, effectColor || color);
      strokeBase();
      ctx.fillStyle = g;
      ctx.fillText(text, x, y);
      // Bristle highlight edge
      ctx.lineWidth = Math.max(0.8, fs * 0.024);
      ctx.strokeStyle = 'rgba(255,255,255,0.28)';
      ctx.setLineDash([fs * 0.14, fs * 0.06, fs * 0.08, fs * 0.04]);
      ctx.strokeText(text, x - d * 0.3, y - d * 0.3);
      ctx.setLineDash([]);
      ctx.restore();
      return;
    }
    case 'handwritten': {
      // Clean fountain-pen ink with subtle hand-drawn underline flourish
      ctx.save();
      strokeBase();
      ctx.fillStyle = color;
      ctx.fillText(text, x, y);
      const measuredW = ctx.measureText(text).width;
      const startX =
        ctx.textAlign === 'left'
          ? x
          : ctx.textAlign === 'right'
            ? x - measuredW
            : x - measuredW / 2;
      const underY = y + fs * 0.46;
      ctx.beginPath();
      ctx.moveTo(startX, underY + fs * 0.02);
      ctx.quadraticCurveTo(
        startX + measuredW * 0.5,
        underY - fs * 0.04,
        startX + measuredW,
        underY + fs * 0.015
      );
      ctx.strokeStyle = effectColor || color;
      ctx.lineWidth = Math.max(1.5, fs * 0.048);
      ctx.lineCap = 'round';
      ctx.globalAlpha *= 0.82;
      ctx.stroke();
      ctx.restore();
      return;
    }
    case 'marker': {
      // Educational whiteboard fluorescent highlighter swipe behind ink
      ctx.save();
      const measuredW = ctx.measureText(text).width;
      const startX =
        ctx.textAlign === 'left'
          ? x
          : ctx.textAlign === 'right'
            ? x - measuredW
            : x - measuredW / 2;
      const padX = fs * 0.16;
      const bandH = fs * 0.78;
      ctx.shadowColor = 'transparent';
      ctx.fillStyle = effectColor || '#facc15';
      ctx.globalAlpha *= 0.82;
      ctx.beginPath();
      ctx.moveTo(startX - padX, y - bandH * 0.42);
      ctx.lineTo(startX + measuredW + padX, y - bandH * 0.5);
      ctx.lineTo(startX + measuredW + padX * 0.7, y + bandH * 0.48);
      ctx.lineTo(startX - padX * 0.8, y + bandH * 0.42);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      strokeBase();
      ctx.fillStyle = color;
      ctx.fillText(text, x, y);
      return;
    }
    default:
      strokeBase();
      ctx.fillStyle = color;
      ctx.fillText(text, x, y);
  }
}
