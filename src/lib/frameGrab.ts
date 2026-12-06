/**
 * Off-screen frame access for analysis features (background color detection, object tracking).
 * Uses its own media element, so it never disturbs preview playback.
 */
import type { MediaAsset } from '../types/editor';

export interface FrameReader {
  width: number;
  height: number;
  /** Draws the frame at `time` (seconds, source time) scaled to `w` px wide and returns its pixels. */
  read: (time: number, w: number) => Promise<{ data: Uint8ClampedArray; w: number; h: number; canvas: HTMLCanvasElement } | null>;
  dispose: () => void;
}

export async function openFrameReader(asset: MediaAsset): Promise<FrameReader | null> {
  if (typeof document === 'undefined' || !asset.src) return null;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D | null;
  if (!ctx) return null;

  const grab = (src: CanvasImageSource, sw: number, sh: number, w: number) => {
    const h = Math.max(2, Math.round((w * sh) / Math.max(1, sw)));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    ctx.drawImage(src, 0, 0, w, h);
    try {
      return { data: ctx.getImageData(0, 0, w, h).data, w, h, canvas };
    } catch {
      return null;
    }
  };

  if (asset.kind === 'image') {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.src = asset.src;
    try {
      await img.decode();
    } catch {
      return null;
    }
    return {
      width: img.naturalWidth,
      height: img.naturalHeight,
      read: async (_t, w) => grab(img, img.naturalWidth, img.naturalHeight, w),
      dispose: () => undefined,
    };
  }

  const video = document.createElement('video');
  video.crossOrigin = 'anonymous';
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.src = asset.src;
  const ok = await new Promise<boolean>((resolve) => {
    const done = (v: boolean) => {
      video.onloadeddata = null;
      video.onerror = null;
      resolve(v);
    };
    video.onloadeddata = () => done(true);
    video.onerror = () => done(false);
    setTimeout(() => done(video.readyState >= 2), 8000);
  });
  if (!ok) return null;

  const seek = (t: number) =>
    new Promise<void>((resolve) => {
      const target = Math.max(0, Math.min((video.duration || t) - 0.03, t));
      if (Math.abs(video.currentTime - target) < 0.001 && video.readyState >= 2) return resolve();
      const fin = () => {
        video.removeEventListener('seeked', fin);
        resolve();
      };
      video.addEventListener('seeked', fin);
      video.currentTime = target;
      setTimeout(fin, 3000);
    });

  return {
    width: video.videoWidth,
    height: video.videoHeight,
    read: async (t, w) => {
      await seek(t);
      return grab(video, video.videoWidth, video.videoHeight, w);
    },
    dispose: () => {
      video.removeAttribute('src');
      video.load();
    },
  };
}
