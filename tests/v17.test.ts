import { describe, expect, it } from 'vitest';
import { findContinuations } from '../src/lib/usePlaybackEngine';
import { computeAutoTune, importOptimizeReason, prepareThreads } from '../src/lib/hardwareTuning';
import type { TimelineClip } from '../src/types/editor';

const clip = (patch: Partial<TimelineClip>): TimelineClip =>
  ({
    id: 'c',
    trackId: 'v1',
    assetId: 'a1',
    kind: 'video',
    name: 'clip',
    start: 0,
    duration: 4,
    trimStart: 0,
    speed: 1,
    ...patch,
  }) as TimelineClip;

describe('cortes contínuos (v1.7.0)', () => {
  it('reconhece um clipe dividido na agulha como continuação do mesmo arquivo', () => {
    const map = findContinuations(
      [clip({ id: 'a', start: 0, duration: 4 }), clip({ id: 'b', start: 4, duration: 3, trimStart: 4 })],
      30,
    );
    expect(map.get('b')).toBe('a');
  });

  it('não trata como continuação um salto no arquivo, outro arquivo ou outra velocidade', () => {
    const base = clip({ id: 'a', start: 0, duration: 4 });
    expect(findContinuations([base, clip({ id: 'b', start: 4, trimStart: 9 })], 30).size).toBe(0);
    expect(findContinuations([base, clip({ id: 'b', start: 4, trimStart: 4, assetId: 'a2' })], 30).size).toBe(0);
    expect(findContinuations([base, clip({ id: 'b', start: 4, trimStart: 4, speed: 2 })], 30).size).toBe(0);
    expect(findContinuations([base, clip({ id: 'b', start: 6, trimStart: 4 })], 30).size).toBe(0);
    expect(findContinuations([base, clip({ id: 'b', start: 4, trimStart: 4, trackId: 'v2' })], 30).size).toBe(0);
  });

  it('considera a velocidade ao calcular o ponto de continuação', () => {
    const map = findContinuations(
      [clip({ id: 'a', duration: 2, speed: 2 }), clip({ id: 'b', start: 2, trimStart: 4, speed: 2 })],
      30,
    );
    expect(map.get('b')).toBe('a');
  });
});

describe('preparação de mídia ao importar (v1.7.0)', () => {
  const ctx = { mode: 'auto' as const, proxyResolution: 720, autoProxy4k: false, lowSpec: false, decodable: true };

  it('converte sempre o que a WebView não decodifica, mesmo com a otimização desligada', () => {
    expect(importOptimizeReason({ width: 1280, height: 720 }, { ...ctx, mode: 'off', decodable: false })).toBe('compat');
  });

  it('respeita os modos Nunca e Sempre', () => {
    expect(importOptimizeReason({ width: 3840, height: 2160 }, { ...ctx, mode: 'off' })).toBeNull();
    expect(importOptimizeReason({ width: 640, height: 360, codec: 'h264' }, { ...ctx, mode: 'always' })).toBe('proxy');
  });

  it('no automático gera cópia para arquivos acima da resolução escolhida e codecs pesados', () => {
    expect(importOptimizeReason({ width: 1920, height: 1080, codec: 'h264' }, ctx)).toBe('proxy');
    expect(importOptimizeReason({ width: 1280, height: 720, codec: 'hevc' }, ctx)).toBe('proxy');
    expect(importOptimizeReason({ width: 4096, height: 720, codec: 'h264' }, { ...ctx, autoProxy4k: true })).toBe('proxy');
    expect(importOptimizeReason({ width: 1280, height: 720, codec: 'h264', fps: 30 }, ctx)).toBeNull();
    expect(importOptimizeReason({ width: 1080, height: 1920, codec: 'h264' }, { ...ctx, proxyResolution: 1080 })).toBeNull();
  });

  it('deixa um núcleo livre para a interface e liga o proxy 4K no ajuste automático', () => {
    expect(prepareThreads(8)).toBe(7);
    expect(prepareThreads(2)).toBe(2);
    expect(prepareThreads(64)).toBe(12);
    expect(computeAutoTune({ cpuThreads: 8, gpuEncoders: [], totalRamMb: 16000, isAndroid: false }).autoProxy4k).toBe(true);
  });
});

describe('sincronização automática de áudio (v1.7.0)', () => {
  // Deterministic "speech-like" loudness: bursts of varying length and level.
  const makeEnvelope = (seconds: number, seed: number) => {
    let s = seed;
    const rand = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
    const out = new Float32Array(seconds * 100);
    let i = 0;
    while (i < out.length) {
      const len = 5 + Math.floor(rand() * 60);
      const level = rand() < 0.4 ? 0.01 : 0.1 + rand() * 0.8;
      for (let j = 0; j < len && i < out.length; j++, i++) out[i] = level * (0.8 + rand() * 0.4);
    }
    return out;
  };

  it('encontra o deslocamento de um microfone externo com ganho e ruído diferentes', async () => {
    const { findSyncOffset } = await import('../src/lib/audioSync');
    const camera = makeEnvelope(60, 7);
    // External recorder started 12.34 s after the camera, quieter and noisier.
    const start = 1234;
    const mic = Float32Array.from(camera.subarray(start, start + 3000), (v, i) => v * 0.35 + 0.004 * ((i * 37) % 11));
    const match = findSyncOffset(camera, mic);
    expect(match).not.toBeNull();
    expect(match!.offsetSec).toBeCloseTo(12.34, 1);
    expect(match!.confidence).toBeGreaterThan(0.5);
  });

  it('aceita o alvo começando antes da referência e rejeita áudios sem relação', async () => {
    const { findSyncOffset } = await import('../src/lib/audioSync');
    const long = makeEnvelope(60, 21);
    const before = findSyncOffset(long.subarray(800, 4000), long.subarray(0, 3000));
    expect(before!.offsetSec).toBeCloseTo(-8, 1);
    const unrelated = findSyncOffset(makeEnvelope(60, 3), makeEnvelope(40, 99));
    expect(unrelated!.confidence).toBeLessThan(0.3);
  });
});
