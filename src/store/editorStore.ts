import { create } from 'zustand';
import type {
  VfxType,
  AppSettings,
  AspectRatioId,
  AudioDspConfig,
  ColorGrade,
  DrawingStroke,
  HardwareSettings,
  IconStyleConfig,
  Lang,
  MaskConfig,
  MaskEasing,
  MaskKeyframe,
  MediaAsset,
  PanZoomConfig,
  ProjectData,
  ShapeKind,
  ShapeStyleConfig,
  ShortcutAction,
  TextStyleConfig,
  ThemeId,
  TimelineClip,
  TimelineTrack,
  TimelineMarker,
  TrackKind,
  TransformConfig,
  TransitionConfig,
  VfxConfig,
  WorkspaceMode,
} from '../types/editor';
import { applySilencePlansToClips } from '../lib/silenceCutter';
import {
  ASPECT_RATIOS,
  createDefaultProject,
  defaultAudioDsp,
  defaultColorGrade,
  defaultIconStyle,
  defaultMask,
  defaultShapeStyle,
  defaultTextStyle,
  defaultTransform,
  defaultTransition,
  defaultVfx,
  VFX_PRESETS,
} from '../lib/presets';
import { DEFAULT_SHORTCUTS } from '../lib/shortcuts';
import { applyTheme } from '../lib/themes';
import { detectSystemLang, setCurrentLang } from '../i18n';
import { toast } from './uiStore';
import { importOptimizeReason, isLowSpecMachine, prepareThreads } from '../lib/hardwareTuning';
import {
  isAndroid,
  isTauri,
  openProjectDialog,
  readTextFileNative,
  saveProjectDialog,
  saveExportedMediaAndroid,
  getGcpNative,
  toMediaUrl,
  writeTextFileNative,
  type PickedMediaFile,
} from '../lib/platform';
import { extractAudioWaveform, renderSfxToBlobUrl } from '../lib/audioEngine';
import { evaluateMaskAtTime } from '../lib/compositor';
import { getHiddenMediaHost, isFrameNonBlack, needsCrossOrigin } from '../lib/usePlaybackEngine';
import {
  deleteLibraryProject as dbDeleteLibraryProject,
  loadProjectFromLibrary,
  loadProjectEntry,
  saveProjectToLibrary,
  clearProjectRecovery,
  loadProjectRecovery,
  saveProjectRecovery,
  type ProjectRecovery,
} from '../lib/localDb';
import { diskPathToUrl, persistAssetBlob, rememberSessionUrl, resolveProjectMedia } from '../lib/mediaResolver';
import type { AiTimelineAction } from '../ai/actions';
import { autoTransformKeyframes, canEditVisualAt, clipTime, evaluateTransform, frameTolerance, rebaseClipKeyframes, TRANSFORM_FIELDS, transformValues } from '../lib/keyframes';
import { DEFAULT_MOTION } from '../lib/motion';
import { DEFAULT_KEY } from '../lib/chromaKey';
import { MAX_ZOOM, MIN_ZOOM, frameAt, snapToFrame } from '../lib/frameGrid';
import { isFullFrame, measureSubject, reframeClips } from '../lib/reframe';
import type { ReframeMode } from '../lib/reframe';

const SETTINGS_KEY = 'gcp_video_editor_settings_v1';
const PROJECT_KEY = 'gcp_video_editor_autosave_v1';
const CURRENT_ID_KEY = 'gcp_video_editor_current_project_v1';
const MAX_HISTORY = 60;

const uid = (prefix: string) => `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

function defaultSettings(): AppSettings {
  const sysLang = detectSystemLang();
  return {
    lang: sysLang,
    langExplicit: false,
    theme: 'midnight-studio',
    mode: 'pro',
    shortcuts: { ...DEFAULT_SHORTCUTS },
    hardware: {
      gpuAcceleration: true,
      preferredEncoder: 'auto',
      autoProxy4k: false,
      proxyResolution: 720,
      ramCacheLimitMb: 2048,
      previewQuality: 'full',
      realtimeWaveforms: true,
      autoTune: true,
    },
    ai: {
      kind: 'gemini',
      apiKey: '',
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
      selectedModel: 'gemini-2.5-flash',
      autoSelectBest: true,
      models: [],
    },
    permissions: { asked: false },
    autoCheckUpdates: true,
  };
}

function loadSettings(): AppSettings {
  const base = defaultSettings();
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    const lang: Lang = parsed.langExplicit && parsed.lang ? parsed.lang : detectSystemLang();
    return {
      ...base,
      ...parsed,
      lang,
      shortcuts: { ...base.shortcuts, ...(parsed.shortcuts ?? {}) },
      hardware: {
        ...base.hardware,
        ...(parsed.hardware ?? {}),
        // 1.13.3: o WebView passou a ser o motor padrão para todos, uma única vez.
        ...(parsed.hardware?.previewEngineV2 ? {} : { previewEngine: 'webview' as const, previewEngineV2: true }),
      },
      ai: { ...base.ai, ...(parsed.ai ?? {}) },
      permissions: { ...base.permissions, ...(parsed.permissions ?? {}) },
    };
  } catch {
    return base;
  }
}

function persistSettings(s: AppSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
  } catch {
    /* quota ignore */
  }
}

let recoveryTimer: ReturnType<typeof setTimeout> | null = null;
let pendingRecovery: ProjectRecovery | null = null;
let recoveryWrite = Promise.resolve();
const RECOVERY_KEY = 'gcp_video_editor_recovery_v2';

function clearLegacyRecovery(projectId: string): void {
  try {
    if (localStorage.getItem(CURRENT_ID_KEY) === projectId) {
      localStorage.removeItem(PROJECT_KEY);
      localStorage.removeItem(CURRENT_ID_KEY);
    }
    const fallback = localStorage.getItem(RECOVERY_KEY);
    if (fallback && (JSON.parse(fallback) as ProjectRecovery).project.id === projectId) {
      localStorage.removeItem(RECOVERY_KEY);
    }
  } catch {
    // The IndexedDB recovery store can operate independently of localStorage.
  }
}

export function flushProjectRecovery(): Promise<void> {
  if (recoveryTimer) clearTimeout(recoveryTimer);
  recoveryTimer = null;
  const snapshot = pendingRecovery;
  pendingRecovery = null;
  if (snapshot) {
    recoveryWrite = recoveryWrite.then(async () => {
      try {
        await saveProjectRecovery(snapshot);
        clearLegacyRecovery(snapshot.project.id);
      } catch {
        try {
          localStorage.setItem(RECOVERY_KEY, JSON.stringify(snapshot));
        } catch {
          // Recovery is best effort. The explicit save command reports any write failure.
        }
      }
    });
  }
  return recoveryWrite;
}

function persistProject(project: ProjectData, filePath: string | null): void {
  pendingRecovery = { project, filePath };
  if (recoveryTimer) clearTimeout(recoveryTimer);
  recoveryTimer = setTimeout(flushProjectRecovery, 600);
}

async function forgetProjectRecovery(projectId: string): Promise<void> {
  if (pendingRecovery?.project.id === projectId) {
    if (recoveryTimer) clearTimeout(recoveryTimer);
    recoveryTimer = null;
    pendingRecovery = null;
  }
  recoveryWrite = recoveryWrite.then(async () => {
    await clearProjectRecovery(projectId).catch(() => {});
    clearLegacyRecovery(projectId);
  });
  await recoveryWrite;
}

async function findProjectRecovery(): Promise<ProjectRecovery | null> {
  let currentId: string | null = null;
  const recovery = await loadProjectRecovery().catch(() => null);
  try {
    const fallback = localStorage.getItem(RECOVERY_KEY);
    if (fallback) {
      const local = JSON.parse(fallback) as ProjectRecovery;
      if (!recovery || local.project.updatedAt >= recovery.project.updatedAt) return local;
    }
    const legacy = localStorage.getItem(PROJECT_KEY);
    if (legacy) {
      const project = JSON.parse(legacy) as ProjectData;
      if (Array.isArray(project.tracks) && Array.isArray(project.clips)) {
        return { project, filePath: null };
      }
    }
    currentId = localStorage.getItem(CURRENT_ID_KEY);
  } catch {
    // Try IndexedDB below.
  }
  if (recovery || !currentId) return recovery;
  const project = await loadProjectFromLibrary(currentId);
  return project ? { project, filePath: null } : null;
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', flushProjectRecovery);
  window.addEventListener('pagehide', flushProjectRecovery);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') void flushProjectRecovery();
  });
}

function cloneProject(p: ProjectData): ProjectData {
  return JSON.parse(JSON.stringify(p)) as ProjectData;
}

function computeTimelineDuration(clips: TimelineClip[]): number {
  const maxEnd = clips.reduce((acc, c) => Math.max(acc, c.start + c.duration), 0);
  return Math.max(12, Math.ceil(maxEnd + 4));
}

function findTrackByKind(project: ProjectData, kind: TrackKind): string {
  const found = project.tracks.find((t) => t.kind === kind && !t.locked);
  return found?.id ?? project.tracks[0]?.id ?? 'v1';
}

function createBaseClip(
  partial: Partial<TimelineClip> & Pick<TimelineClip, 'trackId' | 'kind' | 'name' | 'start' | 'duration'>,
): TimelineClip {
  return {
    id: uid('clip'),
    trimStart: 0,
    sourceDuration: partial.duration,
    speed: 1,
    transform: defaultTransform(),
    color: defaultColorGrade(),
    mask: defaultMask(),
    vfx: defaultVfx(),
    transitionIn: defaultTransition(),
    transitionOut: defaultTransition(),
    audio: defaultAudioDsp(),
    ...partial,
  };
}

async function extractNativeThumbnail(path: string, timeSec = 0.5): Promise<string | undefined> {
  if (!path || !isTauri() || isAndroid()) return undefined;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    const url = await invoke<string>('extract_frame_jpeg', {
      path,
      timeSec: Math.max(0, timeSec),
      maxWidth: 320,
    });
    return url || undefined;
  } catch {
    return undefined;
  }
}

async function probeBrowserMedia(
  src: string,
  kind: 'video' | 'image' | 'audio',
): Promise<{
  duration: number;
  width: number;
  height: number;
  thumbnail?: string;
  decodable: boolean;
  blackFrame?: boolean;
}> {
  if (typeof document === 'undefined') {
    return { duration: kind === 'image' ? 5 : 10, width: 1920, height: 1080, decodable: true };
  }
  if (kind === 'image') {
    return new Promise((resolve) => {
      const img = new Image();
      if (needsCrossOrigin(src)) img.crossOrigin = 'anonymous';
      const timer = setTimeout(() => resolve({ duration: 5, width: 1920, height: 1080, decodable: false }), 10000);
      img.onload = () => {
        clearTimeout(timer);
        resolve({
          duration: 5,
          width: img.naturalWidth || 1920,
          height: img.naturalHeight || 1080,
          thumbnail: makeImageThumbnail(img) ?? undefined,
          decodable: true,
        });
      };
      img.onerror = () => {
        clearTimeout(timer);
        resolve({ duration: 5, width: 1920, height: 1080, decodable: false });
      };
      img.src = src;
    });
  }
  if (kind === 'audio') {
    return new Promise((resolve) => {
      const el = document.createElement('audio');
      el.preload = 'metadata';
      const timer = setTimeout(() => resolve({ duration: 8, width: 0, height: 0, decodable: false }), 10000);
      el.onloadedmetadata = () => {
        clearTimeout(timer);
        resolve({
          duration: Number.isFinite(el.duration) && el.duration > 0 ? el.duration : 8,
          width: 0,
          height: 0,
          decodable: true,
        });
      };
      el.onerror = () => {
        clearTimeout(timer);
        resolve({ duration: 8, width: 0, height: 0, decodable: false });
      };
      el.src = src;
    });
  }
  return new Promise((resolve) => {
    const v = document.createElement('video');
    v.preload = 'auto';
    v.muted = true;
    v.playsInline = true;
    if (needsCrossOrigin(src)) v.crossOrigin = 'anonymous';
    Object.assign(v.style, { position: 'absolute', width: '160px', height: '90px', opacity: '0.001' });
    const host = getHiddenMediaHost();
    host.appendChild(v);
    let settled = false;
    const done = (decodable: boolean, thumb?: string, blackFrame = false) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({
        duration: Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 10,
        width: v.videoWidth || 1920,
        height: v.videoHeight || 1080,
        thumbnail: thumb,
        decodable,
        blackFrame,
      });
      v.pause();
      v.removeAttribute('src');
      v.load();
      v.remove();
    };
    const captureFrame = () => {
      if (v.videoWidth === 0) {
        done(false, undefined, true);
        return;
      }
      try {
        const c = document.createElement('canvas');
        const ratio = v.videoWidth / Math.max(1, v.videoHeight);
        c.width = 240;
        c.height = Math.max(90, Math.round(240 / Math.max(0.3, ratio)));
        const ctx = c.getContext('2d');
        if (ctx) {
          ctx.drawImage(v, 0, 0, c.width, c.height);
          const nonBlack = isFrameNonBlack(c);
          if (nonBlack) {
            done(true, c.toDataURL('image/jpeg', 0.76), false);
            return;
          }
          // Wait one short tick in case WebKitGTK/GStreamer just presented the decoded frame
          window.setTimeout(() => {
            if (settled) return;
            ctx.drawImage(v, 0, 0, c.width, c.height);
            const retryOk = isFrameNonBlack(c);
            done(true, retryOk ? c.toDataURL('image/jpeg', 0.76) : undefined, !retryOk);
          }, 180);
          return;
        }
      } catch {
        /* fallback */
      }
      done(true);
    };
    const timer = setTimeout(() => {
      const ok = v.videoWidth > 0 && v.readyState >= 2;
      done(ok, undefined, !ok);
    }, 9000);
    v.onloadedmetadata = () => {
      try {
        const target = Math.min(1.0, Math.max(0.15, (v.duration || 2) * 0.12));
        v.currentTime = target;
      } catch {
        /* ignore */
      }
    };
    v.onseeked = captureFrame;
    v.onerror = () => done(false, undefined, true);
    v.src = src;
  });
}

function makeImageThumbnail(img: HTMLImageElement): string | null {
  try {
    const c = document.createElement('canvas');
    const ratio = (img.naturalWidth || 16) / Math.max(1, img.naturalHeight || 9);
    c.width = 240;
    c.height = Math.max(60, Math.round(240 / Math.max(0.3, ratio)));
    const ctx = c.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.75);
  } catch {
    return null;
  }
}

export const AUDIO_EXTENSIONS = [
  'mp3', 'wav', 'ogg', 'oga', 'flac', 'm4a', 'aac', 'opus', 'wma', 'aif', 'aiff', 'ac3', 'amr', 'mka', 'weba',
];
export const IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'svg', 'avif', 'ico', 'tif', 'tiff', 'heic', 'heif'];

function guessMediaKind(name: string, mime?: string): 'video' | 'image' | 'audio' {
  const m = (mime ?? '').toLowerCase();
  if (m.startsWith('audio/')) return 'audio';
  if (m.startsWith('image/')) return 'image';
  if (m.startsWith('video/')) return 'video';
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  if (AUDIO_EXTENSIONS.includes(ext)) return 'audio';
  if (IMAGE_EXTENSIONS.includes(ext)) return 'image';
  return 'video';
}

const inFlightProxies = new Set<string>();
const prepQueue: { assetId: string; reason: 'compat' | 'proxy' }[] = [];
let mediaPreparation = Promise.resolve();
function queueMediaPreparation<T>(work: () => Promise<T>): Promise<T> {
  const result = mediaPreparation.then(work);
  mediaPreparation = result.then(() => {}, () => {});
  return result;
}

interface NativeProbe {
  duration: number;
  width: number;
  height: number;
  fps: number;
  has_video: boolean;
  has_audio: boolean;
  codec: string;
  size_bytes: number;
}

async function probeNative(path: string): Promise<NativeProbe | null> {
  if (!isTauri() || isAndroid()) return null;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    return await invoke<NativeProbe>('probe_media', { path });
  } catch {
    return null;
  }
}

const MAX_WAVE_PEAKS = 16_384;
const waveformRequests = new Set<string>();
let waveformQueue = Promise.resolve();

async function buildWaveform(asset: MediaAsset, ffmpegAvailable: boolean, samples: number): Promise<number[]> {
  if (asset.localPath && ffmpegAvailable && isTauri() && !isAndroid()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      const peaks = await invoke<number[]>('extract_waveform', { path: asset.localPath, samples });
      if (peaks.length) return peaks;
    } catch {
      /* fall through */
    }
  }
  const limit = (isAndroid() ? 180 : 450) * 1024 * 1024;
  if ((asset.sizeBytes ?? 0) > limit || asset.duration > 300) return [];
  return extractAudioWaveform(asset.src, samples);
}

/** Container/codec the current WebView decodes natively (WebKitGTK without gst-libav cannot play H.264). */
const audioTrackRequests = new Set<string>();
const optimizeChecks = new Set<string>();
let audioTrackQueue: Promise<void> = Promise.resolve();

function preferredProxyContainer(): 'mp4' | 'webm' {
  if (typeof document === 'undefined') return 'mp4';
  const v = document.createElement('video');
  const h264 = v.canPlayType('video/mp4; codecs="avc1.42E01E, mp4a.40.2"');
  if (h264 === 'probably' || h264 === 'maybe') return 'mp4';
  return 'webm';
}

export interface EditorState {
  project: ProjectData;
  settings: AppSettings;
  past: ProjectData[];
  future: ProjectData[];
  playhead: number;
  playing: boolean;
  zoomPxPerSec: number;
  snapEnabled: boolean;
  magneticGaps: boolean;
  selectedClipId: string | null;
  /** Multi-selection (Ctrl/Shift-click, Ctrl+A, or track selection). */
  selectedClipIds: string[];
  selectedTrackId: string | null;
  selectedTrackIds: string[];
  /** Live transcode progress (0..100) keyed by assetId. */
  transcodingAssets: Record<string, number>;
  /** Pre-edit media preparation shown as a blocking progress dialog (null when idle). */
  mediaPrep: {
    total: number;
    done: number;
    assetId: string;
    name: string;
    height: number;
    background: boolean;
  } | null;
  hardwareDetected: {
    cpuThreads: number;
    gpuEncoders: string[];
    recommendedEncoder: string;
    ffmpegAvailable: boolean;
    totalRamMb?: number;
    gpuName?: string;
    gpuAdapters?: string[];
    previewRenderer?: string;
    ffmpegChecked?: boolean;
  };

  // Lifecycle & Settings
  initApp: () => void;
  setHardwareDetected: (hw: EditorState['hardwareDetected']) => void;
  /** Detects CPU/RAM/GPU/FFmpeg and, when auto-tune is on, adapts the hardware settings. */
  detectHardware: () => Promise<void>;
  setLang: (lang: Lang, explicit?: boolean) => void;
  setTheme: (theme: ThemeId, accentOverride?: string) => void;
  setMode: (mode: WorkspaceMode) => void;
  setShortcut: (action: ShortcutAction, combo: string) => void;
  resetShortcuts: () => void;
  updateHardwareSettings: (patch: Partial<HardwareSettings>) => void;
  updateAiSettings: (patch: Partial<AppSettings['ai']>) => void;
  updatePermissions: (patch: Partial<AppSettings['permissions']>) => void;
  setAutoCheckUpdates: (v: boolean) => void;

  // Project Management
  newProject: (aspect?: AspectRatioId, name?: string) => void;
  setProjectName: (name: string) => void;
  /** Changes the canvas and reframes full-frame clips (`mode` defaults to the project's choice). */
  setAspectRatio: (aspect: AspectRatioId, mode?: ReframeMode) => void;
  projectDirty: boolean;
  projectFilePath: string | null;
  recoveryAvailable: boolean;
  saveProjectFile: () => Promise<boolean>;
  openProjectFile: () => Promise<boolean>;
  /** Rebuilds media URLs (after restart, project open or proxy creation). */
  rehydrateMedia: () => Promise<number>;
  checkProjectRecovery: () => Promise<void>;
  recoverProject: () => Promise<boolean>;
  dismissProjectRecovery: (projectId?: string) => Promise<void>;
  openLibraryProject: (id: string) => Promise<boolean>;
  deleteLibraryProject: (id: string) => Promise<boolean>;
  duplicateLibraryProject: (id: string) => Promise<boolean>;
  updateAsset: (assetId: string, patch: Partial<MediaAsset>) => void;
  ensureWaveform: (assetId: string) => Promise<void>;
  /** Builds the audio-only copy the native preview plays (desktop + FFmpeg, in the background). */
  ensureAudioTrack: (assetId: string) => void;
  /**
   * Builds the editing copy in the background (no dialog) for videos that are slow to seek:
   * long GOP (several seconds between keyframes) or heavy codecs (HEVC, ProRes, AV1...).
   */
  optimizeForEditing: (assetId: string) => void;
  /** Converts media the WebView cannot decode (HEVC, ProRes, AVI, WMV, MTS...) or 4K into a smooth proxy. */
  ensurePlayable: (
    assetId: string,
    reason?: 'compat' | 'proxy',
    opts?: { foreground?: boolean },
  ) => Promise<boolean>;
  /** Converts freshly imported videos before editing starts, with visible progress. */
  prepareImportedMedia: (jobs: { assetId: string; reason: 'compat' | 'proxy' }[]) => Promise<void>;
  sendMediaPrepToBackground: () => void;
  clearMediaLibrary: () => void;
  removeAsset: (assetId: string) => void;

  // History
  undo: () => void;
  redo: () => void;
  pushHistory: () => void;

  // Transport & Selection
  setPlayhead: (time: number) => void;
  stepFrames: (frames: number) => void;
  setPlaying: (playing: boolean) => void;
  togglePlay: () => void;
  setZoom: (pxPerSec: number) => void;
  toggleSnap: () => void;
  toggleMagneticGaps: () => void;
  closeTrackGaps: (trackId?: string) => number;
  selectClip: (id: string | null) => void;
  toggleClipSelection: (id: string) => void;
  selectAllClips: () => number;
  deselectAllClips: () => void;
  selectTrackClips: (trackId: string, additive?: boolean) => number;
  selectClipRange: (toClipId: string) => number;
  groupClips: (ids?: string[]) => boolean;
  ungroupClips: (clipId?: string) => boolean;
  /** Clip ids that act together with this clip (its group plus the multi-selection). */
  linkedClipIds: (clipId: string) => string[];
  selectTrack: (id: string | null) => void;
  getTotalDuration: () => number;

  // Media Import & "Open With"
  importPickedFiles: (
    files: PickedMediaFile[],
    autoPlaceOnTimeline?: boolean,
    dropTarget?: { trackId?: string; startTime?: number },
  ) => Promise<number>;
  /** Points a missing asset at a new file, keeping every clip that uses it. */
  relinkAsset: (assetId: string, file: PickedMediaFile) => Promise<boolean>;
  importLocalPaths: (
    paths: string[],
    autoPlaceOnTimeline?: boolean,
    dropTarget?: { trackId?: string; startTime?: number },
  ) => Promise<number>;
  createDemoClip: () => Promise<void>;
  addAssetToTimeline: (assetId: string, atTime?: number, targetTrackId?: string) => void;
  addAssetsSequenceToTimeline: (assetIds: string[]) => number;

  // Creative Clip Additions
  addTextClip: (style?: Partial<TextStyleConfig>, name?: string, atTime?: number) => string;
  addSubtitleClip: (text: string, start?: number, duration?: number, style?: Partial<TextStyleConfig>) => string;
  addStickerClip: (emoji: string, atTime?: number) => string;
  addIconClip: (iconName: string, style?: Partial<IconStyleConfig>, atTime?: number) => string;
  addShapeClip: (shape: ShapeKind, style?: Partial<ShapeStyleConfig>, atTime?: number) => string;
  /** Adds an effect (adjustment) layer that applies a VFX over everything below it. */
  addEffectClip: (vfx: VfxType, name: string, intensity?: number, speed?: number, atTime?: number) => string;
  addDrawingStroke: (stroke: DrawingStroke) => void;
  undoLastDrawingStroke: () => void;
  addSfxClip: (sfxId: string, name: string, atTime?: number) => Promise<string>;
  addVoiceoverClip: (url: string, duration: number, waveform: number[], name?: string, atTime?: number) => string;

  // Precision Editing
  splitAtPlayhead: (clipId?: string) => boolean;
  splitClipAt: (clipId: string, atTime: number) => boolean;
  deleteClip: (clipId?: string) => void;
  rippleDeleteClip: (clipId?: string) => void;
  duplicateClip: (clipId?: string) => void;
  /** `aligned`: the start was already snapped by the timeline (edges, guides, frame grid). */
  moveClip: (clipId: string, newStart: number, newTrackId?: string, aligned?: boolean) => void;
  trimClipLeft: (clipId: string, newStart: number) => void;
  trimClipRight: (clipId: string, newEnd: number) => void;
  detachAudio: (clipId?: string) => void;
  freezeFrameAtPlayhead: (clipId?: string) => void;
  reverseClip: (clipId?: string) => void;

  // Clip Property Updates
  updateClip: (clipId: string, patch: Partial<TimelineClip>, recordHistory?: boolean) => void;
  updateClipTransform: (clipId: string, patch: Partial<TransformConfig>, keyframe?: boolean) => void;
  deleteTransformKeyframe: (clipId: string, time: number) => void;
  updateClipPanZoom: (clipId: string, patch: Partial<PanZoomConfig>) => void;
  applyPanZoomPreset: (clipId: string, presetId: string) => void;
  updateClipColor: (clipId: string, patch: Partial<ColorGrade>) => void;
  updateClipMask: (clipId: string, patch: Partial<MaskConfig>) => void;
  upsertMaskKeyframe: (
    clipId: string,
    time?: number,
    patch?: Partial<Omit<MaskKeyframe, 'id' | 'time'>>,
  ) => void;
  deleteMaskKeyframe: (clipId: string, keyframeId: string) => void;
  clearMaskKeyframes: (clipId: string) => void;
  applyMaskMotionPreset: (clipId: string, presetId: string) => void;
  updateClipVfx: (clipId: string, patch: Partial<VfxConfig>) => void;
  updateClipTransition: (clipId: string, edge: 'in' | 'out', patch: Partial<TransitionConfig>) => void;
  updateClipAudio: (clipId: string, patch: Partial<AudioDspConfig>) => void;
  updateClipText: (clipId: string, patch: Partial<TextStyleConfig>) => void;
  updateClipIcon: (clipId: string, patch: Partial<IconStyleConfig>) => void;
  updateClipShape: (clipId: string, patch: Partial<ShapeStyleConfig>) => void;

  // Tracks & Markers & Range
  addTrack: (kind: TrackKind) => void;
  /** Tracks a clip may live on (video/image: video and overlay tracks; audio: audio and narration). */
  compatibleTracks: (clipId: string) => TimelineTrack[];
  /** Moves a clip (and nothing else) to another compatible track, or to a brand-new one. */
  moveClipToTrack: (clipId: string, trackId: string | 'new') => boolean;
  /**
   * Aligns clips by their sound. With several clips selected the given clip is the reference;
   * otherwise an audio clip is matched against the videos, or a video against the audio clips.
   */
  syncClipsByAudio: (clipId?: string) => Promise<{ synced: number; failed: number; reason?: 'none' | 'unreadable' }>;
  toggleTrackMute: (trackId: string) => void;
  toggleTrackSolo: (trackId: string) => void;
  toggleTrackLock: (trackId: string) => void;
  toggleTrackHidden: (trackId: string) => void;
  /** Same value for every given track (multi-selection from the track context menu). */
  setTracksFlag: (trackIds: string[], flag: 'muted' | 'solo' | 'locked' | 'hidden', value: boolean) => void;
  renameTrack: (trackId: string, name: string) => void;
  setTracksHeight: (trackIds: string[], height: number) => void;
  /** Moves a track one position up (-1) or down (1). Returns false at the edge. */
  moveTrack: (trackId: string, direction: -1 | 1) => boolean;
  /** Removes the clips of unlocked tracks. Returns how many clips were removed. */
  clearTracks: (trackIds: string[]) => number;
  /** Deletes tracks and their clips, always keeping at least one track. Returns how many went. */
  removeTracks: (trackIds: string[]) => number;
  addMarker: (label?: string, time?: number, color?: string) => void;
  removeMarker: (id: string) => void;
  updateMarker: (id: string, patch: Partial<Pick<TimelineMarker, 'label' | 'color' | 'time'>>) => void;
  /** Moves the needle to the previous (-1) or next (1) marker; false when there is none. */
  goToMarker: (direction: -1 | 1) => boolean;
  setInPoint: (time: number | null) => void;
  setOutPoint: (time: number | null) => void;

  // AI Director Integration
  applyAiActions: (actions: AiTimelineAction[]) => number;
  applySilenceCut: (
    plans: import('../lib/silenceCutter').ClipSilencePlan[],
    closeGaps?: boolean,
  ) => { segmentsRemoved: number; clipsAffected: number };
}

export const useEditorStore = create<EditorState>((set, get) => {
  const initialSettings = loadSettings();
  const initialProject = createDefaultProject();
  let editRevision = 0;
  let saveInProgress: Promise<boolean> | null = null;

  const commitProject = (updater: (p: ProjectData) => ProjectData, recordHistory = true) => {
    set((s) => {
      const updated = updater(s.project);
      if (updated === s.project) return s;
      const past = recordHistory ? [...s.past.slice(-(MAX_HISTORY - 1)), s.project] : s.past;
      const next = { ...updated, updatedAt: Date.now() };
      editRevision++;
      persistProject(next, s.projectFilePath);
      return { project: next, projectDirty: true, past, future: recordHistory ? [] : s.future };
    });
  };

  const loadProjectIntoState = (parsed: ProjectData, filePath: string | null, recovering = false) => {
    editRevision++;
    void flushProjectRecovery();
    const normalized: ProjectData = {
      ...parsed,
      id: parsed.id || uid('proj'),
      assets: Array.isArray(parsed.assets) ? parsed.assets : [],
      markers: Array.isArray(parsed.markers) ? parsed.markers : [],
    };
    set({
      project: normalized,
      projectFilePath: filePath,
      projectDirty: recovering,
      past: [],
      future: [],
      playhead: 0,
      playing: false,
      selectedClipId: normalized.clips[0]?.id ?? null,
      selectedClipIds: [],
      selectedTrackId: normalized.tracks[0]?.id ?? null,
      selectedTrackIds: [],
    });
    void get().rehydrateMedia();
  };

  return {
    project: initialProject,
    projectDirty: false,
    projectFilePath: null,
    recoveryAvailable: false,
    settings: initialSettings,
    past: [],
    future: [],
    playhead: 0,
    playing: false,
    zoomPxPerSec: 68,
    snapEnabled: true,
    magneticGaps: false,
    selectedClipId: initialProject.clips[0]?.id ?? null,
    selectedClipIds: [],
    selectedTrackId: initialProject.tracks[0]?.id ?? null,
    selectedTrackIds: [],
    transcodingAssets: {},
    mediaPrep: null,
    hardwareDetected: {
      cpuThreads: typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4,
      gpuEncoders: [],
      recommendedEncoder: 'libx264',
      ffmpegAvailable: false,
    },

    initApp: () => {
      const { settings } = get();
      setCurrentLang(settings.lang);
      applyTheme(settings.theme, settings.accentOverride);
    },

    setHardwareDetected: (hardwareDetected) => set({ hardwareDetected }),

    detectHardware: async () => {
      const { getHardwareInfo } = await import('../lib/platform');
      const { computeAutoTune } = await import('../lib/hardwareTuning');
      const hw = await getHardwareInfo();
      const detected = {
        cpuThreads: hw.cpu_threads,
        gpuEncoders: hw.gpu_encoders,
        recommendedEncoder: hw.recommended_encoder,
        ffmpegAvailable: hw.ffmpeg_available,
        totalRamMb: hw.total_ram_mb,
        gpuName: hw.gpu_name,
        gpuAdapters: hw.gpu_adapters,
        previewRenderer: hw.preview_renderer,
        ffmpegChecked: true,
      };
      set({ hardwareDetected: detected });
      if (get().settings.hardware.autoTune !== false) {
        get().updateHardwareSettings(
          computeAutoTune({ ...detected, isAndroid: isAndroid() }),
        );
      }
    },

    setLang: (lang, explicit = true) => {
      setCurrentLang(lang);
      set((s) => {
        const next = { ...s.settings, lang, langExplicit: explicit };
        persistSettings(next);
        return { settings: next };
      });
    },

    setTheme: (theme, accentOverride) => {
      applyTheme(theme, accentOverride);
      set((s) => {
        const next: AppSettings = {
          ...s.settings,
          theme,
          accentOverride: accentOverride !== undefined ? accentOverride : s.settings.accentOverride,
        };
        persistSettings(next);
        return { settings: next };
      });
    },

    setMode: (mode) =>
      set((s) => {
        const next = { ...s.settings, mode };
        persistSettings(next);
        return { settings: next };
      }),

    setShortcut: (action, combo) =>
      set((s) => {
        const next = {
          ...s.settings,
          shortcuts: { ...s.settings.shortcuts, [action]: combo },
        };
        persistSettings(next);
        return { settings: next };
      }),

    resetShortcuts: () =>
      set((s) => {
        const next = { ...s.settings, shortcuts: { ...DEFAULT_SHORTCUTS } };
        persistSettings(next);
        return { settings: next };
      }),

    updateHardwareSettings: (patch) =>
      set((s) => {
        const next = { ...s.settings, hardware: { ...s.settings.hardware, ...patch } };
        persistSettings(next);
        return { settings: next };
      }),

    updateAiSettings: (patch) =>
      set((s) => {
        const next = { ...s.settings, ai: { ...s.settings.ai, ...patch } };
        persistSettings(next);
        return { settings: next };
      }),

    updatePermissions: (patch) =>
      set((s) => {
        const next = {
          ...s.settings,
          permissions: { ...s.settings.permissions, ...patch, at: Date.now() },
        };
        persistSettings(next);
        return { settings: next };
      }),

    setAutoCheckUpdates: (autoCheckUpdates) =>
      set((s) => {
        const next = { ...s.settings, autoCheckUpdates };
        persistSettings(next);
        return { settings: next };
      }),

    newProject: (aspect = '16:9', name = 'Novo Projeto') => {
      editRevision++;
      void flushProjectRecovery();
      const fresh = createDefaultProject(name, aspect);
      set({
        project: fresh,
        projectDirty: false,
        projectFilePath: null,
        past: [],
        future: [],
        playhead: 0,
        playing: false,
        selectedClipId: null,
        selectedClipIds: [],
        selectedTrackId: fresh.tracks[0]?.id ?? null,
        selectedTrackIds: [],
      });
    },

    setProjectName: (name) => commitProject((p) => ({ ...p, name }), false),

    setAspectRatio: (aspectRatio, mode) => {
      const preset = ASPECT_RATIOS.find((a) => a.id === aspectRatio) ?? ASPECT_RATIOS[0];
      const before = get().project;
      const reframe = mode ?? before.reframe ?? 'smart';
      const { width, height } = preset;
      commitProject((p) => ({
        ...p,
        aspectRatio: preset.id,
        reframe,
        width,
        height,
        clips: reframeClips(p, width, height, reframe),
      }));
      if (reframe !== 'smart' || !isTauri() || isAndroid() || !get().hardwareDetected.ffmpegAvailable) return;
      // Smart: the crop follows the subject of each clip once a few of its frames are measured.
      const assets = new Map(before.assets.map((asset) => [asset.id, asset]));
      const targets = before.clips.filter((clip) => {
        const asset = clip.assetId ? assets.get(clip.assetId) : undefined;
        return asset?.kind === 'video' && isFullFrame(clip, asset, before);
      });
      if (!targets.length) return;
      void (async () => {
        const subjects = new Map<string, { cx: number; cy: number }>();
        for (const clip of targets) {
          const subject = await measureSubject(clip, assets.get(clip.assetId!)!, width, height).catch(() => undefined);
          if (subject) subjects.set(clip.id, subject);
        }
        const now = get().project;
        if (!subjects.size || now.width !== width || now.height !== height || now.reframe !== 'smart') return;
        const measured = reframeClips(before, width, height, 'smart', subjects);
        const byId = new Map(measured.map((clip) => [clip.id, clip]));
        commitProject((p) => ({
          ...p,
          clips: p.clips.map((clip) => {
            const next = subjects.has(clip.id) ? byId.get(clip.id) : undefined;
            // Only clips the user has not touched since the change are moved to the subject.
            return next && clip.transform.x === 0 && clip.transform.y === 0 ? { ...clip, transform: next.transform, transformKeyframes: next.transformKeyframes } : clip;
          }),
        }), false);
      })();
    },

    saveProjectFile: () => {
      if (saveInProgress) return saveInProgress;
      const { project, projectFilePath } = get();
      const revision = editRevision;
      const save = async () => {
        const safe = `${project.name.replace(/[\\/:*?"<>|]/g, '').trim() || 'projeto'}.gcpvid`;
        const json = JSON.stringify(project, null, 2);
        let path = projectFilePath;
        if (isTauri() && !isAndroid()) {
          path ??= await saveProjectDialog(safe);
          if (!path) return false;
          await writeTextFileNative(path, json);
        } else {
          const blob = new Blob([json], { type: 'application/json' });
          if (getGcpNative()) {
            const saved = await saveExportedMediaAndroid(blob, safe, blob.type);
            if (!saved.ok) throw new Error(saved.error);
          } else {
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = safe;
            a.click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
          }
        }
        await saveProjectToLibrary(project, path);
        const current = get();
        if (current.project.id === project.id) {
          const dirty = editRevision !== revision;
          set({ projectFilePath: path, projectDirty: dirty });
          if (dirty) persistProject(current.project, path);
          else await forgetProjectRecovery(project.id);
        }
        return true;
      };
      saveInProgress = save().finally(() => { saveInProgress = null; });
      return saveInProgress;
    },

    openProjectFile: async () => {
      const opened = await openProjectDialog();
      if (!opened) return false;
      try {
        const parsed = JSON.parse(opened.content) as ProjectData;
        if (!parsed || !Array.isArray(parsed.tracks) || !Array.isArray(parsed.clips)) return false;
        loadProjectIntoState(parsed, opened.path ?? null);
        await saveProjectToLibrary(get().project, opened.path ?? null);
        return true;
      } catch {
        return false;
      }
    },

    rehydrateMedia: async () => {
      const before = get().project;
      const { project: resolved, changed, missing } = await resolveProjectMedia(before);
      const current = get().project;
      if (changed && current.id === before.id) {
        const byId = new Map(resolved.assets.map((a) => [a.id, a]));
        const merged: ProjectData = {
          ...current,
          assets: current.assets.map((a) => {
            const r = byId.get(a.id);
            return r ? { ...a, src: r.src, missing: r.missing } : a;
          }),
        };
        if (get().projectDirty) persistProject(merged, get().projectFilePath);
        set({ project: merged });
      }
      return missing.length;
    },

    checkProjectRecovery: async () => {
      const recovery = await findProjectRecovery();
      const project = recovery?.project;
      set({ recoveryAvailable: Boolean(project && project.id !== get().project.id) });
    },

    recoverProject: async () => {
      const recovery = await findProjectRecovery();
      if (!recovery) return false;
      loadProjectIntoState(recovery.project, recovery.filePath, true);
      set({ recoveryAvailable: false });
      return true;
    },

    dismissProjectRecovery: async (projectId = get().project.id) => {
      await forgetProjectRecovery(projectId);
      await get().checkProjectRecovery();
    },

    openLibraryProject: async (id) => {
      if (id === get().project.id) return true;
      const saved = await loadProjectEntry(id);
      if (!saved) return false;
      let project = saved.project;
      if (saved.filePath) {
        try {
          const parsed = JSON.parse(await readTextFileNative(saved.filePath)) as ProjectData;
          if (!Array.isArray(parsed.tracks) || !Array.isArray(parsed.clips)) return false;
          project = parsed;
        } catch {
          return false;
        }
      }
      loadProjectIntoState(project, saved.filePath);
      return true;
    },

    deleteLibraryProject: async (id) => {
      const isCurrent = get().project.id === id;
      const ok = await dbDeleteLibraryProject(id);
      if (ok && isCurrent) {
        await forgetProjectRecovery(id);
        get().newProject(get().project.aspectRatio);
      }
      return ok;
    },

    duplicateLibraryProject: async (id) => {
      const source = id === get().project.id ? get().project : await loadProjectFromLibrary(id);
      if (!source) return false;
      const copy: ProjectData = {
        ...cloneProject(source),
        id: uid('proj'),
        name: `${source.name} (cópia)`,
        updatedAt: Date.now(),
      };
      return saveProjectToLibrary(copy);
    },

    updateAsset: (assetId, patch) =>
      commitProject(
        (p) => ({ ...p, assets: p.assets.map((a) => (a.id === assetId ? { ...a, ...patch } : a)) }),
        false,
      ),

    sendMediaPrepToBackground: () =>
      set((s) => (s.mediaPrep ? { mediaPrep: { ...s.mediaPrep, background: true } } : {})),

    prepareImportedMedia: async (jobs) => {
      if (!jobs.length) return;
      // Imports made while a batch is running join it instead of opening a second dialog.
      prepQueue.push(...jobs);
      const running = get().mediaPrep;
      if (running) {
        set({ mediaPrep: { ...running, total: running.total + jobs.length } });
        return;
      }
      let done = 0;
      let total = prepQueue.length;
      try {
        for (let job = prepQueue.shift(); job; job = prepQueue.shift()) {
          const asset = get().project.assets.find((a) => a.id === job!.assetId);
          total = Math.max(total, get().mediaPrep?.total ?? total);
          if (asset) {
            const { hardware } = get().settings;
            set({
              mediaPrep: {
                total,
                done,
                assetId: asset.id,
                name: asset.name,
                height: job.reason === 'proxy'
                  ? hardware.proxyResolution
                  : Math.min(1080, Math.max(720, asset.height || 1080)),
                background: get().mediaPrep?.background ?? false,
              },
            });
            await get().ensurePlayable(asset.id, job.reason, { foreground: true });
          }
          done++;
        }
      } finally {
        prepQueue.length = 0;
        set({ mediaPrep: null });
      }
    },

    optimizeForEditing: (assetId) => {
      const asset = get().project.assets.find((item) => item.id === assetId);
      const input = asset?.localPath;
      if (!asset || asset.kind !== 'video' || asset.proxyPath || asset.missing || !input) return;
      if (!isTauri() || isAndroid() || !get().hardwareDetected.ffmpegAvailable) return;
      if (get().settings.hardware.optimizeOnImport === 'off' || optimizeChecks.has(input)) return;
      optimizeChecks.add(input);
      void (async () => {
        const heavyCodec = /hevc|h265|prores|dnx|mpeg2|mpeg4|av1|vp9|mjpeg|wmv|vc1/i.test(asset.codec ?? '');
        let gop = 0;
        try {
          const { invoke } = await import('@tauri-apps/api/core');
          gop = await invoke<number>('probe_keyframes', { path: input });
        } catch {
          return;
        }
        // Above 1080p or 30 fps a software decoder spends most of the frame budget on pixels the
        // preview never shows: a light 12-frame-GOP copy keeps play and scrub real-time.
        const heavyPicture = (asset.width || 0) * (asset.height || 0) > 1920 * 1088 || (asset.fps || 0) > 31;
        if (!heavyCodec && !heavyPicture && !(gop > 2.5)) return;
        const current = get().project.assets.find((item) => item.id === assetId);
        if (!current || current.proxyPath || current.localPath !== input) return;
        await get().ensurePlayable(assetId, 'proxy');
      })();
    },

    ensureAudioTrack: (assetId) => {
      const asset = get().project.assets.find((item) => item.id === assetId);
      if (!asset || asset.kind !== 'video' || !asset.hasAudio || asset.audioPath || asset.missing) return;
      const input = asset.localPath || asset.proxyPath;
      if (!input || !isTauri() || isAndroid() || !get().hardwareDetected.ffmpegAvailable) return;
      if (audioTrackRequests.has(input)) return;
      audioTrackRequests.add(input);
      audioTrackQueue = audioTrackQueue.then(async () => {
        try {
          const { invoke } = await import('@tauri-apps/api/core');
          // AAC wherever the WebView decodes it (it also plays H.264 files' sound); Ogg otherwise.
          const probe = document.createElement('audio');
          const format = probe.canPlayType('audio/mp4; codecs="mp4a.40.2"') ? 'm4a' : 'ogg';
          const audioPath = await invoke<string>('prepare_audio', { inputPath: input, format });
          const current = get().project.assets.find((item) => item.id === assetId);
          if (!current || (current.localPath || current.proxyPath) !== input) return;
          set((state) => {
            const project = {
              ...state.project,
              assets: state.project.assets.map((item) => item.id === assetId ? { ...item, audioPath } : item),
            };
            if (state.projectDirty) persistProject(project, state.projectFilePath);
            return { project };
          });
        } catch {
          // The preview keeps playing the sound from the video file itself.
        }
      });
    },

    ensureWaveform: (assetId) => {
      const { project, hardwareDetected } = get();
      const asset = project.assets.find((item) => item.id === assetId);
      if (!asset?.hasAudio || !asset.src || asset.missing) return Promise.resolve();
      const samples = Math.max(256, Math.min(MAX_WAVE_PEAKS, Math.ceil(asset.duration * 30) || 256));
      if ((asset.waveform?.length ?? 0) >= samples) return Promise.resolve();
      const key = JSON.stringify([project.id, asset.id, asset.localPath || asset.src, hardwareDetected.ffmpegAvailable]);
      if (waveformRequests.has(key)) return Promise.resolve();
      waveformRequests.add(key);
      const request = waveformQueue.then(async () => {
        const currentAsset = () => {
          const { project: open } = get();
          return open.id === project.id && open.assets.find((item) =>
            item.id === asset.id && !item.missing && (asset.localPath ? item.localPath === asset.localPath : item.src === asset.src),
          );
        };
        const current = currentAsset();
        if (!current || (current.waveform?.length ?? 0) >= samples) return;
        const waveform = await buildWaveform(current, get().hardwareDetected.ffmpegAvailable, samples);
        if (waveform.length && currentAsset()) {
          const peaks = waveform.map((peak) => Math.round(peak * 1000) / 1000);
          set((state) => {
            const project = {
              ...state.project,
              assets: state.project.assets.map((item) => item.id === asset.id ? { ...item, waveform: peaks } : item),
            };
            if (state.projectDirty) persistProject(project, state.projectFilePath);
            return { project };
          });
        }
      }).catch(() => {}).finally(() => { waveformRequests.delete(key); });
      waveformQueue = request;
      return request;
    },

    ensurePlayable: (assetId, reason = 'compat', opts) => queueMediaPreparation(async () => {
      const asset = get().project.assets.find((a) => a.id === assetId);
      if (!asset || asset.kind !== 'video') return false;
      if (inFlightProxies.has(assetId) || (opts?.foreground && asset.proxyPath)) return false;
      // Startup race: hardware/FFmpeg detection runs in the background for a few seconds.
      for (let i = 0; i < 60 && !get().hardwareDetected.ffmpegChecked && isTauri() && !isAndroid(); i++) {
        await new Promise((r) => setTimeout(r, 250));
      }
      let inputPath = asset.localPath;
      // If a desktop video was dropped/picked as a Blob URL without a disk path, materialize it first so FFmpeg can transcode it!
      if (!inputPath && isTauri() && !isAndroid() && get().hardwareDetected.ffmpegAvailable && asset.src.startsWith('blob:')) {
        try {
          const { invoke } = await import('@tauri-apps/api/core');
          const buf = new Uint8Array(await (await fetch(asset.src)).arrayBuffer());
          const ext = asset.name.split('.').pop()?.toLowerCase() || 'mp4';
          let binary = '';
          const chunk = 0x8000;
          for (let i = 0; i < buf.length; i += chunk) {
            binary += String.fromCharCode(...buf.subarray(i, i + chunk));
          }
          const tempPath = await invoke<string>('write_temp_media', {
            name: `${asset.id}.${ext}`,
            dataBase64: btoa(binary),
          });
          if (tempPath) {
            inputPath = tempPath;
            get().updateAsset(assetId, { localPath: tempPath });
          }
        } catch {
          /* fall through */
        }
      }
      const canTranscode = isTauri() && !isAndroid() && get().hardwareDetected.ffmpegAvailable && Boolean(inputPath);
      if (!canTranscode || !inputPath) {
        if (reason === 'compat') {
          toast(
            `"${asset.name}": formato/codec não suportado pela pré-visualização deste dispositivo. Converta para MP4 (H.264) ou instale o FFmpeg.`,
            'warn',
          );
        }
        return false;
      }
      inFlightProxies.add(assetId);
      set((s) => ({ transcodingAssets: { ...s.transcodingAssets, [assetId]: 5 } }));
      const { hardware } = get().settings;
      const maxHeight = reason === 'proxy' ? hardware.proxyResolution : Math.min(1080, Math.max(720, asset.height || 1080));
      if (!opts?.foreground) {
        toast(
          reason === 'proxy'
            ? `Gerando proxy ${maxHeight}p para edição fluida: ${asset.name}`
            : `Transcodificando "${asset.name}" para reprodução compatível na prévia...`,
          'info',
        );
      }
      let unlistenProgress: (() => void) | null = null;
      try {
        const { invoke } = await import('@tauri-apps/api/core');
        try {
          const { listen } = await import('@tauri-apps/api/event');
          unlistenProgress = await listen<{ percent?: number; progress?: number }>('proxy-progress', (ev) => {
            const raw = ev.payload?.percent ?? (ev.payload?.progress !== undefined ? ev.payload.progress * 100 : undefined);
            if (typeof raw === 'number' && Number.isFinite(raw)) {
              const pct = Math.max(5, Math.min(98, Math.round(raw)));
              set((s) => ({ transcodingAssets: { ...s.transcodingAssets, [assetId]: pct } }));
            }
          });
        } catch {
          /* ignore */
        }

        const pref = preferredProxyContainer();
        // When `compat` runs on a Linux/WebKitGTK MP4/H.264 that ALREADY failed to decode or rendered black,
        // try MP4 baseline first only if codec wasn't already standard h264 — and ALWAYS verify decodability
        // with automatic fallback to VP8/Opus WebM (100% natively decoded by every WebKitGTK build!).
        const alreadyMp4H264 =
          reason === 'compat' &&
          (/\.mp4$/i.test(asset.name) || /h264|avc/i.test(asset.codec ?? '')) &&
          Boolean(asset.proxyPath);
        const containerOrder: Array<'mp4' | 'webm'> =
          pref === 'webm' || alreadyMp4H264 ? ['webm', 'mp4'] : ['mp4', 'webm'];

        let finalOut = '';
        let finalUrl = asset.src;
        let finalProbed: Awaited<ReturnType<typeof probeBrowserMedia>> | null = null;

        let conversionError: unknown;
        for (const container of containerOrder) {
          let out: string;
          try {
            out = await invoke<string>('prepare_media', {
              inputPath,
              maxHeight,
              container,
              gpu: hardware.gpuAcceleration && container === 'mp4',
              threads: opts?.foreground ? Math.min(4, prepareThreads(get().hardwareDetected.cpuThreads)) : 2,
            });
          } catch (error) {
            conversionError = error;
            continue;
          }
          const url = await diskPathToUrl(out);
          if (!url) continue;
          const probed = await probeBrowserMedia(url, 'video');
          if (probed.decodable) {
            finalOut = out;
            finalUrl = url;
            finalProbed = probed;
            break;
          }
          if (container === 'mp4' && containerOrder[0] === 'mp4' && reason === 'compat') {
            toast(`WebView não decodificou H.264 em "${asset.name}" — convertendo para WebM universal...`, 'info');
          }
        }

        if (!finalOut) throw new Error(
          conversionError ? String(conversionError) : 'A prévia não conseguiu reproduzir a cópia de edição.',
        );
        // A source may have been relinked while FFmpeg was running.
        if (get().project.assets.find((item) => item.id === assetId)?.src !== asset.src) return false;
        rememberSessionUrl(assetId, finalUrl);
        let thumb = finalProbed?.thumbnail || asset.thumbnail;
        if (!thumb) {
          thumb = await extractNativeThumbnail(finalOut, Math.min(1, (asset.duration || 4) * 0.15));
        }
        get().updateAsset(assetId, {
          proxyPath: finalOut,
          src: finalUrl,
          transcoded: reason === 'compat',
          missing: false,
          thumbnail: thumb,
          width: asset.width || finalProbed?.width || 0,
          height: asset.height || finalProbed?.height || 0,
          duration: asset.duration || finalProbed?.duration || 0,
        });
        toast(`Pronto: "${asset.name}" transcodificado e otimizado para edição.`, 'ok');
        return true;
      } catch (err) {
        toast(`Falha ao converter "${asset.name}": ${err instanceof Error ? err.message : String(err)}`, 'error');
        return false;
      } finally {
        unlistenProgress?.();
        inFlightProxies.delete(assetId);
        set((s) => {
          const next = { ...s.transcodingAssets };
          delete next[assetId];
          return { transcodingAssets: next };
        });
      }
    }),

    clearMediaLibrary: () => {
      const used = new Set(get().project.clips.map((clip) => clip.assetId));
      commitProject((p) => ({
        ...p,
        assets: p.assets.filter((asset) => used.has(asset.id))
          .map((asset) => ({ ...asset, hiddenFromLibrary: true })),
      }));
    },

    removeAsset: (assetId) =>
      commitProject((p) => ({
        ...p,
        assets: p.assets.filter((a) => a.id !== assetId),
        clips: p.clips.filter((c) => c.assetId !== assetId),
      })),

    undo: () =>
      set((s) => {
        if (s.past.length === 0) return s;
        const prev = s.past[s.past.length - 1];
        editRevision++;
        persistProject(prev, s.projectFilePath);
        return {
          project: prev,
          projectDirty: true,
          past: s.past.slice(0, -1),
          future: [s.project, ...s.future.slice(0, MAX_HISTORY - 1)],
        };
      }),

    redo: () =>
      set((s) => {
        if (s.future.length === 0) return s;
        const next = s.future[0];
        editRevision++;
        persistProject(next, s.projectFilePath);
        return {
          project: next,
          projectDirty: true,
          past: [...s.past.slice(-(MAX_HISTORY - 1)), s.project],
          future: s.future.slice(1),
        };
      }),

    pushHistory: () =>
      set((s) => ({
        past: [...s.past.slice(-(MAX_HISTORY - 1)), s.project],
        future: [],
      })),

    setPlayhead: (time) => set({ playhead: Math.max(0, Number.isFinite(time) ? time : 0) }),

    stepFrames: (frames) => {
      const { project, playhead } = get();
      const fps = project.fps || 30;
      // Step on the project's frame grid (no drift after many presses).
      const frame = Math.max(0, frameAt(playhead, fps) + frames);
      set({ playhead: snapToFrame(frame / fps, fps), playing: false });
    },

    setPlaying: (playing) => set({ playing }),
    togglePlay: () =>
      set((s) => {
        if (s.playing) return { playing: false };
        const end = s.project.clips.reduce((acc, c) => Math.max(acc, c.start + c.duration), 0);
        // In/Out points are reserved for exporting a range.
        const restart = end > 0 && s.playhead >= end - 0.05;
        return { playing: end > 0, playhead: restart ? 0 : s.playhead };
      }),
    setZoom: (pxPerSec) => set({ zoomPxPerSec: Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, pxPerSec)) }),
    toggleSnap: () => set((s) => ({ snapEnabled: !s.snapEnabled })),
    toggleMagneticGaps: () => set((s) => ({ magneticGaps: !s.magneticGaps })),
    closeTrackGaps: (trackId) => {
      let moved = 0;
      commitProject((p) => {
        const targetTrackIds = trackId
          ? [trackId]
          : p.tracks.filter((tr) => tr.kind === 'video' || tr.kind === 'audio').map((tr) => tr.id);
        const nextClips = [...p.clips];
        for (const tid of targetTrackIds) {
          const lane = nextClips
            .filter((c) => c.trackId === tid)
            .sort((a, b) => a.start - b.start);
          let cursor = 0;
          for (const clip of lane) {
            if (Math.abs(clip.start - cursor) > 0.02) {
              const idx = nextClips.findIndex((c) => c.id === clip.id);
              if (idx >= 0) {
                nextClips[idx] = { ...nextClips[idx], start: Number(cursor.toFixed(3)) };
                moved++;
              }
            }
            cursor += clip.duration;
          }
        }
        return { ...p, clips: nextClips };
      });
      return moved;
    },
    selectClip: (selectedClipId) =>
      set((s) => {
        const clip = selectedClipId ? s.project.clips.find((c) => c.id === selectedClipId) : undefined;
        return {
          selectedClipId,
          selectedTrackId: clip ? clip.trackId : s.selectedTrackId,
          // Clicking a clip that is part of the multi-selection keeps the selection (to drag it together).
          selectedClipIds: selectedClipId && s.selectedClipIds.includes(selectedClipId) ? s.selectedClipIds : [],
          selectedTrackIds: selectedClipId && s.selectedClipIds.includes(selectedClipId) ? s.selectedTrackIds : [],
        };
      }),

    toggleClipSelection: (id) =>
      set((s) => {
        const base = s.selectedClipIds.length > 0 ? s.selectedClipIds : s.selectedClipId ? [s.selectedClipId] : [];
        const next = base.includes(id) ? base.filter((x) => x !== id) : [...base, id];
        const clip = s.project.clips.find((c) => c.id === id);
        return {
          selectedClipIds: next,
          selectedClipId: next.includes(id) ? id : next[next.length - 1] ?? null,
          selectedTrackId: clip ? clip.trackId : s.selectedTrackId,
        };
      }),

    selectAllClips: () => {
      const { project } = get();
      const lockedTrackIds = new Set(project.tracks.filter((tr) => tr.locked).map((tr) => tr.id));
      const selectableClips = project.clips.filter((c) => !lockedTrackIds.has(c.trackId));
      const allTrackIds = project.tracks.filter((tr) => !tr.locked).map((tr) => tr.id);
      const ids = selectableClips.map((c) => c.id);
      set({
        selectedClipIds: ids,
        selectedClipId: ids[0] ?? null,
        selectedTrackIds: allTrackIds,
        selectedTrackId: allTrackIds[0] ?? null,
      });
      return ids.length;
    },

    deselectAllClips: () =>
      set({
        selectedClipId: null,
        selectedClipIds: [],
        selectedTrackIds: [],
      }),

    selectTrackClips: (trackId, additive = false) => {
      const { project, selectedClipIds, selectedClipId, selectedTrackIds } = get();
      const track = project.tracks.find((tr) => tr.id === trackId);
      if (!track || track.locked) return 0;
      const trackClips = project.clips
        .filter((c) => c.trackId === trackId)
        .sort((a, b) => a.start - b.start)
        .map((c) => c.id);

      if (!additive) {
        set({
          selectedTrackId: trackId,
          selectedTrackIds: [trackId],
          selectedClipIds: trackClips,
          selectedClipId: trackClips[0] ?? null,
        });
        return trackClips.length;
      }

      const alreadySelectedTrack = selectedTrackIds.includes(trackId);
      const baseClips = selectedClipIds.length > 0 ? selectedClipIds : selectedClipId ? [selectedClipId] : [];
      const trackClipSet = new Set(trackClips);
      let nextTracks: string[];
      let nextClips: string[];
      if (alreadySelectedTrack) {
        nextTracks = selectedTrackIds.filter((tid) => tid !== trackId);
        nextClips = baseClips.filter((cid) => !trackClipSet.has(cid));
      } else {
        nextTracks = Array.from(new Set([...selectedTrackIds, trackId]));
        nextClips = Array.from(new Set([...baseClips, ...trackClips]));
      }
      set({
        selectedTrackId: nextTracks[nextTracks.length - 1] ?? trackId,
        selectedTrackIds: nextTracks,
        selectedClipIds: nextClips,
        selectedClipId: nextClips[nextClips.length - 1] ?? null,
      });
      return nextClips.length;
    },

    selectClipRange: (toClipId) => {
      const { project, selectedClipId, selectedClipIds } = get();
      const target = project.clips.find((c) => c.id === toClipId);
      if (!target) return 0;
      const anchor = selectedClipId ? project.clips.find((c) => c.id === selectedClipId) : undefined;
      if (!anchor) {
        set({ selectedClipId: toClipId, selectedClipIds: [toClipId], selectedTrackId: target.trackId });
        return 1;
      }
      const minT = Math.min(anchor.start, target.start);
      const maxT = Math.max(anchor.start + anchor.duration, target.start + target.duration);
      const sameTrack = anchor.trackId === target.trackId;
      const trackOrder = project.tracks.map((tr) => tr.id);
      const tIdxA = trackOrder.indexOf(anchor.trackId);
      const tIdxB = trackOrder.indexOf(target.trackId);
      const minTrack = Math.min(tIdxA, tIdxB);
      const maxTrack = Math.max(tIdxA, tIdxB);
      const lockedSet = new Set(project.tracks.filter((tr) => tr.locked).map((tr) => tr.id));

      const rangeIds = project.clips
        .filter((c) => {
          if (lockedSet.has(c.trackId)) return false;
          if (sameTrack && c.trackId !== target.trackId) return false;
          if (!sameTrack) {
            const idx = trackOrder.indexOf(c.trackId);
            if (idx < minTrack || idx > maxTrack) return false;
          }
          return c.start + c.duration > minT + 0.01 && c.start < maxT - 0.01;
        })
        .map((c) => c.id);

      const merged = Array.from(new Set([...selectedClipIds, anchor.id, ...rangeIds, target.id]));
      set({
        selectedClipIds: merged,
        selectedClipId: target.id,
        selectedTrackId: target.trackId,
      });
      return merged.length;
    },

    linkedClipIds: (clipId) => {
      const { project, selectedClipIds } = get();
      const clip = project.clips.find((c) => c.id === clipId);
      if (!clip) return [];
      const ids = new Set<string>([clipId]);
      if (selectedClipIds.includes(clipId)) selectedClipIds.forEach((x) => ids.add(x));
      const groups = new Set<string>();
      for (const id of ids) {
        const g = project.clips.find((c) => c.id === id)?.groupId;
        if (g) groups.add(g);
      }
      if (groups.size) project.clips.forEach((c) => c.groupId && groups.has(c.groupId) && ids.add(c.id));
      return [...ids];
    },

    groupClips: (ids) => {
      const { selectedClipIds, selectedClipId, project } = get();
      const list = (ids && ids.length ? ids : selectedClipIds.length ? selectedClipIds : selectedClipId ? [selectedClipId] : [])
        .filter((id) => project.clips.some((c) => c.id === id));
      // Include the members of any group already touched, so groups merge instead of splitting.
      const touched = new Set(project.clips.filter((c) => list.includes(c.id) && c.groupId).map((c) => c.groupId!));
      const all = new Set(list);
      project.clips.forEach((c) => c.groupId && touched.has(c.groupId) && all.add(c.id));
      if (all.size < 2) return false;
      const gid = uid('grp');
      commitProject((p) => ({ ...p, clips: p.clips.map((c) => (all.has(c.id) ? { ...c, groupId: gid } : c)) }));
      set({ selectedClipIds: [] });
      return true;
    },

    ungroupClips: (clipId) => {
      const target = clipId ?? get().selectedClipId;
      const gid = get().project.clips.find((c) => c.id === target)?.groupId;
      if (!gid) return false;
      commitProject((p) => ({
        ...p,
        clips: p.clips.map((c) => (c.groupId === gid ? { ...c, groupId: undefined } : c)),
      }));
      return true;
    },
    selectTrack: (selectedTrackId) => set({ selectedTrackId }),
    getTotalDuration: () => computeTimelineDuration(get().project.clips),

    importPickedFiles: async (files, autoPlaceOnTimeline = false, dropTarget) => {
      let count = 0;
      const projectId = get().project.id;
      let cursorTime = dropTarget?.startTime;
      const prepJobs: { assetId: string; reason: 'compat' | 'proxy' }[] = [];
      for (const f of files) {
        if (f.name.toLowerCase().endsWith('.gcpvid') && f.file) {
          try {
            const text = await f.file.text();
            const parsed = JSON.parse(text) as ProjectData;
            if (parsed.tracks && parsed.clips) {
              if (get().projectDirty) return 0;
              loadProjectIntoState(parsed, f.path ?? null);
              await saveProjectToLibrary(get().project, f.path ?? null);
              return 1;
            }
          } catch {
            /* ignore */
          }
        }
        const kind = guessMediaKind(f.name, f.file?.type);
        const src = (f.path && await diskPathToUrl(f.path)) || f.url;
        if (!src) continue;
        const probed = await probeBrowserMedia(src, kind);
        const nativeInfo = f.path ? await probeNative(f.path) : null;
        if (nativeInfo) {
          if (nativeInfo.duration > 0) probed.duration = nativeInfo.duration;
          if (nativeInfo.width > 0) {
            probed.width = nativeInfo.width;
            probed.height = nativeInfo.height;
          }
        }
        let thumb = probed.thumbnail;
        if (kind === 'video' && !thumb && f.path && get().hardwareDetected.ffmpegAvailable) {
          thumb = await extractNativeThumbnail(f.path, Math.min(1, (probed.duration || 4) * 0.12));
        }
        const asset: MediaAsset = {
          id: uid('asset'),
          name: f.name,
          kind,
          src,
          localPath: f.path,
          duration: probed.duration,
          width: probed.width,
          height: probed.height,
          fps: nativeInfo?.fps ? Math.round(nativeInfo.fps * 100) / 100 : 30,
          hasAudio: nativeInfo ? nativeInfo.has_audio : kind === 'audio' || kind === 'video',
          thumbnail: thumb,
          sizeBytes: f.file?.size ?? nativeInfo?.size_bytes,
          codec: nativeInfo?.codec,
        };
        if (get().project.id !== projectId) break;
        rememberSessionUrl(asset.id, src);
        if (!f.path && f.file) {
          // No disk path (Android, browser, HTML5 drag & drop): keep the bytes so it survives restarts.
          void persistAssetBlob(asset.id, f.file, f.name);
        }
        commitProject((p) => ({ ...p, assets: [...p.assets, asset] }));
        if (autoPlaceOnTimeline) {
          get().addAssetToTimeline(asset.id, cursorTime, dropTarget?.trackId);
          if (cursorTime !== undefined) {
            cursorTime = Number((cursorTime + (asset.duration || 5)).toFixed(3));
          }
        }
        if (kind === 'video' && f.path && isTauri() && !isAndroid()) {
          const hw = get().hardwareDetected;
          const { hardware } = get().settings;
          const reason = importOptimizeReason(
            { width: asset.width, height: asset.height, fps: asset.fps, codec: asset.codec },
            {
              mode: hardware.optimizeOnImport,
              proxyResolution: hardware.proxyResolution,
              autoProxy4k: hardware.autoProxy4k,
              lowSpec: isLowSpecMachine({ ...hw, isAndroid: false }),
              decodable: probed.decodable,
            },
          );
          if (reason) prepJobs.push({ assetId: asset.id, reason });
        }
        if (asset.hasAudio) void get().ensureWaveform(asset.id);
        count++;
      }
      // Editing copies are built now, before the first cut, never in the middle of playback.
      if (prepJobs.length && (get().hardwareDetected.ffmpegAvailable || !get().hardwareDetected.ffmpegChecked)) {
        void get().prepareImportedMedia(prepJobs);
      }
      return count;
    },

    relinkAsset: async (assetId, f) => {
      const asset = get().project.assets.find((a) => a.id === assetId);
      if (!asset) return false;
      const src = (f.path && await diskPathToUrl(f.path)) || f.url;
      if (!src) return false;
      const probed = await probeBrowserMedia(src, asset.kind);
      let thumb = probed.thumbnail;
      if (asset.kind === 'video' && !thumb && f.path && get().hardwareDetected.ffmpegAvailable) {
        thumb = await extractNativeThumbnail(f.path, Math.min(1, (probed.duration || 4) * 0.12));
      }
      rememberSessionUrl(assetId, src);
      if (!f.path && f.file) void persistAssetBlob(assetId, f.file, f.name);
      commitProject(
        (p) => ({
          ...p,
          assets: p.assets.map((a) =>
            a.id === assetId
              ? {
                  ...a,
                  src,
                  localPath: f.path,
                  proxyPath: undefined,
                  waveform: undefined,
                  missing: false,
                  thumbnail: thumb || a.thumbnail,
                  sizeBytes: f.file?.size ?? a.sizeBytes,
                }
              : a,
          ),
        }),
        false,
      );
      void get().ensureWaveform(assetId);
      return true;
    },

    importLocalPaths: async (paths, autoPlaceOnTimeline = true, dropTarget) => {
      const picked: PickedMediaFile[] = [];
      for (const rawPath of paths) {
        const clean = rawPath.trim();
        if (!clean) continue;
        const name = clean.split(/[\\/]/).pop() || 'media';
        if (name.toLowerCase().endsWith('.gcpvid')) {
          try {
            const text = await readTextFileNative(clean);
            const parsed = JSON.parse(text) as ProjectData;
            if (parsed.tracks && parsed.clips) {
              if (get().projectDirty) return 0;
              loadProjectIntoState(parsed, clean);
              await saveProjectToLibrary(get().project, clean);
              return 1;
            }
          } catch {
            /* fallback */
          }
        }
        picked.push({
          name,
          url: toMediaUrl(clean),
          path: clean,
        });
      }
      return get().importPickedFiles(picked, autoPlaceOnTimeline, dropTarget);
    },

    createDemoClip: async () => {
      // Generates a rich high-res cinema gradient still + animated title + upbeat chime for immediate testing
      const c = document.createElement('canvas');
      c.width = 1280;
      c.height = 720;
      const ctx = c.getContext('2d');
      if (ctx) {
        const g = ctx.createLinearGradient(0, 0, 1280, 720);
        g.addColorStop(0, '#0f3b4c');
        g.addColorStop(0.5, '#1b4f72');
        g.addColorStop(1, '#d97757');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, 1280, 720);
        // Cinema sun & mountain silhouettes
        ctx.fillStyle = '#ffd166';
        ctx.beginPath();
        ctx.arc(360, 260, 88, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(10, 22, 36, 0.72)';
        ctx.beginPath();
        ctx.moveTo(0, 720);
        ctx.lineTo(0, 520);
        ctx.lineTo(310, 340);
        ctx.lineTo(590, 500);
        ctx.lineTo(880, 310);
        ctx.lineTo(1280, 510);
        ctx.lineTo(1280, 720);
        ctx.closePath();
        ctx.fill();
      }
      const dataUrl = c.toDataURL('image/png');
      const asset: MediaAsset = {
        id: uid('asset'),
        name: 'Cena Cinema Demo.png',
        kind: 'image',
        src: dataUrl,
        duration: 8,
        width: 1280,
        height: 720,
        fps: 30,
        hasAudio: false,
        thumbnail: dataUrl,
      };
      commitProject((p) => {
        const vTrack = findTrackByKind(p, 'video');
        const tTrack = findTrackByKind(p, 'overlay');
        const subTrack = findTrackByKind(p, 'subtitle');
        const mainClip = createBaseClip({
          trackId: vTrack,
          assetId: asset.id,
          kind: 'image',
          name: 'Cena Cinema Demo',
          start: 0,
          duration: 8,
          vfx: { type: 'ken-burns', intensity: 60, speed: 1 },
          transitionIn: { type: 'cross-dissolve', duration: 0.7 },
        });
        const titleClip = createBaseClip({
          trackId: tTrack,
          kind: 'text',
          name: 'GCP-Video Editor',
          start: 0.5,
          duration: 4.5,
          transform: { ...defaultTransform(), y: -12 },
          textStyle: {
            ...defaultTextStyle('GCP-Video Editor'),
            fontSize: 68,
            fontWeight: 800,
            color: '#ffffff',
            bgColor: '#0d3b46',
            bgOpacity: 0.72,
            bgRadius: 18,
            animationIn: 'pop',
            animationOut: 'fade',
          },
        });
        const subClip = createBaseClip({
          trackId: subTrack,
          kind: 'subtitle',
          name: 'Legenda Demo',
          start: 1.0,
          duration: 5.5,
          transform: { ...defaultTransform(), y: 36 },
          textStyle: {
            ...defaultTextStyle('Edição cinematográfica com IA, GPU e áudio de estúdio'),
            fontSize: 34,
            fontWeight: 700,
            color: '#ffd166',
            strokeColor: '#000000',
            strokeWidth: 4,
            bgColor: '#000000',
            bgOpacity: 0.55,
            animationIn: 'karaoke',
            highlightColor: '#38bdf8',
          },
        });
        return {
          ...p,
          assets: [...p.assets, asset],
          clips: [...p.clips, mainClip, titleClip, subClip],
        };
      });
      const latest = get().project.clips[get().project.clips.length - 3];
      if (latest) set({ selectedClipId: latest.id, playhead: 1.5 });
    },

    addAssetToTimeline: (assetId, atTime, targetTrackId) => {
      const { project } = get();
      const asset = project.assets.find((a) => a.id === assetId);
      if (!asset) return;
      const trackKind: TrackKind = asset.kind === 'audio' ? 'audio' : 'video';
      const preferredTrack = targetTrackId
        ? project.tracks.find(
            (tr) =>
              tr.id === targetTrackId &&
              !tr.locked &&
              (asset.kind === 'audio' ? tr.kind === 'audio' || tr.kind === 'voiceover' : tr.kind === 'video' || tr.kind === 'overlay'),
          )
        : undefined;
      const trackId = preferredTrack?.id ?? findTrackByKind(project, trackKind);
      const laneEnd = project.clips
        .filter((c) => c.trackId === trackId)
        .reduce((acc, c) => Math.max(acc, c.start + c.duration), 0);
      const start = atTime !== undefined ? Math.max(0, atTime) : laneEnd;
      const clip = createBaseClip({
        trackId,
        assetId: asset.id,
        kind: asset.kind,
        name: asset.name,
        start,
        duration: asset.duration || 5,
        sourceDuration: asset.duration || 5,
      });
      commitProject((p) => ({ ...p, clips: [...p.clips, clip] }));
      set({ selectedClipId: clip.id, selectedTrackId: trackId });
    },

    addAssetsSequenceToTimeline: (assetIds) => {
      const { project } = get();
      const validAssets = assetIds
        .map((id) => project.assets.find((a) => a.id === id))
        .filter((a): a is MediaAsset => Boolean(a));
      if (validAssets.length === 0) return 0;

      let lastId: string | null = null;
      commitProject((p) => {
        const cursors = new Map<string, number>();
        const newClips: TimelineClip[] = [];
        for (const asset of validAssets) {
          const trackKind: TrackKind = asset.kind === 'audio' ? 'audio' : 'video';
          const trackId = findTrackByKind(p, trackKind);
          if (!cursors.has(trackId)) {
            const laneEnd = p.clips
              .filter((c) => c.trackId === trackId)
              .reduce((acc, c) => Math.max(acc, c.start + c.duration), 0);
            cursors.set(trackId, laneEnd);
          }
          const start = cursors.get(trackId) ?? 0;
          const dur = asset.duration || 5;
          const clip = createBaseClip({
            trackId,
            assetId: asset.id,
            kind: asset.kind,
            name: asset.name,
            start: Number(start.toFixed(3)),
            duration: dur,
            sourceDuration: dur,
          });
          newClips.push(clip);
          lastId = clip.id;
          cursors.set(trackId, start + dur);
        }
        return { ...p, clips: [...p.clips, ...newClips] };
      });
      if (lastId) set({ selectedClipId: lastId });
      return validAssets.length;
    },

    addTextClip: (style, name, atTime) => {
      const { project, playhead } = get();
      const trackId = findTrackByKind(project, 'overlay');
      const fullStyle = { ...defaultTextStyle(style?.text ?? 'Título Premium'), ...style };
      const clip = createBaseClip({
        trackId,
        kind: 'text',
        name: name ?? fullStyle.text.slice(0, 26),
        start: atTime ?? playhead,
        duration: 4,
        textStyle: fullStyle,
      });
      commitProject((p) => ({ ...p, clips: [...p.clips, clip] }));
      set({ selectedClipId: clip.id });
      return clip.id;
    },

    addSubtitleClip: (text, start, duration = 3.2, style) => {
      const { project, playhead } = get();
      const trackId = findTrackByKind(project, 'subtitle');
      const clip = createBaseClip({
        trackId,
        kind: 'subtitle',
        name: text.slice(0, 28) || 'Legenda',
        start: start ?? playhead,
        duration,
        transform: { ...defaultTransform(), y: 36 },
        textStyle: {
          ...defaultTextStyle(text),
          fontSize: 36,
          fontWeight: 800,
          color: '#ffffff',
          strokeColor: '#000000',
          strokeWidth: 4,
          bgColor: '#000000',
          bgOpacity: 0.62,
          bgRadius: 12,
          animationIn: 'karaoke',
          highlightColor: '#ffd166',
          ...style,
        },
      });
      commitProject((p) => ({ ...p, clips: [...p.clips, clip] }));
      set({ selectedClipId: clip.id });
      return clip.id;
    },

    addStickerClip: (emoji, atTime) => {
      const { project, playhead } = get();
      const trackId = findTrackByKind(project, 'overlay');
      const clip = createBaseClip({
        trackId,
        kind: 'sticker',
        name: `Sticker ${emoji}`,
        start: atTime ?? playhead,
        duration: 3.5,
        stickerEmoji: emoji,
      });
      commitProject((p) => ({ ...p, clips: [...p.clips, clip] }));
      set({ selectedClipId: clip.id });
      return clip.id;
    },

    addIconClip: (iconName, style, atTime) => {
      const { project, playhead } = get();
      const trackId = findTrackByKind(project, 'overlay');
      const clip = createBaseClip({
        trackId,
        kind: 'icon',
        name: `Ícone ${iconName}`,
        start: atTime ?? playhead,
        duration: 4,
        iconStyle: { ...defaultIconStyle(iconName), ...style },
      });
      commitProject((p) => ({ ...p, clips: [...p.clips, clip] }));
      set({ selectedClipId: clip.id });
      return clip.id;
    },

    addShapeClip: (shape, style, atTime) => {
      const { project, playhead } = get();
      const trackId = findTrackByKind(project, 'overlay');
      const clip = createBaseClip({
        trackId,
        kind: 'shape',
        name: `Forma ${shape}`,
        start: atTime ?? playhead,
        duration: 4,
        shapeStyle: { ...defaultShapeStyle(shape), ...style },
      });
      commitProject((p) => ({ ...p, clips: [...p.clips, clip] }));
      set({ selectedClipId: clip.id });
      return clip.id;
    },

    addEffectClip: (vfx, name, intensity = 75, speed = 1, atTime) => {
      const { project, playhead } = get();
      get().pushHistory();
      const trackId = findTrackByKind(project, 'overlay');
      const clip = createBaseClip({
        trackId,
        kind: 'effect',
        name,
        start: Math.max(0, atTime ?? playhead),
        duration: 4,
      });
      clip.vfx = { ...clip.vfx, type: vfx, intensity, speed };
      commitProject((p) => ({ ...p, clips: [...p.clips, clip] }));
      set({ selectedClipId: clip.id, selectedClipIds: [] });
      return clip.id;
    },

    addDrawingStroke: (stroke) => {
      const { project, playhead } = get();
      const existing = project.clips.find(
        (c) => c.kind === 'drawing' && playhead >= c.start && playhead <= c.start + c.duration,
      );
      if (existing) {
        commitProject((p) => ({
          ...p,
          clips: p.clips.map((c) =>
            c.id === existing.id ? { ...c, strokes: [...(c.strokes ?? []), stroke] } : c,
          ),
        }));
        set({ selectedClipId: existing.id });
      } else {
        const trackId = findTrackByKind(project, 'overlay');
        const clip = createBaseClip({
          trackId,
          kind: 'drawing',
          name: 'Desenho em Tela',
          start: playhead,
          duration: 5,
          strokes: [stroke],
        });
        commitProject((p) => ({ ...p, clips: [...p.clips, clip] }));
        set({ selectedClipId: clip.id });
      }
    },

    undoLastDrawingStroke: () => {
      const { project, playhead } = get();
      const existing = project.clips.find(
        (c) => c.kind === 'drawing' && playhead >= c.start && playhead <= c.start + c.duration,
      );
      if (!existing || !existing.strokes?.length) return;
      commitProject((p) => ({
        ...p,
        clips: p.clips.map((c) =>
          c.id === existing.id ? { ...c, strokes: (c.strokes ?? []).slice(0, -1) } : c,
        ),
      }));
    },

    addSfxClip: async (sfxId, name, atTime) => {
      const rendered = await renderSfxToBlobUrl(sfxId);
      const { project, playhead } = get();
      const asset: MediaAsset = {
        id: uid('sfx'),
        name,
        kind: 'audio',
        src: rendered.url,
        duration: rendered.duration,
        width: 0,
        height: 0,
        fps: 30,
        hasAudio: true,
        waveform: rendered.waveform,
        sfxId,
      };
      const trackId = findTrackByKind(project, 'audio');
      const clip = createBaseClip({
        trackId,
        assetId: asset.id,
        kind: 'sfx',
        name,
        start: atTime ?? playhead,
        duration: rendered.duration,
        sourceDuration: rendered.duration,
        sfxId,
      });
      commitProject((p) => ({
        ...p,
        assets: [...p.assets, asset],
        clips: [...p.clips, clip],
      }));
      set({ selectedClipId: clip.id });
      return clip.id;
    },

    addVoiceoverClip: (url, duration, waveform, name = 'Narração', atTime) => {
      const { project, playhead } = get();
      const asset: MediaAsset = {
        id: uid('vo'),
        name,
        kind: 'audio',
        src: url,
        duration,
        width: 0,
        height: 0,
        fps: 30,
        hasAudio: true,
        waveform,
      };
      rememberSessionUrl(asset.id, url);
      void persistAssetBlob(asset.id, url, name);
      const trackId = findTrackByKind(project, 'voiceover');
      const clip = createBaseClip({
        trackId,
        assetId: asset.id,
        kind: 'voiceover',
        name,
        start: atTime ?? playhead,
        duration,
        sourceDuration: duration,
        audio: {
          ...defaultAudioDsp(),
          noiseReduction: 25,
          compressor: true,
          voiceIsolation: true,
        },
      });
      commitProject((p) => ({
        ...p,
        assets: [...p.assets, asset],
        clips: [...p.clips, clip],
      }));
      set({ selectedClipId: clip.id });
      return clip.id;
    },

    splitAtPlayhead: (clipId) => {
      const { project, playhead, selectedClipId, selectedClipIds } = get();
      if (clipId) {
        return get().splitClipAt(clipId, playhead);
      }
      // If multiple clips are selected, split every selected clip intersecting the playhead in one undo step.
      if (selectedClipIds.length > 1) {
        const candidates = project.clips.filter(
          (c) =>
            selectedClipIds.includes(c.id) &&
            playhead > c.start + 0.06 &&
            playhead < c.start + c.duration - 0.06,
        );
        if (candidates.length > 0) {
          const rightIds: string[] = [];
          const splitMap = new Map<string, TimelineClip>();
          for (const clip of candidates) {
            const offset = playhead - clip.start;
            const rightClip: TimelineClip = {
              ...rebaseClipKeyframes(clip, offset),
              id: uid('clip'),
              start: playhead,
              duration: clip.duration - offset,
              trimStart: clip.trimStart + offset * clip.speed,
            };
            splitMap.set(clip.id, rightClip);
            rightIds.push(rightClip.id);
          }
          commitProject((p) => ({
            ...p,
            clips: p.clips.flatMap((c) => {
              const rc = splitMap.get(c.id);
              if (!rc) return [c];
              return [{ ...c, duration: playhead - c.start }, rc];
            }),
          }));
          set({ selectedClipId: rightIds[0] ?? null, selectedClipIds: rightIds });
          return true;
        }
      }
      const targetId =
        selectedClipId ??
        project.clips.find((c) => playhead > c.start + 0.05 && playhead < c.start + c.duration - 0.05)?.id;
      if (!targetId) return false;
      return get().splitClipAt(targetId, playhead);
    },

    splitClipAt: (clipId, atTime) => {
      const clip = get().project.clips.find((c) => c.id === clipId);
      if (!clip) return false;
      const offset = atTime - clip.start;
      if (offset <= 0.06 || offset >= clip.duration - 0.06) return false;
      const rightClip: TimelineClip = {
        ...rebaseClipKeyframes(clip, offset),
        id: uid('clip'),
        start: atTime,
        duration: clip.duration - offset,
        trimStart: clip.trimStart + offset * clip.speed,
      };
      commitProject((p) => ({
        ...p,
        clips: p.clips.flatMap((c) =>
          c.id === clipId
            ? [{ ...c, duration: offset }, rightClip]
            : [c],
        ),
      }));
      set({ selectedClipId: rightClip.id });
      return true;
    },

    deleteClip: (clipId) => {
      const { selectedClipId, selectedClipIds, magneticGaps } = get();
      const target = clipId ?? selectedClipId ?? selectedClipIds[0];
      if (!target) return;
      if (magneticGaps) {
        get().rippleDeleteClip(target);
        return;
      }
      const linked = new Set(get().linkedClipIds(target));
      if (!clipId) selectedClipIds.forEach((id) => linked.add(id));
      commitProject((p) => ({
        ...p,
        clips: p.clips.filter((c) => !linked.has(c.id)),
      }));
      set((s) => ({
        selectedClipId: s.selectedClipId && linked.has(s.selectedClipId) ? null : s.selectedClipId,
        selectedClipIds: [],
        selectedTrackIds: [],
      }));
    },

    rippleDeleteClip: (clipId) => {
      const { selectedClipId, selectedClipIds, project } = get();
      const targetId = clipId ?? selectedClipId ?? selectedClipIds[0];
      if (!targetId) return;
      const linked = new Set(get().linkedClipIds(targetId));
      if (!clipId) selectedClipIds.forEach((id) => linked.add(id));
      const targets = project.clips.filter((c) => linked.has(c.id));
      if (targets.length === 0) return;
      commitProject((p) => {
        let nextClips = p.clips.filter((c) => !linked.has(c.id));
        const affectedTracks = new Set(targets.map((t) => t.trackId));
        for (const tid of affectedTracks) {
          const removedOnTrack = targets
            .filter((t) => t.trackId === tid)
            .sort((a, b) => b.start - a.start);
          for (const rem of removedOnTrack) {
            nextClips = nextClips.map((c) =>
              c.trackId === tid && c.start >= rem.start + rem.duration - 0.01
                ? { ...c, start: Math.max(0, Number((c.start - rem.duration).toFixed(3))) }
                : c,
            );
          }
        }
        return { ...p, clips: nextClips };
      });
      set({ selectedClipId: null, selectedClipIds: [], selectedTrackIds: [] });
    },

    duplicateClip: (clipId) => {
      const targetId = clipId ?? get().selectedClipId;
      if (!targetId) return;
      const target = get().project.clips.find((c) => c.id === targetId);
      if (!target) return;
      const linkedIds = get().linkedClipIds(targetId);
      if (linkedIds.length > 1) {
        const members = get().project.clips.filter((c) => linkedIds.includes(c.id));
        const minStart = Math.min(...members.map((c) => c.start));
        const maxEnd = Math.max(...members.map((c) => c.start + c.duration));
        const shift = maxEnd - minStart + 0.1;
        const newGid = members.some((c) => c.groupId) ? uid('grp') : undefined;
        const copies: TimelineClip[] = members.map((m) => ({
          ...JSON.parse(JSON.stringify(m)),
          id: uid('clip'),
          start: Number((m.start + shift).toFixed(3)),
          groupId: m.groupId ? newGid : undefined,
        }));
        commitProject((p) => ({ ...p, clips: [...p.clips, ...copies] }));
        set({ selectedClipId: copies[0]?.id ?? null, selectedClipIds: [] });
        return;
      }
      const copy: TimelineClip = {
        ...JSON.parse(JSON.stringify(target)),
        id: uid('clip'),
        start: Number((target.start + target.duration + 0.1).toFixed(3)),
        name: `${target.name} (cópia)`,
        groupId: undefined,
      };
      commitProject((p) => ({ ...p, clips: [...p.clips, copy] }));
      set({ selectedClipId: copy.id });
    },

    moveClip: (clipId, newStart, newTrackId, aligned) => {
      const { project, playhead } = get();
      const snapEnabled = get().snapEnabled && !aligned;
      const linked = new Set(get().linkedClipIds(clipId));
      const self = project.clips.find((clip) => clip.id === clipId);
      if (!self) return;
      let snapped = Math.max(0, newStart);
      if (snapEnabled) {
        const threshold = 0.16;
        const near = (time: number) => Math.abs(snapped - time) < threshold;
        const point = [0, playhead, ...project.markers.map((marker) => marker.time)].find(near);
        if (point !== undefined) snapped = point;
        else {
          for (const clip of project.clips) {
            if (linked.has(clip.id)) continue;
            if (near(clip.start)) {
              snapped = clip.start;
              break;
            }
            const end = clip.start + clip.duration;
            if (near(end)) {
              snapped = end;
              break;
            }
          }
        }
      }
      const targetTrack = newTrackId ?? self.trackId;
      if (linked.size <= 1) {
        const start = Number(snapped.toFixed(3));
        if (start === self.start && targetTrack === self.trackId) return;
        commitProject((p) => ({
          ...p,
          clips: p.clips.map((clip) => clip.id === clipId ? { ...clip, start, trackId: targetTrack } : clip),
        }), false);
        return;
      }
      let minStart = self.start;
      for (const clip of project.clips) {
        if (linked.has(clip.id)) minStart = Math.min(clip.start, minStart);
      }
      // The whole group stops at zero without shortening any member.
      const delta = Math.max(snapped - self.start, -minStart);
      let moved = false;
      const clips = project.clips.map((clip) => {
        if (!linked.has(clip.id)) return clip;
        const start = Number((clip.start + delta).toFixed(3));
        const trackId = clip.id === clipId ? targetTrack : clip.trackId;
        if (start === clip.start && trackId === clip.trackId) return clip;
        moved = true;
        return { ...clip, start, trackId };
      });
      if (moved) commitProject((p) => ({ ...p, clips }), false);
    },

    trimClipLeft: (clipId, newStart) => {
      const project = get().project;
      const clip = project.clips.find((item) => item.id === clipId);
      if (!clip) return;
      const end = clip.start + clip.duration;
      const clampedStart = Math.max(0, Math.min(end - 0.15, newStart));
      const delta = clampedStart - clip.start;
      const start = Number(clampedStart.toFixed(3));
      const duration = Number((end - clampedStart).toFixed(3));
      const trimStart = Math.max(0, Number((clip.trimStart + delta * clip.speed).toFixed(3)));
      if (start === clip.start && duration === clip.duration && trimStart === clip.trimStart) return;
      commitProject((p) => ({
        ...p,
        clips: p.clips.map((item) => item.id === clipId
          ? { ...rebaseClipKeyframes(clip, delta), start, duration, trimStart }
          : item),
      }), false);
    },

    trimClipRight: (clipId, newEnd) => {
      const clip = get().project.clips.find((item) => item.id === clipId);
      if (!clip) return;
      const duration = Number(Math.max(0.15, newEnd - clip.start).toFixed(3));
      if (duration === clip.duration) return;
      commitProject((p) => ({
        ...p,
        clips: p.clips.map((item) => item.id === clipId ? { ...item, duration } : item),
      }), false);
    },

    detachAudio: (clipId) => {
      const id = clipId ?? get().selectedClipId;
      const clip = get().project.clips.find((c) => c.id === id);
      if (!clip || clip.kind !== 'video' || clip.audioDetached) return;
      const audioTrackId = findTrackByKind(get().project, 'audio');
      const detached = createBaseClip({
        trackId: audioTrackId,
        assetId: clip.assetId,
        kind: 'audio',
        name: `${clip.name} (Áudio)`,
        start: clip.start,
        duration: clip.duration,
        trimStart: clip.trimStart,
        sourceDuration: clip.sourceDuration,
        speed: clip.speed,
        audio: { ...clip.audio, muted: false },
      });
      commitProject((p) => ({
        ...p,
        clips: [
          ...p.clips.map((c) =>
            c.id === id
              ? { ...c, audioDetached: true, audio: { ...c.audio, muted: true } }
              : c,
          ),
          detached,
        ],
      }));
      set({ selectedClipId: detached.id, selectedClipIds: [detached.id] });
      // The separated sound plays from the light audio-only copy: build it now, not when the clip
      // first plays, or the first seconds sound from the video file (slow seeks, late sound).
      if (clip.assetId) get().ensureAudioTrack(clip.assetId);
    },

    freezeFrameAtPlayhead: (clipId) => {
      const { project, playhead, selectedClipId } = get();
      const id = clipId ?? selectedClipId;
      const clip = project.clips.find((c) => c.id === id);
      if (!clip) return;
      const freezeClip: TimelineClip = {
        ...clip,
        id: uid('freeze'),
        name: `${clip.name} (Congelado)`,
        start: playhead,
        duration: 3,
        frozen: true,
        audio: { ...clip.audio, muted: true },
      };
      commitProject((p) => ({ ...p, clips: [...p.clips, freezeClip] }));
      set({ selectedClipId: freezeClip.id });
    },

    reverseClip: (clipId) => {
      const id = clipId ?? get().selectedClipId;
      if (!id) return;
      commitProject((p) => ({
        ...p,
        clips: p.clips.map((c) => (c.id === id ? { ...c, reversed: !c.reversed } : c)),
      }));
    },

    updateClip: (clipId, patch, recordHistory = true) =>
      commitProject(
        (p) => ({
          ...p,
          clips: p.clips.map((c) => (c.id === clipId ? { ...c, ...patch } : c)),
        }),
        recordHistory,
      ),

    updateClipTransform: (clipId, patch, keyframe) => {
      const { playhead } = get();
      commitProject((p) => ({
        ...p,
        clips: p.clips.map((clip) => {
          if (clip.id !== clipId) return clip;
          const editingValues = TRANSFORM_FIELDS.some(field => patch[field] !== undefined);
          const inClip = canEditVisualAt(clip, playhead);
          const time = clipTime(clip, playhead);
          const current = evaluateTransform(clip, time);
          const oldKeys = clip.transformKeyframes ?? [];
          const tolerance = frameTolerance(p.fps);
          const hasKeyAtTime = oldKeys.some(key => Math.abs(key.time - time) < tolerance);
          if (inClip && (keyframe || (editingValues && (autoTransformKeyframes(clip) || hasKeyAtTime)))) {
            const keys = [...oldKeys];
            if (!keys.length && time >= tolerance) {
              const base = transformValues(clip.transform);
              if (clip.kind === 'subtitle' && base.y === 0) base.y = 68;
              keys.push({ time: 0, values: base, easing: 'ease-in-out' });
            }
            const index = keys.findIndex(key => Math.abs(key.time - time) < tolerance);
            const values = transformValues({ ...current, ...patch });
            if (clip.kind === 'subtitle' && !oldKeys.length && patch.y === undefined && values.y === 0) values.y = 68;
            const entry = { time, values, easing: keys[index]?.easing ?? 'ease-in-out' as const };
            if (index < 0) keys.push(entry);
            else keys[index] = { ...entry, time: keys[index].time };
            keys.sort((a, b) => a.time - b.time);
            return { ...clip, transform: { ...clip.transform, ...patch, ...transformValues(clip.transform) }, transformKeyframes: keys };
          }
          const transform = { ...clip.transform, ...patch };
          if (!editingValues || !oldKeys.length || !inClip) return { ...clip, transform };
          // With Auto-Keyframe off, move the existing animation as a whole.
          const keys = oldKeys.map(key => {
            const values = { ...key.values };
            for (const field of TRANSFORM_FIELDS) {
              if (patch[field] !== undefined) values[field] += patch[field] - current[field];
            }
            return { ...key, values };
          });
          return { ...clip, transform, transformKeyframes: keys };
        }),
      }), keyframe === true);
    },

    deleteTransformKeyframe: (clipId, time) =>
      commitProject(p => ({
        ...p,
        clips: p.clips.map(clip => clip.id === clipId ? {
          ...clip,
          transform: evaluateTransform(clip, time),
          transformKeyframes: clip.transformKeyframes?.filter(key => key.time !== time),
        } : clip),
      })),

    updateClipPanZoom: (clipId, patch) =>
      commitProject(
        (p) => ({
          ...p,
          clips: p.clips.map((c) => {
            if (c.id !== clipId) return c;
            const cur: PanZoomConfig = c.panZoom ?? {
              enabled: true,
              presetId: 'custom',
              startX: 0,
              startY: 0,
              startScale: 1,
              endX: 0,
              endY: 0,
              endScale: 1.25,
              easing: 'ease-in-out',
            };
            return { ...c, panZoom: { ...cur, ...patch } };
          }),
        }),
        false,
      ),

    applyPanZoomPreset: (clipId, presetId) => {
      const presets: Record<string, PanZoomConfig> = {
        none: { enabled: false, presetId: 'none', startX: 0, startY: 0, startScale: 1, endX: 0, endY: 0, endScale: 1, easing: 'ease-in-out' },
        'zoom-in-center': { enabled: true, presetId: 'zoom-in-center', startX: 0, startY: 0, startScale: 1.0, endX: 0, endY: 0, endScale: 1.35, easing: 'ease-in-out' },
        'zoom-out-center': { enabled: true, presetId: 'zoom-out-center', startX: 0, startY: 0, startScale: 1.38, endX: 0, endY: 0, endScale: 1.0, easing: 'ease-out' },
        'punch-in-fast': { enabled: true, presetId: 'punch-in-fast', startX: 0, startY: 0, startScale: 1.0, endX: 0, endY: -4, endScale: 1.28, easing: 'spring' },
        'pan-left-right': { enabled: true, presetId: 'pan-left-right', startX: -12, startY: 0, startScale: 1.24, endX: 12, endY: 0, endScale: 1.24, easing: 'linear' },
        'pan-right-left': { enabled: true, presetId: 'pan-right-left', startX: 12, startY: 0, startScale: 1.24, endX: -12, endY: 0, endScale: 1.24, easing: 'linear' },
        'pan-up-reveal': { enabled: true, presetId: 'pan-up-reveal', startX: 0, startY: 12, startScale: 1.24, endX: 0, endY: -12, endScale: 1.24, easing: 'ease-in-out' },
        'pan-down-reveal': { enabled: true, presetId: 'pan-down-reveal', startX: 0, startY: -12, startScale: 1.24, endX: 0, endY: 12, endScale: 1.24, easing: 'ease-in-out' },
        'zoom-top-left': { enabled: true, presetId: 'zoom-top-left', startX: 0, startY: 0, startScale: 1.0, endX: 18, endY: 15, endScale: 1.48, easing: 'ease-in-out' },
        'zoom-top-right': { enabled: true, presetId: 'zoom-top-right', startX: 0, startY: 0, startScale: 1.0, endX: -18, endY: 15, endScale: 1.48, easing: 'ease-in-out' },
        'zoom-bottom-center': { enabled: true, presetId: 'zoom-bottom-center', startX: 0, startY: 0, startScale: 1.0, endX: 0, endY: -18, endScale: 1.42, easing: 'ease-in-out' },
      };
      const cfg = presets[presetId] ?? presets.none;
      commitProject((p) => ({
        ...p,
        clips: p.clips.map((c) => (c.id === clipId ? { ...c, panZoom: { ...cfg } } : c)),
      }));
    },

    updateClipColor: (clipId, patch) =>
      commitProject(
        (p) => ({
          ...p,
          clips: p.clips.map((c) =>
            c.id === clipId ? { ...c, color: { ...c.color, ...patch } } : c,
          ),
        }),
        false,
      ),

    updateClipMask: (clipId, patch) => {
      const playhead = get().playhead;
      const animProps = ['x', 'y', 'scale', 'rotation', 'feather'] as const;
      const touchedAnim = animProps.some((k) => patch[k] !== undefined);
      commitProject(
        (p) => ({
          ...p,
          clips: p.clips.map((c) => {
            if (c.id !== clipId) return c;
            const prev = c.mask;
            const localTime = clipTime(c, playhead);
            const evaluated = evaluateMaskAtTime(prev, localTime);
            const nextMask: MaskConfig = {
              ...prev,
              ...patch,
              autoKeyframe: patch.autoKeyframe !== undefined ? patch.autoKeyframe : prev.autoKeyframe ?? true,
            };
            // Smart Auto-Keyframe: whenever autoKeyframe is ON and user moves/scales/rotates/feathers the mask
            const autoKf = nextMask.autoKeyframe !== false;
            const atKeyframe = nextMask.keyframes?.some(kf => Math.abs(kf.time - localTime) < frameTolerance(p.fps));
            if ((autoKf || atKeyframe) && touchedAnim && nextMask.shape !== 'none' && canEditVisualAt(c, playhead)) {
              const existing = [...(nextMask.keyframes ?? [])];
              // If no keyframes yet and playhead is past 0.08s, auto-seed an anchor keyframe at t=0
              if (existing.length === 0 && localTime >= frameTolerance(p.fps)) {
                existing.push({
                  id: uid('mkf'),
                  time: 0,
                  x: prev.x,
                  y: prev.y,
                  scale: prev.scale,
                  rotation: prev.rotation,
                  feather: prev.feather,
                  easing: 'ease-in-out',
                });
              }
              const nearIdx = existing.findIndex((kf) => Math.abs(kf.time - localTime) < frameTolerance(p.fps));
              const baseVal = nearIdx >= 0 ? existing[nearIdx] : evaluated;
              const nextKf: MaskKeyframe = {
                id: nearIdx >= 0 ? existing[nearIdx].id : uid('mkf'),
                time: nearIdx >= 0 ? existing[nearIdx].time : localTime,
                x: patch.x !== undefined ? patch.x : baseVal.x,
                y: patch.y !== undefined ? patch.y : baseVal.y,
                scale: patch.scale !== undefined ? patch.scale : baseVal.scale,
                rotation: patch.rotation !== undefined ? patch.rotation : baseVal.rotation,
                feather: patch.feather !== undefined ? patch.feather : baseVal.feather,
                easing: nearIdx >= 0 ? existing[nearIdx].easing : 'ease-in-out',
              };
              if (nearIdx >= 0) {
                existing[nearIdx] = nextKf;
              } else {
                existing.push(nextKf);
              }
              existing.sort((a, b) => a.time - b.time);
              nextMask.x = nextKf.x;
              nextMask.y = nextKf.y;
              nextMask.scale = nextKf.scale;
              nextMask.rotation = nextKf.rotation;
              nextMask.feather = nextKf.feather;
              nextMask.keyframes = existing;
            }
            return { ...c, mask: nextMask };
          }),
        }),
        false,
      );
    },

    upsertMaskKeyframe: (clipId, time, patch) => {
      const playhead = get().playhead;
      commitProject((p) => ({
        ...p,
        clips: p.clips.map((c) => {
          if (c.id !== clipId) return c;
          const localTime = time === undefined ? clipTime(c, playhead) : Math.max(0, Math.min(c.duration, time));
          const list = [...(c.mask.keyframes ?? [])];
          const idx = list.findIndex(kf => Math.abs(kf.time - localTime) < frameTolerance(p.fps));
          const base = list[idx] ?? {
            id: uid('mkf'),
            time: localTime,
            ...evaluateMaskAtTime(c.mask, localTime),
            easing: 'ease-in-out' as MaskEasing,
          };
          const updated: MaskKeyframe = { ...base, ...(patch ?? {}) };
          if (idx >= 0) list[idx] = updated;
          else list.push(updated);
          list.sort((a, b) => a.time - b.time);
          return {
            ...c,
            mask: {
              ...c.mask,
              x: updated.x,
              y: updated.y,
              scale: updated.scale,
              rotation: updated.rotation,
              feather: updated.feather,
              keyframes: list,
            },
          };
        }),
      }));
    },

    deleteMaskKeyframe: (clipId, keyframeId) =>
      commitProject((p) => ({
        ...p,
        clips: p.clips.map((c) =>
          c.id === clipId
            ? { ...c, mask: { ...c.mask, keyframes: (c.mask.keyframes ?? []).filter((k) => k.id !== keyframeId) } }
            : c,
        ),
      })),

    clearMaskKeyframes: (clipId) =>
      commitProject((p) => ({
        ...p,
        clips: p.clips.map((c) =>
          c.id === clipId ? { ...c, mask: { ...c.mask, keyframes: [] } } : c,
        ),
      })),

    applyMaskMotionPreset: (clipId, presetId) =>
      commitProject((p) => ({
        ...p,
        clips: p.clips.map((c) => {
          if (c.id !== clipId) return c;
          const d = Math.max(0.5, c.duration);
          const mid = Number((d * 0.5).toFixed(2));
          const end = Number(d.toFixed(2));
          const shape = c.mask.shape === 'none' ? 'focus-spotlight' : c.mask.shape;
          const make = (time: number, x: number, y: number, scale: number, rotation = 0, feather = 18, easing: MaskEasing = 'ease-in-out'): MaskKeyframe => ({
            id: uid('mkf'),
            time,
            x,
            y,
            scale,
            rotation,
            feather,
            easing,
          });
          let kfs: MaskKeyframe[] = [];
          switch (presetId) {
            case 'pan-lr':
              kfs = [make(0, 22, 50, 65), make(end, 78, 50, 65)];
              break;
            case 'pan-rl':
              kfs = [make(0, 78, 50, 65), make(end, 22, 50, 65)];
              break;
            case 'focus-zoom':
              kfs = [make(0, 50, 50, 145, 0, 28, 'ease-out'), make(mid, 50, 50, 58, 0, 12, 'ease-in-out'), make(end, 50, 50, 68, 0, 14)];
              break;
            case 'diagonal-sweep':
              kfs = [make(0, 20, 25, 62), make(mid, 50, 52, 76), make(end, 82, 76, 62)];
              break;
            case 'pulse-highlight':
              kfs = [
                make(0, 50, 50, 62, 0, 16, 'spring'),
                make(Number((d * 0.33).toFixed(2)), 50, 50, 84, 0, 22, 'spring'),
                make(Number((d * 0.66).toFixed(2)), 50, 50, 60, 0, 14, 'spring'),
                make(end, 50, 50, 78, 0, 18, 'ease-out'),
              ];
              break;
            case 'orbit-focus':
              kfs = [
                make(0, 32, 34, 62),
                make(Number((d * 0.33).toFixed(2)), 68, 34, 66),
                make(Number((d * 0.66).toFixed(2)), 68, 66, 66),
                make(end, 32, 66, 62),
              ];
              break;
            default:
              kfs = [make(0, 30, 50, 65), make(end, 70, 50, 65)];
          }
          return {
            ...c,
            mask: {
              ...c.mask,
              shape,
              autoKeyframe: true,
              x: kfs[0].x,
              y: kfs[0].y,
              scale: kfs[0].scale,
              rotation: kfs[0].rotation,
              feather: kfs[0].feather,
              keyframes: kfs,
            },
          };
        }),
      })),

    updateClipVfx: (clipId, patch) =>
      commitProject(
        (p) => ({
          ...p,
          clips: p.clips.map((c) =>
            c.id === clipId ? { ...c, vfx: { ...c.vfx, ...patch } } : c,
          ),
        }),
        false,
      ),

    updateClipTransition: (clipId, edge, patch) =>
      commitProject((p) => ({
        ...p,
        clips: p.clips.map((c) => {
          if (c.id !== clipId) return c;
          return edge === 'in'
            ? { ...c, transitionIn: { ...c.transitionIn, ...patch } }
            : { ...c, transitionOut: { ...c.transitionOut, ...patch } };
        }),
      })),

    updateClipAudio: (clipId, patch) =>
      commitProject(
        (p) => ({
          ...p,
          clips: p.clips.map((c) =>
            c.id === clipId ? { ...c, audio: { ...c.audio, ...patch } } : c,
          ),
        }),
        false,
      ),

    updateClipText: (clipId, patch) =>
      commitProject(
        (p) => ({
          ...p,
          clips: p.clips.map((c) =>
            c.id === clipId && c.textStyle
              ? {
                  ...c,
                  name: patch.text ? patch.text.slice(0, 28) : c.name,
                  textStyle: { ...c.textStyle, ...patch },
                }
              : c,
          ),
        }),
        false,
      ),

    updateClipIcon: (clipId, patch) =>
      commitProject(
        (p) => ({
          ...p,
          clips: p.clips.map((c) =>
            c.id === clipId && c.iconStyle
              ? { ...c, iconStyle: { ...c.iconStyle, ...patch } }
              : c,
          ),
        }),
        false,
      ),

    updateClipShape: (clipId, patch) =>
      commitProject(
        (p) => ({
          ...p,
          clips: p.clips.map((c) =>
            c.id === clipId && c.shapeStyle
              ? { ...c, shapeStyle: { ...c.shapeStyle, ...patch } }
              : c,
          ),
        }),
        false,
      ),

    compatibleTracks: (clipId) => {
      const { project } = get();
      const clip = project.clips.find((c) => c.id === clipId);
      if (!clip) return [];
      const current = project.tracks.find((t) => t.id === clip.trackId);
      const kinds: TrackKind[] =
        clip.kind === 'video' || clip.kind === 'image'
          ? ['video', 'overlay']
          : clip.kind === 'audio'
            ? ['audio', 'voiceover']
            : current
              ? [current.kind]
              : [];
      return project.tracks.filter((t) => kinds.includes(t.kind) && !t.locked);
    },

    moveClipToTrack: (clipId, trackId) => {
      const clip = get().project.clips.find((c) => c.id === clipId);
      if (!clip) return false;
      let target = trackId;
      get().pushHistory();
      if (target === 'new') {
        const before = new Set(get().project.tracks.map((t) => t.id));
        get().addTrack(clip.kind === 'audio' ? 'audio' : 'video');
        target = get().project.tracks.find((t) => !before.has(t.id))?.id ?? '';
      }
      if (!target || !get().compatibleTracks(clipId).some((t) => t.id === target)) return false;
      commitProject(
        (p) => ({ ...p, clips: p.clips.map((c) => (c.id === clipId ? { ...c, trackId: target } : c)) }),
        false,
      );
      set({ selectedTrackId: target });
      return true;
    },

    syncClipsByAudio: async (clipId) => {
      const { findSyncOffset, loadSyncEnvelope, sliceEnvelopeForClip } = await import('../lib/audioSync');
      const state = get();
      const assetOf = (c: TimelineClip) => state.project.assets.find((a) => a.id === c.assetId);
      const isAudioTrackClip = (c: TimelineClip) => c.kind === 'audio' || c.kind === 'voiceover';
      const usable = (c: TimelineClip) =>
        (c.kind === 'video' || isAudioTrackClip(c)) &&
        !c.reversed &&
        !c.frozen &&
        (c.speed || 1) === 1 &&
        Boolean(assetOf(c)?.hasAudio);

      const allUsable = state.project.clips.filter(usable);
      if (allUsable.length < 2) return { synced: 0, failed: 0, reason: 'none' as const };

      const anchorId = clipId ?? state.selectedClipId ?? state.selectedClipIds[0];
      let anchor = allUsable.find((c) => c.id === anchorId);
      if (!anchor) {
        // Fallback when triggered from timeline toolbar with no clip selected: pick first video or first audio
        anchor = allUsable.find((c) => c.kind === 'video') ?? allUsable[0];
      }
      if (!anchor) return { synced: 0, failed: 0, reason: 'none' as const };

      const others = allUsable.filter((c) => c.id !== anchor!.id);
      const selectedUsable = allUsable.filter(
        (c) => state.selectedClipIds.includes(c.id) || c.id === anchor!.id,
      );

      // pairs: [reference (stays fixed), target (moves to align)]
      let pairs: Array<[TimelineClip, TimelineClip]> = [];
      let pickBest = false;

      if (state.selectedClipIds.length >= 2 && state.selectedClipIds.includes(anchor.id) && selectedUsable.length >= 2) {
        // Always keep video fixed as reference when both video and audio clips are selected
        const refClip =
          (anchor.kind === 'video' ? anchor : selectedUsable.find((c) => c.kind === 'video')) ?? anchor;
        pairs = selectedUsable.filter((c) => c.id !== refClip.id).map((c) => [refClip, c]);
      } else if (isAudioTrackClip(anchor)) {
        const videoCandidates = others.filter((c) => c.kind === 'video');
        if (videoCandidates.length > 0) {
          // Prioritize same-asset detached video first, then closest in timeline
          videoCandidates.sort((a, b) => {
            const sameA = a.assetId === anchor!.assetId ? 0 : 1;
            const sameB = b.assetId === anchor!.assetId ? 0 : 1;
            if (sameA !== sameB) return sameA - sameB;
            return Math.abs(a.start - anchor!.start) - Math.abs(b.start - anchor!.start);
          });
          pairs = videoCandidates.slice(0, 8).map((v) => [v, anchor!]);
          pickBest = true;
        }
      } else {
        // Anchor is video: align audio/voiceover clips to this video (prioritizing same-asset or nearby)
        const audioCandidates = others.filter(isAudioTrackClip);
        if (audioCandidates.length > 0) {
          audioCandidates.sort((a, b) => {
            const sameA = a.assetId === anchor!.assetId ? 0 : 1;
            const sameB = b.assetId === anchor!.assetId ? 0 : 1;
            if (sameA !== sameB) return sameA - sameB;
            return Math.abs(a.start - anchor!.start) - Math.abs(b.start - anchor!.start);
          });
          pairs = audioCandidates.slice(0, 8).map((a) => [anchor!, a]);
        } else {
          // Multi-cam: align other video clips to this anchor video
          pairs = others.filter((c) => c.kind === 'video').slice(0, 8).map((v) => [anchor!, v]);
        }
      }

      if (!pairs.length) return { synced: 0, failed: 0, reason: 'none' as const };

      const results: Array<{ target: TimelineClip; start: number; confidence: number }> = [];
      let failed = 0;
      let unreadable = 0;

      for (const [reference, target] of pairs) {
        // Fast exact alignment when both clips come from the same media asset (e.g., detached audio)
        if (reference.assetId && reference.assetId === target.assetId) {
          const exactStart = reference.start - (reference.trimStart || 0) + (target.trimStart || 0);
          results.push({ target, start: exactStart, confidence: 1 });
          continue;
        }

        const [refEnv, tgtEnv] = await Promise.all([
          loadSyncEnvelope(assetOf(reference)!),
          loadSyncEnvelope(assetOf(target)!),
        ]);
        if (!refEnv || !tgtEnv) {
          unreadable++;
          failed++;
          continue;
        }

        // First try correlating the visible trimmed slices; fall back to full asset envelopes if needed
        const refSlice = sliceEnvelopeForClip(refEnv, reference.trimStart || 0, reference.duration);
        const tgtSlice = sliceEnvelopeForClip(tgtEnv, target.trimStart || 0, target.duration);
        let bestMatch =
          refSlice.length >= 50 && tgtSlice.length >= 50
            ? findSyncOffset(refSlice, tgtSlice)
            : null;
        let usedSlices = true;

        if (!bestMatch || bestMatch.confidence < 0.25) {
          const fullMatch = findSyncOffset(refEnv, tgtEnv);
          if (fullMatch && (!bestMatch || fullMatch.confidence > bestMatch.confidence)) {
            bestMatch = fullMatch;
            usedSlices = false;
          }
        }

        if (!bestMatch || bestMatch.confidence < 0.25) {
          failed++;
          continue;
        }

        const start = usedSlices
          ? reference.start + bestMatch.offsetSec
          : reference.start - (reference.trimStart || 0) + bestMatch.offsetSec + (target.trimStart || 0);
        results.push({ target, start, confidence: bestMatch.confidence });
      }

      const chosen = pickBest
        ? results.sort((a, b) => b.confidence - a.confidence).slice(0, 1)
        : results;
      if (pickBest) failed = chosen.length ? 0 : 1;
      if (!chosen.length) {
        return { synced: 0, failed, reason: unreadable === pairs.length ? ('unreadable' as const) : undefined };
      }

      const moves = new Map(chosen.map((r) => [r.target.id, r.start]));
      get().pushHistory();
      commitProject(
        (p) => ({
          ...p,
          clips: p.clips.map((c) => {
            const start = moves.get(c.id);
            if (start === undefined) return c;
            if (start >= 0) return { ...c, start: Number(start.toFixed(3)) };
            // The clip would begin before 00:00: trim the part that falls off the timeline.
            const cut = -start;
            if (c.duration - cut < 0.1) return c;
            return {
              ...c,
              start: 0,
              trimStart: Number(((c.trimStart || 0) + cut).toFixed(3)),
              duration: Number((c.duration - cut).toFixed(3)),
            };
          }),
        }),
        false,
      );
      return { synced: chosen.length, failed };
    },

    addTrack: (kind) =>
      commitProject((p) => {
        const count = p.tracks.filter((t) => t.kind === kind).length + 1;
        const prefix =
          kind === 'video' ? 'V' : kind === 'overlay' ? 'T' : kind === 'subtitle' ? 'SUB' : kind === 'voiceover' ? 'VO' : 'A';
        // A new video track sits next to the other video tracks, not below the audio ones.
        const lastSame = p.tracks.reduce((last, t, i) => (t.kind === kind ? i : last), -1);
        const insertAt = kind === 'video' && lastSame >= 0 ? lastSame + 1 : p.tracks.length;
        return {
          ...p,
          tracks: [
            ...p.tracks.slice(0, insertAt),
            {
              id: uid(prefix.toLowerCase()),
              name: `${prefix}${count}`,
              kind,
              muted: false,
              solo: false,
              locked: false,
              hidden: false,
              volume: 1,
              height: kind === 'video' ? 54 : 42,
            },
            ...p.tracks.slice(insertAt),
          ],
        };
      }),

    toggleTrackMute: (trackId) =>
      commitProject((p) => ({
        ...p,
        tracks: p.tracks.map((t) => (t.id === trackId ? { ...t, muted: !t.muted } : t)),
      })),

    toggleTrackSolo: (trackId) =>
      commitProject((p) => ({
        ...p,
        tracks: p.tracks.map((t) => (t.id === trackId ? { ...t, solo: !t.solo } : t)),
      })),

    toggleTrackLock: (trackId) =>
      commitProject((p) => ({
        ...p,
        tracks: p.tracks.map((t) => (t.id === trackId ? { ...t, locked: !t.locked } : t)),
      })),

    toggleTrackHidden: (trackId) =>
      commitProject((p) => ({
        ...p,
        tracks: p.tracks.map((t) => (t.id === trackId ? { ...t, hidden: !t.hidden } : t)),
      })),

    setTracksFlag: (trackIds, flag, value) => {
      const ids = new Set(trackIds);
      commitProject((p) => ({
        ...p,
        tracks: p.tracks.map((t) => (ids.has(t.id) ? { ...t, [flag]: value } : t)),
      }));
    },

    renameTrack: (trackId, name) => {
      const clean = name.trim().slice(0, 40);
      const track = get().project.tracks.find((t) => t.id === trackId);
      if (!clean || !track || track.name === clean) return;
      commitProject((p) => ({
        ...p,
        tracks: p.tracks.map((t) => (t.id === trackId ? { ...t, name: clean } : t)),
      }));
    },

    setTracksHeight: (trackIds, height) => {
      const ids = new Set(trackIds);
      const value = Math.max(32, Math.min(120, Math.round(height)));
      commitProject((p) => ({
        ...p,
        tracks: p.tracks.map((t) => (ids.has(t.id) ? { ...t, height: value } : t)),
      }));
    },

    moveTrack: (trackId, direction) => {
      const tracks = get().project.tracks;
      const index = tracks.findIndex((t) => t.id === trackId);
      const target = index + direction;
      if (index < 0 || target < 0 || target >= tracks.length) return false;
      commitProject((p) => {
        const next = p.tracks.slice();
        [next[index], next[target]] = [next[target], next[index]];
        return { ...p, tracks: next };
      });
      return true;
    },

    clearTracks: (trackIds) => {
      const { project } = get();
      const ids = new Set(project.tracks.filter((t) => trackIds.includes(t.id) && !t.locked).map((t) => t.id));
      const removed = new Set(project.clips.filter((c) => ids.has(c.trackId)).map((c) => c.id));
      if (removed.size === 0) return 0;
      commitProject((p) => ({ ...p, clips: p.clips.filter((c) => !removed.has(c.id)) }));
      set((s) => ({
        selectedClipIds: s.selectedClipIds.filter((id) => !removed.has(id)),
        selectedClipId: s.selectedClipId && removed.has(s.selectedClipId) ? null : s.selectedClipId,
      }));
      return removed.size;
    },

    removeTracks: (trackIds) => {
      const { project } = get();
      const ids = new Set(project.tracks.filter((t) => trackIds.includes(t.id) && !t.locked).map((t) => t.id));
      // Never leave the project without tracks: keep the first one that was asked for.
      if (ids.size >= project.tracks.length) ids.delete(project.tracks[0].id);
      if (ids.size === 0) return 0;
      const removedClips = new Set(project.clips.filter((c) => ids.has(c.trackId)).map((c) => c.id));
      commitProject((p) => ({
        ...p,
        tracks: p.tracks.filter((t) => !ids.has(t.id)),
        clips: p.clips.filter((c) => !ids.has(c.trackId)),
      }));
      set((s) => ({
        selectedTrackIds: s.selectedTrackIds.filter((id) => !ids.has(id)),
        selectedTrackId: s.selectedTrackId && ids.has(s.selectedTrackId) ? null : s.selectedTrackId,
        selectedClipIds: s.selectedClipIds.filter((id) => !removedClips.has(id)),
        selectedClipId: s.selectedClipId && removedClips.has(s.selectedClipId) ? null : s.selectedClipId,
      }));
      return ids.size;
    },

    addMarker: (label, time, color = '#f59e0b') => {
      const { playhead, project } = get();
      const t = snapToFrame(time ?? playhead, project.fps || 30);
      commitProject((p) => ({
        ...p,
        markers: [
          ...p.markers,
          { id: uid('mk'), time: t, label: label ?? `Marcador ${p.markers.length + 1}`, color },
        ],
      }));
    },

    removeMarker: (id) =>
      commitProject((p) => ({ ...p, markers: p.markers.filter((m) => m.id !== id) })),

    updateMarker: (id, patch) => {
      const marker = get().project.markers.find((m) => m.id === id);
      if (!marker) return;
      const next = { ...marker, ...patch };
      if (patch.label !== undefined) next.label = patch.label.trim() || marker.label;
      if (patch.time !== undefined) next.time = snapToFrame(Math.max(0, patch.time), get().project.fps || 30);
      if (next.label === marker.label && next.color === marker.color && next.time === marker.time) return;
      commitProject((p) => ({ ...p, markers: p.markers.map((m) => (m.id === id ? next : m)) }));
    },

    goToMarker: (direction) => {
      const { playhead, project } = get();
      const eps = 0.5 / (project.fps || 30);
      const times = project.markers.map((m) => m.time).sort((a, b) => a - b);
      const target = direction > 0
        ? times.find((time) => time > playhead + eps)
        : [...times].reverse().find((time) => time < playhead - eps);
      if (target === undefined) return false;
      set({ playhead: target, playing: false });
      return true;
    },

    setInPoint: (inPoint) => commitProject((p) => ({ ...p, inPoint }), false),
    setOutPoint: (outPoint) => commitProject((p) => ({ ...p, outPoint }), false),

    applyAiActions: (actions) => {
      if (!actions.length) return 0;
      let applied = 0;
      commitProject((project) => {
        const p = { ...project, clips: [...project.clips], markers: [...project.markers] };
        for (const act of actions) {
          switch (act.type) {
            case 'add_text': {
              const trackId = findTrackByKind(p, 'overlay');
              p.clips.push(
                createBaseClip({
                  trackId,
                  kind: 'text',
                  name: act.text.slice(0, 28),
                  start: Math.max(0, act.start),
                  duration: Math.max(0.5, act.duration),
                  transform: {
                    ...defaultTransform(),
                    x: act.x ?? 0,
                    y: act.y ?? 0,
                  },
                  textStyle: { ...defaultTextStyle(act.text), ...(act.style ?? {}) },
                }),
              );
              applied++;
              break;
            }
            case 'add_subtitle': {
              const trackId = findTrackByKind(p, 'subtitle');
              p.clips.push(
                createBaseClip({
                  trackId,
                  kind: 'subtitle',
                  name: act.text.slice(0, 28),
                  start: Math.max(0, act.start),
                  duration: Math.max(0.5, act.duration),
                  transform: { ...defaultTransform(), y: 36 },
                  textStyle: {
                    ...defaultTextStyle(act.text),
                    fontSize: 36,
                    fontWeight: 800,
                    strokeColor: '#000000',
                    strokeWidth: 4,
                    bgColor: '#000000',
                    bgOpacity: 0.6,
                    animationIn: act.animationIn ?? 'karaoke',
                    highlightColor: act.highlightColor ?? '#ffd166',
                  },
                }),
              );
              applied++;
              break;
            }
            case 'add_sticker': {
              const trackId = findTrackByKind(p, 'overlay');
              p.clips.push(
                createBaseClip({
                  trackId,
                  kind: 'sticker',
                  name: `Sticker ${act.emoji}`,
                  start: Math.max(0, act.start),
                  duration: Math.max(0.5, act.duration),
                  transform: {
                    ...defaultTransform(),
                    x: act.x ?? 0,
                    y: act.y ?? 0,
                    scale: act.scale ?? 1,
                  },
                  stickerEmoji: act.emoji,
                }),
              );
              applied++;
              break;
            }
            case 'add_icon': {
              const trackId = findTrackByKind(p, 'overlay');
              p.clips.push(
                createBaseClip({
                  trackId,
                  kind: 'icon',
                  name: `Ícone ${act.iconName}`,
                  start: Math.max(0, act.start),
                  duration: Math.max(0.5, act.duration),
                  transform: {
                    ...defaultTransform(),
                    x: act.x ?? 0,
                    y: act.y ?? 0,
                    scale: act.scale ?? 1,
                  },
                  iconStyle: { ...defaultIconStyle(act.iconName), ...(act.style ?? {}) },
                }),
              );
              applied++;
              break;
            }
            case 'add_shape': {
              const trackId = findTrackByKind(p, 'overlay');
              p.clips.push(
                createBaseClip({
                  trackId,
                  kind: 'shape',
                  name: `Forma ${act.shape}`,
                  start: Math.max(0, act.start),
                  duration: Math.max(0.5, act.duration),
                  transform: { ...defaultTransform(), x: act.x ?? 0, y: act.y ?? 0 },
                  shapeStyle: { ...defaultShapeStyle(act.shape), ...(act.style ?? {}) },
                }),
              );
              applied++;
              break;
            }
            case 'add_drawing': {
              const trackId = findTrackByKind(p, 'overlay');
              p.clips.push(
                createBaseClip({
                  trackId,
                  kind: 'drawing',
                  name: 'Desenho IA',
                  start: Math.max(0, act.start),
                  duration: Math.max(0.5, act.duration),
                  strokes: act.strokes,
                }),
              );
              applied++;
              break;
            }
            case 'split_clip': {
              const idx = p.clips.findIndex((c) => c.id === act.clipId);
              if (idx >= 0) {
                const c = p.clips[idx];
                const off = act.atTime - c.start;
                if (off > 0.1 && off < c.duration - 0.1) {
                  const right: TimelineClip = {
                    ...rebaseClipKeyframes(c, off),
                    id: uid('clip'),
                    start: act.atTime,
                    duration: Number((c.duration - off).toFixed(3)),
                    trimStart: Number((c.trimStart + off * c.speed).toFixed(3)),
                  };
                  p.clips[idx] = { ...c, duration: Number(off.toFixed(3)) };
                  p.clips.splice(idx + 1, 0, right);
                  applied++;
                }
              }
              break;
            }
            case 'trim_clip': {
              p.clips = p.clips.map((c) =>
                c.id === act.clipId
                  ? {
                      ...c,
                      trimStart: act.trimStart ?? c.trimStart,
                      duration: act.duration ? Math.max(0.2, act.duration) : c.duration,
                    }
                  : c,
              );
              applied++;
              break;
            }
            case 'apply_filter': {
              p.clips = p.clips.map((c) => {
                if (act.clipId ? c.id === act.clipId : c.kind === 'video' || c.kind === 'image') {
                  applied++;
                  return { ...c, color: { ...c.color, ...act.color } };
                }
                return c;
              });
              break;
            }
            case 'apply_vfx': {
              p.clips = p.clips.map((c) => {
                if (act.clipId ? c.id === act.clipId : c.kind === 'video' || c.kind === 'image') {
                  applied++;
                  return {
                    ...c,
                    vfx: {
                      type: act.vfxType,
                      intensity: act.intensity ?? 55,
                      speed: act.speed ?? 1,
                    },
                  };
                }
                return c;
              });
              break;
            }
            case 'apply_transition': {
              p.clips = p.clips.map((c) => {
                if (act.clipId ? c.id === act.clipId : c.kind === 'video' || c.kind === 'image') {
                  applied++;
                  const tr = { type: act.transitionType, duration: act.duration ?? 0.6 };
                  return {
                    ...c,
                    transitionIn: act.edge === 'out' ? c.transitionIn : tr,
                    transitionOut: act.edge === 'in' ? c.transitionOut : tr,
                  };
                }
                return c;
              });
              break;
            }
            case 'apply_audio_dsp': {
              p.clips = p.clips.map((c) => {
                if (
                  act.clipId
                    ? c.id === act.clipId
                    : c.kind === 'video' || c.kind === 'audio' || c.kind === 'voiceover'
                ) {
                  applied++;
                  return { ...c, audio: { ...c.audio, ...act.audio } };
                }
                return c;
              });
              break;
            }
            case 'add_marker': {
              p.markers.push({
                id: uid('mk'),
                time: Math.max(0, act.time),
                label: act.label,
                color: act.color ?? '#38bdf8',
              });
              applied++;
              break;
            }
            case 'add_effect_layer': {
              const trackId = findTrackByKind(p, 'overlay');
              const fx = createBaseClip({
                trackId,
                kind: 'effect',
                name: VFX_PRESETS.find((v) => v.id === act.vfxType)?.name.pt ?? act.vfxType,
                start: Math.max(0, act.start),
                duration: Math.max(0.3, act.duration),
              });
              fx.vfx = { ...fx.vfx, type: act.vfxType, intensity: act.intensity ?? 75, speed: act.speed ?? 1 };
              p.clips.push(fx);
              applied++;
              break;
            }
            case 'apply_motion': {
              const targets = act.clipId
                ? p.clips.filter((c) => c.id === act.clipId)
                : p.clips.filter((c) => c.kind === 'text');
              p.clips = p.clips.map((c) => {
                if (!targets.includes(c)) return c;
                applied++;
                return {
                  ...c,
                  motion: {
                    ...DEFAULT_MOTION,
                    ...(c.motion ?? {}),
                    ...(act.in ? { in: act.in } : {}),
                    ...(act.out ? { out: act.out } : {}),
                    ...(act.loop ? { loop: act.loop } : {}),
                    ...(act.path ? { path: act.path } : {}),
                  },
                };
              });
              break;
            }
            case 'chroma_key': {
              p.clips = p.clips.map((c) => {
                if (act.clipId ? c.id !== act.clipId : c.kind !== 'video' && c.kind !== 'image') return c;
                if (c.kind !== 'video' && c.kind !== 'image') return c;
                applied++;
                return {
                  ...c,
                  key: {
                    ...DEFAULT_KEY,
                    ...(c.key ?? {}),
                    enabled: true,
                    ...(act.mode ? { mode: act.mode } : {}),
                    ...(act.color ? { color: act.color } : {}),
                    ...(act.bgMode ? { bgMode: act.bgMode } : {}),
                    ...(act.bgColor ? { bgColor: act.bgColor } : {}),
                  },
                };
              });
              break;
            }
            case 'set_metadata': {
              if (act.title) {
                p.name = act.title;
                applied++;
              }
              break;
            }
          }
        }
        return p;
      });
      return applied;
    },

    applySilenceCut: (plans, closeGaps = true) => {
      if (!plans.length) return { segmentsRemoved: 0, clipsAffected: 0 };
      let result = { segmentsRemoved: 0, clipsAffected: 0 };
      commitProject((p) => {
        const applied = applySilencePlansToClips(p.clips, plans, closeGaps, () => uid('clip'));
        result = {
          segmentsRemoved: applied.segmentsRemoved,
          clipsAffected: applied.clipsAffected,
        };
        return { ...p, clips: applied.clips };
      });
      return result;
    },
  };
});
