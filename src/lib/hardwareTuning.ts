import type { HardwareSettings } from '../types/editor';

export interface DetectedHardware {
  cpuThreads: number;
  gpuEncoders: string[];
  totalRamMb?: number;
  gpuName?: string;
  isAndroid: boolean;
}

/**
 * Picks preview resolution, RAM cache, proxy size and encoder for the machine, so the editor
 * stays fluid on modest laptops/phones and uses everything available on workstations.
 */
export function computeAutoTune(hw: DetectedHardware): Partial<HardwareSettings> {
  const ram = hw.totalRamMb && hw.totalRamMb > 0 ? hw.totalRamMb : hw.isAndroid ? 4096 : 8192;
  const threads = Math.max(1, hw.cpuThreads || 4);
  const softwareGpu = /swiftshader|llvmpipe|softpipe|software|basic render/i.test(hw.gpuName || '');

  let previewQuality: HardwareSettings['previewQuality'] = 'full';
  if (ram < 3072 || threads <= 2 || softwareGpu) previewQuality = 'quarter';
  else if (ram < 6144 || threads <= 4 || hw.isAndroid) previewQuality = 'half';

  const proxyResolution: HardwareSettings['proxyResolution'] =
    ram < 4096 || hw.isAndroid ? 540 : ram < 12288 ? 720 : 1080;

  // Keep at most a quarter of the RAM for decoded frames and caches.
  const ramCacheLimitMb = Math.round(Math.min(8192, Math.max(512, ram * 0.25)) / 256) * 256;

  const h264Gpu = hw.gpuEncoders.find((e) => e.startsWith('h264_'));
  return {
    previewQuality,
    proxyResolution,
    ramCacheLimitMb,
    autoProxy4k: ram < 16384 || !h264Gpu,
    gpuAcceleration: Boolean(h264Gpu) || hw.gpuEncoders.length > 0,
    preferredEncoder: 'auto',
  };
}

/** Preview canvas scale for a quality level (fraction of the project resolution). */
export function previewScale(quality: HardwareSettings['previewQuality']): number {
  return quality === 'quarter' ? 0.4 : quality === 'half' ? 0.6 : 1;
}
