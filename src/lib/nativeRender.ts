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
import { renderFrame, type MediaSource } from './compositor';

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
}

export interface NativeRenderProgress {
  stage: 'preparing' | 'audio' | 'rendering' | 'finalizing';
  progress: number;
  frame: number;
  totalFrames: number;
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
}

let hiddenHost: HTMLDivElement | null = null;
function host(): HTMLDivElement {
  if (hiddenHost && document.body.contains(hiddenHost)) return hiddenHost;
  hiddenHost = document.createElement('div');
  Object.assign(hiddenHost.style, {
    position: 'fixed',
    left: '0',
    bottom: '0',
    width: '2px',
    height: '2px',
    overflow: 'hidden',
    opacity: '0.01',
    pointerEvents: 'none',
    zIndex: '-1',
  });
  document.body.appendChild(hiddenHost);
  return hiddenHost;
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
              img.crossOrigin = 'anonymous';
              img.onload = () => {
                map.set(asset.id, img);
                finish();
              };
              img.onerror = finish;
              img.src = asset.src;
            } else {
              const vid = document.createElement('video');
              vid.crossOrigin = 'anonymous';
              vid.muted = true;
              vid.playsInline = true;
              vid.preload = 'auto';
              vid.width = 2;
              vid.height = 2;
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
    vid.crossOrigin = 'anonymous';
    vid.muted = true;
    vid.playsInline = true;
    vid.preload = 'auto';
    vid.width = 2;
    vid.height = 2;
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

async function buildAudioPlan(project: ProjectData, start: number, end: number): Promise<AudioClipSpec[]> {
  const trackMap = new Map(project.tracks.map((t) => [t.id, t]));
  const assetMap = new Map(project.assets.map((a) => [a.id, a]));
  const hasSolo = project.tracks.some((t) => t.solo);
  const temp = new Map<string, string>();
  const specs: AudioClipSpec[] = [];

  for (const clip of project.clips) {
    if (!clip.assetId) continue;
    const asset = assetMap.get(clip.assetId);
    if (!asset || asset.missing) continue;
    const isAudioKind = clip.kind === 'audio' || clip.kind === 'voiceover' || clip.kind === 'sfx';
    if (!isAudioKind && !(clip.kind === 'video' && asset.hasAudio)) continue;
    if (clip.audio.muted || (clip.audio.volume ?? 1) <= 0.001) continue;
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

    specs.push({
      path,
      start: visStart - start,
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

export async function renderWithFfmpeg(
  project: ProjectData,
  opts: NativeRenderOptions,
  onProgress: (p: NativeRenderProgress) => void,
  signal: AbortSignal,
): Promise<string> {
  const { invoke } = await import('@tauri-apps/api/core');
  const duration = Math.max(0.1, opts.endTime - opts.startTime);
  const fps = Math.max(1, Math.min(120, opts.fps || 30));
  const totalFrames = opts.audioOnly ? 0 : Math.max(1, Math.round(duration * fps));

  onProgress({ stage: 'audio', progress: 0.01, frame: 0, totalFrames });
  const audioClips = await buildAudioPlan(project, opts.startTime, opts.endTime);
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
      sources = await loadFrameSources(project);
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(16, Math.round(opts.width / 2) * 2);
      canvas.height = Math.max(16, Math.round(opts.height / 2) * 2);
      const ctx = canvas.getContext('2d', { alpha: false });
      if (!ctx) throw new Error('Canvas 2D indisponível para renderização.');
      const quality = opts.videoBitrateKbps > 12000 ? 0.95 : 0.92;
      setChromaKeyQuality(Math.min(1920, canvas.width));
      const trackMap = new Map(project.tracks.map((t) => [t.id, t]));

      let pending: Promise<unknown> | null = null;
      for (let frame = 0; frame < totalFrames; frame++) {
        if (signal.aborted) throw new DOMException('Export cancelled by user.', 'AbortError');
        const t = opts.startTime + frame / fps;
        await sources.sync(t);
        renderFrame(ctx, project, t, sources.map);
        const bytes = await canvasToJpeg(canvas, quality);
        // Keep one frame in flight: encode the next frame while FFmpeg consumes this one.
        if (pending) await pending;
        pending = invoke<number>('render_frame', bytes);
        if (frame % 3 === 0 || frame === totalFrames - 1) {
          onProgress({
            stage: 'rendering',
            progress: Math.min(0.99, (frame + 1) / totalFrames),
            frame: frame + 1,
            totalFrames,
          });
        }
      }
      if (pending) await pending;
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
