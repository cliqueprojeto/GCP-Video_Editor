/**
 * Export time estimate: elapsed time, time left and finishing moment, from the progress reports.
 *
 * The speed comes from the last few seconds (it changes between stretches FFmpeg copies directly
 * and stretches the compositor draws), blended with the whole-run average so a short burst does
 * not make the countdown jump.
 */
export interface EtaEstimate {
  /** Seconds since the export started. */
  elapsed: number;
  /** Seconds left, or null while there is not enough data. */
  remaining: number | null;
  /** Video seconds produced per second of work (1 = real time), or null. */
  speed: number | null;
}

const WINDOW_MS = 5000;

export class EtaTracker {
  private startedAt: number | null = null;
  private samples: Array<{ at: number; progress: number }> = [];
  private smoothed: number | null = null;

  constructor(private readonly videoSeconds: number) {}

  start(now: number): void {
    this.startedAt = now;
    this.samples = [{ at: now, progress: 0 }];
    this.smoothed = null;
  }

  /** `progress` from 0 to 1. */
  push(now: number, progress: number): void {
    if (this.startedAt === null) this.start(now);
    const p = Math.max(0, Math.min(1, progress));
    const last = this.samples[this.samples.length - 1];
    if (last && p < last.progress) return;
    this.samples.push({ at: now, progress: p });
    while (this.samples.length > 2 && now - this.samples[1].at > WINDOW_MS) this.samples.shift();
  }

  estimate(now: number): EtaEstimate {
    const startedAt = this.startedAt ?? now;
    const elapsed = Math.max(0, (now - startedAt) / 1000);
    const last = this.samples[this.samples.length - 1];
    const p = last?.progress ?? 0;
    if (p >= 1) return { elapsed, remaining: 0, speed: this.speed(elapsed, p) };
    if (!last || elapsed < 1.2 || p < 0.015) return { elapsed, remaining: null, speed: null };
    const first = this.samples[0];
    const windowRate = last.at > first.at ? (last.progress - first.progress) / ((last.at - first.at) / 1000) : 0;
    const overallRate = p / Math.max(0.001, (last.at - startedAt) / 1000);
    const rate = windowRate > 0 ? windowRate * 0.6 + overallRate * 0.4 : overallRate;
    if (!(rate > 0)) return { elapsed, remaining: null, speed: null };
    // Time since the last report already counts against what was left then.
    const sinceLast = (now - last.at) / 1000;
    const raw = Math.max(0, (1 - p) / rate - sinceLast);
    this.smoothed = this.smoothed === null ? raw : this.smoothed * 0.7 + raw * 0.3;
    // Never count up between reports: the smoothed value only follows the real one down quickly.
    if (raw < this.smoothed) this.smoothed = raw;
    return { elapsed, remaining: this.smoothed, speed: this.speed(elapsed, p) };
  }

  private speed(elapsed: number, progress: number): number | null {
    if (elapsed <= 0 || this.videoSeconds <= 0) return null;
    return (progress * this.videoSeconds) / elapsed;
  }
}

/** 75 → "1:15", 3725 → "1:02:05". */
export function formatClock(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}
