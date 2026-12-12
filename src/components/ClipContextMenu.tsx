import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ArrowRightToLine,
  AudioWaveform,
  Layers,
  ListPlus,
  CheckSquare,
  Copy,
  FileVideo,
  FoldHorizontal,
  Gauge,
  Group,
  Pause,
  Palette,
  Repeat,
  Scissors,
  SlidersHorizontal,
  Sparkles,
  Square,
  Trash2,
  Ungroup,
  Unlink,
} from 'lucide-react';
import { useEditorStore } from '../store/editorStore';
import { toast, useUiStore } from '../store/uiStore';
import { useT } from '../i18n';
import { announceSyncResult } from '../lib/syncFeedback';
import { ClipEffectLayers } from './EffectLayersPanel';

const LABEL_COLORS = [
  ['blue', '#174d86'], ['green', '#216246'], ['orange', '#884812'],
  ['red', '#8e2c46'], ['purple', '#60418e'], ['pink', '#893d67'],
] as const;

export interface ClipMenuState {
  clipId: string;
  x: number;
  y: number;
}

/** Quick actions for a timeline clip (right click on desktop, long press on touch screens). */
export const ClipContextMenu: React.FC<{ state: ClipMenuState; onClose: () => void }> = ({ state, onClose }) => {
  const { t } = useT();
  const ref = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState({ left: state.x, top: state.y });
  const store = useEditorStore.getState();
  const clip = useEditorStore((s) => s.project.clips.find((c) => c.id === state.clipId));
  const selectedIds = useEditorStore((s) => s.selectedClipIds);
  const playhead = useEditorStore((s) => s.playhead);

  // Keep the menu inside the window (corners, small phones, landscape).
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

  if (!clip) return null;

  const run = (fn: () => void) => () => {
    fn();
    onClose();
  };
  const isMedia = clip.kind === 'video' || clip.kind === 'image';
  const locked = store.project.tracks.some((track) => track.id === clip.trackId && track.locked);
  const hasAudio = clip.kind === 'video' && !clip.audioDetached;
  const inSelection = selectedIds.includes(clip.id);
  const canGroup = (selectedIds.length >= 2 && inSelection) || false;
  const canSync =
    (clip.kind === 'video' || clip.kind === 'audio' || clip.kind === 'voiceover') &&
    Boolean(clip.assetId);
  const syncSelection = inSelection && selectedIds.length >= 2;
  const otherTracks = store.compatibleTracks(clip.id).filter((track) => track.id !== clip.trackId).slice(0, 6);
  const canNewTrack = clip.kind === 'video' || clip.kind === 'image' || clip.kind === 'audio';
  const overPlayhead = playhead > clip.start + 0.06 && playhead < clip.start + clip.duration - 0.06;

  const items: Array<{ icon: React.ReactNode; label: string; onClick: () => void; danger?: boolean; disabled?: boolean } | 'sep'> = [
    ...(isMedia ? [{
      icon: <Palette size={14} />,
      label: t('ctx.imageColor'),
      onClick: run(() => {
        store.selectClip(clip.id);
        const ui = useUiStore.getState();
        ui.setInspectorTab('color');
        if (ui.isMobile) {
          ui.setMobileDrawerMode('inspector');
          ui.setMobileSheetOpen(true);
        }
      }),
    }] : []),
    {
      icon: <Scissors size={14} color="var(--gold)" />,
      label: t('ctx.split'),
      disabled: !overPlayhead,
      onClick: run(() => {
        store.splitClipAt(clip.id, playhead);
        toast(t('toast.clipSplit'), 'ok');
      }),
    },
    { icon: <Copy size={14} />, label: t('ctx.duplicate'), onClick: run(() => store.duplicateClip(clip.id)) },
    {
      icon: <FileVideo size={14} />,
      label: inSelection && selectedIds.length > 1 ? t('ctx.exportSelectionN', { n: selectedIds.length }) : t('ctx.exportClip'),
      onClick: run(() => {
        // Outside the selection, the clip under the pointer becomes the selection to export.
        if (!inSelection) useEditorStore.setState({ selectedClipId: clip.id, selectedClipIds: [clip.id] });
        useUiStore.getState().openExport('selection');
      }),
    },
    {
      icon: <ArrowRightToLine size={14} />,
      label: t('ctx.moveToPlayhead'),
      onClick: run(() => {
        store.pushHistory();
        store.moveClip(clip.id, playhead);
      }),
    },
    'sep',
    {
      icon: inSelection ? <CheckSquare size={14} color="var(--accent)" /> : <Square size={14} />,
      label: inSelection ? t('ctx.unselect') : t('ctx.addToSelection'),
      onClick: run(() => store.toggleClipSelection(clip.id)),
    },
    {
      icon: <Group size={14} />,
      label: canGroup ? t('ctx.groupN', { n: selectedIds.length }) : t('ctx.group'),
      disabled: !canGroup,
      onClick: run(() => {
        if (store.groupClips()) toast(t('ctx.grouped'), 'ok');
      }),
    },
    {
      icon: <Ungroup size={14} />,
      label: t('ctx.ungroup'),
      disabled: !clip.groupId,
      onClick: run(() => {
        if (store.ungroupClips(clip.id)) toast(t('ctx.ungrouped'), 'ok');
      }),
    },
    'sep',
    ...(isMedia
      ? ([
          {
            icon: <Gauge size={14} />,
            label: clip.speed === 2 ? t('ctx.speedNormal') : t('ctx.speed2x'),
            onClick: run(() => store.updateClip(clip.id, { speed: clip.speed === 2 ? 1 : 2 }, true)),
          },
          { icon: <Repeat size={14} />, label: t('ctx.reverse'), onClick: run(() => store.reverseClip(clip.id)) },
          { icon: <Pause size={14} />, label: t('ctx.freeze'), onClick: run(() => store.freezeFrameAtPlayhead(clip.id)) },
        ] as const)
      : []),
    ...(hasAudio
      ? ([{ icon: <Unlink size={14} />, label: t('ctx.detachAudio'), onClick: run(() => store.detachAudio(clip.id)) }] as const)
      : []),
    ...(canSync
      ? ([
          {
            icon: <AudioWaveform size={14} color="var(--ok)" />,
            label: syncSelection ? t('ctx.syncSelection') : t('ctx.syncAudio'),
            onClick: run(() => {
              toast(t('sync.working'), 'info');
              void store.syncClipsByAudio(clip.id).then((result) => announceSyncResult(result, t));
            }),
          },
        ] as const)
      : []),
    ...(otherTracks.length || canNewTrack
      ? ([
          'sep',
          ...otherTracks.map((track) => ({
            icon: <Layers size={14} />,
            label: t('ctx.moveToTrack', { name: track.name }),
            onClick: run(() => store.moveClipToTrack(clip.id, track.id)),
          })),
          ...(canNewTrack
            ? [
                {
                  icon: <ListPlus size={14} />,
                  label: clip.kind === 'audio' ? t('ctx.moveToNewAudioTrack') : t('ctx.moveToNewVideoTrack'),
                  onClick: run(() => store.moveClipToTrack(clip.id, 'new')),
                },
              ]
            : []),
        ] as const)
      : []),
    {
      icon: <Sparkles size={14} color="var(--gold)" />,
      label: t('ctx.animate'),
      onClick: run(() => {
        store.selectClip(clip.id);
        const ui = useUiStore.getState();
        ui.setInspectorTab('motion');
        if (ui.isMobile) {
          ui.setMobileDrawerMode('inspector');
          ui.setMobileSheetOpen(true);
        }
      }),
    },
    {
      icon: <Layers size={14} color="var(--accent)" />,
      label: t('fx.manage'),
      onClick: run(() => {
        store.selectClip(clip.id);
        const ui = useUiStore.getState();
        ui.setInspectorTab('layers');
        if (ui.isMobile) {
          ui.setMobileDrawerMode('inspector');
          ui.setMobileSheetOpen(true);
        }
      }),
    },
    {
      icon: <SlidersHorizontal size={14} />,
      label: t('ctx.properties'),
      onClick: run(() => {
        store.selectClip(clip.id);
        const ui = useUiStore.getState();
        if (ui.isMobile) {
          ui.setMobileDrawerMode('inspector');
          ui.setMobileSheetOpen(true);
        }
      }),
    },
    'sep',
    {
      icon: <FoldHorizontal size={14} />,
      label: t('ctx.rippleDelete'),
      onClick: run(() => store.rippleDeleteClip(clip.id)),
    },
    {
      icon: <Trash2 size={14} />,
      label: clip.groupId || inSelection ? t('ctx.deleteGroup') : t('ctx.delete'),
      danger: true,
      onClick: run(() => store.deleteClip(clip.id)),
    },
  ];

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
        <div className="ctx-title" title={clip.name}>
          {clip.name}
        </div>
        {isMedia && (
          <div className="ctx-color-tags" role="group" aria-label={t('inspector.colorTag')}>
            <span>{t('inspector.colorTag')}</span>
            <div>
              {LABEL_COLORS.map(([name, color]) => (
                <button key={name} type="button" className="ctx-color-swatch"
                  style={{ backgroundColor: color }}
                  aria-label={t(`ctx.color.${name}`)} title={t(`ctx.color.${name}`)}
                  aria-pressed={clip.colorTag === color} disabled={locked}
                  onClick={run(() => store.updateClip(clip.id, { colorTag: color }))}
                />
              ))}
              <button type="button" className="ctx-color-swatch"
                aria-label={t('ctx.color.clear')} title={t('ctx.color.clear')}
                disabled={locked || !clip.colorTag}
                onClick={run(() => store.updateClip(clip.id, { colorTag: undefined }))}
              >×</button>
            </div>
          </div>
        )}
        <ClipEffectLayers clip={clip} compact onDone={onClose} />
        {items.map((it, i) =>
          it === 'sep' ? (
            <div key={`s${i}`} className="ctx-sep" />
          ) : (
            <button
              key={it.label}
              role="menuitem"
              className={`ctx-item ${it.danger ? 'danger' : ''}`}
              disabled={it.disabled}
              onClick={it.onClick}
            >
              {it.icon}
              <span>{it.label}</span>
            </button>
          ),
        )}
      </div>
    </>
  );
};
