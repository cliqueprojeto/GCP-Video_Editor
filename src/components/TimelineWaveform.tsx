import { memo, useLayoutEffect, useRef } from 'react';

interface WaveformProps {
  peaks: number[];
  sourceDuration: number;
  trimStart: number;
  duration: number;
  speed: number;
  reversed?: boolean;
  frozen?: boolean;
  width: number;
  visibleLeft: number;
  visibleRight: number;
  gain: number;
}

/** Draw only the visible strip, even when a long clip is zoomed to individual frames. */
export const TimelineWaveform = memo(function TimelineWaveform({
  peaks, sourceDuration, trimStart, duration, speed, reversed, frozen, width, visibleLeft, visibleRight, gain,
}: WaveformProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  const left = Math.max(0, Math.floor(visibleLeft));
  const right = Math.min(width, Math.ceil(visibleRight));
  const extent = Math.max(0, right - left);

  useLayoutEffect(() => {
    const canvas = ref.current;
    if (!canvas || !extent || !sourceDuration || !peaks.length) return;
    const paint = () => {
      const scale = Math.min(2, window.devicePixelRatio || 1);
      const height = Math.max(1, Math.round(canvas.clientHeight * scale));
      const pixels = Math.max(1, Math.round(extent * scale));
      if (canvas.width !== pixels) canvas.width = pixels;
      if (canvas.height !== height) canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.clearRect(0, 0, pixels, height);
      const center = height / 2;
      ctx.fillStyle = '#ffffff55';
      ctx.fillRect(0, Math.floor(center), pixels, 1);
      if (frozen) return;

      ctx.fillStyle = '#ffffffed';
      const columns = Math.min(pixels, Math.ceil(extent / 2));
      const sourceTime = (column: number) => {
        const local = duration * (left + extent * column / columns) / width;
        return trimStart + (reversed ? duration - local : local) * speed;
      };
      for (let i = 0; i < columns; i++) {
        const a = sourceTime(i);
        const b = sourceTime(i + 1);
        const start = Math.max(0, Math.floor(Math.min(a, b) / sourceDuration * peaks.length));
        const end = Math.min(peaks.length, Math.ceil(Math.max(a, b) / sourceDuration * peaks.length));
        let peak = 0;
        for (let j = start; j < end; j++) peak = Math.max(peak, peaks[j]);
        const amplitude = Math.min(1, peak * gain) * (center - 1);
        if (amplitude >= 0.5) {
          ctx.fillRect(i * pixels / columns, center - amplitude, pixels / columns * 0.77, amplitude * 2);
        }
      }
    };
    paint();
    const observer = new ResizeObserver(paint);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [peaks, sourceDuration, trimStart, duration, speed, reversed, frozen, width, left, extent, gain]);

  return extent > 0 ? <canvas ref={ref} aria-hidden="true" className="tl-clip-wave" style={{ left, width: extent }} /> : null;
});
