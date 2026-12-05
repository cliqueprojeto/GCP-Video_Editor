import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  ChevronFirst,
  ChevronLast,
  ChevronLeft,
  ChevronRight,
  Eraser,
  Highlighter,
  Pause,
  Pencil,
  Play,
  Sparkles,
  Undo2,
  X,
} from 'lucide-react';
import { useEditorStore } from '../store/editorStore';
import { useUiStore, toast } from '../store/uiStore';
import { useT } from '../i18n';
import { ASPECT_RATIOS } from '../lib/presets';
import { captureCanvasSnapshot, renderFrame } from '../lib/compositor';
import { audioEngine } from '../lib/audioEngine';
import type { AspectRatioId, DrawingStroke } from '../types/editor';

function formatTimecode(sec: number, fps = 30): string {
  const safe = Math.max(0, sec);
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  const frames = Math.floor((safe - Math.floor(safe)) * fps);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}:${String(frames).padStart(2, '0')}`;
}

export const PreviewStage: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const { t } = useT();
  const project = useEditorStore((s) => s.project);
  const playhead = useEditorStore((s) => s.playhead);
  const playing = useEditorStore((s) => s.playing);
  const selectedClipId = useEditorStore((s) => s.selectedClipId);
  const previewQuality = useEditorStore((s) => s.settings.hardware.previewQuality);
  const setPlayhead = useEditorStore((s) => s.setPlayhead);
  const setPlaying = useEditorStore((s) => s.setPlaying);
  const togglePlay = useEditorStore((s) => s.togglePlay);
  const stepFrames = useEditorStore((s) => s.stepFrames);
  const setAspectRatio = useEditorStore((s) => s.setAspectRatio);
  const addDrawingStroke = useEditorStore((s) => s.addDrawingStroke);
  const undoLastDrawingStroke = useEditorStore((s) => s.undoLastDrawingStroke);
  const updateClipTransform = useEditorStore((s) => s.updateClipTransform);
  const getTotalDuration = useEditorStore((s) => s.getTotalDuration);

  const drawBrush = useUiStore((s) => s.drawBrush);
  const setDrawBrush = useUiStore((s) => s.setDrawBrush);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const mediaMapRef = useRef<Map<string, HTMLVideoElement | HTMLImageElement | HTMLAudioElement>>(new Map());
  const activeStrokeRef = useRef<DrawingStroke | null>(null);
  const draggingOverlayRef = useRef<{
    clipId: string;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
  } | null>(null);
  const [, setStrokeTick] = useState(0);
  const [mediaTick, setMediaTick] = useState(0);

  // Sync HTMLMediaElement / HTMLImageElement cache for all project assets
  useEffect(() => {
    const map = mediaMapRef.current;
    const validIds = new Set(project.assets.map((a) => a.id));
    for (const [id, el] of map.entries()) {
      if (!validIds.has(id)) {
        if (el instanceof HTMLMediaElement) {
          el.pause();
          el.src = '';
        }
        map.delete(id);
      }
    }
    for (const asset of project.assets) {
      if (map.has(asset.id)) continue;
      if (asset.kind === 'image') {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => setMediaTick((n) => n + 1);
        img.src = asset.src;
        map.set(asset.id, img);
      } else if (asset.kind === 'video') {
        const vid = document.createElement('video');
        vid.crossOrigin = 'anonymous';
        vid.playsInline = true;
        vid.preload = 'auto';
        vid.muted = true; // Web Audio graph or direct audio handles sound cleanly
        vid.onloadeddata = () => setMediaTick((n) => n + 1);
        vid.onseeked = () => setMediaTick((n) => n + 1);
        vid.src = asset.src;
        map.set(asset.id, vid);
      } else if (asset.kind === 'audio') {
        const aud = document.createElement('audio');
        aud.crossOrigin = 'anonymous';
        aud.preload = 'auto';
        aud.src = asset.src;
        map.set(asset.id, aud);
      }
    }
  }, [project.assets]);

  // Real-time playback clock & audio synchronization
  useEffect(() => {
    if (!playing) {
      for (const el of mediaMapRef.current.values()) {
        if (el instanceof HTMLMediaElement && !el.paused) el.pause();
      }
      return;
    }

    let raf = 0;
    let lastTs = performance.now();
    const totalDur = getTotalDuration();

    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - lastTs) / 1000);
      lastTs = now;
      const state = useEditorStore.getState();
      const nextTime = state.playhead + dt;
      if (nextTime >= totalDur) {
        state.setPlayhead(0);
        state.setPlaying(false);
        return;
      }
      state.setPlayhead(nextTime);

      // Sync active video & audio elements + Web Audio DSP
      const soloActive = state.project.tracks.some((tr) => tr.solo);
      for (const clip of state.project.clips) {
        if (!clip.assetId) continue;
        const el = mediaMapRef.current.get(clip.assetId);
        if (!(el instanceof HTMLMediaElement)) continue;
        const track = state.project.tracks.find((tr) => tr.id === clip.trackId);
        const audible =
          track &&
          !track.muted &&
          (!soloActive || track.solo) &&
          !clip.audio.muted &&
          nextTime >= clip.start &&
          nextTime <= clip.start + clip.duration;
        const visible = nextTime >= clip.start && nextTime <= clip.start + clip.duration;

        if (visible) {
          const targetMediaTime = clip.frozen
            ? clip.trimStart
            : Math.max(0, clip.trimStart + (nextTime - clip.start) * clip.speed);
          if (Math.abs(el.currentTime - targetMediaTime) > 0.25) {
            try {
              el.currentTime = targetMediaTime;
            } catch {
              /* ignore seek error before metadata */
            }
          }
          el.playbackRate = Math.max(0.25, Math.min(4, clip.speed || 1));
          el.muted = !audible;
          el.volume = audible ? Math.max(0, Math.min(1, clip.audio.volume * (track?.volume ?? 1))) : 0;
          if (audible) {
            try {
              audioEngine.attachMediaElement(clip.id, el, clip.audio);
              audioEngine.updateClipDsp(clip.id, clip.audio, track?.volume ?? 1);
            } catch {
              /* fallback to native volume */
            }
          }
          if (el.paused && !clip.frozen) {
            void el.play().catch(() => {});
          }
        } else if (!el.paused) {
          el.pause();
        }
      }

      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, getTotalDuration]);

  const getVisualMap = (): Map<string, HTMLVideoElement | HTMLImageElement> => {
    const visual = new Map<string, HTMLVideoElement | HTMLImageElement>();
    for (const [k, v] of mediaMapRef.current.entries()) {
      if (v instanceof HTMLVideoElement || v instanceof HTMLImageElement) {
        visual.set(k, v);
      }
    }
    return visual;
  };

  // Render composite frame whenever playhead, project, or active drawing stroke changes
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const scaleFactor = previewQuality === 'quarter' ? 0.45 : previewQuality === 'half' ? 0.65 : 0.85;
    const w = Math.max(320, Math.round(project.width * scaleFactor));
    const h = Math.max(180, Math.round(project.height * scaleFactor));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }

    // When scrubbed while paused, seek video elements so exact frame is visible
    if (!playing) {
      for (const clip of project.clips) {
        if (clip.kind !== 'video' || !clip.assetId) continue;
        if (playhead >= clip.start && playhead <= clip.start + clip.duration) {
          const el = mediaMapRef.current.get(clip.assetId);
          if (el instanceof HTMLVideoElement) {
            const target = clip.frozen
              ? clip.trimStart
              : Math.max(0, clip.trimStart + (playhead - clip.start) * clip.speed);
            if (Math.abs(el.currentTime - target) > 0.08 && el.readyState >= 1) {
              try {
                el.currentTime = target;
              } catch {
                /* ignore */
              }
            }
          }
        }
      }
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    renderFrame(ctx, project, playhead, getVisualMap(), {
      selectedClipId: selectedClipId ?? undefined,
      activeStroke: activeStrokeRef.current ?? undefined,
    });
  }, [project, playhead, playing, selectedClipId, previewQuality, drawBrush, mediaTick]);

  const toNormalizedPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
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
      setStrokeTick((n) => n + 1);
      return;
    }

    // Direct canvas drag for selected overlay clip (text, subtitle, sticker, icon, shape)
    if (selectedClipId) {
      const clip = project.clips.find((c) => c.id === selectedClipId);
      if (clip && ['text', 'subtitle', 'sticker', 'icon', 'shape'].includes(clip.kind)) {
        e.currentTarget.setPointerCapture(e.pointerId);
        draggingOverlayRef.current = {
          clipId: clip.id,
          startClientX: e.clientX,
          startClientY: e.clientY,
          origX: clip.transform.x,
          origY: clip.transform.y,
        };
      }
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (activeStrokeRef.current) {
      const pt = toNormalizedPoint(e);
      activeStrokeRef.current.points.push(pt);
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (ctx) {
        renderFrame(ctx, project, playhead, getVisualMap(), {
          selectedClipId: selectedClipId ?? undefined,
          activeStroke: activeStrokeRef.current,
        });
      }
      return;
    }

    if (draggingOverlayRef.current && canvasRef.current) {
      const rect = canvasRef.current.getBoundingClientRect();
      const dxPct = ((e.clientX - draggingOverlayRef.current.startClientX) / rect.width) * 100;
      const dyPct = ((e.clientY - draggingOverlayRef.current.startClientY) / rect.height) * 100;
      updateClipTransform(draggingOverlayRef.current.clipId, {
        x: Math.round(Math.max(-90, Math.min(90, draggingOverlayRef.current.origX + dxPct))),
        y: Math.round(Math.max(-90, Math.min(90, draggingOverlayRef.current.origY + dyPct))),
      });
    }
  };

  const handlePointerUp = () => {
    if (activeStrokeRef.current) {
      const finished = activeStrokeRef.current;
      activeStrokeRef.current = null;
      if (finished.points.length > 0) {
        addDrawingStroke(finished);
      }
      setStrokeTick((n) => n + 1);
    }
    draggingOverlayRef.current = null;
  };

  const handleSnapshot = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dataUrl = captureCanvasSnapshot(canvas);
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `${project.name || 'frame'}_${Math.round(playhead * 100)}.png`;
    a.click();
    toast(t('toast.snapshotSaved'), 'ok');
  };

  const totalDuration = getTotalDuration();

  return (
    <section className="preview-stage">
      {!compact && (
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
            <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
              {project.fps} FPS
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button
              className={`tl-tool-btn ${drawBrush.active ? 'active' : ''}`}
              onClick={() => setDrawBrush({ active: !drawBrush.active })}
              title={t('draw.toggle')}
            >
              <Pencil size={13} /> {t('draw.title')}
            </button>
            <button
              className="icon-btn"
              style={{ width: 28, height: 28 }}
              onClick={handleSnapshot}
              title={t('utilities.snapshot')}
            >
              <Camera size={14} />
            </button>
          </div>
        </div>
      )}

      <div className="canvas-viewport">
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
                {tool === 'neon' && <Sparkles size={13} />}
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
            <button
              className="icon-btn"
              style={{ width: 26, height: 26 }}
              onClick={undoLastDrawingStroke}
              title={t('topbar.undo')}
            >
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

        <div
          className={`stage-canvas-wrap ${drawBrush.active ? 'drawing-active' : ''}`}
          style={{ aspectRatio: `${project.width} / ${project.height}` }}
        >
          <canvas
            ref={canvasRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
          />
        </div>
      </div>

      <div className="transport-bar">
        <div className="timecode">
          {formatTimecode(playhead, project.fps)} <span>/ {formatTimecode(totalDuration, project.fps)}</span>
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

        <div className="hide-sm" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
          {project.clips.length} {t('timeline.clipsCount')}
        </div>
      </div>
    </section>
  );
};
