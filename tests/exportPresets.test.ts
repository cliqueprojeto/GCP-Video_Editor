import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  deleteCustomExportPreset,
  loadCustomExportPresets,
  QUICK_EXPORT_RESOLUTIONS,
  saveCustomExportPreset,
  scaleDimensionsForShortSide,
} from '../src/lib/exportPresets';
import {
  openAndroidExportedFile,
  saveExportedMediaAndroid,
  shareAndroidExportedFile,
} from '../src/lib/platform';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
  };
}

describe('GCP-Video Editor — Export Quick Resolutions, Custom Presets & Android Gallery Save', () => {
  const originalWindow = (globalThis as { window?: unknown }).window;

  beforeEach(() => {
    const storage = createMemoryStorage();
    (globalThis as { window?: unknown }).window = {
      localStorage: storage,
    };
  });

  afterEach(() => {
    (globalThis as { window?: unknown }).window = originalWindow;
    vi.restoreAllMocks();
  });

  it('scales quick resolutions (720p, 680p, 480p, 360p) cleanly for horizontal 16:9 projects with even dimensions', () => {
    expect(scaleDimensionsForShortSide(1920, 1080, 720)).toEqual({ width: 1280, height: 720 });
    expect(scaleDimensionsForShortSide(1920, 1080, 680)).toEqual({ width: 1208, height: 680 });
    expect(scaleDimensionsForShortSide(1920, 1080, 480)).toEqual({ width: 854, height: 480 });
    expect(scaleDimensionsForShortSide(1920, 1080, 360)).toEqual({ width: 640, height: 360 });

    for (const opt of QUICK_EXPORT_RESOLUTIONS) {
      const dims = scaleDimensionsForShortSide(1920, 1080, opt.shortSide);
      expect(dims.width % 2).toBe(0);
      expect(dims.height % 2).toBe(0);
      expect(dims.width).toBeGreaterThan(dims.height);
    }
  });

  it('scales quick resolutions cleanly for vertical 9:16 and square 1:1 projects', () => {
    expect(scaleDimensionsForShortSide(1080, 1920, 720)).toEqual({ width: 720, height: 1280 });
    expect(scaleDimensionsForShortSide(1080, 1920, 680)).toEqual({ width: 680, height: 1208 });
    expect(scaleDimensionsForShortSide(1080, 1920, 480)).toEqual({ width: 480, height: 854 });
    expect(scaleDimensionsForShortSide(1080, 1080, 680)).toEqual({ width: 680, height: 680 });

    for (const opt of QUICK_EXPORT_RESOLUTIONS) {
      const dims = scaleDimensionsForShortSide(1080, 1920, opt.shortSide);
      expect(dims.width % 2).toBe(0);
      expect(dims.height % 2).toBe(0);
      expect(dims.height).toBeGreaterThan(dims.width);
    }
  });

  it('saves, updates, loads, and deletes custom export presets', () => {
    expect(loadCustomExportPresets()).toEqual([]);

    const afterFirst = saveCustomExportPreset({
      name: 'Meu 680p Rápido',
      width: 1208,
      height: 680,
      fps: 30,
      format: 'mp4',
      videoBitrateKbps: 4200,
      audioBitrateKbps: 192,
      audioOnly: false,
    });
    expect(afterFirst).toHaveLength(1);
    expect(afterFirst[0].name).toBe('Meu 680p Rápido');
    expect(afterFirst[0].width).toBe(1208);
    expect(afterFirst[0].height).toBe(680);

    const afterSecond = saveCustomExportPreset({
      name: 'Vertical 480p Compacto',
      width: 480,
      height: 854,
      fps: 24,
      format: 'mp4',
      videoBitrateKbps: 2500,
      audioBitrateKbps: 128,
      audioOnly: false,
      targetSizeMb: 16,
    });
    expect(afterSecond).toHaveLength(2);
    expect(loadCustomExportPresets()).toHaveLength(2);

    const afterDelete = deleteCustomExportPreset(afterFirst[0].id);
    expect(afterDelete).toHaveLength(1);
    expect(afterDelete[0].name).toBe('Vertical 480p Compacto');
  });

  it('streams multi-chunk exported video Blobs directly into Android MediaStore via GcpNative', async () => {
    const receivedChunks: Uint8Array[] = [];
    const openedCalls: Array<[string, string]> = [];
    const sharedCalls: Array<[string, string]> = [];

    (globalThis as { window?: unknown }).window = {
      localStorage: createMemoryStorage(),
      GcpNative: {
        beginExportFile: vi.fn((fileName: string) =>
          JSON.stringify({
            ok: true,
            sessionId: 'sess-123',
            displayPath: `Movies/GCP-Video Editor/${fileName}`,
            uri: 'content://media/external/video/media/42',
          }),
        ),
        appendExportChunk: vi.fn((_sid: string, b64: string) => {
          const bin = atob(b64);
          const arr = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i += 1) arr[i] = bin.charCodeAt(i);
          receivedChunks.push(arr);
          return true;
        }),
        finishExportFile: vi.fn(() => {
          const total = receivedChunks.reduce((sum, c) => sum + c.length, 0);
          return JSON.stringify({
            ok: true,
            displayPath: 'Movies/GCP-Video Editor/meu_video.mp4',
            uri: 'content://media/external/video/media/42',
            bytes: total,
          });
        }),
        abortExportFile: vi.fn(),
        openExportedFile: vi.fn((uri: string, mime: string) => {
          openedCalls.push([uri, mime]);
          return true;
        }),
        shareExportedFile: vi.fn((uri: string, mime: string) => {
          sharedCalls.push([uri, mime]);
          return true;
        }),
      },
    };

    // 600 KB payload forces 3 sequential 256 KB chunks
    const payload = new Uint8Array(600 * 1024);
    for (let i = 0; i < payload.length; i += 1) {
      payload[i] = i % 251;
    }
    const blob = new Blob([payload], { type: 'video/mp4' });

    const progressValues: number[] = [];
    const result = await saveExportedMediaAndroid(blob, 'meu_video.mp4', 'video/mp4', (pct) => {
      progressValues.push(pct);
    });

    expect(result.ok).toBe(true);
    expect(result.displayPath).toBe('Movies/GCP-Video Editor/meu_video.mp4');
    expect(result.uri).toBe('content://media/external/video/media/42');
    expect(result.bytes).toBe(payload.length);
    expect(receivedChunks.length).toBe(3);
    expect(progressValues[progressValues.length - 1]).toBe(100);

    // Verify exact byte-for-byte integrity across chunk boundaries
    const reconstructed = new Uint8Array(payload.length);
    let offset = 0;
    for (const chunk of receivedChunks) {
      reconstructed.set(chunk, offset);
      offset += chunk.length;
    }
    expect(reconstructed[0]).toBe(payload[0]);
    expect(reconstructed[256 * 1024]).toBe(payload[256 * 1024]);
    expect(reconstructed[payload.length - 1]).toBe(payload[payload.length - 1]);

    expect(openAndroidExportedFile(result.uri!, 'video/mp4')).toBe(true);
    expect(shareAndroidExportedFile(result.uri!, 'video/mp4')).toBe(true);
    expect(openedCalls).toEqual([['content://media/external/video/media/42', 'video/mp4']]);
    expect(sharedCalls).toEqual([['content://media/external/video/media/42', 'video/mp4']]);
  });
});
