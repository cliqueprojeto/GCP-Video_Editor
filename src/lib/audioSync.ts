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

/** Turns loudness into a combined feature (log-loudness + positive onsets) that survives different microphones and gains. */
function buildFeature(envelope: ArrayLike<number>, step: number): Float32Array {
  const length = Math.floor(envelope.length / step);
  if (length === 0) return new Float32Array(0);
  const level = new Float32Array(length);
  let meanLvl = 0;
  for (let i = 0; i < length; i++) {
    let sum = 0;
    for (let j = 0; j < step; j++) sum += Math.abs(envelope[i * step + j]);
    const v = Math.log(1e-4 + sum / step);
    level[i] = v;
    meanLvl += v;
  }
  meanLvl /= length;

  // Combine zero-mean log-envelope (captures speech cadence & pauses) with onset spikes (captures transients)
  const out = new Float32Array(length);
  let mean = 0;
  for (let i = 0; i < length; i++) {
    const envPart = level[i] - meanLvl;
    const onsetPart = i > 0 ? Math.max(0, level[i] - level[i - 1]) * 1.8 : 0;
    out[i] = envPart * 0.45 + onsetPart * 0.55;
    mean += out[i];
  }
  mean /= length;
  for (let i = 0; i < length; i++) {
    out[i] -= mean;
  }
  return out;
}

/** Normalized cross-correlation over overlapping stretches (invariant to clip length and gain differences). */
function correlateNormalized(a: Float32Array, b: Float32Array, lagFrom: number, lagTo: number) {
  let best = -Infinity;
  let bestLag = 0;
  let sum = 0;
  let sumSq = 0;
  let count = 0;
  // Require a meaningful shared stretch so edge overlaps cannot win by coincidence.
  const minOverlap = Math.max(6, Math.floor(Math.min(a.length, b.length) * 0.25));
  for (let lag = lagFrom; lag <= lagTo; lag++) {
    const from = Math.max(0, -lag);
    const to = Math.min(b.length, a.length - lag);
    const overlap = to - from;
    if (overlap < minOverlap) continue;
    let dot = 0;
    let energyA = 0;
    let energyB = 0;
    for (let i = from; i < to; i++) {
      const va = a[i + lag];
      const vb = b[i];
      dot += va * vb;
      energyA += va * va;
      energyB += vb * vb;
    }
    const denom = Math.sqrt(energyA * energyB);
    if (denom < 1e-8) continue;
    // Slight preference for wider overlaps when correlation ties
    const ncc = dot / denom;
    sum += ncc;
    sumSq += ncc * ncc;
    count++;
    if (ncc > best) {
      best = ncc;
      bestLag = lag;
    }
  }
  const mean = count ? sum / count : 0;
  const deviation = count ? Math.sqrt(Math.max(1e-12, sumSq / count - mean * mean)) : 1;
  return {
    lag: bestLag,
    peak: best,
    sharpness: count > 4 ? (best - mean) / deviation : 0,
  };
}

/**
 * Slices a loudness envelope to match a clip's trimmed range (`trimStart .. trimStart + duration`).
 */
export function sliceEnvelopeForClip(
  envelope: ArrayLike<number>,
  trimStart: number,
  duration: number,
  rate = SYNC_RATE,
): Float32Array {
  const from = Math.max(0, Math.floor(Math.max(0, trimStart) * rate));
  const to = Math.min(envelope.length, Math.ceil(Math.max(0, trimStart + duration) * rate));
  if (to <= from) return new Float32Array(0);
  const out = new Float32Array(to - from);
  for (let i = from; i < to; i++) out[i - from] = envelope[i];
  return out;
}

/**
 * Finds where `target` sits inside `reference`. Coarse search over every possible position at
 * 10 values/s, then a fine search at 100 values/s around the best candidates.
 */
export function findSyncOffset(
  reference: ArrayLike<number>,
  target: ArrayLike<number>,
  rate = SYNC_RATE,
): SyncMatch | null {
  const minSamples = Math.max(20, Math.round(rate * 0.5));
  if (reference.length < minSamples || target.length < minSamples) return null;

  const coarseStep = Math.max(1, Math.round(rate / 10));
  const refCoarse = buildFeature(reference, coarseStep);
  const tgtCoarse = buildFeature(target, coarseStep);
  const coarse = correlateNormalized(refCoarse, tgtCoarse, -tgtCoarse.length, refCoarse.length);
  if (!Number.isFinite(coarse.peak)) return null;

  const refFine = buildFeature(reference, 1);
  const tgtFine = buildFeature(target, 1);
  const centre = coarse.lag * coarseStep;
  const fineRadius = Math.max(coarseStep * 3, 25);
  const fine = correlateNormalized(refFine, tgtFine, centre - fineRadius, centre + fineRadius);
  const lag = Number.isFinite(fine.peak) ? fine.lag : centre;
  const peakNcc = Math.max(coarse.peak, Number.isFinite(fine.peak) ? fine.peak : -1);

  // Combine sharpness (z-score) from coarse & fine with absolute NCC peak so short clips
  // (where theoretical max z-score is bounded by sqrt(N)) still score high on genuine matches,
  // while unrelated signals (low NCC & low sharpness) are cleanly rejected.
  const bestSharpness = Math.max(coarse.sharpness, Number.isFinite(fine.sharpness) ? fine.sharpness : 0);
  const sharpScore = Math.max(0, Math.min(1, (bestSharpness - 3.0) / 4.5));
  const nccScore = Math.max(0, Math.min(1, (peakNcc - 0.24) / 0.46));
  const confidence =
    peakNcc >= 0.62
      ? Math.max(nccScore, sharpScore)
      : Math.min(1, sharpScore * 0.6 + nccScore * 0.4);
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
