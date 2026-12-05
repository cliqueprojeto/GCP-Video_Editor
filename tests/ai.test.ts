import { describe, expect, it } from 'vitest';
import { detectProviderFromKey, PROVIDERS, scoreAndRankModels } from '../src/ai/providers';
import { generateVideoDescription, parseAiActions } from '../src/ai/actions';
import { createDefaultProject } from '../src/lib/presets';

import { FREE_GENEROUS_PROVIDERS, trackOrRemoveObject } from '../src/ai/objectTracker';

describe('GCP-Video Editor — Multi-Provider AI & Action Director', () => {
  it('supports all 10 major AI providers and auto-detects provider from API key', () => {
    expect(Object.keys(PROVIDERS).length).toBe(10);
    expect(detectProviderFromKey('sk-ant-api03-abcdef123456')).toBe('anthropic');
    expect(detectProviderFromKey('AIzaSyD-1234567890abcdef')).toBe('gemini');
    expect(detectProviderFromKey('gsk_1234567890abcdef')).toBe('groq');
    expect(detectProviderFromKey('sk-or-v1-abcdef123456')).toBe('openrouter');
    expect(detectProviderFromKey('xai-abcdef123456')).toBe('xai');
    expect(detectProviderFromKey('sk-proj-abcdef123456')).toBe('openai');
  });

  it('scores, filters, and identifies Best Cost×Benefit and Best Quality models', () => {
    const ranked = scoreAndRankModels('gemini', [
      'gemini-2.5-pro',
      'gemini-2.5-flash',
      'gemini-2.5-flash-lite',
      'text-embedding-004',
    ]);
    // Embedding model excluded
    expect(ranked.some((m) => m.id.includes('embedding'))).toBe(false);
    expect(ranked.some((m) => m.isBestCostBenefit)).toBe(true);
    expect(ranked.some((m) => m.isBestQuality)).toBe(true);
    const bestCb = ranked.find((m) => m.isBestCostBenefit);
    expect(bestCb?.id).toContain('flash');
  });

  it('parses structured AI timeline actions cleanly and sanitizes invalid items', () => {
    const raw = `
    Aqui está o plano de edição:
    \`\`\`json
    {
      "summary": "Intro cinematográfica criada com sucesso",
      "actions": [
        { "type": "add_text", "text": "Documentário Cultural", "start": 0, "duration": 4 },
        { "type": "add_icon", "iconName": "Sparkles", "start": 1, "duration": 3 },
        { "type": "apply_transition", "transitionType": "cross-dissolve", "duration": 0.6 },
        { "type": "add_marker", "time": 2.5, "label": "Cena Principal" }
      ]
    }
    \`\`\`
    `;
    const parsed = parseAiActions(raw);
    expect(parsed.actions).toHaveLength(4);
    expect(parsed.actions[0].type).toBe('add_text');
    expect(parsed.actions[2].type).toBe('apply_transition');
  });

  it('generates structured video descriptions, chapters, and hashtags from timeline', () => {
    const project = createDefaultProject('Festival de Música 2026', '16:9');
    project.markers.push({ id: 'm1', time: 0, label: 'Abertura', color: '#ffd166' });
    project.markers.push({ id: 'm2', time: 65, label: 'Show Principal', color: '#38bdf8' });

    const desc = generateVideoDescription(project, 'pt');
    expect(desc.title).toContain('Festival de Música 2026');
    const stamps = desc.chapters.map((c) => c.timestamp);
    expect(stamps).toContain('00:00');
    expect(stamps).toContain('01:05');
    expect(desc.hashtags.length).toBeGreaterThan(0);
  });

  it('lists free generous-quota providers and generates tracked object keyframes', async () => {
    expect(FREE_GENEROUS_PROVIDERS.length).toBeGreaterThanOrEqual(4);
    expect(FREE_GENEROUS_PROVIDERS.some((p) => p.kind === 'gemini')).toBe(true);
    const project = createDefaultProject();
    const dummyClip = {
      id: 'c1',
      trackId: 'v1',
      kind: 'image' as const,
      name: 'Demo',
      start: 0,
      duration: 6,
      trimStart: 0,
      sourceDuration: 6,
      speed: 1,
      transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1, flipH: false, flipV: false, blendMode: 'source-over' as const },
      color: { presetId: 'original', exposure: 0, contrast: 0, saturation: 0, temperature: 0, tint: 0, highlights: 0, shadows: 0, vibrance: 0, vignette: 0, sharpen: 0, hue: 0, grain: 0 },
      mask: { shape: 'none' as const, x: 50, y: 50, scale: 70, rotation: 0, feather: 0, invert: false },
      vfx: { type: 'none' as const, intensity: 0, speed: 1 },
      transitionIn: { type: 'none' as const, duration: 0 },
      transitionOut: { type: 'none' as const, duration: 0 },
      audio: { volume: 1, muted: false, fadeIn: 0, fadeOut: 0, pan: 0, pitch: 0, noiseReduction: 0, noiseThreshold: -42, voiceIsolation: false, highPassHz: 0, lowPassHz: 20000, eqPreset: 'flat', eqBands: [0, 0, 0, 0, 0] as [number, number, number, number, number], reverbPreset: 'none' as const, reverbMix: 0, reverbDecay: 1.2, compressor: false, compressorThreshold: -18, compressorRatio: 4, echoMix: 0, echoDelayMs: 220, autoDucking: false, normalizeLufs: false },
    };
    const res = await trackOrRemoveObject(
      { kind: 'gemini', apiKey: '', baseUrl: '', selectedModel: 'gemini-2.5-flash', autoSelectBest: true, models: [] },
      dummyClip,
      undefined,
      'logotipo no canto',
      'remove-object',
      'pt',
    );
    expect(res.points.length).toBeGreaterThanOrEqual(2);
    expect(res.mode).toBe('remove-object');
    expect(project.aspectRatio).toBe('16:9');
  });
});
