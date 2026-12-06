/**
 * Real-time preview engine shared by the editor preview and the detached (second monitor) preview.
 *
 * Fixes from the 1.1 audit:
 *  - media elements live in the DOM (hidden), because WebKit (Linux/macOS) does not decode frames
 *    of detached <video> elements into a canvas -> black preview;
 *  - play() rejected by autoplay rules is retried muted instead of leaving the video frozen;
 *  - the AudioContext is resumed when playback starts (it was created suspended -> no sound);
 *  - only the clips under the playhead are synchronized and copied to the hold buffer (the old
 *    loop copied every video of the project on every frame);
 *  - rendering happens inside the animation frame, without waiting for a React re-render;
 *  - undecodable media triggers an automatic compatible proxy (HEVC, ProRes, AVI, WMV, MTS...).
 */
import { useEffect, useRef } from 'react';
import type { DrawingStroke, ProjectData, TimelineClip } from '../types/editor';
import { renderFrame, type MediaSource } from './compositor';
import { audioEngine } from './audioEngine';
import { useEditorStore } from '../store/editorStore';
import { previewScale } from './hardwareTuning';

type MediaEl = HTMLVideoElement | HTMLImageElement | HTMLAudioElement;

export interface PlaybackEngineOptions {
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
  /** Advances the playhead and plays audio (editor window). The detached window only draws. */
  isClockMaster: boolean;
  withAudio: boolean;
  /** When false the canvas is not drawn (preview detached to another window). */
  renderEnabled: boolean;
  selectedClipId?: string | null;
  activeStrokeRef?: React.RefObject<DrawingStroke | null>;
  /** Report media that cannot be decoded (editor window converts it automatically). */
  onUndecodable?: (assetId: string) => void;
  maxCanvasWidth?: number;
}

let hiddenHost: HTMLDivElement | null = null;
function getHiddenHost(): HTMLDivElement {
  if (hiddenHost && document.body.contains(hiddenHost)) return hiddenHost;
  hiddenHost = document.createElement('div');
  hiddenHost.setAttribute('aria-hidden', 'true');
  // Inside the viewport (some engines pause decoding off-screen), but invisible and inert.
  Object.assign(hiddenHost.style, {
    position: 'fixed',
    left: '0',
    bottom: '0',
    width: '2px',
    height: '2px',
    overflow: 'hidden',
    opacity: '0.01',
    pointerEvents: 'none',
    zIndex: '-1',
  } satisfies Partial<CSSStyleDeclaration>);
  document.body.appendChild(hiddenHost);
  return hiddenHost;
}

function mediaTimeFor(clip: TimelineClip, t: number): number {
  const speed = clip.speed || 1;
  if (clip.frozen) return clip.trimStart || 0;
  const local = Math.max(0, (t - clip.start) * speed);
  if (clip.reversed) {
    return Math.max(0, (clip.trimStart || 0) + clip.duration * speed - local);
  }
  return (clip.trimStart || 0) + local;
}

export function usePlaybackEngine(opts: PlaybackEngineOptions): { markDirty: () => void } {
  const optsRef = useRef(opts);
  optsRef.current = opts;

  const mediaRef = useRef<Map<string, MediaEl>>(new Map());
  const holdRef = useRef<Map<string, HTMLCanvasElement>>(new Map());
  const primedRef = useRef(new Set<string>());
  const reportedRef = useRef<Set<string>>(new Set());
  const dirtyRef = useRef(true);
  const mutedFallbackRef = useRef<Set<string>>(new Set());
  const markDirtyRef = useRef({
    markDirty: () => {
      dirtyRef.current = true;
    },
  });

  // Repaint once bundled fonts finish loading (canvas text would otherwise keep the fallback).
  useEffect(() => {
    const fonts = typeof document !== 'undefined' ? document.fonts : undefined;
    if (!fonts?.addEventListener) return;
    const onDone = () => {
      dirtyRef.current = true;
    };
    fonts.addEventListener('loadingdone', onDone);
    return () => fonts.removeEventListener('loadingdone', onDone);
  }, []);

  const project = useEditorStore((s) => s.project);
  const previewQuality = useEditorStore((s) => s.settings.hardware.previewQuality);

  // ------------------------------------------------ media element lifecycle
  useEffect(() => {
    const map = mediaRef.current;
    const host = getHiddenHost();
    const markDirty = () => {
      dirtyRef.current = true;
    };
    const valid = new Map(project.assets.map((a) => [a.id, a]));

    for (const [id, el] of map.entries()) {
      const asset = valid.get(id);
      const srcChanged = asset && el.getAttribute('data-src') !== asset.src;
      if (!asset || srcChanged) {
        if (el instanceof HTMLMediaElement) {
          el.pause();
          el.removeAttribute('src');
          el.load();
        }
        el.remove();
        map.delete(id);
        holdRef.current.delete(id);
      }
    }

    for (const asset of project.assets) {
      if (map.has(asset.id) || !asset.src || asset.missing) continue;
      let el: MediaEl;
      if (asset.kind === 'image') {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.decoding = 'async';
        img.onload = markDirty;
        img.src = asset.src;
        el = img;
      } else {
        const media = document.createElement(asset.kind === 'video' ? 'video' : 'audio');
        media.crossOrigin = 'anonymous';
        media.preload = 'metadata';
        media.muted = true;
        if (media instanceof HTMLVideoElement) {
          media.playsInline = true;
          media.disablePictureInPicture = true;
          media.width = 2;
          media.height = 2;
        }
        media.addEventListener('loadeddata', markDirty);
        media.addEventListener('seeked', markDirty);
        media.addEventListener('canplay', markDirty);
        media.addEventListener('error', () => {
          if (asset.kind !== 'video' || reportedRef.current.has(asset.id)) return;
          reportedRef.current.add(asset.id);
          optsRef.current.onUndecodable?.(asset.id);
        });
        media.src = asset.src;
        host.appendChild(media);
        el = media;
      }
      el.setAttribute('data-src', asset.src);
      map.set(asset.id, el);
    }
    dirtyRef.current = true;
  }, [project.assets]);

  // Cleanup all elements on unmount
  useEffect(() => {
    const map = mediaRef.current;
    return () => {
      for (const el of map.values()) {
        if (el instanceof HTMLMediaElement) {
          el.pause();
          el.removeAttribute('src');
          el.load();
        }
        el.remove();
      }
      map.clear();
    };
  }, []);

  // Anything that changes the picture marks the frame dirty
  useEffect(() => {
    dirtyRef.current = true;
  }, [project, previewQuality, opts.selectedClipId, opts.renderEnabled]);

  // Resume Web Audio when playback starts (user gesture just happened)
  const playing = useEditorStore((s) => s.playing);
  useEffect(() => {
    if (playing && opts.withAudio) void audioEngine.resume();
    if (!playing) {
      for (const el of mediaRef.current.values()) {
        if (el instanceof HTMLMediaElement && !el.paused) el.pause();
      }
      dirtyRef.current = true;
    }
  }, [playing, opts.withAudio]);

  // ------------------------------------------------------------ main loop
  useEffect(() => {
    let raf = 0;
    let lastTs = performance.now();
    let lastPlayhead = -1;
    let frameCounter = 0;

    const syncMedia = (t: number, isPlaying: boolean, proj: ProjectData) => {
      const o = optsRef.current;
      const soloActive = proj.tracks.some((tr) => tr.solo);
      const active = new Map<string, { clip: TimelineClip; trackVol: number; audible: boolean }>();
      for (const clip of proj.clips) {
        if (!clip.assetId) continue;
        // Pre-roll window: start buffering clips that begin within the next 2.5 s
        const near = t >= clip.start - 2.5 && t <= clip.start + clip.duration;
        const el = mediaRef.current.get(clip.assetId);
        if (near && el instanceof HTMLMediaElement && el.preload !== 'auto') {
          el.preload = 'auto';
        }
        if (t < clip.start || t >= clip.start + clip.duration) continue;
        const track = proj.tracks.find((tr) => tr.id === clip.trackId);
        if (track?.hidden && (clip.kind === 'video' || clip.kind === 'image')) continue;
        const audible = Boolean(
          o.withAudio && track && !track.muted && (!soloActive || track.solo) && !clip.audio.muted,
        );
        const prev = active.get(clip.assetId);
        // When two clips share an asset at the same time, the audible one controls the element.
        if (!prev || (!prev.audible && audible)) {
          active.set(clip.assetId, { clip, trackVol: track?.volume ?? 1, audible });
        }
      }

      for (const [assetId, el] of mediaRef.current.entries()) {
        if (!(el instanceof HTMLMediaElement)) continue;
        const entry = active.get(assetId);
        if (!entry) {
          if (!el.paused) el.pause();
          continue;
        }
        const { clip, trackVol, audible } = entry;
        const target = mediaTimeFor(clip, t);
        const fps = proj.fps || 30;
        // While playing, tolerate small drift (seeking stutters); paused, be frame accurate.
        const tolerance = isPlaying ? (clip.reversed ? 2 / fps : 0.3) : 0.5 / fps;
        if (!el.seeking && el.readyState >= 1 && Math.abs(el.currentTime - target) > tolerance) {
          try {
            el.currentTime = target;
          } catch {
            /* metadata not ready */
          }
        }
        const rate = Math.max(0.25, Math.min(4, clip.speed || 1));
        if (Math.abs(el.playbackRate - rate) > 0.01) el.playbackRate = rate;

        const forceMuted = mutedFallbackRef.current.has(assetId);
        el.muted = !audible || forceMuted;
        el.volume = audible ? Math.max(0, Math.min(1, (clip.audio.volume ?? 1) * trackVol)) : 0;
        if (audible && !forceMuted) {
          try {
            audioEngine.attachMediaElement(clip.id, el, clip.audio, trackVol);
            audioEngine.updateClipDsp(clip.id, clip.audio, trackVol);
          } catch {
            /* native volume fallback */
          }
        }

        const shouldPlay = isPlaying && !clip.frozen && !clip.reversed;
        if (shouldPlay && el.paused && el.readyState >= 2) {
          el.play().catch((err: unknown) => {
            // Autoplay policy: retry muted so the picture keeps moving.
            if (err instanceof DOMException && err.name === 'NotAllowedError' && !el.muted) {
              mutedFallbackRef.current.add(assetId);
              el.muted = true;
              void el.play().catch(() => {});
            }
          });
        } else if (shouldPlay && el.paused && el.readyState < 2) {
          if (el.networkState === HTMLMediaElement.NETWORK_IDLE || el.preload !== 'auto') {
            el.preload = 'auto';
          }
        } else if (!shouldPlay && !el.paused) {
          el.pause();
        }
        // Android WebView / Safari: a paused element loaded with preload=metadata may never decode a
        // frame, which leaves the preview black. Prime it once with a muted play → pause.
        if (!shouldPlay && el instanceof HTMLVideoElement && el.readyState < 2 && !primedRef.current.has(assetId)) {
          primedRef.current.add(assetId);
          el.preload = 'auto';
          const wasMuted = el.muted;
          el.muted = true;
          el.play()
            .then(() => {
              if (!useEditorStore.getState().playing) el.pause();
              el.muted = wasMuted;
              try {
                el.currentTime = target;
              } catch {
                /* ignore */
              }
              dirtyRef.current = true;
            })
            .catch(() => {
              el.muted = wasMuted;
            });
        }
      }
      return active;
    };

    const visualSources = (
      active: Map<string, { clip: TimelineClip }>,
      isPlaying: boolean,
    ): Map<string, MediaSource> => {
      const out = new Map<string, MediaSource>();
      for (const assetId of active.keys()) {
        const el = mediaRef.current.get(assetId);
        if (!el) continue;
        if (el instanceof HTMLImageElement) {
          if (el.complete && el.naturalWidth > 0) out.set(assetId, el);
          continue;
        }
        if (!(el instanceof HTMLVideoElement)) continue;
        const ready = el.readyState >= 2 && el.videoWidth > 0 && !el.seeking;
        if (ready) {
          // Keep a small "last good frame" so cuts and seeks never flash black.
          if (!isPlaying || frameCounter % 8 === 0) {
            let hold = holdRef.current.get(assetId);
            if (!hold) {
              hold = document.createElement('canvas');
              holdRef.current.set(assetId, hold);
            }
            const ratio = el.videoWidth / Math.max(1, el.videoHeight);
            const hw = Math.min(960, el.videoWidth);
            const hh = Math.max(1, Math.round(hw / ratio));
            if (hold.width !== hw || hold.height !== hh) {
              hold.width = hw;
              hold.height = hh;
            }
            try {
              hold.getContext('2d')?.drawImage(el, 0, 0, hw, hh);
            } catch {
              /* tainted or not ready */
            }
          }
          out.set(assetId, el);
        } else {
          const hold = holdRef.current.get(assetId);
          if (hold && hold.width > 1) out.set(assetId, hold);
        }
      }
      return out;
    };

    const draw = (t: number, active: Map<string, { clip: TimelineClip }>, isPlaying: boolean) => {
      const o = optsRef.current;
      const canvas = o.canvasRef.current;
      if (!canvas || !o.renderEnabled) return;
      const st = useEditorStore.getState();
      const proj = st.project;
      const scale = previewScale(st.settings.hardware.previewQuality);
      const maxW = o.maxCanvasWidth ?? 1920;
      let w = Math.max(160, Math.round(proj.width * scale));
      let h = Math.max(90, Math.round(proj.height * scale));
      if (w > maxW) {
        h = Math.round((h * maxW) / w);
        w = maxW;
      }
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      const ctx = canvas.getContext('2d', { alpha: false });
      if (!ctx) return;
      renderFrame(ctx, proj, t, visualSources(active, isPlaying), {
        selectedClipId: o.selectedClipId ?? undefined,
        activeStroke: o.activeStrokeRef?.current ?? undefined,
      });
    };

    const tick = (now: number) => {
      const o = optsRef.current;
      const st = useEditorStore.getState();
      const dt = Math.min(0.1, Math.max(0, (now - lastTs) / 1000));
      lastTs = now;
      frameCounter++;

      let t = st.playhead;
      if (st.playing && o.isClockMaster) {
        const end = st.project.clips.reduce((acc, c) => Math.max(acc, c.start + c.duration), 0);
        const stopAt = st.project.outPoint && st.project.outPoint > t ? st.project.outPoint : end;
        t = st.playhead + dt;
        if (end <= 0 || t >= stopAt) {
          st.setPlaying(false);
          t = Math.min(t, Math.max(0, stopAt));
        }
        st.setPlayhead(t);
      }

      const changed = Math.abs(t - lastPlayhead) > 1e-6;
      lastPlayhead = t;
      const isPlaying = st.playing;
      if (isPlaying || changed || dirtyRef.current) {
        const active = syncMedia(t, isPlaying, st.project);
        draw(t, active, isPlaying);
        dirtyRef.current = false;
      }
      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  return markDirtyRef.current;
}

