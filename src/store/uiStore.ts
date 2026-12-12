import { create } from 'zustand';
import type { UpdateCheckResult } from '../lib/updater';

export type AssetTab =
  | 'media'
  | 'transitions'
  | 'text'
  | 'subtitles'
  | 'stickers'
  | 'icons'
  | 'shapes'
  | 'draw'
  | 'filters'
  | 'vfx'
  | 'audio'
  | 'utilities';

export type InspectorTab = 'layers' | 'transform' | 'motion' | 'color' | 'mask' | 'vfx' | 'key' | 'text' | 'audio' | 'speed';

export interface ToastItem {
  id: string;
  message: string;
  kind: 'info' | 'ok' | 'warn' | 'error';
}

export interface DrawBrushState {
  active: boolean;
  tool: 'pen' | 'highlighter' | 'neon' | 'eraser';
  color: string;
  width: number;
}

export interface UpdateReleaseState {
  version: string;
  tag: string;
  notes: string;
  downloadUrl: string;
  sha256Url: string;
  fileName: string;
  packageKind: string;
  htmlUrl: string;
  rawResult?: UpdateCheckResult;
}

export interface PanelLayout {
  leftPanelWidth: number;
  rightPanelWidth: number;
  timelineHeight: number;
  trackHeaderWidth: number;
  mobilePortraitStagePct: number;
  mobileLandscapeSidePct: number;
  mobileLandscapeTimelineHeight: number;
}

const LAYOUT_KEY = 'gcp_video_layout_v1';

export const DEFAULT_LAYOUT: PanelLayout = {
  leftPanelWidth: 356,
  rightPanelWidth: 312,
  timelineHeight: 278,
  trackHeaderWidth: 152,
  mobilePortraitStagePct: 45,
  mobileLandscapeSidePct: 42,
  mobileLandscapeTimelineHeight: 168,
};

function loadLayout(): PanelLayout {
  if (typeof localStorage === 'undefined') return { ...DEFAULT_LAYOUT };
  try {
    const raw = localStorage.getItem(LAYOUT_KEY);
    if (!raw) return { ...DEFAULT_LAYOUT };
    const parsed = JSON.parse(raw) as Partial<PanelLayout>;
    return {
      leftPanelWidth: Number.isFinite(parsed.leftPanelWidth) ? parsed.leftPanelWidth! : DEFAULT_LAYOUT.leftPanelWidth,
      rightPanelWidth: Number.isFinite(parsed.rightPanelWidth) ? parsed.rightPanelWidth! : DEFAULT_LAYOUT.rightPanelWidth,
      timelineHeight: Number.isFinite(parsed.timelineHeight) ? parsed.timelineHeight! : DEFAULT_LAYOUT.timelineHeight,
      trackHeaderWidth: Number.isFinite(parsed.trackHeaderWidth) ? parsed.trackHeaderWidth! : DEFAULT_LAYOUT.trackHeaderWidth,
      mobilePortraitStagePct: Number.isFinite(parsed.mobilePortraitStagePct)
        ? parsed.mobilePortraitStagePct!
        : DEFAULT_LAYOUT.mobilePortraitStagePct,
      mobileLandscapeSidePct: Number.isFinite(parsed.mobileLandscapeSidePct)
        ? parsed.mobileLandscapeSidePct!
        : DEFAULT_LAYOUT.mobileLandscapeSidePct,
      mobileLandscapeTimelineHeight: Number.isFinite(parsed.mobileLandscapeTimelineHeight)
        ? parsed.mobileLandscapeTimelineHeight!
        : DEFAULT_LAYOUT.mobileLandscapeTimelineHeight,
    };
  } catch {
    return { ...DEFAULT_LAYOUT };
  }
}

function saveLayout(layout: PanelLayout): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));
  } catch {
    /* ignore */
  }
}

export function clampLayoutForViewport(layout: PanelLayout, vw: number, vh: number): PanelLayout {
  const safeW = Math.max(640, vw || 1440);
  const safeH = Math.max(460, vh || 900);
  const minCenter = Math.min(340, Math.round(safeW * 0.3));
  const maxLeft = Math.max(220, Math.min(560, Math.round(safeW * 0.44)));
  const maxRight = Math.max(220, Math.min(520, Math.round(safeW * 0.42)));

  let left = Math.max(220, Math.min(maxLeft, Math.round(layout.leftPanelWidth)));
  let right = Math.max(220, Math.min(maxRight, Math.round(layout.rightPanelWidth)));
  if (left + right > safeW - minCenter) {
    const avail = Math.max(440, safeW - minCenter);
    const ratio = left / Math.max(1, left + right);
    left = Math.max(210, Math.round(avail * ratio));
    right = Math.max(210, avail - left);
  }

  const workspaceH = Math.max(360, safeH - 52);
  const maxTl = Math.max(160, Math.round(workspaceH * 0.65));
  const tl = Math.max(148, Math.min(maxTl, Math.round(layout.timelineHeight)));
  const trackHeader = Math.max(96, Math.min(280, Math.round(layout.trackHeaderWidth)));

  return {
    leftPanelWidth: left,
    rightPanelWidth: right,
    timelineHeight: tl,
    trackHeaderWidth: trackHeader,
    mobilePortraitStagePct: Math.max(24, Math.min(68, Math.round(layout.mobilePortraitStagePct))),
    mobileLandscapeSidePct: Math.max(26, Math.min(60, Math.round(layout.mobileLandscapeSidePct))),
    mobileLandscapeTimelineHeight: Math.max(
      110,
      Math.min(Math.round(safeH * 0.55), Math.round(layout.mobileLandscapeTimelineHeight)),
    ),
  };
}

interface UiState {
  assetTab: AssetTab;
  inspectorTab: InspectorTab;
  supportOpen: boolean;
  settingsOpen: boolean;
  settingsTab: 'general' | 'themes' | 'shortcuts' | 'hardware' | 'permissions' | 'updates' | 'about';
  exportOpen: boolean;
  /** What the export window starts with: the whole project (default), the selected clips or In → Out. */
  exportRange: 'all' | 'selection' | 'inout';
  aiOpen: boolean;
  voiceoverOpen: boolean;
  mobileSheetOpen: boolean;
  mobileDrawerMode: 'assets' | 'inspector';
  /** When set, the next click on the preview samples a color and calls this. */
  eyedropper: ((hex: string) => void) | null;
  drawBrush: DrawBrushState;
  toasts: ToastItem[];
  updateRelease: UpdateReleaseState | null;
  updateChecking: boolean;
  updateDismissed: boolean;
  isMobile: boolean;
  isLandscape: boolean;
  viewportWidth: number;
  viewportHeight: number;
  layout: PanelLayout;
  /** File drag-and-drop overlay indicator ('none' | 'timeline' | 'media'). */
  externalDropZone: 'none' | 'timeline' | 'media';
  fpsEstimate: number;
  waveformZoom: number;
  setWaveformZoom: (value: number) => void;
  previewDetached: boolean;
  previewFullscreen: boolean;
  projectsOpen: boolean;

  setPreviewDetached: (v: boolean) => void;
  setPreviewFullscreen: (v: boolean) => void;
  setProjectsOpen: (v: boolean) => void;
  setAssetTab: (tab: AssetTab) => void;
  setInspectorTab: (tab: InspectorTab) => void;
  openModal: (modal: 'support' | 'settings' | 'export' | 'ai' | 'voiceover', open?: boolean) => void;
  /** Opens the export window on a given range (right click → Export selection). */
  openExport: (range?: 'all' | 'selection' | 'inout') => void;
  setSettingsTab: (tab: UiState['settingsTab']) => void;
  setMobileSheetOpen: (open: boolean) => void;
  setMobileDrawerMode: (mode: 'assets' | 'inspector') => void;
  setEyedropper: (fn: ((hex: string) => void) | null) => void;
  setDrawBrush: (patch: Partial<DrawBrushState>) => void;
  setViewport: (isMobile: boolean, isLandscape: boolean, width?: number, height?: number) => void;
  updateLayout: (patch: Partial<PanelLayout>) => void;
  resetLayoutKey: (key?: keyof PanelLayout) => void;
  setExternalDropZone: (zone: 'none' | 'timeline' | 'media') => void;
  setUpdateState: (patch: Partial<Pick<UiState, 'updateRelease' | 'updateChecking' | 'updateDismissed'>>) => void;
  setFpsEstimate: (fps: number) => void;
  pushToast: (message: string, kind?: ToastItem['kind']) => void;
  dismissToast: (id: string) => void;
}

export const useUiStore = create<UiState>((set) => ({
  assetTab: 'media',
  inspectorTab: 'transform',
  supportOpen: false,
  settingsOpen: false,
  settingsTab: 'general',
  exportOpen: false,
  exportRange: 'all',
  aiOpen: false,
  voiceoverOpen: false,
  mobileSheetOpen: false,
  mobileDrawerMode: 'assets',
  eyedropper: null,
  drawBrush: {
    active: false,
    tool: 'pen',
    color: '#ffd166',
    width: 6,
  },
  toasts: [],
  updateRelease: null,
  updateChecking: false,
  updateDismissed: false,
  isMobile: typeof window !== 'undefined' ? window.innerWidth < 900 : false,
  isLandscape: typeof window !== 'undefined' ? window.innerWidth > window.innerHeight : true,
  viewportWidth: typeof window !== 'undefined' ? window.innerWidth : 1440,
  viewportHeight: typeof window !== 'undefined' ? window.innerHeight : 900,
  layout: loadLayout(),
  externalDropZone: 'none',
  fpsEstimate: 60,
  waveformZoom: 0,
  setWaveformZoom: (value) => set({ waveformZoom: Math.max(-2, Math.min(3, value)) }),
  previewDetached: false,
  previewFullscreen: false,
  projectsOpen: false,

  setPreviewDetached: (previewDetached) => set({ previewDetached }),
  setPreviewFullscreen: (previewFullscreen) => set({ previewFullscreen }),
  setProjectsOpen: (projectsOpen) => set({ projectsOpen }),

  setAssetTab: (assetTab) => set({ assetTab }),
  setInspectorTab: (inspectorTab) => set({ inspectorTab }),
  openModal: (modal, open = true) =>
    set(() => {
      if (modal === 'support') return { supportOpen: open };
      if (modal === 'settings') return { settingsOpen: open };
      if (modal === 'export') return open ? { exportOpen: true, exportRange: 'all' as const } : { exportOpen: false };
      if (modal === 'ai') return { aiOpen: open };
      return { voiceoverOpen: open };
    }),
  openExport: (range = 'all') => set({ exportOpen: true, exportRange: range }),
  setSettingsTab: (settingsTab) => set({ settingsTab }),
  setMobileSheetOpen: (mobileSheetOpen) => set({ mobileSheetOpen }),
  setMobileDrawerMode: (mobileDrawerMode) => set({ mobileDrawerMode }),
  setEyedropper: (eyedropper) => set({ eyedropper }),
  setDrawBrush: (patch) =>
    set((s) => ({ drawBrush: { ...s.drawBrush, ...patch } })),
  setViewport: (isMobile, isLandscape, width, height) =>
    set((s) => {
      const vw = width ?? (typeof window !== 'undefined' ? window.innerWidth : s.viewportWidth);
      const vh = height ?? (typeof window !== 'undefined' ? window.innerHeight : s.viewportHeight);
      return {
        isMobile,
        isLandscape,
        viewportWidth: vw,
        viewportHeight: vh,
        layout: clampLayoutForViewport(s.layout, vw, vh),
      };
    }),
  updateLayout: (patch) =>
    set((s) => {
      const next = clampLayoutForViewport({ ...s.layout, ...patch }, s.viewportWidth, s.viewportHeight);
      saveLayout(next);
      return { layout: next };
    }),
  resetLayoutKey: (key) =>
    set((s) => {
      const merged = key ? { ...s.layout, [key]: DEFAULT_LAYOUT[key] } : { ...DEFAULT_LAYOUT };
      const next = clampLayoutForViewport(merged, s.viewportWidth, s.viewportHeight);
      saveLayout(next);
      return { layout: next };
    }),
  setExternalDropZone: (externalDropZone) => set({ externalDropZone }),
  setUpdateState: (patch) => set(patch),
  setFpsEstimate: (fpsEstimate) => set({ fpsEstimate }),
  pushToast: (message, kind = 'info') => {
    const id = `t_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    set((s) => ({ toasts: [...s.toasts.slice(-3), { id, message, kind }] }));
    setTimeout(() => {
      set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
    }, 3600);
  },
  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));

export function toast(message: string, kind: ToastItem['kind'] = 'info') {
  useUiStore.getState().pushToast(message, kind);
}
