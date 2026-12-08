import { describe, expect, it } from 'vitest';
import { bestWindowCenter, coverScale, reframeClips, subjectOffset } from '../src/lib/reframe';
import { useEditorStore } from '../src/store/editorStore';

describe('automatic reframing', () => {
  it('covers a vertical canvas with a horizontal picture and back', () => {
    // 16:9 on 9:16: the contain-fit is 1080 wide; it must grow (16/9)² ≈ 3.16× to fill 1920 high.
    expect(coverScale(1920, 1080, 1080, 1920)).toBeCloseTo((16 / 9) ** 2, 5);
    expect(coverScale(1080, 1920, 1920, 1080)).toBeCloseTo((16 / 9) ** 2, 5);
    expect(coverScale(1920, 1080, 1920, 1080)).toBe(1);
  });

  it('centers the crop on the subject without uncovering the frame', () => {
    const scale = coverScale(1920, 1080, 1080, 1920);
    expect(subjectOffset(0.5, 0.5, 1920, 1080, 1080, 1920, scale)).toEqual({ x: 0, y: 0 });
    const right = subjectOffset(0.8, 0.5, 1920, 1080, 1080, 1920, scale);
    expect(right.x).toBeLessThan(0);
    // Past the edge the offset stops where the picture's border meets the frame's.
    const far = subjectOffset(1, 0.5, 1920, 1080, 1080, 1920, scale);
    const drawn = 1080 * scale;
    expect(Math.abs(far.x) / 100 * 540).toBeCloseTo((drawn - 1080) / 2, 0);
  });

  it('finds the most detailed window', () => {
    const energy = new Array(100).fill(1);
    for (let i = 70; i < 90; i++) energy[i] = 40;
    expect(bestWindowCenter(energy, 0.3)).toBeGreaterThan(0.7);
    expect(bestWindowCenter(new Array(100).fill(0), 0.3)).toBe(0.5);
  });

  it('adapts full-frame clips and leaves picture-in-picture alone', () => {
    const st = useEditorStore.getState;
    st().newProject();
    const project = st().project;
    const video = project.tracks.find((tr) => tr.kind === 'video')!;
    const asset = { id: 'a1', kind: 'video', name: 'rec.mp4', src: 'x', width: 1920, height: 1080, fps: 30, duration: 10 } as never;
    const base = { trackId: video.id, assetId: 'a1', kind: 'video', start: 0, duration: 5, trimStart: 0, speed: 1 };
    const clip = (id: string, scale: number) => ({
      ...JSON.parse(JSON.stringify(project.clips[0] ?? {})), ...base, id,
      transform: { x: 0, y: 0, scale, rotation: 0, opacity: 1, flipH: false, flipV: false, blendMode: 'source-over' },
    });
    const withClips = { ...project, assets: [asset], clips: [clip('full', 1), clip('pip', 0.35)] };
    const out = reframeClips(withClips as never, 1080, 1920, 'fill');
    expect(out[0].transform.scale).toBeCloseTo((16 / 9) ** 2, 2);
    expect(out[1].transform.scale).toBe(0.35);
    const blur = reframeClips(withClips as never, 1080, 1920, 'blur');
    expect(blur[0].backdrop).toBe('blur');
    expect(blur[0].transform.scale).toBe(1);
  });
});
