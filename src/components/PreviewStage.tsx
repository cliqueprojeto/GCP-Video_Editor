import { canEditVisualAt, clipTime, evaluateTransform } from '../lib/keyframes';
import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  ChevronFirst,
  ChevronLast,
  ChevronLeft,
  ChevronRight,
  Eraser,
  FlipHorizontal2,
  FlipVertical2,
  RotateCw,
  Scaling,
  Highlighter,
  Maximize2,
  Minimize2,
  MonitorUp,
  Pause,
  PanelTopClose,
  Pencil,
  Play,
  Undo2,
  X,
  Zap,
} from 'lucide-react';
import { useEditorStore } from '../store/editorStore';
import { useUiStore, toast } from '../store/uiStore';
import { useT } from '../i18n';
import { ASPECT_RATIOS } from '../lib/presets';
import { captureCanvasSnapshot, evaluateMaskAtTime, getClipKindRank, getPreviewElementBounds, getTrackVisualOrder } from '../lib/compositor';
import { rgbToHex } from '../lib/chromaKey';
import { usePlaybackEngine } from '../lib/usePlaybackEngine';
import {
  canDetachPreview,
  closeDetachedPreview,
  openDetachedPreview,
  openPreviewChannel,
  setElementFullscreen,
} from '../lib/previewSync';
import type { AspectRatioId, DrawingStroke, TimelineClip } from '../types/editor';

function formatFrameTimecode(frame: number, fps: number): string {
  const seconds = Math.floor(frame / fps);
  const minutes = Math.floor(seconds / 60);
  return [minutes, seconds % 60, Math.floor(frame - seconds * fps)]
    .map((value) => String(value).padStart(2, '0'))
    .join(':');
}

export function formatTimecode(sec: number, fps = 30): string {
  return formatFrameTimecode(Math.floor(Math.max(0, sec) * fps), fps);
}

function PreviewTimecode({ fps, duration }: { fps: number; duration: number }) {
  const frame = useEditorStore((state) => Math.floor(Math.max(0, state.playhead) * fps));
  return <>{formatFrameTimecode(frame, fps)} <span>/ {formatTimecode(duration, fps)}</span></>;
}

export const PreviewStage: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const { t } = useT();
  const project = useEditorStore((s) => s.project);
  const previewQuality = useEditorStore((s) => s.settings.hardware.previewQuality);
  const playing = useEditorStore((s) => s.playing);
  const selectedClipId = useEditorStore((s) => s.selectedClipId);
  const selected = project.clips.find((clip) => clip.id === selectedClipId);
  const hasElementBounds = selected?.kind === 'shape' || selected?.kind === 'icon' || selected?.kind === 'sticker';
  const editTime = useEditorStore((s) => s.playing || !hasElementBounds ? null : s.playhead);
  const setPlayhead = useEditorStore((s) => s.setPlayhead);
  const togglePlay = useEditorStore((s) => s.togglePlay);
  const stepFrames = useEditorStore((s) => s.stepFrames);
  const setAspectRatio = useEditorStore((s) => s.setAspectRatio);
  const addDrawingStroke = useEditorStore((s) => s.addDrawingStroke);
  const undoLastDrawingStroke = useEditorStore((s) => s.undoLastDrawingStroke);
  const updateClipTransform = useEditorStore((s) => s.updateClipTransform);
  const updateClipMask = useEditorStore((s) => s.updateClipMask);
  const getTotalDuration = useEditorStore((s) => s.getTotalDuration);
  const ensurePlayable = useEditorStore((s) => s.ensurePlayable);

  const drawBrush = useUiStore((s) => s.drawBrush);
  const setDrawBrush = useUiStore((s) => s.setDrawBrush);
  const eyedropperOn = useUiStore((s) => !!s.eyedropper);
  const detached = useUiStore((s) => s.previewDetached);
  const setDetached = useUiStore((s) => s.setPreviewDetached);
  const fullscreen = useUiStore((s) => s.previewFullscreen);
  const setFullscreen = useUiStore((s) => s.setPreviewFullscreen);

  const stageRef = useRef<HTMLElement | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const activeStrokeRef = useRef<DrawingStroke | null>(null);
  const draggingOverlayRef = useRef<{
    clipId: string;
    mode: 'overlay' | 'mask' | 'scale' | 'rotate';
    pointerId: number;
    centerX: number;
    centerY: number;
    initialScale: number;
    rotation: number;
    lastAngle: number;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
    kfBefore?: number;
    moved: boolean;
  } | null>(null);
  const [, setStrokeTick] = useState(0);

  const engine = usePlaybackEngine({
    canvasRef,
    viewportRef,
    isClockMaster: true,
    withAudio: true,
    renderEnabled: true,
    selectedClipId,
    activeStrokeRef,
    onUndecodable: (assetId) => void ensurePlayable(assetId, 'compat'),
    onNeedAudio: (assetId) => useEditorStore.getState().ensureAudioTrack(assetId),
    onNeedOptimize: (assetId) => useEditorStore.getState().optimizeForEditing(assetId),
  });

  // ------------------------------------------- detached preview (2nd monitor)
  useEffect(() => {
    if (!detached) return;
    const channel = openPreviewChannel((msg) => {
      const st = useEditorStore.getState();
      if (msg.type === 'hello') {
        // The external window decodes with the same native engine and preview settings.
        channel.post({
          type: 'engine',
          ffmpegAvailable: st.hardwareDetected.ffmpegAvailable,
          hardware: {
            previewEngine: st.settings.hardware.previewEngine,
            previewQuality: st.settings.hardware.previewQuality,
          },
        });
        channel.post({ type: 'project', project: st.project });
        channel.post({ type: 'clock', playhead: st.playhead, playing: st.playing });
      } else if (msg.type === 'command') {
        if (msg.cmd === 'togglePlay') st.togglePlay();
        else if (msg.cmd === 'step') st.stepFrames(msg.value ?? 1);
        else if (msg.cmd === 'seek' && typeof msg.value === 'number') st.setPlayhead(msg.value);
        else if (msg.cmd === 'dock') {
          useUiStore.getState().setPreviewDetached(false);
        }
      } else if (msg.type === 'closed') {
        useUiStore.getState().setPreviewDetached(false);
      }
    });
    let projectTimer: ReturnType<typeof setTimeout> | null = null;
    let lastProject = useEditorStore.getState().project;
    const unsub = useEditorStore.subscribe((s) => {
      channel.post({ type: 'clock', playhead: s.playhead, playing: s.playing });
      if (s.project !== lastProject) {
        lastProject = s.project;
        if (projectTimer) clearTimeout(projectTimer);
        projectTimer = setTimeout(() => channel.post({ type: 'project', project: lastProject }), 120);
      }
    });
    return () => {
      unsub();
      if (projectTimer) clearTimeout(projectTimer);
      channel.close();
    };
  }, [detached]);

  // Tauri: the user may close the external window with the OS button.
  useEffect(() => {
    if (!detached) return;
    let unlisten: (() => void) | null = null;
    void import('../lib/platform').then(async ({ isTauri }) => {
      if (!isTauri()) return;
      const { WebviewWindow } = await import('@tauri-apps/api/webviewWindow');
      const win = await WebviewWindow.getByLabel('preview');
      if (win) {
        unlisten = await win.once('tauri://destroyed', () => setDetached(false));
      }
    });
    return () => unlisten?.();
  }, [detached, setDetached]);

  const handleDetach = async () => {
    if (fullscreen) await toggleFullscreen(false);
    setDetached(true);
    const ok = await openDetachedPreview(`${project.name} — Preview`);
    if (!ok) {
      setDetached(false);
      toast('Não foi possível abrir a janela de preview externa.', 'error');
      return;
    }
    toast('Preview destacado: arraste a janela para o outro monitor (tela cheia automática com 2 monitores).', 'ok');
  };

  const handleDock = async () => {
    setDetached(false);
    await closeDetachedPreview();
  };

  // ------------------------------------------------------------ fullscreen
  const toggleFullscreen = async (next = !useUiStore.getState().previewFullscreen) => {
    setFullscreen(next);
    await setElementFullscreen(stageRef.current, next);
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target;
      if (target instanceof Element && target.closest('input, textarea, select, [contenteditable="true"]')) return;
      if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
      const ui = useUiStore.getState();
      if ((event.key.toLowerCase() !== 'f' && event.key !== 'F11') || ui.previewDetached ||
          ui.settingsOpen || ui.exportOpen || ui.projectsOpen || ui.aiOpen ||
          ui.voiceoverOpen || ui.supportOpen) return;
      event.preventDefault();
      void toggleFullscreen();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [setFullscreen]);

  // ------------------------------------------------------ pointer handling
  const toNormalizedPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
    };
  };

  const beginOverlayDrag = (
    event: React.PointerEvent<HTMLElement>, clip: TimelineClip, mode: 'overlay' | 'mask' | 'scale' | 'rotate',
  ) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const st = useEditorStore.getState();
    const playhead = st.playhead;
    const time = clipTime(clip, playhead);
    const transform = evaluateTransform(clip, time);
    const position = mode === 'mask' ? evaluateMaskAtTime(clip.mask, time) : transform;
    const rect = canvas.getBoundingClientRect();
    const bounds = getPreviewElementBounds(clip, playhead, rect.width, rect.height);
    const centerX = rect.left + (bounds?.x ?? rect.width / 2);
    const centerY = rect.top + (bounds?.y ?? rect.height / 2);
    const subtitleDefault = mode === 'overlay' && clip.kind === 'subtitle' && !clip.transformKeyframes?.length && position.y === 0;
    if (st.playing) st.setPlaying(false);
    event.currentTarget.setPointerCapture(event.pointerId);
    draggingOverlayRef.current = {
      clipId: clip.id, mode, pointerId: event.pointerId,
      startClientX: event.clientX, startClientY: event.clientY,
      origX: position.x, origY: subtitleDefault ? 68 : position.y,
      centerX, centerY, initialScale: transform.scale, rotation: transform.rotation,
      lastAngle: Math.atan2(event.clientY - centerY, event.clientX - centerX),
      kfBefore: clip.mask.keyframes?.length ?? 0, moved: false,
    };
  };

  const pickElement = (st: ReturnType<typeof useEditorStore.getState>, x: number, y: number, rect: DOMRect) => {
    const order = new Map(st.project.tracks.map((track, index) => [
      track.id, track.hidden || track.locked ? undefined : getTrackVisualOrder(track, index),
    ]));
    let picked: TimelineClip | undefined;
    let trackOrder = -Infinity;
    let kindOrder = -Infinity;
    for (const clip of st.project.clips) {
      const rank = order.get(clip.trackId);
      if (rank === undefined || rank < trackOrder || !canEditVisualAt(clip, st.playhead)) continue;
      const kind = getClipKindRank(clip.kind);
      if (rank === trackOrder && kind < kindOrder) continue;
      const bounds = getPreviewElementBounds(clip, st.playhead, rect.width, rect.height);
      if (!bounds) continue;
      const dx = x - bounds.x;
      const dy = y - bounds.y;
      const radians = bounds.rotation * Math.PI / 180;
      const localX = dx * Math.cos(radians) + dy * Math.sin(radians);
      const localY = -dx * Math.sin(radians) + dy * Math.cos(radians);
      if (Math.abs(localX) > Math.max(10, bounds.width / 2) || Math.abs(localY) > Math.max(10, bounds.height / 2)) continue;
      picked = clip;
      trackOrder = rank;
      kindOrder = kind;
    }
    return picked;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const picker = useUiStore.getState().eyedropper;
    if (picker) {
      const cv = e.currentTarget;
      const r = cv.getBoundingClientRect();
      const x = Math.round(((e.clientX - r.left) / Math.max(1, r.width)) * cv.width);
      const y = Math.round(((e.clientY - r.top) / Math.max(1, r.height)) * cv.height);
      try {
        const px = cv.getContext('2d')?.getImageData(Math.max(0, x - 2), Math.max(0, y - 2), 5, 5).data;
        if (px) {
          let rr = 0;
          let gg = 0;
          let bb = 0;
          const n = px.length / 4;
          for (let i = 0; i < px.length; i += 4) {
            rr += px[i];
            gg += px[i + 1];
            bb += px[i + 2];
          }
          picker(rgbToHex(rr / n, gg / n, bb / n));
        }
      } catch {
        /* ignore */
      }
      useUiStore.getState().setEyedropper(null);
      return;
    }
    if (drawBrush.active) {
      e.currentTarget.setPointerCapture(e.pointerId);
      const pt = toNormalizedPoint(e);
      activeStrokeRef.current = {
        id: `str_${Date.now()}`,
        tool: drawBrush.tool,
        color: drawBrush.color,
        width: drawBrush.width,
        points: [pt],
      };
      engine.markDirty();
      setStrokeTick((n) => n + 1);
      return;
    }

    if (e.button !== 0 || !e.isPrimary) return;
    const movingMask = useUiStore.getState().inspectorTab === 'mask';
    const st = useEditorStore.getState();
    const selected = st.project.clips.find(item => item.id === st.selectedClipId);
    const rect = e.currentTarget.getBoundingClientRect();
    const picked = movingMask ? undefined : pickElement(st, e.clientX - rect.left, e.clientY - rect.top, rect);
    const clip = picked ?? selected;
    if (!clip || !canEditVisualAt(clip, st.playhead)) return;
    const track = st.project.tracks.find(item => item.id === clip.trackId);
    if (track?.locked || track?.hidden || (movingMask && clip.mask.shape === 'none')) return;
    if (!picked && !movingMask && getPreviewElementBounds(clip, st.playhead, rect.width, rect.height)) return;
    if (picked && picked.id !== st.selectedClipId) st.selectClip(picked.id);
    beginOverlayDrag(e, clip, movingMask ? 'mask' : 'overlay');
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLElement>) => {
    const canvas = canvasRef.current;
    if (activeStrokeRef.current && e.currentTarget instanceof HTMLCanvasElement) {
      activeStrokeRef.current.points.push(toNormalizedPoint(e as React.PointerEvent<HTMLCanvasElement>));
      engine.markDirty();
      return;
    }
    const drag = draggingOverlayRef.current;
    if (drag && canvas && drag.pointerId === e.pointerId) {
      const rect = canvas.getBoundingClientRect();
      if (!drag.moved) {
        if (Math.hypot(e.clientX - drag.startClientX, e.clientY - drag.startClientY) < 2) return;
        useEditorStore.getState().pushHistory();
        drag.moved = true;
      }
      const dxPct = ((e.clientX - drag.startClientX) / rect.width) * 100;
      const dyPct = ((e.clientY - drag.startClientY) / rect.height) * 100;
      if (drag.mode === 'scale') {
        const distance = Math.hypot(e.clientX - drag.centerX, e.clientY - drag.centerY);
        const initial = Math.max(1, Math.hypot(drag.startClientX - drag.centerX, drag.startClientY - drag.centerY));
        updateClipTransform(drag.clipId, { scale: Math.max(0.05, Math.min(4, drag.initialScale * distance / initial)) });
      } else if (drag.mode === 'rotate') {
        const angle = Math.atan2(e.clientY - drag.centerY, e.clientX - drag.centerX);
        const delta = angle - drag.lastAngle;
        drag.lastAngle = angle;
        drag.rotation = Math.max(-360, Math.min(360, drag.rotation + Math.atan2(Math.sin(delta), Math.cos(delta)) * 180 / Math.PI));
        updateClipTransform(drag.clipId, { rotation: drag.rotation });
      } else if (drag.mode === 'mask') {
        updateClipMask(drag.clipId, {
          x: Math.max(0, Math.min(100, drag.origX + dxPct)),
          y: Math.max(0, Math.min(100, drag.origY + dyPct)),
        });
      } else {
        updateClipTransform(drag.clipId, {
          x: Math.max(-100, Math.min(100, drag.origX + dxPct * 2)),
          y: Math.max(-100, Math.min(100, drag.origY + dyPct * 2)),
        });
      }
      engine.markDirty();
    }
  };

  const handlePointerUp = () => {
    if (activeStrokeRef.current) {
      const finished = activeStrokeRef.current;
      activeStrokeRef.current = null;
      if (finished.points.length > 0) addDrawingStroke(finished);
      engine.markDirty();
      setStrokeTick((n) => n + 1);
    }
    const drag = draggingOverlayRef.current;
    if (drag && drag.mode === 'mask') {
      const st = useEditorStore.getState();
      const updated = st.project.clips.find((c) => c.id === drag.clipId);
      const afterKf = updated?.mask.keyframes?.length ?? 0;
      if (updated && afterKf > (drag.kfBefore ?? 0)) {
        const lt = Math.max(0, Math.min(updated.duration, st.playhead - updated.start));
        toast(`◆ Keyframe de máscara criado em ${lt.toFixed(2)}s (${afterKf} KF)`, 'ok');
      }
    }
    draggingOverlayRef.current = null;
  };

  const handleSnapshot = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    try {
      const dataUrl = captureCanvasSnapshot(canvas);
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = `${project.name || 'frame'}_${Math.round(useEditorStore.getState().playhead * 100)}.png`;
      a.click();
      toast(t('toast.snapshotSaved'), 'ok');
    } catch (err) {
      toast(t('toast.errorGeneric', { error: String(err) }), 'error');
    }
  };

  const totalDuration = getTotalDuration();
  const missingCount = project.assets.filter((a) => a.missing).length;

  const selectedTrack = selected && project.tracks.find((track) => track.id === selected.trackId);
  const element = selected && editTime !== null && !drawBrush.active && !eyedropperOn &&
    !selectedTrack?.hidden && !selectedTrack?.locked && canEditVisualAt(selected, editTime) ? selected : null;
  const bounds = element && getPreviewElementBounds(element, editTime!, project.width, project.height);
  const flipElement = (clip: TimelineClip, axis: 'flipH' | 'flipV') => {
    useEditorStore.getState().pushHistory();
    updateClipTransform(clip.id, { [axis]: !clip.transform[axis] });
    engine.markDirty();
  };

  return (
    <section ref={stageRef} className={`preview-stage ${fullscreen ? 'preview-fullscreen' : ''}`}>
      {!compact && !fullscreen && (
        <div className="preview-toolbar">
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <select
              className="select"
              style={{ width: 'auto', padding: '3px 8px', fontSize: 11.5 }}
              value={project.aspectRatio}
              onChange={(e) => setAspectRatio(e.target.value as AspectRatioId)}
              aria-label={t('utilities.aspectRatio')}
            >
              {ASPECT_RATIOS.map((ar) => (
                <option key={ar.id} value={ar.id}>
                  {ar.label} ({ar.width}×{ar.height})
                </option>
              ))}
            </select>
            <select
              className="select"
              style={{ width: 'auto', padding: '3px 8px', fontSize: 11.5 }}
              value={project.reframe ?? 'smart'}
              onChange={(e) => {
                const mode = e.target.value as NonNullable<typeof project.reframe>;
                setAspectRatio(project.aspectRatio, mode);
                toast(t(`reframe.toast.${mode}`), 'ok');
              }}
              aria-label={t('reframe.title')}
              title={t('reframe.hint')}
            >
              <option value="smart">{t('reframe.smart')}</option>
              <option value="fill">{t('reframe.fill')}</option>
              <option value="fit">{t('reframe.fit')}</option>
              <option value="blur">{t('reframe.blur')}</option>
              <option value="keep">{t('reframe.keep')}</option>
            </select>
            <span className="pv-fps" style={{ fontSize: 11, color: 'var(--text-muted)' }}>{project.fps} FPS</span>
            <select
              className="select"
              style={{ width: 'auto', padding: '3px 7px', fontSize: 11 }}
              value={previewQuality}
              onChange={(e) =>
                useEditorStore.getState().updateHardwareSettings({
                  previewQuality: e.target.value as 'quarter' | 'half' | 'full',
                })
              }
              title={t('settings.previewQuality')}
              aria-label={t('settings.previewQuality')}
            >
              <option value="quarter">25% Ultra</option>
              <option value="half">50% Leve</option>
              <option value="full">100% Full</option>
            </select>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button
              className={`tl-tool-btn ${drawBrush.active ? 'active' : ''}`}
              onClick={() => setDrawBrush({ active: !drawBrush.active })}
              title={t('draw.toggle')}
            >
              <Pencil size={13} /> <span className="pv-label">{t('draw.title')}</span>
            </button>
            <button
              className="icon-btn"
              style={{ width: 28, height: 28 }}
              onClick={handleSnapshot}
              title={t('utilities.snapshot')}
            >
              <Camera size={14} />
            </button>
            {canDetachPreview() && (
              <button
                className={`icon-btn ${detached ? 'active' : ''}`}
                style={{ width: 28, height: 28 }}
                onClick={() => void (detached ? handleDock() : handleDetach())}
                title={detached ? 'Recolher preview para o editor' : 'Destacar preview (2º monitor)'}
              >
                {detached ? <PanelTopClose size={14} /> : <MonitorUp size={14} />}
              </button>
            )}
            <button
              className="icon-btn"
              style={{ width: 28, height: 28 }}
              onClick={() => void toggleFullscreen()}
              title="Tela cheia (Esc para sair)"
            >
              <Maximize2 size={14} />
            </button>
          </div>
        </div>
      )}

      <div className="canvas-viewport" ref={viewportRef}>
        {detached && (
          <button className="preview-detached-badge" onClick={() => void handleDock()} title="Recolher preview para o editor">
            <MonitorUp size={12} /> Também na janela externa
          </button>
        )}
        {(
          <>
            {drawBrush.active && (
              <div className="draw-floating-bar">
                {(['pen', 'highlighter', 'neon', 'eraser'] as const).map((tool) => (
                  <button
                    key={tool}
                    className={`icon-btn ${drawBrush.tool === tool ? 'active' : ''}`}
                    style={{ width: 28, height: 28 }}
                    onClick={() => setDrawBrush({ tool })}
                    title={tool}
                  >
                    {tool === 'pen' && <Pencil size={13} />}
                    {tool === 'highlighter' && <Highlighter size={13} />}
                    {tool === 'neon' && <Zap size={13} />}
                    {tool === 'eraser' && <Eraser size={13} />}
                  </button>
                ))}
                <input
                  type="color"
                  value={drawBrush.color}
                  onChange={(e) => setDrawBrush({ color: e.target.value })}
                  style={{ width: 24, height: 24, border: 'none', background: 'transparent', cursor: 'pointer' }}
                />
                <input
                  type="range"
                  min={2}
                  max={28}
                  value={drawBrush.width}
                  onChange={(e) => setDrawBrush({ width: Number(e.target.value) })}
                  style={{ width: 64 }}
                />
                <button className="icon-btn" style={{ width: 26, height: 26 }} onClick={undoLastDrawingStroke} title={t('topbar.undo')}>
                  <Undo2 size={13} />
                </button>
                <button
                  className="icon-btn"
                  style={{ width: 26, height: 26 }}
                  onClick={() => setDrawBrush({ active: false })}
                  title={t('common.close')}
                >
                  <X size={13} />
                </button>
              </div>
            )}

            {missingCount > 0 && !fullscreen && (
              <div className="preview-missing-chip" title="Abra a aba Mídia e use Reconectar">
                {missingCount} mídia(s) offline
              </div>
            )}

            {(compact || fullscreen) && (
              <button
                className="icon-btn preview-fs-btn"
                onClick={() => void toggleFullscreen()}
                title={fullscreen ? 'Sair da tela cheia (Esc)' : 'Tela cheia'}
              >
                {fullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
              </button>
            )}

            <div
              className={`stage-canvas-wrap ${drawBrush.active ? 'drawing-active' : ''}`}
              onDoubleClick={(event) => {
                if (event.target === canvasRef.current && !drawBrush.active && !eyedropperOn) void toggleFullscreen();
              }}
            >
              <canvas
                ref={canvasRef}
                style={selectedClipId || drawBrush.active ? { touchAction: 'none' } : undefined}
                className={eyedropperOn ? 'eyedropper-on' : undefined}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={(event) => {
                  if (draggingOverlayRef.current) handlePointerMove(event);
                  handlePointerUp();
                }}
                onPointerCancel={handlePointerUp}
                onLostPointerCapture={handlePointerUp}
              />
              {element && bounds && (
                <div
                  className="preview-transform-box"
                  style={{
                    left: `${bounds.x / project.width * 100}%`,
                    top: `${bounds.y / project.height * 100}%`,
                    width: `${bounds.width / project.width * 100}%`,
                    height: `${bounds.height / project.height * 100}%`,
                    transform: `translate(-50%, -50%) rotate(${bounds.rotation}deg)`,
                  }}
                >
                  {(['scale', 'rotate'] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      className={`preview-transform-handle ${mode}`}
                      title={t(mode === 'scale' ? 'inspector.scale' : 'inspector.rotation')}
                      aria-label={t(mode === 'scale' ? 'inspector.scale' : 'inspector.rotation')}
                      onPointerDown={(event) => {
                        if (event.button === 0 && event.isPrimary) beginOverlayDrag(event, element, mode);
                      }}
                      onPointerMove={handlePointerMove}
                      onPointerUp={(event) => { handlePointerMove(event); handlePointerUp(); }}
                      onPointerCancel={handlePointerUp}
                      onLostPointerCapture={handlePointerUp}
                      onClick={(event) => {
                        if (event.detail !== 0) return;
                        const transform = evaluateTransform(element, clipTime(element, editTime!));
                        useEditorStore.getState().pushHistory();
                        updateClipTransform(element.id, mode === 'scale'
                          ? { scale: Math.min(4, transform.scale + 0.1) }
                          : { rotation: transform.rotation >= 360 ? 15 : transform.rotation + 15 });
                      }}
                    >
                      {mode === 'scale' ? <Scaling size={14} /> : <RotateCw size={14} />}
                    </button>
                  ))}
                  <div className="preview-transform-flips">
                    <button type="button" title={t('inspector.flipH')} aria-label={t('inspector.flipH')}
                      aria-pressed={Boolean(element.transform.flipH)} onClick={() => flipElement(element, 'flipH')}>
                      <FlipHorizontal2 size={14} />
                    </button>
                    <button type="button" title={t('inspector.flipV')} aria-label={t('inspector.flipV')}
                      aria-pressed={Boolean(element.transform.flipV)} onClick={() => flipElement(element, 'flipV')}>
                      <FlipVertical2 size={14} />
                    </button>
                  </div>
                </div>
              )}
            </div>
          </>
        )}
      </div>

      <div className="transport-bar">
        <div className="timecode">
          <PreviewTimecode fps={project.fps} duration={totalDuration} />
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button className="icon-btn" onClick={() => setPlayhead(0)} title={t('transport.start')}>
            <ChevronFirst size={15} />
          </button>
          <button className="icon-btn" onClick={() => stepFrames(-1)} title={t('transport.prevFrame')}>
            <ChevronLeft size={15} />
          </button>
          <button className="play-btn-hero" onClick={togglePlay} title={t('transport.playPause')}>
            {playing ? <Pause size={17} fill="currentColor" /> : <Play size={17} fill="currentColor" style={{ marginLeft: 2 }} />}
          </button>
          <button className="icon-btn" onClick={() => stepFrames(1)} title={t('transport.nextFrame')}>
            <ChevronRight size={15} />
          </button>
          <button className="icon-btn" onClick={() => setPlayhead(totalDuration)} title={t('transport.end')}>
            <ChevronLast size={15} />
          </button>
        </div>

        <div className="hide-sm pv-clipcount" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
          {project.clips.length} {t('timeline.clipsCount')}
        </div>
      </div>
    </section>
  );
};
