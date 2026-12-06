import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  ChevronFirst,
  ChevronLast,
  ChevronLeft,
  ChevronRight,
  Eraser,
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
import { captureCanvasSnapshot, evaluateMaskAtTime } from '../lib/compositor';
import { rgbToHex } from '../lib/chromaKey';
import { usePlaybackEngine } from '../lib/usePlaybackEngine';
import {
  canDetachPreview,
  closeDetachedPreview,
  openDetachedPreview,
  openPreviewChannel,
  setElementFullscreen,
} from '../lib/previewSync';
import type { AspectRatioId, DrawingStroke } from '../types/editor';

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
  const playing = useEditorStore((s) => s.playing);
  const selectedClipId = useEditorStore((s) => s.selectedClipId);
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
    mode: 'overlay' | 'mask';
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
    kfBefore?: number;
  } | null>(null);
  const [, setStrokeTick] = useState(0);

  const engine = usePlaybackEngine({
    canvasRef,
    viewportRef,
    isClockMaster: true,
    withAudio: true,
    renderEnabled: !detached,
    selectedClipId,
    activeStrokeRef,
    onUndecodable: (assetId) => void ensurePlayable(assetId, 'compat'),
    prepareProxy: (assetId) => ensurePlayable(assetId, 'proxy'),
  });

  // ------------------------------------------- detached preview (2nd monitor)
  useEffect(() => {
    if (!detached) return;
    const channel = openPreviewChannel((msg) => {
      const st = useEditorStore.getState();
      if (msg.type === 'hello') {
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
  const toggleFullscreen = async (next = !fullscreen) => {
    setFullscreen(next);
    await setElementFullscreen(stageRef.current, next);
  };

  useEffect(() => {
    if (!fullscreen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        void toggleFullscreen(false);
      }
    };
    const onFsChange = () => {
      if (!document.fullscreenElement && useUiStore.getState().previewFullscreen) {
        void toggleFullscreen(false);
      }
    };
    window.addEventListener('keydown', onKey, true);
    document.addEventListener('fullscreenchange', onFsChange);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      document.removeEventListener('fullscreenchange', onFsChange);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fullscreen]);

  // Find active masked clip under playhead (preferring selected clip) for direct mask dragging
  const resolveDraggableMaskClip = () => {
    const st = useEditorStore.getState();
    const tNow = st.playhead;
    const sel = st.selectedClipId ? st.project.clips.find((c) => c.id === st.selectedClipId) : undefined;
    if (sel && sel.mask.shape !== 'none' && tNow >= sel.start - 0.05 && tNow <= sel.start + sel.duration + 0.05) {
      return sel;
    }
    // Check topmost visual clip currently under playhead with an active mask
    const under = st.project.clips.filter(
      (c) =>
        c.mask.shape !== 'none' &&
        !['audio', 'voiceover', 'sfx'].includes(c.kind) &&
        tNow >= c.start &&
        tNow <= c.start + c.duration,
    );
    if (under.length > 0) return under[under.length - 1];
    if (sel && sel.mask.shape !== 'none') return sel;
    return undefined;
  };

  // ------------------------------------------------------ pointer handling
  const toNormalizedPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
    };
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

    const uiTab = useUiStore.getState().inspectorTab;
    const st = useEditorStore.getState();
    const selClip = selectedClipId ? project.clips.find((c) => c.id === selectedClipId) : undefined;
    const maskClip = resolveDraggableMaskClip();

    // Drag mask whenever inspector is on Mask tab OR an active masked video/image clip is under playhead
    const shouldDragMask =
      Boolean(maskClip) &&
      (uiTab === 'mask' ||
        !selClip ||
        !['text', 'subtitle', 'sticker', 'icon', 'shape'].includes(selClip.kind));

    if (shouldDragMask && maskClip) {
      e.currentTarget.setPointerCapture(e.pointerId);
      if (st.selectedClipId !== maskClip.id) st.selectClip(maskClip.id);
      st.pushHistory();
      const localTime = Math.max(0, Math.min(maskClip.duration, st.playhead - maskClip.start));
      const evalMask = evaluateMaskAtTime(maskClip.mask, localTime);
      draggingOverlayRef.current = {
        clipId: maskClip.id,
        mode: 'mask',
        startClientX: e.clientX,
        startClientY: e.clientY,
        origX: evalMask.x,
        origY: evalMask.y,
        kfBefore: maskClip.mask.keyframes?.length ?? 0,
      };
      return;
    }

    if (selClip && ['text', 'subtitle', 'sticker', 'icon', 'shape'].includes(selClip.kind)) {
      e.currentTarget.setPointerCapture(e.pointerId);
      st.pushHistory();
      draggingOverlayRef.current = {
        clipId: selClip.id,
        mode: 'overlay',
        startClientX: e.clientX,
        startClientY: e.clientY,
        origX: selClip.transform.x,
        origY: selClip.transform.y,
      };
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (activeStrokeRef.current) {
      activeStrokeRef.current.points.push(toNormalizedPoint(e));
      engine.markDirty();
      return;
    }
    const drag = draggingOverlayRef.current;
    if (drag && canvasRef.current) {
      const rect = canvasRef.current.getBoundingClientRect();
      const dxPct = ((e.clientX - drag.startClientX) / rect.width) * 100;
      const dyPct = ((e.clientY - drag.startClientY) / rect.height) * 100;
      if (drag.mode === 'mask') {
        updateClipMask(drag.clipId, {
          x: Math.round(Math.max(0, Math.min(100, drag.origX + dxPct))),
          y: Math.round(Math.max(0, Math.min(100, drag.origY + dyPct))),
        });
        engine.markDirty();
      } else {
        updateClipTransform(drag.clipId, {
          x: Math.round(Math.max(-90, Math.min(90, drag.origX + dxPct))),
          y: Math.round(Math.max(-90, Math.min(90, drag.origY + dyPct))),
        });
        engine.markDirty();
      }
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
            <span className="pv-fps" style={{ fontSize: 11, color: 'var(--text-muted)' }}>{project.fps} FPS</span>
            <select
              className="select"
              style={{ width: 'auto', padding: '3px 7px', fontSize: 11 }}
              value={useEditorStore((s) => s.settings.hardware.previewQuality)}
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
              disabled={detached}
            >
              <Pencil size={13} /> <span className="pv-label">{t('draw.title')}</span>
            </button>
            <button
              className="icon-btn"
              style={{ width: 28, height: 28 }}
              onClick={handleSnapshot}
              title={t('utilities.snapshot')}
              disabled={detached}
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
              disabled={detached}
            >
              <Maximize2 size={14} />
            </button>
          </div>
        </div>
      )}

      <div className="canvas-viewport" ref={viewportRef}>
        {detached ? (
          <div className="preview-detached-placeholder">
            <MonitorUp size={34} color="var(--accent)" />
            <strong>Preview em janela externa</strong>
            <span>O vídeo está sendo exibido na janela destacada (ideal no segundo monitor).</span>
            <button className="btn primary sm" onClick={() => void handleDock()}>
              <PanelTopClose size={13} /> Recolher para o editor
            </button>
          </div>
        ) : (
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
              style={{ aspectRatio: `${project.width} / ${project.height}` }}
              onDoubleClick={() => {
                if (!drawBrush.active) void toggleFullscreen();
              }}
            >
              <canvas
                ref={canvasRef}
                className={eyedropperOn ? 'eyedropper-on' : undefined}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
              />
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
