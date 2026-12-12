import { describe, expect, it } from 'vitest';
import { EtaTracker, formatClock } from '../src/lib/exportEta';

describe('export time estimate', () => {
  it('formats clocks', () => {
    expect(formatClock(0)).toBe('0:00');
    expect(formatClock(75)).toBe('1:15');
    expect(formatClock(3725)).toBe('1:02:05');
  });

  it('waits for data, then counts down at a steady speed', () => {
    const eta = new EtaTracker(60);
    eta.start(0);
    expect(eta.estimate(500).remaining).toBeNull();
    // 10% per second → 9 s left at 1 s, 5 s left at 5 s.
    for (let ms = 100; ms <= 5000; ms += 100) eta.push(ms, ms / 10000);
    const at5 = eta.estimate(5000);
    expect(at5.remaining).toBeCloseTo(5, 0);
    expect(at5.elapsed).toBeCloseTo(5, 5);
    // 50% of 60 s of video in 5 s → 6× real time.
    expect(at5.speed).toBeCloseTo(6, 5);
    // Between reports the countdown keeps going down.
    expect(eta.estimate(6000).remaining!).toBeLessThan(at5.remaining!);
  });

  it('follows a speed-up quickly (a stretch copied directly by FFmpeg)', () => {
    const eta = new EtaTracker(60);
    eta.start(0);
    for (let ms = 100; ms <= 4000; ms += 100) eta.push(ms, (ms / 1000) * 0.02); // 2%/s
    const slow = eta.estimate(4000).remaining!;
    for (let ms = 4100; ms <= 6000; ms += 100) eta.push(ms, 0.08 + ((ms - 4000) / 1000) * 0.2); // 20%/s
    const fast = eta.estimate(6000).remaining!;
    expect(fast).toBeLessThan(slow / 3);
  });

  it('reaches zero at the end', () => {
    const eta = new EtaTracker(10);
    eta.start(0);
    eta.push(2000, 0.5);
    eta.push(4000, 1);
    expect(eta.estimate(4000).remaining).toBe(0);
  });
});
