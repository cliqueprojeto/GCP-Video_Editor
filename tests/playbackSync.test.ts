import { describe, expect, it } from 'vitest';
import type { AudioDspConfig } from '../src/types/editor';
import { hasActiveAudioDsp } from '../src/lib/usePlaybackEngine';

const base = (over: Partial<AudioDspConfig> = {}): AudioDspConfig => ({
  volume: 1,
  muted: false,
  fadeIn: 0,
  fadeOut: 0,
  pan: 0,
  pitch: 0,
  noiseReduction: 0,
  noiseThreshold: -40,
  voiceIsolation: false,
  highPassHz: 0,
  lowPassHz: 20000,
  eqPreset: 'flat',
  eqBands: [0, 0, 0, 0, 0],
  reverbPreset: 'none',
  reverbMix: 0,
  reverbDecay: 1,
  compressor: false,
  compressorThreshold: -20,
  compressorRatio: 4,
  echoMix: 0,
  echoDelayMs: 200,
  autoDucking: false,
  normalizeLufs: false,
  ...over,
});

describe('reprodução sincronizada: áudio nativo sem WebAudio', () => {
  it('clipes simples tocam pelo leitor nativo (sem latência de WebAudio)', () => {
    expect(hasActiveAudioDsp(undefined)).toBe(false);
    expect(hasActiveAudioDsp(base())).toBe(false);
    expect(hasActiveAudioDsp(base({ volume: 0.6 }))).toBe(false);
    expect(hasActiveAudioDsp(base({ fadeIn: 1, fadeOut: 2 }))).toBe(false);
    expect(hasActiveAudioDsp(base({ autoDucking: true }), 0.4)).toBe(false);
    expect(hasActiveAudioDsp(base({ normalizeLufs: true }), 0.9)).toBe(false);
  });

  it('efeitos que o leitor nativo não faz usam o grafo de áudio', () => {
    expect(hasActiveAudioDsp(base({ volume: 1.5 }))).toBe(true);
    expect(hasActiveAudioDsp(base(), 1.3)).toBe(true);
    expect(hasActiveAudioDsp(base({ pan: -0.5 }))).toBe(true);
    expect(hasActiveAudioDsp(base({ pitch: 2 }))).toBe(true);
    expect(hasActiveAudioDsp(base({ noiseReduction: 40 }))).toBe(true);
    expect(hasActiveAudioDsp(base({ voiceIsolation: true }))).toBe(true);
    expect(hasActiveAudioDsp(base({ eqPreset: 'voice' }))).toBe(true);
    expect(hasActiveAudioDsp(base({ eqBands: [3, 0, 0, 0, 0] }))).toBe(true);
    expect(hasActiveAudioDsp(base({ reverbPreset: 'hall', reverbMix: 30 }))).toBe(true);
    expect(hasActiveAudioDsp(base({ compressor: true }))).toBe(true);
    expect(hasActiveAudioDsp(base({ echoMix: 25 }))).toBe(true);
  });
});
