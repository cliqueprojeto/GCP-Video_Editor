import React, { useEffect, useRef, useState } from 'react';
import { drawPremiumVfx } from '../lib/vfxPremium';
import { useEditorStore } from '../store/editorStore';

const W = 192;
const H = 120;

function drawScene(ctx: CanvasRenderingContext2D) {
  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#1b3b6f');
  sky.addColorStop(0.48, '#3a506b');
  sky.addColorStop(0.74, '#d97757');
  sky.addColorStop(1, '#1f2438');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H);
  const sun = ctx.createRadialGradient(W * 0.26, H * 0.32, 0, W * 0.26, H * 0.32, W * 0.2);
  sun.addColorStop(0, '#ffd166');
  sun.addColorStop(1, 'rgba(255,209,102,0)');
  ctx.fillStyle = sun;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(12,20,38,0.85)';
  ctx.beginPath();
  ctx.moveTo(0, H * 0.78);
  ctx.lineTo(W * 0.35, H * 0.55);
  ctx.lineTo(W * 0.62, H * 0.72);
  ctx.lineTo(W, H * 0.5);
  ctx.lineTo(W, H);
  ctx.lineTo(0, H);
  ctx.closePath();
  ctx.fill();
}

/**
 * Live preview of a premium procedural effect. Shows a still frame by default, animates at 15fps
 * only while hovered or active when playback is paused, and pauses completely during video playback
 * so sidebar thumbnails never steal CPU from the main preview canvas.
 */
export const PremiumVfxThumb: React.FC<{ type: string; active?: boolean }> = ({ type, active }) => {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const [hover, setHover] = useState(false);
  const playing = useEditorStore((s) => s.playing);
  const animate = !playing && (hover || !!active);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const render = (t: number) => {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      ctx.filter = 'none';
      drawScene(ctx);
      try {
        drawPremiumVfx(ctx, canvas, type, 0.85, t, 0.45);
      } catch {
        /* a thumbnail must never break the panel */
      }
    };
    if (!animate) {
      render(1.35);
      return;
    }
    let raf = 0;
    const t0 = performance.now();
    let lastDraw = 0;
    const loop = (now: number) => {
      if (now - lastDraw >= 66) {
        lastDraw = now;
        render(1.35 + (now - t0) / 1000);
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [type, animate]);

  return (
    <canvas
      ref={ref}
      width={W}
      height={H}
      className="premium-vfx-canvas"
      onPointerEnter={() => setHover(true)}
      onPointerLeave={() => setHover(false)}
    />
  );
};
