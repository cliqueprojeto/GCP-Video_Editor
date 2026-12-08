import { performanceStart, recordPreviewPerformance } from './previewPerformance';
import { indexClipIntervals } from './clipIntervals';
/**
 * Real-time preview engine shared by the editor preview and the detached (second monitor) preview.
 *
 * Desktop scrubbing coalesces seeks and keeps the last composition visible until
 * the decoder delivers the requested position. Android retains its texture recovery path.
 */
import { useEffect, useRef } from 'react';
import type { AudioDspConfig, DrawingStroke, MediaAsset, ProjectData, TimelineClip } from '../types/editor';
import { renderFrame, type MediaSource } from './compositor';
import { audioEngine, computeClipGainEnvelope } from './audioEngine';
import {
  computeAutoDuckingMultiplier,
  estimateClipNormalizeGain,
  getCachedDynamicsEnvelope,
  getDynamicsEnvelopeMap,
  prefetchDynamicsEnvelope,
} from './audioDynamics';
import { useEditorStore } from '../store/editorStore';
import {
  previewScale,
  previewMaxEdge,
  previewChromaKeyWidth,
  isLowSpecMachine,
} from './hardwareTuning';
import { setChromaKeyQuality } from './chromaKey';
import { isAndroid, isTauri } from './platform';
import { FRAME_SEEK_EPSILON } from './frameGrid';
import { diskPathToUrl } from './mediaResolver';
import { NativeFrameClient, frameIndex, specKey, type NativeSpec } from './nativeFrames';

type MediaEl = HTMLVideoElement | HTMLImageElement | HTMLAudioElement;

type VideoWithVfc = HTMLVideoElement & {
  requestVideoFrameCallback?: (cb: (now: number, metadata: { mediaTime: number }) => void) => number;
  cancelVideoFrameCallback?: (id: number) => void;
};

export interface PlaybackEngineOptions {
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
  viewportRef: React.RefObject<HTMLElement | null>;
  /** Advances the playhead and plays audio (editor window). The detached window only draws. */
  isClockMaster: boolean;
  withAudio: boolean;
  /** When false the canvas is not drawn (preview detached to another window). */
  renderEnabled: boolean;
  selectedClipId?: string | null;
  activeStrokeRef?: React.RefObject<DrawingStroke | null>;
  /** Report media that cannot be decoded (editor window converts it automatically). */
  onUndecodable?: (assetId: string) => void;
  /** Asks for the audio-only copy of a video (native engine plays sound from it). */
  onNeedAudio?: (assetId: string) => void;
  /** A native source is read from its original file: the editor may build an editing copy. */
  onNeedOptimize?: (assetId: string) => void;
  maxCanvasEdge?: number;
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

/** True for remote cross-origin http(s) URLs and for Windows asset URLs; other local/blob/data URLs stay un-CORS'd. */
export function needsCrossOrigin(src: string): boolean {
  if (!/^https?:\/\//i.test(src)) return false;
  try {
    const u = new URL(src);
    // Windows (WebView2) serves local files from another origin than the app: without CORS the
    // preview canvas becomes "tainted" and can no longer be read (frame checks, chroma key,
    // snapshots). Tauri's asset protocol answers with the CORS header, so opt in there.
    if (u.hostname === 'asset.localhost') return /Windows/i.test(navigator.userAgent);
    if (u.hostname === 'tauri.localhost') return false;
    if (typeof window !== 'undefined' && u.origin === window.location.origin) return false;
    return true;
  } catch {
    return false;
  }
}

/**
 * True only when the clip requires WebAudio DSP processing (or >100% gain boost).
 * Plain clips (including volume <= 100%, fadeIn/fadeOut, and auto-ducking attenuation)
 * play directly via native hardware `<video>`/`<audio>`, eliminating WebKitGTK/GStreamer
 * WebAudio buffer latency (~0.5–1.0s) and A/V clock deadlocks.
 */
export function hasActiveAudioDsp(dsp?: AudioDspConfig, effectiveGain = 1): boolean {
  if (effectiveGain > 1.01) return true;
  if (!dsp) return false;
  if ((dsp.volume ?? 1) > 1.01) return true;
  if (Math.abs(dsp.pan ?? 0) > 0.02) return true;
  if (Math.abs(dsp.pitch ?? 0) > 0.05) return true;
  if ((dsp.noiseReduction ?? 0) > 0.5) return true;
  if (dsp.voiceIsolation) return true;
  if ((dsp.highPassHz ?? 0) > 5) return true;
  if ((dsp.lowPassHz ?? 20000) < 19500) return true;
  if (dsp.eqPreset && dsp.eqPreset !== 'flat') return true;
  if (Array.isArray(dsp.eqBands) && dsp.eqBands.some((band) => Math.abs(band) > 0.1)) return true;
  if (dsp.reverbPreset && dsp.reverbPreset !== 'none' && (dsp.reverbMix ?? 0) > 0.5) return true;
  if (dsp.compressor) return true;
  if ((dsp.echoMix ?? 0) > 0.5) return true;
  return false;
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

/**
 * Tears a decoder down. On WebKitGTK this stops a whole GStreamer pipeline on the main thread
 * (tens of milliseconds), so during playback it is never done at a cut: see `parkReader`.
 */
function destroyElement(element: MediaEl) {
  if (element instanceof HTMLMediaElement) {
    element.pause();
    element.removeAttribute('src');
    element.load();
  }
  element.remove();
}

function releaseMedia(clipId: string, element: MediaEl) {
  audioEngine.detachClip(clipId);
  destroyElement(element);
}

/**
 * Finds cuts where the next clip simply continues the same file (a split made at the needle,
 * with any effect or transition on either side). The decoder keeps running across those cuts.
 */
export function findContinuations(clips: TimelineClip[], fps: number): Map<string, string> {
  const out = new Map<string, string>();
  const frame = 1 / Math.max(1, fps || 30);
  const byTrack = new Map<string, TimelineClip[]>();
  for (const clip of clips) {
    if (!clip.assetId || clip.reversed || clip.frozen) continue;
    if (clip.kind !== 'video' && clip.kind !== 'audio') continue;
    const list = byTrack.get(clip.trackId);
    if (list) list.push(clip);
    else byTrack.set(clip.trackId, [clip]);
  }
  for (const list of byTrack.values()) {
    list.sort((a, b) => a.start - b.start);
    for (let i = 1; i < list.length; i++) {
      const prev = list[i - 1];
      const next = list[i];
      const speed = prev.speed || 1;
      if (prev.assetId !== next.assetId || speed !== (next.speed || 1)) continue;
      if (Math.abs(prev.start + prev.duration - next.start) > frame * 0.6) continue;
      const prevMediaEnd = (prev.trimStart || 0) + prev.duration * speed;
      if (Math.abs(prevMediaEnd - (next.trimStart || 0)) > frame * 1.5) continue;
      out.set(next.id, prev.id);
    }
  }
  return out;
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

/**
 * True when a paused reader shows the requested position. Engines snap a completed seek to the
 * file's own time base (macOS AVFoundation reports 0.2021 for 0.201), so once the seek for this
 * target has finished, anything within half a frame is that frame.
 */
function landedOn(element: HTMLMediaElement, target: number, seekTarget: number | undefined, fps: number): boolean {
  const delta = Math.abs(element.currentTime - target);
  if (delta <= 0.001) return true;
  return !element.seeking && seekTarget !== undefined && Math.abs(seekTarget - target) <= 0.0005 &&
    delta < Math.min(0.02, 0.5 / Math.max(1, fps));
}

/**
 * True when the clip asks for the very end of its file and the reader already got there.
 * Calling play() on an ended element restarts it from 0 (macOS WebKit does so even before
 * `ended` is reported), which kept the needle on the last frame while the file replayed.
 */
function atMediaEnd(element: HTMLMediaElement, clip: TimelineClip, time: number, fps: number): boolean {
  const duration = element.duration;
  if (!Number.isFinite(duration) || duration <= 0 || clip.reversed || clip.frozen) return false;
  const margin = 2 / Math.max(1, fps);
  return element.ended || (mediaTimeFor(clip, time) >= duration - margin &&
    element.currentTime >= duration - margin);
}

function seekTarget(element: HTMLMediaElement, clip: TimelineClip, time: number, mobile: boolean): number {
  // Land inside the requested frame, never on the edge of the previous one.
  const target = mediaTimeFor(clip, time) + (clip.reversed || clip.frozen ? 0 : FRAME_SEEK_EPSILON);
  const duration = element.duration;
  return Number.isFinite(duration) && duration > 0
    ? Math.min(target, Math.max(0, duration - (mobile ? 0.03 : 0.001)))
    : target;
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
  const pendingSeekRef = useRef<WeakMap<HTMLMediaElement, number>>(new WeakMap());
  const dspElementsRef = useRef<WeakSet<HTMLMediaElement>>(new WeakSet());
  const waitingSinceRef = useRef<Map<string, number>>(new Map());
  const blackSinceRef = useRef<Map<string, number>>(new Map());
  const ffmpegFetchKeyRef = useRef<Map<string, string>>(new Map());
  const presentedFrames = useRef(new WeakMap<HTMLVideoElement, number>());
  const lastCallbackAt = useRef(new WeakMap<HTMLVideoElement, number>());
  const viewportSize = useRef({ width: 0, height: 0 });
  const dirtyRef = useRef(true);
  const mutedFallbackRef = useRef<Set<string>>(new Set());
  /** Idle decoders kept open so the next clip of the same file only needs a seek. */
  const parkedRef = useRef<{ src: string; element: HTMLMediaElement }[]>([]);
  const prewarmedRef = useRef<Set<string>>(new Set());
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

  useEffect(() => {
    const viewport = opts.viewportRef.current;
    if (!viewport) return;
    const observer = new ResizeObserver(([entry]) => {
      viewportSize.current = entry.contentRect;
      dirtyRef.current = true;
    });
    observer.observe(viewport);
    return () => observer.disconnect();
  }, [opts.viewportRef, opts.renderEnabled]);

  // Media is opened by the playback loop for active clips and the next cuts.
  useEffect(() => {
    const map = mediaRef.current;
    return () => {
      for (const [clipId, element] of map) releaseMedia(clipId, element);
      map.clear();
      for (const parked of parkedRef.current) destroyElement(parked.element);
      parkedRef.current = [];
    };
  }, []);

  // Anything that changes the picture marks the frame dirty
  useEffect(() => {
    dirtyRef.current = true;
  }, [project, previewQuality, opts.selectedClipId, opts.renderEnabled]);

  // Resume Web Audio when playback starts (user gesture just happened) and pause sidebar CSS animations
  const playing = useEditorStore((s) => s.playing);
  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.classList.toggle('is-playing', playing);
    }
    if (playing && opts.withAudio) void audioEngine.resume();
    if (!playing) {
      for (const el of mediaRef.current.values()) {
        if (el instanceof HTMLMediaElement && !el.paused) el.pause();
      }
      lastSeekTargetRef.current.clear();
      dirtyRef.current = true;
    }
    return () => {
      if (typeof document !== 'undefined') {
        document.documentElement.classList.remove('is-playing');
      }
    };
  }, [playing, opts.withAudio]);

  // Keep chroma-key preview processing width aligned with preview quality (export sets 1920)
  useEffect(() => {
    setChromaKeyQuality(previewChromaKeyWidth(previewQuality));
  }, [previewQuality]);

  // ------------------------------------------------------------ main loop
  useEffect(() => {
    let raf = 0;
    let lastAdvanceAt = 0;
    let lastVideo: string | undefined;
    let lastVideoReader: MediaEl | undefined;
    let lastClockMovement = 0;
    let videoReady = false;
    let alignPrimary = true;
    let fallbackAt: number | undefined;
    let indexedProject: ProjectData | undefined;
    let queryClips = indexClipIntervals([]);
    let trackPriority = new Map<string, number>();
    let assets = new Map<string, MediaAsset>();
    let tracks = new Map<string, ProjectData['tracks'][number]>();
    let projectEnd = 0;
    let soloActive = false;
    let disposed = false;
    let nativeBusy = false;
    const mobile = isAndroid();
    const nativeFrames = new Map<string, number>();
    const pausedRetry = new WeakMap<HTMLMediaElement, number>();
    const recentFrames = new Map<string, HTMLCanvasElement>();
    let lastFrameStoredAt = -Infinity;
    const frameKey = (reader: HTMLVideoElement, target: number) =>
      `${reader.getAttribute('data-src')}
${target.toFixed(6)}`;
    const rememberFrame = (reader: HTMLVideoElement, target: number, now: number) => {
      const key = frameKey(reader, target);
      if (recentFrames.has(key) || now - lastFrameStoredAt < 64) return;
      const copy = document.createElement('canvas');
      const scale = Math.min(1, 640 / Math.max(reader.videoWidth, reader.videoHeight));
      copy.width = Math.max(1, Math.round(reader.videoWidth * scale));
      copy.height = Math.max(1, Math.round(reader.videoHeight * scale));
      const context = copy.getContext('2d');
      if (!context) return;
      try {
        context.drawImage(reader, 0, 0, copy.width, copy.height);
        if (recentFrames.size === 8) {
          const oldest = recentFrames.keys().next().value;
          if (oldest !== undefined) recentFrames.delete(oldest);
        }
        recentFrames.set(key, copy);
        lastFrameStoredAt = now;
      } catch {
        // The decoder can still present this frame directly on the next paint.
      }
    };
    const paintedSeek = new WeakMap<HTMLVideoElement, number>();
    const failedSources = new Set<string>();
    let lastMoveAt = 0;
    let seekStarted: number | undefined;
    const audioSettings = new WeakMap<HTMLMediaElement, { clipId: string; dsp: TimelineClip['audio']; volume: number }>();
    let lastPlayhead = -1;
    let wasPlaying = false;
    let frameCounter = 0;
    let naturalCut = false;
    let recoveringCut = false;
    /** Set by the stall watchdog: the next sync re-seeks the primary decoder even within tolerance. */
    let forceAlignPrimary = false;
    let lastKickAt = 0;
    /** Decoder time and moment of its last progress while the clock is stalled. */
    let stallMediaTime = -1;
    let stallProgressAt = 0;
    const playRequestedAt = new WeakMap<HTMLMediaElement, number>();
    let continuations = new Map<string, string>();
    let clipsById = new Map<string, TimelineClip>();

    // ---- native frame engine (desktop + FFmpeg): video pictures come from native decoder threads
    const native = new NativeFrameClient(() => {
      dirtyRef.current = true;
    });
    /** Decoder lane of each clip: a split keeps the lane (and the running decoder) of its origin. */
    let lanes = new Map<string, string>();
    /** Native video clips active at the last sync, with the spec of their source. */
    let nativeNow = new Map<string, NativeSpec>();
    let nativeKeys = new Set<string>();
    let lastRetainAt = 0;
    const audioUrls = new Map<string, string | null>();
    const audioRequested = new Set<string>();
    const optimizeRequested = new Set<string>();
    let gateClipId: string | undefined;
    /** A paused sound reader still has to reach the needle: keep the loop running. */
    let syncAgain = false;
    /** Audio copies whose playback stalled in this WebView: the clip sounds from its video file. */
    const brokenCopies = new Set<string>();
    let playStartedAt = 0;
    let gateStartedAt = 0;
    let masterClipId: string | undefined;
    let masterTime = -1;
    let masterProgressAt = 0;
    const debug = { mode: 'webview' as 'native' | 'webview', presented: 0, waiting: 0, native };
    (window as unknown as { __gcpPreview?: typeof debug }).__gcpPreview = debug;

    const nativeEnabled = () => {
      if (mobile || !isTauri()) return false;
      const state = useEditorStore.getState();
      return state.hardwareDetected.ffmpegAvailable && state.settings.hardware.previewEngine !== 'webview';
    };

    /** Native source of a visible video clip, or undefined when the WebView path is used. */
    const nativeSpecFor = (clip: TimelineClip, asset: MediaAsset | undefined): NativeSpec | undefined => {
      if (!asset || asset.kind !== 'video' || clip.kind !== 'video' || asset.missing) return undefined;
      const path = asset.proxyPath || asset.localPath;
      if (!path || native.hasFailed(path) || !nativeEnabled()) return undefined;
      if (!asset.proxyPath && !optimizeRequested.has(asset.id)) {
        optimizeRequested.add(asset.id);
        optsRef.current.onNeedOptimize?.(asset.id);
      }
      const state = useEditorStore.getState();
      const quality = state.settings.hardware.previewQuality;
      // Decode at a crisp preview size (capped at 1280px, or 960px on low-spec hardware) so
      // FFmpeg MJPEG + IPC + ImageBitmap decode stay comfortably faster than real-time even on
      // HiDPI monitors and multi-video timelines. Export always uses full original resolution.
      const { width, height } = viewportSize.current;
      const screenEdge = Math.max(width, height) * Math.min(1.5, window.devicePixelRatio || 1);
      const lowSpec = lowSpecNow();
      const cap = quality === 'quarter' ? 480 : quality === 'half' ? 720 : lowSpec ? 960 : 1280;
      const edge = Math.min(cap, [480, 640, 720, 960, 1280].find((step) => step >= screenEdge * 0.85) ?? cap);
      const rate = Math.max(1, Math.min(60, Math.round(state.project.fps || 30)));
      return { lane: lanes.get(clip.id) ?? clip.id, path, width: edge, height: edge, rate };
    };

    /** URL of the audio-only copy (null while it is resolved or built). */
    const audioSourceFor = (asset: MediaAsset): string | undefined => {
      if (asset.audioPath && brokenCopies.has(asset.audioPath)) return undefined;
      if (asset.audioPath) {
        const known = audioUrls.get(asset.audioPath);
        if (known !== undefined) return known ?? undefined;
        audioUrls.set(asset.audioPath, null);
        void diskPathToUrl(asset.audioPath).then((url) => {
          audioUrls.set(asset.audioPath!, url);
          dirtyRef.current = true;
        });
        return undefined;
      }
      if (!audioRequested.has(asset.id)) {
        audioRequested.add(asset.id);
        optsRef.current.onNeedAudio?.(asset.id);
      }
      return undefined;
    };

    const lowSpecNow = () =>
      isLowSpecMachine({ ...useEditorStore.getState().hardwareDetected, isAndroid: isAndroid() });

    const trimParked = (limit: number) => {
      while (parkedRef.current.length > limit) {
        const old = parkedRef.current.shift();
        // Off the current frame, so a pipeline shutdown never lands on a cut.
        if (old) window.setTimeout(() => destroyElement(old.element), 300);
      }
    };

    const clearClipState = (clipId: string) => {
      lastSeekTargetRef.current.delete(clipId);
      lastSeekAtRef.current.delete(clipId);
      waitingSinceRef.current.delete(clipId);
      blackSinceRef.current.delete(clipId);
      primedRef.current.delete(clipId);
      hasRealVideoFrameRef.current.delete(clipId);
      mutedFallbackRef.current.delete(clipId);
      ffmpegFetchKeyRef.current.delete(clipId);
      reportedRef.current.delete(clipId);
      prewarmedRef.current.delete(clipId);
      nativeFrames.delete(clipId);
    };

    /** A split clip keeps its running decoder: no reload, no seek, no pause at the cut. */
    const handOverContinuations = (t: number) => {
      for (const [nextId, prevId] of continuations) {
        const element = mediaRef.current.get(prevId);
        if (!element || mediaRef.current.has(nextId)) continue;
        const next = clipsById.get(nextId);
        if (!next || t < next.start || t >= next.start + next.duration) continue;
        mediaRef.current.delete(prevId);
        mediaRef.current.set(nextId, element);
        audioEngine.detachClip(prevId);
        const hold = holdRef.current.get(prevId);
        if (hold) {
          holdRef.current.delete(prevId);
          holdRef.current.set(nextId, hold);
        }
        for (const set of [holdGoodRef.current, hasRealVideoFrameRef.current, primedRef.current, mutedFallbackRef.current]) {
          if (set.delete(prevId)) set.add(nextId);
        }
        clearClipState(prevId);
        if (lastVideo === prevId) lastVideo = nextId;
      }
    };

    const requestNativeFrameFallback = (clipId: string, asset: MediaAsset, targetTime: number) => {
      if (nativeBusy || !isTauri() || mobile ||
          Object.keys(useEditorStore.getState().transcodingAssets).length > 0) return;
      const diskPath = asset.proxyPath || asset.localPath;
      if (!diskPath || !useEditorStore.getState().hardwareDetected.ffmpegAvailable) return;
      const target = Math.max(0, targetTime);
      const key = `${diskPath}|${target.toFixed(4)}`;
      if (ffmpegFetchKeyRef.current.get(clipId) === key) return;
      ffmpegFetchKeyRef.current.set(clipId, key);
      nativeBusy = true;
      const reader = mediaRef.current.get(clipId);
      void import('@tauri-apps/api/core')
        .then(({ invoke }) => invoke<string>('extract_frame_jpeg', { path: diskPath, timeSec: target, maxWidth: 640, exact: true }))
        .then(async (dataUrl) => {
          const image = new Image();
          image.src = dataUrl;
          await image.decode();
          if (disposed || mediaRef.current.get(clipId) !== reader) return;
          const state = useEditorStore.getState();
          const clip = state.project.clips.find((item) => item.id === clipId);
          if (!clip || state.playing || !(reader instanceof HTMLVideoElement) ||
              Math.abs(seekTarget(reader, clip, state.playhead, mobile) - target) > 0.001) return;
          const hold = holdRef.current.get(clipId) ?? document.createElement('canvas');
          hold.width = image.naturalWidth;
          hold.height = image.naturalHeight;
          hold.getContext('2d')?.drawImage(image, 0, 0);
          holdRef.current.set(clipId, hold);
          holdGoodRef.current.add(clipId);
          nativeFrames.set(clipId, target);
          dirtyRef.current = true;
        })
        .catch(() => {})
        .finally(() => { nativeBusy = false; });
    };

    const ensureReader = (clipId: string, asset: MediaAsset, soundOnly?: { src: string; keepSrc?: string }) => {
      const current = mediaRef.current.get(clipId);
      const src = soundOnly?.src ?? asset.src;
      const tag = soundOnly ? 'audio' : asset.kind === 'image' ? 'img' : asset.kind === 'video' ? 'video' : 'audio';
      if (current?.getAttribute('data-src') === src && current.localName === tag) return;
      // While playing, a reader already sounding the clip is not swapped for the audio copy.
      if (current && current.localName === tag && soundOnly?.keepSrc &&
          current.getAttribute('data-src') === soundOnly.keepSrc) return;
      if (current) discardReader(clipId, current);
      const parkedIndex = parkedRef.current.findIndex(
        (item) => item.src === src && item.element.localName === tag && !item.element.error,
      );
      if (parkedIndex >= 0) {
        const [parked] = parkedRef.current.splice(parkedIndex, 1);
        if (parked.element instanceof HTMLVideoElement) presentedFrames.current.delete(parked.element);
        parked.element.setAttribute('data-clip-id', clipId);
        mediaRef.current.set(clipId, parked.element);
        dirtyRef.current = true;
        return;
      }
      const element = document.createElement(tag);
      if (needsCrossOrigin(src)) element.crossOrigin = 'anonymous';
      const markDirty = () => {
        if (element.isConnected || element instanceof HTMLImageElement) dirtyRef.current = true;
      };
      if (element instanceof HTMLImageElement) {
        element.decoding = 'async';
        element.onload = markDirty;
      } else {
        element.preload = 'auto';
        element.muted = true;
        if (element instanceof HTMLVideoElement) {
          element.playsInline = true;
          element.disablePictureInPicture = true;
          Object.assign(element.style, {
            position: 'absolute', inset: '0', width: '160px', height: '90px', objectFit: 'contain',
          });
          const video = element as VideoWithVfc;
          const frame = (_now: number, metadata: { mediaTime: number }) => {
            if (!video.isConnected) return;
            lastCallbackAt.current.set(video, performance.now());
            presentedFrames.current.set(video, metadata.mediaTime);
            markDirty();
            video.requestVideoFrameCallback?.(frame);
          };
          video.requestVideoFrameCallback?.(frame);
          element.addEventListener('seeking', () => presentedFrames.current.delete(video));
        }
        // Precision final seek: if the user dragged further while an earlier seek was in flight,
        // execute the queued target immediately when `seeked` completes so scrubbing always lands accurately.
        element.addEventListener('seeked', () => {
          markDirty();
          if (useEditorStore.getState().playing) {
            pendingSeekRef.current.delete(element);
            return;
          }
          const pending = pendingSeekRef.current.get(element);
          if (pending !== undefined) {
            pendingSeekRef.current.delete(element);
            if (Math.abs(element.currentTime - pending) > 0.008) {
              try {
                if (element instanceof HTMLVideoElement) presentedFrames.current.delete(element);
                element.currentTime = pending;
                const cid = element.getAttribute('data-clip-id');
                if (cid) {
                  lastSeekTargetRef.current.set(cid, pending);
                  lastSeekAtRef.current.set(cid, performance.now());
                }
              } catch {
                /* ignore */
              }
            }
          }
        });
        for (const event of ['loadedmetadata', 'loadeddata', 'canplay', 'playing', 'resize', 'error']) {
          element.addEventListener(event, markDirty);
        }
        getHiddenMediaHost().appendChild(element);
      }
      element.setAttribute('data-src', src);
      element.setAttribute('data-clip-id', clipId);
      mediaRef.current.set(clipId, element);
      element.src = src;
    };

    const discardReader = (clipId: string, element: MediaEl) => {
      mediaRef.current.delete(clipId);
      audioEngine.detachClip(clipId);
      if (element instanceof HTMLMediaElement) {
        audioSettings.delete(element);
        pendingSeekRef.current.delete(element);
      }
      clearClipState(clipId);
      if (!mobile) {
        holdRef.current.delete(clipId);
        holdGoodRef.current.delete(clipId);
      }
      const src = element.getAttribute('data-src');
      const reusable = element instanceof HTMLMediaElement && !element.error && src &&
        [...assets.values()].some((asset) => !asset.missing &&
          (asset.src === src || (asset.audioPath !== undefined && audioUrls.get(asset.audioPath) === src)));
      if (reusable && element instanceof HTMLMediaElement) {
        if (!element.paused) element.pause();
        element.muted = true;
        parkedRef.current.push({ src, element });
        // Hardware decoders are scarce on phones; desktop keeps up to 6 hot readers for multi-video timelines.
        trimParked(isAndroid() ? 1 : lowSpecNow() ? 4 : 6);
      } else if (element instanceof HTMLMediaElement) {
        window.setTimeout(() => destroyElement(element), 300);
      } else {
        destroyElement(element);
      }
    };

    const syncMedia = (t: number, isPlaying: boolean, proj: ProjectData, now: number) => {
      const o = optsRef.current;
      syncAgain = false;
      const active = new Map<string, { clip: TimelineClip; trackVol: number; audible: boolean }>();
      const upcoming: { clip: TimelineClip; asset: MediaAsset }[] = [];
      const nativeActive = new Map<string, NativeSpec>();
      const nativeAudible = new Set<string>();
      const keys = new Set<string>();
      const activeLanes = new Set<string>();
      let prewarmed = 0;
      for (const clip of queryClips(t, t + (isPlaying ? 5 : 3))) {
        if (!clip.assetId) continue;
        const asset = assets.get(clip.assetId);
        if (!asset?.src || asset.missing) continue;
        const track = tracks.get(clip.trackId);
        const visual = (clip.kind === 'video' || clip.kind === 'image') && !track?.hidden && o.renderEnabled;
        const audible = Boolean(
          asset.hasAudio &&
          o.withAudio &&
          track &&
          !track.muted &&
          (!soloActive || track.solo) &&
          !clip.audio.muted &&
          !clip.audioDetached,
        );
        if (audible && (clip.audio.normalizeLufs || clip.audio.autoDucking || clip.kind === 'voiceover')) {
          prefetchDynamicsEnvelope(asset);
        }
        if (!visual && !audible) continue;
        const isActive = t >= clip.start && t < clip.start + clip.duration;
        // Native engine: the picture comes from the frame server; a reader exists only for sound.
        const spec = (visual || audible) && clip.kind === 'video' && nativeEnabled() ? nativeSpecFor(clip, asset) : undefined;
        if (spec) {
          const mediaIndex = frameIndex(mediaTimeFor(clip, isActive ? t : clip.start), spec.rate);
          if (isActive) {
            if (visual) {
              nativeActive.set(clip.id, spec);
              keys.add(specKey(spec));
              activeLanes.add(spec.lane);
              native.want(spec, mediaIndex, { playing: isPlaying, ahead: isPlaying ? spec.rate : 10 });
            }
            if (audible) nativeAudible.add(clip.id);
            active.set(clip.id, { clip, trackVol: track?.volume ?? 1, audible });
            continue;
          }
          if (clip.start <= t) continue;
          if (visual && isPlaying && clip.start - t < 4.5 && prewarmed < 2 && !activeLanes.has(spec.lane)) {
            // Pre-warm the next cut 4.5 s ahead with 5 ImageBitmaps already decoded in RAM/GPU
            // so crossing between two different videos never freezes, skips, or flashes black.
            prewarmed++;
            keys.add(specKey(spec));
            native.prewarm(spec, mediaIndex, 5, Math.round(spec.rate));
          }
          if (!audible || !(isPlaying || mobile)) continue;
          const previous = continuations.get(clip.id);
          const previousClip = previous ? clipsById.get(previous) : undefined;
          if (previous && (mediaRef.current.has(previous) ||
              previousClip && previousClip.start <= t && t < previousClip.start + previousClip.duration)) continue;
          nativeAudible.add(clip.id);
          upcoming.push({ clip, asset });
          continue;
        }
        if (isActive) {
          active.set(clip.id, { clip, trackVol: track?.volume ?? 1, audible });
        } else if (clip.start > t && (isPlaying || mobile || visual && clip.kind === 'video')) {
          // A split of the playing file needs no second decoder: it inherits the running one.
          const previous = continuations.get(clip.id);
          const previousClip = previous ? clipsById.get(previous) : undefined;
          if (previous && (mediaRef.current.has(previous) ||
              previousClip && previousClip.start <= t && t < previousClip.start + previousClip.duration)) continue;
          upcoming.push({ clip, asset });
        }
      }

      upcoming.sort((first, second) => first.clip.start - second.clip.start);
      const keep = new Set(active.keys());
      // Release the outgoing owner first. Scrubbing back over a split can then
      // take the same decoder from the pool before allocating another one.
      if (!mobile && !isPlaying) {
        for (const [clipId, element] of mediaRef.current) {
          if (!keep.has(clipId) && clipId !== upcoming[0]?.clip.id) discardReader(clipId, element);
        }
      }
      const soundFor = (asset: MediaAsset) => {
        const copy = audioSourceFor(asset);
        return { src: copy ?? asset.src, keepSrc: isPlaying && copy ? asset.src : undefined };
      };
      for (const { clip, audible } of active.values()) {
        const asset = clip.assetId ? assets.get(clip.assetId) : undefined;
        if (!asset) continue;
        if (nativeActive.has(clip.id) || nativeAudible.has(clip.id)) {
          if (audible) ensureReader(clip.id, asset, soundFor(asset));
          else keep.delete(clip.id);
          continue;
        }
        ensureReader(clip.id, asset);
      }
      for (const { clip, asset } of upcoming.slice(0, isPlaying || mobile ? 2 : 1)) {
        keep.add(clip.id);
        if (nativeAudible.has(clip.id)) ensureReader(clip.id, asset, soundFor(asset));
        else ensureReader(clip.id, asset);
        const reader = mediaRef.current.get(clip.id);
        const start = mediaTimeFor(clip, clip.start);
        if (reader instanceof HTMLMediaElement && reader.readyState >= 1 && !reader.seeking &&
            (Math.abs(reader.currentTime - start) > 0.05 ||
              // WebKitGTK/GStreamer can sit on metadata only (no decoded frame) until a seek
              // prerolls the pipeline: without it the cut stays black and the clock waits forever.
              (!mobile && reader instanceof HTMLVideoElement && reader.readyState < 2 &&
                now - (lastSeekAtRef.current.get(clip.id) ?? 0) > 2000))) {
          reader.currentTime = start;
          lastSeekAtRef.current.set(clip.id, now);
          prewarmedRef.current.delete(clip.id);
        } else if (reader instanceof HTMLVideoElement && reader.readyState >= 2 && !reader.seeking &&
            reader.videoWidth > 0 && !prewarmedRef.current.has(clip.id)) {
          // Keep the first frame of the next clip ready, so the cut never shows a black frame
          // while the WebView uploads the first texture.
          prewarmedRef.current.add(clip.id);
          if (isFrameNonBlack(reader)) {
            const hold = holdRef.current.get(clip.id) ?? document.createElement('canvas');
            const edge = lowSpecNow() ? 480 : 720;
            const ratio = Math.min(1, edge / Math.max(reader.videoWidth, reader.videoHeight));
            hold.width = Math.max(1, Math.round(reader.videoWidth * ratio));
            hold.height = Math.max(1, Math.round(reader.videoHeight * ratio));
            try {
              hold.getContext('2d')?.drawImage(reader, 0, 0, hold.width, hold.height);
              holdRef.current.set(clip.id, hold);
              holdGoodRef.current.add(clip.id);
            } catch {
              /* tainted or not ready */
            }
          }
        }
      }
      for (const [clipId, element] of mediaRef.current) {
        if (!keep.has(clipId)) discardReader(clipId, element);
      }

      let frameTime = t;
      const singleVideo = !isPlaying && !mobile && active.size === 1;
      for (const [clipId, el] of mediaRef.current.entries()) {
        if (!(el instanceof HTMLMediaElement)) continue;
        const entry = active.get(clipId);
        if (!entry) {
          el.dataset.active = 'false';
          if (!el.paused) el.pause();
          waitingSinceRef.current.delete(clipId);
          continue;
        }
        el.dataset.active = 'true';
        const { clip, trackVol, audible } = entry;
        const target = seekTarget(el, clip, t, mobile);
        const fps = proj.fps || 30;
        const nativeSound = nativeAudible.has(clipId) || nativeActive.has(clipId);

        if (isPlaying && nativeSound) {
          // Master hardware audio drives the native video clock directly (0ms lip-sync drift).
          // Secondary tracks (and any WebAudio-DSP track) stay tightly synced to the clock without
          // permanently memorizing startup offsets.
          const isHardwareMaster = clipId === masterClipId && !dspElementsRef.current.has(el);
          const lastSeek = lastSeekAtRef.current.get(clipId) ?? 0;
          const drift = Math.abs(el.currentTime - target);
          const tolerance = isHardwareMaster
            ? 0.25
            : dspElementsRef.current.has(el)
              ? 0.22
              : 0.09;
          const cooldown = isHardwareMaster ? 900 : dspElementsRef.current.has(el) ? 1200 : 650;
          if (!el.seeking && el.readyState >= 1 && now - lastSeek > cooldown && drift > tolerance) {
            try {
              el.currentTime = target;
              lastSeekAtRef.current.set(clipId, now);
            } catch {
              /* metadata not ready */
            }
          }
        } else if (nativeSound) {
          if (!el.paused) el.pause();
          // Audio follows the needle once a drag settles; frames come from the native server.
          const offTarget = Math.abs(el.currentTime - target) > 0.02;
          if (offTarget) syncAgain = true;
          if (offTarget && now - lastMoveAt > 120 && !el.seeking && el.readyState >= 1) {
            try {
              el.currentTime = target;
              lastSeekAtRef.current.set(clipId, now);
            } catch {
              /* metadata not ready */
            }
          }
        } else if (isPlaying) {
          // Tight A/V sync on secondary audio/video tracks (85ms) with cooldown so clips lock without stutter-seeking.
          const aligningPrimary = clip.id === lastVideo && alignPrimary;
          const lastSeek = lastSeekAtRef.current.get(clipId) ?? 0;
          const tolerance = aligningPrimary
            ? (naturalCut ? 0.14 : 0.5 / fps)
            : clip.reversed
              ? 2 / fps
              : isAndroid()
                ? 0.18
                : 0.085;
          const canCorrect = clip.id !== lastVideo || aligningPrimary || clip.reversed;
          const forced = forceAlignPrimary && clip.id === lastVideo;
          if (canCorrect && !el.seeking && el.readyState >= 1) {
            if (forced || (Math.abs(el.currentTime - target) > tolerance && (aligningPrimary || now - lastSeek > 450))) {
              try {
                if (el instanceof HTMLVideoElement) presentedFrames.current.delete(el);
                el.currentTime = target;
                lastSeekTargetRef.current.set(clipId, target);
                lastSeekAtRef.current.set(clipId, now);
                if (forced) forceAlignPrimary = false;
                if (aligningPrimary) alignPrimary = false;
              } catch {
                /* metadata not ready */
              }
            } else if (aligningPrimary) {
              alignPrimary = false;
            }
          }
        } else {
          // Reuse the paused frame for inspector updates. While a seek is in flight during fast scrubbing,
          // queue the latest target so `seeked` snaps immediately to the resting needle position.
          if (!el.paused) el.pause();
          const prevTarget = lastSeekTargetRef.current.get(clipId);
          const targetChanged = prevTarget === undefined || Math.abs(prevTarget - target) > (mobile ? 0.005 : 0.0005);
          const pausedTolerance = mobile ? 0.5 / fps : 0.001;
          if (targetChanged) pausedRetry.delete(el);
          const shouldRetry = !mobile && prevTarget !== undefined && !targetChanged &&
            pausedRetry.get(el) !== prevTarget && !el.error &&
            now - (lastSeekAtRef.current.get(clipId) ?? 0) > 120 &&
            !landedOn(el, target, prevTarget, fps);
          if (singleVideo && el instanceof HTMLVideoElement && !clip.frozen && !clip.reversed &&
              prevTarget !== undefined && paintedSeek.get(el) !== prevTarget &&
              el.readyState >= 2 && !el.seeking && !el.error && now - lastMoveAt < 80 &&
              (mobile ? Math.abs(el.currentTime - prevTarget) <= pausedTolerance
                : landedOn(el, prevTarget, prevTarget, fps))) {
            paintedSeek.set(el, prevTarget);
            frameTime = clip.start + (prevTarget - clip.trimStart) / (clip.speed || 1);
          } else if (targetChanged && el.seeking && el.readyState >= 1) {
            pendingSeekRef.current.set(el, target);
          } else if (
            (targetChanged || shouldRetry) &&
            !el.seeking &&
            el.readyState >= 1 &&
            Math.abs(el.currentTime - target) > pausedTolerance
          ) {
            try {
              if (el instanceof HTMLVideoElement) presentedFrames.current.delete(el);
              if (shouldRetry) pausedRetry.set(el, target);
              pendingSeekRef.current.delete(el);
              el.currentTime = target;
              lastSeekTargetRef.current.set(clipId, target);
              lastSeekAtRef.current.set(clipId, now);
            } catch {
              /* metadata not ready */
            }
          } else if (targetChanged && !el.seeking && el.readyState >= 1) {
            pendingSeekRef.current.delete(el);
            lastSeekTargetRef.current.set(clipId, target);
          }
        }

        const rate = Math.max(0.25, Math.min(4, clip.speed || 1));
        if (Math.abs(el.playbackRate - rate) > 0.01) el.playbackRate = rate;

        const forceMuted = mutedFallbackRef.current.has(clipId);
        const clipAsset = clip.assetId ? assets.get(clip.assetId) : undefined;
        const localClipTime = Math.max(0, t - clip.start);
        const envMult = computeClipGainEnvelope(clip, localClipTime);
        const duckMult = audible
          ? computeAutoDuckingMultiplier(proj, clip, t, getDynamicsEnvelopeMap())
          : 1;
        const lufsGain = audible
          ? estimateClipNormalizeGain(clip, clipAsset, getCachedDynamicsEnvelope(clip.assetId))
          : 1;
        if (audible && clip.audio.autoDucking) {
          // Ensure voice trigger clips also prefetch their envelopes for precise ducking
          for (const other of proj.clips) {
            if (other.id !== clip.id && other.assetId && !other.audio.muted && !other.audio.autoDucking) {
              prefetchDynamicsEnvelope(assets.get(other.assetId));
            }
          }
        }
        el.muted = !audible || forceMuted;
        const effectiveGain = (clip.audio.volume ?? 1) * trackVol * envMult * duckMult * lufsGain;
        const audio = audioSettings.get(el);
        // Native hardware audio bypass: only attach WebAudio graph when real DSP or >100% gain boost is active
        // (or if this DOM element was already routed through createMediaElementSource).
        const wantsWebAudio =
          (isPlaying || mobile) &&
          audible &&
          !forceMuted &&
          (dspElementsRef.current.has(el) || hasActiveAudioDsp(clip.audio, effectiveGain));
        if (wantsWebAudio &&
            (!audio || audio.clipId !== clip.id || audio.dsp !== clip.audio || audio.volume !== trackVol)) {
          try {
            audioEngine.attachMediaElement(clip.id, el, clip.audio, trackVol);
            dspElementsRef.current.add(el);
            audioSettings.set(el, { clipId: clip.id, dsp: clip.audio, volume: trackVol });
          } catch {
            /* native volume fallback */
          }
        }
        if (wantsWebAudio && audioEngine.hasClip(clip.id)) {
          audioEngine.updateClipDsp(clip.id, clip.audio, trackVol, false, envMult, duckMult, lufsGain);
          el.volume = 1;
        } else {
          el.volume = audible ? Math.max(0, Math.min(1, effectiveGain)) : 0;
        }

        const shouldPlay = isPlaying && !clip.frozen && !clip.reversed && !atMediaEnd(el, clip, t, fps);
        // Desktop: start the decoder even before it holds a frame. WebKitGTK/GStreamer only
        // prerolls a paused element that was parked on its first frame once playback is asked
        // for, so waiting for HAVE_CURRENT_DATA here froze the playhead at the cut.
        const canStart = el.readyState >= 2 ||
          (!mobile && el.readyState >= 1 && now - (playRequestedAt.get(el) ?? 0) > 400);
        if (shouldPlay && el.paused && canStart) {
          playRequestedAt.set(el, now);
          el.play().catch((err: unknown) => {
            if (err instanceof DOMException && err.name === 'NotAllowedError' && !el.muted) {
              mutedFallbackRef.current.add(clipId);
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
          !isPlaying &&
          el instanceof HTMLVideoElement &&
          el.readyState < 2 &&
          !el.seeking && (mobile || el.readyState < 1 && now - lastMoveAt > 350) &&
          !primedRef.current.has(clipId)
        ) {
          primedRef.current.add(clipId);
          el.preload = 'auto';
          const wasMuted = el.muted;
          el.muted = true;
          el.play()
            .then(() => {
              if (!useEditorStore.getState().playing) el.pause();
              el.muted = wasMuted;
              try {
                if (mobile && Math.abs(el.currentTime - target) > 0.05) el.currentTime = target;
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
        if (el instanceof HTMLVideoElement && !nativeSound) {
          const undecodableNow = el.readyState < 2 || el.videoWidth === 0 || (!mobile && el.seeking);
          const offTarget = !mobile && !isPlaying &&
            !landedOn(el, target, lastSeekTargetRef.current.get(clipId), fps);
          if (undecodableNow || offTarget) {
            const first = waitingSinceRef.current.get(clipId) ?? now;
            waitingSinceRef.current.set(clipId, first);
            const asset = entry.clip.assetId ? assets.get(entry.clip.assetId) : undefined;
            if (!isPlaying && asset && now - Math.max(first, lastMoveAt) > 900) {
              requestNativeFrameFallback(clipId, asset, target);
            }
            const cannotDecode = el.error?.code === MediaError.MEDIA_ERR_DECODE ||
              el.error?.code === MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED ||
              (el.videoWidth === 0 && el.networkState === HTMLMediaElement.NETWORK_NO_SOURCE && now - first > 2800);
            if (asset && cannotDecode && now - lastMoveAt > 650 && !failedSources.has(asset.src)) {
              failedSources.add(asset.src);
              optsRef.current.onUndecodable?.(asset.id);
            }
          } else {
            waitingSinceRef.current.delete(clipId);
          }
        }
      }
      nativeNow = nativeActive;
      for (const key of keys) nativeKeys.add(key);
      if (now - lastRetainAt > 1000) {
        lastRetainAt = now;
        native.retain(nativeKeys, now);
        nativeKeys = new Set(keys);
      }
      debug.mode = nativeActive.size ? 'native' : active.size ? 'webview' : debug.mode;
      return { active, frameTime };
    };

    const getPrimaryVideo = (clips: Iterable<TimelineClip>, currentId?: string) => {
      let primary: TimelineClip | undefined;
      let priority = -1;
      let ready = false;
      for (const clip of clips) {
        if (clip.kind !== 'video' || clip.reversed || clip.frozen) continue;
        const order = trackPriority.get(clip.trackId) ?? -1;
        const asset = clip.assetId ? assets.get(clip.assetId) : undefined;
        if (order < 0 || !asset?.src || asset.missing) continue;
        // Native clips have no video reader: their clock is the sound or the wall clock.
        if (nativeSpecFor(clip, asset)) continue;
        const reader = mediaRef.current.get(clip.id);
        const hasFrame = reader instanceof HTMLVideoElement && reader.readyState >= 2 && !reader.seeking;
        // Keep a running clock when a layer starts above it. A cold upper layer would stall
        // both the playhead and other readers if it became the clock before its first frame.
        if (clip.id === currentId && reader instanceof HTMLVideoElement && !reader.error) return clip;
        if ((hasFrame && !ready) || (hasFrame === ready && order > priority)) {
          primary = clip;
          priority = order;
          ready = hasFrame;
        }
      }
      return primary;
    };

    const visualSources = (
      active: Map<string, { clip: TimelineClip }>,
      t: number,
      isPlaying: boolean,
      now: number,
    ): { sources: Map<string, MediaSource>; needsRetry: boolean; waitingForFrame: boolean } => {
      const out = new Map<string, MediaSource>();
      let needsRetry = false;
      let waitingForFrame = false;
      const primaryId = optsRef.current.isClockMaster
        ? lastVideo
        : getPrimaryVideo(queryClips(t))?.id;
      for (const [clipId, entry] of active.entries()) {
        if (tracks.get(entry.clip.trackId)?.hidden) continue;
        const spec = nativeNow.get(clipId);
        if (spec) {
          // Exact frame of the needle, decoded by the native server. While playing, a late frame is
          // replaced by the newest one already decoded; while paused, the previous composition
          // stays until the exact frame arrives (a drag shows the nearest decoded frame meanwhile).
          const index = frameIndex(mediaTimeFor(entry.clip, t), spec.rate);
          const exact = native.get(spec, index);
          if (exact) {
            out.set(clipId, exact);
            native.markShown(spec, index);
            debug.presented++;
            continue;
          }
          const moved = now - lastMoveAt < 250;
          const range = isPlaying && !moved ? Math.round(spec.rate * 0.75) : Math.round(spec.rate * 2);
          const near = isPlaying || moved ? native.nearest(spec, index, range, isPlaying && !moved) : undefined;
          // A decoder that falls behind (heavy file, busy machine) keeps showing its newest
          // picture: the layer is never dropped to black while the next frame is on its way.
          const fallback = near ?? (isPlaying ? native.held(spec) : undefined);
          if (fallback) {
            out.set(clipId, fallback);
            needsRetry = true;
          } else if (isPlaying && now - gateStartedAt > 450) {
            // Never freeze the entire canvas indefinitely after a cut if one native layer is still warming up.
            debug.waiting++;
            needsRetry = true;
          } else {
            debug.waiting++;
            waitingForFrame = true;
          }
          continue;
        }
        const el = mediaRef.current.get(clipId);
        if (!el) continue;
        if (el instanceof HTMLImageElement) {
          if (el.complete && el.naturalWidth > 0) out.set(clipId, el);
          continue;
        }
        if (!(el instanceof HTMLVideoElement)) continue;

        const ready = el.readyState >= 2 && el.videoWidth > 0 && !el.seeking;
        if (!mobile) {
          const target = seekTarget(el, entry.clip, t, mobile);
          if (ready && (isPlaying ||
              landedOn(el, target, lastSeekTargetRef.current.get(clipId), useEditorStore.getState().project.fps || 30))) {
            out.set(clipId, el);
            if (!isPlaying && active.size === 1) rememberFrame(el, target, now);
          } else if (!isPlaying && recentFrames.has(frameKey(el, target))) {
            out.set(clipId, recentFrames.get(frameKey(el, target))!);
            needsRetry = true;
          } else if (isPlaying && clipId === primaryId && prewarmedRef.current.has(clipId) &&
              t - entry.clip.start <= 3 / (useEditorStore.getState().project.fps || 30) &&
              holdGoodRef.current.has(clipId)) {
            const prepared = holdRef.current.get(clipId);
            if (prepared) out.set(clipId, prepared);
            needsRetry = true;
          } else if (isPlaying && primaryId && clipId !== primaryId) {
            // Keep the primary and the already decoded layers moving during secondary preroll.
            // The decoder's media events mark the preview dirty as soon as the layer can draw.
            continue;
          } else if (!isPlaying && nativeFrames.get(clipId) === target && holdRef.current.has(clipId)) {
            out.set(clipId, holdRef.current.get(clipId)!);
          } else if (!el.error || !failedSources.has(el.getAttribute('data-src') ?? '')) {
            waitingForFrame = true;
          }
          continue;
        }
        const seekAge = now - (lastSeekAtRef.current.get(clipId) ?? 0);
        const hold = holdRef.current.get(clipId);
        const hasGoodHold = Boolean(hold && hold.width > 1 && holdGoodRef.current.has(clipId));

        if (ready) {
          const lowSpec = lowSpecNow();
          // During smooth active playback once a real frame is confirmed, avoid frequent getImageData()
          // CPU/GPU readbacks and hold-canvas copies (probe every ~48 frames instead of every 6).
          const confirmed = hasRealVideoFrameRef.current.has(clipId);
          const holdInterval = confirmed ? (lowSpec ? 60 : 42) : (lowSpec ? 14 : 6);
          const checkFrame =
            !isPlaying || seekAge < 450 || !hasGoodHold || frameCounter % holdInterval === 0;
          if (!checkFrame) {
            out.set(clipId, el);
            continue;
          }

          if (isFrameNonBlack(el)) {
            hasRealVideoFrameRef.current.add(clipId);
            blackSinceRef.current.delete(clipId);
            let hCanvas = hold;
            if (!hCanvas) {
              hCanvas = document.createElement('canvas');
              holdRef.current.set(clipId, hCanvas);
            } else {
              // Refresh LRU order
              holdRef.current.delete(clipId);
              holdRef.current.set(clipId, hCanvas);
            }
            const maxHoldCount = lowSpec ? 3 : 6;
            while (holdRef.current.size > maxHoldCount) {
              const oldestKey = [...holdRef.current.keys()].find((key) => !active.has(key));
              if (!oldestKey) break;
              const oldCanvas = holdRef.current.get(oldestKey);
              if (oldCanvas) {
                oldCanvas.width = 1;
                oldCanvas.height = 1;
              }
              holdRef.current.delete(oldestKey);
              holdGoodRef.current.delete(oldestKey);
            }
            const maxHoldEdge = lowSpec ? 480 : 720;
            const holdScale = Math.min(1, maxHoldEdge / Math.max(el.videoWidth, el.videoHeight));
            const hw = Math.max(1, Math.round(el.videoWidth * holdScale));
            const hh = Math.max(1, Math.round(el.videoHeight * holdScale));
            if (hCanvas.width !== hw || hCanvas.height !== hh) {
              hCanvas.width = hw;
              hCanvas.height = hh;
            }
            try {
              hCanvas.getContext('2d')?.drawImage(el, 0, 0, hw, hh);
              holdGoodRef.current.add(clipId);
            } catch {
              /* tainted or not ready */
            }
            out.set(clipId, el);
          } else {
            // Video element painted pure black: likely WebKitGTK/GStreamer texture not uploaded yet.
            const firstBlack = blackSinceRef.current.get(clipId) ?? now;
            blackSinceRef.current.set(clipId, firstBlack);
            const blackDuration = now - firstBlack;

            if (hasGoodHold && hold && (seekAge < 550 || blackDuration < 1200)) {
              // Keep displaying the last good frame instead of flashing black!
              out.set(clipId, hold);
              if (seekAge < 550) needsRetry = true;
            } else if (hasGoodHold && hold && !hasRealVideoFrameRef.current.has(clipId)) {
              // We have a native FFmpeg frame in hold while WebView still draws black.
              out.set(clipId, hold);
            } else {
              out.set(clipId, el);
            }

            // On desktop while paused, fetch the exact FFmpeg frame so scrubbing never stays black.
            if (!isPlaying && blackDuration > 380) {
              const asset = entry.clip.assetId ? assets.get(entry.clip.assetId) : undefined;
              if (asset) requestNativeFrameFallback(clipId, asset, mediaTimeFor(entry.clip, t));
            }
            // If WebView NEVER produced a real non-black frame after 2.4s, auto-transcode!
            if (
              blackDuration > 2400 &&
              !hasRealVideoFrameRef.current.has(clipId) &&
              !reportedRef.current.has(clipId)
            ) {
              reportedRef.current.add(clipId);
              if (entry.clip.assetId) optsRef.current.onUndecodable?.(entry.clip.assetId);
            }
          }
        } else {
          // Video is currently seeking or buffering: hold last good frame and keep polling cleanly.
          if (hold && hold.width > 1) {
            out.set(clipId, hold);
          }
          if (el.seeking || el.readyState < 2) {
            needsRetry = true;
          }
        }
      }
      return { sources: out, needsRetry, waitingForFrame };
    };

    // Adaptive playback resolution scaler: keeps playback fluid on CPU Cairo / integrated GPUs
    // when heavy VFX/transitions stack, and snaps back to 100% crispness the instant playback pauses.
    let adaptiveScale = 1;
    let emaFrameMs = 12;
    let fastFrameStreak = 0;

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
      const quality = st.settings.hardware.previewQuality;
      if (!isPlaying) {
        adaptiveScale = 1;
        fastFrameStreak = 0;
      }
      const drawProbe = performanceStart();
      const { sources, needsRetry, waitingForFrame } = visualSources(active, t, isPlaying, now);
      // Leave the last coherent canvas intact instead of recompositing stale video
      // against the effects and overlays of the new playhead position.
      if (waitingForFrame) {
        recordPreviewPerformance('waiting-for-media', drawProbe, active.size);
        return true;
      }
      const scale = previewScale(quality) * (isPlaying ? adaptiveScale : 1);
      const { width, height } = viewportSize.current;
      const fit = width > 0 && height > 0
        ? Math.min(width / proj.width, height / proj.height)
        : 1;
      const cssWidth = Math.max(1, Math.floor(proj.width * fit));
      const cssHeight = Math.max(1, Math.floor(proj.height * fit));
      if (canvas.style.width !== `${cssWidth}px`) canvas.style.width = `${cssWidth}px`;
      if (canvas.style.height !== `${cssHeight}px`) canvas.style.height = `${cssHeight}px`;
      const monitorScale = Math.min(fit, 1);
      const maxEdge = Math.min(o.maxCanvasEdge ?? 1920, previewMaxEdge(quality));
      const minFloorScale = Math.min(1, 320 / Math.max(proj.width, proj.height));
      const baseScale = Math.min(scale, monitorScale, maxEdge / Math.max(proj.width, proj.height));
      const renderScale = Math.max(minFloorScale, baseScale);
      const w = Math.max(1, Math.round(proj.width * renderScale));
      const h = Math.max(1, Math.round(proj.height * renderScale));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      const ctx = canvas.getContext('2d', { alpha: false });
      if (!ctx) return false;
      const drawStart = performance.now();
      renderFrame(ctx, proj, t, sources, {
        previewQuality: isPlaying && adaptiveScale < 0.75 ? 'quarter' : quality,
        isPlaying,
        selectedClipId: o.selectedClipId ?? undefined,
        activeStroke: o.activeStrokeRef?.current ?? undefined,
        candidateClips: queryClips(t, t, true),
      });
      recordPreviewPerformance('composition', drawProbe, sources.size);
      if (!isPlaying && !needsRetry && t === st.playhead) {
        recordPreviewPerformance('seek-to-canvas', seekStarted);
        seekStarted = undefined;
      }
      if (isPlaying) {
        const elapsedMs = performance.now() - drawStart;
        emaFrameMs = emaFrameMs * 0.75 + elapsedMs * 0.25;
        if (emaFrameMs > 26 && adaptiveScale > 0.5) {
          adaptiveScale = Math.max(0.5, Number((adaptiveScale * 0.8).toFixed(2)));
          fastFrameStreak = 0;
        } else if (emaFrameMs < 11 && adaptiveScale < 1) {
          fastFrameStreak += 1;
          if (fastFrameStreak >= 24) {
            adaptiveScale = Math.min(1, Number((adaptiveScale * 1.15).toFixed(2)));
            fastFrameStreak = 0;
          }
        } else {
          fastFrameStreak = 0;
        }
      }
      return needsRetry;
    };

    let nextRenderAt = 0;

    /**
     * Clock of the native engine: the wall clock. A media element's `currentTime` is not what is
     * heard (WebKitGTK reports the Web Audio buffer, about a second ahead), so it never drives the
     * needle. At play start the needle waits for the sound to start, and at a cut to a source whose
     * first frame is not decoded yet it waits for that frame (at most 0.9 s) instead of running
     * ahead of the picture. Returns undefined when no native clip is on screen.
     */
    const nativeClockAdvance = (t: number, elapsed: number, now: number, restarted: boolean): number | undefined => {
      if (!optsRef.current.renderEnabled || !nativeEnabled()) return undefined;
      let top: TimelineClip | undefined;
      let topSpec: NativeSpec | undefined;
      let topOrder = -1;
      let anyNative = false;
      for (const clip of queryClips(t)) {
        if (clip.kind !== 'video' || !clip.assetId) continue;
        const spec = nativeSpecFor(clip, assets.get(clip.assetId));
        if (!spec || tracks.get(clip.trackId)?.hidden) continue;
        anyNative = true;
        const order = trackPriority.get(clip.trackId) ?? -1;
        if (order > topOrder) {
          top = clip;
          topSpec = spec;
          topOrder = order;
        }
      }
      if (!anyNative || !top || !topSpec) return undefined;
      if (restarted) {
        playStartedAt = now;
        gateClipId = undefined;
        masterClipId = undefined;
        masterTime = -1;
        masterProgressAt = 0;
      }
      if (top.id !== gateClipId) {
        gateClipId = top.id;
        gateStartedAt = now;
      }
      const index = frameIndex(mediaTimeFor(top, t), topSpec.rate);
      const pictureReady = Boolean(native.get(topSpec, index) || native.nearest(topSpec, index, 2, true));
      if (!pictureReady && now - gateStartedAt < 450) return t;

      // Master sound: the clip on screen when it is audible, else any audible active clip.
      const audibleReader = (clip: TimelineClip | undefined) => {
        const el = clip ? mediaRef.current.get(clip.id) : undefined;
        return el instanceof HTMLMediaElement && !el.muted && !el.error && !clip?.reversed && !clip?.frozen ? el : undefined;
      };
      let masterClip = masterClipId ? clipsById.get(masterClipId) : undefined;
      if (!masterClip || t < masterClip.start || t >= masterClip.start + masterClip.duration || !audibleReader(masterClip)) {
        masterClip = audibleReader(top) ? top : queryClips(t).find((clip) => audibleReader(clip));
        if (masterClip?.id !== masterClipId) {
          masterClipId = masterClip?.id;
          masterTime = -1;
          masterProgressAt = 0;
        }
      }
      const next = t + elapsed;
      const master = audibleReader(masterClip);
      if (master && masterClip) {
        if (Math.abs(master.currentTime - masterTime) > 1e-4) {
          if (masterTime >= 0 && !master.paused && !master.seeking) masterProgressAt = now;
          masterTime = master.currentTime;
        }
        // The sound output is still starting: the picture waits for it (at most 0.5 s).
        if (masterProgressAt === 0 && now - playStartedAt < 350) return t;
        // An audio copy that this WebView cannot play (the reader sits still while playing) is
        // dropped: the clip sounds from its own file again.
        const asset = masterClip.assetId ? assets.get(masterClip.assetId) : undefined;
        const copyUrl = asset?.audioPath ? audioUrls.get(asset.audioPath) : undefined;
        if (asset?.audioPath && copyUrl && master.getAttribute('data-src') === copyUrl && !master.paused &&
            !master.seeking && now - Math.max(masterProgressAt, playStartedAt) > 1200 &&
            now - (lastSeekAtRef.current.get(masterClip.id) ?? 0) > 1200) {
          brokenCopies.add(asset.audioPath);
          dirtyRef.current = true;
        }
        // Hardware audio (no WebAudio graph) is the master clock: the picture follows the
        // sound the user hears, so lip-sync does not drift. Big gaps (a seek still landing)
        // and WebAudio-routed readers keep the wall clock.
        if (!dspElementsRef.current.has(master) && !master.paused && !master.seeking &&
            master.readyState >= 2 && masterProgressAt > 0) {
          const heard = masterClip.start + (master.currentTime - (masterClip.trimStart || 0)) / (masterClip.speed || 1);
          if (Math.abs(heard - t) < 0.3) {
            const locked = Math.max(t, Math.min(heard, t + Math.max(0.05, elapsed * 2)));
            return Math.min(locked, top.start + top.duration + 1);
          }
        }
      }
      return Math.max(t, Math.min(next, top.start + top.duration + 1));
    };

    const tick = (now: number) => {
      const o = optsRef.current;
      const st = useEditorStore.getState();
      if (st.project !== indexedProject) {
        const previousProject = indexedProject;
        indexedProject = st.project;
        if (previousProject?.clips !== st.project.clips) queryClips = indexClipIntervals(st.project.clips);
        if (previousProject?.tracks !== st.project.tracks) {
          tracks = new Map(st.project.tracks.map((track) => [track.id, track]));
          trackPriority = new Map(st.project.tracks.flatMap((track, index) => track.hidden ? [] : [[track.id, index]]));
          soloActive = st.project.tracks.some((track) => track.solo);
        }
        if (previousProject?.clips !== st.project.clips || previousProject.fps !== st.project.fps) {
          clipsById = new Map(st.project.clips.map((clip) => [clip.id, clip]));
          continuations = findContinuations(st.project.clips, st.project.fps || 30);
          lanes = new Map();
          for (const clip of st.project.clips) {
            let root = clip.id;
            for (let hops = 0, prev = continuations.get(root); prev && hops < 10000; hops++, prev = continuations.get(root)) {
              root = prev;
            }
            lanes.set(clip.id, root);
          }
          projectEnd = st.project.clips.reduce((end, clip) => Math.max(end, clip.start + clip.duration), 0);
        }
        if (previousProject?.assets !== st.project.assets) {
          assets = new Map(st.project.assets.map((asset) => [asset.id, asset]));
          const liveSources = new Set(st.project.assets.flatMap((asset) => {
            const copy = asset.audioPath ? audioUrls.get(asset.audioPath) : undefined;
            return copy ? [asset.src, copy] : [asset.src];
          }));
          const stale = parkedRef.current.filter((item) => !liveSources.has(item.src));
          if (stale.length) {
            parkedRef.current = parkedRef.current.filter((item) => liveSources.has(item.src));
            for (const item of stale) window.setTimeout(() => destroyElement(item.element), 300);
          }
        }
      }
      let t = st.playhead;
      let isPlaying = st.playing;
      let clockHasVideo = false;
      const playbackChanged = isPlaying !== wasPlaying;
      const changed = Math.abs(t - lastPlayhead) > 1e-6;
      if (changed) {
        lastMoveAt = now;
        if (!isPlaying) seekStarted = performanceStart();
      }
      if (isPlaying) seekStarted = undefined;
      if ((isPlaying || changed || playbackChanged || dirtyRef.current) &&
          (!isPlaying || playbackChanged || now + 1 >= nextRenderAt)) {
        const fps = st.project.fps || 30;
        const lowSpec = isLowSpecMachine({ ...st.hardwareDetected, isAndroid: isAndroid() });
        const targetFps = Math.min(fps, st.settings.hardware.previewQuality === 'quarter' ? 24 : lowSpec ? 30 : 60);
        const interval = 1000 / targetFps;
        handOverContinuations(t);
        if (isPlaying && o.isClockMaster) {
          const elapsed = playbackChanged ? 0 : Math.min(0.1, Math.max(0, (now - lastAdvanceAt) / 1000));
          // In/Out marks the export range. Normal playback covers the whole edit.
          const stopAt = projectEnd;
          const primary = o.renderEnabled ? getPrimaryVideo(queryClips(t), lastVideo) : undefined;
          const reader = primary ? mediaRef.current.get(primary.id) : undefined;
          const alignVideo = playbackChanged || changed || primary?.id !== lastVideo || reader !== lastVideoReader;
          if (alignVideo) {
            // Reader replacement at the same playhead is also a cut for the clock.
            naturalCut = !playbackChanged && !changed;
            if (!naturalCut) recoveringCut = false;
            alignPrimary = true;
            forceAlignPrimary = false;
            fallbackAt = undefined;
            lastVideo = primary?.id;
            lastVideoReader = reader;
            lastClockMovement = now;
            stallProgressAt = now;
            stallMediaTime = reader instanceof HTMLMediaElement ? reader.currentTime : -1;
            videoReady = false;
          }

          let next = t + elapsed;
          const nativeClock = nativeClockAdvance(t, elapsed, now, playbackChanged || changed);
          if (nativeClock !== undefined) {
            clockHasVideo = true;
            next = nativeClock;
            lastVideo = undefined;
          } else if (primary) {
            clockHasVideo = true;
            next = t;
            const video = reader;
            // The file is over before the clip's cut: the last frame stays and the clock runs on
            // to the next clip instead of waiting for frames that will never come.
            const fileEnded = !alignVideo && video instanceof HTMLVideoElement && !video.seeking && atMediaEnd(video, primary, t, fps);
            if (fileEnded) {
              next = Math.min(t + elapsed, primary.start + primary.duration);
              lastClockMovement = now;
              stallProgressAt = now;
            } else if (!alignVideo && video instanceof HTMLVideoElement && video.readyState >= 2 && !video.seeking && !video.error) {
              const lastCallback = lastCallbackAt.current.get(video) ?? 0;
              const target = mediaTimeFor(primary, t);
              const callbackStalled = !mobile && !alignPrimary && !video.paused &&
                video.currentTime > target + 2 / fps &&
                (now - lastCallback > 100 ||
                  video.currentTime - (presentedFrames.current.get(video) ?? target) > Math.max(0.12, 4 / fps));
              if (callbackStalled && (video.getVideoPlaybackQuality?.().totalVideoFrames > 0 || video.readyState >= 3)) {
                fallbackAt = now;
              }
              const useDecoderClock = typeof (video as VideoWithVfc).requestVideoFrameCallback !== 'function' ||
                (fallbackAt !== undefined && lastCallback <= fallbackAt);
              const presented = useDecoderClock ? video.currentTime : presentedFrames.current.get(video);
              if (presented !== undefined &&
                  (videoReady || useDecoderClock ||
                    Math.abs(presented - mediaTimeFor(primary, t)) <= (naturalCut ? 0.15 : Math.max(2 / fps, 0.06)))) {
                videoReady = true;
                const frameTime = primary.start + (presented - (primary.trimStart || 0)) / (primary.speed || 1);
                next = Math.max(t, frameTime, Math.min(t + elapsed, frameTime + 1 / targetFps));
                // One source frame can end just before the timeline's cut boundary.
                const end = primary.start + primary.duration;
                if (t + elapsed >= end && end - frameTime <= 2 / targetFps) next = end;
                if (video.ended && mediaTimeFor(primary, t) >= video.duration - 2 / targetFps) {
                  next = t + elapsed;
                }
                next = Math.min(next, end);
              }
            }
            if (next > t) {
              recoveringCut = false;
              lastClockMovement = now;
              stallProgressAt = now;
              if (video instanceof HTMLMediaElement) stallMediaTime = video.currentTime;
            }
            const stalledFor = now - lastClockMovement;
            // Stall watchdog. A slow decoder that is still working (seeking, prerolling or
            // advancing its time) is left alone: re-seeking it would only restart the work.
            // Only a decoder that is truly stuck is kicked, instead of waiting for the user to
            // press pause and play again.
            if (stalledFor > 450 && video instanceof HTMLMediaElement && !video.seeking && !video.error) {
              const advancing = Math.abs(video.currentTime - stallMediaTime) > 0.01;
              if (advancing) {
                stallMediaTime = video.currentTime;
                stallProgressAt = now;
                // Frames are decoding but their callbacks stopped: follow the decoder clock.
                if (!video.paused && video.readyState >= 2 &&
                    (fallbackAt === undefined || fallbackAt < lastClockMovement)) fallbackAt = now;
              }
              if (video.paused && !atMediaEnd(video, primary, t, fps) &&
                  now - (playRequestedAt.get(video) ?? 0) > 400) {
                playRequestedAt.set(video, now);
                video.play().catch(() => {
                  video.muted = true;
                  void video.play().catch(() => {});
                });
              }
              const stuckFor = now - Math.max(stallProgressAt, lastClockMovement);
              // Data already buffered but no progress: stuck after 0.6s. Still buffering: give it 1.5s.
              const patience = video.readyState >= 3 ? 600 : 1500;
              if (!advancing && stuckFor > patience && now - lastKickAt > patience) {
                lastKickAt = now;
                forceAlignPrimary = true;
                alignPrimary = true;
                naturalCut = false;
                videoReady = false;
              }
            }
            // A different file or a proxy replacement may still be opening. Keep timeline time
            // and other audio tracks moving while the visual preview holds its latest frame.
            const coldCut = naturalCut && !videoReady && (!(video instanceof HTMLVideoElement) ||
              video.readyState < 2 || video.paused || video.seeking);
            if (coldCut && stalledFor >= Math.max(50, 2000 / targetFps)) recoveringCut = true;
            if (next <= t && (recoveringCut || stalledFor >= 3000 && now - stallProgressAt >= 3000)) {
              if (recoveringCut && video instanceof HTMLVideoElement && !video.seeking && video.readyState >= 2 &&
                  mediaTimeFor(primary, t) - video.currentTime > 0.25 &&
                  now - (lastSeekAtRef.current.get(primary.id) ?? 0) > 500) {
                alignPrimary = true;
                forceAlignPrimary = true;
              }
              next = Math.min(t + elapsed, primary.start + primary.duration);
            }
            // A stalled decoder may need recovery, but the displayed frame and needle stay together.
            if (now - lastClockMovement > 700) videoReady = false;
          } else {
            videoReady = false;
            recoveringCut = false;
          }
          t = Math.min(next, Math.max(0, stopAt));
          if (projectEnd <= 0 || t >= stopAt) {
            st.setPlaying(false);
            isPlaying = false;
          }
        }
        if (wasPlaying && !isPlaying) {
          lastSeekTargetRef.current.clear();
          lastSeekAtRef.current.clear();
        }
        frameCounter++;
        handOverContinuations(t);
        const syncStarted = performanceStart();
        const { active, frameTime } = syncMedia(t, isPlaying, st.project, now);
        recordPreviewPerformance('media-sync', syncStarted, active.size);
        if (!isPlaying || !clockHasVideo || playbackChanged || changed || t !== st.playhead || dirtyRef.current) {
          dirtyRef.current = draw(frameTime, active, isPlaying, now) || frameTime !== t || syncAgain;
        } else if (syncAgain) {
          dirtyRef.current = true;
        }
        if (o.isClockMaster && t !== st.playhead) st.setPlayhead(t);
        lastAdvanceAt = now;
        lastPlayhead = t;
        wasPlaying = isPlaying;
        nextRenderAt = isPlaying ? Math.max(now, nextRenderAt + interval) : 0;
      }
      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      native.dispose();
    };
  }, []);

  return markDirtyRef.current;
}
