/**
 * Automatic audio/video synchronisation.
 *
 * Two recordings of the same moment (camera sound and an external microphone, a screen capture
 * and its narration, two cameras) are aligned by comparing how their loudness changes over time.
 * Loudness envelopes at 100 values per second are enough to place a clip within one video frame
 * and are tiny compared to the audio itself.
 */
import type { MediaAsset } from '../types/editor';
import { isAndroid, isTauri } from './platform';

/** Envelope values per second of audio. */
export const SYNC_RATE = 100;
/** Only the first minutes are compared: enough to lock sync, bounded in time and memory. */
const MAX_SECONDS = 30 * 60;

export interface SyncMatch {
  /** Seconds to add to a time in the target media to get the same instant in the reference. */
  offsetSec: number;
  /** 0..1 — how clearly the best alignment stands out. Below ~0.3 the match is not reliable. */
  confidence: number;
}

/** Turns loudness into "how much louder than a moment ago", which survives different microphones. */
function onsets(envelope: ArrayLike<number>, step: number): Float32Array {
  const length = Math.floor(envelope.length / step);
  const level = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    let sum = 0;
    for (let j = 0; j < step; j++) sum += envelope[i * step + j];
    level[i] = Math.log(1e-4 + sum / step);
  }
  const out = new Float32Array(length);
  let mean = 0;
  for (let i = 1; i < length; i++) {
    out[i] = Math.max(0, level[i] - level[i - 1]);
    mean += out[i];
  }
  mean /= Math.max(1, length);
  let energy = 0;
  for (let i = 0; i < length; i++) {
    out[i] -= mean;
    energy += out[i] * out[i];
  }
  const norm = Math.sqrt(energy) || 1;
  for (let i = 0; i < length; i++) out[i] /= norm;
  return out;
}

function correlate(a: Float32Array, b: Float32Array, lagFrom: number, lagTo: number) {
  let best = -Infinity;
  let bestLag = 0;
  let sum = 0;
  let sumSq = 0;
  let count = 0;
  // Very short overlaps correlate by chance: require a meaningful shared stretch.
  const minOverlap = Math.max(8, Math.min(a.length, b.length) * 0.2);
  for (let lag = lagFrom; lag <= lagTo; lag++) {
    const from = Math.max(0, -lag);
    const to = Math.min(b.length, a.length - lag);
    if (to - from < minOverlap) continue;
    let dot = 0;
    for (let i = from; i < to; i++) dot += a[i + lag] * b[i];
    sum += dot;
    sumSq += dot * dot;
    count++;
    if (dot > best) {
      best = dot;
      bestLag = lag;
    }
  }
  const mean = count ? sum / count : 0;
  const deviation = count ? Math.sqrt(Math.max(1e-12, sumSq / count - mean * mean)) : 1;
  return { lag: bestLag, peak: best, sharpness: count > 4 ? (best - mean) / deviation : 0 };
}

/**
 * Finds where `target` sits inside `reference`. Coarse search over every possible position at
 * 10 values/s, then a fine search at 100 values/s around the best candidate.
 */
export function findSyncOffset(
  reference: ArrayLike<number>,
  target: ArrayLike<number>,
  rate = SYNC_RATE,
): SyncMatch | null {
  const coarseStep = Math.max(1, Math.round(rate / 10));
  if (reference.length < rate || target.length < rate) return null;
  const refCoarse = onsets(reference, coarseStep);
  const tgtCoarse = onsets(target, coarseStep);
  const coarse = correlate(refCoarse, tgtCoarse, -tgtCoarse.length, refCoarse.length);
  if (!Number.isFinite(coarse.peak)) return null;

  const refFine = onsets(reference, 1);
  const tgtFine = onsets(target, 1);
  const centre = coarse.lag * coarseStep;
  const fine = correlate(refFine, tgtFine, centre - coarseStep * 2, centre + coarseStep * 2);
  const lag = Number.isFinite(fine.peak) ? fine.lag : centre;
  // A true match towers over every other position: unrelated recordings peak around 3.5–5.5
  // standard deviations above the average alignment, real matches well beyond 8.
  const confidence = Math.max(0, Math.min(1, (coarse.sharpness - 5) / 5));
  return { offsetSec: lag / rate, confidence };
}

const envelopeCache = new Map<string, Promise<Float32Array | null>>();

async function decodeEnvelope(src: string): Promise<Float32Array | null> {
  const Ctor: typeof AudioContext | undefined =
    typeof window === 'undefined'
      ? undefined
      : window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  let ctx: AudioContext;
  try {
    ctx = new Ctor({ sampleRate: 8000 });
  } catch {
    ctx = new Ctor();
  }
  try {
    const response = await fetch(src);
    if (!response.ok) return null;
    const buffer = await ctx.decodeAudioData(await response.arrayBuffer());
    const hop = Math.max(1, Math.round(buffer.sampleRate / SYNC_RATE));
    const frames = Math.min(Math.floor(buffer.length / hop), MAX_SECONDS * SYNC_RATE);
    const out = new Float32Array(frames);
    const channels = Array.from({ length: Math.min(2, buffer.numberOfChannels) }, (_, c) => buffer.getChannelData(c));
    for (let i = 0; i < frames; i++) {
      let sum = 0;
      for (const data of channels) {
        for (let j = i * hop, end = j + hop; j < end; j++) sum += data[j] * data[j];
      }
      out[i] = Math.sqrt(sum / (hop * channels.length));
    }
    return out;
  } catch {
    return null;
  } finally {
    await ctx.close().catch(() => {});
  }
}

/** Loudness envelope of a media file (cached per source), or null when it cannot be read. */
export function loadSyncEnvelope(asset: MediaAsset): Promise<Float32Array | null> {
  const key = asset.localPath || asset.src;
  const cached = envelopeCache.get(key);
  if (cached) return cached;
  const job = (async () => {
    if (asset.localPath && isTauri() && !isAndroid()) {
      try {
        const { invoke } = await import('@tauri-apps/api/core');
        const values = await invoke<number[]>('extract_audio_envelope', {
          path: asset.localPath,
          rate: SYNC_RATE,
          maxSeconds: MAX_SECONDS,
        });
        if (values.length > SYNC_RATE) return Float32Array.from(values);
      } catch {
        /* FFmpeg missing: decode in the WebView */
      }
    }
    const limit = (isAndroid() ? 180 : 450) * 1024 * 1024;
    if ((asset.sizeBytes ?? 0) > limit) return null;
    return decodeEnvelope(asset.src);
  })();
  envelopeCache.set(key, job);
  void job.then((value) => {
    if (!value) envelopeCache.delete(key);
  });
  return job;
}
