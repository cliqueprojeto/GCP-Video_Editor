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
  TrackKind,
  TransformConfig,
  TransitionConfig,
  VfxConfig,
  WorkspaceMode,
} from '../types/editor';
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
import {
  isAndroid,
  isTauri,
  openProjectDialog,
  saveProjectDialog,
  toMediaUrl,
  writeTextFileNative,
  type PickedMediaFile,
} from '../lib/platform';
import { extractAudioWaveform, renderSfxToBlobUrl } from '../lib/audioEngine';
import {
  deleteLibraryProject as dbDeleteLibraryProject,
  loadProjectFromLibrary,
  saveProjectToLibrary,
} from '../lib/localDb';
import { persistAssetBlob, rememberSessionUrl, resolveProjectMedia } from '../lib/mediaResolver';
import type { AiTimelineAction } from '../ai/actions';
import { DEFAULT_MOTION } from '../lib/motion';
import { DEFAULT_KEY } from '../lib/chromaKey';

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
      autoProxy4k: true,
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
      hardware: { ...base.hardware, ...(parsed.hardware ?? {}) },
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

function loadAutosaveProject(): ProjectData {
  try {
    const raw = localStorage.getItem(PROJECT_KEY);
    if (raw) {
      const p = JSON.parse(raw) as ProjectData;
      if (p && Array.isArray(p.tracks) && Array.isArray(p.clips)) {
        return p;
      }
    }
  } catch {
    /* ignore */
  }
  return createDefaultProject();
}

let libraryTimer: ReturnType<typeof setTimeout> | null = null;
let pendingLibraryProject: ProjectData | null = null;

export function flushLibrarySave(): Promise<unknown> {
  if (libraryTimer) {
    clearTimeout(libraryTimer);
    libraryTimer = null;
  }
  const p = pendingLibraryProject;
  pendingLibraryProject = null;
  return p ? saveProjectToLibrary(p).catch(() => false) : Promise.resolve(true);
}

function persistProject(p: ProjectData): void {
  try {
    localStorage.setItem(CURRENT_ID_KEY, p.id);
  } catch {
    /* ignore */
  }
  try {
    localStorage.setItem(PROJECT_KEY, JSON.stringify(p));
  } catch {
    // Quota exceeded (large projects): the IndexedDB library below still keeps it safe.
    try {
      localStorage.removeItem(PROJECT_KEY);
    } catch {
      /* ignore */
    }
  }
  // Debounced write to the IndexedDB project library (no limit, survives restarts).
  pendingLibraryProject = p;
  if (libraryTimer) clearTimeout(libraryTimer);
  libraryTimer = setTimeout(flushLibrarySave, 600);
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', flushLibrarySave);
  window.addEventListener('pagehide', flushLibrarySave);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushLibrarySave();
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

async function probeBrowserMedia(
  src: string,
  kind: 'video' | 'image' | 'audio',
): Promise<{ duration: number; width: number; height: number; thumbnail?: string; decodable: boolean }> {
  if (typeof document === 'undefined') {
    return { duration: kind === 'image' ? 5 : 10, width: 1920, height: 1080, decodable: true };
  }
  if (kind === 'image') {
    return new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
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
    v.crossOrigin = 'anonymous';
    let settled = false;
    const done = (decodable: boolean, thumb?: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({
        duration: Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 10,
        width: v.videoWidth || 1920,
        height: v.videoHeight || 1080,
        thumbnail: thumb,
        decodable,
      });
      v.removeAttribute('src');
      v.load();
    };
    // Some WebViews never fire an event for codecs they cannot decode (HEVC, ProRes, WMV...).
    const timer = setTimeout(() => done(v.videoWidth > 0 && v.readyState >= 2), 12000);
    v.onloadedmetadata = () => {
      // Seek a little in so the thumbnail is not a black fade-in frame.
      try {
        v.currentTime = Math.min(1, (v.duration || 2) * 0.1);
      } catch {
        /* ignore */
      }
    };
    v.onseeked = () => {
      if (v.videoWidth === 0) {
        done(false);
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
          done(true, c.toDataURL('image/jpeg', 0.72));
          return;
        }
      } catch {
        /* fallback */
      }
      done(true);
    };
    v.onerror = () => done(false);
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

async function probeNative(path: string, ffmpegAvailable: boolean): Promise<NativeProbe | null> {
  if (!ffmpegAvailable || !isTauri() || isAndroid()) return null;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    return await invoke<NativeProbe>('probe_media', { path });
  } catch {
    return null;
  }
}

const FALLBACK_WAVE = (): number[] =>
  Array.from({ length: 48 }, (_, i) => 0.25 + Math.abs(Math.sin(i * 0.6)) * 0.55);

/**
 * Waveform peaks without blowing the RAM: FFmpeg streams the audio natively on desktop;
 * in the WebView the whole file must be decoded in memory, so very large files get a placeholder.
 */
async function buildWaveform(src: string, path: string | undefined, sizeBytes: number, ffmpegAvailable: boolean): Promise<number[]> {
  if (path && ffmpegAvailable && isTauri() && !isAndroid()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      return await invoke<number[]>('extract_waveform', { path, samples: 96 });
    } catch {
      /* fall through */
    }
  }
  const limit = (isAndroid() ? 180 : 450) * 1024 * 1024;
  if (sizeBytes > limit) return FALLBACK_WAVE();
  try {
    return await extractAudioWaveform(src, 96);
  } catch {
    return FALLBACK_WAVE();
  }
}

/** Container/codec the current WebView decodes natively (WebKitGTK without gst-libav cannot play H.264). */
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
  /** Multi-selection (Ctrl/Shift-click or the context menu) used for grouping. */
  selectedClipIds: string[];
  selectedTrackId: string | null;
  hardwareDetected: {
    cpuThreads: number;
    gpuEncoders: string[];
    recommendedEncoder: string;
    ffmpegAvailable: boolean;
    totalRamMb?: number;
    gpuName?: string;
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
  setAspectRatio: (aspect: AspectRatioId) => void;
  saveProjectFile: () => Promise<boolean>;
  openProjectFile: () => Promise<boolean>;
  /** Rebuilds media URLs (after restart, project open or proxy creation). */
  rehydrateMedia: () => Promise<number>;
  /** Restores the last project from the IndexedDB library when localStorage lost it. */
  restoreLastSession: () => Promise<void>;
  openLibraryProject: (id: string) => Promise<boolean>;
  deleteLibraryProject: (id: string) => Promise<boolean>;
  duplicateLibraryProject: (id: string) => Promise<boolean>;
  updateAsset: (assetId: string, patch: Partial<MediaAsset>) => void;
  /** Converts media the WebView cannot decode (HEVC, ProRes, AVI, WMV, MTS...) or 4K into a smooth proxy. */
  ensurePlayable: (assetId: string, reason?: 'compat' | 'proxy') => Promise<boolean>;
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
  groupClips: (ids?: string[]) => boolean;
  ungroupClips: (clipId?: string) => boolean;
  /** Clip ids that act together with this clip (its group plus the multi-selection). */
  linkedClipIds: (clipId: string) => string[];
  selectTrack: (id: string | null) => void;
  getTotalDuration: () => number;

  // Media Import & "Open With"
  importPickedFiles: (files: PickedMediaFile[], autoPlaceOnTimeline?: boolean) => Promise<number>;
  /** Points a missing asset at a new file, keeping every clip that uses it. */
  relinkAsset: (assetId: string, file: PickedMediaFile) => Promise<boolean>;
  importLocalPaths: (paths: string[], autoPlaceOnTimeline?: boolean) => Promise<number>;
  createDemoClip: () => Promise<void>;
  addAssetToTimeline: (assetId: string, atTime?: number) => void;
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
  moveClip: (clipId: string, newStart: number, newTrackId?: string) => void;
  trimClipLeft: (clipId: string, newStart: number) => void;
  trimClipRight: (clipId: string, newEnd: number) => void;
  detachAudio: (clipId?: string) => void;
  freezeFrameAtPlayhead: (clipId?: string) => void;
  reverseClip: (clipId?: string) => void;

  // Clip Property Updates
  updateClip: (clipId: string, patch: Partial<TimelineClip>, recordHistory?: boolean) => void;
  updateClipTransform: (clipId: string, patch: Partial<TransformConfig>) => void;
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
  toggleTrackMute: (trackId: string) => void;
  toggleTrackSolo: (trackId: string) => void;
  toggleTrackLock: (trackId: string) => void;
  toggleTrackHidden: (trackId: string) => void;
  addMarker: (label?: string, time?: number, color?: string) => void;
  removeMarker: (id: string) => void;
  setInPoint: (time: number | null) => void;
  setOutPoint: (time: number | null) => void;

  // AI Director Integration
  applyAiActions: (actions: AiTimelineAction[]) => number;
}

export const useEditorStore = create<EditorState>((set, get) => {
  const initialSettings = loadSettings();
  const initialProject = loadAutosaveProject();

  const commitProject = (updater: (p: ProjectData) => ProjectData, recordHistory = true) => {
    set((s) => {
      const past = recordHistory ? [...s.past.slice(-(MAX_HISTORY - 1)), cloneProject(s.project)] : s.past;
      const next = updater(cloneProject(s.project));
      next.updatedAt = Date.now();
      persistProject(next);
      return { project: next, past, future: recordHistory ? [] : s.future };
    });
  };

  const loadProjectIntoState = (parsed: ProjectData) => {
    flushLibrarySave();
    const normalized: ProjectData = {
      ...parsed,
      id: parsed.id || uid('proj'),
      assets: Array.isArray(parsed.assets) ? parsed.assets : [],
      markers: Array.isArray(parsed.markers) ? parsed.markers : [],
    };
    persistProject(normalized);
    set({
      project: normalized,
      past: [],
      future: [],
      playhead: 0,
      playing: false,
      selectedClipId: normalized.clips[0]?.id ?? null,
    });
    void get().rehydrateMedia();
  };

  return {
    project: initialProject,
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
      flushLibrarySave();
      const fresh = createDefaultProject(name, aspect);
      persistProject(fresh);
      set({
        project: fresh,
        past: [],
        future: [],
        playhead: 0,
        playing: false,
        selectedClipId: null,
      });
    },

    setProjectName: (name) => commitProject((p) => ({ ...p, name }), false),

    setAspectRatio: (aspectRatio) => {
      const preset = ASPECT_RATIOS.find((a) => a.id === aspectRatio) ?? ASPECT_RATIOS[0];
      commitProject((p) => ({
        ...p,
        aspectRatio: preset.id,
        width: preset.width,
        height: preset.height,
      }));
    },

    saveProjectFile: async () => {
      const { project } = get();
      const json = JSON.stringify(project, null, 2);
      const safe = `${project.name.replace(/[^\w\s-]/g, '').trim() || 'projeto'}.gcpvid`;
      const target = await saveProjectDialog(safe);
      if (target) {
        await writeTextFileNative(target, json);
        return true;
      }
      // Browser fallback download
      if (typeof document !== 'undefined') {
        const blob = new Blob([json], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = safe;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        return true;
      }
      return false;
    },

    openProjectFile: async () => {
      const opened = await openProjectDialog();
      if (!opened) return false;
      try {
        const parsed = JSON.parse(opened.content) as ProjectData;
        if (!parsed || !Array.isArray(parsed.tracks) || !Array.isArray(parsed.clips)) return false;
        loadProjectIntoState(parsed);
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
        persistProject(merged);
        set({ project: merged });
      }
      return missing.length;
    },

    restoreLastSession: async () => {
      let currentId = '';
      try {
        currentId = localStorage.getItem(CURRENT_ID_KEY) || '';
      } catch {
        /* ignore */
      }
      const local = get().project;
      if (currentId && currentId !== local.id) {
        const fromDb = await loadProjectFromLibrary(currentId);
        if (fromDb && (fromDb.updatedAt || 0) >= (local.updatedAt || 0)) {
          set({ project: fromDb, selectedClipId: fromDb.clips[0]?.id ?? null });
        }
      } else if (currentId) {
        const fromDb = await loadProjectFromLibrary(currentId);
        if (fromDb && (fromDb.updatedAt || 0) > (local.updatedAt || 0)) {
          set({ project: fromDb });
        }
      }
      await get().rehydrateMedia();
    },

    openLibraryProject: async (id) => {
      if (id === get().project.id) return true;
      const loaded = await loadProjectFromLibrary(id);
      if (!loaded) return false;
      loadProjectIntoState(loaded);
      return true;
    },

    deleteLibraryProject: async (id) => {
      const isCurrent = get().project.id === id;
      if (isCurrent) {
        // Cancel the pending autosave so the deleted project is not written back.
        if (libraryTimer) clearTimeout(libraryTimer);
        libraryTimer = null;
        pendingLibraryProject = null;
      }
      const ok = await dbDeleteLibraryProject(id);
      if (ok && isCurrent) {
        const fresh = createDefaultProject('Novo Projeto', get().project.aspectRatio);
        persistProject(fresh);
        set({ project: fresh, past: [], future: [], playhead: 0, playing: false, selectedClipId: null });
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

    ensurePlayable: async (assetId, reason = 'compat') => {
      const asset = get().project.assets.find((a) => a.id === assetId);
      if (!asset || asset.kind !== 'video') return false;
      if (inFlightProxies.has(assetId)) return false;
      // Startup race: hardware/FFmpeg detection runs in the background for a few seconds.
      for (let i = 0; i < 60 && !get().hardwareDetected.ffmpegChecked && isTauri() && !isAndroid(); i++) {
        await new Promise((r) => setTimeout(r, 250));
      }
      const canTranscode = isTauri() && !isAndroid() && get().hardwareDetected.ffmpegAvailable && asset.localPath;
      if (!canTranscode) {
        if (reason === 'compat') {
          toast(
            `"${asset.name}": formato/codec não suportado pela pré-visualização deste dispositivo. Converta para MP4 (H.264) ou instale o FFmpeg.`,
            'warn',
          );
        }
        return false;
      }
      inFlightProxies.add(assetId);
      const { hardware } = get().settings;
      const maxHeight = reason === 'proxy' ? hardware.proxyResolution : Math.min(1080, Math.max(720, asset.height || 1080));
      toast(
        reason === 'proxy'
          ? `Gerando proxy ${maxHeight}p para edição fluida: ${asset.name}`
          : `Convertendo "${asset.name}" para um formato compatível com a pré-visualização...`,
        'info',
      );
      try {
        const { invoke } = await import('@tauri-apps/api/core');
        const out = await invoke<string>('prepare_media', {
          inputPath: asset.localPath,
          maxHeight,
          container: preferredProxyContainer(),
          gpu: hardware.gpuAcceleration,
        });
        const { diskPathToUrl, forgetSessionUrl } = await import('../lib/mediaResolver');
        forgetSessionUrl(assetId);
        const url = (await diskPathToUrl(out)) ?? asset.src;
        rememberSessionUrl(assetId, url);
        get().updateAsset(assetId, { proxyPath: out, src: url, transcoded: reason === 'compat', missing: false });
        // Refresh duration/thumbnail from the now-decodable proxy.
        const probed = await probeBrowserMedia(url, 'video');
        if (probed.decodable) {
          get().updateAsset(assetId, {
            thumbnail: probed.thumbnail ?? asset.thumbnail,
            width: asset.width && asset.width > 0 && reason === 'proxy' ? asset.width : probed.width,
            height: asset.height && asset.height > 0 && reason === 'proxy' ? asset.height : probed.height,
            duration: asset.duration > 0 && Math.abs(asset.duration - 10) > 0.01 ? asset.duration : probed.duration,
          });
        }
        toast(`Pronto: "${asset.name}" otimizado para edição.`, 'ok');
        return true;
      } catch (err) {
        toast(`Falha ao converter "${asset.name}": ${err instanceof Error ? err.message : String(err)}`, 'error');
        return false;
      } finally {
        inFlightProxies.delete(assetId);
      }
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
        persistProject(prev);
        return {
          project: prev,
          past: s.past.slice(0, -1),
          future: [cloneProject(s.project), ...s.future.slice(0, MAX_HISTORY - 1)],
        };
      }),

    redo: () =>
      set((s) => {
        if (s.future.length === 0) return s;
        const next = s.future[0];
        persistProject(next);
        return {
          project: next,
          past: [...s.past.slice(-(MAX_HISTORY - 1)), cloneProject(s.project)],
          future: s.future.slice(1),
        };
      }),

    pushHistory: () =>
      set((s) => ({
        past: [...s.past.slice(-(MAX_HISTORY - 1)), cloneProject(s.project)],
        future: [],
      })),

    setPlayhead: (time) => set({ playhead: Math.max(0, Number.isFinite(time) ? time : 0) }),

    stepFrames: (frames) => {
      const { project, playhead } = get();
      const dt = frames / (project.fps || 30);
      set({ playhead: Math.max(0, playhead + dt), playing: false });
    },

    setPlaying: (playing) => set({ playing }),
    togglePlay: () =>
      set((s) => {
        if (s.playing) return { playing: false };
        const end = s.project.clips.reduce((acc, c) => Math.max(acc, c.start + c.duration), 0);
        // Pressing play at the end restarts from the beginning (or from the In point).
        const restart = end > 0 && s.playhead >= end - 0.05;
        return { playing: end > 0, playhead: restart ? (s.project.inPoint ?? 0) : s.playhead };
      }),
    setZoom: (pxPerSec) => set({ zoomPxPerSec: Math.max(16, Math.min(260, pxPerSec)) }),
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
      set((s) => ({
        selectedClipId,
        // Clicking a clip that is part of the multi-selection keeps the selection (to drag it together).
        selectedClipIds: selectedClipId && s.selectedClipIds.includes(selectedClipId) ? s.selectedClipIds : [],
      })),

    toggleClipSelection: (id) =>
      set((s) => {
        const base = s.selectedClipIds.length > 0 ? s.selectedClipIds : s.selectedClipId ? [s.selectedClipId] : [];
        const next = base.includes(id) ? base.filter((x) => x !== id) : [...base, id];
        return { selectedClipIds: next, selectedClipId: next.includes(id) ? id : next[next.length - 1] ?? null };
      }),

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

    importPickedFiles: async (files, autoPlaceOnTimeline = false) => {
      let count = 0;
      for (const f of files) {
        if (f.name.toLowerCase().endsWith('.gcpvid') && f.file) {
          try {
            const text = await f.file.text();
            const parsed = JSON.parse(text) as ProjectData;
            if (parsed.tracks && parsed.clips) {
              loadProjectIntoState(parsed);
              return 1;
            }
          } catch {
            /* ignore */
          }
        }
        const kind = guessMediaKind(f.name, f.file?.type);
        const src = f.url || (f.path ? toMediaUrl(f.path) : '');
        if (!src) continue;
        const probed = await probeBrowserMedia(src, kind);
        const nativeInfo = f.path ? await probeNative(f.path, get().hardwareDetected.ffmpegAvailable) : null;
        if (nativeInfo) {
          if (nativeInfo.duration > 0) probed.duration = nativeInfo.duration;
          if (nativeInfo.width > 0) {
            probed.width = nativeInfo.width;
            probed.height = nativeInfo.height;
          }
        }
        let waveform: number[] | undefined;
        if (kind === 'audio' || kind === 'video') {
          waveform = await buildWaveform(src, f.path, f.file?.size ?? nativeInfo?.size_bytes ?? 0, get().hardwareDetected.ffmpegAvailable);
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
          thumbnail: probed.thumbnail,
          waveform,
          sizeBytes: f.file?.size ?? nativeInfo?.size_bytes,
          codec: nativeInfo?.codec,
        };
        rememberSessionUrl(asset.id, src);
        if (!f.path && f.file) {
          // No disk path (Android, browser, drag & drop): keep the bytes so it survives restarts.
          void persistAssetBlob(asset.id, f.file, f.name);
        }
        commitProject((p) => ({ ...p, assets: [...p.assets, asset] }));
        if (kind === 'video' && !probed.decodable) {
          void get().ensurePlayable(asset.id, 'compat');
        } else if (
          kind === 'video' &&
          get().settings.hardware.autoProxy4k &&
          Math.max(probed.width, probed.height) >= 2560
        ) {
          void get().ensurePlayable(asset.id, 'proxy');
        }
        if (autoPlaceOnTimeline) {
          get().addAssetToTimeline(asset.id);
        }
        count++;
      }
      return count;
    },

    relinkAsset: async (assetId, f) => {
      const asset = get().project.assets.find((a) => a.id === assetId);
      if (!asset) return false;
      const src = f.url || (f.path ? toMediaUrl(f.path) : '');
      if (!src) return false;
      const probed = await probeBrowserMedia(src, asset.kind);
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
                  missing: false,
                  thumbnail: probed.thumbnail || a.thumbnail,
                  sizeBytes: f.file?.size ?? a.sizeBytes,
                }
              : a,
          ),
        }),
        false,
      );
      if (asset.kind === 'video' && !probed.decodable) void get().ensurePlayable(assetId, 'compat');
      return true;
    },

    importLocalPaths: async (paths, autoPlaceOnTimeline = true) => {
      const picked: PickedMediaFile[] = [];
      for (const rawPath of paths) {
        const clean = rawPath.trim();
        if (!clean) continue;
        const name = clean.split(/[\\/]/).pop() || 'media';
        if (name.toLowerCase().endsWith('.gcpvid')) {
          try {
            const { readTextFileNative } = await import('../lib/platform');
            const text = await readTextFileNative(clean);
            const parsed = JSON.parse(text) as ProjectData;
            if (parsed.tracks && parsed.clips) {
              loadProjectIntoState(parsed);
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
      return get().importPickedFiles(picked, autoPlaceOnTimeline);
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

    addAssetToTimeline: (assetId, atTime) => {
      const { project, playhead } = get();
      const asset = project.assets.find((a) => a.id === assetId);
      if (!asset) return;
      const trackKind: TrackKind = asset.kind === 'audio' ? 'audio' : 'video';
      const trackId = findTrackByKind(project, trackKind);
      const laneEnd = project.clips
        .filter((c) => c.trackId === trackId)
        .reduce((acc, c) => Math.max(acc, c.start + c.duration), 0);
      const start = atTime !== undefined ? Math.max(0, atTime) : laneEnd > 0 ? laneEnd : playhead;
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
      set({ selectedClipId: clip.id });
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
      const { project, playhead, selectedClipId } = get();
      const targetId =
        clipId ??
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
        ...JSON.parse(JSON.stringify(clip)),
        id: uid('clip'),
        start: atTime,
        duration: Number((clip.duration - offset).toFixed(3)),
        trimStart: Number((clip.trimStart + offset * clip.speed).toFixed(3)),
      };
      commitProject((p) => ({
        ...p,
        clips: p.clips.flatMap((c) =>
          c.id === clipId
            ? [{ ...c, duration: Number(offset.toFixed(3)) }, rightClip]
            : [c],
        ),
      }));
      set({ selectedClipId: rightClip.id });
      return true;
    },

    deleteClip: (clipId) => {
      const target = clipId ?? get().selectedClipId;
      if (!target) return;
      if (get().magneticGaps) {
        get().rippleDeleteClip(target);
        return;
      }
      const linked = new Set(get().linkedClipIds(target));
      commitProject((p) => ({
        ...p,
        clips: p.clips.filter((c) => !linked.has(c.id)),
      }));
      set((s) => ({
        selectedClipId: s.selectedClipId && linked.has(s.selectedClipId) ? null : s.selectedClipId,
        selectedClipIds: [],
      }));
    },

    rippleDeleteClip: (clipId) => {
      const targetId = clipId ?? get().selectedClipId;
      if (!targetId) return;
      const target = get().project.clips.find((c) => c.id === targetId);
      if (!target) return;
      commitProject((p) => ({
        ...p,
        clips: p.clips
          .filter((c) => c.id !== targetId)
          .map((c) =>
            c.trackId === target.trackId && c.start >= target.start + target.duration - 0.01
              ? { ...c, start: Math.max(0, Number((c.start - target.duration).toFixed(3))) }
              : c,
          ),
      }));
      set({ selectedClipId: null });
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

    moveClip: (clipId, newStart, newTrackId) => {
      const { snapEnabled, project, playhead } = get();
      let snapped = Math.max(0, newStart);
      const linkedSet = new Set(get().linkedClipIds(clipId));
      if (snapEnabled) {
        const threshold = 0.16;
        const targets = [0, playhead, ...project.markers.map((m) => m.time)];
        for (const c of project.clips) {
          if (linkedSet.has(c.id)) continue;
          targets.push(c.start, c.start + c.duration);
        }
        for (const t of targets) {
          if (Math.abs(snapped - t) < threshold) {
            snapped = t;
            break;
          }
        }
      }
      const linked = get().linkedClipIds(clipId);
      if (linked.length > 1) {
        const self = project.clips.find((c) => c.id === clipId);
        if (!self) return;
        const members = project.clips.filter((c) => linked.includes(c.id));
        const minStart = Math.min(...members.map((c) => c.start));
        // The whole group stops at 0 instead of squashing its first clip.
        const delta = Math.max(snapped - self.start, -minStart);
        commitProject(
          (p) => ({
            ...p,
            clips: p.clips.map((c) =>
              linked.includes(c.id)
                ? {
                    ...c,
                    start: Number((c.start + delta).toFixed(3)),
                    trackId: c.id === clipId ? newTrackId ?? c.trackId : c.trackId,
                  }
                : c,
            ),
          }),
          false,
        );
        return;
      }
      commitProject(
        (p) => ({
          ...p,
          clips: p.clips.map((c) =>
            c.id === clipId
              ? { ...c, start: Number(snapped.toFixed(3)), trackId: newTrackId ?? c.trackId }
              : c,
          ),
        }),
        false,
      );
    },

    trimClipLeft: (clipId, newStart) => {
      commitProject(
        (p) => ({
          ...p,
          clips: p.clips.map((c) => {
            if (c.id !== clipId) return c;
            const end = c.start + c.duration;
            const clampedStart = Math.max(0, Math.min(end - 0.15, newStart));
            const delta = clampedStart - c.start;
            return {
              ...c,
              start: Number(clampedStart.toFixed(3)),
              duration: Number((end - clampedStart).toFixed(3)),
              trimStart: Math.max(0, Number((c.trimStart + delta * c.speed).toFixed(3))),
            };
          }),
        }),
        false,
      );
    },

    trimClipRight: (clipId, newEnd) => {
      commitProject(
        (p) => ({
          ...p,
          clips: p.clips.map((c) => {
            if (c.id !== clipId) return c;
            const dur = Math.max(0.15, newEnd - c.start);
            return { ...c, duration: Number(dur.toFixed(3)) };
          }),
        }),
        false,
      );
    },

    detachAudio: (clipId) => {
      const id = clipId ?? get().selectedClipId;
      const clip = get().project.clips.find((c) => c.id === id);
      if (!clip || clip.kind !== 'video') return;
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
          ...p.clips.map((c) => (c.id === id ? { ...c, audio: { ...c.audio, muted: true } } : c)),
          detached,
        ],
      }));
      set({ selectedClipId: detached.id });
    },

    freezeFrameAtPlayhead: (clipId) => {
      const { project, playhead, selectedClipId } = get();
      const id = clipId ?? selectedClipId;
      const clip = project.clips.find((c) => c.id === id);
      if (!clip) return;
      const freezeClip: TimelineClip = {
        ...JSON.parse(JSON.stringify(clip)),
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

    updateClipTransform: (clipId, patch) =>
      commitProject(
        (p) => ({
          ...p,
          clips: p.clips.map((c) =>
            c.id === clipId ? { ...c, transform: { ...c.transform, ...patch } } : c,
          ),
        }),
        false,
      ),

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
            const nextMask: MaskConfig = { ...prev, ...patch };
            // Smart Auto-Keyframe: when autoKeyframe is ON and user moves/scales/rotates/feathers the mask
            const autoKf = nextMask.autoKeyframe !== false;
            if (autoKf && touchedAnim && nextMask.shape !== 'none') {
              const localTime = Math.max(0, Math.min(c.duration, Number((playhead - c.start).toFixed(2))));
              const existing = [...(nextMask.keyframes ?? [])];
              // If no keyframes yet and playhead is past 0.15s, auto-seed an anchor keyframe at t=0
              if (existing.length === 0 && localTime > 0.15) {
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
              const nearIdx = existing.findIndex((kf) => Math.abs(kf.time - localTime) <= 0.12);
              const nextKf: MaskKeyframe = {
                id: nearIdx >= 0 ? existing[nearIdx].id : uid('mkf'),
                time: localTime,
                x: nextMask.x,
                y: nextMask.y,
                scale: nextMask.scale,
                rotation: nextMask.rotation,
                feather: nextMask.feather,
                easing: nearIdx >= 0 ? existing[nearIdx].easing : 'ease-in-out',
              };
              if (nearIdx >= 0) {
                existing[nearIdx] = nextKf;
              } else {
                existing.push(nextKf);
              }
              existing.sort((a, b) => a.time - b.time);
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
          const localTime = Math.max(
            0,
            Math.min(c.duration, Number(((time ?? playhead - c.start)).toFixed(2))),
          );
          const list = [...(c.mask.keyframes ?? [])];
          const idx = list.findIndex((kf) => Math.abs(kf.time - localTime) <= 0.12);
          const base = idx >= 0 ? list[idx] : {
            id: uid('mkf'),
            time: localTime,
            x: c.mask.x,
            y: c.mask.y,
            scale: c.mask.scale,
            rotation: c.mask.rotation,
            feather: c.mask.feather,
            easing: 'ease-in-out' as MaskEasing,
          };
          const updated: MaskKeyframe = { ...base, ...(patch ?? {}), time: localTime };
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

    addTrack: (kind) =>
      commitProject((p) => {
        const count = p.tracks.filter((t) => t.kind === kind).length + 1;
        const prefix =
          kind === 'video' ? 'V' : kind === 'overlay' ? 'T' : kind === 'subtitle' ? 'SUB' : kind === 'voiceover' ? 'VO' : 'A';
        return {
          ...p,
          tracks: [
            ...p.tracks,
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

    addMarker: (label, time, color = '#f59e0b') => {
      const t = time ?? get().playhead;
      commitProject((p) => ({
        ...p,
        markers: [
          ...p.markers,
          { id: uid('mk'), time: Number(t.toFixed(2)), label: label ?? `Marcador ${p.markers.length + 1}`, color },
        ],
      }));
    },

    removeMarker: (id) =>
      commitProject((p) => ({ ...p, markers: p.markers.filter((m) => m.id !== id) })),

    setInPoint: (inPoint) => commitProject((p) => ({ ...p, inPoint }), false),
    setOutPoint: (outPoint) => commitProject((p) => ({ ...p, outPoint }), false),

    applyAiActions: (actions) => {
      if (!actions.length) return 0;
      let applied = 0;
      commitProject((p) => {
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
                    ...JSON.parse(JSON.stringify(c)),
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
  };
});
