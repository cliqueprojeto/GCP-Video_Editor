import React, { useMemo } from 'react';
import {
  ArrowLeftRight,
  AudioLines,
  Eye,
  EyeOff,
  Layers,
  MoveHorizontal,
  Palette,
  Pencil,
  Sparkles,
  Trash2,
  Wand2,
} from 'lucide-react';
import { useEditorStore } from '../store/editorStore';
import { toast, useUiStore, type InspectorTab } from '../store/uiStore';
import { useT } from '../i18n';
import {
  listClipEffects,
  moveTransitionPatch,
  removeEffectPatch,
  setEffectHiddenPatch,
  type AppliedEffect,
  type EffectGroup,
  type EffectKey,
} from '../lib/clipEffects';
import type { TimelineClip } from '../types/editor';

const GROUP_ICON: Record<EffectGroup, React.ReactNode> = {
  transition: <ArrowLeftRight size={13} />,
  visual: <Wand2 size={13} />,
  motion: <Sparkles size={13} />,
  audio: <AudioLines size={13} />,
};

const EDIT_TAB: Partial<Record<EffectKey, InspectorTab>> = {
  vfx: 'vfx',
  color: 'color',
  mask: 'mask',
  key: 'key',
  motion: 'motion',
  panZoom: 'transform',
  keyframes: 'transform',
  backdrop: 'transform',
  audioFx: 'audio',
};

function useLocked(clip: TimelineClip): boolean {
  return useEditorStore((s) => s.project.tracks.some((tr) => tr.id === clip.trackId && tr.locked));
}

/** Actions shared by every place that lists effects. */
function useEffectActions(clip: TimelineClip) {
  const { t } = useT();
  const updateClip = useEditorStore((s) => s.updateClip);
  const locked = useLocked(clip);
  const guard = (fn: () => void) => () => {
    if (locked) {
      toast(t('fx.locked'), 'warn');
      return;
    }
    fn();
  };
  return {
    locked,
    toggle: (fx: AppliedEffect) =>
      guard(() => {
        updateClip(clip.id, setEffectHiddenPatch(clip, fx.key, !fx.hidden));
        toast(fx.hidden ? t('fx.shown', { name: fx.label }) : t('fx.hidden', { name: fx.label }), 'info');
      }),
    remove: (fx: AppliedEffect) =>
      guard(() => {
        updateClip(clip.id, removeEffectPatch(clip, fx.key));
        toast(t('fx.removed', { name: fx.label }), 'ok');
      }),
    move: (fx: AppliedEffect, to: 'in' | 'out' | 'both') =>
      guard(() => {
        const from = fx.key === 'transitionIn' ? 'in' : 'out';
        updateClip(clip.id, moveTransitionPatch(clip, from, to));
        toast(to === 'both' ? t('tl.transitionBoth') : to === 'in' ? t('tl.transitionMovedIn') : t('tl.transitionMovedOut'), 'ok');
      }),
    removeAll: (list: AppliedEffect[]) =>
      guard(() => {
        let patch: Partial<TimelineClip> = {};
        let current = clip;
        for (const fx of list) {
          const p = removeEffectPatch(current, fx.key);
          current = { ...current, ...p };
          patch = { ...patch, ...p };
        }
        updateClip(clip.id, { ...patch, fxHidden: undefined });
        toast(t('fx.removedAll'), 'ok');
      }),
    hideAll: (list: AppliedEffect[], hidden: boolean) =>
      guard(() => {
        const keys = list.filter((fx) => fx.hideable).map((fx) => fx.key);
        let current = clip;
        for (const key of keys) current = { ...current, ...setEffectHiddenPatch(current, key, hidden) };
        updateClip(clip.id, { fxHidden: current.fxHidden });
      }),
  };
}

function openEditor(clip: TimelineClip, fx: AppliedEffect) {
  const store = useEditorStore.getState();
  const ui = useUiStore.getState();
  store.selectClip(clip.id);
  if (fx.group === 'transition') {
    ui.setAssetTab('transitions');
  } else {
    const tab = EDIT_TAB[fx.key];
    if (tab) ui.setInspectorTab(tab);
  }
  if (ui.isMobile) {
    ui.setMobileDrawerMode(fx.group === 'transition' ? 'assets' : 'inspector');
    ui.setMobileSheetOpen(true);
  }
}

const EffectRow: React.FC<{ clip: TimelineClip; fx: AppliedEffect; compact?: boolean; onDone?: () => void }> = ({
  clip,
  fx,
  compact,
  onDone,
}) => {
  const { t } = useT();
  const act = useEffectActions(clip);
  const after = (fn: () => void) => (e: React.MouseEvent) => {
    e.stopPropagation();
    fn();
    if (compact) onDone?.();
  };
  const isTransition = fx.group === 'transition';
  const otherEdge = fx.key === 'transitionIn' ? 'out' : 'in';
  const hasBoth = clip.transitionIn.type !== 'none' && clip.transitionOut.type !== 'none';
  return (
    <div className={`fx-layer group-${fx.group} ${fx.hidden ? 'is-hidden' : ''}`} role="listitem">
      <span className="fx-layer-icon">{GROUP_ICON[fx.group]}</span>
      <button
        type="button"
        className="fx-layer-text"
        title={t('fx.edit')}
        onClick={after(() => openEditor(clip, fx))}
      >
        <strong>{fx.label}</strong>
        {fx.detail && <small>{fx.detail}</small>}
      </button>
      <div className="fx-layer-actions">
        {isTransition && (
          <button
            type="button"
            title={otherEdge === 'out' ? t('tl.transitionToOut') : t('tl.transitionToIn')}
            disabled={act.locked}
            onClick={after(act.move(fx, otherEdge))}
          >
            <MoveHorizontal size={13} />
          </button>
        )}
        {isTransition && !hasBoth && (
          <button type="button" title={t('tl.transitionToBoth')} disabled={act.locked} onClick={after(act.move(fx, 'both'))}>
            <ArrowLeftRight size={13} />
          </button>
        )}
        {!compact && (
          <button type="button" title={t('fx.edit')} onClick={after(() => openEditor(clip, fx))}>
            <Pencil size={13} />
          </button>
        )}
        {fx.hideable && (
          <button
            type="button"
            title={fx.hidden ? t('fx.show') : t('fx.hide')}
            aria-pressed={fx.hidden}
            disabled={act.locked}
            onClick={after(act.toggle(fx))}
          >
            {fx.hidden ? <EyeOff size={13} /> : <Eye size={13} />}
          </button>
        )}
        <button type="button" className="danger" title={t('fx.remove')} disabled={act.locked} onClick={after(act.remove(fx))}>
          <Trash2 size={13} />
        </button>
      </div>
    </div>
  );
};

/** Every effect, mask, transition and animation on one clip, as layers with contextual buttons. */
export const ClipEffectLayers: React.FC<{ clip: TimelineClip; compact?: boolean; onDone?: () => void }> = ({
  clip,
  compact,
  onDone,
}) => {
  const { t, lang } = useT();
  const list = useMemo(() => listClipEffects(clip, lang), [clip, lang]);
  const act = useEffectActions(clip);
  if (list.length === 0) {
    return compact ? null : (
      <div className="fx-layers-empty">
        <Layers size={18} />
        <span>{t('fx.empty')}</span>
      </div>
    );
  }
  const anyVisible = list.some((fx) => fx.hideable && !fx.hidden);
  return (
    <div className={`fx-layers ${compact ? 'compact' : ''}`}>
      <div className="fx-layers-head">
        <span>
          <Layers size={13} /> {t('fx.title')} <em>{list.length}</em>
        </span>
        <div>
          {list.some((fx) => fx.hideable) && (
            <button type="button" disabled={act.locked} onClick={act.hideAll(list, anyVisible)}>
              {anyVisible ? <EyeOff size={12} /> : <Eye size={12} />} {anyVisible ? t('fx.hideAll') : t('fx.showAll')}
            </button>
          )}
          <button
            type="button"
            className="danger"
            disabled={act.locked}
            onClick={() => {
              act.removeAll(list)();
              if (compact) onDone?.();
            }}
          >
            <Trash2 size={12} /> {t('fx.removeAll')}
          </button>
        </div>
      </div>
      <div role="list">
        {list.map((fx) => (
          <EffectRow key={fx.key} clip={clip} fx={fx} compact={compact} onDone={onDone} />
        ))}
      </div>
    </div>
  );
};

/** Project overview: clips that carry effects, to jump to them. */
export const ProjectEffectLayers: React.FC = () => {
  const { t, lang } = useT();
  const clips = useEditorStore((s) => s.project.clips);
  const rows = useMemo(
    () =>
      clips
        .map((clip) => ({ clip, list: listClipEffects(clip, lang) }))
        .filter((r) => r.list.length > 0)
        .sort((a, b) => a.clip.start - b.clip.start),
    [clips, lang],
  );
  if (rows.length === 0) return null;
  return (
    <div className="fx-layers project">
      <div className="fx-layers-head">
        <span>
          <Palette size={13} /> {t('fx.projectTitle')} <em>{rows.length}</em>
        </span>
      </div>
      <div role="list">
        {rows.map(({ clip, list }) => (
          <button
            key={clip.id}
            type="button"
            role="listitem"
            className="fx-layer clip-row"
            onClick={() => {
              const store = useEditorStore.getState();
              store.selectClip(clip.id);
              store.setPlayhead(clip.start);
              useUiStore.getState().setInspectorTab('layers');
            }}
          >
            <span className="fx-layer-icon"><Layers size={13} /></span>
            <span className="fx-layer-text">
              <strong>{clip.name}</strong>
              <small>
                {list.map((fx) => (fx.hidden ? `(${fx.label})` : fx.label)).join(' · ')}
              </small>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
};
