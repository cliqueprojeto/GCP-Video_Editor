import { describe, expect, it } from 'vitest';
import { useEditorStore } from '../src/store/editorStore';
import { clampLayoutForViewport, DEFAULT_LAYOUT } from '../src/store/uiStore';
import { DEFAULT_SHORTCUTS, matchShortcut } from '../src/lib/shortcuts';
import { needsCrossOrigin } from '../src/lib/usePlaybackEngine';
import { evaluateMaskAtTime } from '../src/lib/compositor';

describe('GCP-Video Editor v1.4.0', () => {
  it('clamps responsive panel layout cleanly for narrow and wide viewports', () => {
    const narrow = clampLayoutForViewport(
      {
        ...DEFAULT_LAYOUT,
        leftPanelWidth: 520,
        rightPanelWidth: 480,
        timelineHeight: 700,
      },
      1024,
      640,
    );
    expect(narrow.leftPanelWidth + narrow.rightPanelWidth).toBeLessThanOrEqual(1024 - 300);
    expect(narrow.timelineHeight).toBeLessThanOrEqual(Math.round((640 - 52) * 0.65));
    expect(narrow.trackHeaderWidth).toBeGreaterThanOrEqual(96);
  });

  it('never enables crossOrigin on local/Tauri/blob URLs, only remote origins', () => {
    expect(needsCrossOrigin('blob:http://localhost/abc')).toBe(false);
    expect(needsCrossOrigin('data:image/png;base64,AAA')).toBe(false);
    expect(needsCrossOrigin('asset://localhost/home/user/video.mp4')).toBe(false);
    expect(needsCrossOrigin('http://asset.localhost/home/user/video.mp4')).toBe(false);
    expect(needsCrossOrigin('https://cdn.example.com/clip.mp4')).toBe(true);
  });

  it('supports Ctrl+A selectAll, Ctrl+Click track selection, Shift range select, and multi-clip delete', () => {
    const st = useEditorStore.getState();
    st.newProject('16:9');
    const c1 = st.addTextClip({ text: 'A' }, 'A', 0);
    const c2 = st.addTextClip({ text: 'B' }, 'B', 4);
    const c3 = st.addSubtitleClip('Sub 1', 1, 3);

    const allCount = useEditorStore.getState().selectAllClips();
    expect(allCount).toBe(3);
    expect(useEditorStore.getState().selectedClipIds).toEqual(expect.arrayContaining([c1, c2, c3]));

    useEditorStore.getState().deselectAllClips();
    expect(useEditorStore.getState().selectedClipIds).toHaveLength(0);
    expect(useEditorStore.getState().selectedClipId).toBeNull();

    const clip1 = useEditorStore.getState().project.clips.find((c) => c.id === c1)!;
    const clip3 = useEditorStore.getState().project.clips.find((c) => c.id === c3)!;

    const trackCount = useEditorStore.getState().selectTrackClips(clip1.trackId, false);
    expect(trackCount).toBe(2);
    expect(useEditorStore.getState().selectedTrackIds).toContain(clip1.trackId);

    // Ctrl+Click second track adds its clips too
    const combined = useEditorStore.getState().selectTrackClips(clip3.trackId, true);
    expect(combined).toBe(3);
    expect(useEditorStore.getState().selectedTrackIds).toHaveLength(2);

    // Deleting multi-selection removes all 3 clips in one step
    useEditorStore.getState().deleteClip();
    expect(useEditorStore.getState().project.clips).toHaveLength(0);
  });

  it('automatically generates and interpolates dynamic mask keyframes when playhead moves', () => {
    const st = useEditorStore.getState();
    st.newProject('16:9');
    const clipId = st.addTextClip({ text: 'Focus' }, 'Focus', 0);
    useEditorStore.getState().updateClip(clipId, { duration: 6 }, false);

    // Enable spotlight mask with autoKeyframe ON
    useEditorStore.getState().setPlayhead(0);
    useEditorStore.getState().updateClipMask(clipId, { shape: 'focus-spotlight', x: 20, y: 30, scale: 60 });

    // Move playhead to 3.0s and move mask
    useEditorStore.getState().setPlayhead(3.0);
    useEditorStore.getState().updateClipMask(clipId, { x: 80, y: 70 });

    const clip = useEditorStore.getState().project.clips.find((c) => c.id === clipId)!;
    expect(clip.mask.keyframes?.length).toBeGreaterThanOrEqual(2);

    const mid = evaluateMaskAtTime(clip.mask, 1.5);
    expect(mid.x).toBeCloseTo(50, 0);
    expect(mid.y).toBeCloseTo(50, 0);
    expect(mid.scale).toBeCloseTo(60, 0);
  });

  it('matches Ctrl+A, Ctrl+Alt+A, Ctrl+Shift+A, and Escape selection shortcuts', () => {
    const fakeKey = (key: string, opts: { ctrlKey?: boolean; shiftKey?: boolean; altKey?: boolean } = {}) =>
      ({ key, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, target: null, ...opts } as unknown as KeyboardEvent);

    expect(matchShortcut(fakeKey('a', { ctrlKey: true }), DEFAULT_SHORTCUTS)).toBe('selectAll');
    expect(matchShortcut(fakeKey('a', { ctrlKey: true, altKey: true }), DEFAULT_SHORTCUTS)).toBe('selectTrack');
    expect(matchShortcut(fakeKey('a', { ctrlKey: true, shiftKey: true }), DEFAULT_SHORTCUTS)).toBe('deselectAll');
    expect(matchShortcut(fakeKey('Escape'), DEFAULT_SHORTCUTS)).toBe('deselectAll');
    expect(matchShortcut(fakeKey('g', { ctrlKey: true }), DEFAULT_SHORTCUTS)).toBe('groupClips');
  });
});
