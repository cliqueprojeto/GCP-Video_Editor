/**
 * Real-time preview engine shared by the editor preview and the detached (second monitor) preview.
 *
 * Stability guarantees (v1.4):
 *  - media elements live in a real non-degenerate DOM host (160x90, opacity 0.002) inside the
 *    viewport so WebKitGTK/GStreamer, WebView2, WKWebView and Android WebView never evict textures;
 *  - crossOrigin="anonymous" is ONLY set for remote cross-origin http(s) URLs (never on Tauri
 *    asset://, http://asset.localhost, blob: or data:);
 *  - paused edits (sliders, colors, masks, clip clicks, splitter resize) NEVER re-seek a video
 *    whose playhead target has not changed — eliminating the #1 cause of black preview flashes;
 *  - a fast 16x9 pixel probe prevents blank/black post-seek frames from overwriting the cached
 *    last-good hold canvas, while requestVideoFrameCallback + multi-stage repaints capture the
 *    exact moment GStreamer/GPU presents the decoded frame;
 *  - audio-only decodes (videoWidth === 0), stalled decoders, or persistent black frames
 *    automatically trigger the FFmpeg compatibility transcoder AND fetch an instant paused frame
 *    via `extract_frame_jpeg` on Desktop so the preview NEVER gets stuck black.
 */
import { useEffect, useRef } from 'react';
import type { DrawingStroke, MediaAsset, ProjectData, TimelineClip } from '../types/editor';
import { renderFrame, type MediaSource } from './compositor';
import { audioEngine } from './audioEngine';
import { useEditorStore } from '../store/editorStore';
import { previewScale, isLowSpecMachine } from './hardwareTuning';
import { isAndroid, isTauri } from './platform';

type MediaEl = HTMLVideoElement | HTMLImageElement | HTMLAudioElement;

type VideoWithVfc = HTMLVideoElement & {
  requestVideoFrameCallback?: (cb: () => void) => number;
  cancelVideoFrameCallback?: (id: number) => void;
};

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
export function getHiddenMediaHost(): HTMLDivElement {
  if (hiddenHost && document.body.contains(hiddenHost)) return hiddenHost;
  hiddenHost = document.createElement('div');
  hiddenHost.setAttribute('aria-hidden', 'true');
  // Non-degenerate size inside the viewport so WebKitGTK/GStreamer and Android WebView
  // keep video surfaces active and never drop frames due to 2x2 occlusion throttling.
  Object.assign(hiddenHost.style, {
    position: 'fixed',
    left: '0',
    bottom: '0',
    width: '160px',
    height: '90px',
    overflow: 'hidden',
    opacity: '0.002',
    pointerEvents: 'none',
    zIndex: '-1',
  } satisfies Partial<CSSStyleDeclaration>);
  document.body.appendChild(hiddenHost);
  return hiddenHost;
}

/** True only for remote cross-origin http(s) URLs; local/Tauri/blob/data URLs must stay un-CORS'd. */
export function needsCrossOrigin(src: string): boolean {
  if (!/^https?:\/\//i.test(src)) return false;
  try {
    const u = new URL(src);
    if (u.hostname === 'asset.localhost' || u.hostname === 'tauri.localhost') return false;
    if (typeof window !== 'undefined' && u.origin === window.location.origin) return false;
    return true;
  } catch {
    return false;
  }
}

let probeCanvas: HTMLCanvasElement | null = null;
let probeCtx: CanvasRenderingContext2D | null = null;

/** Fast (<0.03ms) 16x9 pixel check to detect unpresented/blank black WebView video textures. */
export function isFrameNonBlack(src: CanvasImageSource): boolean {
  try {
    if (!probeCanvas) {
      probeCanvas = document.createElement('canvas');
      probeCanvas.width = 16;
      probeCanvas.height = 9;
      probeCtx = probeCanvas.getContext('2d', { willReadFrequently: true });
    }
    if (!probeCtx) return true;
    probeCtx.clearRect(0, 0, 16, 9);
    probeCtx.drawImage(src, 0, 0, 16, 9);
    const data = probeCtx.getImageData(0, 0, 16, 9).data;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i] > 4 || data[i + 1] > 4 || data[i + 2] > 4) return true;
    }
    return false;
  } catch {
    // Tainted cross-origin stream: assume frame is valid.
    return true;
  }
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
  const holdGoodRef = useRef<Set<string>>(new Set());
  const hasRealVideoFrameRef = useRef<Set<string>>(new Set());
  const primedRef = useRef<Set<string>>(new Set());
  const reportedRef = useRef<Set<string>>(new Set());
  const lastSeekTargetRef = useRef<Map<string, number>>(new Map());
  const lastSeekAtRef = useRef<Map<string, number>>(new Map());
  const waitingSinceRef = useRef<Map<string, number>>(new Map());
  const blackSinceRef = useRef<Map<string, number>>(new Map());
  const ffmpegFetchKeyRef = useRef<Map<string, string>>(new Map());
  const timersRef = useRef<Set<number>>(new Set());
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
    const host = getHiddenMediaHost();
    const scheduleBurst = () => {
      dirtyRef.current = true;
      for (const delay of [45, 140, 320]) {
        const id = window.setTimeout(() => {
          timersRef.current.delete(id);
          dirtyRef.current = true;
        }, delay);
        timersRef.current.add(id);
      }
    };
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
        lastSeekTargetRef.current.delete(id);
        lastSeekAtRef.current.delete(id);
        waitingSinceRef.current.delete(id);
        blackSinceRef.current.delete(id);
        primedRef.current.delete(id);
        if (!asset) {
          // Asset removed completely: drop hold cache and undecodable flag.
          holdRef.current.delete(id);
          holdGoodRef.current.delete(id);
          hasRealVideoFrameRef.current.delete(id);
          reportedRef.current.delete(id);
          ffmpegFetchKeyRef.current.delete(id);
        } else {
          // src upgraded (e.g., proxy finished): keep holdRef visible until new stream paints!
          reportedRef.current.delete(id);
          hasRealVideoFrameRef.current.delete(id);
          ffmpegFetchKeyRef.current.delete(id);
        }
      }
    }

    for (const asset of project.assets) {
      if (map.has(asset.id) || !asset.src || asset.missing) continue;
      let el: MediaEl;
      if (asset.kind === 'image') {
        const img = new Image();
        if (needsCrossOrigin(asset.src)) img.crossOrigin = 'anonymous';
        img.decoding = 'async';
        img.onload = markDirty;
        img.src = asset.src;
        el = img;
      } else {
        const media = document.createElement(asset.kind === 'video' ? 'video' : 'audio');
        if (needsCrossOrigin(asset.src)) media.crossOrigin = 'anonymous';
        media.preload = 'metadata';
        media.muted = true;
        if (media instanceof HTMLVideoElement) {
          media.playsInline = true;
          media.disablePictureInPicture = true;
          Object.assign(media.style, {
            position: 'absolute',
            inset: '0',
            width: '160px',
            height: '90px',
            objectFit: 'contain',
          } satisfies Partial<CSSStyleDeclaration>);
          // Hook requestVideoFrameCallback whenever available so every presented frame triggers repaint.
          const vfc = media as VideoWithVfc;
          const watchVfc = () => {
            if (!vfc.requestVideoFrameCallback || !map.has(asset.id)) return;
            vfc.requestVideoFrameCallback(() => {
              dirtyRef.current = true;
              if (map.get(asset.id) === media) watchVfc();
            });
          };
          watchVfc();
        }
        media.addEventListener('loadedmetadata', () => {
          scheduleBurst();
          if (
            media instanceof HTMLVideoElement &&
            media.videoWidth === 0 &&
            !reportedRef.current.has(asset.id)
          ) {
            // Audio track loaded without any decodable video stream (classic WebKitGTK missing codec).
            const checkId = window.setTimeout(() => {
              timersRef.current.delete(checkId);
              if (media.videoWidth === 0 && !reportedRef.current.has(asset.id)) {
                reportedRef.current.add(asset.id);
                optsRef.current.onUndecodable?.(asset.id);
              }
            }, 600);
            timersRef.current.add(checkId);
          }
        });
        media.addEventListener('loadeddata', scheduleBurst);
        media.addEventListener('seeked', scheduleBurst);
        media.addEventListener('canplay', scheduleBurst);
        media.addEventListener('canplaythrough', markDirty);
        media.addEventListener('playing', markDirty);
        media.addEventListener('resize', scheduleBurst);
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

  // Cleanup all elements & timers on unmount
  useEffect(() => {
    const map = mediaRef.current;
    const timers = timersRef.current;
    return () => {
      for (const id of timers) window.clearTimeout(id);
      timers.clear();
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
      lastSeekTargetRef.current.clear();
      dirtyRef.current = true;
    }
  }, [playing, opts.withAudio]);

  // ------------------------------------------------------------ main loop
  useEffect(() => {
    let raf = 0;
    let lastTs = performance.now();
    let lastPlayhead = -1;
    let frameCounter = 0;

    const requestNativeFrameFallback = (asset: MediaAsset, targetTime: number) => {
      if (!isTauri() || isAndroid()) return;
      const diskPath = asset.proxyPath || asset.localPath;
      if (!diskPath) return;
      if (!useEditorStore.getState().hardwareDetected.ffmpegAvailable) return;
      const quant = Math.round(Math.max(0, targetTime) * 4) / 4; // 250ms bucket
      const key = `${diskPath}|${quant.toFixed(2)}`;
      if (ffmpegFetchKeyRef.current.get(asset.id) === key) return;
      ffmpegFetchKeyRef.current.set(asset.id, key);
      void import('@tauri-apps/api/core')
        .then(({ invoke }) =>
          invoke<string>('extract_frame_jpeg', {
            path: diskPath,
            timeSec: quant,
            maxWidth: 960,
          }),
        )
        .then((dataUrl) => {
          if (!dataUrl) return;
          const img = new Image();
          img.onload = () => {
            let hold = holdRef.current.get(asset.id);
            if (!hold) {
              hold = document.createElement('canvas');
              holdRef.current.set(asset.id, hold);
            }
            const hw = Math.max(2, img.naturalWidth);
            const hh = Math.max(2, img.naturalHeight);
            if (hold.width !== hw || hold.height !== hh) {
              hold.width = hw;
              hold.height = hh;
            }
            hold.getContext('2d')?.drawImage(img, 0, 0, hw, hh);
            holdGoodRef.current.add(asset.id);
            dirtyRef.current = true;
          };
          img.src = dataUrl;
        })
        .catch(() => {
          /* FFmpeg unavailable or file unreadable */
        });
    };

    const syncMedia = (t: number, isPlaying: boolean, proj: ProjectData, now: number) => {
      const o = optsRef.current;
      const soloActive = proj.tracks.some((tr) => tr.solo);
      const active = new Map<string, { clip: TimelineClip; trackVol: number; audible: boolean }>();
      for (const clip of proj.clips) {
        if (!clip.assetId) continue;
        // Pre-roll window: start buffering clips that begin within the next 3 s
        const near = t >= clip.start - 3 && t <= clip.start + clip.duration;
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
        if (!prev || (!prev.audible && audible)) {
          active.set(clip.assetId, { clip, trackVol: track?.volume ?? 1, audible });
        }
      }

      for (const [assetId, el] of mediaRef.current.entries()) {
        if (!(el instanceof HTMLMediaElement)) continue;
        const entry = active.get(assetId);
        if (!entry) {
          if (!el.paused) el.pause();
          waitingSinceRef.current.delete(assetId);
          continue;
        }
        const { clip, trackVol, audible } = entry;
        const rawTarget = mediaTimeFor(clip, t);
        const dur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : 0;
        const target = dur > 0 ? Math.min(Math.max(0, rawTarget), Math.max(0, dur - 0.03)) : Math.max(0, rawTarget);
        const fps = proj.fps || 30;

        if (isPlaying) {
          // While playing, tolerate small drift (Android MediaCodec / GStreamer stutter on frequent seeks).
          const tolerance = clip.reversed ? 2 / fps : isAndroid() ? 0.45 : 0.35;
          if (!el.seeking && el.readyState >= 1 && Math.abs(el.currentTime - target) > tolerance) {
            try {
              el.currentTime = target;
              lastSeekTargetRef.current.set(assetId, target);
              lastSeekAtRef.current.set(assetId, now);
            } catch {
              /* metadata not ready */
            }
          }
        } else {
          // Paused: ONLY seek when the playhead target actually moved!
          // Touching sliders, colors, masks, or clicking clips never re-seeks the video.
          const prevTarget = lastSeekTargetRef.current.get(assetId);
          const targetChanged = prevTarget === undefined || Math.abs(prevTarget - target) > 0.005;
          const pausedTolerance = Math.max(0.05, 1.5 / fps);
          if (
            targetChanged &&
            !el.seeking &&
            el.readyState >= 1 &&
            Math.abs(el.currentTime - target) > pausedTolerance
          ) {
            try {
              el.currentTime = target;
              lastSeekTargetRef.current.set(assetId, target);
              lastSeekAtRef.current.set(assetId, now);
            } catch {
              /* metadata not ready */
            }
          } else if (targetChanged && el.readyState >= 1) {
            lastSeekTargetRef.current.set(assetId, target);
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

        // Prime paused video on WebKitGTK / Safari / Android WebView if stuck before HAVE_CURRENT_DATA.
        if (
          !shouldPlay &&
          el instanceof HTMLVideoElement &&
          el.readyState < 2 &&
          !primedRef.current.has(assetId)
        ) {
          primedRef.current.add(assetId);
          el.preload = 'auto';
          const wasMuted = el.muted;
          el.muted = true;
          el.play()
            .then(() => {
              if (!useEditorStore.getState().playing) el.pause();
              el.muted = wasMuted;
              try {
                if (Math.abs(el.currentTime - target) > 0.05) el.currentTime = target;
              } catch {
                /* ignore */
              }
              dirtyRef.current = true;
            })
            .catch(() => {
              el.muted = wasMuted;
            });
        }

        // Detect stalled / undecodable video tracks (no `error` event fired) and trigger compat transcoder.
        if (el instanceof HTMLVideoElement) {
          const undecodableNow = el.readyState < 2 || el.videoWidth === 0;
          if (undecodableNow) {
            const first = waitingSinceRef.current.get(assetId) ?? now;
            waitingSinceRef.current.set(assetId, first);
            const asset = proj.assets.find((a) => a.id === assetId);
            if (!isPlaying && asset && now - first > 350) {
              requestNativeFrameFallback(asset, target);
            }
            if (now - first > 2800 && !reportedRef.current.has(assetId)) {
              reportedRef.current.add(assetId);
              optsRef.current.onUndecodable?.(assetId);
            }
          } else {
            waitingSinceRef.current.delete(assetId);
          }
        }
      }
      return active;
    };

    const visualSources = (
      active: Map<string, { clip: TimelineClip }>,
      proj: ProjectData,
      t: number,
      isPlaying: boolean,
      now: number,
    ): { sources: Map<string, MediaSource>; needsRetry: boolean } => {
      const out = new Map<string, MediaSource>();
      let needsRetry = false;
      for (const [assetId, entry] of active.entries()) {
        const el = mediaRef.current.get(assetId);
        if (!el) continue;
        if (el instanceof HTMLImageElement) {
          if (el.complete && el.naturalWidth > 0) out.set(assetId, el);
          continue;
        }
        if (!(el instanceof HTMLVideoElement)) continue;

        const ready = el.readyState >= 2 && el.videoWidth > 0 && !el.seeking;
        const seekAge = now - (lastSeekAtRef.current.get(assetId) ?? 0);
        const hold = holdRef.current.get(assetId);
        const hasGoodHold = Boolean(hold && hold.width > 1 && holdGoodRef.current.has(assetId));

        if (ready) {
          const checkFrame = !isPlaying || seekAge < 450 || frameCounter % 10 === 0;
          const nonBlack = checkFrame ? isFrameNonBlack(el) : true;

          if (nonBlack) {
            hasRealVideoFrameRef.current.add(assetId);
            blackSinceRef.current.delete(assetId);
            // Only overwrite hold cache with verified non-black frames; cap size on low-RAM/CPU-only PCs.
            const lowSpec = isLowSpecMachine({
              ...useEditorStore.getState().hardwareDetected,
              isAndroid: isAndroid(),
            });
            const holdInterval = lowSpec ? 14 : 6;
            if (!isPlaying || frameCounter % holdInterval === 0 || !hasGoodHold) {
              let hCanvas = hold;
              if (!hCanvas) {
                hCanvas = document.createElement('canvas');
                holdRef.current.set(assetId, hCanvas);
              } else {
                // Refresh LRU order
                holdRef.current.delete(assetId);
                holdRef.current.set(assetId, hCanvas);
              }
              const maxHoldCount = lowSpec ? 3 : 8;
              while (holdRef.current.size > maxHoldCount) {
                const oldestKey = holdRef.current.keys().next().value;
                if (!oldestKey || active.has(oldestKey)) break;
                const oldCanvas = holdRef.current.get(oldestKey);
                if (oldCanvas) {
                  oldCanvas.width = 1;
                  oldCanvas.height = 1;
                }
                holdRef.current.delete(oldestKey);
                holdGoodRef.current.delete(oldestKey);
              }
              const ratio = el.videoWidth / Math.max(1, el.videoHeight);
              const maxHoldW = lowSpec ? 540 : 960;
              const hw = Math.min(maxHoldW, el.videoWidth);
              const hh = Math.max(1, Math.round(hw / ratio));
              if (hCanvas.width !== hw || hCanvas.height !== hh) {
                hCanvas.width = hw;
                hCanvas.height = hh;
              }
              try {
                hCanvas.getContext('2d')?.drawImage(el, 0, 0, hw, hh);
                holdGoodRef.current.add(assetId);
              } catch {
                /* tainted or not ready */
              }
            }
            out.set(assetId, el);
          } else {
            // Video element painted pure black: likely WebKitGTK/GStreamer texture not uploaded yet.
            const firstBlack = blackSinceRef.current.get(assetId) ?? now;
            blackSinceRef.current.set(assetId, firstBlack);
            const blackDuration = now - firstBlack;

            if (hasGoodHold && hold && (seekAge < 550 || blackDuration < 1200)) {
              // Keep displaying the last good frame instead of flashing black!
              out.set(assetId, hold);
              if (seekAge < 550) needsRetry = true;
            } else if (hasGoodHold && hold && !hasRealVideoFrameRef.current.has(assetId)) {
              // We have a native FFmpeg frame in hold while WebView still draws black.
              out.set(assetId, hold);
            } else {
              out.set(assetId, el);
            }

            // On desktop while paused, fetch the exact FFmpeg frame so scrubbing never stays black.
            if (!isPlaying && blackDuration > 380) {
              const asset = proj.assets.find((a) => a.id === assetId);
              if (asset) requestNativeFrameFallback(asset, mediaTimeFor(entry.clip, t));
            }
            // If WebView NEVER produced a real non-black frame after 2.4s, auto-transcode!
            if (
              blackDuration > 2400 &&
              !hasRealVideoFrameRef.current.has(assetId) &&
              !reportedRef.current.has(assetId)
            ) {
              reportedRef.current.add(assetId);
              optsRef.current.onUndecodable?.(assetId);
            }
          }
        } else {
          // Video is currently seeking or buffering: hold last good frame and keep polling cleanly.
          if (hold && hold.width > 1) {
            out.set(assetId, hold);
          }
          if (el.seeking || el.readyState < 2) {
            needsRetry = true;
          }
        }
      }
      return { sources: out, needsRetry };
    };

    const draw = (
      t: number,
      active: Map<string, { clip: TimelineClip }>,
      isPlaying: boolean,
      now: number,
    ): boolean => {
      const o = optsRef.current;
      const canvas = o.canvasRef.current;
      if (!canvas || !o.renderEnabled) return false;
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
      if (!ctx) return false;
      const { sources, needsRetry } = visualSources(active, proj, t, isPlaying, now);
      renderFrame(ctx, proj, t, sources, {
        selectedClipId: o.selectedClipId ?? undefined,
        activeStroke: o.activeStrokeRef?.current ?? undefined,
      });
      return needsRetry;
    };

    let lastRenderAt = 0;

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
        // On low-RAM / no-dedicated-GPU PCs, pace playback compositing to project FPS (e.g. 30fps or 24fps)
        // instead of burning 2x CPU drawing duplicate frames at 60Hz!
        const lowSpec = isLowSpecMachine({ ...st.hardwareDetected, isAndroid: isAndroid() });
        const targetFps =
          st.settings.hardware.previewQuality === 'quarter'
            ? 24
            : Math.min(st.project.fps || 30, lowSpec ? 30 : 60);
        const minFrameInterval = isPlaying && lowSpec ? 1000 / Math.max(15, targetFps) : 0;
        const shouldDraw = !isPlaying || dirtyRef.current || now - lastRenderAt >= minFrameInterval - 2;

        if (shouldDraw) {
          const active = syncMedia(t, isPlaying, st.project, now);
          const needsRetry = draw(t, active, isPlaying, now);
          lastRenderAt = now;
          dirtyRef.current = needsRetry;
        }
      }
      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  return markDirtyRef.current;
}
