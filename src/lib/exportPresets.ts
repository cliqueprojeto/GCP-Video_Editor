import type { ExportPreset } from '../types/editor';

export interface QuickResolutionOption {
  id: string;
  label: string;
  shortSide: number;
  tag: string;
  videoBitrateKbps: number;
}

export const QUICK_EXPORT_RESOLUTIONS: QuickResolutionOption[] = [
  { id: '2160p', label: '4K', shortSide: 2160, tag: 'Ultra HD', videoBitrateKbps: 35000 },
  { id: '1080p', label: '1080p', shortSide: 1080, tag: 'Full HD', videoBitrateKbps: 10000 },
  { id: '720p', label: '720p', shortSide: 720, tag: 'HD', videoBitrateKbps: 5000 },
  { id: '680p', label: '680p', shortSide: 680, tag: 'Compacto', videoBitrateKbps: 4200 },
  { id: '480p', label: '480p', shortSide: 480, tag: 'SD', videoBitrateKbps: 2500 },
  { id: '360p', label: '360p', shortSide: 360, tag: 'Leve', videoBitrateKbps: 1200 },
];

export interface CustomExportPreset {
  id: string;
  name: string;
  width: number;
  height: number;
  fps: number;
  format: ExportPreset['format'];
  videoBitrateKbps: number;
  audioBitrateKbps: number;
  audioOnly: boolean;
  targetSizeMb?: number;
  createdAt: number;
}

const CUSTOM_PRESETS_STORAGE_KEY = 'gcp-video-editor.custom-export-presets.v1';

function roundToEven(value: number, min = 16): number {
  const safe = Number.isFinite(value) ? value : min;
  const rounded = Math.round(safe / 2) * 2;
  return Math.max(min, rounded);
}

/**
 * Scales project dimensions to a target short-side resolution (e.g. 720, 680, 480)
 * while preserving the project's orientation (horizontal, vertical, or square)
 * and guaranteeing even dimensions required by H.264/HEVC encoders.
 */
export function scaleDimensionsForShortSide(
  projectWidth: number,
  projectHeight: number,
  targetShortSide: number,
): { width: number; height: number } {
  const srcW = Math.max(16, Number.isFinite(projectWidth) && projectWidth > 0 ? projectWidth : 1920);
  const srcH = Math.max(16, Number.isFinite(projectHeight) && projectHeight > 0 ? projectHeight : 1080);
  const shortSide = roundToEven(Math.max(144, Math.min(4320, targetShortSide)), 144);

  if (srcW === srcH) {
    return { width: shortSide, height: shortSide };
  }
  if (srcW > srcH) {
    const ratio = srcW / srcH;
    return {
      width: roundToEven(shortSide * ratio),
      height: shortSide,
    };
  }
  const ratio = srcH / srcW;
  return {
    width: shortSide,
    height: roundToEven(shortSide * ratio),
  };
}

export function recommendedBitrateForShortSide(shortSide: number): number {
  if (shortSide >= 2160) return 35000;
  if (shortSide >= 1440) return 18000;
  if (shortSide >= 1080) return 10000;
  if (shortSide >= 720) return 5000;
  if (shortSide >= 640) return 4200;
  if (shortSide >= 480) return 2500;
  return 1200;
}

function getStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis) {
      return (globalThis as { localStorage?: Storage }).localStorage ?? null;
    }
  } catch {
    return null;
  }
  return null;
}

export function loadCustomExportPresets(): CustomExportPreset[] {
  const storage = getStorage();
  if (!storage) return [];
  try {
    const raw = storage.getItem(CUSTOM_PRESETS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is CustomExportPreset => {
        if (!item || typeof item !== 'object') return false;
        const p = item as Partial<CustomExportPreset>;
        return (
          typeof p.id === 'string' &&
          typeof p.name === 'string' &&
          p.name.trim().length > 0 &&
          typeof p.width === 'number' &&
          typeof p.height === 'number' &&
          typeof p.fps === 'number' &&
          typeof p.format === 'string'
        );
      })
      .map((p) => ({
        ...p,
        width: roundToEven(p.width, 144),
        height: roundToEven(p.height, 144),
        fps: Math.max(10, Math.min(120, Math.round(p.fps))),
        videoBitrateKbps: Math.max(200, Math.round(p.videoBitrateKbps || 5000)),
        audioBitrateKbps: Math.max(64, Math.round(p.audioBitrateKbps || 192)),
        audioOnly: Boolean(p.audioOnly),
      }));
  } catch {
    return [];
  }
}

function persistCustomExportPresets(presets: CustomExportPreset[]): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.setItem(CUSTOM_PRESETS_STORAGE_KEY, JSON.stringify(presets));
  } catch {
    // ignore quota errors
  }
}

export function saveCustomExportPreset(
  draft: Omit<CustomExportPreset, 'id' | 'createdAt'>,
): CustomExportPreset[] {
  const name = draft.name.trim();
  if (!name) return loadCustomExportPresets();

  const existing = loadCustomExportPresets();
  const normalized: CustomExportPreset = {
    id: `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    name,
    width: roundToEven(draft.width, 144),
    height: roundToEven(draft.height, 144),
    fps: Math.max(10, Math.min(120, Math.round(draft.fps))),
    format: draft.format,
    videoBitrateKbps: Math.max(200, Math.round(draft.videoBitrateKbps)),
    audioBitrateKbps: Math.max(64, Math.round(draft.audioBitrateKbps)),
    audioOnly: Boolean(draft.audioOnly),
    targetSizeMb:
      draft.targetSizeMb && draft.targetSizeMb > 0 ? Math.round(draft.targetSizeMb) : undefined,
    createdAt: Date.now(),
  };

  // Replace preset with identical case-insensitive name, keeping newest at top
  const next = [
    normalized,
    ...existing.filter((p) => p.name.toLowerCase() !== name.toLowerCase()),
  ].slice(0, 30);
  persistCustomExportPresets(next);
  return next;
}

export function deleteCustomExportPreset(id: string): CustomExportPreset[] {
  const next = loadCustomExportPresets().filter((p) => p.id !== id);
  persistCustomExportPresets(next);
  return next;
}
