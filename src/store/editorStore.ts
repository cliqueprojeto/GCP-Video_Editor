import { create } from 'zustand';
import type {
  AppSettings,
  AspectRatioId,
  AudioDspConfig,
  ColorGrade,
  DrawingStroke,
  HardwareSettings,
  IconStyleConfig,
  Lang,
  MaskConfig,
  MediaAsset,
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
} from '../lib/presets';
import { DEFAULT_SHORTCUTS } from '../lib/shortcuts';
import { applyTheme } from '../lib/themes';
import { detectSystemLang, setCurrentLang } from '../i18n';
import {
  openProjectDialog,
  saveProjectDialog,
  toMediaUrl,
  writeTextFileNative,
  type PickedMediaFile,
} from '../lib/platform';
import { extractAudioWaveform, renderSfxToBlobUrl } from '../lib/audioEngine';
import type { AiTimelineAction } from '../ai/actions';

const SETTINGS_KEY = 'gcp_video_editor_settings_v1';
const PROJECT_KEY = 'gcp_video_editor_autosave_v1';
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

function persistProject(p: ProjectData): void {
  try {
    // Strip transient blob: URLs only if huge; keep full JSON for quick reload
    localStorage.setItem(PROJECT_KEY, JSON.stringify(p));
  } catch {
    /* ignore */
  }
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
): Promise<{ duration: number; width: number; height: number; thumbnail?: string }> {
  if (typeof document === 'undefined') {
    return { duration: kind === 'image' ? 5 : 10, width: 1920, height: 1080 };
  }
  if (kind === 'image') {
    return new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () =>
        resolve({
          duration: 5,
          width: img.naturalWidth || 1920,
          height: img.naturalHeight || 1080,
          thumbnail: src,
        });
      img.onerror = () => resolve({ duration: 5, width: 1920, height: 1080 });
      img.src = src;
    });
  }
  if (kind === 'audio') {
    return new Promise((resolve) => {
      const el = document.createElement('audio');
      el.preload = 'metadata';
      el.onloadedmetadata = () =>
        resolve({
          duration: Number.isFinite(el.duration) && el.duration > 0 ? el.duration : 8,
          width: 0,
          height: 0,
        });
      el.onerror = () => resolve({ duration: 8, width: 0, height: 0 });
      el.src = src;
    });
  }
  return new Promise((resolve) => {
    const v = document.createElement('video');
    v.preload = 'metadata';
    v.muted = true;
    v.playsInline = true;
    v.crossOrigin = 'anonymous';
    const done = (thumb?: string) =>
      resolve({
        duration: Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 10,
        width: v.videoWidth || 1920,
        height: v.videoHeight || 1080,
        thumbnail: thumb,
      });
    v.onloadeddata = () => {
      try {
        const c = document.createElement('canvas');
        c.width = 240;
        c.height = 135;
        const ctx = c.getContext('2d');
        if (ctx) {
          ctx.drawImage(v, 0, 0, c.width, c.height);
          done(c.toDataURL('image/jpeg', 0.72));
          return;
        }
      } catch {
        /* fallback */
      }
      done();
    };
    v.onerror = () => done();
    v.src = src;
  });
}

function guessMediaKind(name: string, mime?: string): 'video' | 'image' | 'audio' {
  const m = (mime ?? '').toLowerCase();
  if (m.startsWith('audio/')) return 'audio';
  if (m.startsWith('image/')) return 'image';
  if (m.startsWith('video/')) return 'video';
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  if (['mp3', 'wav', 'ogg', 'flac', 'm4a', 'aac', 'opus'].includes(ext)) return 'audio';
  if (['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'svg'].includes(ext)) return 'image';
  return 'video';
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
  selectedClipId: string | null;
  selectedTrackId: string | null;
  hardwareDetected: {
    cpuThreads: number;
    gpuEncoders: string[];
    recommendedEncoder: string;
    ffmpegAvailable: boolean;
  };

  // Lifecycle & Settings
  initApp: () => void;
  setHardwareDetected: (hw: EditorState['hardwareDetected']) => void;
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
  selectClip: (id: string | null) => void;
  selectTrack: (id: string | null) => void;
  getTotalDuration: () => number;

  // Media Import & "Open With"
  importPickedFiles: (files: PickedMediaFile[], autoPlaceOnTimeline?: boolean) => Promise<number>;
  importLocalPaths: (paths: string[], autoPlaceOnTimeline?: boolean) => Promise<number>;
  createDemoClip: () => Promise<void>;
  addAssetToTimeline: (assetId: string, atTime?: number) => void;

  // Creative Clip Additions
  addTextClip: (style?: Partial<TextStyleConfig>, name?: string, atTime?: number) => string;
  addSubtitleClip: (text: string, start?: number, duration?: number, style?: Partial<TextStyleConfig>) => string;
  addStickerClip: (emoji: string, atTime?: number) => string;
  addIconClip: (iconName: string, style?: Partial<IconStyleConfig>, atTime?: number) => string;
  addShapeClip: (shape: ShapeKind, style?: Partial<ShapeStyleConfig>, atTime?: number) => string;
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
  updateClipColor: (clipId: string, patch: Partial<ColorGrade>) => void;
  updateClipMask: (clipId: string, patch: Partial<MaskConfig>) => void;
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

  return {
    project: initialProject,
    settings: initialSettings,
    past: [],
    future: [],
    playhead: 0,
    playing: false,
    zoomPxPerSec: 68,
    snapEnabled: true,
    selectedClipId: initialProject.clips[0]?.id ?? null,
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
        persistProject(parsed);
        set({
          project: parsed,
          past: [],
          future: [],
          playhead: 0,
          playing: false,
          selectedClipId: parsed.clips[0]?.id ?? null,
        });
        return true;
      } catch {
        return false;
      }
    },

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
    togglePlay: () => set((s) => ({ playing: !s.playing })),
    setZoom: (pxPerSec) => set({ zoomPxPerSec: Math.max(16, Math.min(260, pxPerSec)) }),
    toggleSnap: () => set((s) => ({ snapEnabled: !s.snapEnabled })),
    selectClip: (selectedClipId) => set({ selectedClipId }),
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
              persistProject(parsed);
              set({ project: parsed, playhead: 0, selectedClipId: parsed.clips[0]?.id ?? null });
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
        let waveform: number[] | undefined;
        if (kind === 'audio' || kind === 'video') {
          try {
            waveform = await extractAudioWaveform(src, 96);
          } catch {
            waveform = Array.from({ length: 48 }, (_, i) => 0.25 + Math.abs(Math.sin(i * 0.6)) * 0.55);
          }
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
          fps: 30,
          hasAudio: kind === 'audio' || kind === 'video',
          thumbnail: probed.thumbnail,
          waveform,
          sizeBytes: f.file?.size,
        };
        commitProject((p) => ({ ...p, assets: [...p.assets, asset] }));
        if (autoPlaceOnTimeline) {
          get().addAssetToTimeline(asset.id);
        }
        count++;
      }
      return count;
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
              persistProject(parsed);
              set({ project: parsed, playhead: 0, selectedClipId: parsed.clips[0]?.id ?? null });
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
      commitProject((p) => ({
        ...p,
        clips: p.clips.filter((c) => c.id !== target),
      }));
      set((s) => ({ selectedClipId: s.selectedClipId === target ? null : s.selectedClipId }));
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
      const copy: TimelineClip = {
        ...JSON.parse(JSON.stringify(target)),
        id: uid('clip'),
        start: Number((target.start + target.duration + 0.1).toFixed(3)),
        name: `${target.name} (cópia)`,
      };
      commitProject((p) => ({ ...p, clips: [...p.clips, copy] }));
      set({ selectedClipId: copy.id });
    },

    moveClip: (clipId, newStart, newTrackId) => {
      const { snapEnabled, project, playhead } = get();
      let snapped = Math.max(0, newStart);
      if (snapEnabled) {
        const threshold = 0.16;
        const targets = [0, playhead, ...project.markers.map((m) => m.time)];
        for (const c of project.clips) {
          if (c.id === clipId) continue;
          targets.push(c.start, c.start + c.duration);
        }
        for (const t of targets) {
          if (Math.abs(snapped - t) < threshold) {
            snapped = t;
            break;
          }
        }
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

    updateClipMask: (clipId, patch) =>
      commitProject(
        (p) => ({
          ...p,
          clips: p.clips.map((c) =>
            c.id === clipId ? { ...c, mask: { ...c.mask, ...patch } } : c,
          ),
        }),
        false,
      ),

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
