import type { TimelineClip } from '../types/editor';

export interface SilenceSegment {
  start: number;
  end: number;
  duration: number;
}

export interface TimeRange {
  start: number;
  end: number;
}

export interface SrtCue {
  index: number;
  start: number;
  end: number;
  text: string;
}

/**
 * Analyzes a Web Audio AudioBuffer and returns silent regions whose RMS falls
 * below `thresholdDb` (dBFS) for at least `minSilenceSec` seconds.
 */
export function detectSilences(
  audioBuffer: AudioBuffer,
  thresholdDb = -36,
  minSilenceSec = 0.45,
): SilenceSegment[] {
  const sampleRate = audioBuffer.sampleRate;
  const totalSamples = audioBuffer.length;
  const numChannels = audioBuffer.numberOfChannels;

  if (!sampleRate || !totalSamples || !numChannels) {
    return [];
  }

  const windowSec = 0.02; // 20ms analysis frames
  const windowSamples = Math.max(1, Math.floor(sampleRate * windowSec));
  const thresholdLinear = Math.pow(10, thresholdDb / 20);

  const channels: Float32Array[] = [];
  for (let ch = 0; ch < numChannels; ch += 1) {
    channels.push(audioBuffer.getChannelData(ch));
  }

  const silences: SilenceSegment[] = [];
  let inSilence = false;
  let silenceStart = 0;

  for (let offset = 0; offset < totalSamples; offset += windowSamples) {
    const end = Math.min(totalSamples, offset + windowSamples);
    const count = end - offset;
    let sumSq = 0;

    for (let i = offset; i < end; i += 1) {
      let mixed = 0;
      for (let ch = 0; ch < numChannels; ch += 1) {
        mixed += channels[ch][i];
      }
      mixed /= numChannels;
      sumSq += mixed * mixed;
    }

    const rms = Math.sqrt(sumSq / count);
    const isSilent = rms < thresholdLinear;
    const currentTime = offset / sampleRate;

    if (isSilent && !inSilence) {
      inSilence = true;
      silenceStart = currentTime;
    } else if (!isSilent && inSilence) {
      inSilence = false;
      const duration = currentTime - silenceStart;
      if (duration >= minSilenceSec) {
        silences.push({
          start: Number(silenceStart.toFixed(3)),
          end: Number(currentTime.toFixed(3)),
          duration: Number(duration.toFixed(3)),
        });
      }
    }
  }

  if (inSilence) {
    const totalDuration = totalSamples / sampleRate;
    const duration = totalDuration - silenceStart;
    if (duration >= minSilenceSec) {
      silences.push({
        start: Number(silenceStart.toFixed(3)),
        end: Number(totalDuration.toFixed(3)),
        duration: Number(duration.toFixed(3)),
      });
    }
  }

  return silences;
}

/**
 * Computes audible (non-silent) ranges from a list of silence segments, keeping
 * a small breathing margin (`paddingSec`) around speech transitions.
 */
export function getNonSilentRanges(
  totalDuration: number,
  silences: SilenceSegment[],
  paddingSec = 0.08,
): TimeRange[] {
  if (totalDuration <= 0) return [];
  if (silences.length === 0) return [{ start: 0, end: totalDuration }];

  const sorted = [...silences].sort((a, b) => a.start - b.start);
  const ranges: TimeRange[] = [];
  let cursor = 0;

  for (const seg of sorted) {
    const cutStart = Math.max(cursor, seg.start + paddingSec);
    const cutEnd = Math.min(totalDuration, seg.end - paddingSec);
    if (cutEnd <= cutStart) continue;

    if (cutStart > cursor) {
      ranges.push({
        start: Number(cursor.toFixed(3)),
        end: Number(cutStart.toFixed(3)),
      });
    }
    cursor = Math.max(cursor, cutEnd);
  }

  if (cursor < totalDuration) {
    ranges.push({
      start: Number(cursor.toFixed(3)),
      end: Number(totalDuration.toFixed(3)),
    });
  }

  return ranges.filter((r) => r.end - r.start > 0.05);
}

function pad2(n: number): string {
  return String(Math.floor(n)).padStart(2, '0');
}

function pad3(n: number): string {
  return String(Math.floor(n)).padStart(3, '0');
}

export function formatSrtTime(seconds: number): string {
  const clamped = Math.max(0, seconds);
  const totalMs = Math.round(clamped * 1000);
  const hours = Math.floor(totalMs / 3_600_000);
  const minutes = Math.floor((totalMs % 3_600_000) / 60_000);
  const secs = Math.floor((totalMs % 60_000) / 1000);
  const ms = totalMs % 1000;
  return `${pad2(hours)}:${pad2(minutes)}:${pad2(secs)},${pad3(ms)}`;
}

export function formatVttTime(seconds: number): string {
  return formatSrtTime(seconds).replace(',', '.');
}

function subtitleClipsToCues(clips: TimelineClip[]): SrtCue[] {
  const subs = clips
    .filter((c) => c.kind === 'subtitle' && c.textStyle?.text.trim())
    .sort((a, b) => a.start - b.start);

  return subs.map((clip, idx) => ({
    index: idx + 1,
    start: Math.max(0, clip.start),
    end: Math.max(clip.start + 0.1, clip.start + clip.duration),
    text: (clip.textStyle?.text ?? '').trim(),
  }));
}

export function clipsToSrt(clips: TimelineClip[]): string {
  const cues = subtitleClipsToCues(clips);
  return cues
    .map(
      (cue) =>
        `${cue.index}\n${formatSrtTime(cue.start)} --> ${formatSrtTime(cue.end)}\n${cue.text}`,
    )
    .join('\n\n');
}

export function clipsToVtt(clips: TimelineClip[]): string {
  const cues = subtitleClipsToCues(clips);
  const body = cues
    .map(
      (cue) =>
        `${cue.index}\n${formatVttTime(cue.start)} --> ${formatVttTime(cue.end)}\n${cue.text}`,
    )
    .join('\n\n');
  return body ? `WEBVTT\n\n${body}` : 'WEBVTT\n';
}

function parseTimestamp(ts: string): number | null {
  const cleaned = ts.trim().replace(',', '.');
  const match = cleaned.match(/^(?:(\d{1,2}):)?(\d{1,2}):(\d{1,2})(?:\.(\d{1,3}))?$/);
  if (!match) return null;
  const hours = match[1] ? Number.parseInt(match[1], 10) : 0;
  const minutes = Number.parseInt(match[2], 10);
  const seconds = Number.parseInt(match[3], 10);
  const msRaw = (match[4] ?? '0').padEnd(3, '0').slice(0, 3);
  const ms = Number.parseInt(msRaw, 10);
  return hours * 3600 + minutes * 60 + seconds + ms / 1000;
}

/**
 * Parses SRT or WebVTT subtitle text into ordered cues.
 */
export function parseSrt(content: string): SrtCue[] {
  const normalized = content
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/^WEBVTT[^\n]*\n+/i, '');

  const blocks = normalized.split(/\n{2,}/);
  const cues: SrtCue[] = [];

  for (const rawBlock of blocks) {
    const lines = rawBlock
      .split('\n')
      .map((l) => l.trimEnd())
      .filter((l) => l.trim().length > 0);
    if (lines.length === 0) continue;

    let timeLineIdx = -1;
    for (let i = 0; i < lines.length; i += 1) {
      if (lines[i].includes('-->')) {
        timeLineIdx = i;
        break;
      }
    }
    if (timeLineIdx === -1) continue;

    const timeLine = lines[timeLineIdx];
    const [rawStart, rawEndRest] = timeLine.split('-->');
    if (!rawStart || !rawEndRest) continue;

    // Strip optional WebVTT cue settings after the end timestamp (e.g. "align:center")
    const rawEnd = rawEndRest.trim().split(/\s+/)[0];
    const start = parseTimestamp(rawStart);
    const end = parseTimestamp(rawEnd);
    if (start === null || end === null) continue;

    const text = lines
      .slice(timeLineIdx + 1)
      .join('\n')
      .replace(/<[^>]+>/g, '')
      .trim();
    if (!text) continue;

    cues.push({
      index: cues.length + 1,
      start: Number(start.toFixed(3)),
      end: Number(Math.max(start + 0.1, end).toFixed(3)),
      text,
    });
  }

  return cues;
}
