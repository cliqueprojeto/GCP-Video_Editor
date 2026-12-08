import React, { useEffect, useRef, useState } from 'react';
import { Maximize2, Minimize2, PanelTopClose, Pause, Play } from 'lucide-react';
import { openPreviewChannel, setElementFullscreen } from '../lib/previewSync';
import { formatTimecode } from './PreviewStage';

/**
 * External display of the editor's composed frames. Transport commands go back to the editor.
 */
export const DetachedPreview: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [{ playhead, playing, fps }, setClock] = useState({ playhead: 0, playing: false, fps: 30 });
  const [ready, setReady] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const fullscreenRef = useRef(false);
  const channelRef = useRef<ReturnType<typeof openPreviewChannel> | null>(null);

  useEffect(() => {
    document.title = 'GCP-Video Editor — Preview';
    const present = (picture: CanvasImageSource, width: number, height: number) => {
      const canvas = canvasRef.current;
      if (!canvas || channelRef.current !== channel) return;
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
      const ctx = canvas.getContext('2d', { alpha: false });
      if (!ctx) return;
      ctx.drawImage(picture, 0, 0);
      setReady(true);
    };
    const channel = openPreviewChannel((msg) => {
      if (msg.type === 'requestHello') {
        channel.post({ type: 'hello' });
      } else if (msg.type === 'clock') {
        setClock(msg);
      } else if (msg.type === 'frame') {
        const picture = msg.picture;
        if (picture instanceof Blob) {
          const url = URL.createObjectURL(picture);
          const image = new Image();
          void (async () => {
            try {
              image.src = url;
              await image.decode();
              present(image, image.naturalWidth, image.naturalHeight);
            } finally {
              URL.revokeObjectURL(url);
              channel.post({ type: 'framePresented' });
            }
          })().catch(() => {});
        } else {
          try {
            present(picture, picture.width, picture.height);
          } finally {
            picture.close();
            channel.post({ type: 'framePresented' });
          }
        }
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
    queueMicrotask(() => {
      if (channelRef.current === channel) channel.post({ type: 'hello' });
    });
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
  };

  return (
    <div ref={rootRef} className="detached-preview" onDoubleClick={() => void toggleFullscreen()}>
      <canvas ref={canvasRef} />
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
        <span>{formatTimecode(playhead, fps)}</span>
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
