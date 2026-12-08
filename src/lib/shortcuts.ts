import type { ShortcutAction, ShortcutMap } from '../types/editor';

export type ShortcutCategory = 'playback' | 'editing' | 'timeline' | 'tools' | 'project';

export interface ShortcutMetaEntry {
  action: ShortcutAction;
  labelKey: string;
  category: ShortcutCategory;
}

export const DEFAULT_SHORTCUTS: ShortcutMap = {
  playPause: 'Space',
  split: 'S',
  deleteClip: 'Delete',
  rippleDelete: 'Shift+Delete',
  undo: 'Ctrl+Z',
  redo: 'Ctrl+Shift+Z',
  duplicate: 'Ctrl+D',
  stepBack: 'ArrowLeft',
  stepForward: 'ArrowRight',
  zoomIn: 'Ctrl+=',
  zoomOut: 'Ctrl+-',
  waveformZoomIn: 'Alt+ArrowUp',
  waveformZoomOut: 'Alt+ArrowDown',
  fitTimeline: 'Shift+Z',
  toggleSnap: 'N',
  addMarker: 'M',
  prevMarker: 'Alt+ArrowLeft',
  nextMarker: 'Alt+ArrowRight',
  toggleMute: 'Shift+M',
  toggleSolo: 'Shift+S',
  recordVoiceover: 'V',
  openExport: 'Ctrl+E',
  openAi: 'Ctrl+I',
  saveProject: 'Ctrl+S',
  setInPoint: 'I',
  setOutPoint: 'O',
  toggleDraw: 'D',
  selectAll: 'Ctrl+A',
  deselectAll: 'Escape',
  selectTrack: 'Ctrl+Alt+A',
  groupClips: 'Ctrl+G',
  ungroupClips: 'Ctrl+Shift+G',
};

export const SHORTCUT_META: Record<ShortcutAction, ShortcutMetaEntry> = {
  playPause: { action: 'playPause', labelKey: 'shortcuts.action.playPause', category: 'playback' },
  stepBack: { action: 'stepBack', labelKey: 'shortcuts.action.stepBack', category: 'playback' },
  stepForward: { action: 'stepForward', labelKey: 'shortcuts.action.stepForward', category: 'playback' },
  setInPoint: { action: 'setInPoint', labelKey: 'shortcuts.action.setInPoint', category: 'playback' },
  setOutPoint: { action: 'setOutPoint', labelKey: 'shortcuts.action.setOutPoint', category: 'playback' },

  split: { action: 'split', labelKey: 'shortcuts.action.split', category: 'editing' },
  deleteClip: { action: 'deleteClip', labelKey: 'shortcuts.action.deleteClip', category: 'editing' },
  rippleDelete: { action: 'rippleDelete', labelKey: 'shortcuts.action.rippleDelete', category: 'editing' },
  duplicate: { action: 'duplicate', labelKey: 'shortcuts.action.duplicate', category: 'editing' },
  selectAll: { action: 'selectAll', labelKey: 'shortcuts.action.selectAll', category: 'editing' },
  selectTrack: { action: 'selectTrack', labelKey: 'shortcuts.action.selectTrack', category: 'editing' },
  deselectAll: { action: 'deselectAll', labelKey: 'shortcuts.action.deselectAll', category: 'editing' },
  groupClips: { action: 'groupClips', labelKey: 'shortcuts.action.groupClips', category: 'editing' },
  ungroupClips: { action: 'ungroupClips', labelKey: 'shortcuts.action.ungroupClips', category: 'editing' },
  undo: { action: 'undo', labelKey: 'shortcuts.action.undo', category: 'editing' },
  redo: { action: 'redo', labelKey: 'shortcuts.action.redo', category: 'editing' },

  zoomIn: { action: 'zoomIn', labelKey: 'shortcuts.action.zoomIn', category: 'timeline' },
  zoomOut: { action: 'zoomOut', labelKey: 'shortcuts.action.zoomOut', category: 'timeline' },
  waveformZoomIn: { action: 'waveformZoomIn', labelKey: 'shortcuts.action.waveformZoomIn', category: 'timeline' },
  waveformZoomOut: { action: 'waveformZoomOut', labelKey: 'shortcuts.action.waveformZoomOut', category: 'timeline' },
  fitTimeline: { action: 'fitTimeline', labelKey: 'shortcuts.action.fitTimeline', category: 'timeline' },
  toggleSnap: { action: 'toggleSnap', labelKey: 'shortcuts.action.toggleSnap', category: 'timeline' },
  addMarker: { action: 'addMarker', labelKey: 'shortcuts.action.addMarker', category: 'timeline' },
  prevMarker: { action: 'prevMarker', labelKey: 'shortcuts.action.prevMarker', category: 'timeline' },
  nextMarker: { action: 'nextMarker', labelKey: 'shortcuts.action.nextMarker', category: 'timeline' },
  toggleMute: { action: 'toggleMute', labelKey: 'shortcuts.action.toggleMute', category: 'timeline' },
  toggleSolo: { action: 'toggleSolo', labelKey: 'shortcuts.action.toggleSolo', category: 'timeline' },

  recordVoiceover: { action: 'recordVoiceover', labelKey: 'shortcuts.action.recordVoiceover', category: 'tools' },
  toggleDraw: { action: 'toggleDraw', labelKey: 'shortcuts.action.toggleDraw', category: 'tools' },
  openAi: { action: 'openAi', labelKey: 'shortcuts.action.openAi', category: 'tools' },

  saveProject: { action: 'saveProject', labelKey: 'shortcuts.action.saveProject', category: 'project' },
  openExport: { action: 'openExport', labelKey: 'shortcuts.action.openExport', category: 'project' },
};

const MODIFIER_KEYS = new Set(['Control', 'Shift', 'Alt', 'Meta', 'OS', 'AltGraph']);

function normalizeKeyName(rawKey: string): string {
  if (rawKey === ' ' || rawKey === 'Spacebar') return 'Space';
  if (rawKey === 'Esc') return 'Escape';
  if (rawKey === 'Del') return 'Delete';
  if (rawKey === 'Left') return 'ArrowLeft';
  if (rawKey === 'Right') return 'ArrowRight';
  if (rawKey === 'Up') return 'ArrowUp';
  if (rawKey === 'Down') return 'ArrowDown';
  if (rawKey === '+') return '=';
  if (rawKey === '_') return '-';
  if (rawKey.length === 1) return rawKey.toUpperCase();
  return rawKey;
}

export function normalizeCombo(combo: string): string {
  if (!combo) return '';
  const parts = combo
    .split('+')
    .map((p) => p.trim())
    .filter(Boolean);
  let hasCtrl = false;
  let hasAlt = false;
  let hasShift = false;
  let mainKey = '';

  for (const part of parts) {
    const lc = part.toLowerCase();
    if (lc === 'ctrl' || lc === 'control' || lc === 'cmd' || lc === 'meta' || lc === 'mod') {
      hasCtrl = true;
    } else if (lc === 'alt' || lc === 'option') {
      hasAlt = true;
    } else if (lc === 'shift') {
      hasShift = true;
    } else {
      mainKey = normalizeKeyName(part);
    }
  }

  if (!mainKey) return '';
  const ordered: string[] = [];
  if (hasCtrl) ordered.push('Ctrl');
  if (hasAlt) ordered.push('Alt');
  if (hasShift) ordered.push('Shift');
  ordered.push(mainKey);
  return ordered.join('+');
}

export function eventToCombo(e: KeyboardEvent): string {
  if (MODIFIER_KEYS.has(e.key)) return '';
  const mainKey = normalizeKeyName(e.key);
  if (!mainKey) return '';

  const parts: string[] = [];
  if (e.ctrlKey || e.metaKey) parts.push('Ctrl');
  if (e.altKey) parts.push('Alt');
  if (e.shiftKey) parts.push('Shift');
  parts.push(mainKey);
  return parts.join('+');
}

/**
 * Converts a live KeyboardEvent into a human-friendly keycap combo string
 * suitable for the on-screen Keycap Builder (e.g. "Ctrl+Shift+S", "Espaço", "Alt+Tab", "↑").
 */
export function formatKeycapFromEvent(e: KeyboardEvent, lang: 'pt' | 'en' | 'es' = 'pt'): string {
  if (MODIFIER_KEYS.has(e.key)) return '';
  const parts: string[] = [];
  if (e.ctrlKey) parts.push('Ctrl');
  if (e.metaKey) parts.push(isMacPlatform() ? '⌘' : 'Win');
  if (e.altKey) parts.push('Alt');
  if (e.shiftKey) parts.push('Shift');

  let keyLabel = '';
  const raw = e.key;
  if (raw === ' ' || raw === 'Spacebar') {
    keyLabel = lang === 'en' ? 'Space' : lang === 'es' ? 'Espacio' : 'Espaço';
  } else if (raw === 'Escape' || raw === 'Esc') {
    keyLabel = 'Esc';
  } else if (raw === 'Enter') {
    keyLabel = 'Enter';
  } else if (raw === 'Tab') {
    keyLabel = 'Tab';
  } else if (raw === 'Backspace') {
    keyLabel = 'Backspace';
  } else if (raw === 'Delete' || raw === 'Del') {
    keyLabel = 'Del';
  } else if (raw === 'ArrowUp' || raw === 'Up') {
    keyLabel = '↑';
  } else if (raw === 'ArrowDown' || raw === 'Down') {
    keyLabel = '↓';
  } else if (raw === 'ArrowLeft' || raw === 'Left') {
    keyLabel = '←';
  } else if (raw === 'ArrowRight' || raw === 'Right') {
    keyLabel = '→';
  } else if (raw.length === 1) {
    keyLabel = raw.toUpperCase();
  } else {
    keyLabel = raw;
  }

  if (!keyLabel) return '';
  parts.push(keyLabel);
  return parts.join('+');
}

function isMacPlatform(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent);
}

export function formatShortcut(combo: string): string {
  const normalized = normalizeCombo(combo);
  if (!normalized) return '';
  const mac = isMacPlatform();
  return normalized
    .split('+')
    .map((part) => {
      switch (part) {
        case 'Ctrl':
          return mac ? '⌘' : 'Ctrl';
        case 'Alt':
          return mac ? '⌥' : 'Alt';
        case 'Shift':
          return mac ? '⇧' : 'Shift';
        case 'Space':
          return 'Space';
        case 'ArrowLeft':
          return '←';
        case 'ArrowRight':
          return '→';
        case 'ArrowUp':
          return '↑';
        case 'ArrowDown':
          return '↓';
        case 'Delete':
          return 'Del';
        case 'Backspace':
          return '⌫';
        default:
          return part;
      }
    })
    .join(mac ? ' ' : '+');
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!target || !(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  return target.isContentEditable;
}

export function matchShortcut(e: KeyboardEvent, map: ShortcutMap): ShortcutAction | null {
  const combo = eventToCombo(e);
  if (!combo) return null;

  const editable = isEditableTarget(e.target);
  const hasPrimaryModifier = e.ctrlKey || e.metaKey;

  // When typing in an input, only allow primary-modifier project/undo shortcuts.
  if (editable && !hasPrimaryModifier) {
    return null;
  }

  const actions = Object.keys(map) as ShortcutAction[];
  for (const action of actions) {
    if (normalizeCombo(map[action]) === combo) {
      return action;
    }
  }

  // Also treat Backspace as deleteClip when Delete is mapped and not editing text
  if (!editable && combo === 'Backspace' && normalizeCombo(map.deleteClip) === 'Delete') {
    return 'deleteClip';
  }
  // Common Windows/Linux redo alias Ctrl+Y
  if (combo === 'Ctrl+Y' && normalizeCombo(map.redo) === 'Ctrl+Shift+Z') {
    return 'redo';
  }
  // Standard editor alias Ctrl+Shift+A for deselect all
  if (!editable && combo === 'Ctrl+Shift+A') {
    return 'deselectAll';
  }

  return null;
}
