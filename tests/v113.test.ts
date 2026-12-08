import { describe, expect, it } from 'vitest';
import { applyColorGradeToPixels, boxBlurImageData, hasActiveColorGrade } from '../src/lib/canvasColor';
import {
  computeAutoDuckingMultiplier,
  computeDuckIntervalsForClip,
  computeNormalizeGainFromEnvelope,
} from '../src/lib/audioDynamics';
import { findSyncOffset, SYNC_RATE } from '../src/lib/audioSync';
import {
  applySilencePlansToClips,
  detectSilencesFromEnvelope,
  selectSilenceTargetClips,
} from '../src/lib/silenceCutter';
import { formatKeycapFromEvent } from '../src/lib/shortcuts';
import {
  ANIMATED_BUTTON_STYLES,
  BUTTON_COLOR_PALETTES,
  COLOR_FILTER_PRESETS,
  SFX_PRESETS,
  TEXT_TEMPLATES,
  createDefaultProject,
  defaultAudioDsp,
  defaultColorGrade,
  defaultMask,
  defaultTransform,
  defaultVfx,
} from '../src/lib/presets';
import { SFX_IDS } from '../src/lib/audioEngine';
import { TEXT_EFFECTS } from '../src/lib/textEffects';
import { VIDEO_FRAME_PRESETS } from '../src/lib/videoFrames';
import { useEditorStore } from '../src/store/editorStore';
import type { MediaAsset, TimelineClip } from '../src/types/editor';

function makeClip(overrides: Partial<TimelineClip>): TimelineClip {
  return {
    id: overrides.id ?? 'c1',
    trackId: overrides.trackId ?? 'track_video_1',
    assetId: overrides.assetId,
    kind: overrides.kind ?? 'video',
    name: overrides.name ?? 'Clip',
    start: overrides.start ?? 0,
    duration: overrides.duration ?? 5,
    trimStart: overrides.trimStart ?? 0,
    sourceDuration: overrides.sourceDuration ?? 5,
    speed: overrides.speed ?? 1,
    transform: defaultTransform(),
    color: defaultColorGrade(),
    mask: defaultMask(),
    vfx: defaultVfx(),
    transitionIn: { type: 'none', duration: 0 },
    transitionOut: { type: 'none', duration: 0 },
    audio: defaultAudioDsp(),
    ...overrides,
  };
}

describe('v1.13.0 — Cross-platform pixel color grading & filters', () => {
  it('noir-bw converts vibrant RGB pixels to true monochrome grayscale', () => {
    const noir = COLOR_FILTER_PRESETS.find((p) => p.id === 'noir-bw');
    expect(noir).toBeDefined();
    expect(hasActiveColorGrade(noir!.grade)).toBe(true);

    const data = new Uint8ClampedArray([240, 20, 40, 255, 10, 220, 230, 255]);
    applyColorGradeToPixels(data, noir!.grade);
    expect(data[0]).toBe(data[1]);
    expect(data[1]).toBe(data[2]);
    expect(data[4]).toBe(data[5]);
    expect(data[5]).toBe(data[6]);
  });

  it('sepia-classic shifts neutral gray toward warm golden sepia tones', () => {
    const sepia = COLOR_FILTER_PRESETS.find((p) => p.id === 'sepia-classic')!;
    const data = new Uint8ClampedArray([140, 140, 140, 255]);
    applyColorGradeToPixels(data, sepia.grade);
    expect(data[0]).toBeGreaterThan(data[1]);
    expect(data[1]).toBeGreaterThan(data[2]);
  });

  it('boxBlurImageData blurs sharp edges cleanly', () => {
    const w = 10;
    const h = 10;
    const data = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = (y * w + x) * 4;
        const v = x < 5 ? 0 : 255;
        data[idx] = v;
        data[idx + 1] = v;
        data[idx + 2] = v;
        data[idx + 3] = 255;
      }
    }
    const img = { width: w, height: h, data } as ImageData;
    boxBlurImageData(img, 2);
    const boundary = data[(5 * w + 4) * 4];
    expect(boundary).toBeGreaterThan(20);
    expect(boundary).toBeLessThan(235);
  });
});

describe('v1.13.0 — Audio Dynamics (-14 LUFS normalization & Auto-Ducking)', () => {
  it('boosts quiet audio and attenuates overly loud audio toward -14 LUFS', () => {
    const quiet = new Float32Array(200).fill(0.04);
    const loud = new Float32Array(200).fill(0.75);
    const quietGain = computeNormalizeGainFromEnvelope(quiet);
    const loudGain = computeNormalizeGainFromEnvelope(loud);
    expect(quietGain).toBeGreaterThan(1.5);
    expect(loudGain).toBeLessThan(0.7);
  });

  it('ducks music clip during active voiceover speech and releases during silence', () => {
    const project = createDefaultProject('DuckTest');
    const audioTrack = project.tracks.find((t) => t.kind === 'audio')!;
    const voTrack = project.tracks.find((t) => t.kind === 'voiceover')!;
    const musicClip = makeClip({
      id: 'music1',
      trackId: audioTrack.id,
      kind: 'audio',
      assetId: 'a_music',
      start: 0,
      duration: 6,
      audio: { ...defaultAudioDsp(), autoDucking: true },
    });
    const voiceClip = makeClip({
      id: 'vo1',
      trackId: voTrack.id,
      kind: 'voiceover',
      assetId: 'a_vo',
      start: 1,
      duration: 4,
      audio: defaultAudioDsp(),
    });
    project.clips = [musicClip, voiceClip];

    // Voice envelope: silent first 1s, speaking 1..3s, silent 3..4s
    const voEnv = new Float32Array(4 * SYNC_RATE);
    for (let i = 1 * SYNC_RATE; i < 3 * SYNC_RATE; i++) {
      voEnv[i] = 0.45;
    }
    const envMap = new Map<string, Float32Array>([['a_vo', voEnv]]);

    // At t=0.4s (before voiceover): full volume
    expect(computeAutoDuckingMultiplier(project, musicClip, 0.4, envMap)).toBe(1);
    // At t=2.5s (voiceover speaking: local 1.5s): ducked to <= 0.4
    expect(computeAutoDuckingMultiplier(project, musicClip, 2.5, envMap)).toBeLessThan(0.4);
    // At t=4.8s (voiceover silent tail: local 3.8s): released back to 1.0
    expect(computeAutoDuckingMultiplier(project, musicClip, 4.8, envMap)).toBeGreaterThan(0.8);

    const intervals = computeDuckIntervalsForClip(project, musicClip, 0, 6, envMap);
    expect(intervals.length).toBeGreaterThanOrEqual(1);
    expect(intervals[0].start).toBeGreaterThanOrEqual(1.5);
    expect(intervals[0].end).toBeLessThanOrEqual(4.5);
  });
});

describe('v1.13.0 — Audio Sync & Detach Audio (clears video waveform)', () => {
  it('aligns short 3-second displaced envelopes accurately with normalized cross-correlation', () => {
    const rate = SYNC_RATE;
    const refLen = 5 * rate;
    const ref = new Float32Array(refLen);
    for (const peakSec of [0.8, 1.7, 2.9]) {
      const center = Math.round(peakSec * rate);
      for (let d = -12; d <= 12; d++) {
        if (center + d >= 0 && center + d < refLen) {
          ref[center + d] = Math.exp(-(d * d) / 24);
        }
      }
    }
    const targetStart = Math.round(0.5 * rate);
    const target = ref.slice(targetStart, targetStart + 3 * rate);
    const aligned = findSyncOffset(ref, target, rate);
    expect(aligned).not.toBeNull();
    expect(aligned!.confidence).toBeGreaterThan(0.25);
    expect(Math.abs(aligned!.offsetSec - 0.5)).toBeLessThan(0.04);
  });

  it('detachAudio marks video clip audioDetached=true and prevents duplicate detach', () => {
    const store = useEditorStore.getState();
    store.newProject('16:9');
    const proj = useEditorStore.getState().project;
    const asset: MediaAsset = {
      id: 'vid_asset',
      name: 'camera.mp4',
      kind: 'video',
      src: 'blob:test',
      duration: 8,
      width: 1280,
      height: 720,
      fps: 30,
      hasAudio: true,
      waveform: [0.3, 0.8, 0.4, 0.9],
    };
    const videoClip = makeClip({
      id: 'v1',
      trackId: proj.tracks[0].id,
      assetId: asset.id,
      kind: 'video',
      duration: 8,
      sourceDuration: 8,
    });
    useEditorStore.setState({
      project: { ...proj, assets: [asset], clips: [videoClip] },
      selectedClipId: 'v1',
    });

    useEditorStore.getState().detachAudio('v1');
    const after1 = useEditorStore.getState().project.clips;
    const v1After = after1.find((c) => c.id === 'v1')!;
    const detachedAudio = after1.filter((c) => c.kind === 'audio');
    expect(v1After.audioDetached).toBe(true);
    expect(v1After.audio.muted).toBe(true);
    expect(detachedAudio.length).toBe(1);

    // Calling detachAudio a second time should be a no-op
    useEditorStore.getState().detachAudio('v1');
    expect(useEditorStore.getState().project.clips.filter((c) => c.kind === 'audio').length).toBe(1);
  });
});

describe('v1.13.0 — Silence Cutter (separate audio track & preserves detached videos)', () => {
  it('cuts silences on audio track separately without touching video clips', () => {
    const project = createDefaultProject('SilenceTest');
    const videoTrack = project.tracks.find((t) => t.kind === 'video')!;
    const audioTrack = project.tracks.find((t) => t.kind === 'audio')!;
    const videoAsset: MediaAsset = {
      id: 'a_vid',
      name: 'cam.mp4',
      kind: 'video',
      src: 'blob:vid',
      duration: 6,
      width: 1920,
      height: 1080,
      fps: 30,
      hasAudio: true,
    };
    const audioAsset: MediaAsset = {
      id: 'a_aud',
      name: 'narration.wav',
      kind: 'audio',
      src: 'blob:aud',
      duration: 6,
      width: 0,
      height: 0,
      fps: 30,
      hasAudio: true,
    };
    project.assets = [videoAsset, audioAsset];
    const videoClip = makeClip({
      id: 'v_detached',
      trackId: videoTrack.id,
      assetId: 'a_vid',
      kind: 'video',
      duration: 6,
      audioDetached: true,
      audio: { ...defaultAudioDsp(), muted: true },
    });
    const audioClip = makeClip({
      id: 'a_track',
      trackId: audioTrack.id,
      assetId: 'a_aud',
      kind: 'audio',
      duration: 6,
    });
    project.clips = [videoClip, audioClip];

    const audioOnlySel = selectSilenceTargetClips(project, 'audio-only');
    expect(audioOnlySel.clips.map((c) => c.id)).toEqual(['a_track']);

    // video-audio targets embedded-audio videos only and skips detached/muted video clips
    const vidAudioSel = selectSilenceTargetClips(project, 'video-audio');
    expect(vidAudioSel.skippedVideoWithoutAudio).toBe(1);
    expect(vidAudioSel.clips).toEqual([]);

    const env = new Float32Array(6 * SYNC_RATE);
    for (let i = 0; i < 2 * SYNC_RATE; i++) env[i] = 0.5;
    for (let i = 4 * SYNC_RATE; i < 6 * SYNC_RATE; i++) env[i] = 0.5;

    const silences = detectSilencesFromEnvelope(env, audioClip, -36, 0.5, SYNC_RATE);
    expect(silences.length).toBe(1);
    expect(silences[0].start).toBeCloseTo(2.0, 1);
    expect(silences[0].end).toBeCloseTo(4.0, 1);

    let seq = 0;
    const cutResult = applySilencePlansToClips(
      project.clips,
      [
        {
          clipId: 'a_track',
          clipName: 'narration',
          clipKind: 'audio',
          trackId: audioTrack.id,
          silences,
          keepRanges: [
            { start: 0, end: 2 },
            { start: 4, end: 6 },
          ],
          savedSec: 2,
        },
      ],
      true,
      () => `cut_${++seq}`,
    );
    expect(cutResult.clips.find((c) => c.id === 'v_detached')?.duration).toBe(6);
    const audioPieces = cutResult.clips.filter((c) => c.kind === 'audio');
    expect(audioPieces.length).toBe(2);
    expect(audioPieces[1].start).toBeCloseTo(2.0, 1);
  });
});

describe('v1.13.0 — Keycap capture, Social Buttons, Video Frames, Chalk/Handwriting & Contextual SFX', () => {
  it('formats live keyboard events for keycap capture cleanly', () => {
    const fakeEvt = (init: Partial<KeyboardEvent>) => init as KeyboardEvent;
    expect(formatKeycapFromEvent(fakeEvt({ key: 's', ctrlKey: true, shiftKey: true }), 'pt')).toBe('Ctrl+Shift+S');
    expect(formatKeycapFromEvent(fakeEvt({ key: ' ', ctrlKey: false }), 'pt')).toBe('Espaço');
    expect(formatKeycapFromEvent(fakeEvt({ key: 'Control', ctrlKey: true }), 'pt')).toBe('');
  });

  it('exposes 12 animated button styles including Like, Dislike, Subscribe, Bell, and Combo with valid contextual SFX', () => {
    const ids = ANIMATED_BUTTON_STYLES.map((b) => b.id);
    expect(ids).toContain('like-btn');
    expect(ids).toContain('dislike-btn');
    expect(ids).toContain('bell-notify');
    expect(ids).toContain('youtube-sub');
    expect(ids).toContain('sub-like-bell');
    expect(ANIMATED_BUTTON_STYLES.length).toBeGreaterThanOrEqual(12);
    expect(BUTTON_COLOR_PALETTES.length).toBeGreaterThanOrEqual(6);
    const sfxIdSet = new Set<string>(SFX_IDS);
    for (const btn of ANIMATED_BUTTON_STYLES) {
      expect(sfxIdSet.has(btn.contextualSfx)).toBe(true);
    }
  });

  it('exposes 18 video frame presets across Social, News, Sports, Party, Education, and Cinema', () => {
    expect(VIDEO_FRAME_PRESETS.length).toBeGreaterThanOrEqual(18);
    const cats = new Set(VIDEO_FRAME_PRESETS.map((f) => f.category));
    expect(cats.has('social')).toBe(true);
    expect(cats.has('news')).toBe(true);
    expect(cats.has('sports')).toBe(true);
    expect(cats.has('party')).toBe(true);
    expect(cats.has('education')).toBe(true);
    expect(cats.has('cinema')).toBe(true);
  });

  it('includes chalk, brush, handwritten, and marker text effects + themed animated templates + contextual SFX', () => {
    const fxIds = new Set(TEXT_EFFECTS.map((e) => e.id));
    expect(fxIds.has('chalk')).toBe(true);
    expect(fxIds.has('brush')).toBe(true);
    expect(fxIds.has('handwritten')).toBe(true);
    expect(fxIds.has('marker')).toBe(true);

    const tplCats = new Set(TEXT_TEMPLATES.map((t) => t.category));
    expect(tplCats.has('education')).toBe(true);
    expect(tplCats.has('news')).toBe(true);
    expect(tplCats.has('sports')).toBe(true);
    expect(tplCats.has('party')).toBe(true);
    expect(tplCats.has('social')).toBe(true);
    expect(tplCats.has('opening')).toBe(true);

    const sfxPresetIds = new Set(SFX_PRESETS.map((s) => s.id));
    for (const id of ['like-pop', 'dislike-thud', 'bell-ring', 'subscribe-chime', 'chalk-write', 'pen-write', 'news-alert']) {
      expect(sfxPresetIds.has(id)).toBe(true);
    }
  });
});
