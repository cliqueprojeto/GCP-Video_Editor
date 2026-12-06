import React, { useCallback, useRef, useState } from 'react';
import { ClipContextMenu, type ClipMenuState } from './ClipContextMenu';
import {
  Bookmark,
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

const GROUP_COLORS = ['#f472b6', '#34d399', '#fbbf24', '#60a5fa', '#c084fc', '#fb923c', '#22d3ee'];
function groupColor(id: string): string {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0;
  return GROUP_COLORS[Math.abs(h) % GROUP_COLORS.length];
}

function formatRulerTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const Timeline: React.FC = () => {
  const { t, lang } = useT();
  const project = useEditorStore((s) => s.project);
  const workspaceMode = useEditorStore((s) => s.settings.mode);
  const playhead = useEditorStore((s) => s.playhead);
  const zoom = useEditorStore((s) => s.zoomPxPerSec);
  const snapEnabled = useEditorStore((s) => s.snapEnabled);
  const magneticGaps = useEditorStore((s) => s.magneticGaps);
  const selectedClipId = useEditorStore((s) => s.selectedClipId);
  const selectedClipIds = useEditorStore((s) => s.selectedClipIds);
  const toggleClipSelection = useEditorStore((s) => s.toggleClipSelection);
  const groupClips = useEditorStore((s) => s.groupClips);
  const ungroupClips = useEditorStore((s) => s.ungroupClips);
  const [menu, setMenu] = useState<ClipMenuState | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);
  const setPlayhead = useEditorStore((s) => s.setPlayhead);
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

  const openClipMenu = (clip: TimelineClip, x: number, y: number) => {
    selectClip(clip.id);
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
    // Ctrl/Cmd/Shift + click adds the clip to the multi-selection (to group or move together).
    if (e.ctrlKey || e.metaKey || e.shiftKey) {
      toggleClipSelection(clip.id);
      return;
    }
    selectClip(clip.id);
    const track = project.tracks.find((tr) => tr.id === clip.trackId);
    const startX = e.clientX;
    const startY = e.clientY;
    const origStart = clip.start;
    let moved = false;
    let cancelled = false;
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
    const onMove = (ev: PointerEvent) => {
      if (cancelled || track?.locked) return;
      const dist = Math.abs(ev.clientX - startX) + Math.abs(ev.clientY - startY);
      if (!moved) {
        if (dist < 6) return;
        moved = true;
        window.clearTimeout(longPress);
        pushHistory();
      }
      const dx = (ev.clientX - startX) / zoom;
      moveClip(clip.id, Math.max(0, origStart + dx));
    };
    const cleanup = () => {
      window.clearTimeout(longPress);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', cleanup);
      window.removeEventListener('pointercancel', cleanup);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', cleanup);
    window.addEventListener('pointercancel', cleanup);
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

          {selectedClipIds.length >= 2 && (
            <button
              className="tl-tool-btn active"
              onClick={() => {
                if (groupClips()) toast(t('ctx.grouped'), 'ok');
              }}
              title={t('ctx.groupN', { n: selectedClipIds.length })}
            >
              <Group size={13} /> {t('ctx.group')} ({selectedClipIds.length})
            </button>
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
                      : lang === 'es'
                        ? 'Magnético ON'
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
                className="tl-tool-btn"
                onClick={() => {
                  addMarker();
                  toast(t('toast.markerAdded'), 'info');
                }}
                title={t('timeline.addMarker')}
              >
                <Bookmark size={13} color="var(--gold)" />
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
                        className={`tl-clip kind-${clip.kind} ${selectedClipId === clip.id ? 'selected' : ''} ${
                          selectedClipIds.includes(clip.id) ? 'multi' : ''
                        } ${clip.groupId ? 'grouped' : ''}`}
                        style={{
                          left,
                          width,
                          ...(clip.groupId ? ({ '--group-color': groupColor(clip.groupId) } as React.CSSProperties) : {}),
                        }}
                        onPointerDown={(e) => startClipDrag(e, clip)}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          if (!menu) openClipMenu(clip, e.clientX, e.clientY);
                        }}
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
                          {clip.groupId && <Link2 size={10} className="tl-group-icon" />}
                          <span>{clip.name}</span>
                        </div>
                        {wave && wave.length > 0 && (
                          <div className="tl-clip-wave">
                            {wave.map((v, idx) => (
                              <span key={idx} style={{ height: `${Math.max(15, Math.round(v * 100))}%` }} />
                            ))}
                          </div>
                        )}
                        {clip.mask.shape !== 'none' && (clip.mask.keyframes?.length ?? 0) > 0 && (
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
                            {clip.mask.keyframes!.map((kf) => (
                              <button
                                key={kf.id}
                                type="button"
                                onClick={(ev) => {
                                  ev.stopPropagation();
                                  selectClip(clip.id);
                                  setPlayhead(clip.start + kf.time);
                                }}
                                title={`Keyframe máscara @ ${kf.time.toFixed(2)}s`}
                                style={{
                                  position: 'absolute',
                                  left: `${Math.max(2, Math.min(98, (kf.time / Math.max(0.1, clip.duration)) * 100))}%`,
                                  bottom: 1,
                                  width: 8,
                                  height: 8,
                                  transform: 'translateX(-50%) rotate(45deg)',
                                  background: '#fbbf24',
                                  border: '1px solid #090c11',
                                  borderRadius: 1,
                                  padding: 0,
                                  pointerEvents: 'auto',
                                  cursor: 'pointer',
                                }}
                              />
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
      {menu && <ClipContextMenu state={menu} onClose={closeMenu} />}
    </section>
  );
};
