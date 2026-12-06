import { describe, expect, it } from 'vitest';
import {
  ASPECT_RATIOS,
  COLOR_FILTER_PRESETS,
  CURATED_ICONS,
  EXPORT_PRESETS,
  KEYCAP_COMBO_PRESETS,
  MASK_MOTION_PRESETS,
  MASK_PRESETS,
  PAN_ZOOM_PRESETS,
  SFX_PRESETS,
  SHAPE_PRESETS,
  SUBTITLE_STYLES,
  TEXT_TEMPLATES,
  TRANSITION_PRESETS,
  VFX_PRESETS,
  VOICE_FX_PRESETS,
  calculateTargetBitrate,
  createDefaultProject,
  estimateFileSizeMb,
} from '../src/lib/presets';
import { evaluateMaskAtTime } from '../src/lib/compositor';
import { DEFAULT_SHORTCUTS, formatShortcut, normalizeCombo } from '../src/lib/shortcuts';
import { clipsToSrt, clipsToVtt, parseSrt } from '../src/lib/silenceDetector';
import { useEditorStore } from '../src/store/editorStore';

describe('GCP-Video Editor — Presets, Bitrate Compressor & Timeline Engine', () => {
  it('provides rich curated libraries across all creative categories', () => {
    expect(ASPECT_RATIOS.length).toBeGreaterThanOrEqual(5);
    expect(TRANSITION_PRESETS.length).toBeGreaterThanOrEqual(20);
    expect(COLOR_FILTER_PRESETS.length).toBeGreaterThanOrEqual(24);
    expect(VFX_PRESETS.length).toBeGreaterThanOrEqual(18);
    expect(MASK_PRESETS.length).toBeGreaterThanOrEqual(10);
    expect(TEXT_TEMPLATES.length).toBeGreaterThanOrEqual(16);
    expect(SUBTITLE_STYLES.length).toBeGreaterThanOrEqual(8);
    expect(SFX_PRESETS.length).toBeGreaterThanOrEqual(16);
    expect(CURATED_ICONS.length).toBeGreaterThanOrEqual(80);
    expect(SHAPE_PRESETS.length).toBeGreaterThanOrEqual(10);
    expect(EXPORT_PRESETS.length).toBeGreaterThanOrEqual(16);
  });

  it('appends imported videos independently of the playhead and clears only the current library', async () => {
    const store = useEditorStore.getState();
    store.newProject();
    store.setPlayhead(42);
    const files = ['a.mp4', 'b.mp4', 'c.mp4'].map((name) => ({ name, url: 'blob:' + name }));
    await store.importPickedFiles(files.slice(0, 2), true);
    store.setPlayhead(1);
    await store.importPickedFiles(files.slice(2), true);
    const current = () => useEditorStore.getState().project;
    expect(current().clips.map((clip) => [clip.name, clip.start])).toEqual([
      ['a.mp4', 0], ['b.mp4', 10], ['c.mp4', 20],
    ]);
    await store.importPickedFiles([{ name: 'unused.mp4', url: 'blob:unused' }]);
    store.clearMediaLibrary();
    expect(current().assets.filter((asset) => !asset.hiddenFromLibrary)).toHaveLength(0);
    expect(current().assets.map((asset) => asset.id)).toEqual(current().clips.map((clip) => clip.assetId));
    store.undo();
    expect(current().assets.filter((asset) => !asset.hiddenFromLibrary)).toHaveLength(4);
    store.newProject();
    expect(current().clips).toHaveLength(0);
    expect(current().assets).toHaveLength(0);
  });

  it('calculates optimal bitrate for target file size compressor (WhatsApp 16MB / Discord 8MB)', () => {
    const whatsappBitrate = calculateTargetBitrate(60, 16, 128);
    expect(whatsappBitrate).toBeGreaterThan(500);
    expect(whatsappBitrate).toBeLessThan(2500);

    const estMb = estimateFileSizeMb(60, whatsappBitrate, 128);
    expect(estMb).toBeLessThanOrEqual(16.2);
  });

  it('supports precision timeline split at playhead, undo/redo, ripple delete, and track Mute/Solo', () => {
    const store = useEditorStore.getState();
    store.newProject('16:9', 'Teste Cinema');
    const textId = store.addTextClip({ text: 'Abertura' }, 'Abertura', 0);

    let state = useEditorStore.getState();
    expect(state.project.clips).toHaveLength(1);
    const clip = state.project.clips.find((c) => c.id === textId)!;
    expect(clip.duration).toBe(4);

    // Split exactly at playhead = 1.5s
    state.setPlayhead(1.5);
    const didSplit = state.splitAtPlayhead(textId);
    expect(didSplit).toBe(true);

    state = useEditorStore.getState();
    expect(state.project.clips).toHaveLength(2);
    expect(state.project.clips[0].duration).toBeCloseTo(1.5, 2);
    expect(state.project.clips[1].start).toBeCloseTo(1.5, 2);
    expect(state.project.clips[1].duration).toBeCloseTo(2.5, 2);

    // Undo restores single clip, Redo splits again
    state.undo();
    expect(useEditorStore.getState().project.clips).toHaveLength(1);
    state.redo();
    expect(useEditorStore.getState().project.clips).toHaveLength(2);

    // Ripple delete first clip shifts second clip back to 0s
    const firstId = useEditorStore.getState().project.clips[0].id;
    useEditorStore.getState().rippleDeleteClip(firstId);
    const afterRipple = useEditorStore.getState().project.clips;
    expect(afterRipple).toHaveLength(1);
    expect(afterRipple[0].start).toBeCloseTo(0, 2);

    // Track mute & solo toggles
    const trackId = useEditorStore.getState().project.tracks[0].id;
    useEditorStore.getState().toggleTrackMute(trackId);
    useEditorStore.getState().toggleTrackSolo(trackId);
    const track = useEditorStore.getState().project.tracks.find((t) => t.id === trackId)!;
    expect(track.muted).toBe(true);
    expect(track.solo).toBe(true);
  });

  it('exports and parses SRT & VTT subtitles accurately', () => {
    const project = createDefaultProject();
    useEditorStore.getState().newProject('16:9', 'Legendas');
    useEditorStore.getState().addSubtitleClip('Olá mundo cultural!', 0.5, 2.5);
    useEditorStore.getState().addSubtitleClip('Editado no GCP-Video Editor', 3.2, 3.0);

    const clips = useEditorStore.getState().project.clips;
    const srt = clipsToSrt(clips);
    expect(srt).toContain('00:00:00,500 --> 00:00:03,000');
    expect(srt).toContain('Olá mundo cultural!');

    const vtt = clipsToVtt(clips);
    expect(vtt.startsWith('WEBVTT')).toBe(true);
    expect(vtt).toContain('00:00:03.200 --> 00:00:06.200');

    const parsed = parseSrt(srt);
    expect(parsed).toHaveLength(2);
    expect(parsed[0].text).toBe('Olá mundo cultural!');
    expect(parsed[1].start).toBeCloseTo(3.2, 2);
    expect(project.tracks.length).toBeGreaterThanOrEqual(4);
  });

  it('normalizes and formats customizable keyboard shortcuts', () => {
    expect(DEFAULT_SHORTCUTS.split.toUpperCase()).toBe('S');
    expect(normalizeCombo('ctrl+shift+z').toLowerCase()).toBe('ctrl+shift+z');
    expect(formatShortcut('Ctrl+B')).toContain('B');
  });

  it('supports v1.1.0 dynamic mask keyframes, focus masks, magnetic closeTrackGaps, Pan/Zoom, Voice FX, and 46 SFX', () => {
    expect(MASK_PRESETS.length).toBeGreaterThanOrEqual(14);
    expect(MASK_MOTION_PRESETS.length).toBeGreaterThanOrEqual(6);
    expect(SHAPE_PRESETS.length).toBeGreaterThanOrEqual(17);
    expect(KEYCAP_COMBO_PRESETS.length).toBeGreaterThanOrEqual(12);
    expect(SFX_PRESETS.length).toBeGreaterThanOrEqual(46);
    expect(PAN_ZOOM_PRESETS.length).toBeGreaterThanOrEqual(11);
    expect(VOICE_FX_PRESETS.length).toBeGreaterThanOrEqual(11);

    const store = useEditorStore.getState();
    store.newProject('16:9', 'v1.1.0 Test');
    const c1 = store.addTextClip({ text: 'Cena 1' }, 'Cena 1', 0);
    const c2 = store.addTextClip({ text: 'Cena 2' }, 'Cena 2', 8);

    // Apply smart mask motion preset and verify smooth interpolation at midpoint
    store.applyMaskMotionPreset(c1, 'pan-lr');
    const maskedClip = useEditorStore.getState().project.clips.find((c) => c.id === c1)!;
    expect(maskedClip.mask.keyframes?.length).toBeGreaterThanOrEqual(2);
    const midMask = evaluateMaskAtTime(maskedClip.mask, maskedClip.duration / 2);
    expect(midMask.x).toBeGreaterThan(35);
    expect(midMask.x).toBeLessThan(65);

    // Apply Pan/Zoom preset
    store.applyPanZoomPreset(c1, 'zoom-in-center');
    expect(useEditorStore.getState().project.clips.find((c) => c.id === c1)?.panZoom?.enabled).toBe(true);

    // Close gaps on overlay track pulls Cena 2 right after Cena 1 (at 4.0s)
    const overlayTrackId = maskedClip.trackId;
    const moved = useEditorStore.getState().closeTrackGaps(overlayTrackId);
    expect(moved).toBe(1);
    const afterClose = useEditorStore.getState().project.clips.find((c) => c.id === c2)!;
    expect(afterClose.start).toBeCloseTo(4, 2);
  });
});
