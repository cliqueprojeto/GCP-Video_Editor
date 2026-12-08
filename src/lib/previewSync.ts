/**
 * Synchronization between the editor window and the detached preview window
 * (second monitor). Both windows share the same origin, so a BroadcastChannel is enough;
 * the editor stays the playback clock and audio source, the external window only draws.
 */
import { getGcpNative, isAndroid, isTauri } from './platform';

export type PreviewMessage =
  | { type: 'hello' }
  | { type: 'requestHello' }
  | { type: 'clock'; playhead: number; playing: boolean; fps: number }
  | { type: 'frame'; picture: ImageBitmap | Blob }
  | { type: 'framePresented' }
  | { type: 'command'; cmd: 'togglePlay' | 'dock' | 'step' | 'seek'; value?: number }
  | { type: 'closed' };

const CHANNEL = 'gcp-video-preview';
export const PREVIEW_WINDOW_LABEL = 'preview';

export function openPreviewChannel(onMessage: (msg: PreviewMessage) => void): {
  post: (msg: PreviewMessage) => boolean;
  close: () => void;
} {
  if (typeof BroadcastChannel === 'undefined') {
    return { post: () => false, close: () => {} };
  }
  const ch = new BroadcastChannel(CHANNEL);
  ch.onmessage = (ev: MessageEvent<PreviewMessage>) => {
    if (ev.data && typeof ev.data === 'object' && 'type' in ev.data) onMessage(ev.data);
  };
  return {
    post: (msg) => {
      try {
        ch.postMessage(msg);
        return true;
      } catch {
        return false;
      }
    },
    close: () => ch.close(),
  };
}

/** Send at most one composed picture at a time. A slow display skips intermediate frames. */
export function mirrorPreviewFrames(post: ReturnType<typeof openPreviewChannel>['post']) {
  let latest: HTMLCanvasElement | undefined;
  let connected = false;
  let pending = false;
  let bitmapSupported = typeof createImageBitmap === 'function';
  let closed = false;

  const send = async () => {
    const canvas = latest;
    if (!connected || pending || closed || !canvas) return;
    pending = true;
    latest = undefined;
    try {
      if (bitmapSupported) {
        let bitmap: ImageBitmap | undefined;
        try {
          bitmap = await createImageBitmap(canvas);
          if (!closed && post({ type: 'frame', picture: bitmap })) return;
        } catch {
          // Some WebKit builds cannot serialize ImageBitmap over BroadcastChannel.
        } finally {
          bitmap?.close();
        }
        bitmapSupported = false;
      }
      if (!closed) {
        const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.88));
        if (!closed && blob && post({ type: 'frame', picture: blob })) return;
      }
    } catch {
      // The canvas can be temporarily unavailable while the window is closing.
    }
    pending = false;
  };

  return {
    offer(canvas: HTMLCanvasElement) {
      latest = canvas;
      void send();
    },
    connect() {
      connected = true;
      void send();
    },
    acknowledge() {
      pending = false;
      void send();
    },
    close() {
      closed = true;
      latest = undefined;
    },
  };
}

export function isDetachedPreviewWindow(): boolean {
  return typeof window !== 'undefined' && window.location.hash.startsWith('#preview');
}

export function canDetachPreview(): boolean {
  return !isAndroid() && typeof BroadcastChannel !== 'undefined';
}

let browserPopup: Window | null = null;

/**
 * Opens the external preview. With several monitors it goes straight to the monitor that does
 * not hold the editor, in full screen; with one monitor it opens as a floating window.
 */
export async function openDetachedPreview(title: string, onClose: () => void): Promise<boolean> {
  if (isTauri()) {
    try {
      const { WebviewWindow } = await import('@tauri-apps/api/webviewWindow');
      const { availableMonitors, currentMonitor } = await import('@tauri-apps/api/window');
      const existing = await WebviewWindow.getByLabel(PREVIEW_WINDOW_LABEL);
      if (existing) {
        await existing.setFocus();
        return true;
      }
      const monitors = await availableMonitors().catch(() => []);
      const here = await currentMonitor().catch(() => null);
      const other = monitors.find(
        (m) => !here || m.position.x !== here.position.x || m.position.y !== here.position.y,
      );
      const target = other ?? here ?? monitors[0];
      const scale = target?.scaleFactor || 1;
      const logicalX = target ? target.position.x / scale : 80;
      const logicalY = target ? target.position.y / scale : 80;
      const logicalW = target ? target.size.width / scale : 1280;
      const logicalH = target ? target.size.height / scale : 720;
      const width = other ? logicalW : Math.min(1100, logicalW * 0.6);
      const height = other ? logicalH : Math.min(640, logicalH * 0.6);
      const win = new WebviewWindow(PREVIEW_WINDOW_LABEL, {
        url: 'index.html#preview',
        title,
        x: Math.round(logicalX + (other ? 0 : (logicalW - width) / 2)),
        y: Math.round(logicalY + (other ? 0 : (logicalH - height) / 2)),
        width: Math.round(width),
        height: Math.round(height),
        minWidth: 320,
        minHeight: 180,
        fullscreen: Boolean(other),
        focus: true,
        dragDropEnabled: false,
      });
      await new Promise<void>((resolve, reject) => {
        void win.once('tauri://created', () => resolve());
        void win.once('tauri://error', (e) => reject(new Error(String(e.payload))));
      });
      await win.once('tauri://destroyed', onClose).catch(() => {});
      return true;
    } catch {
      return false;
    }
  }
  if (typeof window === 'undefined') return false;
  const w = Math.round(window.screen.availWidth * 0.55);
  const h = Math.round((w * 9) / 16);
  browserPopup = window.open(
    `${window.location.pathname}#preview`,
    'gcp-video-preview',
    `popup=yes,width=${w},height=${h}`,
  );
  return Boolean(browserPopup);
}

export async function closeDetachedPreview(): Promise<void> {
  if (isTauri()) {
    try {
      const { WebviewWindow } = await import('@tauri-apps/api/webviewWindow');
      const win = await WebviewWindow.getByLabel(PREVIEW_WINDOW_LABEL);
      await win?.close();
    } catch {
      /* already closed */
    }
    return;
  }
  browserPopup?.close();
  browserPopup = null;
}

let fullscreenWindowChange = Promise.resolve();

/** Use the native window in Tauri and the DOM fullscreen API in a browser. */
export async function setElementFullscreen(el: HTMLElement | null, on: boolean): Promise<void> {
  if (isAndroid() && getGcpNative()?.setImmersive) {
    try {
      getGcpNative()?.setImmersive?.(on);
    } catch {
      // The preview layout still works in an older Android WebView.
    }
  } else if (isTauri()) {
    fullscreenWindowChange = fullscreenWindowChange.then(async () => {
      const { getCurrentWindow } = await import('@tauri-apps/api/window');
      await getCurrentWindow().setFullscreen(on);
    }).catch(() => {});
    await fullscreenWindowChange;
  } else {
    try {
      if (on && !document.fullscreenElement) await el?.requestFullscreen?.();
      if (!on && document.fullscreenElement) await document.exitFullscreen?.();
    } catch {
      // The in-app layout remains available when fullscreen is denied.
    }
  }
}
