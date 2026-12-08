/**
 * Real-time & Export Audio Dynamics:
 *  - Integrated Loudness Normalization (-14 LUFS target)
 *  - Voice-Triggered Auto-Ducking (lowers music/background clips when voice is active)
 *
 * Shared by both live preview (`usePlaybackEngine.ts`) and FFmpeg export (`nativeRender.ts`).
 */
import type { MediaAsset, ProjectData, TimelineClip } from '../types/editor';
import { loadSyncEnvelope, SYNC_RATE } from './audioSync';

export const TARGET_LUFS = -14;
export const DUCK_GAIN = 0.25; // ~ -12 dB reduction when voice is active
export const DUCK_VOICE_THRESHOLD_DB = -34;
export const DUCK_HOLD_SEC = 0.32;

const clamp = (v: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, v));

export interface DuckInterval {
  start: number;
  end: number;
}

/**
 * Estimates the linear gain multiplier needed to bring an RMS envelope slice
 * to the broadcast/streaming target of -14 LUFS.
 * Uses gated RMS (ignoring silent frames below -55 dBFS) so pauses do not skew loudness.
 */
export function computeNormalizeGainFromEnvelope(
  envelope: ArrayLike<number>,
  startIdx = 0,
  endIdx = envelope.length,
  targetLufs = TARGET_LUFS,
): number {
  const from = Math.max(0, Math.floor(startIdx));
  const to = Math.min(envelope.length, Math.ceil(endIdx));
  if (to <= from) return 1;

  // Silence gate at -55 dBFS (~0.00178 linear)
  const gateThreshold = 0.0018;
  let sumSq = 0;
  let activeCount = 0;
  let maxVal = 0;

  for (let i = from; i < to; i++) {
    const v = Math.abs(envelope[i]);
    if (v > maxVal) maxVal = v;
    if (v >= gateThreshold) {
      sumSq += v * v;
      activeCount++;
    }
  }

  if (activeCount === 0 || maxVal < 1e-4) {
    return 1;
  }

  const gatedRms = Math.sqrt(sumSq / activeCount);
  // Approximate integrated LUFS from gated RMS (for speech/music, LUFS ~ 20*log10(rms) - 0.7)
  const estimatedLufs = 20 * Math.log10(Math.max(1e-6, gatedRms)) - 0.7;
  const gainDb = clamp(targetLufs - estimatedLufs, -12, 12);
  let linear = Math.pow(10, gainDb / 20);

  // Soft peak headroom guard so peaks do not push hard into clipping
  if (maxVal * linear > 1.45) {
    linear = Math.max(0.25, 1.45 / maxVal);
  }

  return Number(clamp(linear, 0.25, 3.8).toFixed(3));
}

/**
 * Synchronous loudness estimate using the clip's cached envelope or waveform peaks.
 * Used immediately in the playback loop while async full envelopes load in the background.
 */
export function estimateClipNormalizeGain(
  clip: TimelineClip,
  asset: MediaAsset | undefined,
  envelope: Float32Array | null | undefined,
): number {
  if (!clip.audio.normalizeLufs) return 1;

  const speed = clip.speed || 1;
  const srcStart = Math.max(0, clip.trimStart || 0);
  const srcEnd = srcStart + clip.duration * speed;

  if (envelope && envelope.length > 0) {
    return computeNormalizeGainFromEnvelope(
      envelope,
      srcStart * SYNC_RATE,
      srcEnd * SYNC_RATE,
      TARGET_LUFS,
    );
  }

  // Fallback to waveform peaks (already normalized 0..1 relative to peak, approximate crest factor)
  if (asset?.waveform && asset.waveform.length > 4) {
    const srcDur = Math.max(0.1, asset.duration || clip.sourceDuration || clip.duration);
    const from = Math.floor((srcStart / srcDur) * asset.waveform.length);
    const to = Math.ceil((srcEnd / srcDur) * asset.waveform.length);
    // Waveform peaks are normalized to peak=1; average speech RMS is ~0.25 of peak
    const scaled = new Float32Array(Math.max(1, to - from));
    for (let i = from; i < to; i++) {
      scaled[i - from] = (asset.waveform[clamp(i, 0, asset.waveform.length - 1)] ?? 0) * 0.28;
    }
    return computeNormalizeGainFromEnvelope(scaled, 0, scaled.length, TARGET_LUFS);
  }

  // Conservative broadcast lift if no waveform/envelope is available yet
  return 1.25;
}

/**
 * Determines whether `candidate` acts as a voice/foreground trigger for ducking `target`.
 */
export function isVoiceTriggerClip(
  candidate: TimelineClip,
  target: TimelineClip,
  project: ProjectData,
): boolean {
  if (candidate.id === target.id) return false;
  if (candidate.audio.muted || candidate.audioDetached || (candidate.audio.volume ?? 1) <= 0.01) {
    return false;
  }
  if (candidate.audio.autoDucking) return false;
  const track = project.tracks.find((tr) => tr.id === candidate.trackId);
  if (!track || track.muted) return false;

  // Voiceover tracks are always voice triggers
  if (candidate.kind === 'voiceover' || track.kind === 'voiceover') return true;
  // Video clips with audio are voice triggers for ducked music/audio tracks
  if (candidate.kind === 'video') {
    const asset = project.assets.find((a) => a.id === candidate.assetId);
    return Boolean(asset?.hasAudio);
  }
  // Audio clips without autoDucking can also trigger ducking on clips with autoDucking
  if (candidate.kind === 'audio') {
    const asset = project.assets.find((a) => a.id === candidate.assetId);
    return Boolean(asset?.hasAudio);
  }
  return false;
}

/**
 * Returns the RMS level (0..1) of a clip at timeline instant `time`, looking across a small window
 * (`holdSec`) so short gaps between words keep ducking smooth instead of pumping.
 */
function sampleVoiceActivityAt(
  clip: TimelineClip,
  time: number,
  envelope: Float32Array | null | undefined,
  holdSec = DUCK_HOLD_SEC,
): boolean {
  const half = holdSec * 0.5;
  if (time + half < clip.start || time - half > clip.start + clip.duration) return false;

  if (!envelope || envelope.length === 0) {
    // Envelope not loaded yet: treat an active overlapping voiceover/voice clip as speaking
    return time >= clip.start && time <= clip.start + clip.duration;
  }

  const speed = clip.speed || 1;
  const localFrom = Math.max(0, time - half - clip.start);
  const localTo = Math.min(clip.duration, time + half - clip.start);
  if (localTo <= localFrom) return false;

  const srcFrom = Math.max(0, (clip.trimStart || 0) + localFrom * speed);
  const srcTo = Math.max(srcFrom, (clip.trimStart || 0) + localTo * speed);
  const idxFrom = Math.max(0, Math.floor(srcFrom * SYNC_RATE));
  const idxTo = Math.min(envelope.length, Math.ceil(srcTo * SYNC_RATE));
  if (idxTo <= idxFrom) return false;

  const thresholdLinear = Math.pow(10, DUCK_VOICE_THRESHOLD_DB / 20);
  const clipVol = clamp(clip.audio.volume ?? 1, 0, 2);

  for (let i = idxFrom; i < idxTo; i++) {
    if (envelope[i] * clipVol >= thresholdLinear) {
      return true;
    }
  }
  return false;
}

/**
 * Computes the real-time auto-ducking multiplier (DUCK_GAIN..1.0) for `clip` at timeline time `t`.
 */
export function computeAutoDuckingMultiplier(
  project: ProjectData,
  clip: TimelineClip,
  time: number,
  envelopes: Map<string, Float32Array>,
): number {
  if (!clip.audio.autoDucking) return 1;

  for (const other of project.clips) {
    if (!isVoiceTriggerClip(other, clip, project)) continue;
    if (time + DUCK_HOLD_SEC < other.start || time - DUCK_HOLD_SEC > other.start + other.duration) {
      continue;
    }
    const env = other.assetId ? envelopes.get(other.assetId) : undefined;
    if (sampleVoiceActivityAt(other, time, env, DUCK_HOLD_SEC)) {
      return DUCK_GAIN;
    }
  }
  return 1;
}

/**
 * Computes merged timeline intervals (relative to the clip's visible segment start)
 * where `clip` should be ducked during export.
 */
export function computeDuckIntervalsForClip(
  project: ProjectData,
  clip: TimelineClip,
  visStart: number,
  visEnd: number,
  envelopes: Map<string, Float32Array>,
): DuckInterval[] {
  if (!clip.audio.autoDucking || visEnd <= visStart) return [];

  const triggers = project.clips.filter(
    (other) =>
      isVoiceTriggerClip(other, clip, project) &&
      other.start + other.duration > visStart &&
      other.start < visEnd,
  );
  if (triggers.length === 0) return [];

  const step = 0.05; // 50ms resolution
  const raw: DuckInterval[] = [];
  let inDuck = false;
  let segStart = 0;

  for (let t = visStart; t <= visEnd; t += step) {
    const active = triggers.some((tr) =>
      sampleVoiceActivityAt(tr, t, tr.assetId ? envelopes.get(tr.assetId) : undefined, DUCK_HOLD_SEC),
    );
    const rel = Math.max(0, t - visStart);
    if (active && !inDuck) {
      inDuck = true;
      segStart = rel;
    } else if (!active && inDuck) {
      inDuck = false;
      raw.push({ start: Number(segStart.toFixed(3)), end: Number(rel.toFixed(3)) });
    }
  }
  if (inDuck) {
    raw.push({ start: Number(segStart.toFixed(3)), end: Number((visEnd - visStart).toFixed(3)) });
  }

  // Merge adjacent intervals within 0.25s so FFmpeg filter strings stay compact and smooth
  const merged: DuckInterval[] = [];
  for (const seg of raw) {
    const last = merged[merged.length - 1];
    if (last && seg.start <= last.end + 0.25) {
      last.end = Math.max(last.end, seg.end);
    } else if (seg.end - seg.start >= 0.05) {
      merged.push({ ...seg });
    }
  }
  return merged;
}

/**
 * Background envelope cache used by preview & export dynamics (LUFS + Auto-Ducking).
 */
const dynamicsEnvelopes = new Map<string, Float32Array>();
const loadingEnvelopes = new Set<string>();

export function getCachedDynamicsEnvelope(assetId: string | undefined): Float32Array | undefined {
  return assetId ? dynamicsEnvelopes.get(assetId) : undefined;
}

export function getDynamicsEnvelopeMap(): Map<string, Float32Array> {
  return dynamicsEnvelopes;
}

export function prefetchDynamicsEnvelope(asset: MediaAsset | undefined): void {
  if (!asset || !asset.hasAudio || asset.missing) return;
  if (dynamicsEnvelopes.has(asset.id) || loadingEnvelopes.has(asset.id)) return;
  loadingEnvelopes.add(asset.id);
  void loadSyncEnvelope(asset)
    .then((env) => {
      if (env && env.length > 0) {
        dynamicsEnvelopes.set(asset.id, env);
      }
    })
    .catch(() => {})
    .finally(() => {
      loadingEnvelopes.delete(asset.id);
    });
}

export async function loadAllDynamicsEnvelopes(project: ProjectData): Promise<Map<string, Float32Array>> {
  const needed = new Set<string>();
  const hasDucking = project.clips.some((c) => c.audio.autoDucking && !c.audio.muted);
  for (const clip of project.clips) {
    if (!clip.assetId) continue;
    if (clip.audio.normalizeLufs || hasDucking) {
      needed.add(clip.assetId);
    }
  }
  await Promise.all(
    Array.from(needed).map(async (assetId) => {
      if (dynamicsEnvelopes.has(assetId)) return;
      const asset = project.assets.find((a) => a.id === assetId);
      if (!asset || !asset.hasAudio || asset.missing) return;
      const env = await loadSyncEnvelope(asset);
      if (env && env.length > 0) {
        dynamicsEnvelopes.set(assetId, env);
      }
    }),
  );
  return dynamicsEnvelopes;
}
