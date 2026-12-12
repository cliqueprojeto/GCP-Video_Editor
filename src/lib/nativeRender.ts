/**
 * Desktop export pipeline (Linux, Windows, macOS with FFmpeg).
 *
 * Before 1.2 the FFmpeg export only received the *first* media clip plus a brightness/contrast
 * filter: texts, subtitles, stickers, transitions, masks, VFX, other clips and tracks were lost
 * ("recursos não sendo aplicados"). Now every frame is composed by the same compositor used by the
 * preview and streamed to FFmpeg (JPEG over raw IPC), which encodes with the verified GPU encoder
 * and mixes every audio clip natively (trim, speed, volume, pan, fades, EQ, noise reduction).
 */
import { setChromaKeyQuality } from './chromaKey';
import type { MediaAsset, ProjectData, TimelineClip } from '../types/editor';
import { plainFrameAt, renderFrame, type MediaSource } from './compositor';
import { getHiddenMediaHost, needsCrossOrigin } from './usePlaybackEngine';
import {
  computeDuckIntervalsForClip,
  DUCK_GAIN,
  estimateClipNormalizeGain,
  loadAllDynamicsEnvelopes,
  type DuckInterval,
} from './audioDynamics';

/** A stretch of the timeline to export; several are joined one after the other. */
export interface ExportSegment {
  start: number;
  end: number;
}

export interface NativeRenderOptions {
  outputPath: string;
  width: number;
  height: number;
  fps: number;
  format: string;
  encoder: string;
  videoBitrateKbps: number;
  audioBitrateKbps: number;
  audioOnly: boolean;
  startTime: number;
  endTime: number;
  /** Optional stretches to export back to back (selected clips). Defaults to start → end. */
  segments?: ExportSegment[];
}

export interface NativeRenderProgress {
  stage: 'preparing' | 'audio' | 'rendering' | 'finalizing';
  progress: number;
  frame: number;
  totalFrames: number;
  /** Milliseconds spent per stage so far (diagnostics and benchmarks). */
  stats?: Record<string, number>;
}

interface AudioClipSpec {
  path: string;
  start: number;
  trim_start: number;
  duration: number;
  speed: number;
  volume: number;
  pan: number;
  fade_in: number;
  fade_out: number;
  noise_reduction: number;
  reverb: number;
  eq_low: number;
  eq_mid: number;
  eq_high: number;
  reversed: boolean;
  normalize_lufs: boolean;
  lufs_gain: number;
  compressor: boolean;
  voice_isolation: boolean;
  duck_gain: number;
  duck_intervals: DuckInterval[];
}

function host(): HTMLDivElement {
  // Same visible-size host as the preview: WebKitGTK/GStreamer stop producing frames for 2x2 videos.
  return getHiddenMediaHost();
}

function prepareVideo(vid: HTMLVideoElement, src: string): void {
  // Only opt in to CORS where the preview does: macOS asset:// URLs fail to load with it,
  // which left every video layer of the export black.
  if (needsCrossOrigin(src)) vid.crossOrigin = 'anonymous';
  vid.muted = true;
  vid.playsInline = true;
  vid.preload = 'auto';
  Object.assign(vid.style, { position: 'absolute', inset: '0', width: '160px', height: '90px' });
}

/** Loads every visual asset; videos are attached to the DOM so WebKit decodes their frames. */
export async function loadVisualSources(
  assets: MediaAsset[],
): Promise<{ map: Map<string, MediaSource>; dispose: () => void }> {
  const map = new Map<string, MediaSource>();
  const created: HTMLVideoElement[] = [];
  await Promise.all(
    assets
      .filter((a) => (a.kind === 'video' || a.kind === 'image') && a.src && !a.missing)
      .map(
        (asset) =>
          new Promise<void>((resolve) => {
            const timeout = window.setTimeout(resolve, 15000);
            const finish = () => {
              window.clearTimeout(timeout);
              resolve();
            };
            if (asset.kind === 'image') {
              const img = new Image();
              if (needsCrossOrigin(asset.src)) img.crossOrigin = 'anonymous';
              img.onload = () => {
                map.set(asset.id, img);
                finish();
              };
              img.onerror = finish;
              img.src = asset.src;
            } else {
              const vid = document.createElement('video');
              prepareVideo(vid, asset.src);
              vid.onloadeddata = () => {
                map.set(asset.id, vid);
                finish();
              };
              vid.onerror = finish;
              vid.src = asset.src;
              host().appendChild(vid);
              created.push(vid);
              vid.load();
            }
          }),
      ),
  );
  return {
    map,
    dispose: () => {
      for (const v of created) {
        v.pause();
        v.removeAttribute('src');
        v.load();
        v.remove();
      }
    },
  };
}

/** Seeks a video and waits until the requested frame is really decoded. */
export async function seekVideoExact(video: HTMLVideoElement, target: number): Promise<void> {
  const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : target + 1;
  const t = Math.max(0, Math.min(dur - 0.001, target));
  if (Math.abs(video.currentTime - t) < 0.0005 && video.readyState >= 2 && !video.seeking) return;
  await new Promise<void>((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      video.removeEventListener('seeked', onSeeked);
      resolve();
    };
    const onSeeked = () => {
      const rvfc = (video as HTMLVideoElement & {
        requestVideoFrameCallback?: (cb: () => void) => number;
      }).requestVideoFrameCallback;
      // seeked can fire before the new frame is presented on some engines
      if (rvfc && video.readyState < 2) rvfc.call(video, () => finish());
      else finish();
    };
    video.addEventListener('seeked', onSeeked);
    try {
      video.currentTime = t;
    } catch {
      finish();
    }
    window.setTimeout(finish, 2500);
  });
}

function loadVideoReader(src: string): Promise<HTMLVideoElement | null> {
  return new Promise((resolve) => {
    const vid = document.createElement('video');
    prepareVideo(vid, src);
    const timeout = window.setTimeout(() => resolve(vid.readyState >= 1 ? vid : null), 15000);
    vid.onloadeddata = () => {
      window.clearTimeout(timeout);
      resolve(vid);
    };
    vid.onerror = () => {
      window.clearTimeout(timeout);
      vid.remove();
      resolve(null);
    };
    vid.src = src;
    host().appendChild(vid);
    vid.load();
  });
}

/**
 * Per-frame media for export. Every visible video clip gets its own decoder positioned on its
 * own frame: two layers of the same file at once (a masked copy over the original, picture in
 * picture of the same take) no longer share one reader and one frame.
 */
export interface FrameSources {
  map: Map<string, MediaSource>;
  /** Positions the decoders of every clip visible at `time` and maps them by clip id. */
  sync: (time: number) => Promise<void>;
  dispose: () => void;
}

export async function loadFrameSources(project: ProjectData): Promise<FrameSources> {
  const base = await loadVisualSources(project.assets);
  const map = new Map(base.map);
  const assets = new Map(project.assets.map((asset) => [asset.id, asset]));
  const tracks = new Map(project.tracks.map((track) => [track.id, track]));
  const extra = new Map<string, HTMLVideoElement[]>();
  const created: HTMLVideoElement[] = [];
  let clipKeys: string[] = [];
  return {
    map,
    sync: async (time) => {
      for (const id of clipKeys) map.delete(id);
      clipKeys = [];
      const byAsset = new Map<string, TimelineClip[]>();
      for (const clip of project.clips) {
        if (clip.kind !== 'video' || !clip.assetId) continue;
        if (time < clip.start || time >= clip.start + clip.duration) continue;
        if (tracks.get(clip.trackId)?.hidden) continue;
        const list = byAsset.get(clip.assetId);
        if (list) list.push(clip);
        else byAsset.set(clip.assetId, [clip]);
      }
      for (const [assetId, clips] of byAsset) {
        const first = base.map.get(assetId);
        if (!(first instanceof HTMLVideoElement)) continue;
        const pool = extra.get(assetId) ?? [];
        extra.set(assetId, pool);
        for (let i = 0; i < clips.length; i++) {
          let reader: HTMLVideoElement | null = i === 0 ? first : pool[i - 1] ?? null;
          if (!reader) {
            const src = assets.get(assetId)?.src;
            reader = src ? await loadVideoReader(src) : null;
            if (!reader) continue;
            pool.push(reader);
            created.push(reader);
          }
          await seekVideoExact(reader, mediaTime(clips[i], time));
          map.set(clips[i].id, reader);
          clipKeys.push(clips[i].id);
        }
      }
    },
    dispose: () => {
      for (const v of created) {
        v.pause();
        v.removeAttribute('src');
        v.load();
        v.remove();
      }
      base.dispose();
    },
  };
}

/** Largest scale a clip reaches, so the decoded frame keeps its detail when zoomed in. */
function clipMaxScale(clip: TimelineClip): number {
  let k = Math.abs(clip.transform?.scale || 1);
  if (clip.panZoom?.enabled) k *= Math.max(clip.panZoom.startScale || 1, clip.panZoom.endScale || 1);
  for (const kf of clip.transformKeyframes ?? []) {
    if (typeof kf.values?.scale === 'number') k = Math.max(k, Math.abs(kf.values.scale));
  }
  return Math.max(1, Math.min(2, k));
}

/**
 * Export frames decoded natively by FFmpeg, one sequential reader per clip.
 *
 * The WebView readers (one <video> sought to every frame) were the reason exports came out with
 * effects and masks but a black picture where the video should be, and why long or 4K videos
 * took ages: every seek decodes from the previous keyframe. FFmpeg reads each clip forward,
 * already scaled to the output size, ahead of the compositor.
 */
export async function loadNativeFrameSources(
  project: ProjectData,
  opts: { width: number; height: number; fps: number; pathCache: Map<string, string> },
): Promise<FrameSources> {
  const { invoke } = await import('@tauri-apps/api/core');
  const images = await loadVisualSources(project.assets.filter((a) => a.kind === 'image'));
  const map = new Map(images.map);
  const assets = new Map(project.assets.map((asset) => [asset.id, asset]));
  const tracks = new Map(project.tracks.map((track) => [track.id, track]));
  const videoClips = project.clips.filter(
    (clip) => clip.kind === 'video' && clip.assetId && !tracks.get(clip.trackId)?.hidden,
  );
  const decoders = new Map<string, Promise<number | null>>();
  const bitmaps = new Map<string, ImageBitmap>();
  const fallbackClips = new Set<string>();
  let fallback: FrameSources | null = null;

  const open = (clip: TimelineClip): Promise<number | null> => {
    const existing = decoders.get(clip.id);
    if (existing) return existing;
    const created = (async () => {
      const asset = assets.get(clip.assetId!);
      if (!asset || asset.missing) return null;
      // The original file keeps the full quality; the edit copy is only a fallback.
      const path = asset.localPath || asset.proxyPath || (await materializeAssetPath(asset, opts.pathCache));
      if (!path) return null;
      const k = clipMaxScale(clip);
      try {
        return await invoke<number>('export_decoder_open', {
          path,
          maxWidth: Math.round(opts.width * k),
          maxHeight: Math.round(opts.height * k),
          rate: opts.fps / Math.max(0.05, clip.speed || 1),
        });
      } catch {
        return null;
      }
    })();
    decoders.set(clip.id, created);
    return created;
  };

  const close = (clipId: string) => {
    const pending = decoders.get(clipId);
    decoders.delete(clipId);
    bitmaps.get(clipId)?.close();
    bitmaps.delete(clipId);
    map.delete(clipId);
    void pending?.then((id) => (id ? invoke('export_decoder_close', { ids: [id] }) : undefined)).catch(() => {});
  };

  const frameFor = async (clip: TimelineClip, time: number): Promise<void> => {
    const id = await open(clip);
    if (!id) {
      fallbackClips.add(clip.id);
      return;
    }
    let bytes: ArrayBuffer;
    try {
      bytes = await invoke<ArrayBuffer>('export_decoder_frame', { id, time: mediaTime(clip, time) });
    } catch {
      fallbackClips.add(clip.id);
      return;
    }
    if (!bytes || bytes.byteLength === 0) return; // keeps the previous frame of this clip
    const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }));
    bitmaps.get(clip.id)?.close();
    bitmaps.set(clip.id, bitmap);
    map.set(clip.id, bitmap);
  };

  return {
    map,
    sync: async (time) => {
      const visible: TimelineClip[] = [];
      for (const clip of videoClips) {
        const end = clip.start + clip.duration;
        if (time >= clip.start && time <= end) visible.push(clip);
        else if (decoders.has(clip.id) && (time > end || time < clip.start - 2)) close(clip.id);
        else if (clip.start > time && clip.start - time <= 1 && !decoders.has(clip.id)) {
          // Starts in a moment: open its reader now so the cut does not wait for FFmpeg.
          void open(clip).then((id) => {
            if (id) void invoke('export_decoder_prepare', { id, time: mediaTime(clip, clip.start) }).catch(() => {});
          });
        }
      }
      await Promise.all(visible.filter((c) => !fallbackClips.has(c.id)).map((c) => frameFor(c, time)));
      const needFallback = visible.filter((c) => fallbackClips.has(c.id));
      if (needFallback.length > 0) {
        // Media FFmpeg cannot read: decode it in the WebView as before.
        fallback ??= await loadFrameSources({
          ...project,
          clips: project.clips.filter((c) => fallbackClips.has(c.id)),
        });
        await fallback.sync(time);
        for (const clip of needFallback) {
          const source = fallback.map.get(clip.id);
          if (source) map.set(clip.id, source);
        }
      }
    },
    dispose: () => {
      for (const clipId of Array.from(decoders.keys())) close(clipId);
      for (const bitmap of bitmaps.values()) bitmap.close();
      bitmaps.clear();
      fallback?.dispose();
      images.dispose();
    },
  };
}

function mediaTime(clip: TimelineClip, t: number): number {
  const speed = clip.speed || 1;
  if (clip.frozen) return clip.trimStart || 0;
  const local = (t - clip.start) * speed;
  return clip.reversed
    ? Math.max(0, (clip.trimStart || 0) + clip.duration * speed - local)
    : (clip.trimStart || 0) + local;
}

function extFromMime(mime: string, fallback = 'bin'): string {
  if (mime.includes('webm')) return 'webm';
  if (mime.includes('ogg')) return 'ogg';
  if (mime.includes('wav')) return 'wav';
  if (mime.includes('mpeg')) return 'mp3';
  if (mime.includes('mp4') || mime.includes('aac') || mime.includes('m4a')) return 'm4a';
  if (mime.includes('flac')) return 'flac';
  return fallback;
}

async function materializeAssetPath(asset: MediaAsset, cache: Map<string, string>): Promise<string | null> {
  if (asset.localPath) return asset.localPath;
  const cached = cache.get(asset.id);
  if (cached) return cached;
  try {
    const blob = await (await fetch(asset.src)).blob();
    if (blob.size === 0) return null;
    const { invoke } = await import('@tauri-apps/api/core');
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const path = await invoke<string>('write_temp_media', bytes, {
      headers: { 'x-ext': extFromMime(blob.type, asset.name.split('.').pop() || 'bin') },
    });
    cache.set(asset.id, path);
    return path;
  } catch {
    return null;
  }
}

export async function buildAudioPlan(
  project: ProjectData,
  start: number,
  end: number,
  temp: Map<string, string>,
  offset = 0,
): Promise<AudioClipSpec[]> {
  const trackMap = new Map(project.tracks.map((t) => [t.id, t]));
  const assetMap = new Map(project.assets.map((a) => [a.id, a]));
  const hasSolo = project.tracks.some((t) => t.solo);
  const envelopes = await loadAllDynamicsEnvelopes(project);
  const specs: AudioClipSpec[] = [];

  for (const clip of project.clips) {
    if (!clip.assetId) continue;
    const asset = assetMap.get(clip.assetId);
    if (!asset || asset.missing) continue;
    const isAudioKind = clip.kind === 'audio' || clip.kind === 'voiceover' || clip.kind === 'sfx';
    if (!isAudioKind && !(clip.kind === 'video' && asset.hasAudio)) continue;
    if (clip.audio.muted || clip.audioDetached || (clip.audio.volume ?? 1) <= 0.001) continue;
    const track = trackMap.get(clip.trackId);
    if (!track || track.muted || (hasSolo && !track.solo)) continue;
    const clipEnd = clip.start + clip.duration;
    if (clipEnd <= start || clip.start >= end) continue;
    if (clip.frozen) continue;

    const visStart = Math.max(clip.start, start);
    const visEnd = Math.min(clipEnd, end);
    const speed = clip.speed || 1;
    const path = await materializeAssetPath(asset, temp);
    if (!path) continue;

    const cutHead = visStart - clip.start;
    const cutTail = clipEnd - visEnd;
    const trimStart = clip.reversed
      ? (clip.trimStart || 0) + cutTail * speed
      : (clip.trimStart || 0) + cutHead * speed;

    const lufsGain = clip.audio.normalizeLufs
      ? estimateClipNormalizeGain(clip, asset, envelopes.get(asset.id))
      : 1;
    const duckIntervals = clip.audio.autoDucking
      ? computeDuckIntervalsForClip(project, clip, visStart, visEnd, envelopes)
      : [];

    specs.push({
      path,
      start: visStart - start + offset,
      trim_start: trimStart,
      duration: visEnd - visStart,
      speed,
      volume: Math.max(0, (clip.audio.volume ?? 1) * (track.volume ?? 1)),
      pan: clip.audio.pan || 0,
      fade_in: cutHead < 0.01 ? clip.audio.fadeIn || 0 : 0,
      fade_out: cutTail < 0.01 ? clip.audio.fadeOut || 0 : 0,
      noise_reduction: (clip.audio.noiseReduction || 0) / 100,
      reverb: (clip.audio.reverbMix || 0) / 100,
      eq_low: clip.audio.eqBands?.[0] ?? 0,
      eq_mid: clip.audio.eqBands?.[2] ?? 0,
      eq_high: clip.audio.eqBands?.[4] ?? 0,
      reversed: Boolean(clip.reversed),
      normalize_lufs: Boolean(clip.audio.normalizeLufs),
      lufs_gain: lufsGain,
      compressor: Boolean(clip.audio.compressor),
      voice_isolation: Boolean(clip.audio.voiceIsolation),
      duck_gain: DUCK_GAIN,
      duck_intervals: duckIntervals,
    });
  }
  return specs;
}

function canvasToJpeg(canvas: HTMLCanvasElement, quality: number): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('Falha ao codificar quadro.'));
          return;
        }
        void blob.arrayBuffer().then((ab) => resolve(new Uint8Array(ab)), reject);
      },
      'image/jpeg',
      quality,
    );
  });
}

/** Sorted, merged stretches of the timeline (selected clips may overlap or touch). */
export function normalizeSegments(segments: ExportSegment[]): ExportSegment[] {
  const sorted = segments
    .filter((seg) => Number.isFinite(seg.start) && Number.isFinite(seg.end) && seg.end - seg.start > 0.01)
    .map((seg) => ({ start: Math.max(0, seg.start), end: seg.end }))
    .sort((a, b) => a.start - b.start);
  const out: ExportSegment[] = [];
  for (const seg of sorted) {
    const last = out[out.length - 1];
    if (last && seg.start <= last.end + 0.001) last.end = Math.max(last.end, seg.end);
    else out.push({ ...seg });
  }
  return out;
}

/** Timeline time of every output frame, segment after segment. */
export function exportFrameTimes(segments: ExportSegment[], fps: number): number[] {
  const times: number[] = [];
  for (const seg of segments) {
    const n = Math.max(1, Math.round((seg.end - seg.start) * fps));
    for (let i = 0; i < n; i++) times.push(seg.start + i / fps);
  }
  return times;
}

/** Consecutive output frames rendered the same way. */
export interface ExportRun {
  /** 'direct': FFmpeg decodes and fits the clip itself (or paints the background); 'compose': compositor. */
  mode: 'direct' | 'compose';
  first: number;
  count: number;
  clip: TimelineClip | null;
  drawW: number;
  drawH: number;
}

/** Shortest stretch worth a direct FFmpeg reader (starting one costs about as much as a few frames). */
export const MIN_DIRECT_FRAMES = 8;

function directPath(project: ProjectData, clip: TimelineClip): string | null {
  const asset = project.assets.find((a) => a.id === clip.assetId);
  if (!asset || asset.missing) return null;
  return asset.localPath || asset.proxyPath || null;
}

/**
 * Splits the export into stretches FFmpeg can produce on its own (a single plain video or the
 * background) and stretches that need the compositor (effects, texts, transitions, overlays).
 */
export function planExportRuns(
  project: ProjectData,
  frameTimes: number[],
  fps: number,
  width: number,
  height: number,
): ExportRun[] {
  const sizes = new Map(project.assets.map((a) => [a.id, { w: a.width, h: a.height }]));
  const runs: ExportRun[] = [];
  const step = 1 / fps;
  for (let i = 0; i < frameTimes.length; i++) {
    const t = frameTimes[i];
    let plain = plainFrameAt(project, t, width, height, (clip) => (clip.assetId ? sizes.get(clip.assetId) ?? null : null));
    if (plain?.clip && !directPath(project, plain.clip)) plain = null;
    const mode = plain ? 'direct' : 'compose';
    const clip = plain?.clip ?? null;
    const last = runs[runs.length - 1];
    const contiguous = i > 0 && Math.abs(t - frameTimes[i - 1] - step) < step * 0.25;
    if (
      last && last.mode === mode && contiguous &&
      (mode === 'compose' || (last.clip?.id === clip?.id && last.drawW === (plain?.drawW ?? 0) && last.drawH === (plain?.drawH ?? 0)))
    ) {
      last.count++;
    } else {
      runs.push({ mode, first: i, count: 1, clip, drawW: plain?.drawW ?? 0, drawH: plain?.drawH ?? 0 });
    }
  }
  // Short direct stretches (a cut landing between frames, a one-frame gap) go to the compositor.
  const merged: ExportRun[] = [];
  for (const run of runs) {
    const r = run.mode === 'direct' && run.count < MIN_DIRECT_FRAMES ? { ...run, mode: 'compose' as const, clip: null } : run;
    const last = merged[merged.length - 1];
    if (last && last.mode === 'compose' && r.mode === 'compose' && last.first + last.count === r.first) last.count += r.count;
    else merged.push({ ...r });
  }
  return merged;
}

export async function renderWithFfmpeg(
  project: ProjectData,
  opts: NativeRenderOptions,
  onProgress: (p: NativeRenderProgress) => void,
  signal: AbortSignal,
): Promise<string> {
  const { invoke } = await import('@tauri-apps/api/core');
  const fps = Math.max(1, Math.min(120, opts.fps || 30));
  let segments = normalizeSegments(opts.segments?.length ? opts.segments : [{ start: opts.startTime, end: opts.endTime }]);
  if (segments.length === 0) segments = [{ start: opts.startTime, end: Math.max(opts.startTime + 0.1, opts.endTime) }];
  const frameTimes = opts.audioOnly ? [] : exportFrameTimes(segments, fps);
  const duration = opts.audioOnly
    ? Math.max(0.1, segments.reduce((sum, seg) => sum + (seg.end - seg.start), 0))
    : Math.max(0.1, frameTimes.length / fps);
  const totalFrames = frameTimes.length;
  const pathCache = new Map<string, string>();

  onProgress({ stage: 'audio', progress: 0.01, frame: 0, totalFrames });
  const audioClips: AudioClipSpec[] = [];
  let offset = 0;
  for (const seg of segments) {
    audioClips.push(...(await buildAudioPlan(project, seg.start, seg.end, pathCache, offset)));
    offset += opts.audioOnly ? seg.end - seg.start : Math.max(1, Math.round((seg.end - seg.start) * fps)) / fps;
  }
  if (signal.aborted) throw new DOMException('Export cancelled by user.', 'AbortError');

  await invoke('render_begin', {
    req: {
      output_path: opts.outputPath,
      width: opts.width,
      height: opts.height,
      fps,
      format: opts.format,
      encoder: opts.encoder,
      video_bitrate_kbps: opts.videoBitrateKbps,
      audio_bitrate_kbps: opts.audioBitrateKbps,
      audio_only: opts.audioOnly,
      total_duration: duration,
      audio_clips: audioClips,
    },
  });

  let sources: FrameSources | null = null;
  try {
    if (!opts.audioOnly) {
      onProgress({ stage: 'preparing', progress: 0.02, frame: 0, totalFrames });
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(16, Math.round(opts.width / 2) * 2);
      canvas.height = Math.max(16, Math.round(opts.height / 2) * 2);
      sources = await loadNativeFrameSources(project, {
        width: canvas.width,
        height: canvas.height,
        fps,
        pathCache,
      });
      const ctx = canvas.getContext('2d', { alpha: false });
      if (!ctx) throw new Error('Canvas 2D indisponível para renderização.');
      const quality = opts.videoBitrateKbps > 12000 ? 0.95 : 0.92;
      setChromaKeyQuality(Math.min(1920, canvas.width));

      // toBlob copies the canvas when called, so the next frame is composed while earlier ones are
      // still being compressed and sent. Frames reach FFmpeg in order through one chain.
      const MAX_IN_FLIGHT = 4;
      const stats = { sync: 0, compose: 0, jpeg: 0, wait: 0, direct: 0, directFrames: 0 };
      const inFlight: Promise<unknown>[] = [];
      let chain: Promise<unknown> = Promise.resolve();
      let failure: unknown = null;
      let done = 0;
      const report = (force = false) => {
        if (!force && done % 3 !== 0) return;
        onProgress({
          stage: 'rendering',
          progress: Math.min(0.99, done / Math.max(1, totalFrames)),
          frame: done,
          totalFrames,
          stats: { ...stats },
        });
      };
      const composeFrame = async (frame: number) => {
        if (signal.aborted) throw new DOMException('Export cancelled by user.', 'AbortError');
        if (failure) throw failure;
        const t = frameTimes[frame];
        let mark = performance.now();
        await sources!.sync(t);
        stats.sync += performance.now() - mark;
        mark = performance.now();
        renderFrame(ctx, project, t, sources!.map);
        stats.compose += performance.now() - mark;
        mark = performance.now();
        const jpeg = canvasToJpeg(canvas, quality);
        void jpeg.then(() => { stats.jpeg += performance.now() - mark; }, () => {});
        chain = chain.then(async () => invoke<number>('render_frame', await jpeg));
        chain.catch((err) => {
          failure ??= err;
        });
        inFlight.push(chain);
        if (inFlight.length >= MAX_IN_FLIGHT) {
          const w0 = performance.now();
          await inFlight.shift();
          stats.wait += performance.now() - w0;
        }
        done++;
        report();
      };

      const { listen } = await import('@tauri-apps/api/event');
      let directBase = 0;
      const unlisten = await listen<{ frames: number }>('render-passthrough-progress', (ev) => {
        done = directBase + ev.payload.frames;
        report(true);
      });
      try {
        for (const run of planExportRuns(project, frameTimes, fps, canvas.width, canvas.height)) {
          if (run.mode === 'direct') {
            // Frames already composed must reach FFmpeg before the direct ones.
            await chain;
            inFlight.length = 0;
            if (failure) throw failure;
            if (signal.aborted) throw new DOMException('Export cancelled by user.', 'AbortError');
            const t0 = frameTimes[run.first];
            const clip = run.clip;
            const mark = performance.now();
            directBase = done;
            const sent = await invoke<number>('render_passthrough', {
              fps,
              run: {
                path: clip ? directPath(project, clip) : null,
                origin: clip ? mediaTime(clip, t0) : 0,
                rate: clip ? fps / Math.max(0.05, clip.speed || 1) : fps,
                frames: run.count,
                draw_w: run.drawW,
                draw_h: run.drawH,
                out_w: canvas.width,
                out_h: canvas.height,
                background: project.backgroundColor || '#09090b',
              },
            });
            if (sent > 0) {
              stats.direct += performance.now() - mark;
              stats.directFrames += sent;
              done = directBase + sent;
              report(true);
              continue;
            }
            done = directBase;
          }
          // Compositor (or a direct stretch FFmpeg could not read).
          for (let frame = run.first; frame < run.first + run.count; frame++) await composeFrame(frame);
        }
      } finally {
        unlisten();
      }
      await chain;
    }
    onProgress({ stage: 'finalizing', progress: 0.995, frame: totalFrames, totalFrames });
    setChromaKeyQuality(1280);
    const out = await invoke<string>('render_finish');
    onProgress({ stage: 'finalizing', progress: 1, frame: totalFrames, totalFrames });
    return out;
  } catch (err) {
    setChromaKeyQuality(1280);
    await invoke('cancel_export').catch(() => {});
    throw err;
  } finally {
    sources?.dispose();
  }
}
