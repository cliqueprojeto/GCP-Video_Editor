import { describe, expect, it } from 'vitest';
import { useEditorStore } from '../src/store/editorStore';

const st = () => useEditorStore.getState();

describe('menu de trilhas', () => {
  it('aplica estados, altura, ordem e nome às trilhas escolhidas', () => {
    st().newProject();
    const [a, b] = st().project.tracks;
    st().setTracksFlag([a.id, b.id], 'muted', true);
    expect(st().project.tracks.slice(0, 2).every((t) => t.muted)).toBe(true);
    st().setTracksHeight([a.id], 500);
    expect(st().project.tracks[0].height).toBe(120);
    st().renameTrack(a.id, '  Câmera principal  ');
    expect(st().project.tracks[0].name).toBe('Câmera principal');
    expect(st().moveTrack(a.id, -1)).toBe(false);
    expect(st().moveTrack(a.id, 1)).toBe(true);
    expect(st().project.tracks[1].id).toBe(a.id);
    st().undo();
    expect(st().project.tracks[0].id).toBe(a.id);
  });

  it('limpa e exclui trilhas sem tocar nas bloqueadas e sem deixar o projeto vazio', () => {
    st().newProject();
    const overlay = st().project.tracks.find((t) => t.kind === 'overlay')!;
    st().addTextClip({}, 'Título', 0);
    expect(st().project.clips.some((c) => c.trackId === overlay.id)).toBe(true);
    st().toggleTrackLock(overlay.id);
    expect(st().clearTracks([overlay.id])).toBe(0);
    st().toggleTrackLock(overlay.id);
    expect(st().clearTracks([overlay.id])).toBeGreaterThan(0);
    expect(st().project.clips.some((c) => c.trackId === overlay.id)).toBe(false);
    const all = st().project.tracks.map((t) => t.id);
    expect(st().removeTracks(all)).toBe(all.length - 1);
    expect(st().project.tracks).toHaveLength(1);
  });
});
