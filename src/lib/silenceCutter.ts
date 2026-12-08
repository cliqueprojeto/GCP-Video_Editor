/**
 * Accurate Silence Detection & Cutting for Audio Tracks and Video+Audio Clips.
 *
 * Fixes two critical flaws from the legacy silence cutter:
 *  1. Respects each clip's `trimStart`, `duration`, and `speed` (instead of assuming trimStart === 0).
 *  2. Supports cutting silences on audio/voiceover tracks independently without deleting video clips,
 *     and never deletes silent/detached video clips when targeting video+audio.
 *  3. Uses the native FFmpeg envelope extractor (`loadSyncEnvelope`) on desktop with Web Audio
 *     fallback on browser/Android so large MP4/MKV files always work reliably.
 */
import type { MediaAsset, ProjectData, TimelineClip } from '../types/editor';
import { loadSyncEnvelope, SYNC_RATE } from './audioSync';
import type { SilenceSegment, TimeRange } from './silenceDetector';
import { getNonSilentRanges } from './silenceDetector';

export type SilenceCutTarget = 'audio-only' | 'video-audio' | 'selected';

export interface SilenceCutOptions {
  target: SilenceCutTarget;
  thresholdDb: number;
  minSilenceSec: number;
  paddingSec?: number;
  closeGaps?: boolean;
  selectedClipId?: string | null;
}

export interface ClipSilencePlan {
  clipId: string;
  clipName: string;
  clipKind: TimelineClip['kind'];
  trackId: string;
  silences: SilenceSegment[];
  keepRanges: TimeRange[];
  savedSec: number;
}

export interface SilenceAnalysisResult {
  plans: ClipSilencePlan[];
  totalSilences: number;
  totalSavedSec: number;
  skippedVideoWithoutAudio: number;
}

/**
 * Detects silent segments inside a clip's visible timeline window (`0..clip.duration`),
 * mapping accurately through `clip.trimStart` and `clip.speed`.
 */
export function detectSilencesFromEnvelope(
  envelope: ArrayLike<number>,
  clip: Pick<TimelineClip, 'trimStart' | 'duration' | 'speed'>,
  thresholdDb = -36,
  minSilenceSec = 0.45,
  rate = SYNC_RATE,
): SilenceSegment[] {
  if (!envelope.length || clip.duration <= 0.1 || rate <= 0) return [];

  const speed = clip.speed || 1;
  const trimStart = Math.max(0, clip.trimStart || 0);
  const srcStartIdx = Math.max(0, Math.floor(trimStart * rate));
  const srcEndIdx = Math.min(envelope.length, Math.ceil((trimStart + clip.duration * speed) * rate));
  if (srcEndIdx <= srcStartIdx) return [];

  const thresholdLinear = Math.pow(10, thresholdDb / 20);
  const silences: SilenceSegment[] = [];
  let inSilence = false;
  let silenceStartTimeline = 0;

  for (let i = srcStartIdx; i < srcEndIdx; i++) {
    const isSilent = Math.abs(envelope[i]) < thresholdLinear;
    const timelineSec = (i - srcStartIdx) / (rate * speed);

    if (isSilent && !inSilence) {
      inSilence = true;
      silenceStartTimeline = timelineSec;
    } else if (!isSilent && inSilence) {
      inSilence = false;
      const dur = timelineSec - silenceStartTimeline;
      if (dur >= minSilenceSec) {
        silences.push({
          start: Number(silenceStartTimeline.toFixed(3)),
          end: Number(timelineSec.toFixed(3)),
          duration: Number(dur.toFixed(3)),
        });
      }
    }
  }

  if (inSilence) {
    const endSec = Math.min(clip.duration, (srcEndIdx - srcStartIdx) / (rate * speed));
    const dur = endSec - silenceStartTimeline;
    if (dur >= minSilenceSec) {
      silences.push({
        start: Number(silenceStartTimeline.toFixed(3)),
        end: Number(endSec.toFixed(3)),
        duration: Number(dur.toFixed(3)),
      });
    }
  }

  return silences;
}

/**
 * Resolves which clips should be analyzed for silence cutting.
 * Crucially protects video clips that have no audio or whose audio was detached/muted.
 */
export function selectSilenceTargetClips(
  project: ProjectData,
  target: SilenceCutTarget,
  selectedClipId?: string | null,
): { clips: TimelineClip[]; skippedVideoWithoutAudio: number } {
  const assets = new Map<string, MediaAsset>(project.assets.map((a) => [a.id, a]));
  let skippedVideoWithoutAudio = 0;

  const hasUsableAudio = (c: TimelineClip): boolean => {
    if (!c.assetId || c.frozen || c.reversed) return false;
    const asset = assets.get(c.assetId);
    if (!asset || asset.missing) return false;
    if (c.kind === 'audio' || c.kind === 'voiceover') {
      return !c.audio.muted;
    }
    if (c.kind === 'video') {
      if (!asset.hasAudio || c.audio.muted || c.audioDetached) {
        skippedVideoWithoutAudio++;
        return false;
      }
      return true;
    }
    return false;
  };

  if (target === 'selected') {
    const sel = project.clips.find((c) => c.id === selectedClipId);
    if (sel && hasUsableAudio(sel)) {
      return { clips: [sel], skippedVideoWithoutAudio };
    }
    return { clips: [], skippedVideoWithoutAudio };
  }

  if (target === 'audio-only') {
    // Only cut clips on audio/voiceover tracks — NEVER touch video clips!
    const audioClips = project.clips
      .filter((c) => (c.kind === 'audio' || c.kind === 'voiceover') && hasUsableAudio(c))
      .sort((a, b) => a.start - b.start);
    return { clips: audioClips, skippedVideoWithoutAudio: 0 };
  }

  // 'video-audio': video clips that genuinely carry active embedded audio
  const videoClips = project.clips
    .filter((c) => c.kind === 'video' && hasUsableAudio(c))
    .sort((a, b) => a.start - b.start);
  return { clips: videoClips, skippedVideoWithoutAudio };
}

/**
 * Analyzes target clips and builds a deterministic silence removal plan without mutating the project.
 */
export async function analyzeSilencesForProject(
  project: ProjectData,
  opts: SilenceCutOptions,
): Promise<SilenceAnalysisResult> {
  const { clips, skippedVideoWithoutAudio } = selectSilenceTargetClips(
    project,
    opts.target,
    opts.selectedClipId,
  );
  const assets = new Map(project.assets.map((a) => [a.id, a]));
  const padding = opts.paddingSec ?? 0.08;
  const plans: ClipSilencePlan[] = [];
  let totalSilences = 0;
  let totalSavedSec = 0;

  for (const clip of clips) {
    const asset = clip.assetId ? assets.get(clip.assetId) : undefined;
    if (!asset) continue;
    const envelope = await loadSyncEnvelope(asset);
    if (!envelope || envelope.length < 10) continue;

    const silences = detectSilencesFromEnvelope(
      envelope,
      clip,
      opts.thresholdDb,
      opts.minSilenceSec,
      SYNC_RATE,
    );
    if (silences.length === 0) continue;

    const keepRanges = getNonSilentRanges(clip.duration, silences, padding);
    // Safety guard: never wipe out the entire clip if threshold was set too high
    if (keepRanges.length === 0) continue;
    // If nothing meaningful would actually be trimmed, skip
    const keptDur = keepRanges.reduce((acc, r) => acc + (r.end - r.start), 0);
    const savedSec = Math.max(0, clip.duration - keptDur);
    if (savedSec < 0.08) continue;

    plans.push({
      clipId: clip.id,
      clipName: clip.name,
      clipKind: clip.kind,
      trackId: clip.trackId,
      silences,
      keepRanges,
      savedSec: Number(savedSec.toFixed(2)),
    });
    totalSilences += silences.length;
    totalSavedSec += savedSec;
  }

  return {
    plans,
    totalSilences,
    totalSavedSec: Number(totalSavedSec.toFixed(2)),
    skippedVideoWithoutAudio,
  };
}

/**
 * Pure project transformation that applies a `SilenceAnalysisResult` cleanly:
 * replaces each analyzed clip with its non-silent segments (either keeping timeline positions
 * or closing gaps when `closeGaps` is true).
 */
export function applySilencePlansToClips(
  clips: TimelineClip[],
  plans: ClipSilencePlan[],
  closeGaps: boolean,
  makeId: () => string,
): { clips: TimelineClip[]; segmentsRemoved: number; clipsAffected: number } {
  if (plans.length === 0) {
    return { clips, segmentsRemoved: 0, clipsAffected: 0 };
  }

  const planByClip = new Map(plans.map((p) => [p.clipId, p]));
  const nextClips: TimelineClip[] = [];
  let segmentsRemoved = 0;
  let clipsAffected = 0;

  for (const clip of clips) {
    const plan = planByClip.get(clip.id);
    if (!plan || plan.keepRanges.length === 0) {
      nextClips.push(clip);
      continue;
    }

    clipsAffected++;
    segmentsRemoved += plan.silences.length;
    const speed = clip.speed || 1;
    let cursor = clip.start;

    plan.keepRanges.forEach((range, idx) => {
      const segDur = Number((range.end - range.start).toFixed(3));
      if (segDur < 0.05) return;
      const start = closeGaps ? Number(cursor.toFixed(3)) : Number((clip.start + range.start).toFixed(3));
      const trimStart = Number(((clip.trimStart || 0) + range.start * speed).toFixed(3));
      nextClips.push({
        ...clip,
        id: idx === 0 ? clip.id : makeId(),
        start,
        duration: segDur,
        trimStart,
      });
      cursor += segDur;
    });
  }

  // If closeGaps is enabled, also close gaps between consecutive clips on affected tracks
  if (closeGaps) {
    const affectedTracks = new Set(plans.map((p) => p.trackId));
    for (const trackId of affectedTracks) {
      const lane = nextClips
        .filter((c) => c.trackId === trackId)
        .sort((a, b) => a.start - b.start);
      if (lane.length <= 1) continue;
      let cursor = lane[0].start;
      for (const c of lane) {
        if (c.start > cursor + 0.005) {
          c.start = Number(cursor.toFixed(3));
        }
        cursor = Math.max(cursor, c.start + c.duration);
      }
    }
  }

  return { clips: nextClips, segmentsRemoved, clipsAffected };
}
