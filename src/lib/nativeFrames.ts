/**
 * Client of the native preview frame server (`preview_frame` in src-tauri/src/preview.rs).
 *
 * Each video source of the timeline is decoded by its own FFmpeg in a native thread. This client
 * asks for frame indices (media time × rate), turns the JPEG answers into ImageBitmaps off the main
 * thread (createImageBitmap) and keeps a small window of decoded bitmaps around the needle.
 *
 * Paused / scrubbing: one request in flight per source and the newest position always wins.
 * Playing: a few frames ahead stay in flight so the compositor never waits on IPC.
 */

export interface NativeSpec {
  /** Decoder lane: clips that continue the same file share one, others get their own. */
  lane: string;
  path: string;
  width: number;
  height: number;
  rate: number;
}

interface SourceState {
  spec: NativeSpec;
  frames: Map<number, ImageBitmap>;
  inflight: Set<number>;
  /** Newest index asked while the single scrub request was busy. */
  pending?: number;
  missAt: Map<number, number>;
  errors: number;
  failed: boolean;
  lastWant: number;
  usedAt: number;
  /** Index of the bitmap on screen: never evicted, so a late decoder never leaves a hole. */
  shown?: number;
  /** Since when frames are asked without any arriving (undefined while frames flow). */
  starvedSince?: number;
}

/** A source that is asked for frames this long without delivering any falls back to WebView. */
export const NATIVE_STARVE_MS = 4000;

export interface WantOptions {
  playing: boolean;
  /** Frames the native decoder keeps ready after `index`. */
  ahead: number;
}

type Invoke = <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;

let invokeFn: Invoke | null = null;
async function getInvoke(): Promise<Invoke> {
  if (!invokeFn) invokeFn = (await import('@tauri-apps/api/core')).invoke as Invoke;
  return invokeFn;
}

let debugOn: boolean | undefined;
/** Sends a line to the terminal when the app runs with GCP_DEBUG=1 (no-op otherwise). */
export function previewDebug(line: string): void {
  if (debugOn === false) return;
  void getInvoke()
    .then((invoke) => invoke<boolean>('debug_log', { line: debugOn ? line : null }))
    .then((on) => {
      if (debugOn === undefined) {
        debugOn = on;
        if (on) previewDebug(line);
      }
    })
    .catch(() => {
      debugOn = false;
    });
}

export function isPreviewDebug(): boolean {
  return debugOn === true;
}

export function specKey(spec: NativeSpec): string {
  return `${spec.lane}\u001f${spec.path}\u001f${spec.width}x${spec.height}@${spec.rate}`;
}

/** Frame index shown at `mediaTime` (seconds of the source file). */
export function frameIndex(mediaTime: number, rate: number): number {
  return Math.max(0, Math.floor(mediaTime * rate + 1e-3));
}

export class NativeFrameClient {
  private sources = new Map<string, SourceState>();
  private failedPaths = new Set<string>();
  private lastRelease = 0;

  constructor(private readonly onFrame: () => void) {}

  hasFailed(path: string): boolean {
    return this.failedPaths.has(path);
  }

  private state(spec: NativeSpec): SourceState {
    const key = specKey(spec);
    let s = this.sources.get(key);
    if (!s) {
      s = {
        spec, frames: new Map(), inflight: new Set(), missAt: new Map(),
        errors: 0, failed: false, lastWant: -1, usedAt: performance.now(),
      };
      this.sources.set(key, s);
    }
    return s;
  }

  /** Bitmap of exactly `index`, when already decoded. */
  get(spec: NativeSpec, index: number): ImageBitmap | undefined {
    return this.sources.get(specKey(spec))?.frames.get(index);
  }

  /** Records the bitmap now on screen for `spec`, kept until another one replaces it. */
  markShown(spec: NativeSpec, index: number): boolean {
    const s = this.sources.get(specKey(spec));
    if (!s || s.shown === index || !s.frames.has(index)) return false;
    s.shown = index;
    return true;
  }

  /** Closest decoded bitmap at or before `index` (`before`) or on either side, within `range`. */
  nearest(spec: NativeSpec, index: number, range: number, before = false): [number, ImageBitmap] | undefined {
    const s = this.sources.get(specKey(spec));
    if (!s) return undefined;
    let best: [number, ImageBitmap] | undefined;
    let bestDistance = Infinity;
    for (const [i, bitmap] of s.frames) {
      const d = before ? index - i : Math.abs(index - i);
      if (d >= 0 && d <= range && d < bestDistance) {
        best = [i, bitmap];
        bestDistance = d;
      }
    }
    return best;
  }

  /** Requests `index` (and, while playing, the next frames) for display. */
  want(spec: NativeSpec, index: number, opts: WantOptions): void {
    const s = this.state(spec);
    if (s.failed) return;
    s.usedAt = performance.now();
    if (!this.watchStarving(s, index)) return;
    s.lastWant = index;
    this.evict(s, index, opts.playing);
    if (opts.playing) {
      const window = Math.max(4, Math.min(8, Math.round(spec.rate / 5)));
      // Requests left behind by a jump of the needle must not hold the slots of the new position.
      let busy = 0;
      for (const i of s.inflight) if (i >= index && i <= index + window) busy++;
      for (let i = index; i <= index + window; i++) {
        if (s.frames.has(i) || s.inflight.has(i) || this.recentlyMissed(s, i)) continue;
        if (i !== index && busy >= window) break;
        busy++;
        // Pass `index` as anchor so parallel lookahead fetches never move the native worker past the needle.
        this.fetch(s, i, opts.ahead, 2500, index);
      }
      return;
    }
    if (s.frames.has(index)) {
      // Keep the native decoder positioned for the next arrow step or for play.
      if (!s.inflight.size && !s.frames.has(index + 1) && !this.recentlyMissed(s, index + 1)) {
        this.fetch(s, index + 1, opts.ahead, 2500, index);
      }
      return;
    }
    if (s.inflight.has(index)) return;
    if (s.inflight.size) {
      s.pending = index;
      return;
    }
    if (!this.recentlyMissed(s, index)) this.fetch(s, index, opts.ahead, 6000);
  }

  /** Pre-warms an upcoming cut by decoding its first `count` ImageBitmaps before the needle arrives. */
  prewarm(spec: NativeSpec, index: number, count: number, ahead: number): void {
    const s = this.state(spec);
    if (s.failed) return;
    s.usedAt = performance.now();
    const limit = Math.max(1, Math.min(6, count));
    for (let i = index; i < index + limit; i++) {
      if (s.frames.has(i) || s.inflight.has(i) || this.recentlyMissed(s, i)) continue;
      this.fetch(s, i, ahead, 4000, index);
    }
  }

  /**
   * Blank answers (timeouts) never counted as errors, so a decoder that stopped producing frames
   * kept the preview black forever. Asking without a single frame for NATIVE_STARVE_MS marks the
   * source as failed: the clip is then shown by the WebView instead.
   */
  private watchStarving(s: SourceState, index: number): boolean {
    const now = performance.now();
    if (s.frames.has(index)) {
      s.starvedSince = undefined;
      return true;
    }
    s.starvedSince ??= now;
    if (now - s.starvedSince < NATIVE_STARVE_MS) return true;
    s.failed = true;
    this.failedPaths.add(s.spec.path);
    previewDebug(`native source STARVED ${Math.round(now - s.starvedSince)} ms at index ${index}, falling back to WebView: ${s.spec.path}`);
    this.onFrame();
    return false;
  }

  private recentlyMissed(s: SourceState, index: number): boolean {
    const at = s.missAt.get(index);
    return at !== undefined && performance.now() - at < 220;
  }

  private fetch(s: SourceState, index: number, ahead: number, waitMs: number, anchor?: number): void {
    s.inflight.add(index);
    const { spec } = s;
    void getInvoke()
      .then((invoke) => invoke<ArrayBuffer>('preview_frame', {
        lane: spec.lane,
        path: spec.path,
        maxWidth: spec.width,
        maxHeight: spec.height,
        rate: spec.rate,
        index,
        anchor: anchor ?? null,
        ahead,
        waitMs,
      }))
      .then(async (bytes) => {
        s.errors = 0;
        if (!bytes || bytes.byteLength < 128) {
          s.missAt.set(index, performance.now());
          return;
        }
        const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }));
        if (this.sources.get(specKey(spec)) !== s) {
          bitmap.close();
          return;
        }
        s.frames.get(index)?.close();
        s.frames.set(index, bitmap);
        s.starvedSince = undefined;
        s.missAt.delete(index);
        this.onFrame();
      })
      .catch((err: unknown) => {
        previewDebug(`native frame error #${s.errors + 1} index=${index} file=${spec.path}: ${String(err)}`);
        s.errors += 1;
        s.missAt.set(index, performance.now());
        if (s.errors >= 3) {
          s.failed = true;
          previewDebug(`native source FAILED, falling back to WebView: ${spec.path}`);
          this.failedPaths.add(spec.path);
          this.onFrame();
        }
      })
      .finally(() => {
        s.inflight.delete(index);
        const pending = s.pending;
        if (pending !== undefined && !s.inflight.size) {
          s.pending = undefined;
          if (!s.frames.has(pending) && !s.failed) this.fetch(s, pending, ahead, 6000);
        }
      });
  }

  /** Keeps a window of bitmaps around the needle; the native cache holds the rest as JPEG. */
  private evict(s: SourceState, index: number, playing: boolean): void {
    const behind = playing ? 2 : 24;
    const ahead = playing ? 16 : 24;
    const max = playing ? 20 : 32;
    for (const [i, bitmap] of s.frames) {
      if (i === s.shown) continue;
      if (i < index - behind || i > index + ahead) {
        bitmap.close();
        s.frames.delete(i);
      }
    }
    if (s.frames.size > max) {
      const order = [...s.frames.keys()].filter((i) => i !== s.shown)
        .sort((a, b) => Math.abs(b - index) - Math.abs(a - index));
      for (const i of order.slice(0, s.frames.size - max)) {
        s.frames.get(i)?.close();
        s.frames.delete(i);
      }
    }
  }

  /** Drops sources no longer near the needle and tells the native side which lanes to keep. */
  retain(keepKeys: Set<string>, now: number): void {
    for (const [key, s] of this.sources) {
      if (keepKeys.has(key) || now - s.usedAt < 8000 || s.inflight.size) continue;
      for (const bitmap of s.frames.values()) bitmap.close();
      this.sources.delete(key);
    }
    if (now - this.lastRelease < 5000) return;
    this.lastRelease = now;
    const lanes = [...new Set([...this.sources.values()].map((s) => s.spec.lane))];
    void getInvoke().then((invoke) => invoke('preview_release', { keep: lanes })).catch(() => {});
  }

  dispose(): void {
    for (const s of this.sources.values()) {
      for (const bitmap of s.frames.values()) bitmap.close();
    }
    this.sources.clear();
    void getInvoke().then((invoke) => invoke('preview_release', { keep: [] })).catch(() => {});
  }
}
