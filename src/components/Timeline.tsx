import { TimelineWaveform } from './TimelineWaveform';
import { formatShortcut } from '../lib/shortcuts';
import { performanceStart, recordPreviewPerformance } from '../lib/previewPerformance';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { snapEdge, snapMove, snapTargets } from '../lib/timelineSnap';
import {
  FINE_SCRUB_FACTOR, MAX_ZOOM, MIN_ZOOM, formatRulerLabel, formatRulerTime, frameAt, rulerStep, rulerSubdivisions, snapToFrame,
} from '../lib/frameGrid';
import type { GridDensity, RulerFormat } from '../lib/frameGrid';
import { ClipContextMenu, type ClipMenuState } from './ClipContextMenu';
import { TimelineContextMenu, type TimelineMenuState } from './TimelineContextMenu';
import { SplitHandle } from './SplitHandle';
import { announceSyncResult } from '../lib/syncFeedback';
import {
  Bookmark,
  CheckSquare,
  Copy,
  Eye,
  EyeOff,
  Film,
  FoldHorizontal,
  Group,
  Link2,
  Ungroup,
  Lock,
  Magnet,
  Maximize2,
  Mic,
  Music,
  AudioWaveform,
  Plus,
  Scissors,
  Subtitles,
  Trash2,
  Type,
  Unlock,
  Volume2,
  VolumeX,
  X,
  ZoomIn,
  ZoomOut,
  Grid3x3,
  ChevronsLeft,
  ChevronsRight,
} from 'lucide-react';
import { useEditorStore } from '../store/editorStore';
import { useUiStore, toast } from '../store/uiStore';
import { useT } from '../i18n';
import { defaultColorGrade, defaultMask } from '../lib/presets';
import type { TimelineClip, TrackKind } from '../types/editor';
import { moveTransitionPatch, type TransitionTarget } from '../lib/clipEffects';

const GROUP_COLORS = ['#f472b6', '#34d399', '#fbbf24', '#60a5fa', '#c084fc', '#fb923c', '#22d3ee'];
function groupColor(id: string): string {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0;
  return GROUP_COLORS[Math.abs(h) % GROUP_COLORS.length];
}

function trackPointerDrag(pointerId: number, apply: (event: PointerEvent) => void, onEnd?: () => void) {
  let frame = 0;
  let pending: PointerEvent | undefined;
  const flush = () => {
    frame = 0;
    const event = pending;
    pending = undefined;
    if (event) {
      const start = performanceStart();
      apply(event);
      recordPreviewPerformance('timeline-edit', start);
    }
  };
  const onMove = (event: PointerEvent) => {
    if (event.pointerId !== pointerId) return;
    pending = event;
    if (!frame) frame = requestAnimationFrame(flush);
  };
  const stop = () => {
    if (frame) cancelAnimationFrame(frame);
    pending = undefined;
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onFinish);
    window.removeEventListener('pointercancel', onFinish);
    window.removeEventListener('blur', stop);
    onEnd?.();
  };
  const onFinish = (event: PointerEvent) => {
    if (event.pointerId !== pointerId) return;
    if (frame) cancelAnimationFrame(frame);
    if (event.type === 'pointerup' && pending) pending = event;
    flush();
    stop();
  };
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onFinish);
  window.addEventListener('pointercancel', onFinish);
  window.addEventListener('blur', stop);
  return stop;
}

const VIEW_KEY = 'gcp-timeline-view-v1';

/** Ruler format and grid density, remembered between sessions. */
function useTimelineView() {
  const [view, setView] = useState<{ format: RulerFormat; grid: GridDensity }>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(VIEW_KEY) || '{}');
      return {
        format: ['timecode', 'smpte', 'seconds', 'frames'].includes(saved.format) ? saved.format : 'timecode',
        grid: ['off', 'normal', 'fine', 'frames'].includes(saved.grid) ? saved.grid : 'normal',
      };
    } catch {
      return { format: 'timecode', grid: 'normal' };
    }
  });
  const update = (patch: Partial<typeof view>) => setView((current) => {
    const next = { ...current, ...patch };
    try { localStorage.setItem(VIEW_KEY, JSON.stringify(next)); } catch { /* private mode */ }
    return next;
  });
  return [view, update] as const;
}

const MARKER_COLORS = ['#f59e0b', '#ef4444', '#ec4899', '#a855f7', '#3b82f6', '#22d3ee', '#10b981', '#84cc16', '#ffffff'];

/** Popover to rename and recolor a marker (double click or right click › Edit). */
const MarkerEditor: React.FC<{ markerId: string; x: number; y: number; onClose: () => void }> = ({
  markerId, x, y, onClose,
}) => {
  const { t } = useT();
  const marker = useEditorStore((s) => s.project.markers.find((m) => m.id === markerId));
  const updateMarker = useEditorStore((s) => s.updateMarker);
  const removeMarker = useEditorStore((s) => s.removeMarker);
  const [label, setLabel] = useState(marker?.label ?? '');
  const inputRef = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
    const onDown = (e: PointerEvent) => {
      if (!(e.target instanceof Element) || !e.target.closest('.marker-editor')) onClose();
    };
    window.addEventListener('pointerdown', onDown, true);
    return () => window.removeEventListener('pointerdown', onDown, true);
  }, [onClose]);
  if (!marker) return null;
  const commit = () => {
    updateMarker(marker.id, { label });
    onClose();
  };
  return (
    <div
      className="marker-editor"
      style={{ left: Math.min(x, window.innerWidth - 250), top: Math.max(8, y - 130) }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') commit();
        if (e.key === 'Escape') onClose();
      }}
    >
      <input
        ref={inputRef}
        value={label}
        maxLength={60}
        aria-label={t('marker.name')}
        placeholder={t('marker.name')}
        onChange={(e) => setLabel(e.target.value)}
      />
      <div className="marker-editor-colors" role="radiogroup" aria-label={t('marker.color')}>
        {MARKER_COLORS.map((color) => (
          <button
            key={color}
            type="button"
            role="radio"
            aria-checked={marker.color === color}
            className={marker.color === color ? 'active' : ''}
            style={{ background: color }}
            title={color}
            onClick={() => updateMarker(marker.id, { color })}
          />
        ))}
        <input
          type="color"
          value={marker.color}
          aria-label={t('marker.color')}
          onChange={(e) => updateMarker(marker.id, { color: e.target.value })}
        />
      </div>
      <div className="marker-editor-actions">
        <button type="button" className="btn sm danger" onClick={() => { removeMarker(marker.id); onClose(); }}>
          {t('marker.remove')}
        </button>
        <button type="button" className="btn sm primary" onClick={commit}>{t('marker.done')}</button>
      </div>
    </div>
  );
};

export const Timeline: React.FC = () => {
  const { t, lang } = useT();
  const project = useEditorStore((s) => s.project);
  const workspaceMode = useEditorStore((s) => s.settings.mode);
  const zoom = useEditorStore((s) => s.zoomPxPerSec);
  const snapEnabled = useEditorStore((s) => s.snapEnabled);
  const magneticGaps = useEditorStore((s) => s.magneticGaps);
  const selectedClipId = useEditorStore((s) => s.selectedClipId);
  const selectedClipIds = useEditorStore((s) => s.selectedClipIds);
  const selectedTrackId = useEditorStore((s) => s.selectedTrackId);
  const selectedTrackIds = useEditorStore((s) => s.selectedTrackIds);
  const toggleClipSelection = useEditorStore((s) => s.toggleClipSelection);
  const selectAllClips = useEditorStore((s) => s.selectAllClips);
  const deselectAllClips = useEditorStore((s) => s.deselectAllClips);
  const selectTrackClips = useEditorStore((s) => s.selectTrackClips);
  const selectClipRange = useEditorStore((s) => s.selectClipRange);
  const groupClips = useEditorStore((s) => s.groupClips);
  const ungroupClips = useEditorStore((s) => s.ungroupClips);
  const [menu, setMenu] = useState<ClipMenuState | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);
  const [timelineMenu, setTimelineMenu] = useState<TimelineMenuState | null>(null);
  const closeTimelineMenu = useCallback(() => setTimelineMenu(null), []);
  const [renamingTrackId, setRenamingTrackId] = useState<string | null>(null);
  const setPlayhead = useEditorStore((s) => s.setPlayhead);
  const renameTrack = useEditorStore((s) => s.renameTrack);
  const setZoom = useEditorStore((s) => s.setZoom);
  const toggleSnap = useEditorStore((s) => s.toggleSnap);
  const toggleMagneticGaps = useEditorStore((s) => s.toggleMagneticGaps);
  const closeTrackGaps = useEditorStore((s) => s.closeTrackGaps);
  const selectClip = useEditorStore((s) => s.selectClip);
  const splitAtPlayhead = useEditorStore((s) => s.splitAtPlayhead);
  const deleteClip = useEditorStore((s) => s.deleteClip);
  const rippleDeleteClip = useEditorStore((s) => s.rippleDeleteClip);
  const duplicateClip = useEditorStore((s) => s.duplicateClip);
  const moveClip = useEditorStore((s) => s.moveClip);
  const trimClipLeft = useEditorStore((s) => s.trimClipLeft);
  const trimClipRight = useEditorStore((s) => s.trimClipRight);
  const updateClipTransition = useEditorStore((s) => s.updateClipTransition);
  const updateClip = useEditorStore((s) => s.updateClip);
  const updateClipVfx = useEditorStore((s) => s.updateClipVfx);
  const updateClipColor = useEditorStore((s) => s.updateClipColor);
  const updateClipMask = useEditorStore((s) => s.updateClipMask);
  const pushHistory = useEditorStore((s) => s.pushHistory);
  const addTrack = useEditorStore((s) => s.addTrack);
  const toggleTrackMute = useEditorStore((s) => s.toggleTrackMute);
  const toggleTrackSolo = useEditorStore((s) => s.toggleTrackSolo);
  const toggleTrackLock = useEditorStore((s) => s.toggleTrackLock);
  const toggleTrackHidden = useEditorStore((s) => s.toggleTrackHidden);
  const addMarker = useEditorStore((s) => s.addMarker);
  const removeMarker = useEditorStore((s) => s.removeMarker);
  const getTotalDuration = useEditorStore((s) => s.getTotalDuration);

  const openModal = useUiStore((s) => s.openModal);
  const isMobile = useUiStore((s) => s.isMobile);
  const layout = useUiStore((s) => s.layout);
  const updateLayout = useUiStore((s) => s.updateLayout);
  const resetLayoutKey = useUiStore((s) => s.resetLayoutKey);
  const externalDropZone = useUiStore((s) => s.externalDropZone);

  const [syncing, setSyncing] = useState(false);
  const runAudioSync = async () => {
    setSyncing(true);
    try {
      announceSyncResult(await useEditorStore.getState().syncClipsByAudio(), t);
    } finally {
      setSyncing(false);
    }
  };
  const scrubFrame = useRef<number | null>(null);
  const scrubX = useRef(0);
  const scrubFine = useRef(false);
  /** Where precision (Shift) dragging started: pointer x and the needle time at that moment. */
  const scrubOrigin = useRef<number | null>(null);
  const resumeAfterScrub = useRef(false);
  const scrubAnchor = useRef<{ clientX: number; time: number } | null>(null);
  const [scrubbing, setScrubbing] = useState(false);
  const fps = project.fps || 30;
  const trackHeadersRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [view, setView] = useState({ left: 0, width: 1600 });
  const clipsByTrack = useMemo(() => {
    const groups = new Map<string, TimelineClip[]>();
    for (const clip of project.clips) {
      const group = groups.get(clip.trackId);
      if (group) group.push(clip);
      else groups.set(clip.trackId, [clip]);
    }
    return groups;
  }, [project.clips]);
  const assetsById = useMemo(() => new Map(project.assets.map((asset) => [asset.id, asset])), [project.assets]);
  const waveZoom = useUiStore((s) => s.waveformZoom);
  const setWaveZoom = useUiStore((s) => s.setWaveformZoom);
  const waveShortcutIn = useEditorStore((s) => s.settings.shortcuts.waveformZoomIn);
  const waveShortcutOut = useEditorStore((s) => s.settings.shortcuts.waveformZoomOut);
  const waveformControls = (
    <label className="timeline-waveform-zoom" title={`${t('timeline.waveformZoom')} · ${formatShortcut(waveShortcutIn)} / ${formatShortcut(waveShortcutOut)}`}>
      <AudioWaveform size={15} aria-hidden="true" />
      <input type="range" min={-2} max={3} step={0.25} value={waveZoom}
        aria-label={t('timeline.waveformZoom')} aria-valuetext={`${Math.round(2 ** waveZoom * 100)}%`}
        onChange={(e) => setWaveZoom(Number(e.currentTarget.value))} />
      <output>{Math.round(2 ** waveZoom * 100)}%</output>
    </label>
  );
  const selectedAsset = selectedClipId ? project.clips.find((clip) => clip.id === selectedClipId)?.assetId : undefined;
  const waveformFfmpeg = useEditorStore((s) => s.hardwareDetected.ffmpegAvailable);
  const selectedSource = selectedAsset ? assetsById.get(selectedAsset)?.src : undefined;
  useEffect(() => {
    if (selectedAsset && selectedSource) void useEditorStore.getState().ensureWaveform(selectedAsset);
  }, [selectedAsset, selectedSource, waveformFfmpeg]);
  const viewFrame = useRef<number | null>(null);
  const updateView = () => {
    if (viewFrame.current !== null) return;
    viewFrame.current = requestAnimationFrame(() => {
      viewFrame.current = null;
      const el = scrollRef.current;
      if (!el) return;
      setView((prev) =>
        prev.left === el.scrollLeft && prev.width === el.clientWidth
          ? prev
          : { left: el.scrollLeft, width: el.clientWidth || 1600 });
    });
  };
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    updateView();
    const observer = new ResizeObserver(updateView);
    observer.observe(el);
    return () => {
      observer.disconnect();
      if (viewFrame.current !== null) cancelAnimationFrame(viewFrame.current);
      viewFrame.current = null;
    };
  }, []);
  /** Time of the edge the dragged clip is aligned to (vertical guide across all tracks). */
  const [snapGuide, setSnapGuide] = useState<number | null>(null);
  const [timelineView, setTimelineView] = useTimelineView();
  const [editingMarker, setEditingMarker] = useState<{ id: string; x: number; y: number } | null>(null);
  const closeMarkerEditor = useCallback(() => setEditingMarker(null), []);
  const goToMarker = useEditorStore((s) => s.goToMarker);
  const needleRef = useRef<HTMLDivElement | null>(null);
  const needleLabelRef = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const needle = needleRef.current;
    if (!needle) return;
    let visualTime = useEditorStore.getState().playhead;
    let animation = 0;
    let lastLabelFrame = -1;
    const drawPosition = (time: number) => {
      visualTime = time;
      needle.style.transform = `translateX(${time * zoom}px)`;
    };
    const drawLabel = (time: number) => {
      const frame = frameAt(time, fps);
      if (frame === lastLabelFrame || !needleLabelRef.current) return;
      lastLabelFrame = frame;
      needleLabelRef.current.textContent = `${formatRulerLabel(frame / fps, fps, 0)} · ${frame}`;
    };
    drawPosition(visualTime);
    drawLabel(visualTime);
    const unsubscribe = useEditorStore.subscribe((state, previous) => {
      if (state.playhead === previous.playhead && state.playing === previous.playing) return;
      cancelAnimationFrame(animation);
      const target = state.playhead;
      drawLabel(target);
      const delta = target - previous.playhead;
      // Interpolate at display refresh rate between playback samples. Scrubbing and
      // stepping remain exact, and the needle never moves ahead of the preview clock.
      if (!state.playing || !previous.playing || delta <= 0 || delta > 1.5 / fps) {
        drawPosition(target);
        return;
      }
      const start = visualTime;
      const since = performance.now();
      const duration = Math.min(1000 / fps, delta * 1000);
      const interpolate = (now: number) => {
        const progress = Math.min(1, Math.max(0, (now - since) / duration));
        drawPosition(start + (target - start) * progress);
        if (progress < 1) animation = requestAnimationFrame(interpolate);
      };
      animation = requestAnimationFrame(interpolate);
    });
    return () => {
      unsubscribe();
      cancelAnimationFrame(animation);
    };
  }, [zoom, fps]);

  const headerListRef = useRef<HTMLDivElement | null>(null);

  const totalDuration = Math.max(20, getTotalDuration() + 8);
  const canvasWidth = Math.max(820, Math.ceil(totalDuration * zoom));

  // Mouse shortcuts: Ctrl + wheel zooms around the pointer, Alt (or Shift) + wheel pans sideways.
  const zoomAnchor = useRef<{ time: number; offset: number } | null>(null);
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onWheel = (ev: WheelEvent) => {
      const raw = Math.abs(ev.deltaY) >= Math.abs(ev.deltaX) ? ev.deltaY : ev.deltaX;
      if (!raw) return;
      const delta = ev.deltaMode === 1 ? raw * 32 : ev.deltaMode === 2 ? raw * el.clientWidth : raw;
      if (ev.ctrlKey || ev.metaKey) {
        ev.preventDefault();
        const current = useEditorStore.getState().zoomPxPerSec;
        const next = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, current * Math.exp(-delta * 0.0022)));
        if (Math.abs(next - current) < 0.01) return;
        const offset = ev.clientX - el.getBoundingClientRect().left;
        zoomAnchor.current = { time: (el.scrollLeft + offset) / current, offset };
        setZoom(next);
      } else if (ev.altKey || ev.shiftKey) {
        ev.preventDefault();
        el.scrollLeft += delta;
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [setZoom]);
  useLayoutEffect(() => {
    const anchor = zoomAnchor.current;
    const el = scrollRef.current;
    if (!anchor || !el) return;
    zoomAnchor.current = null;
    el.scrollLeft = Math.max(0, anchor.time * zoom - anchor.offset);
  }, [zoom]);
  // The visible stretch of the ruler changes with the zoom even when no scroll event follows.
  useEffect(() => updateView(), [zoom]);

  /**
   * The visible stretch follows the needle. While playing it turns the page when the needle gets
   * near the right edge (keeping a margin of context behind it); a jump outside the view (keys,
   * buttons, markers) brings it back with the same margin. Never while the needle is dragged.
   */
  const followRef = useRef({ zoom, scrubbing });
  followRef.current = { zoom, scrubbing };
  useEffect(() => {
    const follow = (time: number, playing: boolean) => {
      const el = scrollRef.current;
      const { zoom: pxPerSec, scrubbing: dragging } = followRef.current;
      if (!el || dragging || !(el.clientWidth > 0)) return;
      const width = el.clientWidth;
      const margin = Math.max(48, Math.min(width * 0.15, 240));
      const x = time * pxPerSec;
      const left = el.scrollLeft;
      const right = left + width;
      if (playing ? x > right - margin || x < left : x > right - margin / 2 || x < left + margin / 2) {
        el.scrollLeft = Math.max(0, x - margin);
      }
    };
    return useEditorStore.subscribe((state, prev) => {
      if (state.playhead === prev.playhead && state.playing === prev.playing) return;
      follow(state.playhead, state.playing);
    });
  }, []);

  /**
   * Moves the needle to the frame under the pointer. With `fine` (Shift held) the pointer
   * travel is divided by FINE_SCRUB_FACTOR from where the precision drag started.
   */
  const fitToView = () => {
    const w = scrollRef.current?.clientWidth ?? 800;
    setZoom(Math.max(22, Math.min(180, (w - 40) / Math.max(8, getTotalDuration()))));
    if (scrollRef.current) scrollRef.current.scrollLeft = 0;
  };

  /** Timeline time under a pointer x (not snapped). */
  const timeAtClientX = (clientX: number) => {
    const el = scrollRef.current;
    if (!el) return 0;
    return Math.max(0, (clientX - el.getBoundingClientRect().left + el.scrollLeft) / zoom);
  };

  const scrubFromClientX = (clientX: number, fine = false) => {
    const el = scrollRef.current;
    if (!el) return;
    const x = clientX - (scrubOrigin.current ?? el.getBoundingClientRect().left) + el.scrollLeft;
    let time = Math.max(0, x / zoom);
    if (fine) {
      if (!scrubAnchor.current) {
        scrubAnchor.current = { clientX, time: useEditorStore.getState().playhead };
      }
      const anchor = scrubAnchor.current;
      time = Math.max(0, anchor.time + (clientX - anchor.clientX) / zoom / FINE_SCRUB_FACTOR);
    } else {
      scrubAnchor.current = null;
    }
    const snapped = snapToFrame(time, fps);
    if (snapped !== useEditorStore.getState().playhead) setPlayhead(snapped);
  };

  const cleanupScrubListenersRef = useRef<(() => void) | null>(null);

  const cancelScrubFrame = (resume = false) => {
    if (scrubFrame.current !== null) cancelAnimationFrame(scrubFrame.current);
    scrubFrame.current = null;
    scrubAnchor.current = null;
    scrubOrigin.current = null;
    setScrubbing(false);
    if (resume && resumeAfterScrub.current) {
      const editor = useEditorStore.getState();
      if (editor.playhead < editor.getTotalDuration()) editor.setPlaying(true);
    }
    resumeAfterScrub.current = false;
  };

  const handleRulerPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !e.isPrimary) return;
    e.preventDefault();
    e.stopPropagation();
    cleanupScrubListenersRef.current?.();
    const editor = useEditorStore.getState();
    scrubOrigin.current = scrollRef.current?.getBoundingClientRect().left ?? null;
    resumeAfterScrub.current = editor.playing;
    if (editor.playing) editor.setPlaying(false);
    scrubAnchor.current = null;
    scrubFine.current = e.shiftKey;
    setScrubbing(true);
    // Shift-click on the needle head starts a precision drag from the current position.
    if (!e.shiftKey) scrubFromClientX(e.clientX);
    else scrubAnchor.current = { clientX: e.clientX, time: editor.playhead };

    const onMove = (event: PointerEvent) => {
      scrubX.current = event.clientX;
      scrubFine.current = event.shiftKey;
      if (scrubFrame.current !== null) return;
      scrubFrame.current = requestAnimationFrame(() => {
        scrubFrame.current = null;
        scrubFromClientX(scrubX.current, scrubFine.current);
      });
    };

    const detach = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      cleanupScrubListenersRef.current = null;
    };

    const onUp = (event: PointerEvent) => {
      detach();
      if (scrubFrame.current !== null) cancelAnimationFrame(scrubFrame.current);
      scrubFrame.current = null;
      scrubFromClientX(event.clientX, event.shiftKey);
      cancelScrubFrame(true);
    };

    const onCancel = () => {
      detach();
      cancelScrubFrame(true);
    };

    cleanupScrubListenersRef.current = detach;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
  };

  useLayoutEffect(() => () => {
    cleanupScrubListenersRef.current?.();
    cancelScrubFrame();
  }, []);

  const scrubHandlers = {
    onPointerDown: handleRulerPointerDown,
  };

  const openClipMenu = (clip: TimelineClip, x: number, y: number) => {
    selectClip(clip.id);
    setTimelineMenu(null);
    setMenu({ clipId: clip.id, x, y });
    try {
      navigator.vibrate?.(12);
    } catch {
      /* no haptics */
    }
  };

  const startClipDrag = (e: React.PointerEvent, clip: TimelineClip) => {
    e.stopPropagation();
    if (e.button === 2) return; // right button: handled by onContextMenu
    // Ctrl/Cmd + click toggles individual clips in multi-selection; Shift + click selects range.
    if (e.ctrlKey || e.metaKey) {
      toggleClipSelection(clip.id);
      return;
    }
    if (e.shiftKey) {
      selectClipRange(clip.id);
      return;
    }
    selectClip(clip.id);
    const track = project.tracks.find((tr) => tr.id === clip.trackId);
    const startX = e.clientX;
    const startY = e.clientY;
    const origStart = clip.start;
    let moved = false;
    let cancelled = false;
    // Edges of every other clip, the needle, markers and In/Out: computed once per drag.
    const dragState = useEditorStore.getState();
    const linked = new Set(dragState.linkedClipIds(clip.id));
    const targets = snapTargets(dragState.project, dragState.playhead, linked);
    // Touch: press and hold opens the quick-actions menu.
    const longPress =
      e.pointerType !== 'mouse'
        ? window.setTimeout(() => {
            if (moved) return;
            cancelled = true;
            cleanup();
            openClipMenu(clip, startX, startY);
          }, 480)
        : 0;
    const applyMove = (ev: PointerEvent) => {
      if (cancelled || track?.locked) return;
      const dist = Math.abs(ev.clientX - startX) + Math.abs(ev.clientY - startY);
      if (!moved) {
        if (dist < 6) return;
        moved = true;
        window.clearTimeout(longPress);
        pushHistory();
      }
      const dx = (ev.clientX - startX) / zoom;
      // Dragging up or down drops the clip on another compatible track (V1, V2, V3…).
      let targetTrack: string | undefined;
      if (Math.abs(ev.clientY - startY) > 14) {
        const lane = document
          .elementsFromPoint(ev.clientX, ev.clientY)
          .find((node) => node.classList.contains('track-lane'));
        const laneId = lane?.getAttribute('data-track-id');
        const state = useEditorStore.getState();
        const currentTrack = state.project.clips.find((c) => c.id === clip.id)?.trackId;
        if (laneId && laneId !== currentTrack && state.compatibleTracks(clip.id).some((tr) => tr.id === laneId)) {
          targetTrack = laneId;
        }
      }
      const raw = Math.max(0, origStart + dx);
      if (useEditorStore.getState().snapEnabled && !ev.altKey) {
        const snap = snapMove(raw, clip.duration, targets, zoom, fps);
        setSnapGuide(snap.guide);
        moveClip(clip.id, snap.time, targetTrack, true);
      } else {
        setSnapGuide(null);
        moveClip(clip.id, raw, targetTrack, true);
      }
    };
    const stopTracking = trackPointerDrag(e.pointerId, applyMove, () => {
      window.clearTimeout(longPress);
      setSnapGuide(null);
    });
    const cleanup = () => stopTracking();
  };

  const startTrim = (e: React.PointerEvent, clip: TimelineClip, edge: 'left' | 'right') => {
    e.stopPropagation();
    selectClip(clip.id);
    const track = project.tracks.find((tr) => tr.id === clip.trackId);
    if (track?.locked) return;
    pushHistory();
    const startX = e.clientX;
    const origStart = clip.start;
    const origEnd = clip.start + clip.duration;
    const trimState = useEditorStore.getState();
    const targets = snapTargets(trimState.project, trimState.playhead, new Set([clip.id]));
    trackPointerDrag(e.pointerId, (ev) => {
      const dt = (ev.clientX - startX) / zoom;
      const raw = (edge === 'left' ? origStart : origEnd) + dt;
      const snap = useEditorStore.getState().snapEnabled && !ev.altKey
        ? snapEdge(raw, targets, zoom, fps)
        : { time: raw, guide: null };
      setSnapGuide(snap.guide);
      if (edge === 'left') {
        trimClipLeft(clip.id, snap.time);
      } else {
        trimClipRight(clip.id, snap.time);
      }
    }, () => setSnapGuide(null));
  };

  /** Drag the inner edge of a Transition In/Out pill to prolong or shorten it right on the cut border. */
  const startTransitionResize = (
    e: React.PointerEvent,
    clip: TimelineClip,
    edge: 'in' | 'out',
  ) => {
    e.stopPropagation();
    e.preventDefault();
    selectClip(clip.id);
    const track = project.tracks.find((tr) => tr.id === clip.trackId);
    if (track?.locked) return;
    pushHistory();
    const startX = e.clientX;
    const origDur = edge === 'in' ? clip.transitionIn.duration : clip.transitionOut.duration;
    const maxDur = Math.max(0.2, Math.min(5, clip.duration * 0.85));
    trackPointerDrag(e.pointerId, (ev) => {
      const dt = (ev.clientX - startX) / zoom;
      const raw = edge === 'in' ? origDur + dt : origDur - dt;
      const next = Number(Math.max(0.1, Math.min(maxDur, raw)).toFixed(2));
      updateClipTransition(clip.id, edge, { duration: next });
    });
  };

  /** Moves a transition to the other edge of the clip (swapping), or mirrors it on both edges. */
  const moveTransition = (clip: TimelineClip, from: 'in' | 'out', to: TransitionTarget) => {
    const track = project.tracks.find((tr) => tr.id === clip.trackId);
    if (track?.locked) return;
    const patch = moveTransitionPatch(clip, from, to);
    if (Object.keys(patch).length === 0) return;
    updateClip(clip.id, patch);
    toast(
      to === 'both' ? t('tl.transitionBoth') : to === 'in' ? t('tl.transitionMovedIn') : t('tl.transitionMovedOut'),
      'ok',
    );
  };

  /** Drag a transition pill across the clip: dropping it on the other half moves it to that edge. */
  const startTransitionDrag = (e: React.PointerEvent<HTMLDivElement>, clip: TimelineClip, edge: 'in' | 'out') => {
    e.stopPropagation();
    if (e.button !== 0) return;
    const pill = e.currentTarget;
    const clipEl = pill.closest('.tl-clip') as HTMLElement | null;
    if (!clipEl) return;
    selectClip(clip.id);
    const rect = clipEl.getBoundingClientRect();
    const startX = e.clientX;
    let lastX = startX;
    let moved = false;
    const otherHalf = (x: number) => (edge === 'in' ? x > rect.left + rect.width / 2 : x < rect.left + rect.width / 2);
    trackPointerDrag(
      e.pointerId,
      (ev) => {
        lastX = ev.clientX;
        const dx = lastX - startX;
        if (Math.abs(dx) > 6) moved = true;
        if (!moved) return;
        pill.style.transform = `translateX(${dx}px)`;
        pill.classList.add('dragging');
        pill.classList.toggle('drop-other', otherHalf(lastX));
      },
      () => {
        pill.style.transform = '';
        pill.classList.remove('dragging', 'drop-other');
        if (moved && otherHalf(lastX)) moveTransition(clip, edge, edge === 'in' ? 'out' : 'in');
      },
    );
  };

  // Ruler labels adapt down to single frames; only the visible stretch is rendered.
  const stepSec = rulerStep(zoom, fps);
  const ticks: number[] = [];
  {
    const from = Math.max(0, Math.floor((view.left - view.width) / zoom / stepSec));
    const to = Math.ceil(Math.min(totalDuration, (view.left + view.width * 2) / zoom) / stepSec);
    for (let i = from; i <= to; i++) ticks.push(Math.round(i * stepSec * 1e6) / 1e6);
  }
  const framePx = zoom / fps;
  const subdivisions = rulerSubdivisions(stepSec, zoom, fps);
  const majorPx = stepSec * zoom;
  const minorPx = majorPx / subdivisions;
  // Grid across the tracks: label lines, their subdivisions, or every frame when wide enough.
  const gridLayers: string[] = [];
  const gridSizes: string[] = [];
  if (timelineView.grid !== 'off') {
    gridLayers.push('linear-gradient(to right, var(--timeline-grid-major) 1px, transparent 1px)');
    gridSizes.push(`${majorPx}px 100%`);
    if (timelineView.grid === 'fine' && subdivisions > 1) {
      gridLayers.push('linear-gradient(to right, var(--timeline-grid-minor) 1px, transparent 1px)');
      gridSizes.push(`${minorPx}px 100%`);
    }
    if (timelineView.grid === 'frames' && framePx >= 4) {
      gridLayers.push('linear-gradient(to right, var(--timeline-grid-minor) 1px, transparent 1px)');
      gridSizes.push(`${framePx}px 100%`);
    } else if (timelineView.grid === 'frames' && subdivisions > 1) {
      gridLayers.push('linear-gradient(to right, var(--timeline-grid-minor) 1px, transparent 1px)');
      gridSizes.push(`${minorPx}px 100%`);
    }
  }
  const rulerMinorPx = framePx >= 6 && timelineView.grid === 'frames' ? framePx : minorPx;

  const viewControls = (
    <label className="timeline-view-select" title={t('timeline.viewTitle')}>
      <Grid3x3 size={13} aria-hidden="true" />
      <select
        value={timelineView.grid}
        onChange={(e) => setTimelineView({ grid: e.target.value as GridDensity })}
        aria-label={t('timeline.grid')}
      >
        <option value="off">{t('timeline.gridOff')}</option>
        <option value="normal">{t('timeline.gridNormal')}</option>
        <option value="fine">{t('timeline.gridFine')}</option>
        <option value="frames">{t('timeline.gridFrames')}</option>
      </select>
      <select
        value={timelineView.format}
        onChange={(e) => setTimelineView({ format: e.target.value as RulerFormat })}
        aria-label={t('timeline.rulerFormat')}
      >
        <option value="timecode">mm:ss:ff</option>
        <option value="smpte">hh:mm:ss:ff</option>
        <option value="seconds">{t('timeline.formatSeconds')}</option>
        <option value="frames">{t('timeline.formatFrames')}</option>
      </select>
    </label>
  );

  const trackIcon = (kind: TrackKind) => {
    if (kind === 'video') return <Film size={12} color="#38bdf8" />;
    if (kind === 'overlay') return <Type size={12} color="#a855f7" />;
    if (kind === 'subtitle') return <Subtitles size={12} color="#ec4899" />;
    if (kind === 'voiceover') return <Mic size={12} color="#f97316" />;
    return <Music size={12} color="#10b981" />;
  };

  const selectionCount = selectedClipIds.length > 0 ? selectedClipIds.length : selectedClipId ? 1 : 0;

  const zoomButtons = (
    <>
      <button
        className="icon-btn timeline-zoom-btn"
        onClick={() => setZoom(zoom / 1.28)}
        aria-label={t('timeline.zoomOut')}
        title={t('timeline.zoomOut')}
      >
        <ZoomOut size={16} />
      </button>
      {!isMobile && (
        <input
          type="range"
          min={Math.log(MIN_ZOOM)}
          max={Math.log(MAX_ZOOM)}
          step={0.01}
          value={Math.log(zoom)}
          onChange={(e) => setZoom(Math.exp(Number(e.target.value)))}
          style={{ width: 82 }}
          aria-label="Zoom"
        />
      )}
      <button
        className="icon-btn timeline-zoom-btn"
        onClick={() => setZoom(zoom * 1.28)}
        aria-label={t('timeline.zoomIn')}
        title={t('timeline.zoomIn')}
      >
        <ZoomIn size={16} />
      </button>
    </>
  );

  return (
    <section
      className={`timeline-dock ${externalDropZone === 'timeline' ? 'drop-active' : ''}`}
      data-timeline-drop="true"
    >
      <div className="timeline-toolbar-row">
        <div className="timeline-toolbar">
          <div className="timeline-tools-group">
            <button
              className="tl-tool-btn"
              onClick={() => {
                const ok = splitAtPlayhead();
                toast(ok ? t('toast.clipSplit') : t('toast.placePlayheadOverClip'), ok ? 'ok' : 'warn');
              }}
              title={`${t('timeline.split')} (S)`}
            >
              <Scissors size={13} color="var(--gold)" /> {t('timeline.split')}
            </button>

            <button
              className="tl-tool-btn"
              disabled={!selectedClipId && selectedClipIds.length === 0}
              onClick={() => duplicateClip()}
              title={t('timeline.duplicate')}
            >
              <Copy size={13} />
            </button>

            <button
              className="tl-tool-btn"
              disabled={!selectedClipId && selectedClipIds.length === 0}
              onClick={() => deleteClip()}
              title={t('timeline.delete')}
            >
              <Trash2 size={13} />
            </button>

            <button
              className={`tl-tool-btn hide-sm ${selectedClipIds.length > 1 ? 'active' : ''}`}
              disabled={project.clips.length === 0}
              onClick={() => {
                const n = selectAllClips();
                if (n > 0) {
                  toast(
                    lang === 'en'
                      ? `${n} clip(s) selected across all tracks.`
                      : lang === 'es'
                        ? `${n} clip(s) seleccionados en todas las pistas.`
                        : `${n} clipe(s) selecionado(s) em todas as trilhas.`,
                    'info',
                  );
                }
              }}
              title={
                lang === 'en'
                  ? 'Select all tracks & clips (Ctrl+A)'
                  : lang === 'es'
                    ? 'Seleccionar todas las pistas y clips (Ctrl+A)'
                    : 'Selecionar todas as trilhas e clipes (Ctrl+A)'
              }
            >
              <CheckSquare size={13} />
              <span>{selectionCount > 1 ? `${selectionCount}` : 'Ctrl+A'}</span>
            </button>

            {selectedClipIds.length >= 2 && (
              <>
                <button
                  className="tl-tool-btn active"
                  onClick={() => {
                    if (groupClips()) toast(t('ctx.grouped'), 'ok');
                  }}
                  title={t('ctx.groupN', { n: selectedClipIds.length })}
                >
                  <Group size={13} /> {t('ctx.group')} ({selectedClipIds.length})
                </button>
                <button
                  className="tl-tool-btn"
                  onClick={() => deselectAllClips()}
                  title="Limpar seleção (Esc)"
                >
                  <X size={12} />
                </button>
              </>
            )}
            {selectedClipId && project.clips.find((c) => c.id === selectedClipId)?.groupId && (
              <button
                className="tl-tool-btn"
                onClick={() => {
                  if (ungroupClips()) toast(t('ctx.ungrouped'), 'ok');
                }}
                title={t('ctx.ungroup')}
              >
                <Ungroup size={13} />
              </button>
            )}

            {workspaceMode === 'pro' && (
              <>
                <button
                  className="tl-tool-btn hide-sm"
                  disabled={!selectedClipId && selectedClipIds.length === 0}
                  onClick={() => rippleDeleteClip()}
                  title={t('timeline.rippleDelete')}
                >
                  <FoldHorizontal size={13} /> {t('timeline.ripple')}
                </button>

                <button
                  className={`tl-tool-btn ${snapEnabled ? 'active' : ''}`}
                  onClick={toggleSnap}
                  title={t('timeline.snap')}
                >
                  <Magnet size={13} />
                </button>

                <button
                  className={`tl-tool-btn hide-sm ${magneticGaps ? 'active' : ''}`}
                  onClick={() => {
                    toggleMagneticGaps();
                    toast(
                      !magneticGaps
                        ? lang === 'en'
                          ? 'Magnetic track enabled: empty gaps close automatically.'
                          : lang === 'es'
                            ? 'Magnetismo de pista activado: los espacios vacíos se cierran solos.'
                            : 'Magnetismo de pista ativado: espaços vazios fecham automaticamente.'
                        : lang === 'en'
                          ? 'Manual mode: clips stay free on the timeline.'
                          : lang === 'es'
                            ? 'Modo manual: los clips quedan libres en la línea de tiempo.'
                            : 'Modo manual: clipes ficam livres na linha do tempo.',
                      'info',
                    );
                  }}
                  title={
                    lang === 'en'
                      ? 'Magnetic track (auto-close gaps on delete)'
                      : lang === 'es'
                        ? 'Magnetismo de pista (cerrar espacios automáticamente)'
                        : 'Magnetismo de pista (fechar espaços automaticamente ao apagar)'
                  }
                >
                  <FoldHorizontal size={13} color={magneticGaps ? 'var(--gold)' : undefined} />
                  <span>
                    {magneticGaps
                      ? lang === 'en'
                        ? 'Magnetic ON'
                        : 'Magnético ON'
                      : 'Manual'}
                  </span>
                </button>

                <button
                  className="tl-tool-btn hide-sm"
                  onClick={() => {
                    const moved = closeTrackGaps();
                    toast(
                      moved > 0
                        ? lang === 'en'
                          ? `${moved} clip(s) closed with zero gaps!`
                          : lang === 'es'
                            ? `¡${moved} clip(s) unidos sin espacios vacíos!`
                            : `${moved} clipe(s) agrupados sem espaços vazios!`
                        : lang === 'en'
                          ? 'No empty gaps found on tracks.'
                          : lang === 'es'
                            ? 'No se encontraron espacios vacíos en las pistas.'
                            : 'Nenhum espaço vazio encontrado nas pistas.',
                      moved > 0 ? 'ok' : 'info',
                    );
                  }}
                  title={
                    lang === 'en'
                      ? 'Close all empty gaps across tracks'
                      : lang === 'es'
                        ? 'Unir todos los espacios vacíos en las pistas'
                        : 'Juntar todos os espaços vazios nas pistas agora'
                  }
                >
                  {lang === 'en' ? 'Close Gaps' : lang === 'es' ? 'Unir Espacios' : 'Juntar Espaços'}
                </button>

                <button
                  className="tl-tool-btn hide-sm"
                  disabled={syncing}
                  onClick={() => void runAudioSync()}
                  title={t('sync.hint')}
                >
                  <AudioWaveform size={13} /> {syncing ? t('sync.working') : t('sync.button')}
                </button>
              </>
            )}

            <button
              className="tl-tool-btn"
              onClick={() => {
                addMarker();
                toast(t('toast.markerAdded'), 'info');
              }}
              title={t('timeline.addMarker')}
              aria-label={t('timeline.addMarker')}
            >
              <Bookmark size={13} color="var(--gold)" />
            </button>
            {project.markers.length > 0 && (
              <>
                <button
                  className="tl-tool-btn hide-sm"
                  onClick={() => { if (!goToMarker(-1)) toast(t('toast.noMarker'), 'info'); }}
                  title={t('timeline.prevMarker')}
                  aria-label={t('timeline.prevMarker')}
                >
                  <ChevronsLeft size={13} />
                </button>
                <button
                  className="tl-tool-btn hide-sm"
                  onClick={() => { if (!goToMarker(1)) toast(t('toast.noMarker'), 'info'); }}
                  title={t('timeline.nextMarker')}
                  aria-label={t('timeline.nextMarker')}
                >
                  <ChevronsRight size={13} />
                </button>
              </>
            )}

            <button
              className="tl-tool-btn rec-btn"
              onClick={() => openModal('voiceover', true)}
              title={t('voiceover.title')}
            >
              <Mic size={13} /> {t('timeline.voiceover')}
            </button>
          </div>

          <div className="timeline-tools-group">
            {workspaceMode === 'pro' && (
              <>
                <button
                  className="tl-tool-btn hide-sm"
                  onClick={() => addTrack('video')}
                  title={t('timeline.addVideoTrack')}
                >
                  <Plus size={12} /> V
                </button>
                <button
                  className="tl-tool-btn hide-sm"
                  onClick={() => addTrack('audio')}
                  title={t('timeline.addAudioTrack')}
                >
                  <Plus size={12} /> A
                </button>
              </>
            )}

            {!isMobile && viewControls}
            {!isMobile && waveformControls}
            {!isMobile && zoomButtons}
            <button
              className="icon-btn hide-sm"
              style={{ width: 26, height: 26 }}
              onClick={fitToView}
              title={t('timeline.fitView')}
            >
              <Maximize2 size={12} />
            </button>
          </div>
        </div>

        {isMobile && <div className="timeline-touch-zoom">{zoomButtons}{waveformControls}</div>}
      </div>

      <div className={`timeline-body ${project.markers.length > 0 ? 'has-markers' : ''}`}>
        <div
          className="track-headers"
          ref={trackHeadersRef}
          style={
            !isMobile
              ? { width: layout.trackHeaderWidth, minWidth: layout.trackHeaderWidth }
              : undefined
          }
        >
          <div
            className="ruler-corner"
            onClick={() => {
              const n = selectAllClips();
              if (n > 0) toast(`${n} clipe(s) selecionado(s) em todas as trilhas.`, 'info');
            }}
            title="Clique para selecionar todas as trilhas (Ctrl+A)"
            style={{ cursor: 'pointer' }}
          >
            <div className="ruler-corner-row">
              <span>{t('timeline.tracks')}</span>
              <span>{project.tracks.length}</span>
            </div>
            {project.markers.length > 0 && (
              <div className="ruler-corner-markers">
                <span><Bookmark size={10} /> {t('utilities.markersTitle').split(' ')[0]}</span>
                <span>{project.markers.length}</span>
              </div>
            )}
          </div>
          <div className="track-header-list" ref={headerListRef}>
            {project.tracks.map((track) => {
              const isTrackSel =
                selectedTrackIds.includes(track.id) ||
                (selectedTrackIds.length === 0 && selectedTrackId === track.id);
              return (
                <div
                  key={track.id}
                  className={`track-header ${isTrackSel ? 'selected-track' : ''}`}
                  style={{ height: track.height, cursor: 'pointer' }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setMenu(null);
                    setTimelineMenu({ kind: 'track', trackId: track.id, x: e.clientX, y: e.clientY });
                  }}
                  onDoubleClick={(e) => {
                    if ((e.target as HTMLElement).closest('.track-header-actions')) return;
                    setRenamingTrackId(track.id);
                  }}
                  title={
                    lang === 'en'
                      ? 'Click to select track clips · Ctrl+Click to add/remove individual tracks'
                      : lang === 'es'
                        ? 'Clic para seleccionar los clips de la pista · Ctrl+Clic para sumar/quitar pistas'
                        : 'Clique para selecionar todos os clipes desta trilha · Ctrl+Clique para somar/remover trilhas individuais'
                  }
                  onClick={(e) => {
                    const additive = e.ctrlKey || e.metaKey || e.shiftKey;
                    const count = selectTrackClips(track.id, additive);
                    if (count > 0) {
                      toast(`${track.name}: ${count} clipe(s) selecionado(s)`, 'info');
                    }
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 5, minWidth: 0 }}>
                    {trackIcon(track.kind)}
                    {renamingTrackId === track.id ? (
                      <input
                        className="track-rename-input"
                        defaultValue={track.name}
                        autoFocus
                        maxLength={40}
                        aria-label={t('tctx.rename')}
                        onClick={(e) => e.stopPropagation()}
                        onFocus={(e) => e.currentTarget.select()}
                        onKeyDown={(e) => {
                          e.stopPropagation();
                          if (e.key === 'Enter') e.currentTarget.blur();
                          if (e.key === 'Escape') {
                            e.currentTarget.value = track.name;
                            e.currentTarget.blur();
                          }
                        }}
                        onBlur={(e) => {
                          renameTrack(track.id, e.currentTarget.value);
                          setRenamingTrackId(null);
                        }}
                      />
                    ) : (
                      <span
                        style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                        title={t('tctx.renameHint')}
                      >
                        {track.name}
                      </span>
                    )}
                  </div>
                  <div className="track-header-actions" onClick={(e) => e.stopPropagation()}>
                    <button
                      className={`track-mini-btn ${track.muted ? 'muted' : ''}`}
                      onClick={() => toggleTrackMute(track.id)}
                      title={t('timeline.mute')}
                    >
                      {track.muted ? <VolumeX size={11} /> : <Volume2 size={11} />}
                    </button>
                    <button
                      className={`track-mini-btn ${track.solo ? 'solo' : ''}`}
                      onClick={() => toggleTrackSolo(track.id)}
                      title={t('timeline.solo')}
                    >
                      S
                    </button>
                    <button
                      className={`track-mini-btn ${track.locked ? 'locked' : ''}`}
                      onClick={() => toggleTrackLock(track.id)}
                      title={t('timeline.lock')}
                    >
                      {track.locked ? <Lock size={10} /> : <Unlock size={10} />}
                    </button>
                    {(track.kind === 'video' || track.kind === 'overlay' || track.kind === 'subtitle') && (
                      <button
                        className={`track-mini-btn ${track.hidden ? 'muted' : ''}`}
                        onClick={() => toggleTrackHidden(track.id)}
                        title={t('timeline.hide')}
                      >
                        {track.hidden ? <EyeOff size={10} /> : <Eye size={10} />}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {!isMobile && (
          <SplitHandle
            orientation="vertical"
            className="timeline-track-splitter"
            title="Arraste para redimensionar a coluna de trilhas · Duplo clique para restaurar"
            onLive={(total) => {
              const el = trackHeadersRef.current;
              if (!el) return;
              const width = Math.max(96, Math.min(280, Math.round(useUiStore.getState().layout.trackHeaderWidth + total)));
              el.style.width = `${width}px`;
              el.style.minWidth = `${width}px`;
            }}
            onCommit={(total) =>
              updateLayout({ trackHeaderWidth: useUiStore.getState().layout.trackHeaderWidth + total })
            }
            onReset={() => resetLayoutKey('trackHeaderWidth')}
          />
        )}

        <div
          className="timeline-scroll"
          ref={scrollRef}
          onScroll={(e) => {
            if (headerListRef.current) {
              headerListRef.current.scrollTop = e.currentTarget.scrollTop;
            }
            updateView();
          }}
        >
          <div className="timeline-canvas" style={{ width: canvasWidth }}>
            <div
              className={`time-ruler ${rulerMinorPx >= 4 && rulerMinorPx < majorPx ? 'frame-ticks' : ''}`}
              style={rulerMinorPx >= 4 ? ({ '--frame-px': `${rulerMinorPx}px` } as React.CSSProperties) : undefined}
              title={t('timeline.scrubHint')}
              {...scrubHandlers}
              onContextMenu={(e) => {
                e.preventDefault();
                setMenu(null);
                setTimelineMenu({ kind: 'ruler', time: timeAtClientX(e.clientX), x: e.clientX, y: e.clientY });
              }}
            >
              {ticks.map((sec) => (
                <div key={sec} className="ruler-tick" style={{ left: sec * zoom }}>
                  {formatRulerTime(sec, fps, stepSec, timelineView.format)}
                </div>
              ))}
              {project.markers.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  className="ruler-marker"
                  data-timeline-marker-id={m.id}
                  style={{ left: Math.max(5, m.time * zoom), background: m.color }}
                  title={`${m.label} (${formatRulerLabel(m.time, fps, 0)})`}
                  aria-label={`${m.label} (${formatRulerLabel(m.time, fps, 0)})`}
                  onPointerDown={(e) => e.stopPropagation()}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setMenu(null);
                    setTimelineMenu({ kind: 'marker', markerId: m.id, x: e.clientX, y: e.clientY });
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    setEditingMarker({ id: m.id, x: e.clientX, y: e.clientY });
                  }}
                  onClick={(e) => {
                    e.stopPropagation();
                    setPlayhead(m.time);
                  }}
                />
              ))}
            </div>

            {project.markers.length > 0 && (
              <div className="marker-lane" aria-label={t('utilities.markersTitle')}>
                {project.markers.map((marker) => (
                  <button
                    key={marker.id}
                    type="button"
                    className="marker-lane-chip"
                    style={{ left: marker.time * zoom, background: marker.color }}
                    title={`${marker.label} (${formatRulerLabel(marker.time, fps, 0)})`}
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      setPlayhead(marker.time);
                    }}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      setEditingMarker({ id: marker.id, x: e.clientX, y: e.clientY });
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setMenu(null);
                      setTimelineMenu({ kind: 'marker', markerId: marker.id, x: e.clientX, y: e.clientY });
                    }}
                  >
                    {marker.label}
                  </button>
                ))}
              </div>
            )}

            {gridLayers.length > 0 && (
              <div
                className="timeline-grid"
                aria-hidden="true"
                style={{ backgroundImage: gridLayers.join(', '), backgroundSize: gridSizes.join(', ') }}
              />
            )}

            {project.tracks.map((track) => {
              const laneClips = clipsByTrack.get(track.id) ?? [];
              const visibleLeft = view.left - 240;
              const visibleRight = view.left + view.width + 240;
              return (
                <div
                  key={track.id}
                  data-track-id={track.id}
                  className="track-lane"
                  style={{ height: track.height, opacity: track.hidden ? 0.45 : 1 }}
                  onClick={(e) => {
                    if (e.target === e.currentTarget) {
                      if (!e.ctrlKey && !e.metaKey) deselectAllClips();
                      scrubFromClientX(e.clientX);
                    }
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    if (e.target !== e.currentTarget) return;
                    setMenu(null);
                    setTimelineMenu({
                      kind: 'track', trackId: track.id, time: timeAtClientX(e.clientX), x: e.clientX, y: e.clientY,
                    });
                  }}
                >
                  {laneClips.map((clip) => {
                    const left = clip.start * zoom;
                    const width = Math.max(24, clip.duration * zoom);
                    if (left > visibleRight || left + width < visibleLeft) return null;
                    const asset = clip.assetId ? assetsById.get(clip.assetId) : undefined;
                    const wave = clip.audioDetached ? undefined : asset?.waveform;
                    const hasTransIn = clip.transitionIn.type !== 'none';
                    const hasTransOut = clip.transitionOut.type !== 'none';
                    const transInW = hasTransIn
                      ? Math.min(Math.max(26, clip.transitionIn.duration * zoom), Math.max(26, width * 0.46))
                      : 0;
                    const transOutW = hasTransOut
                      ? Math.min(Math.max(26, clip.transitionOut.duration * zoom), Math.max(26, width * 0.46))
                      : 0;
                    const hasVfx = clip.kind !== 'effect' && clip.vfx.type !== 'none';
                    const hasColorPreset = Boolean(
                      clip.color.presetId && clip.color.presetId !== 'none' && clip.color.presetId !== 'original',
                    );
                    const hasMask = clip.mask.shape !== 'none';

                    return (
                      <div
                        key={clip.id}
                        className={`tl-clip kind-${clip.kind} ${selectedClipId === clip.id ? 'selected' : ''} ${
                          selectedClipIds.includes(clip.id) ? 'multi' : ''
                        } ${clip.groupId ? 'grouped' : ''}`}
                        style={{
                          left,
                          width,
                          background: /^#[0-9a-f]{6}$/i.test(clip.colorTag ?? '') ? clip.colorTag : undefined,
                          ...(clip.groupId ? ({ '--group-color': groupColor(clip.groupId) } as React.CSSProperties) : {}),
                        }}
                        onPointerDown={(e) => startClipDrag(e, clip)}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          if (!menu) openClipMenu(clip, e.clientX, e.clientY);
                        }}
                      >
                        {/* Left clip trim / prolong handle */}
                        <div
                          className="tl-trim-handle left"
                          title="Arraste para cortar ou prolongar a borda esquerda"
                          onPointerDown={(e) => startTrim(e, clip, 'left')}
                        />

                        {/* Transition IN interactive border pill (drag inner edge to prolong, click X to remove) */}
                        {hasTransIn && (
                          <div
                            className="tl-trans-edge in"
                            style={{ width: transInW }}
                            title={t('tl.transitionInHint', { name: clip.transitionIn.type, dur: clip.transitionIn.duration.toFixed(2) })}
                            onPointerDown={(e) => startTransitionDrag(e, clip, 'in')}
                          >
                            <span className="tl-trans-label">
                              {clip.transitionIn.duration.toFixed(1)}s
                            </span>
                            <button
                              type="button"
                              className="tl-edge-move"
                              title={t('tl.transitionToOut')}
                              onPointerDown={(e) => e.stopPropagation()}
                              onClick={(e) => {
                                e.stopPropagation();
                                moveTransition(clip, 'in', 'out');
                              }}
                            >
                              ⇄
                            </button>
                            {!hasTransOut && (
                              <button
                                type="button"
                                className="tl-edge-move"
                                title={t('tl.transitionToBoth')}
                                onPointerDown={(e) => e.stopPropagation()}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  moveTransition(clip, 'in', 'both');
                                }}
                              >
                                ⇔
                              </button>
                            )}
                            <button
                              type="button"
                              className="tl-edge-remove"
                              onPointerDown={(e) => e.stopPropagation()}
                              title="Remover transição de entrada"
                              onClick={(e) => {
                                e.stopPropagation();
                                pushHistory();
                                updateClipTransition(clip.id, 'in', { type: 'none' });
                                toast('Transição de entrada removida.', 'info');
                              }}
                            >
                              ×
                            </button>
                            <div
                              className="tl-trans-resize right"
                              title="Arraste para prolongar ou encurtar a transição"
                              onPointerDown={(e) => startTransitionResize(e, clip, 'in')}
                            />
                          </div>
                        )}

                        {/* Transition OUT interactive border pill (drag inner edge to prolong, click X to remove) */}
                        {hasTransOut && (
                          <div
                            className="tl-trans-edge out"
                            style={{ width: transOutW }}
                            title={t('tl.transitionOutHint', { name: clip.transitionOut.type, dur: clip.transitionOut.duration.toFixed(2) })}
                            onPointerDown={(e) => startTransitionDrag(e, clip, 'out')}
                          >
                            <div
                              className="tl-trans-resize left"
                              title="Arraste para prolongar ou encurtar a transição"
                              onPointerDown={(e) => startTransitionResize(e, clip, 'out')}
                            />
                            <span className="tl-trans-label">
                              {clip.transitionOut.duration.toFixed(1)}s
                            </span>
                            <button
                              type="button"
                              className="tl-edge-move"
                              title={t('tl.transitionToIn')}
                              onPointerDown={(e) => e.stopPropagation()}
                              onClick={(e) => {
                                e.stopPropagation();
                                moveTransition(clip, 'out', 'in');
                              }}
                            >
                              ⇄
                            </button>
                            {!hasTransIn && (
                              <button
                                type="button"
                                className="tl-edge-move"
                                title={t('tl.transitionToBoth')}
                                onPointerDown={(e) => e.stopPropagation()}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  moveTransition(clip, 'out', 'both');
                                }}
                              >
                                ⇔
                              </button>
                            )}
                            <button
                              type="button"
                              className="tl-edge-remove"
                              onPointerDown={(e) => e.stopPropagation()}
                              title="Remover transição de saída"
                              onClick={(e) => {
                                e.stopPropagation();
                                pushHistory();
                                updateClipTransition(clip.id, 'out', { type: 'none' });
                                toast('Transição de saída removida.', 'info');
                              }}
                            >
                              ×
                            </button>
                          </div>
                        )}

                        <div className="tl-clip-title">
                          {clip.groupId && <Link2 size={10} className="tl-group-icon" />}
                          <span>{clip.name}</span>
                          {hasVfx && (
                            <button
                              type="button"
                              className="tl-fx-chip"
                              title={`Remover efeito VFX (${clip.vfx.type})`}
                              onPointerDown={(e) => e.stopPropagation()}
                              onClick={(e) => {
                                e.stopPropagation();
                                pushHistory();
                                updateClipVfx(clip.id, { type: 'none', intensity: 0 });
                                toast('Efeito VFX removido do clipe.', 'info');
                              }}
                            >
                              VFX ×
                            </button>
                          )}
                          {hasColorPreset && (
                            <button
                              type="button"
                              className="tl-fx-chip"
                              title="Remover filtro de cor"
                              onPointerDown={(e) => e.stopPropagation()}
                              onClick={(e) => {
                                e.stopPropagation();
                                pushHistory();
                                updateClipColor(clip.id, defaultColorGrade());
                                toast('Filtro de cor removido.', 'info');
                              }}
                            >
                              COR ×
                            </button>
                          )}
                          {hasMask && (
                            <button
                              type="button"
                              className="tl-fx-chip"
                              title="Remover máscara"
                              onPointerDown={(e) => e.stopPropagation()}
                              onClick={(e) => {
                                e.stopPropagation();
                                pushHistory();
                                updateClipMask(clip.id, defaultMask());
                                toast('Máscara removida do clipe.', 'info');
                              }}
                            >
                              MÁSC ×
                            </button>
                          )}
                          {clip.kind === 'effect' && (
                            <button
                              type="button"
                              className="tl-fx-chip"
                              title="Remover camada de efeito"
                              onPointerDown={(e) => e.stopPropagation()}
                              onClick={(e) => {
                                e.stopPropagation();
                                deleteClip(clip.id);
                              }}
                            >
                              ×
                            </button>
                          )}
                        </div>
                        {!!wave?.length && (
                          <TimelineWaveform peaks={wave} gain={2 ** waveZoom}
                            sourceDuration={asset?.duration || clip.sourceDuration || clip.duration}
                            duration={clip.duration} trimStart={clip.trimStart} speed={clip.speed || 1}
                            reversed={clip.reversed} frozen={clip.frozen} width={width}
                            visibleLeft={visibleLeft - left} visibleRight={visibleRight - left} />
                        )}
                        {((clip.mask.shape !== 'none' && clip.mask.keyframes?.length) || clip.transformKeyframes?.length) ? (
                          <div
                            style={{
                              position: 'absolute',
                              left: 0,
                              right: 0,
                              bottom: 3,
                              height: 10,
                              pointerEvents: 'none',
                            }}
                          >
                            {[
                              ...(clip.mask.shape === 'none' ? [] : (clip.mask.keyframes ?? []).map(key => ({
                                id: key.id, time: key.time, mask: true,
                              }))),
                              ...(clip.transformKeyframes ?? []).map(key => ({
                                id: `transform-${key.time}`, time: key.time, mask: false,
                              })),
                            ].filter(key => key.time >= 0 && key.time <= clip.duration).map((kf) => (
                              <button
                                key={kf.id}
                                type="button"
                                onClick={(ev) => {
                                  ev.stopPropagation();
                                  selectClip(clip.id);
                                  setPlayhead(clip.start + kf.time);
                                }}
                                title={`${kf.mask ? 'Máscara' : 'Transformação'} · ${kf.time.toFixed(2)}s`}
                                style={{
                                  position: 'absolute',
                                  left: `${Math.max(2, Math.min(98, (kf.time / Math.max(0.1, clip.duration)) * 100))}%`,
                                  bottom: kf.mask ? 1 : 6,
                                  width: 8,
                                  height: 8,
                                  transform: 'translateX(-50%) rotate(45deg)',
                                  background: kf.mask ? '#fbbf24' : 'var(--accent)',
                                  border: '1px solid #090c11',
                                  borderRadius: 1,
                                  padding: 0,
                                  pointerEvents: 'auto',
                                  cursor: 'pointer',
                                }}
                              />
                            ))}
                          </div>
                        ) : null}

                        {/* Right clip trim / prolong handle */}
                        <div
                          className="tl-trim-handle right"
                          title="Arraste para cortar ou prolongar a borda direita"
                          onPointerDown={(e) => startTrim(e, clip, 'right')}
                        />
                      </div>
                    );
                  })}
                </div>
              );
            })}

            {project.markers.map((marker) => (
              <div key={marker.id} className="timeline-marker-guide" aria-hidden="true"
                style={{ left: marker.time * zoom, borderColor: marker.color }} />
            ))}

            {snapGuide !== null && (
              <div className="timeline-snap-guide" aria-hidden="true" style={{ left: snapGuide * zoom }}>
                <span>{formatRulerLabel(snapGuide, fps, 0)}</span>
              </div>
            )}

            {/* Agulha de corte (Playhead Needle) */}
            <div className={`playhead-needle ${scrubbing ? 'scrubbing' : ''}`} ref={needleRef}>
              <div className="playhead-head" title={t('timeline.scrubHint')} {...scrubHandlers} />
              <div className="playhead-label" ref={needleLabelRef} aria-hidden="true" />
            </div>
          </div>
        </div>
      </div>
      {menu && <ClipContextMenu state={menu} onClose={closeMenu} />}
      {timelineMenu && (
        <TimelineContextMenu
          state={timelineMenu}
          onClose={closeTimelineMenu}
          onRename={setRenamingTrackId}
          onFit={fitToView}
          onEditMarker={(id, x, y) => setEditingMarker({ id, x, y })}
        />
      )}
      {editingMarker && (
        <MarkerEditor
          markerId={editingMarker.id}
          x={editingMarker.x}
          y={editingMarker.y}
          onClose={closeMarkerEditor}
        />
      )}
    </section>
  );
};
