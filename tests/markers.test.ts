import { describe, expect, it } from 'vitest';
import { useEditorStore } from '../src/store/editorStore';

describe('markers', () => {
  it('can be renamed, recolored and visited in order by the needle', () => {
    const st = useEditorStore.getState;
    st().newProject();
    st().addMarker('A', 2);
    st().addMarker('B', 5);
    st().addMarker('C', 9);
    const [a] = st().project.markers;
    st().updateMarker(a.id, { label: '  Abertura ', color: '#ef4444' });
    expect(st().project.markers[0]).toMatchObject({ label: 'Abertura', color: '#ef4444', time: 2 });
    st().updateMarker(a.id, { label: '   ' });
    expect(st().project.markers[0].label).toBe('Abertura');

    st().setPlayhead(0);
    expect(st().goToMarker(1)).toBe(true);
    expect(st().playhead).toBe(2);
    expect(st().goToMarker(1)).toBe(true);
    expect(st().playhead).toBe(5);
    expect(st().goToMarker(-1)).toBe(true);
    expect(st().playhead).toBe(2);
    expect(st().goToMarker(-1)).toBe(false);
    st().setPlayhead(9);
    expect(st().goToMarker(1)).toBe(false);
  });
});
