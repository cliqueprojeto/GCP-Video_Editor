import type { HardwareSettings } from '../types/editor';

export interface DetectedHardware {
  cpuThreads: number;
  gpuEncoders: string[];
  totalRamMb?: number;
  gpuName?: string;
  isAndroid: boolean;
}

/**
 * True on modest machines without a dedicated GPU or with <= 8 GB RAM,
 * enabling lighter preview scaling, 30fps playback pacing, smaller hold buffers,
 * and lower memory footprint without affecting export quality.
 */
export function isLowSpecMachine(hw: {
  cpuThreads?: number;
  gpuEncoders?: string[];
  totalRamMb?: number;
  gpuName?: string;
  isAndroid?: boolean;
}): boolean {
  const ram = hw.totalRamMb && hw.totalRamMb > 0 ? hw.totalRamMb : hw.isAndroid ? 4096 : 8192;
  const threads = Math.max(1, hw.cpuThreads || 4);
  const noGpuEnc = !hw.gpuEncoders || hw.gpuEncoders.length === 0;
  const softwareGpu = /swiftshader|llvmpipe|softpipe|software|basic render/i.test(hw.gpuName || '');
  return softwareGpu || ram <= 8192 || threads <= 4 || noGpuEnc || Boolean(hw.isAndroid);
}

/**
 * Picks preview resolution, RAM cache, proxy size and encoder for the machine, so the editor
 * stays fluid on laptops/PCs without a dedicated GPU and with less RAM, while using full
 * power on workstations. Export ALWAYS renders at full project resolution.
 */
export function computeAutoTune(hw: DetectedHardware): Partial<HardwareSettings> {
  const ram = hw.totalRamMb && hw.totalRamMb > 0 ? hw.totalRamMb : hw.isAndroid ? 4096 : 8192;
  const threads = Math.max(1, hw.cpuThreads || 4);
  const softwareGpu = /swiftshader|llvmpipe|softpipe|software|basic render/i.test(hw.gpuName || '');
  const h264Gpu = hw.gpuEncoders.find((e) => e.startsWith('h264_'));
  const hasDedicatedGpu = Boolean(h264Gpu) || hw.gpuEncoders.length > 0;

  let previewQuality: HardwareSettings['previewQuality'] = 'full';
  if (ram <= 4096 || threads <= 2 || softwareGpu) {
    previewQuality = 'quarter';
  } else if (ram <= 8192 || !hasDedicatedGpu || threads <= 4 || hw.isAndroid) {
    previewQuality = 'half';
  }

  const proxyResolution: HardwareSettings['proxyResolution'] =
    ram <= 6144 || hw.isAndroid || softwareGpu ? 540 : ram < 12288 || !hasDedicatedGpu ? 720 : 1080;

  // Keep RAM cache conservative on low-memory systems (<= 20% on <=8GB, <= 25% otherwise).
  const frac = ram <= 8192 ? 0.18 : 0.25;
  const ramCacheLimitMb = Math.round(Math.min(8192, Math.max(256, ram * frac)) / 256) * 256;

  return {
    previewQuality,
    proxyResolution,
    ramCacheLimitMb,
    gpuAcceleration: hasDedicatedGpu,
    preferredEncoder: 'auto',
  };
}

/** Preview canvas scale for a quality level (fraction of the project resolution). */
export function previewScale(quality: HardwareSettings['previewQuality']): number {
  return quality === 'quarter' ? 0.25 : quality === 'half' ? 0.5 : 1;
}

/** Hard cap on the longest preview canvas edge so 4K/1080p stays silky-smooth in Ultra/Half modes. */
export function previewMaxEdge(quality: HardwareSettings['previewQuality']): number {
  return quality === 'quarter' ? 480 : quality === 'half' ? 854 : 1920;
}

/** Particle/procedural VFX density multiplier for live preview (export always uses 1.0). */
export function previewVfxDensity(quality?: HardwareSettings['previewQuality']): number {
  if (quality === 'quarter') return 0.42;
  if (quality === 'half') return 0.7;
  return 1;
}

/** Max chroma-key processing width during live preview (export raises this to 1920). */
export function previewChromaKeyWidth(quality: HardwareSettings['previewQuality']): number {
  return quality === 'quarter' ? 360 : quality === 'half' ? 640 : 960;
}
