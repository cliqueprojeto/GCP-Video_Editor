import { describe, expect, it } from 'vitest';
import { evaluateMaskAtTime } from '../src/lib/compositor';
import { evaluateTransform } from '../src/lib/keyframes';
import { useEditorStore } from '../src/store/editorStore';

const editor = () => useEditorStore.getState();

describe('Keyframes de conteúdo e máscara', () => {
  it('grava a posição do conteúdo, mantém o quadro anterior e interpola após recortar', () => {
    editor().newProject();
    const id = editor().addTextClip({ text: 'Título' }, 'Título', 2);
    editor().setPlayhead(3);
    editor().pushHistory();
    editor().updateClipTransform(id, { x: 40 });
    editor().updateClipTransform(id, { x: 60 });
    const clip = editor().project.clips[0];
    expect(clip.transformKeyframes?.map(key => key.time)).toEqual([0, 1]);
    expect(evaluateTransform(clip, 0.5).x).toBe(30);
    editor().undo();
    expect(editor().project.clips[0].transformKeyframes).toBeUndefined();
    editor().redo();
    editor().splitClipAt(id, 2.5);
    expect(evaluateTransform(editor().project.clips[1], 0).x).toBe(30);
  });

  it('mantém dois keyframes de máscara em quadros consecutivos e captura a posição interpolada', () => {
    editor().newProject();
    const id = editor().addTextClip({ text: 'Máscara' }, 'Máscara', 0);
    editor().updateClipMask(id, { shape: 'circle' });
    editor().setPlayhead(1);
    editor().updateClipMask(id, { x: 80 });
    editor().setPlayhead(1 + 1 / 30);
    editor().updateClipMask(id, { x: 85 });
    const mask = editor().project.clips[0].mask;
    expect(mask.keyframes?.length).toBe(3);
    expect(evaluateMaskAtTime(mask, 0.5).x).toBe(65);
    editor().setPlayhead(0.5);
    editor().upsertMaskKeyframe(id);
    const updated = editor().project.clips[0].mask;
    expect(updated.keyframes?.find(key => key.time === 0.5)?.x).toBe(65);
  });
});
