import { create } from 'zustand';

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

export type InspectorTab = 'transform' | 'motion' | 'color' | 'mask' | 'vfx' | 'key' | 'text' | 'audio' | 'speed';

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

import type { UpdateCheckResult } from '../lib/updater';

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

interface UiState {
  assetTab: AssetTab;
  inspectorTab: InspectorTab;
  supportOpen: boolean;
  settingsOpen: boolean;
  settingsTab: 'general' | 'themes' | 'shortcuts' | 'hardware' | 'permissions' | 'updates' | 'about';
  exportOpen: boolean;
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
  fpsEstimate: number;
  previewDetached: boolean;
  previewFullscreen: boolean;
  projectsOpen: boolean;

  setPreviewDetached: (v: boolean) => void;
  setPreviewFullscreen: (v: boolean) => void;
  setProjectsOpen: (v: boolean) => void;
  setAssetTab: (tab: AssetTab) => void;
  setInspectorTab: (tab: InspectorTab) => void;
  openModal: (modal: 'support' | 'settings' | 'export' | 'ai' | 'voiceover', open?: boolean) => void;
  setSettingsTab: (tab: UiState['settingsTab']) => void;
  setMobileSheetOpen: (open: boolean) => void;
  setMobileDrawerMode: (mode: 'assets' | 'inspector') => void;
  setEyedropper: (fn: ((hex: string) => void) | null) => void;
  setDrawBrush: (patch: Partial<DrawBrushState>) => void;
  setViewport: (isMobile: boolean, isLandscape: boolean) => void;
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
  fpsEstimate: 60,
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
      if (modal === 'export') return { exportOpen: open };
      if (modal === 'ai') return { aiOpen: open };
      return { voiceoverOpen: open };
    }),
  setSettingsTab: (settingsTab) => set({ settingsTab }),
  setMobileSheetOpen: (mobileSheetOpen) => set({ mobileSheetOpen }),
  setMobileDrawerMode: (mobileDrawerMode) => set({ mobileDrawerMode }),
  setEyedropper: (eyedropper) => set({ eyedropper }),
  setDrawBrush: (patch) =>
    set((s) => ({ drawBrush: { ...s.drawBrush, ...patch } })),
  setViewport: (isMobile, isLandscape) => set({ isMobile, isLandscape }),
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
