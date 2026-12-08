import React, { useEffect, useRef, useState } from 'react';
import { Maximize2, Minimize2, PanelTopClose, Pause, Play } from 'lucide-react';
import { useEditorStore } from '../store/editorStore';
import { usePlaybackEngine } from '../lib/usePlaybackEngine';
import { openPreviewChannel, setElementFullscreen } from '../lib/previewSync';
import { resolveProjectMedia } from '../lib/mediaResolver';
import { formatTimecode } from './PreviewStage';

/**
 * Content of the external preview window (second monitor). It mirrors the editor's project and
 * playhead through a BroadcastChannel and draws with the same compositor; audio stays in the editor.
 */
export const DetachedPreview: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const project = useEditorStore((s) => s.project);
  const playhead = useEditorStore((s) => s.playhead);
  const playing = useEditorStore((s) => s.playing);
  const [ready, setReady] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const fullscreenRef = useRef(false);
  const channelRef = useRef<ReturnType<typeof openPreviewChannel> | null>(null);

  usePlaybackEngine({
    canvasRef,
    viewportRef: rootRef,
    isClockMaster: false,
    withAudio: false,
    renderEnabled: true,
    maxCanvasEdge: 3840,
  });

  useEffect(() => {
    useEditorStore.getState().initApp();
    document.title = 'GCP-Video Editor — Preview';
    let resolveSeq = 0;
    const channel = openPreviewChannel((msg) => {
      if (msg.type === 'clock') {
        useEditorStore.setState({ playhead: msg.playhead, playing: msg.playing });
      } else if (msg.type === 'engine') {
        useEditorStore.setState((state) => ({
          hardwareDetected: { ...state.hardwareDetected, ffmpegAvailable: msg.ffmpegAvailable, ffmpegChecked: true },
          settings: { ...state.settings, hardware: { ...state.settings.hardware, ...msg.hardware } },
        }));
      } else if (msg.type === 'project') {
        const seq = ++resolveSeq;
        // Media URLs are rebuilt for this window (disk path or IndexedDB vault).
        void resolveProjectMedia(msg.project).then(({ project: resolved }) => {
          if (seq !== resolveSeq) return;
          useEditorStore.setState({ project: resolved });
          setReady(true);
        });
      }
    });
    channelRef.current = channel;
    void import('../lib/platform').then(async ({ isTauri }) => {
      if (!isTauri()) return;
      const { getCurrentWindow } = await import('@tauri-apps/api/window');
      const active = await getCurrentWindow().isFullscreen();
      if (channelRef.current === channel && active) {
        fullscreenRef.current = true;
        setFullscreen(true);
      }
    }).catch(() => {});
    channel.post({ type: 'hello' });
    const onUnload = () => channel.post({ type: 'closed' });
    window.addEventListener('beforeunload', onUnload);

    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        e.preventDefault();
        channel.post({ type: 'command', cmd: 'togglePlay' });
      } else if (e.key === 'ArrowLeft') {
        channel.post({ type: 'command', cmd: 'step', value: e.shiftKey ? -10 : -1 });
      } else if (e.key === 'ArrowRight') {
        channel.post({ type: 'command', cmd: 'step', value: e.shiftKey ? 10 : 1 });
      } else if (e.key === 'f' || e.key === 'F' || e.key === 'F11') {
        e.preventDefault();
        void toggleFullscreen();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        void toggleFullscreen(false);
      }
    };
    const onFsChange = () => {
      fullscreenRef.current = document.fullscreenElement === rootRef.current;
      setFullscreen(fullscreenRef.current);
    };
    window.addEventListener('keydown', onKey, true);
    document.addEventListener('fullscreenchange', onFsChange);
    return () => {
      window.removeEventListener('beforeunload', onUnload);
      window.removeEventListener('keydown', onKey, true);
      document.removeEventListener('fullscreenchange', onFsChange);
      channelRef.current = null;
      channel.close();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggleFullscreen = async (next?: boolean) => {
    const value = next ?? !fullscreenRef.current;
    fullscreenRef.current = value;
    setFullscreen(value);
    await setElementFullscreen(rootRef.current, value);
  };

  const dock = () => {
    channelRef.current?.post({ type: 'command', cmd: 'dock' });
    channelRef.current?.post({ type: 'closed' });
    window.close();
    void import('../lib/platform').then(async ({ isTauri }) => {
      if (!isTauri()) return;
      const { getCurrentWindow } = await import('@tauri-apps/api/window');
      await getCurrentWindow().close();
    });
  };

  return (
    <div ref={rootRef} className="detached-preview" onDoubleClick={() => void toggleFullscreen()}>
      <canvas ref={canvasRef} style={{ aspectRatio: `${project.width} / ${project.height}` }} />
      {!ready && (
        <div style={{ position: 'absolute', color: '#9ca3af', fontSize: 13 }}>Conectando ao editor...</div>
      )}
      <div className="detached-hud">
        <button
          className="icon-btn"
          onClick={() => channelRef.current?.post({ type: 'command', cmd: 'togglePlay' })}
          title="Reproduzir/Pausar (Espaço)"
        >
          {playing ? <Pause size={15} /> : <Play size={15} />}
        </button>
        <span>{formatTimecode(playhead, project.fps)}</span>
        <button className="icon-btn" onClick={() => void toggleFullscreen()} title="Tela cheia (F)">
          {fullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
        </button>
        <button className="icon-btn" onClick={dock} title="Recolher para o editor">
          <PanelTopClose size={15} />
        </button>
      </div>
    </div>
  );
};
