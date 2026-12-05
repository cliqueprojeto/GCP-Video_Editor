import React, { useRef } from 'react';
import {
  Bookmark,
  Copy,
  Eye,
  EyeOff,
  Film,
  FoldHorizontal,
  Lock,
  Magnet,
  Maximize2,
  Mic,
  Music,
  Plus,
  Scissors,
  Subtitles,
  Trash2,
  Type,
  Unlock,
  Volume2,
  VolumeX,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useEditorStore } from '../store/editorStore';
import { useUiStore, toast } from '../store/uiStore';
import { useT } from '../i18n';
import type { TimelineClip, TrackKind } from '../types/editor';

function formatRulerTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const Timeline: React.FC = () => {
  const { t } = useT();
  const project = useEditorStore((s) => s.project);
  const playhead = useEditorStore((s) => s.playhead);
  const zoom = useEditorStore((s) => s.zoomPxPerSec);
  const snapEnabled = useEditorStore((s) => s.snapEnabled);
  const selectedClipId = useEditorStore((s) => s.selectedClipId);
  const setPlayhead = useEditorStore((s) => s.setPlayhead);
  const setZoom = useEditorStore((s) => s.setZoom);
  const toggleSnap = useEditorStore((s) => s.toggleSnap);
  const selectClip = useEditorStore((s) => s.selectClip);
  const splitAtPlayhead = useEditorStore((s) => s.splitAtPlayhead);
  const deleteClip = useEditorStore((s) => s.deleteClip);
  const rippleDeleteClip = useEditorStore((s) => s.rippleDeleteClip);
  const duplicateClip = useEditorStore((s) => s.duplicateClip);
  const moveClip = useEditorStore((s) => s.moveClip);
  const trimClipLeft = useEditorStore((s) => s.trimClipLeft);
  const trimClipRight = useEditorStore((s) => s.trimClipRight);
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

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const headerListRef = useRef<HTMLDivElement | null>(null);

  const totalDuration = Math.max(20, getTotalDuration() + 8);
  const canvasWidth = Math.max(820, Math.ceil(totalDuration * zoom));

  const scrubFromClientX = (clientX: number) => {
    const el = scrollRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const x = clientX - rect.left + el.scrollLeft;
    setPlayhead(Math.max(0, x / zoom));
  };

  const handleRulerPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    scrubFromClientX(e.clientX);
    const onMove = (ev: PointerEvent) => scrubFromClientX(ev.clientX);
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const startClipDrag = (e: React.PointerEvent, clip: TimelineClip) => {
    e.stopPropagation();
    selectClip(clip.id);
    const track = project.tracks.find((tr) => tr.id === clip.trackId);
    if (track?.locked) return;
    pushHistory();
    const startX = e.clientX;
    const origStart = clip.start;
    const onMove = (ev: PointerEvent) => {
      const dx = (ev.clientX - startX) / zoom;
      moveClip(clip.id, Math.max(0, origStart + dx));
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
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
    const onMove = (ev: PointerEvent) => {
      const dt = (ev.clientX - startX) / zoom;
      if (edge === 'left') {
        trimClipLeft(clip.id, origStart + dt);
      } else {
        trimClipRight(clip.id, origEnd + dt);
      }
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const stepSec = zoom >= 120 ? 1 : zoom >= 50 ? 2 : zoom >= 28 ? 5 : 10;
  const ticks: number[] = [];
  for (let s = 0; s <= totalDuration; s += stepSec) ticks.push(s);

  const trackIcon = (kind: TrackKind) => {
    if (kind === 'video') return <Film size={12} color="#38bdf8" />;
    if (kind === 'overlay') return <Type size={12} color="#a855f7" />;
    if (kind === 'subtitle') return <Subtitles size={12} color="#ec4899" />;
    if (kind === 'voiceover') return <Mic size={12} color="#f97316" />;
    return <Music size={12} color="#10b981" />;
  };

  return (
    <section className="timeline-dock">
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
            disabled={!selectedClipId}
            onClick={() => duplicateClip()}
            title={t('timeline.duplicate')}
          >
            <Copy size={13} />
          </button>

          <button
            className="tl-tool-btn"
            disabled={!selectedClipId}
            onClick={() => deleteClip()}
            title={t('timeline.delete')}
          >
            <Trash2 size={13} />
          </button>

          <button
            className="tl-tool-btn hide-sm"
            disabled={!selectedClipId}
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
            className="tl-tool-btn"
            onClick={() => {
              addMarker();
              toast(t('toast.markerAdded'), 'info');
            }}
            title={t('timeline.addMarker')}
          >
            <Bookmark size={13} color="var(--gold)" />
          </button>

          <button
            className="tl-tool-btn rec-btn"
            onClick={() => openModal('voiceover', true)}
            title={t('voiceover.title')}
          >
            <Mic size={13} /> {t('timeline.voiceover')}
          </button>
        </div>

        <div className="timeline-tools-group">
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

          <button
            className="icon-btn"
            style={{ width: 26, height: 26 }}
            onClick={() => setZoom(zoom * 0.78)}
            title={t('timeline.zoomOut')}
          >
            <ZoomOut size={13} />
          </button>
          <input
            type="range"
            min={18}
            max={220}
            value={Math.round(zoom)}
            onChange={(e) => setZoom(Number(e.target.value))}
            style={{ width: 82 }}
            aria-label="Zoom"
          />
          <button
            className="icon-btn"
            style={{ width: 26, height: 26 }}
            onClick={() => setZoom(zoom * 1.28)}
            title={t('timeline.zoomIn')}
          >
            <ZoomIn size={13} />
          </button>
          <button
            className="icon-btn hide-sm"
            style={{ width: 26, height: 26 }}
            onClick={() => {
              const w = scrollRef.current?.clientWidth ?? 800;
              setZoom(Math.max(22, Math.min(180, (w - 40) / Math.max(8, getTotalDuration()))));
            }}
            title={t('timeline.fitView')}
          >
            <Maximize2 size={12} />
          </button>
        </div>
      </div>

      <div className="timeline-body">
        <div className="track-headers">
          <div className="ruler-corner">
            <span>{t('timeline.tracks')}</span>
            <span>{project.tracks.length}</span>
          </div>
          <div className="track-header-list" ref={headerListRef}>
            {project.tracks.map((track) => (
              <div key={track.id} className="track-header" style={{ height: track.height }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 5, minWidth: 0 }}>
                  {trackIcon(track.kind)}
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {track.name}
                  </span>
                </div>
                <div className="track-header-actions">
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
            ))}
          </div>
        </div>

        <div
          className="timeline-scroll"
          ref={scrollRef}
          onScroll={(e) => {
            if (headerListRef.current) {
              headerListRef.current.scrollTop = e.currentTarget.scrollTop;
            }
          }}
        >
          <div className="timeline-canvas" style={{ width: canvasWidth }}>
            <div className="time-ruler" onPointerDown={handleRulerPointerDown}>
              {ticks.map((sec) => (
                <div key={sec} className="ruler-tick" style={{ left: sec * zoom }}>
                  {formatRulerTime(sec)}
                </div>
              ))}
              {project.markers.map((m) => (
                <div
                  key={m.id}
                  className="ruler-marker"
                  style={{ left: m.time * zoom, background: m.color }}
                  title={`${m.label} (${m.time.toFixed(1)}s) — clique duplo para remover`}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    removeMarker(m.id);
                  }}
                  onClick={(e) => {
                    e.stopPropagation();
                    setPlayhead(m.time);
                  }}
                />
              ))}
            </div>

            {project.tracks.map((track) => {
              const laneClips = project.clips.filter((c) => c.trackId === track.id);
              return (
                <div
                  key={track.id}
                  className="track-lane"
                  style={{ height: track.height, opacity: track.hidden ? 0.45 : 1 }}
                  onClick={(e) => {
                    if (e.target === e.currentTarget) {
                      selectClip(null);
                      scrubFromClientX(e.clientX);
                    }
                  }}
                >
                  {laneClips.map((clip) => {
                    const asset = clip.assetId
                      ? project.assets.find((a) => a.id === clip.assetId)
                      : undefined;
                    const left = clip.start * zoom;
                    const width = Math.max(24, clip.duration * zoom);
                    const wave = asset?.waveform?.slice(0, 36);
                    return (
                      <div
                        key={clip.id}
                        className={`tl-clip kind-${clip.kind} ${selectedClipId === clip.id ? 'selected' : ''}`}
                        style={{ left, width }}
                        onPointerDown={(e) => startClipDrag(e, clip)}
                      >
                        <div
                          className="tl-trim-handle left"
                          onPointerDown={(e) => startTrim(e, clip, 'left')}
                        />
                        <div className="tl-clip-title">
                          {clip.transitionIn.type !== 'none' && (
                            <span
                              style={{
                                fontSize: 9,
                                padding: '1px 4px',
                                borderRadius: 4,
                                background: 'rgba(0,0,0,0.4)',
                              }}
                            >
                              FX
                            </span>
                          )}
                          <span>{clip.name}</span>
                        </div>
                        {wave && wave.length > 0 && (
                          <div className="tl-clip-wave">
                            {wave.map((v, idx) => (
                              <span key={idx} style={{ height: `${Math.max(15, Math.round(v * 100))}%` }} />
                            ))}
                          </div>
                        )}
                        <div
                          className="tl-trim-handle right"
                          onPointerDown={(e) => startTrim(e, clip, 'right')}
                        />
                      </div>
                    );
                  })}
                </div>
              );
            })}

            {/* Agulha de corte (Playhead Needle) */}
            <div className="playhead-needle" style={{ left: playhead * zoom }}>
              <div className="playhead-head" onPointerDown={handleRulerPointerDown} />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
