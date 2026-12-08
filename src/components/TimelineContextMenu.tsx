import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Brackets,
  Check,
  CheckSquare,
  Eraser,
  Eye,
  EyeOff,
  FileVideo,
  Flag,
  FoldHorizontal,
  Headphones,
  Lock,
  LogIn,
  LogOut,
  Maximize2,
  MousePointer2,
  Pencil,
  Plus,
  Rows3,
  Trash2,
  Unlock,
  Volume2,
  VolumeX,
  ZoomIn,
} from 'lucide-react';
import { useEditorStore } from '../store/editorStore';
import { toast, useUiStore } from '../store/uiStore';
import { useT } from '../i18n';
import { MAX_ZOOM, formatRulerLabel, snapToFrame } from '../lib/frameGrid';
import type { TrackKind } from '../types/editor';

/** Right click on a track header or on the empty part of a lane (`time` set), or on the ruler. */
export type TimelineMenuState =
  | { kind: 'track'; trackId: string; x: number; y: number; time?: number }
  | { kind: 'ruler'; time: number; x: number; y: number }
  | { kind: 'marker'; markerId: string; x: number; y: number };

type Item =
  | 'sep'
  | { icon: React.ReactNode; label: string; onClick: () => void; danger?: boolean; disabled?: boolean; checked?: boolean };

const AUDIBLE: TrackKind[] = ['video', 'audio', 'voiceover'];
const VISUAL: TrackKind[] = ['video', 'overlay', 'subtitle'];

export function defaultTrackHeight(kind: TrackKind): number {
  return kind === 'video' ? 54 : 42;
}

export const TimelineContextMenu: React.FC<{
  state: TimelineMenuState;
  onClose: () => void;
  onRename: (trackId: string) => void;
  onFit: () => void;
  onEditMarker?: (markerId: string, x: number, y: number) => void;
}> = ({ state, onClose, onRename, onFit, onEditMarker }) => {
  const { t } = useT();
  const ref = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState({ left: state.x, top: state.y });
  const project = useEditorStore((s) => s.project);
  const selectedTrackIds = useEditorStore((s) => s.selectedTrackIds);
  const store = useEditorStore.getState();

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const pad = 8;
    let left = state.x;
    let top = state.y;
    if (left + r.width > window.innerWidth - pad) left = Math.max(pad, window.innerWidth - r.width - pad);
    if (top + r.height > window.innerHeight - pad) top = Math.max(pad, window.innerHeight - r.height - pad);
    setPos({ left, top });
  }, [state.x, state.y]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', onClose);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onClose);
    };
  }, [onClose]);

  const run = (fn: () => void) => () => {
    fn();
    onClose();
  };
  const fps = project.fps || 30;

  let title = '';
  let items: Item[] = [];

  const timeItems = (time: number): Item[] => {
    const at = snapToFrame(time, fps);
    const label = formatRulerLabel(at, fps, 0);
    const hasRange = project.inPoint != null || project.outPoint != null;
    const hasInOut = project.inPoint != null && project.outPoint != null && project.outPoint > project.inPoint + 0.1;
    const { selectedClipIds, selectedClipId } = useEditorStore.getState();
    const hasSelection = selectedClipIds.length > 0 || Boolean(selectedClipId);
    return [
      { icon: <MousePointer2 size={14} />, label: t('tctx.playheadHere', { time: label }), onClick: run(() => store.setPlayhead(at)) },
      {
        icon: <Flag size={14} />,
        label: t('tctx.markerHere'),
        onClick: run(() => {
          store.addMarker(undefined, at);
          toast(t('tctx.markerAdded', { time: label }), 'ok');
        }),
      },
      { icon: <LogIn size={14} />, label: t('tctx.inHere'), onClick: run(() => store.setInPoint(at)) },
      { icon: <LogOut size={14} />, label: t('tctx.outHere'), onClick: run(() => store.setOutPoint(at)) },
      {
        icon: <Brackets size={14} />,
        label: t('tctx.clearRange'),
        disabled: !hasRange,
        onClick: run(() => {
          store.setInPoint(null);
          store.setOutPoint(null);
        }),
      },
      'sep',
      {
        icon: <FileVideo size={14} />,
        label: t('tctx.exportSelection'),
        disabled: !hasSelection,
        onClick: run(() => useUiStore.getState().openExport('selection')),
      },
      {
        icon: <FileVideo size={14} />,
        label: t('tctx.exportInOut'),
        disabled: !hasInOut,
        onClick: run(() => useUiStore.getState().openExport('inout')),
      },
    ];
  };

  if (state.kind === 'marker') {
    const marker = project.markers.find((item) => item.id === state.markerId);
    if (!marker) return null;
    title = marker.label;
    items = [
      { icon: <MousePointer2 size={14} />, label: t('tctx.playheadHere', { time: formatRulerLabel(marker.time, fps, 0) }),
        onClick: run(() => store.setPlayhead(marker.time)) },
      ...(onEditMarker
        ? [{ icon: <Pencil size={14} />, label: t('marker.edit'), onClick: run(() => onEditMarker(marker.id, state.x, state.y)) }]
        : []),
      { icon: <Trash2 size={14} />, label: t('tctx.removeMarker'), danger: true,
        onClick: run(() => store.removeMarker(marker.id)) },
    ];
  } else if (state.kind === 'ruler') {
    title = t('tctx.rulerTitle', { time: formatRulerLabel(snapToFrame(state.time, fps), fps, 0) });
    items = [
      ...timeItems(state.time),
      'sep',
      {
        icon: <ZoomIn size={14} />,
        label: t('tctx.zoomFrames'),
        onClick: run(() => {
          store.setPlayhead(snapToFrame(state.time, fps));
          store.setZoom(MAX_ZOOM);
        }),
      },
      { icon: <Maximize2 size={14} />, label: t('tctx.zoomFit'), onClick: run(onFit) },
    ];
  } else {
    const track = project.tracks.find((tr) => tr.id === state.trackId);
    if (!track) return null;
    // A right click inside the selection acts on every selected track; otherwise on this one.
    const targets = selectedTrackIds.length > 1 && selectedTrackIds.includes(track.id)
      ? project.tracks.filter((tr) => selectedTrackIds.includes(tr.id))
      : [track];
    const ids = targets.map((tr) => tr.id);
    const many = targets.length > 1;
    const unlocked = targets.filter((tr) => !tr.locked);
    const clipCount = project.clips.filter((c) => unlocked.some((tr) => tr.id === c.trackId)).length;
    const index = project.tracks.findIndex((tr) => tr.id === track.id);
    const allMuted = targets.every((tr) => tr.muted);
    const allSolo = targets.every((tr) => tr.solo);
    const allLocked = targets.every((tr) => tr.locked);
    const allHidden = targets.every((tr) => tr.hidden);
    const audible = targets.some((tr) => AUDIBLE.includes(tr.kind));
    const visual = targets.some((tr) => VISUAL.includes(tr.kind));
    const heights: { label: string; value: (kind: TrackKind) => number }[] = [
      { label: t('tctx.heightCompact'), value: () => 34 },
      { label: t('tctx.heightNormal'), value: defaultTrackHeight },
      { label: t('tctx.heightTall'), value: (kind) => (kind === 'video' ? 92 : 72) },
    ];
    const kindLabel = t(`tctx.kind.${track.kind}`);

    title = many ? t('tctx.tracksTitle', { n: targets.length }) : `${track.name} · ${kindLabel}`;
    items = [
      ...(state.time != null ? [...timeItems(state.time), 'sep' as const] : []),
      {
        icon: <CheckSquare size={14} />,
        label: many ? t('tctx.selectClipsMany') : t('tctx.selectClips'),
        disabled: allLocked,
        onClick: run(() => {
          let total = 0;
          ids.forEach((id, i) => {
            total = store.selectTrackClips(id, i > 0);
          });
          if (total > 0) toast(t('tctx.selectedClips', { n: useEditorStore.getState().selectedClipIds.length }), 'info');
        }),
      },
      ...(!many
        ? [{ icon: <Pencil size={14} />, label: t('tctx.rename'), onClick: run(() => onRename(track.id)) }]
        : []),
      'sep',
      ...(audible
        ? [
            {
              icon: allMuted ? <Volume2 size={14} /> : <VolumeX size={14} />,
              label: allMuted ? t('tctx.unmute') : t('tctx.mute'),
              onClick: run(() => store.setTracksFlag(ids, 'muted', !allMuted)),
            },
            {
              icon: <Headphones size={14} />,
              label: allSolo ? t('tctx.unsolo') : t('tctx.solo'),
              onClick: run(() => store.setTracksFlag(ids, 'solo', !allSolo)),
            },
          ]
        : []),
      ...(visual
        ? [
            {
              icon: allHidden ? <Eye size={14} /> : <EyeOff size={14} />,
              label: allHidden ? t('tctx.show') : t('tctx.hide'),
              onClick: run(() => store.setTracksFlag(ids, 'hidden', !allHidden)),
            },
          ]
        : []),
      {
        icon: allLocked ? <Unlock size={14} /> : <Lock size={14} />,
        label: allLocked ? t('tctx.unlock') : t('tctx.lock'),
        onClick: run(() => store.setTracksFlag(ids, 'locked', !allLocked)),
      },
      'sep',
      ...heights.map((option) => ({
        icon: <Rows3 size={14} />,
        label: option.label,
        checked: targets.every((tr) => tr.height === option.value(tr.kind)),
        onClick: run(() => {
          // Each kind keeps its own proportion (video lanes are taller).
          for (const kind of new Set(targets.map((tr) => tr.kind))) {
            store.setTracksHeight(targets.filter((tr) => tr.kind === kind).map((tr) => tr.id), option.value(kind));
          }
        }),
      })),
      'sep',
      {
        icon: <FoldHorizontal size={14} />,
        label: t('tctx.closeGaps'),
        disabled: unlocked.length === 0,
        onClick: run(() => {
          const closed = unlocked.reduce((sum, tr) => sum + store.closeTrackGaps(tr.id), 0);
          toast(closed > 0 ? t('tctx.gapsClosed', { n: closed }) : t('tctx.noGaps'), closed > 0 ? 'ok' : 'info');
        }),
      },
      ...(!many
        ? [
            {
              icon: <ArrowUp size={14} />,
              label: t('tctx.moveUp'),
              disabled: index <= 0,
              onClick: run(() => store.moveTrack(track.id, -1)),
            },
            {
              icon: <ArrowDown size={14} />,
              label: t('tctx.moveDown'),
              disabled: index >= project.tracks.length - 1,
              onClick: run(() => store.moveTrack(track.id, 1)),
            },
          ]
        : []),
      {
        icon: <Plus size={14} />,
        label: t('tctx.addTrack', { kind: kindLabel }),
        onClick: run(() => store.addTrack(track.kind)),
      },
      'sep',
      {
        icon: <Eraser size={14} />,
        label: many ? t('tctx.clearMany', { n: clipCount }) : t('tctx.clear', { n: clipCount }),
        danger: true,
        disabled: clipCount === 0,
        onClick: run(() => {
          const removed = store.clearTracks(ids);
          if (removed > 0) toast(t('tctx.cleared', { n: removed }), 'ok');
        }),
      },
      {
        icon: <Trash2 size={14} />,
        label: many ? t('tctx.deleteMany', { n: targets.length }) : t('tctx.delete'),
        danger: true,
        disabled: unlocked.length === 0 || project.tracks.length <= 1,
        onClick: run(() => {
          const removed = store.removeTracks(ids);
          if (removed > 0) toast(t('tctx.deleted', { n: removed }), 'ok');
        }),
      },
    ];
    if (allLocked) {
      title += ` · ${t('tctx.lockedNote')}`;
    }
  }

  return (
    <>
      <div
        className="ctx-scrim"
        onPointerDown={onClose}
        onContextMenu={(e) => {
          e.preventDefault();
          onClose();
        }}
      />
      <div ref={ref} className="ctx-menu" role="menu" style={{ left: pos.left, top: pos.top }}>
        <div className="ctx-title" title={title}>
          {title}
        </div>
        {items.map((it, i) =>
          it === 'sep' ? (
            <div key={`s${i}`} className="ctx-sep" />
          ) : (
            <button
              key={`${i}-${it.label}`}
              role={it.checked === undefined ? 'menuitem' : 'menuitemradio'}
              aria-checked={it.checked}
              className={`ctx-item ${it.danger ? 'danger' : ''}`}
              disabled={it.disabled}
              onClick={it.onClick}
            >
              {it.icon}
              <span style={{ flex: 1 }}>{it.label}</span>
              {it.checked && <Check size={13} />}
            </button>
          ),
        )}
      </div>
    </>
  );
};
