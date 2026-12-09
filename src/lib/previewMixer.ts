/**
 * Native audio mixer of the desktop preview (FFmpeg + the sound card, like filmCraft and Drift).
 *
 * The whole timeline is mixed by FFmpeg with the same filter graph as the export and played on the
 * sound card by the backend. The backend reports which timeline time is being heard right now
 * (frames played minus the driver's real output latency), and that is the preview's master clock:
 * the picture follows the sound, never the opposite.
 */
import type { ProjectData } from '../types/editor';
import { isAndroid, isTauri } from './platform';
import { previewDebug } from './nativeFrames';

type AudioPosition = { time: number; started: boolean; ready: boolean; latency: number; ok: boolean };

type Invoke = <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
let invokeFn: Invoke | undefined;
async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  if (!invokeFn) invokeFn = (await import('@tauri-apps/api/core')).invoke as Invoke;
  return invokeFn<T>(cmd, args);
}

/** Never correct the displayed clock by more than this per tick, unless it is far off. */
const SMOOTHING = 0.1;
const SNAP_S = 0.25;
/** No sound after this long: the clock runs on the wall clock instead of waiting forever. */
const START_TIMEOUT_MS = 1500;
const EDIT_DEBOUNCE_MS = 150;
const POLL_MS = 15;

export class PreviewMixer {
  private available: boolean | undefined;
  private checking = false;
  private session = 0;
  /** State of the current playback session. */
  private origin = 0;
  private hold = false;
  private requested = false;
  /** The backend already plays this session (its position belongs to it). */
  private live = false;
  private released = false;
  private failed = false;
  private noAudio = false;
  private startedAt = 0;
  private position: AudioPosition | undefined;
  private positionAt = 0;
  private polling = false;
  private lastPoll = 0;
  private clock: number | undefined;
  private project: ProjectData | undefined;
  private editAt = 0;
  private paths = new Map<string, string>();

  /** The sound card is opened only when the native engine is used. */
  private supported = isTauri() && !isAndroid();

  private async check(): Promise<void> {
    if (this.checking || this.available !== undefined) return;
    this.checking = true;
    try {
      this.available = await call<boolean>('preview_audio_available');
    } catch {
      this.available = false;
    }
    this.checking = false;
    previewDebug(`native mixer ${this.available ? 'available' : 'unavailable'}`);
  }

  /** The mixer is the preview's sound and clock (HTML readers stay silent). */
  enabled(): boolean {
    if (this.available === undefined && this.supported) void this.check();
    return this.available === true;
  }

  /** Starts the sound at timeline time `t`. With `hold`, it waits for `release` (picture preroll). */
  start(project: ProjectData, t: number, end: number, hold: boolean): void {
    const session = ++this.session;
    this.origin = t;
    this.hold = hold;
    this.requested = true;
    this.live = false;
    this.released = !hold;
    this.failed = false;
    this.noAudio = false;
    this.startedAt = performance.now();
    this.position = undefined;
    this.project = project;
    this.editAt = 0;
    if (hold) this.clock = t;
    void (async () => {
      try {
        const { buildAudioPlan } = await import('./nativeRender');
        const clips = await buildAudioPlan(project, t, Math.max(t, end), this.paths);
        if (session !== this.session) return;
        if (!clips.length) {
          this.noAudio = true;
          void call('preview_audio_stop').catch(() => {});
          return;
        }
        await call('preview_audio_play', { clips, origin: t, total: Math.max(0.1, end - t), hold });
        if (session !== this.session) {
          // Paused or restarted while the mix was being prepared.
          if (!this.requested) void call('preview_audio_stop').catch(() => {});
          return;
        }
        this.live = true;
        if (this.released) void call('preview_audio_go').catch(() => {});
      } catch (error) {
        if (session !== this.session) return;
        this.failed = true;
        previewDebug(`native mixer failed: ${String(error)}`);
      }
    })();
  }

  /** The picture of the new position is ready: let the sound play. */
  release(): void {
    if (!this.requested || this.released) return;
    this.released = true;
    if (this.live) void call('preview_audio_go').catch(() => {});
  }

  stop(): void {
    if (!this.requested) return;
    this.session++;
    this.requested = false;
    this.live = false;
    this.position = undefined;
    this.clock = undefined;
    this.project = undefined;
    void call('preview_audio_stop').catch(() => {});
  }

  /** The edit changed during playback: mix again from the needle, without stopping the clock. */
  edited(project: ProjectData, now: number): void {
    if (!this.requested || project === this.project) return;
    if (!this.editAt) this.editAt = now;
    this.project = project;
  }

  private poll(now: number): void {
    if (!this.live || this.polling || now - this.lastPoll < POLL_MS) return;
    this.polling = true;
    this.lastPoll = now;
    const session = this.session;
    void call<AudioPosition>('preview_audio_position')
      .then((position) => {
        if (session !== this.session) return;
        this.position = position;
        this.positionAt = performance.now();
      })
      .catch(() => {})
      .finally(() => {
        this.polling = false;
      });
  }

  /**
   * Next transport time. `t` is the current time, `elapsed` the wall time since the last tick,
   * `end` the end of the edit and `latency` the user's extra calibration in seconds.
   */
  advance(t: number, elapsed: number, now: number, end: number, latency: number): number {
    if (!this.requested) return t + elapsed;
    if (this.editAt && now - this.editAt > EDIT_DEBOUNCE_MS && this.project) {
      // Keep the current smoothed clock: the new mix starts where the needle is.
      const project = this.project;
      this.start(project, t, end, false);
      this.clock = t;
    }
    this.poll(now);
    const p = this.position;
    if (this.failed || this.noAudio || !p?.ok && p !== undefined) return this.wall(t, elapsed);
    if (!p?.started) {
      // Hold the needle while the sound prerolls (bounded), then run on the wall clock.
      if (this.hold && now - this.startedAt < START_TIMEOUT_MS) return t;
      return this.wall(t, elapsed);
    }
    const heard = p.time + (now - this.positionAt) / 1000 - latency;
    let clock = (this.clock ?? t) + elapsed;
    const error = heard - clock;
    clock = Math.abs(error) > SNAP_S ? heard : clock + error * SMOOTHING;
    this.clock = Math.max(t, clock);
    return this.clock;
  }

  private wall(t: number, elapsed: number): number {
    this.clock = t + elapsed;
    return this.clock;
  }

  /**
   * The picture drives the clock (WebView decoder fallback): only keep the sound near the needle.
   */
  follow(t: number, now: number, end: number, latency: number): void {
    if (!this.requested) return;
    if (this.editAt && now - this.editAt > EDIT_DEBOUNCE_MS && this.project) {
      this.start(this.project, t, end, false);
      return;
    }
    this.poll(now);
    const p = this.position;
    if (!p?.started || now - this.startedAt < 1000) return;
    const heard = p.time + (now - this.positionAt) / 1000 - latency;
    if (Math.abs(heard - t) > 0.2 && this.project) this.start(this.project, t, end, false);
  }

  /** Ready to play the requested position (enough sound mixed, or nothing to mix). */
  ready(): boolean {
    return this.noAudio || this.failed || Boolean(this.position?.ready);
  }
}
