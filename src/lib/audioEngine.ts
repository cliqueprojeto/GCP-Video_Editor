import { backgroundMusicDuration, isBackgroundMusic, scheduleBackgroundMusic, type BackgroundMusicId } from './backgroundMusic';
import type { AudioDspConfig, TimelineClip } from '../types/editor';

export const EQ_FREQUENCIES = [60, 230, 910, 3600, 14000] as const;

export const SFX_IDS = [
  // Original 16 studio SFX
  'whoosh',
  'swoosh',
  'pop',
  'click',
  'shutter',
  'ding',
  'boom',
  'riser',
  'glitch',
  'fanfare',
  'notify',
  'typewriter',
  'vinyl',
  'bass-drop',
  'laser',
  'sparkle',
  // UI & Mouse & Social
  'mouse-click',
  'double-click',
  'keyboard-type',
  'like-pop',
  'dislike-thud',
  'bell-ring',
  'subscribe-chime',
  'chalk-write',
  'pen-write',
  'news-alert',
  // Cartoon & Comedy
  'cartoon-boing',
  'slide-whistle-up',
  'slide-whistle-down',
  'cartoon-slip',
  'cartoon-honk',
  'cartoon-bonk',
  'bubble-pop',
  'cartoon-zing',
  // Horror & Suspense
  'horror-drone',
  'heartbeat-tension',
  'creepy-sting',
  'ghost-wind',
  'suspense-hit',
  'clock-tick',
  'jumpscare-slam',
  // Sports & Action
  'referee-whistle',
  'crowd-cheer',
  'boxing-bell',
  'countdown-beep',
  'victory-horn',
  'power-up',
  // Nature & Soundscapes
  'ocean-waves',
  'rain-thunder',
  'forest-birds',
  'campfire-crackle',
  'night-crickets',
  'space-ambience',
] as const;

type EffectId = (typeof SFX_IDS)[number];
export type SfxId = EffectId | BackgroundMusicId;

export interface SfxRenderResult {
  sfxId: SfxId;
  url: string;
  blob: Blob;
  duration: number;
  waveform: number[];
}

export interface AudioInputDevice {
  deviceId: string;
  label: string;
  groupId: string;
  isDefault: boolean;
  isExternal: boolean;
}

export interface VoiceoverRecordingResult {
  blob: Blob;
  url: string;
  duration: number;
  waveform: number[];
  mimeType: string;
}

interface ClipDspChain {
  element: HTMLMediaElement;
  source: MediaElementAudioSourceNode;
  inputGain: GainNode;
  rumbleFilter: BiquadFilterNode;
  highPass: BiquadFilterNode;
  lowPass: BiquadFilterNode;
  voiceIsoHp: BiquadFilterNode;
  voiceIsoLp: BiquadFilterNode;
  voicePresence: BiquadFilterNode;
  noiseGateFilter: BiquadFilterNode;
  noiseExpander: DynamicsCompressorNode;
  eqFilters: BiquadFilterNode[];
  compressor: DynamicsCompressorNode;
  dryGain: GainNode;
  reverbConvolver: ConvolverNode;
  reverbWetGain: GainNode;
  reverbPresetKey: string;
  echoDelay: DelayNode;
  echoFeedback: GainNode;
  echoWetGain: GainNode;
  panner: StereoPannerNode;
  outputGain: GainNode;
}

const clamp = (val: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, val));

const getAudioContextCtor = (): typeof AudioContext | null => {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  return win.AudioContext ?? win.webkitAudioContext ?? null;
};

const getOfflineAudioContextCtor = (): typeof OfflineAudioContext | null => {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    OfflineAudioContext?: typeof OfflineAudioContext;
    webkitOfflineAudioContext?: typeof OfflineAudioContext;
  };
  return win.OfflineAudioContext ?? win.webkitOfflineAudioContext ?? null;
};

/**
 * Deterministic PRNG for procedural impulse responses and SFX synthesis.
 */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Computes normalized waveform bars (0.05..1.0) from a decoded AudioBuffer.
 */
export function extractWaveformFromBuffer(
  buffer: AudioBuffer,
  samples = 80
): number[] {
  const count = Math.min(Math.max(1, buffer.length), Math.max(8, Math.floor(samples)));
  const channels = buffer.numberOfChannels;
  if (channels === 0 || buffer.length === 0) {
    return [];
  }

  const length = buffer.length;
  const rawPeaks = new Float32Array(count);
  let maxPeak = 0;

  for (let ch = 0; ch < channels; ch++) {
    const data = buffer.getChannelData(ch);
    for (let i = 0; i < count; i++) {
      const start = Math.floor(i * length / count);
      const end = Math.floor((i + 1) * length / count);
      const step = Math.max(1, Math.floor((end - start) / 64));
      let peak = 0;
      for (let j = start; j < end; j += step) {
        const abs = Math.abs(data[j]);
        if (abs > peak) peak = abs;
      }
      if (peak > rawPeaks[i]) rawPeaks[i] = peak;
      if (peak > maxPeak) maxPeak = peak;
    }
  }

  const norm = maxPeak > 0.001 ? 1 / maxPeak : 1;
  const bars: number[] = [];
  for (let i = 0; i < count; i++) {
    const value = Math.pow(rawPeaks[i] * norm, 0.85);
    bars.push(Number(clamp(value, 0, 1.0).toFixed(3)));
  }
  return bars;
}

/**
 * Decodes an audio Blob and computes normalized peak bars (0.05..1.0).
 */
export async function extractWaveformFromBlob(
  blob: Blob,
  samples = 80
): Promise<number[]> {
  const Ctor = getAudioContextCtor();
  if (!Ctor) {
    return Array.from({ length: samples }, () => 0.2);
  }
  const ctx = new Ctor();
  try {
    const arrayBuffer = await blob.arrayBuffer();
    const audioBuffer = await ctx.decodeAudioData(arrayBuffer.slice(0));
    return extractWaveformFromBuffer(audioBuffer, samples);
  } catch {
    return Array.from({ length: samples }, (_, i) =>
      Number((0.15 + Math.abs(Math.sin(i * 0.45)) * 0.55).toFixed(3))
    );
  } finally {
    await ctx.close().catch(() => {});
  }
}

/**
 * Decodes audio from any accessible URL via Web Audio API and computes
 * normalized peak bars (0.05..1.0) for visual timeline waveforms.
 */
export async function extractAudioWaveform(
  url: string,
  samples = 80
): Promise<number[]> {
  const Ctor = getAudioContextCtor();
  if (!Ctor || !url) {
    return [];
  }
  const ctx = new Ctor();
  try {
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const arrayBuffer = await response.arrayBuffer();
    const audioBuffer = await ctx.decodeAudioData(arrayBuffer);
    return extractWaveformFromBuffer(audioBuffer, samples);
  } catch {
    return [];
  } finally {
    await ctx.close().catch(() => {});
  }
}

/**
 * Encodes an AudioBuffer into a standard 16-bit PCM RIFF WAV Blob.
 */
export function audioBufferToWavBlob(buffer: AudioBuffer): Blob {
  const numChannels = Math.min(2, Math.max(1, buffer.numberOfChannels));
  const sampleRate = buffer.sampleRate;
  const numFrames = buffer.length;
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const dataSize = numFrames * blockAlign;
  const arrayBuffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(arrayBuffer);

  const writeString = (offset: number, str: string): void => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeString(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeString(36, 'data');
  view.setUint32(40, dataSize, true);

  const channelData: Float32Array[] = [];
  for (let ch = 0; ch < numChannels; ch++) {
    channelData.push(buffer.getChannelData(ch));
  }

  let offset = 44;
  for (let i = 0; i < numFrames; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const sample = clamp(channelData[ch][i], -1, 1);
      view.setInt16(
        offset,
        sample < 0 ? Math.round(sample * 0x8000) : Math.round(sample * 0x7fff),
        true
      );
      offset += 2;
    }
  }

  return new Blob([arrayBuffer], { type: 'audio/wav' });
}

/**
 * Computes fade-in / fade-out linear envelope multiplier for a clip at localTime.
 */
export function computeClipGainEnvelope(
  clip: Pick<TimelineClip, 'duration' | 'audio'>,
  localTime: number
): number {
  if (localTime < 0 || localTime > clip.duration) return 0;
  let env = 1;
  const fadeIn = Math.max(0, clip.audio.fadeIn || 0);
  const fadeOut = Math.max(0, clip.audio.fadeOut || 0);

  if (fadeIn > 0.005 && localTime < fadeIn) {
    env *= clamp(localTime / fadeIn, 0, 1);
  }
  const remaining = clip.duration - localTime;
  if (fadeOut > 0.005 && remaining < fadeOut) {
    env *= clamp(remaining / fadeOut, 0, 1);
  }
  return env;
}

/**
 * Generates a procedural stereo Impulse Response buffer for reverb presets.
 */
export function createReverbImpulseResponse(
  ctx: BaseAudioContext,
  preset: AudioDspConfig['reverbPreset'],
  decaySeconds: number
): AudioBuffer {
  const sampleRate = ctx.sampleRate;
  const clampedDecay = clamp(decaySeconds || 1.4, 0.2, 5.0);

  const profileMap: Record<
    Exclude<AudioDspConfig['reverbPreset'], 'none'>,
    {
      scale: number;
      damp: number;
      earlyCount: number;
      earlySpreadMs: number;
      diffusion: number;
      seed: number;
    }
  > = {
    room: {
      scale: 0.7,
      damp: 3.2,
      earlyCount: 8,
      earlySpreadMs: 32,
      diffusion: 0.72,
      seed: 101,
    },
    studio: {
      scale: 0.55,
      damp: 4.0,
      earlyCount: 12,
      earlySpreadMs: 22,
      diffusion: 0.85,
      seed: 202,
    },
    hall: {
      scale: 1.25,
      damp: 2.1,
      earlyCount: 14,
      earlySpreadMs: 65,
      diffusion: 0.9,
      seed: 303,
    },
    plate: {
      scale: 1.0,
      damp: 2.6,
      earlyCount: 18,
      earlySpreadMs: 18,
      diffusion: 0.96,
      seed: 404,
    },
    cathedral: {
      scale: 1.65,
      damp: 1.5,
      earlyCount: 16,
      earlySpreadMs: 95,
      diffusion: 0.94,
      seed: 505,
    },
  };

  if (preset === 'none') {
    const empty = ctx.createBuffer(2, 64, sampleRate);
    empty.getChannelData(0)[0] = 1;
    empty.getChannelData(1)[0] = 1;
    return empty;
  }

  const profile = profileMap[preset] ?? profileMap.room;
  const duration = clamp(clampedDecay * profile.scale, 0.2, 6.0);
  const length = Math.max(128, Math.floor(sampleRate * duration));
  const impulse = ctx.createBuffer(2, length, sampleRate);
  const rand = mulberry32(profile.seed + Math.round(clampedDecay * 100));

  for (let ch = 0; ch < 2; ch++) {
    const data = impulse.getChannelData(ch);
    let lpState = 0;
    const lpAlpha = clamp(0.18 + (1 - profile.damp / 5) * 0.45, 0.1, 0.7);

    // Late diffuse tail
    for (let i = 0; i < length; i++) {
      const t = i / length;
      const env = Math.pow(1 - t, profile.damp);
      const white = (rand() * 2 - 1) * profile.diffusion;
      lpState = lpState + lpAlpha * (white - lpState);
      const blended = preset === 'plate' ? white * 0.65 + lpState * 0.35 : lpState;
      data[i] = blended * env * 0.75;
    }

    // Early reflections
    for (let r = 0; r < profile.earlyCount; r++) {
      const ms = 4 + (r / profile.earlyCount) * profile.earlySpreadMs + rand() * 5;
      const idx = Math.floor((ms / 1000) * sampleRate);
      if (idx > 0 && idx < length) {
        const gain = (0.45 / (1 + r * 0.35)) * (ch === 0 ? 1 : 0.92);
        data[idx] += (rand() > 0.5 ? 1 : -1) * gain;
      }
    }
  }

  return impulse;
}

/**
 * Real-time Web Audio API DSP graph manager for timeline clips.
 */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private masterLimiter: DynamicsCompressorNode | null = null;
  private masterAnalyser: AnalyserNode | null = null;
  private masterDest: MediaStreamAudioDestinationNode | null = null;
  private chains = new Map<string, ClipDspChain>();
  private elementSources = new WeakMap<
    HTMLMediaElement,
    MediaElementAudioSourceNode
  >();
  private irCache = new Map<string, AudioBuffer>();
  private meterBuffer = new Float32Array(256);

  getContext(): AudioContext | null {
    if (this.ctx) return this.ctx;
    const Ctor = getAudioContextCtor();
    if (!Ctor) return null;

    this.ctx = new Ctor();
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = 1.0;

    // Gentle master safety limiter to avoid digital clipping on multi-track mixes
    this.masterLimiter = this.ctx.createDynamicsCompressor();
    this.masterLimiter.threshold.value = -1.5;
    this.masterLimiter.knee.value = 6;
    this.masterLimiter.ratio.value = 12;
    this.masterLimiter.attack.value = 0.003;
    this.masterLimiter.release.value = 0.12;

    this.masterAnalyser = this.ctx.createAnalyser();
    this.masterAnalyser.fftSize = 512;
    this.masterAnalyser.smoothingTimeConstant = 0.78;

    this.masterGain.connect(this.masterLimiter);
    this.masterLimiter.connect(this.masterAnalyser);
    this.masterAnalyser.connect(this.ctx.destination);

    return this.ctx;
  }

  async resume(): Promise<void> {
    const ctx = this.getContext();
    if (ctx && ctx.state === 'suspended') {
      await ctx.resume().catch(() => {});
    }
  }

  /** Seconds rendered by the graph but still queued before the output device. */
  getOutputDelay(now: number): number | undefined {
    const ctx = this.ctx;
    if (ctx?.state !== 'running') return undefined;
    const stamp = ctx.getOutputTimestamp?.();
    if (stamp?.contextTime !== undefined && stamp.performanceTime && now - stamp.performanceTime < 500) {
      return Math.max(0, ctx.currentTime - stamp.contextTime - (now - stamp.performanceTime) / 1000);
    }
    if (ctx.outputLatency > 0) return (ctx.baseLatency || 0) + ctx.outputLatency;
    return undefined;
  }

  setMasterVolume(volume: number): void {
    const ctx = this.getContext();
    if (!ctx || !this.masterGain) return;
    const safe = clamp(volume, 0, 2);
    this.masterGain.gain.setTargetAtTime(safe, ctx.currentTime, 0.015);
  }

  getMasterAnalyser(): AnalyserNode | null {
    this.getContext();
    return this.masterAnalyser;
  }

  /**
   * Returns current master audio level as normalized RMS (0..1) and dBFS (-60..0).
   */
  getMasterLevel(): { level: number; peak: number; db: number } {
    if (!this.masterAnalyser) {
      return { level: 0, peak: 0, db: -60 };
    }
    this.masterAnalyser.getFloatTimeDomainData(this.meterBuffer);
    let sumSq = 0;
    let peak = 0;
    for (let i = 0; i < this.meterBuffer.length; i++) {
      const s = this.meterBuffer[i];
      sumSq += s * s;
      const abs = Math.abs(s);
      if (abs > peak) peak = abs;
    }
    const rms = Math.sqrt(sumSq / this.meterBuffer.length);
    const db = rms > 0.0001 ? clamp(20 * Math.log10(rms), -60, 0) : -60;
    return {
      level: clamp((db + 60) / 60, 0, 1),
      peak: clamp(peak, 0, 1),
      db,
    };
  }

  /**
   * Creates or returns a MediaStream tapping the master bus (used during live canvas export).
   */
  getMasterCaptureStream(): MediaStream | null {
    const ctx = this.getContext();
    if (!ctx || !this.masterLimiter) return null;
    if (!this.masterDest) {
      this.masterDest = ctx.createMediaStreamDestination();
      this.masterLimiter.connect(this.masterDest);
    }
    return this.masterDest.stream;
  }

  private getOrCreateImpulse(
    ctx: AudioContext,
    preset: AudioDspConfig['reverbPreset'],
    decay: number
  ): AudioBuffer {
    const key = `${preset}:${decay.toFixed(1)}`;
    const cached = this.irCache.get(key);
    if (cached) return cached;
    const ir = createReverbImpulseResponse(ctx, preset, decay);
    this.irCache.set(key, ir);
    return ir;
  }

  /**
   * Connects an HTMLVideoElement or HTMLAudioElement into a full real-time DSP graph.
   */
  attachMediaElement(
    clipId: string,
    element: HTMLMediaElement,
    dsp: AudioDspConfig,
    trackVolume = 1,
    isMuted = false
  ): void {
    const ctx = this.getContext();
    if (!ctx || !this.masterGain) return;

    const existing = this.chains.get(clipId);
    if (existing && existing.element === element) {
      this.updateClipDsp(clipId, dsp, trackVolume, isMuted);
      return;
    }
    if (existing) {
      this.detachClip(clipId);
    }

    let source = this.elementSources.get(element);
    if (!source) {
      try {
        source = ctx.createMediaElementSource(element);
        this.elementSources.set(element, source);
      } catch {
        // Element may already be bound to another context; bail safely
        return;
      }
    } else {
      try {
        source.disconnect();
      } catch {
        // ignore
      }
    }

    const inputGain = ctx.createGain();

    // 1. Noise reduction / rumble & spectral tilt + gentle dynamics gate
    const rumbleFilter = ctx.createBiquadFilter();
    rumbleFilter.type = 'highpass';
    rumbleFilter.frequency.value = 20;
    rumbleFilter.Q.value = 0.707;

    const noiseGateFilter = ctx.createBiquadFilter();
    noiseGateFilter.type = 'lowshelf';
    noiseGateFilter.frequency.value = 120;
    noiseGateFilter.gain.value = 0;

    const noiseExpander = ctx.createDynamicsCompressor();
    noiseExpander.threshold.value = -50;
    noiseExpander.knee.value = 18;
    noiseExpander.ratio.value = 1;
    noiseExpander.attack.value = 0.01;
    noiseExpander.release.value = 0.18;

    // 2. User High-pass & Low-pass filters
    const highPass = ctx.createBiquadFilter();
    highPass.type = 'highpass';
    highPass.frequency.value = 20;
    highPass.Q.value = 0.707;

    const lowPass = ctx.createBiquadFilter();
    lowPass.type = 'lowpass';
    lowPass.frequency.value = 20000;
    lowPass.Q.value = 0.707;

    // 3. Voice isolation band-pass stage (120Hz..7.5kHz + 2.8kHz clarity boost)
    const voiceIsoHp = ctx.createBiquadFilter();
    voiceIsoHp.type = 'highpass';
    voiceIsoHp.frequency.value = 20;
    voiceIsoHp.Q.value = 0.8;

    const voiceIsoLp = ctx.createBiquadFilter();
    voiceIsoLp.type = 'lowpass';
    voiceIsoLp.frequency.value = 20000;
    voiceIsoLp.Q.value = 0.8;

    const voicePresence = ctx.createBiquadFilter();
    voicePresence.type = 'peaking';
    voicePresence.frequency.value = 2800;
    voicePresence.Q.value = 1.1;
    voicePresence.gain.value = 0;

    // 4. 5-band Parametric EQ (60Hz lowshelf, 230Hz, 910Hz, 3600Hz peaking, 14000Hz highshelf)
    const eqFilters: BiquadFilterNode[] = EQ_FREQUENCIES.map((freq, idx) => {
      const filter = ctx.createBiquadFilter();
      if (idx === 0) {
        filter.type = 'lowshelf';
      } else if (idx === EQ_FREQUENCIES.length - 1) {
        filter.type = 'highshelf';
      } else {
        filter.type = 'peaking';
        filter.Q.value = 1.25;
      }
      filter.frequency.value = freq;
      filter.gain.value = 0;
      return filter;
    });

    // 5. Dynamics Compressor
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -18;
    compressor.knee.value = 12;
    compressor.ratio.value = 1;
    compressor.attack.value = 0.005;
    compressor.release.value = 0.15;

    // 6. Parallel Reverb Convolver + Echo Delay feedback loop
    const dryGain = ctx.createGain();
    dryGain.gain.value = 1;

    const reverbConvolver = ctx.createConvolver();
    reverbConvolver.normalize = true;
    reverbConvolver.buffer = this.getOrCreateImpulse(ctx, 'none', 1.0);

    const reverbWetGain = ctx.createGain();
    reverbWetGain.gain.value = 0;

    const echoDelay = ctx.createDelay(1.0);
    echoDelay.delayTime.value = 0.25;
    const echoFeedback = ctx.createGain();
    echoFeedback.gain.value = 0.35;
    const echoWetGain = ctx.createGain();
    echoWetGain.gain.value = 0;

    // 7. Stereo Panner & Output Gain
    const panner = ctx.createStereoPanner();
    panner.pan.value = 0;

    const outputGain = ctx.createGain();
    outputGain.gain.value = 1;

    // Wire series chain
    source.connect(inputGain);
    inputGain.connect(rumbleFilter);
    rumbleFilter.connect(noiseGateFilter);
    noiseGateFilter.connect(noiseExpander);
    noiseExpander.connect(highPass);
    highPass.connect(lowPass);
    lowPass.connect(voiceIsoHp);
    voiceIsoHp.connect(voiceIsoLp);
    voiceIsoLp.connect(voicePresence);

    let prevNode: AudioNode = voicePresence;
    for (const eq of eqFilters) {
      prevNode.connect(eq);
      prevNode = eq;
    }
    prevNode.connect(compressor);

    // Dry path
    compressor.connect(dryGain);
    dryGain.connect(panner);

    // Reverb send
    compressor.connect(reverbConvolver);
    reverbConvolver.connect(reverbWetGain);
    reverbWetGain.connect(panner);

    // Echo feedback send
    compressor.connect(echoDelay);
    echoDelay.connect(echoFeedback);
    echoFeedback.connect(echoDelay);
    echoDelay.connect(echoWetGain);
    echoWetGain.connect(panner);

    // Final stage to master bus
    panner.connect(outputGain);
    outputGain.connect(this.masterGain);

    const chain: ClipDspChain = {
      element,
      source,
      inputGain,
      rumbleFilter,
      highPass,
      lowPass,
      voiceIsoHp,
      voiceIsoLp,
      voicePresence,
      noiseGateFilter,
      noiseExpander,
      eqFilters,
      compressor,
      dryGain,
      reverbConvolver,
      reverbWetGain,
      reverbPresetKey: 'none:1.0',
      echoDelay,
      echoFeedback,
      echoWetGain,
      panner,
      outputGain,
    };

    this.chains.set(clipId, chain);
    this.updateClipDsp(clipId, dsp, trackVolume, isMuted);
  }

  hasClip(clipId: string): boolean {
    return this.chains.has(clipId);
  }

  /**
   * Updates all real-time DSP parameters for an attached clip without audio clicks.
   */
  updateClipDsp(
    clipId: string,
    dsp: AudioDspConfig,
    trackVolume = 1,
    isMuted = false,
    envelopeMultiplier = 1,
    duckMultiplier = 1,
    lufsGain?: number
  ): void {
    const ctx = this.ctx;
    const chain = this.chains.get(clipId);
    if (!ctx || !chain) return;

    const now = ctx.currentTime;
    const tc = 0.02;

    // Noise reduction: rumble high-pass + low-band attenuation + subtle dynamics shaping
    const nr = clamp(dsp.noiseReduction || 0, 0, 100) / 100;
    const rumbleHz = nr > 0.01 ? 55 + nr * 95 : 20;
    chain.rumbleFilter.frequency.setTargetAtTime(rumbleHz, now, tc);
    chain.noiseGateFilter.gain.setTargetAtTime(-nr * 9, now, tc);
    chain.noiseExpander.threshold.setTargetAtTime(
      clamp(dsp.noiseThreshold ?? -42, -60, -10),
      now,
      tc
    );
    chain.noiseExpander.ratio.setTargetAtTime(1 + nr * 2.5, now, tc);

    // User High-pass & Low-pass
    const hpHz = clamp(dsp.highPassHz || 20, 20, 400);
    const lpHz = clamp(dsp.lowPassHz || 20000, 1000, 20000);
    chain.highPass.frequency.setTargetAtTime(hpHz, now, tc);
    chain.lowPass.frequency.setTargetAtTime(lpHz, now, tc);

    // Voice isolation stage
    if (dsp.voiceIsolation) {
      chain.voiceIsoHp.frequency.setTargetAtTime(135, now, tc);
      chain.voiceIsoLp.frequency.setTargetAtTime(6800, now, tc);
      chain.voicePresence.gain.setTargetAtTime(3.8, now, tc);
    } else {
      chain.voiceIsoHp.frequency.setTargetAtTime(20, now, tc);
      chain.voiceIsoLp.frequency.setTargetAtTime(20000, now, tc);
      chain.voicePresence.gain.setTargetAtTime(0, now, tc);
    }

    // 5-band Parametric EQ
    const bands = dsp.eqBands ?? [0, 0, 0, 0, 0];
    for (let i = 0; i < chain.eqFilters.length; i++) {
      const gainDb = clamp(bands[i] ?? 0, -12, 12);
      chain.eqFilters[i].gain.setTargetAtTime(gainDb, now, tc);
    }

    // Dynamics Compressor (also gently engages when normalizeLufs boosts loud transients)
    if (dsp.compressor) {
      chain.compressor.threshold.setTargetAtTime(
        clamp(dsp.compressorThreshold ?? -18, -40, 0),
        now,
        tc
      );
      chain.compressor.ratio.setTargetAtTime(
        clamp(dsp.compressorRatio ?? 4, 1, 12),
        now,
        tc
      );
    } else if (dsp.normalizeLufs) {
      chain.compressor.threshold.setTargetAtTime(-12, now, tc);
      chain.compressor.ratio.setTargetAtTime(2.5, now, tc);
    } else {
      chain.compressor.threshold.setTargetAtTime(0, now, tc);
      chain.compressor.ratio.setTargetAtTime(1, now, tc);
    }

    // Reverb Convolver
    const reverbWet =
      dsp.reverbPreset === 'none' ? 0 : clamp(dsp.reverbMix || 0, 0, 100) / 100;
    const decay = clamp(dsp.reverbDecay || 1.4, 0.2, 5.0);
    const nextKey = `${dsp.reverbPreset}:${decay.toFixed(1)}`;
    if (nextKey !== chain.reverbPresetKey) {
      chain.reverbConvolver.buffer = this.getOrCreateImpulse(
        ctx,
        dsp.reverbPreset,
        decay
      );
      chain.reverbPresetKey = nextKey;
    }
    chain.reverbWetGain.gain.setTargetAtTime(reverbWet * 0.9, now, tc);
    chain.dryGain.gain.setTargetAtTime(1 - reverbWet * 0.35, now, tc);

    // Echo Delay feedback loop
    const echoWet = clamp(dsp.echoMix || 0, 0, 100) / 100;
    const delaySec = clamp(dsp.echoDelayMs || 240, 60, 600) / 1000;
    chain.echoDelay.delayTime.setTargetAtTime(delaySec, now, tc);
    chain.echoFeedback.gain.setTargetAtTime(
      echoWet > 0.01 ? clamp(0.22 + echoWet * 0.42, 0, 0.72) : 0,
      now,
      tc
    );
    chain.echoWetGain.gain.setTargetAtTime(echoWet * 0.75, now, tc);

    // Stereo Pan
    chain.panner.pan.setTargetAtTime(clamp(dsp.pan || 0, -1, 1), now, tc);

    // Volume + measured -14 LUFS normalization gain + Auto-ducking + Fade envelope
    const lufsLift = dsp.normalizeLufs
      ? clamp(lufsGain ?? 1.25, 0.25, 3.8)
      : 1.0;
    const effectiveMuted = isMuted || dsp.muted;
    const finalGain = effectiveMuted
      ? 0
      : clamp(dsp.volume ?? 1, 0, 2) *
        clamp(trackVolume, 0, 2) *
        clamp(envelopeMultiplier, 0, 1) *
        clamp(duckMultiplier, 0.1, 1) *
        lufsLift;

    const gainTc = duckMultiplier < 0.99 ? 0.055 : 0.025;
    chain.outputGain.gain.setTargetAtTime(finalGain, now, gainTc);
  }

  detachClip(clipId: string): void {
    const chain = this.chains.get(clipId);
    if (!chain) return;
    try {
      chain.source.disconnect();
      chain.outputGain.disconnect();
      chain.echoDelay.disconnect();
      chain.echoFeedback.disconnect();
    } catch {
      // ignore disconnect errors
    }
    this.chains.delete(clipId);
  }

  detachAll(): void {
    for (const id of Array.from(this.chains.keys())) {
      this.detachClip(id);
    }
  }
}

export const audioEngine = new AudioEngine();

/* -------------------------------------------------------------------------- */
/* Procedural Offline SFX Synthesizer (46 built-in studio SFX & soundscapes)  */
/* -------------------------------------------------------------------------- */

const SFX_DURATIONS: Record<EffectId, number> = {
  // Original 16 studio SFX
  whoosh: 0.65,
  swoosh: 0.45,
  pop: 0.18,
  click: 0.09,
  shutter: 0.24,
  ding: 1.1,
  boom: 1.4,
  riser: 1.8,
  glitch: 0.48,
  fanfare: 1.45,
  notify: 0.65,
  typewriter: 0.55,
  vinyl: 0.75,
  'bass-drop': 1.55,
  laser: 0.45,
  sparkle: 1.15,
  // UI & Mouse & Social
  'mouse-click': 0.12,
  'double-click': 0.28,
  'keyboard-type': 0.55,
  'like-pop': 0.42,
  'dislike-thud': 0.38,
  'bell-ring': 1.15,
  'subscribe-chime': 0.95,
  'chalk-write': 1.65,
  'pen-write': 1.55,
  'news-alert': 1.25,
  // Cartoon & Comedy
  'cartoon-boing': 0.75,
  'slide-whistle-up': 0.65,
  'slide-whistle-down': 0.70,
  'cartoon-slip': 0.85,
  'cartoon-honk': 0.45,
  'cartoon-bonk': 0.35,
  'bubble-pop': 0.20,
  'cartoon-zing': 0.50,
  // Horror & Suspense
  'horror-drone': 3.2,
  'heartbeat-tension': 2.0,
  'creepy-sting': 1.4,
  'ghost-wind': 3.0,
  'suspense-hit': 1.6,
  'clock-tick': 1.8,
  'jumpscare-slam': 1.1,
  // Sports & Action
  'referee-whistle': 0.9,
  'crowd-cheer': 2.8,
  'boxing-bell': 1.5,
  'countdown-beep': 1.8,
  'victory-horn': 1.4,
  'power-up': 0.8,
  // Nature & Soundscapes
  'ocean-waves': 4.0,
  'rain-thunder': 4.0,
  'forest-birds': 3.5,
  'campfire-crackle': 3.5,
  'night-crickets': 3.5,
  'space-ambience': 4.0,
};

const sfxCache = new Map<SfxId, SfxRenderResult>();

function createNoiseBuffer(
  ctx: BaseAudioContext,
  duration: number,
  seed: number
): AudioBuffer {
  const length = Math.max(1, Math.floor(ctx.sampleRate * duration));
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  const rand = mulberry32(seed);
  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    for (let i = 0; i < length; i++) {
      data[i] = rand() * 2 - 1;
    }
  }
  return buffer;
}

function createPinkNoiseBuffer(
  ctx: BaseAudioContext,
  duration: number,
  seed: number
): AudioBuffer {
  const length = Math.max(1, Math.floor(ctx.sampleRate * duration));
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  const rand = mulberry32(seed);
  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let b3 = 0;
    let b4 = 0;
    let b5 = 0;
    let b6 = 0;
    for (let i = 0; i < length; i++) {
      const white = rand() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
      b6 = white * 0.115926;
    }
  }
  return buffer;
}

function createSoftClipCurve(drive = 2.2): Float32Array<ArrayBuffer> {
  const samples = 1024;
  const curve = new Float32Array(new ArrayBuffer(samples * 4));
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / samples - 1;
    curve[i] = Math.tanh(x * drive) / Math.tanh(drive);
  }
  return curve;
}

function polishSfxBuffer(buffer: AudioBuffer, targetPeak = 0.9): AudioBuffer {
  const channels = buffer.numberOfChannels;
  const length = buffer.length;
  let peak = 0;

  for (let ch = 0; ch < channels; ch++) {
    const data = buffer.getChannelData(ch);
    for (let i = 0; i < length; i++) {
      let s = data[i];
      if (!Number.isFinite(s)) s = 0;
      if (Math.abs(s) > 0.92) {
        s = Math.tanh(s * 1.05);
        data[i] = s;
      }
      const abs = Math.abs(s);
      if (abs > peak) peak = abs;
    }
  }

  if (peak > 0.0001 && (peak > 0.95 || peak < 0.45)) {
    const gain = targetPeak / peak;
    for (let ch = 0; ch < channels; ch++) {
      const data = buffer.getChannelData(ch);
      for (let i = 0; i < length; i++) {
        data[i] = clamp(data[i] * gain, -0.98, 0.98);
      }
    }
  }

  const headFade = Math.min(Math.floor(buffer.sampleRate * 0.00025), Math.floor(length / 16));
  const tailFade = Math.min(Math.floor(buffer.sampleRate * 0.004), Math.floor(length / 8));
  for (let ch = 0; ch < channels; ch++) {
    const data = buffer.getChannelData(ch);
    for (let i = 0; i < headFade; i++) {
      data[i] *= i / headFade;
    }
    for (let i = 0; i < tailFade; i++) {
      data[length - 1 - i] *= i / tailFade;
    }
  }

  return buffer;
}

function normalizeSfxId(raw: string): SfxId {
  return isBackgroundMusic(raw) || (SFX_IDS as readonly string[]).includes(raw) ? (raw as SfxId) : 'pop';
}

export function getSfxDuration(sfxId: string): number {
  const id = normalizeSfxId(sfxId);
  return isBackgroundMusic(id) ? backgroundMusicDuration(id) : SFX_DURATIONS[id];
}

/**
 * Synthesizes a stereo AudioBuffer for any of the 46 procedural SFX & soundscape IDs
 * using OfflineAudioContext.
 */
export async function renderSfxBuffer(sfxId: string): Promise<AudioBuffer> {
  const id = normalizeSfxId(sfxId);
  const duration = getSfxDuration(id);
  const sampleRate = 44100;
  const OfflineCtor = getOfflineAudioContextCtor();
  if (!OfflineCtor) {
    throw new Error('OfflineAudioContext is not supported in this environment.');
  }

  const ctx = new OfflineCtor(2, Math.ceil(sampleRate * duration), sampleRate);
  const master = ctx.createGain();
  master.gain.value = 0.9;
  master.connect(ctx.destination);

  if (isBackgroundMusic(id)) {
    scheduleBackgroundMusic(ctx, master, id);
    return polishSfxBuffer(await ctx.startRendering(), 0.45);
  }

  switch (id) {
    case 'whoosh': {
      const noise = ctx.createBufferSource();
      noise.buffer = createNoiseBuffer(ctx, duration, 11);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = 1.8;
      bp.frequency.setValueAtTime(180, 0);
      bp.frequency.exponentialRampToValueAtTime(2400, duration * 0.42);
      bp.frequency.exponentialRampToValueAtTime(240, duration);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, 0);
      gain.gain.exponentialRampToValueAtTime(0.95, duration * 0.4);
      gain.gain.exponentialRampToValueAtTime(0.001, duration);

      const pan = ctx.createStereoPanner();
      pan.pan.setValueAtTime(-0.65, 0);
      pan.pan.linearRampToValueAtTime(0.65, duration);

      noise.connect(bp);
      bp.connect(gain);
      gain.connect(pan);
      pan.connect(master);
      noise.start(0);
      break;
    }

    case 'swoosh': {
      const noise = ctx.createBufferSource();
      noise.buffer = createNoiseBuffer(ctx, duration, 22);
      const hp = ctx.createBiquadFilter();
      hp.type = 'bandpass';
      hp.Q.value = 2.6;
      hp.frequency.setValueAtTime(600, 0);
      hp.frequency.exponentialRampToValueAtTime(4800, duration * 0.35);
      hp.frequency.exponentialRampToValueAtTime(520, duration);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.001, 0);
      env.gain.exponentialRampToValueAtTime(0.9, duration * 0.3);
      env.gain.exponentialRampToValueAtTime(0.001, duration);

      const pan = ctx.createStereoPanner();
      pan.pan.setValueAtTime(0.7, 0);
      pan.pan.linearRampToValueAtTime(-0.7, duration);

      noise.connect(hp);
      hp.connect(env);
      env.connect(pan);
      pan.connect(master);
      noise.start(0);
      break;
    }

    case 'pop': {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(210, 0);
      osc.frequency.exponentialRampToValueAtTime(760, 0.032);
      osc.frequency.exponentialRampToValueAtTime(140, duration);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, 0);
      gain.gain.linearRampToValueAtTime(0.95, 0.008);
      gain.gain.exponentialRampToValueAtTime(0.001, duration);

      osc.connect(gain);
      gain.connect(master);
      osc.start(0);
      osc.stop(duration);
      break;
    }

    case 'click': {
      const noise = ctx.createBufferSource();
      noise.buffer = createNoiseBuffer(ctx, 0.03, 33);
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 2200;

      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.9, 0);
      ng.gain.exponentialRampToValueAtTime(0.001, 0.028);

      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(1800, 0);
      osc.frequency.exponentialRampToValueAtTime(420, 0.04);
      const og = ctx.createGain();
      og.gain.setValueAtTime(0.6, 0);
      og.gain.exponentialRampToValueAtTime(0.001, 0.045);

      noise.connect(hp);
      hp.connect(ng);
      ng.connect(master);
      osc.connect(og);
      og.connect(master);

      noise.start(0);
      osc.start(0);
      osc.stop(0.05);
      break;
    }

    case 'shutter': {
      // Double mechanical camera shutter snap (mirror up + curtain close)
      const bursts = [0, 0.075];
      bursts.forEach((offset, idx) => {
        const n = ctx.createBufferSource();
        n.buffer = createNoiseBuffer(ctx, 0.055, 44 + idx * 7);
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = idx === 0 ? 3100 : 2400;
        bp.Q.value = 1.4;

        const g = ctx.createGain();
        g.gain.setValueAtTime(0.001, offset);
        g.gain.linearRampToValueAtTime(idx === 0 ? 0.95 : 0.72, offset + 0.004);
        g.gain.exponentialRampToValueAtTime(0.001, offset + 0.052);

        n.connect(bp);
        bp.connect(g);
        g.connect(master);
        n.start(offset);
      });
      break;
    }

    case 'ding': {
      const partials = [
        { freq: 1046.5, amp: 0.65, decay: 1.05 },
        { freq: 2093.0, amp: 0.32, decay: 0.75 },
        { freq: 3135.9, amp: 0.16, decay: 0.45 },
        { freq: 4186.0, amp: 0.08, decay: 0.25 },
      ];
      for (const p of partials) {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.value = p.freq;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.001, 0);
        g.gain.linearRampToValueAtTime(p.amp, 0.006);
        g.gain.exponentialRampToValueAtTime(0.0008, p.decay);
        osc.connect(g);
        g.connect(master);
        osc.start(0);
        osc.stop(duration);
      }
      break;
    }

    case 'boom': {
      // Cinematic sub impact + filtered explosion tail
      const sub = ctx.createOscillator();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(145, 0);
      sub.frequency.exponentialRampToValueAtTime(34, 0.45);
      sub.frequency.exponentialRampToValueAtTime(24, duration);

      const subGain = ctx.createGain();
      subGain.gain.setValueAtTime(0.001, 0);
      subGain.gain.linearRampToValueAtTime(1.0, 0.012);
      subGain.gain.exponentialRampToValueAtTime(0.001, duration);

      const noise = ctx.createBufferSource();
      noise.buffer = createNoiseBuffer(ctx, duration, 77);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(1600, 0);
      lp.frequency.exponentialRampToValueAtTime(110, duration * 0.85);

      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.001, 0);
      nGain.gain.linearRampToValueAtTime(0.8, 0.01);
      nGain.gain.exponentialRampToValueAtTime(0.001, duration * 0.92);

      sub.connect(subGain);
      subGain.connect(master);
      noise.connect(lp);
      lp.connect(nGain);
      nGain.connect(master);

      sub.start(0);
      sub.stop(duration);
      noise.start(0);
      break;
    }

    case 'riser': {
      // Cinematic tension swell
      const osc1 = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      osc1.type = 'sawtooth';
      osc2.type = 'sawtooth';
      osc1.frequency.setValueAtTime(95, 0);
      osc1.frequency.exponentialRampToValueAtTime(880, duration * 0.96);
      osc2.frequency.setValueAtTime(96.5, 0);
      osc2.frequency.exponentialRampToValueAtTime(892, duration * 0.96);

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.Q.value = 3.5;
      lp.frequency.setValueAtTime(220, 0);
      lp.frequency.exponentialRampToValueAtTime(6500, duration * 0.96);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.002, 0);
      env.gain.exponentialRampToValueAtTime(0.75, duration * 0.94);
      env.gain.linearRampToValueAtTime(0.001, duration);

      const noise = ctx.createBufferSource();
      noise.buffer = createNoiseBuffer(ctx, duration, 88);
      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.001, 0);
      nGain.gain.exponentialRampToValueAtTime(0.35, duration * 0.93);
      nGain.gain.linearRampToValueAtTime(0.001, duration);

      osc1.connect(lp);
      osc2.connect(lp);
      noise.connect(lp);
      lp.connect(env);
      env.connect(master);

      noise.connect(nGain);
      nGain.connect(master);

      osc1.start(0);
      osc2.start(0);
      noise.start(0);
      osc1.stop(duration);
      osc2.stop(duration);
      break;
    }

    case 'glitch': {
      const rand = mulberry32(99);
      const slices = 9;
      const sliceDur = duration / slices;
      for (let i = 0; i < slices; i++) {
        const start = i * sliceDur;
        const osc = ctx.createOscillator();
        osc.type = i % 2 === 0 ? 'square' : 'sawtooth';
        osc.frequency.value = 180 + Math.floor(rand() * 14) * 190;
        const g = ctx.createGain();
        g.gain.setValueAtTime(rand() > 0.2 ? 0.55 : 0.05, start);
        g.gain.setValueAtTime(0.001, start + sliceDur * 0.85);
        const pan = ctx.createStereoPanner();
        pan.pan.value = rand() * 1.4 - 0.7;
        osc.connect(g);
        g.connect(pan);
        pan.connect(master);
        osc.start(start);
        osc.stop(start + sliceDur);
      }
      break;
    }

    case 'fanfare': {
      // Bright brassy major triad arpeggio + chord (C5-E5-G5-C6)
      const notes = [
        { freq: 523.25, t: 0.0, dur: 0.35 },
        { freq: 659.25, t: 0.14, dur: 0.35 },
        { freq: 783.99, t: 0.28, dur: 0.45 },
        { freq: 1046.5, t: 0.44, dur: 0.98 },
        { freq: 523.25, t: 0.44, dur: 0.98 },
        { freq: 659.25, t: 0.44, dur: 0.98 },
      ];
      for (const n of notes) {
        const osc = ctx.createOscillator();
        osc.type = 'triangle';
        osc.frequency.value = n.freq;
        const osc2 = ctx.createOscillator();
        osc2.type = 'sawtooth';
        osc2.frequency.value = n.freq * 1.003;

        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(2800, n.t);
        lp.frequency.exponentialRampToValueAtTime(1100, n.t + n.dur);

        const g = ctx.createGain();
        g.gain.setValueAtTime(0.001, n.t);
        g.gain.linearRampToValueAtTime(0.24, n.t + 0.025);
        g.gain.exponentialRampToValueAtTime(0.001, n.t + n.dur);

        osc.connect(lp);
        osc2.connect(lp);
        lp.connect(g);
        g.connect(master);
        osc.start(n.t);
        osc2.start(n.t);
        osc.stop(n.t + n.dur);
        osc2.stop(n.t + n.dur);
      }
      break;
    }

    case 'notify': {
      // Clean two-tone UI chime (G5 -> C6)
      const tones = [
        { freq: 783.99, t: 0.0, dur: 0.24 },
        { freq: 1046.5, t: 0.12, dur: 0.5 },
      ];
      for (const tone of tones) {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.value = tone.freq;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.001, tone.t);
        g.gain.linearRampToValueAtTime(0.65, tone.t + 0.01);
        g.gain.exponentialRampToValueAtTime(0.001, tone.t + tone.dur);
        osc.connect(g);
        g.connect(master);
        osc.start(tone.t);
        osc.stop(tone.t + tone.dur);
      }
      break;
    }

    case 'typewriter': {
      // Rapid 5-key mechanical strike sequence
      const times = [0.0, 0.095, 0.19, 0.28, 0.39];
      times.forEach((t, idx) => {
        const n = ctx.createBufferSource();
        n.buffer = createNoiseBuffer(ctx, 0.035, 130 + idx * 13);
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = 2800 + (idx % 3) * 450;
        bp.Q.value = 2.0;

        const g = ctx.createGain();
        g.gain.setValueAtTime(0.001, t);
        g.gain.linearRampToValueAtTime(0.85, t + 0.003);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.032);

        n.connect(bp);
        bp.connect(g);
        g.connect(master);
        n.start(t);
      });
      break;
    }

    case 'vinyl': {
      // Turntable record scratch / stop sweep + warm crackle
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(420, 0);
      osc.frequency.exponentialRampToValueAtTime(140, 0.18);
      osc.frequency.exponentialRampToValueAtTime(520, 0.34);
      osc.frequency.exponentialRampToValueAtTime(62, duration);

      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1100;
      bp.Q.value = 1.6;

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, 0);
      g.gain.linearRampToValueAtTime(0.75, 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, duration);

      osc.connect(bp);
      bp.connect(g);
      g.connect(master);
      osc.start(0);
      osc.stop(duration);
      break;
    }

    case 'bass-drop': {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(125, 0);
      osc.frequency.exponentialRampToValueAtTime(32, duration * 0.85);

      const harm = ctx.createOscillator();
      harm.type = 'triangle';
      harm.frequency.setValueAtTime(250, 0);
      harm.frequency.exponentialRampToValueAtTime(64, duration * 0.85);

      const g1 = ctx.createGain();
      g1.gain.setValueAtTime(0.001, 0);
      g1.gain.linearRampToValueAtTime(0.95, 0.015);
      g1.gain.exponentialRampToValueAtTime(0.001, duration);

      const g2 = ctx.createGain();
      g2.gain.setValueAtTime(0.001, 0);
      g2.gain.linearRampToValueAtTime(0.32, 0.015);
      g2.gain.exponentialRampToValueAtTime(0.001, duration * 0.55);

      osc.connect(g1);
      harm.connect(g2);
      g1.connect(master);
      g2.connect(master);
      osc.start(0);
      harm.start(0);
      osc.stop(duration);
      harm.stop(duration);
      break;
    }

    case 'laser': {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(2400, 0);
      osc.frequency.exponentialRampToValueAtTime(165, duration);

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(4200, 0);
      lp.frequency.exponentialRampToValueAtTime(400, duration);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, 0);
      g.gain.linearRampToValueAtTime(0.75, 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, duration);

      osc.connect(lp);
      lp.connect(g);
      g.connect(master);
      osc.start(0);
      osc.stop(duration);
      break;
    }

    case 'sparkle': {
      // Shimmering pentatonic high chimes across stereo field
      const chimeFreqs = [1567.98, 1975.53, 2349.32, 2637.02, 3135.96, 3951.07, 4698.63];
      chimeFreqs.forEach((freq, i) => {
        const start = i * 0.065;
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.value = freq;

        const g = ctx.createGain();
        g.gain.setValueAtTime(0.001, start);
        g.gain.linearRampToValueAtTime(0.28, start + 0.012);
        g.gain.exponentialRampToValueAtTime(0.0008, Math.min(duration, start + 0.55));

        const pan = ctx.createStereoPanner();
        pan.pan.value = ((i % 2 === 0 ? -1 : 1) * (0.25 + (i / chimeFreqs.length) * 0.55));

        osc.connect(g);
        g.connect(pan);
        pan.connect(master);
        osc.start(start);
        osc.stop(duration);
      });
      break;
    }

    /* ---------------------------- UI & Mouse ----------------------------- */

    case 'mouse-click': {
      // Tactile microswitch press transient + subtle spring release tick
      const pressNoise = ctx.createBufferSource();
      pressNoise.buffer = createNoiseBuffer(ctx, 0.024, 201);
      const pressBp = ctx.createBiquadFilter();
      pressBp.type = 'bandpass';
      pressBp.frequency.value = 3600;
      pressBp.Q.value = 1.6;
      const pressNg = ctx.createGain();
      pressNg.gain.setValueAtTime(0.001, 0);
      pressNg.gain.linearRampToValueAtTime(0.95, 0.0015);
      pressNg.gain.exponentialRampToValueAtTime(0.001, 0.02);

      const pressOsc = ctx.createOscillator();
      pressOsc.type = 'triangle';
      pressOsc.frequency.setValueAtTime(2600, 0);
      pressOsc.frequency.exponentialRampToValueAtTime(520, 0.016);
      const pressOg = ctx.createGain();
      pressOg.gain.setValueAtTime(0.001, 0);
      pressOg.gain.linearRampToValueAtTime(0.55, 0.0012);
      pressOg.gain.exponentialRampToValueAtTime(0.001, 0.018);

      pressNoise.connect(pressBp);
      pressBp.connect(pressNg);
      pressNg.connect(master);
      pressOsc.connect(pressOg);
      pressOg.connect(master);
      pressNoise.start(0);
      pressOsc.start(0);
      pressOsc.stop(0.022);

      // Subtle microswitch release tick
      const relTime = 0.052;
      const relNoise = ctx.createBufferSource();
      relNoise.buffer = createNoiseBuffer(ctx, 0.022, 202);
      const relBp = ctx.createBiquadFilter();
      relBp.type = 'bandpass';
      relBp.frequency.value = 4300;
      relBp.Q.value = 1.8;
      const relG = ctx.createGain();
      relG.gain.setValueAtTime(0.001, relTime);
      relG.gain.linearRampToValueAtTime(0.42, relTime + 0.0015);
      relG.gain.exponentialRampToValueAtTime(0.001, relTime + 0.018);

      relNoise.connect(relBp);
      relBp.connect(relG);
      relG.connect(master);
      relNoise.start(relTime);
      break;
    }

    case 'double-click': {
      // Two crisp tactile microswitch clicks in rapid succession
      const clicks = [
        { t: 0.0, freq: 3500, pitch: 2500, amp: 0.92 },
        { t: 0.125, freq: 3950, pitch: 2800, amp: 0.96 },
      ];
      clicks.forEach((c, idx) => {
        const n = ctx.createBufferSource();
        n.buffer = createNoiseBuffer(ctx, 0.024, 210 + idx * 11);
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = c.freq;
        bp.Q.value = 1.65;
        const ng = ctx.createGain();
        ng.gain.setValueAtTime(0.001, c.t);
        ng.gain.linearRampToValueAtTime(c.amp, c.t + 0.0015);
        ng.gain.exponentialRampToValueAtTime(0.001, c.t + 0.02);

        const osc = ctx.createOscillator();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(c.pitch, c.t);
        osc.frequency.exponentialRampToValueAtTime(540, c.t + 0.016);
        const og = ctx.createGain();
        og.gain.setValueAtTime(0.001, c.t);
        og.gain.linearRampToValueAtTime(0.52, c.t + 0.0012);
        og.gain.exponentialRampToValueAtTime(0.001, c.t + 0.018);

        n.connect(bp);
        bp.connect(ng);
        ng.connect(master);
        osc.connect(og);
        og.connect(master);
        n.start(c.t);
        osc.start(c.t);
        osc.stop(c.t + 0.022);

        // Micro release tick
        const relT = c.t + 0.046;
        const rn = ctx.createBufferSource();
        rn.buffer = createNoiseBuffer(ctx, 0.018, 220 + idx * 13);
        const rbp = ctx.createBiquadFilter();
        rbp.type = 'bandpass';
        rbp.frequency.value = c.freq + 700;
        rbp.Q.value = 1.9;
        const rg = ctx.createGain();
        rg.gain.setValueAtTime(0.001, relT);
        rg.gain.linearRampToValueAtTime(0.32, relT + 0.0015);
        rg.gain.exponentialRampToValueAtTime(0.001, relT + 0.015);
        rn.connect(rbp);
        rbp.connect(rg);
        rg.connect(master);
        rn.start(relT);
      });
      break;
    }

    case 'keyboard-type': {
      // Rapid 7-key mechanical switch burst with tactile click + bottom-out thock
      const strokes = [0.0, 0.068, 0.14, 0.205, 0.285, 0.355, 0.435];
      const rand = mulberry32(230);
      strokes.forEach((t, idx) => {
        const pan = ctx.createStereoPanner();
        pan.pan.value = -0.35 + (idx / Math.max(1, strokes.length - 1)) * 0.7;
        pan.connect(master);

        // Tactile switch snap
        const n = ctx.createBufferSource();
        n.buffer = createNoiseBuffer(ctx, 0.032, 240 + idx * 17);
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = 2500 + rand() * 1400;
        bp.Q.value = 2.1;
        const ng = ctx.createGain();
        ng.gain.setValueAtTime(0.001, t);
        ng.gain.linearRampToValueAtTime(0.7 + rand() * 0.2, t + 0.002);
        ng.gain.exponentialRampToValueAtTime(0.001, t + 0.028);

        // Keycap bottom-out thock
        const thock = ctx.createOscillator();
        thock.type = 'triangle';
        const baseFreq = 260 + rand() * 110;
        thock.frequency.setValueAtTime(baseFreq, t);
        thock.frequency.exponentialRampToValueAtTime(110, t + 0.025);
        const tg = ctx.createGain();
        tg.gain.setValueAtTime(0.001, t);
        tg.gain.linearRampToValueAtTime(0.55, t + 0.003);
        tg.gain.exponentialRampToValueAtTime(0.001, t + 0.03);

        n.connect(bp);
        bp.connect(ng);
        ng.connect(pan);
        thock.connect(tg);
        tg.connect(pan);

        n.start(t);
        thock.start(t);
        thock.stop(t + 0.035);
      });
      break;
    }

    case 'like-pop': {
      // Crisp upbeat social "like" pop + bright harmonic sparkle
      const pop = ctx.createOscillator();
      pop.type = 'sine';
      pop.frequency.setValueAtTime(340, 0);
      pop.frequency.exponentialRampToValueAtTime(880, 0.065);
      pop.frequency.exponentialRampToValueAtTime(620, 0.14);
      const pg = ctx.createGain();
      pg.gain.setValueAtTime(0.001, 0);
      pg.gain.linearRampToValueAtTime(0.85, 0.01);
      pg.gain.exponentialRampToValueAtTime(0.001, 0.16);
      pop.connect(pg);
      pg.connect(master);
      pop.start(0);
      pop.stop(0.17);

      // Two sparkling chimes
      [1318.5, 1760].forEach((freq, i) => {
        const t0 = 0.055 + i * 0.06;
        const ch = ctx.createOscillator();
        ch.type = 'triangle';
        ch.frequency.setValueAtTime(freq, t0);
        const cg = ctx.createGain();
        cg.gain.setValueAtTime(0.001, t0);
        cg.gain.linearRampToValueAtTime(0.35, t0 + 0.012);
        cg.gain.exponentialRampToValueAtTime(0.001, t0 + 0.24);
        ch.connect(cg);
        cg.connect(master);
        ch.start(t0);
        ch.stop(t0 + 0.26);
      });
      break;
    }

    case 'dislike-thud': {
      // Tactile click followed by soft downward tone
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(360, 0);
      osc.frequency.exponentialRampToValueAtTime(145, 0.22);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, 0);
      g.gain.linearRampToValueAtTime(0.75, 0.012);
      g.gain.exponentialRampToValueAtTime(0.001, 0.34);
      osc.connect(g);
      g.connect(master);
      osc.start(0);
      osc.stop(0.36);

      const n = ctx.createBufferSource();
      n.buffer = createNoiseBuffer(ctx, 0.04, 412);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 1400;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.45, 0);
      ng.gain.exponentialRampToValueAtTime(0.001, 0.035);
      n.connect(lp);
      lp.connect(ng);
      ng.connect(master);
      n.start(0);
      break;
    }

    case 'bell-ring': {
      // Double metallic notification bell ring with shimmering inharmonic overtones
      [0.0, 0.22].forEach((hitStart, hitIdx) => {
        const partials = [
          { freq: 1180, amp: 0.55, decay: 0.72 },
          { freq: 2375, amp: 0.32, decay: 0.52 },
          { freq: 3560, amp: 0.18, decay: 0.36 },
          { freq: 4820, amp: 0.1, decay: 0.22 },
        ];
        partials.forEach((p) => {
          const osc = ctx.createOscillator();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(p.freq * (hitIdx === 1 ? 1.015 : 1), hitStart);
          const g = ctx.createGain();
          g.gain.setValueAtTime(0.001, hitStart);
          g.gain.linearRampToValueAtTime(p.amp * (hitIdx === 1 ? 0.85 : 1), hitStart + 0.006);
          g.gain.exponentialRampToValueAtTime(0.0008, hitStart + p.decay);
          osc.connect(g);
          g.connect(master);
          osc.start(hitStart);
          osc.stop(hitStart + p.decay + 0.02);
        });
      });
      break;
    }

    case 'subscribe-chime': {
      // Crisp button click followed by uplifting creator chime + subtle bell ring
      const clickN = ctx.createBufferSource();
      clickN.buffer = createNoiseBuffer(ctx, 0.03, 505);
      const hp = ctx.createBiquadFilter();
      hp.type = 'bandpass';
      hp.frequency.value = 2800;
      const cg = ctx.createGain();
      cg.gain.setValueAtTime(0.6, 0);
      cg.gain.exponentialRampToValueAtTime(0.001, 0.025);
      clickN.connect(hp);
      hp.connect(cg);
      cg.connect(master);
      clickN.start(0);

      const notes = [
        { t: 0.07, f: 523.25, d: 0.32 },
        { t: 0.16, f: 659.25, d: 0.36 },
        { t: 0.26, f: 783.99, d: 0.45 },
        { t: 0.38, f: 1046.5, d: 0.52 },
      ];
      notes.forEach((n) => {
        const osc = ctx.createOscillator();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(n.f, n.t);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.001, n.t);
        g.gain.linearRampToValueAtTime(0.42, n.t + 0.015);
        g.gain.exponentialRampToValueAtTime(0.001, n.t + n.d);
        osc.connect(g);
        g.connect(master);
        osc.start(n.t);
        osc.stop(n.t + n.d + 0.02);
      });
      break;
    }

    case 'chalk-write': {
      // Realistic chalkboard scraping strokes with organic hand rhythm & slate friction
      const rand = mulberry32(811);
      const strokeCount = 9;
      for (let i = 0; i < strokeCount; i++) {
        const t0 = i * 0.17 + rand() * 0.025;
        const len = 0.095 + rand() * 0.06;
        if (t0 + len > duration) break;

        const n = ctx.createBufferSource();
        n.buffer = createNoiseBuffer(ctx, len + 0.02, 820 + i * 29);

        // Chalk-on-slate resonant friction band (1.9 - 3.8 kHz)
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(2100 + rand() * 1500, t0);
        bp.frequency.linearRampToValueAtTime(1750 + rand() * 1400, t0 + len);
        bp.Q.value = 3.2;

        // Secondary gritty slate texture
        const hp = ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.value = 1100;

        const g = ctx.createGain();
        g.gain.setValueAtTime(0.001, t0);
        g.gain.linearRampToValueAtTime(0.42 + rand() * 0.18, t0 + 0.016);
        g.gain.linearRampToValueAtTime(0.28 + rand() * 0.16, t0 + len * 0.65);
        g.gain.exponentialRampToValueAtTime(0.001, t0 + len);

        const pan = ctx.createStereoPanner();
        pan.pan.value = -0.35 + (i / strokeCount) * 0.7;

        n.connect(bp);
        bp.connect(hp);
        hp.connect(g);
        g.connect(pan);
        pan.connect(master);
        n.start(t0);

        // Tiny initial chalk tap on the board
        const tap = ctx.createOscillator();
        tap.type = 'sine';
        tap.frequency.setValueAtTime(860 + rand() * 340, t0);
        tap.frequency.exponentialRampToValueAtTime(340, t0 + 0.018);
        const tg = ctx.createGain();
        tg.gain.setValueAtTime(0.14, t0);
        tg.gain.exponentialRampToValueAtTime(0.001, t0 + 0.02);
        tap.connect(tg);
        tg.connect(pan);
        tap.start(t0);
        tap.stop(t0 + 0.025);
      }
      break;
    }

    case 'pen-write': {
      // Smooth fountain pen / marker / brush strokes gliding across paper/whiteboard
      const rand = mulberry32(913);
      const strokes = 10;
      for (let i = 0; i < strokes; i++) {
        const t0 = i * 0.145 + rand() * 0.02;
        const len = 0.085 + rand() * 0.05;
        if (t0 + len > duration) break;

        const n = ctx.createBufferSource();
        n.buffer = createNoiseBuffer(ctx, len + 0.02, 920 + i * 23);

        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(3200 + rand() * 2000, t0);
        bp.frequency.linearRampToValueAtTime(2600 + rand() * 1800, t0 + len);
        bp.Q.value = 1.9;

        const g = ctx.createGain();
        g.gain.setValueAtTime(0.001, t0);
        g.gain.linearRampToValueAtTime(0.32 + rand() * 0.14, t0 + 0.014);
        g.gain.exponentialRampToValueAtTime(0.001, t0 + len);

        const pan = ctx.createStereoPanner();
        pan.pan.value = -0.3 + (i / strokes) * 0.6;

        n.connect(bp);
        bp.connect(g);
        g.connect(pan);
        pan.connect(master);
        n.start(t0);
      }
      break;
    }

    case 'news-alert': {
      // Broadcast breaking news 4-pulse stinger
      const pulses = [
        { t: 0.0, f: 587.33, d: 0.14 },
        { t: 0.16, f: 587.33, d: 0.14 },
        { t: 0.32, f: 880.0, d: 0.24 },
        { t: 0.58, f: 1174.66, d: 0.58 },
      ];
      pulses.forEach((p) => {
        const osc = ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(p.f, p.t);
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(3400, p.t);
        lp.frequency.exponentialRampToValueAtTime(1200, p.t + p.d);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.001, p.t);
        g.gain.linearRampToValueAtTime(0.45, p.t + 0.012);
        g.gain.exponentialRampToValueAtTime(0.001, p.t + p.d);
        osc.connect(lp);
        lp.connect(g);
        g.connect(master);
        osc.start(p.t);
        osc.stop(p.t + p.d + 0.02);
      });
      break;
    }

    /* ------------------------- Cartoon & Comedy -------------------------- */

    case 'cartoon-boing': {
      // Pitch-bent resonant jaw-harp / coiled spring twang
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(115, 0);
      osc.frequency.exponentialRampToValueAtTime(325, 0.14);
      osc.frequency.exponentialRampToValueAtTime(210, duration);

      const lfo = ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.setValueAtTime(17, 0);
      lfo.frequency.linearRampToValueAtTime(11, duration);
      const lfoGain = ctx.createGain();
      lfoGain.gain.setValueAtTime(95, 0);
      lfoGain.gain.exponentialRampToValueAtTime(8, duration);
      lfo.connect(lfoGain);
      lfoGain.connect(osc.frequency);

      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = 4.2;
      bp.frequency.setValueAtTime(420, 0);
      bp.frequency.exponentialRampToValueAtTime(1550, 0.16);
      bp.frequency.exponentialRampToValueAtTime(520, duration);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, 0);
      g.gain.linearRampToValueAtTime(0.95, 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, duration);

      osc.connect(bp);
      bp.connect(g);
      g.connect(master);

      osc.start(0);
      lfo.start(0);
      osc.stop(duration);
      lfo.stop(duration);
      break;
    }

    case 'slide-whistle-up': {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(420, 0);
      osc.frequency.exponentialRampToValueAtTime(2200, duration * 0.9);

      const harm = ctx.createOscillator();
      harm.type = 'sine';
      harm.frequency.setValueAtTime(840, 0);
      harm.frequency.exponentialRampToValueAtTime(4400, duration * 0.9);

      const g1 = ctx.createGain();
      g1.gain.setValueAtTime(0.001, 0);
      g1.gain.linearRampToValueAtTime(0.75, 0.03);
      g1.gain.setValueAtTime(0.75, duration * 0.78);
      g1.gain.exponentialRampToValueAtTime(0.001, duration);

      const g2 = ctx.createGain();
      g2.gain.value = 0.11;

      const air = ctx.createBufferSource();
      air.buffer = createNoiseBuffer(ctx, duration, 301);
      const abp = ctx.createBiquadFilter();
      abp.type = 'bandpass';
      abp.frequency.setValueAtTime(900, 0);
      abp.frequency.exponentialRampToValueAtTime(3400, duration * 0.9);
      abp.Q.value = 3.0;
      const ag = ctx.createGain();
      ag.gain.setValueAtTime(0.001, 0);
      ag.gain.linearRampToValueAtTime(0.08, 0.03);
      ag.gain.exponentialRampToValueAtTime(0.001, duration);

      osc.connect(g1);
      harm.connect(g2);
      g2.connect(g1);
      g1.connect(master);
      air.connect(abp);
      abp.connect(ag);
      ag.connect(master);

      osc.start(0);
      harm.start(0);
      air.start(0);
      osc.stop(duration);
      harm.stop(duration);
      break;
    }

    case 'slide-whistle-down': {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(2150, 0);
      osc.frequency.exponentialRampToValueAtTime(350, duration * 0.92);

      const vib = ctx.createOscillator();
      vib.frequency.value = 11;
      const vibG = ctx.createGain();
      vibG.gain.setValueAtTime(28, 0);
      vibG.gain.exponentialRampToValueAtTime(4, duration);
      vib.connect(vibG);
      vibG.connect(osc.frequency);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, 0);
      g.gain.linearRampToValueAtTime(0.78, 0.025);
      g.gain.setValueAtTime(0.72, duration * 0.78);
      g.gain.exponentialRampToValueAtTime(0.001, duration);

      const air = ctx.createBufferSource();
      air.buffer = createNoiseBuffer(ctx, duration, 302);
      const abp = ctx.createBiquadFilter();
      abp.type = 'bandpass';
      abp.frequency.setValueAtTime(3100, 0);
      abp.frequency.exponentialRampToValueAtTime(700, duration * 0.9);
      abp.Q.value = 2.8;
      const ag = ctx.createGain();
      ag.gain.setValueAtTime(0.001, 0);
      ag.gain.linearRampToValueAtTime(0.07, 0.025);
      ag.gain.exponentialRampToValueAtTime(0.001, duration);

      osc.connect(g);
      g.connect(master);
      air.connect(abp);
      abp.connect(ag);
      ag.connect(master);

      osc.start(0);
      vib.start(0);
      air.start(0);
      osc.stop(duration);
      vib.stop(duration);
      break;
    }

    case 'cartoon-slip': {
      // Fast ascending-then-falling comedic whistle + comical landing thud
      const whistle = ctx.createOscillator();
      whistle.type = 'sine';
      whistle.frequency.setValueAtTime(390, 0);
      whistle.frequency.exponentialRampToValueAtTime(1750, 0.21);
      whistle.frequency.exponentialRampToValueAtTime(240, 0.50);

      const wob = ctx.createOscillator();
      wob.frequency.value = 19;
      const wobG = ctx.createGain();
      wobG.gain.value = 42;
      wob.connect(wobG);
      wobG.connect(whistle.frequency);

      const wg = ctx.createGain();
      wg.gain.setValueAtTime(0.001, 0);
      wg.gain.linearRampToValueAtTime(0.72, 0.02);
      wg.gain.setValueAtTime(0.72, 0.44);
      wg.gain.exponentialRampToValueAtTime(0.001, 0.52);

      whistle.connect(wg);
      wg.connect(master);
      whistle.start(0);
      wob.start(0);
      whistle.stop(0.53);
      wob.stop(0.53);

      // Comedic thud at t=0.53
      const thudStart = 0.53;
      const thud = ctx.createOscillator();
      thud.type = 'sine';
      thud.frequency.setValueAtTime(165, thudStart);
      thud.frequency.exponentialRampToValueAtTime(42, duration);
      const tg = ctx.createGain();
      tg.gain.setValueAtTime(0.001, thudStart);
      tg.gain.linearRampToValueAtTime(0.95, thudStart + 0.008);
      tg.gain.exponentialRampToValueAtTime(0.001, duration);

      const splat = ctx.createBufferSource();
      splat.buffer = createNoiseBuffer(ctx, 0.25, 305);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(950, thudStart);
      lp.frequency.exponentialRampToValueAtTime(180, duration);
      const sg = ctx.createGain();
      sg.gain.setValueAtTime(0.001, thudStart);
      sg.gain.linearRampToValueAtTime(0.55, thudStart + 0.006);
      sg.gain.exponentialRampToValueAtTime(0.001, duration);

      thud.connect(tg);
      tg.connect(master);
      splat.connect(lp);
      lp.connect(sg);
      sg.connect(master);

      thud.start(thudStart);
      thud.stop(duration);
      splat.start(thudStart);
      break;
    }

    case 'cartoon-honk': {
      // Nasal dual-sawtooth clown horn (classic double squeeze)
      const squeezes = [
        { t: 0.0, d: 0.175, base: 232 },
        { t: 0.20, d: 0.23, base: 245 },
      ];
      for (const sq of squeezes) {
        const o1 = ctx.createOscillator();
        const o2 = ctx.createOscillator();
        o1.type = 'sawtooth';
        o2.type = 'sawtooth';
        o1.frequency.setValueAtTime(sq.base * 0.92, sq.t);
        o1.frequency.exponentialRampToValueAtTime(sq.base * 1.04, sq.t + 0.045);
        o1.frequency.linearRampToValueAtTime(sq.base * 0.97, sq.t + sq.d);

        o2.frequency.setValueAtTime(sq.base * 0.935, sq.t);
        o2.frequency.exponentialRampToValueAtTime(sq.base * 1.06, sq.t + 0.045);
        o2.frequency.linearRampToValueAtTime(sq.base * 0.99, sq.t + sq.d);

        // Two nasal formant resonators
        const f1 = ctx.createBiquadFilter();
        f1.type = 'bandpass';
        f1.frequency.value = 780;
        f1.Q.value = 3.2;

        const f2 = ctx.createBiquadFilter();
        f2.type = 'bandpass';
        f2.frequency.value = 1620;
        f2.Q.value = 3.8;

        const g = ctx.createGain();
        g.gain.setValueAtTime(0.001, sq.t);
        g.gain.linearRampToValueAtTime(0.85, sq.t + 0.015);
        g.gain.setValueAtTime(0.8, sq.t + sq.d * 0.72);
        g.gain.exponentialRampToValueAtTime(0.001, sq.t + sq.d);

        o1.connect(f1);
        o2.connect(f1);
        o1.connect(f2);
        o2.connect(f2);
        f1.connect(g);
        f2.connect(g);
        g.connect(master);

        o1.start(sq.t);
        o2.start(sq.t);
        o1.stop(sq.t + sq.d + 0.01);
        o2.stop(sq.t + sq.d + 0.01);
      }
      break;
    }

    case 'cartoon-bonk': {
      // Hollow coconut / woodblock pitch drop
      const body = ctx.createOscillator();
      body.type = 'sine';
      body.frequency.setValueAtTime(240, 0);
      body.frequency.exponentialRampToValueAtTime(560, 0.022);
      body.frequency.exponentialRampToValueAtTime(190, 0.16);
      body.frequency.exponentialRampToValueAtTime(140, duration);

      const over = ctx.createOscillator();
      over.type = 'triangle';
      over.frequency.setValueAtTime(860, 0);
      over.frequency.exponentialRampToValueAtTime(420, 0.09);

      const bg = ctx.createGain();
      bg.gain.setValueAtTime(0.001, 0);
      bg.gain.linearRampToValueAtTime(0.95, 0.005);
      bg.gain.exponentialRampToValueAtTime(0.001, duration);

      const og = ctx.createGain();
      og.gain.setValueAtTime(0.001, 0);
      og.gain.linearRampToValueAtTime(0.45, 0.004);
      og.gain.exponentialRampToValueAtTime(0.001, 0.095);

      const knock = ctx.createBufferSource();
      knock.buffer = createNoiseBuffer(ctx, 0.04, 310);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 920;
      bp.Q.value = 5.5;
      const kg = ctx.createGain();
      kg.gain.setValueAtTime(0.85, 0);
      kg.gain.exponentialRampToValueAtTime(0.001, 0.038);

      body.connect(bg);
      bg.connect(master);
      over.connect(og);
      og.connect(master);
      knock.connect(bp);
      bp.connect(kg);
      kg.connect(master);

      body.start(0);
      over.start(0);
      knock.start(0);
      body.stop(duration);
      over.stop(0.11);
      break;
    }

    case 'bubble-pop': {
      // Rapid upward resonant bubble pop + tiny water droplet blip
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(230, 0);
      osc.frequency.exponentialRampToValueAtTime(1380, 0.068);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, 0);
      g.gain.linearRampToValueAtTime(0.95, 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, 0.085);

      const drop = ctx.createOscillator();
      drop.type = 'sine';
      drop.frequency.setValueAtTime(640, 0.055);
      drop.frequency.exponentialRampToValueAtTime(1760, 0.14);
      const dg = ctx.createGain();
      dg.gain.setValueAtTime(0.001, 0.055);
      dg.gain.linearRampToValueAtTime(0.28, 0.065);
      dg.gain.exponentialRampToValueAtTime(0.001, duration);

      osc.connect(g);
      g.connect(master);
      drop.connect(dg);
      dg.connect(master);

      osc.start(0);
      osc.stop(0.095);
      drop.start(0.055);
      drop.stop(duration);
      break;
    }

    case 'cartoon-zing': {
      // Metallic sparkle zip: rapid upward FM sweep + shimmering high bells
      const car = ctx.createOscillator();
      car.type = 'sine';
      car.frequency.setValueAtTime(560, 0);
      car.frequency.exponentialRampToValueAtTime(3400, 0.22);

      const mod = ctx.createOscillator();
      mod.type = 'sine';
      mod.frequency.setValueAtTime(1510, 0);
      mod.frequency.exponentialRampToValueAtTime(4800, 0.22);
      const modG = ctx.createGain();
      modG.gain.setValueAtTime(650, 0);
      modG.gain.exponentialRampToValueAtTime(40, 0.26);
      mod.connect(modG);
      modG.connect(car.frequency);

      const cg = ctx.createGain();
      cg.gain.setValueAtTime(0.001, 0);
      cg.gain.linearRampToValueAtTime(0.72, 0.012);
      cg.gain.exponentialRampToValueAtTime(0.001, 0.28);

      car.connect(cg);
      cg.connect(master);
      car.start(0);
      mod.start(0);
      car.stop(0.3);
      mod.stop(0.3);

      const bells = [2280, 3140, 4180, 5260];
      bells.forEach((freq, i) => {
        const st = 0.08 + i * 0.045;
        const b = ctx.createOscillator();
        b.type = 'sine';
        b.frequency.value = freq;
        const bg = ctx.createGain();
        bg.gain.setValueAtTime(0.001, st);
        bg.gain.linearRampToValueAtTime(0.24, st + 0.008);
        bg.gain.exponentialRampToValueAtTime(0.001, duration);
        const pan = ctx.createStereoPanner();
        pan.pan.value = i % 2 === 0 ? -0.4 : 0.4;
        b.connect(bg);
        bg.connect(pan);
        pan.connect(master);
        b.start(st);
        b.stop(duration);
      });
      break;
    }

    /* ------------------------- Horror & Suspense ------------------------- */

    case 'horror-drone': {
      // Eerie detuned dissonant sub-drone + metallic bowed shimmer
      const droneFreqs = [46.25, 49.0, 65.41, 69.3];
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(190, 0);
      lp.frequency.linearRampToValueAtTime(420, duration * 0.55);
      lp.frequency.linearRampToValueAtTime(160, duration);
      lp.Q.value = 3.2;

      const droneGain = ctx.createGain();
      droneGain.gain.setValueAtTime(0.001, 0);
      droneGain.gain.linearRampToValueAtTime(0.55, 0.65);
      droneGain.gain.setValueAtTime(0.52, duration - 0.8);
      droneGain.gain.exponentialRampToValueAtTime(0.001, duration);

      lp.connect(droneGain);
      droneGain.connect(master);

      droneFreqs.forEach((f, idx) => {
        const o = ctx.createOscillator();
        o.type = idx < 2 ? 'sawtooth' : 'triangle';
        o.frequency.value = f;
        const pan = ctx.createStereoPanner();
        pan.pan.value = (idx % 2 === 0 ? -1 : 1) * 0.35;
        o.connect(pan);
        pan.connect(lp);
        o.start(0);
        o.stop(duration);
      });

      // Eerie metallic bowed shimmer cluster
      const shimmerFreqs = [554.37, 587.33, 1174.66];
      shimmerFreqs.forEach((f, idx) => {
        const o = ctx.createOscillator();
        o.type = 'sine';
        o.frequency.setValueAtTime(f, 0);
        o.frequency.linearRampToValueAtTime(f * (idx % 2 === 0 ? 1.025 : 0.98), duration);
        const lfo = ctx.createOscillator();
        lfo.frequency.value = 0.7 + idx * 0.35;
        const lg = ctx.createGain();
        lg.gain.value = 6;
        lfo.connect(lg);
        lg.connect(o.frequency);

        const g = ctx.createGain();
        g.gain.setValueAtTime(0.001, 0);
        g.gain.linearRampToValueAtTime(0.09, duration * 0.45);
        g.gain.exponentialRampToValueAtTime(0.001, duration);

        const pan = ctx.createStereoPanner();
        pan.pan.value = (idx - 1) * 0.55;

        o.connect(g);
        g.connect(pan);
        pan.connect(master);
        o.start(0);
        lfo.start(0);
        o.stop(duration);
        lfo.stop(duration);
      });
      break;
    }

    case 'heartbeat-tension': {
      // Two realistic double lub-dub low heartbeats
      const beats = [
        { t: 0.05, f0: 80, f1: 36, amp: 0.95, dur: 0.22 },
        { t: 0.30, f0: 66, f1: 32, amp: 0.68, dur: 0.26 },
        { t: 1.05, f0: 82, f1: 36, amp: 0.98, dur: 0.22 },
        { t: 1.30, f0: 68, f1: 32, amp: 0.72, dur: 0.28 },
      ];
      for (const b of beats) {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(b.f0, b.t);
        osc.frequency.exponentialRampToValueAtTime(b.f1, b.t + b.dur);

        const g = ctx.createGain();
        g.gain.setValueAtTime(0.001, b.t);
        g.gain.linearRampToValueAtTime(b.amp, b.t + 0.018);
        g.gain.exponentialRampToValueAtTime(0.001, b.t + b.dur);

        // Soft chest thump noise layer
        const n = ctx.createBufferSource();
        n.buffer = createPinkNoiseBuffer(ctx, b.dur, 400 + Math.round(b.t * 100));
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 135;
        const ng = ctx.createGain();
        ng.gain.setValueAtTime(0.001, b.t);
        ng.gain.linearRampToValueAtTime(b.amp * 0.45, b.t + 0.014);
        ng.gain.exponentialRampToValueAtTime(0.001, b.t + b.dur * 0.8);

        osc.connect(g);
        g.connect(master);
        n.connect(lp);
        lp.connect(ng);
        ng.connect(master);

        osc.start(b.t);
        osc.stop(b.t + b.dur + 0.02);
        n.start(b.t);
      }
      break;
    }

    case 'creepy-sting': {
      // Dissonant screeching high cluster swell
      const cluster = [1180, 1248, 1324, 1412, 2495];
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1400, 0);
      bp.frequency.exponentialRampToValueAtTime(3200, 0.55);
      bp.frequency.exponentialRampToValueAtTime(1600, duration);
      bp.Q.value = 2.0;

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.001, 0);
      env.gain.exponentialRampToValueAtTime(0.68, 0.48);
      env.gain.exponentialRampToValueAtTime(0.001, duration);

      bp.connect(env);
      env.connect(master);

      cluster.forEach((f, idx) => {
        const o = ctx.createOscillator();
        o.type = idx % 2 === 0 ? 'sawtooth' : 'triangle';
        o.frequency.setValueAtTime(f, 0);
        o.frequency.exponentialRampToValueAtTime(f * (1.06 + idx * 0.015), duration);

        const pan = ctx.createStereoPanner();
        pan.pan.value = ((idx / (cluster.length - 1)) * 2 - 1) * 0.65;

        const g = ctx.createGain();
        g.gain.value = 0.22;

        o.connect(g);
        g.connect(pan);
        pan.connect(bp);
        o.start(0);
        o.stop(duration);
      });
      break;
    }

    case 'ghost-wind': {
      // Eerie bandpass-swept stereo howling wind + low rumble bed
      const noiseL = ctx.createBufferSource();
      noiseL.buffer = createPinkNoiseBuffer(ctx, duration, 421);
      const bpL = ctx.createBiquadFilter();
      bpL.type = 'bandpass';
      bpL.Q.value = 7.5;
      bpL.frequency.setValueAtTime(310, 0);
      bpL.frequency.exponentialRampToValueAtTime(790, duration * 0.35);
      bpL.frequency.exponentialRampToValueAtTime(420, duration * 0.68);
      bpL.frequency.exponentialRampToValueAtTime(640, duration * 0.85);
      bpL.frequency.exponentialRampToValueAtTime(280, duration);

      const gL = ctx.createGain();
      gL.gain.setValueAtTime(0.001, 0);
      gL.gain.linearRampToValueAtTime(0.62, 0.55);
      gL.gain.setValueAtTime(0.55, duration - 0.65);
      gL.gain.exponentialRampToValueAtTime(0.001, duration);

      const panL = ctx.createStereoPanner();
      panL.pan.setValueAtTime(-0.6, 0);
      panL.pan.linearRampToValueAtTime(0.45, duration);

      noiseL.connect(bpL);
      bpL.connect(gL);
      gL.connect(panL);
      panL.connect(master);
      noiseL.start(0);

      const noiseR = ctx.createBufferSource();
      noiseR.buffer = createPinkNoiseBuffer(ctx, duration, 422);
      const bpR = ctx.createBiquadFilter();
      bpR.type = 'bandpass';
      bpR.Q.value = 6.2;
      bpR.frequency.setValueAtTime(480, 0);
      bpR.frequency.exponentialRampToValueAtTime(320, duration * 0.32);
      bpR.frequency.exponentialRampToValueAtTime(880, duration * 0.66);
      bpR.frequency.exponentialRampToValueAtTime(340, duration);

      const gR = ctx.createGain();
      gR.gain.setValueAtTime(0.001, 0);
      gR.gain.linearRampToValueAtTime(0.52, 0.7);
      gR.gain.setValueAtTime(0.48, duration - 0.7);
      gR.gain.exponentialRampToValueAtTime(0.001, duration);

      const panR = ctx.createStereoPanner();
      panR.pan.setValueAtTime(0.6, 0);
      panR.pan.linearRampToValueAtTime(-0.45, duration);

      noiseR.connect(bpR);
      bpR.connect(gR);
      gR.connect(panR);
      panR.connect(master);
      noiseR.start(0);

      // Low wind bed
      const bed = ctx.createBufferSource();
      bed.buffer = createPinkNoiseBuffer(ctx, duration, 423);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 210;
      const bg = ctx.createGain();
      bg.gain.setValueAtTime(0.001, 0);
      bg.gain.linearRampToValueAtTime(0.35, 0.5);
      bg.gain.setValueAtTime(0.3, duration - 0.6);
      bg.gain.exponentialRampToValueAtTime(0.001, duration);
      bed.connect(lp);
      lp.connect(bg);
      bg.connect(master);
      bed.start(0);
      break;
    }

    case 'suspense-hit': {
      // Deep cinematic sub-impact with dark hall reverb tail
      const sub = ctx.createOscillator();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(132, 0);
      sub.frequency.exponentialRampToValueAtTime(31, 0.55);
      sub.frequency.exponentialRampToValueAtTime(24, duration);

      const sg = ctx.createGain();
      sg.gain.setValueAtTime(0.001, 0);
      sg.gain.linearRampToValueAtTime(0.95, 0.01);
      sg.gain.exponentialRampToValueAtTime(0.001, duration);

      const impactNoise = ctx.createBufferSource();
      impactNoise.buffer = createPinkNoiseBuffer(ctx, 0.45, 430);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(1200, 0);
      lp.frequency.exponentialRampToValueAtTime(140, 0.42);
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.001, 0);
      ng.gain.linearRampToValueAtTime(0.75, 0.008);
      ng.gain.exponentialRampToValueAtTime(0.001, 0.42);

      // Dark metallic clang fed into hall convolver
      const clang = ctx.createOscillator();
      clang.type = 'sawtooth';
      clang.frequency.setValueAtTime(110, 0);
      clang.frequency.exponentialRampToValueAtTime(55, 0.35);
      const clg = ctx.createGain();
      clg.gain.setValueAtTime(0.001, 0);
      clg.gain.linearRampToValueAtTime(0.4, 0.006);
      clg.gain.exponentialRampToValueAtTime(0.001, 0.32);

      const conv = ctx.createConvolver();
      conv.buffer = createReverbImpulseResponse(ctx, 'hall', 1.35);
      const darkFilter = ctx.createBiquadFilter();
      darkFilter.type = 'lowpass';
      darkFilter.frequency.value = 680;
      const wetGain = ctx.createGain();
      wetGain.gain.value = 0.65;

      sub.connect(sg);
      sg.connect(master);
      impactNoise.connect(lp);
      lp.connect(ng);
      ng.connect(master);
      ng.connect(conv);
      clang.connect(clg);
      clg.connect(conv);
      conv.connect(darkFilter);
      darkFilter.connect(wetGain);
      wetGain.connect(master);

      sub.start(0);
      clang.start(0);
      impactNoise.start(0);
      sub.stop(duration);
      clang.stop(0.36);
      break;
    }

    case 'clock-tick': {
      // Tense rhythmic tick-tock pulses
      const pulses = [
        { t: 0.05, f1: 2450, f2: 4900, amp: 0.9 },
        { t: 0.50, f1: 1850, f2: 3400, amp: 0.78 },
        { t: 0.95, f1: 2450, f2: 4900, amp: 0.92 },
        { t: 1.40, f1: 1850, f2: 3400, amp: 0.8 },
      ];
      pulses.forEach((p, idx) => {
        const n = ctx.createBufferSource();
        n.buffer = createNoiseBuffer(ctx, 0.04, 440 + idx * 7);
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = p.f1;
        bp.Q.value = 5.0;
        const ng = ctx.createGain();
        ng.gain.setValueAtTime(0.001, p.t);
        ng.gain.linearRampToValueAtTime(p.amp, p.t + 0.0015);
        ng.gain.exponentialRampToValueAtTime(0.001, p.t + 0.032);

        const ping = ctx.createOscillator();
        ping.type = 'sine';
        ping.frequency.value = p.f2;
        const pg = ctx.createGain();
        pg.gain.setValueAtTime(0.001, p.t);
        pg.gain.linearRampToValueAtTime(p.amp * 0.25, p.t + 0.0015);
        pg.gain.exponentialRampToValueAtTime(0.001, p.t + 0.022);

        n.connect(bp);
        bp.connect(ng);
        ng.connect(master);
        ping.connect(pg);
        pg.connect(master);
        n.start(p.t);
        ping.start(p.t);
        ping.stop(p.t + 0.03);
      });
      break;
    }

    case 'jumpscare-slam': {
      // Explosive dissonant brass/noise slam with soft-clipped crunch
      const shaper = ctx.createWaveShaper();
      shaper.curve = createSoftClipCurve(2.8);
      shaper.oversample = '2x';
      const busGain = ctx.createGain();
      busGain.gain.setValueAtTime(0.001, 0);
      busGain.gain.linearRampToValueAtTime(0.95, 0.005);
      busGain.gain.exponentialRampToValueAtTime(0.001, duration);
      shaper.connect(busGain);
      busGain.connect(master);

      // Sub slam
      const sub = ctx.createOscillator();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(115, 0);
      sub.frequency.exponentialRampToValueAtTime(28, 0.45);
      const sg = ctx.createGain();
      sg.gain.value = 0.85;
      sub.connect(sg);
      sg.connect(shaper);
      sub.start(0);
      sub.stop(duration);

      // Dissonant screeching brass cluster
      const brassFreqs = [155.56, 164.81, 233.08, 311.13, 466.16, 987.77];
      brassFreqs.forEach((f, i) => {
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.setValueAtTime(f, 0);
        o.frequency.exponentialRampToValueAtTime(f * (i % 2 === 0 ? 0.94 : 1.04), duration);
        const g = ctx.createGain();
        g.gain.value = 0.24;
        o.connect(g);
        g.connect(shaper);
        o.start(0);
        o.stop(duration);
      });

      // Explosive noise shriek
      const noise = ctx.createBufferSource();
      noise.buffer = createNoiseBuffer(ctx, duration, 455);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(2200, 0);
      bp.frequency.exponentialRampToValueAtTime(650, duration);
      bp.Q.value = 1.2;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.8, 0);
      ng.gain.exponentialRampToValueAtTime(0.001, duration * 0.88);
      noise.connect(bp);
      bp.connect(ng);
      ng.connect(shaper);
      noise.start(0);
      break;
    }

    /* -------------------------- Sports & Action -------------------------- */

    case 'referee-whistle': {
      // Realistic 3.2kHz FM-trilled pea whistle + airy breath hiss
      const car = ctx.createOscillator();
      car.type = 'sine';
      car.frequency.setValueAtTime(3020, 0);
      car.frequency.exponentialRampToValueAtTime(3220, 0.04);
      car.frequency.setValueAtTime(3220, 0.74);
      car.frequency.exponentialRampToValueAtTime(2900, duration);

      const harm = ctx.createOscillator();
      harm.type = 'sine';
      harm.frequency.setValueAtTime(6440, 0);
      const hg = ctx.createGain();
      hg.gain.value = 0.13;

      // 34Hz pea trill FM + subtle AM
      const trill = ctx.createOscillator();
      trill.type = 'sine';
      trill.frequency.value = 34;
      const trillFm = ctx.createGain();
      trillFm.gain.value = 250;
      trill.connect(trillFm);
      trillFm.connect(car.frequency);

      const amGain = ctx.createGain();
      amGain.gain.value = 0.82;
      const trillAm = ctx.createGain();
      trillAm.gain.value = 0.18;
      trill.connect(trillAm);
      trillAm.connect(amGain.gain);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.001, 0);
      env.gain.linearRampToValueAtTime(0.85, 0.022);
      env.gain.setValueAtTime(0.82, 0.76);
      env.gain.exponentialRampToValueAtTime(0.001, duration);

      // Breath hiss
      const air = ctx.createBufferSource();
      air.buffer = createNoiseBuffer(ctx, duration, 501);
      const abp = ctx.createBiquadFilter();
      abp.type = 'bandpass';
      abp.frequency.value = 3400;
      abp.Q.value = 2.4;
      const ag = ctx.createGain();
      ag.gain.setValueAtTime(0.001, 0);
      ag.gain.linearRampToValueAtTime(0.16, 0.02);
      ag.gain.setValueAtTime(0.14, 0.76);
      ag.gain.exponentialRampToValueAtTime(0.001, duration);

      car.connect(amGain);
      harm.connect(hg);
      hg.connect(amGain);
      amGain.connect(env);
      env.connect(master);
      air.connect(abp);
      abp.connect(ag);
      ag.connect(master);

      car.start(0);
      harm.start(0);
      trill.start(0);
      air.start(0);
      car.stop(duration);
      harm.stop(duration);
      trill.stop(duration);
      break;
    }

    case 'crowd-cheer': {
      // Resonant cheering stadium noise swell across vocal formants
      const formants = [
        { freq: 540, q: 2.0, amp: 0.45, pan: -0.35, seed: 511 },
        { freq: 1180, q: 2.3, amp: 0.52, pan: 0.0, seed: 512 },
        { freq: 2350, q: 2.2, amp: 0.42, pan: 0.35, seed: 513 },
        { freq: 4100, q: 1.4, amp: 0.24, pan: 0.15, seed: 514 },
      ];
      for (const f of formants) {
        const n = ctx.createBufferSource();
        n.buffer = createPinkNoiseBuffer(ctx, duration, f.seed);
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(f.freq * 0.9, 0);
        bp.frequency.linearRampToValueAtTime(f.freq * 1.12, duration * 0.42);
        bp.frequency.linearRampToValueAtTime(f.freq * 0.95, duration);
        bp.Q.value = f.q;

        const g = ctx.createGain();
        g.gain.setValueAtTime(0.001, 0);
        g.gain.linearRampToValueAtTime(f.amp, 0.65);
        g.gain.setValueAtTime(f.amp * 0.96, 1.85);
        g.gain.exponentialRampToValueAtTime(0.001, duration);

        const pan = ctx.createStereoPanner();
        pan.pan.value = f.pan;

        n.connect(bp);
        bp.connect(g);
        g.connect(pan);
        pan.connect(master);
        n.start(0);
      }
      break;
    }

    case 'boxing-bell': {
      // Bright inharmonic metallic ring-ring (triple classic boxing strike)
      const strikes = [0.0, 0.23, 0.46];
      const partials = [
        { freq: 880, amp: 0.42, decay: 0.95 },
        { freq: 1492, amp: 0.34, decay: 0.85 },
        { freq: 2145, amp: 0.26, decay: 0.72 },
        { freq: 2910, amp: 0.18, decay: 0.55 },
        { freq: 3840, amp: 0.12, decay: 0.38 },
        { freq: 5120, amp: 0.07, decay: 0.24 },
      ];
      strikes.forEach((st, sIdx) => {
        const isLast = sIdx === strikes.length - 1;
        const clapper = ctx.createBufferSource();
        clapper.buffer = createNoiseBuffer(ctx, 0.02, 520 + sIdx * 9);
        const hp = ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.value = 3500;
        const cg = ctx.createGain();
        cg.gain.setValueAtTime(0.55, st);
        cg.gain.exponentialRampToValueAtTime(0.001, st + 0.018);
        clapper.connect(hp);
        hp.connect(cg);
        cg.connect(master);
        clapper.start(st);

        for (const p of partials) {
          const osc = ctx.createOscillator();
          osc.type = 'sine';
          osc.frequency.value = p.freq;
          const endT = Math.min(duration, st + (isLast ? p.decay * 1.1 : Math.min(p.decay, 0.45)));
          const g = ctx.createGain();
          g.gain.setValueAtTime(0.001, st);
          g.gain.linearRampToValueAtTime(p.amp, st + 0.003);
          g.gain.exponentialRampToValueAtTime(0.0008, endT);
          osc.connect(g);
          g.connect(master);
          osc.start(st);
          osc.stop(endT + 0.01);
        }
      });
      break;
    }

    case 'countdown-beep': {
      // 3 crisp low countdown beeps + 1 bright high GO beep
      const cues = [
        { t: 0.0, freq: 523.25, dur: 0.18, high: false },
        { t: 0.45, freq: 523.25, dur: 0.18, high: false },
        { t: 0.90, freq: 523.25, dur: 0.18, high: false },
        { t: 1.35, freq: 1046.5, dur: 0.43, high: true },
      ];
      for (const c of cues) {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.value = c.freq;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.001, c.t);
        g.gain.linearRampToValueAtTime(c.high ? 0.85 : 0.72, c.t + 0.008);
        g.gain.setValueAtTime(c.high ? 0.82 : 0.68, c.t + c.dur * 0.75);
        g.gain.exponentialRampToValueAtTime(0.001, c.t + c.dur);
        osc.connect(g);
        g.connect(master);
        osc.start(c.t);
        osc.stop(c.t + c.dur + 0.01);

        if (c.high) {
          const fifth = ctx.createOscillator();
          fifth.type = 'triangle';
          fifth.frequency.value = 1567.98;
          const fg = ctx.createGain();
          fg.gain.setValueAtTime(0.001, c.t);
          fg.gain.linearRampToValueAtTime(0.24, c.t + 0.012);
          fg.gain.exponentialRampToValueAtTime(0.001, c.t + c.dur);
          fifth.connect(fg);
          fg.connect(master);
          fifth.start(c.t);
          fifth.stop(c.t + c.dur + 0.01);
        }
      }
      break;
    }

    case 'victory-horn': {
      // Triumphant stadium brass chord (F major with punchy brass filter envelope)
      const chord = [174.61, 349.23, 440.0, 523.25, 698.46];
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(480, 0);
      lp.frequency.exponentialRampToValueAtTime(3600, 0.14);
      lp.frequency.exponentialRampToValueAtTime(1500, duration);
      lp.Q.value = 1.6;

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.001, 0);
      env.gain.linearRampToValueAtTime(0.75, 0.045);
      env.gain.setValueAtTime(0.68, duration * 0.62);
      env.gain.exponentialRampToValueAtTime(0.001, duration);

      const conv = ctx.createConvolver();
      conv.buffer = createReverbImpulseResponse(ctx, 'hall', 1.1);
      const wet = ctx.createGain();
      wet.gain.value = 0.28;

      lp.connect(env);
      env.connect(master);
      env.connect(conv);
      conv.connect(wet);
      wet.connect(master);

      chord.forEach((f, idx) => {
        for (const detune of [-0.004, 0.004]) {
          const o = ctx.createOscillator();
          o.type = 'sawtooth';
          o.frequency.setValueAtTime(f * 0.96, 0);
          o.frequency.exponentialRampToValueAtTime(f * (1 + detune), 0.032);
          const g = ctx.createGain();
          g.gain.value = idx === 0 ? 0.16 : 0.13;
          const pan = ctx.createStereoPanner();
          pan.pan.value = (idx % 2 === 0 ? -1 : 1) * 0.28;
          o.connect(g);
          g.connect(pan);
          pan.connect(lp);
          o.start(0);
          o.stop(duration);
        }
      });
      break;
    }

    case 'power-up': {
      // Rapid ascending arcade arpeggio (C5 -> C7)
      const arp = [523.25, 659.25, 783.99, 987.77, 1046.5, 1318.51, 1567.98, 2093.0];
      const step = 0.064;
      arp.forEach((freq, i) => {
        const st = i * step;
        const isLast = i === arp.length - 1;
        const noteDur = isLast ? Math.max(0.22, duration - st) : step * 1.45;

        const sq = ctx.createOscillator();
        sq.type = 'square';
        sq.frequency.value = freq;
        const tri = ctx.createOscillator();
        tri.type = 'triangle';
        tri.frequency.value = freq * 2;

        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 4800;

        const g = ctx.createGain();
        g.gain.setValueAtTime(0.001, st);
        g.gain.linearRampToValueAtTime(isLast ? 0.42 : 0.36, st + 0.006);
        g.gain.exponentialRampToValueAtTime(0.001, Math.min(duration, st + noteDur));

        const g2 = ctx.createGain();
        g2.gain.value = 0.25;

        sq.connect(lp);
        tri.connect(g2);
        g2.connect(lp);
        lp.connect(g);
        g.connect(master);

        sq.start(st);
        tri.start(st);
        sq.stop(Math.min(duration, st + noteDur + 0.01));
        tri.stop(Math.min(duration, st + noteDur + 0.01));
      });
      break;
    }

    /* ----------------------- Nature & Soundscapes ------------------------ */

    case 'ocean-waves': {
      // Slow rolling surf pink noise + deep warm ocean undertow
      const surf = ctx.createBufferSource();
      surf.buffer = createPinkNoiseBuffer(ctx, duration, 601);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.Q.value = 1.2;
      lp.frequency.setValueAtTime(280, 0);
      lp.frequency.exponentialRampToValueAtTime(1480, 1.35);
      lp.frequency.exponentialRampToValueAtTime(340, 2.35);
      lp.frequency.exponentialRampToValueAtTime(1220, 3.15);
      lp.frequency.exponentialRampToValueAtTime(240, duration);

      const sg = ctx.createGain();
      sg.gain.setValueAtTime(0.001, 0);
      sg.gain.linearRampToValueAtTime(0.45, 0.5);
      sg.gain.linearRampToValueAtTime(0.78, 1.35);
      sg.gain.linearRampToValueAtTime(0.36, 2.35);
      sg.gain.linearRampToValueAtTime(0.72, 3.15);
      sg.gain.exponentialRampToValueAtTime(0.001, duration);

      const pan = ctx.createStereoPanner();
      pan.pan.setValueAtTime(-0.35, 0);
      pan.pan.linearRampToValueAtTime(0.35, duration * 0.5);
      pan.pan.linearRampToValueAtTime(-0.25, duration);

      surf.connect(lp);
      lp.connect(sg);
      sg.connect(pan);
      pan.connect(master);
      surf.start(0);

      // Deep ocean undertow bed
      const deep = ctx.createBufferSource();
      deep.buffer = createPinkNoiseBuffer(ctx, duration, 602);
      const dlp = ctx.createBiquadFilter();
      dlp.type = 'lowpass';
      dlp.frequency.value = 150;
      const dg = ctx.createGain();
      dg.gain.setValueAtTime(0.001, 0);
      dg.gain.linearRampToValueAtTime(0.42, 0.6);
      dg.gain.setValueAtTime(0.38, duration - 0.7);
      dg.gain.exponentialRampToValueAtTime(0.001, duration);
      deep.connect(dlp);
      dlp.connect(dg);
      dg.connect(master);
      deep.start(0);
      break;
    }

    case 'rain-thunder': {
      // Steady gentle stereo rain patter + distant rolling low thunder rumble
      const rain = ctx.createBufferSource();
      rain.buffer = createPinkNoiseBuffer(ctx, duration, 610);
      const rhp = ctx.createBiquadFilter();
      rhp.type = 'highpass';
      rhp.frequency.value = 1400;
      const rlp = ctx.createBiquadFilter();
      rlp.type = 'lowpass';
      rlp.frequency.value = 7800;
      const rg = ctx.createGain();
      rg.gain.setValueAtTime(0.001, 0);
      rg.gain.linearRampToValueAtTime(0.34, 0.35);
      rg.gain.setValueAtTime(0.32, duration - 0.5);
      rg.gain.exponentialRampToValueAtTime(0.001, duration);
      rain.connect(rhp);
      rhp.connect(rlp);
      rlp.connect(rg);
      rg.connect(master);
      rain.start(0);

      // Distant rolling thunder rumble
      const thunder = ctx.createBufferSource();
      thunder.buffer = createPinkNoiseBuffer(ctx, duration, 611);
      const tlp = ctx.createBiquadFilter();
      tlp.type = 'lowpass';
      tlp.frequency.setValueAtTime(165, 0.8);
      tlp.frequency.exponentialRampToValueAtTime(75, duration);
      tlp.Q.value = 1.4;
      const tg = ctx.createGain();
      tg.gain.setValueAtTime(0.001, 0);
      tg.gain.setValueAtTime(0.001, 0.78);
      tg.gain.linearRampToValueAtTime(0.88, 1.15);
      tg.gain.linearRampToValueAtTime(0.45, 1.55);
      tg.gain.linearRampToValueAtTime(0.72, 1.92);
      tg.gain.exponentialRampToValueAtTime(0.001, 3.85);
      thunder.connect(tlp);
      tlp.connect(tg);
      tg.connect(master);
      thunder.start(0);
      break;
    }

    case 'forest-birds': {
      // Soft woodland breeze + 6 delicate high FM bird chirps & warbles
      const breeze = ctx.createBufferSource();
      breeze.buffer = createPinkNoiseBuffer(ctx, duration, 620);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 650;
      bp.Q.value = 0.9;
      const bg = ctx.createGain();
      bg.gain.setValueAtTime(0.001, 0);
      bg.gain.linearRampToValueAtTime(0.2, 0.45);
      bg.gain.setValueAtTime(0.18, duration - 0.55);
      bg.gain.exponentialRampToValueAtTime(0.001, duration);
      breeze.connect(bp);
      bp.connect(bg);
      bg.connect(master);
      breeze.start(0);

      const chirps = [
        { t: 0.22, f0: 2900, f1: 4250, f2: 3300, dur: 0.24, pan: -0.55 },
        { t: 0.56, f0: 3400, f1: 4650, f2: 3900, dur: 0.19, pan: -0.45 },
        { t: 1.28, f0: 2600, f1: 3700, f2: 2850, dur: 0.28, pan: 0.5 },
        { t: 1.72, f0: 3100, f1: 4500, f2: 3450, dur: 0.22, pan: 0.42 },
        { t: 2.38, f0: 3300, f1: 4800, f2: 3600, dur: 0.24, pan: -0.3 },
        { t: 2.86, f0: 2800, f1: 4100, f2: 3150, dur: 0.26, pan: 0.25 },
      ];
      for (const ch of chirps) {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(ch.f0, ch.t);
        osc.frequency.exponentialRampToValueAtTime(ch.f1, ch.t + ch.dur * 0.45);
        osc.frequency.exponentialRampToValueAtTime(ch.f2, ch.t + ch.dur);

        const fm = ctx.createOscillator();
        fm.frequency.value = 38;
        const fmg = ctx.createGain();
        fmg.gain.value = 140;
        fm.connect(fmg);
        fmg.connect(osc.frequency);

        const g = ctx.createGain();
        g.gain.setValueAtTime(0.001, ch.t);
        g.gain.linearRampToValueAtTime(0.45, ch.t + 0.025);
        g.gain.exponentialRampToValueAtTime(0.001, ch.t + ch.dur);

        const pan = ctx.createStereoPanner();
        pan.pan.value = ch.pan;

        osc.connect(g);
        g.connect(pan);
        pan.connect(master);
        osc.start(ch.t);
        fm.start(ch.t);
        osc.stop(ch.t + ch.dur + 0.01);
        fm.stop(ch.t + ch.dur + 0.01);
      }
      break;
    }

    case 'campfire-crackle': {
      // Warm low hearth rumble + stochastic ember pops & wood crackles
      const fire = ctx.createBufferSource();
      fire.buffer = createPinkNoiseBuffer(ctx, duration, 630);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 210;
      const fg = ctx.createGain();
      fg.gain.setValueAtTime(0.001, 0);
      fg.gain.linearRampToValueAtTime(0.46, 0.35);
      fg.gain.setValueAtTime(0.44, duration - 0.45);
      fg.gain.exponentialRampToValueAtTime(0.001, duration);
      fire.connect(lp);
      lp.connect(fg);
      fg.connect(master);
      fire.start(0);

      const rand = mulberry32(631);
      const popCount = 30;
      for (let i = 0; i < popCount; i++) {
        const t = 0.06 + rand() * (duration - 0.16);
        const popDur = 0.008 + rand() * 0.018;
        const n = ctx.createBufferSource();
        n.buffer = createNoiseBuffer(ctx, popDur + 0.006, 640 + i * 19);
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = 2100 + rand() * 4400;
        bp.Q.value = 1.8 + rand() * 2.5;

        const amp = 0.25 + Math.pow(rand(), 1.5) * 0.72;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.001, t);
        g.gain.linearRampToValueAtTime(amp, t + 0.0015);
        g.gain.exponentialRampToValueAtTime(0.001, t + popDur);

        const pan = ctx.createStereoPanner();
        pan.pan.value = rand() * 1.1 - 0.55;

        n.connect(bp);
        bp.connect(g);
        g.connect(pan);
        pan.connect(master);
        n.start(t);
      }
      break;
    }

    case 'night-crickets': {
      // Rhythmic nocturnal cricket chirping across stereo field + soft night air
      const air = ctx.createBufferSource();
      air.buffer = createPinkNoiseBuffer(ctx, duration, 650);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 420;
      const ag = ctx.createGain();
      ag.gain.setValueAtTime(0.001, 0);
      ag.gain.linearRampToValueAtTime(0.09, 0.4);
      ag.gain.setValueAtTime(0.08, duration - 0.45);
      ag.gain.exponentialRampToValueAtTime(0.001, duration);
      air.connect(lp);
      lp.connect(ag);
      ag.connect(master);
      air.start(0);

      const crickets = [
        { freq: 4160, period: 0.72, startOffset: 0.08, pan: -0.48, amp: 0.36 },
        { freq: 4410, period: 0.86, startOffset: 0.36, pan: 0.52, amp: 0.30 },
      ];
      for (const cr of crickets) {
        for (let t = cr.startOffset; t < duration - 0.28; t += cr.period) {
          // 4 rapid rhythmic syllables per cricket chirp
          for (let s = 0; s < 4; s++) {
            const st = t + s * 0.046;
            const osc = ctx.createOscillator();
            osc.type = 'sine';
            osc.frequency.value = cr.freq + (s % 2 === 0 ? 0 : 45);
            const g = ctx.createGain();
            g.gain.setValueAtTime(0.001, st);
            g.gain.linearRampToValueAtTime(cr.amp, st + 0.006);
            g.gain.exponentialRampToValueAtTime(0.001, st + 0.036);
            const pan = ctx.createStereoPanner();
            pan.pan.value = cr.pan;
            osc.connect(g);
            g.connect(pan);
            pan.connect(master);
            osc.start(st);
            osc.stop(st + 0.042);
          }
        }
      }
      break;
    }

    case 'space-ambience': {
      // Deep cosmic harmonic pad (C lydian lush slow-evolving stereo chord)
      const padFreqs = [65.41, 98.0, 146.83, 196.0, 246.94, 369.99];
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(340, 0);
      lp.frequency.exponentialRampToValueAtTime(1450, duration * 0.52);
      lp.frequency.exponentialRampToValueAtTime(420, duration);
      lp.Q.value = 1.8;

      const padGain = ctx.createGain();
      padGain.gain.setValueAtTime(0.001, 0);
      padGain.gain.linearRampToValueAtTime(0.68, 0.95);
      padGain.gain.setValueAtTime(0.64, duration - 1.1);
      padGain.gain.exponentialRampToValueAtTime(0.001, duration);

      lp.connect(padGain);
      padGain.connect(master);

      padFreqs.forEach((f, idx) => {
        const o1 = ctx.createOscillator();
        const o2 = ctx.createOscillator();
        o1.type = idx < 2 ? 'sine' : 'triangle';
        o2.type = 'sine';
        o1.frequency.value = f;
        o2.frequency.value = f * 1.0045;

        const g = ctx.createGain();
        g.gain.value = idx < 2 ? 0.22 : 0.13;
        const pan = ctx.createStereoPanner();
        pan.pan.value = ((idx / (padFreqs.length - 1)) * 2 - 1) * 0.65;

        o1.connect(g);
        o2.connect(g);
        g.connect(pan);
        pan.connect(lp);
        o1.start(0);
        o2.start(0);
        o1.stop(duration);
        o2.stop(duration);
      });

      // Subtle airy cosmic stardust shimmer
      const dust = ctx.createBufferSource();
      dust.buffer = createPinkNoiseBuffer(ctx, duration, 660);
      const dbp = ctx.createBiquadFilter();
      dbp.type = 'bandpass';
      dbp.frequency.setValueAtTime(1200, 0);
      dbp.frequency.exponentialRampToValueAtTime(2800, duration * 0.6);
      dbp.frequency.exponentialRampToValueAtTime(1100, duration);
      dbp.Q.value = 3.5;
      const dg = ctx.createGain();
      dg.gain.setValueAtTime(0.001, 0);
      dg.gain.linearRampToValueAtTime(0.14, 1.1);
      dg.gain.exponentialRampToValueAtTime(0.001, duration);
      dust.connect(dbp);
      dbp.connect(dg);
      dg.connect(master);
      dust.start(0);
      break;
    }
  }

  const rendered = await ctx.startRendering();
  return polishSfxBuffer(rendered, 0.9);
}

/**
 * Renders any of the 46 built-in SFX & soundscapes into a cached playable WAV Object URL + waveform.
 */
export async function renderSfxToBlobUrl(sfxId: string): Promise<SfxRenderResult> {
  const id = normalizeSfxId(sfxId);
  const cached = sfxCache.get(id);
  if (cached) return cached;

  const buffer = await renderSfxBuffer(id);
  const blob = audioBufferToWavBlob(buffer);
  const url = URL.createObjectURL(blob);
  const waveform = extractWaveformFromBuffer(buffer, 64);

  const result: SfxRenderResult = {
    sfxId: id,
    url,
    blob,
    duration: Number(buffer.duration.toFixed(3)),
    waveform,
  };
  sfxCache.set(id, result);
  return result;
}

/**
 * Auditions an SFX immediately in 1 click through the Web Audio master bus.
 */
let previewSource: AudioBufferSourceNode | undefined;
let previewRequest = 0;

export async function playSfx(sfxId: string, volume = 0.85): Promise<void> {
  const request = ++previewRequest;
  previewSource?.stop();
  previewSource = undefined;
  const ctx = audioEngine.getContext();
  if (!ctx) return;
  await audioEngine.resume();

  const buffer = await renderSfxBuffer(sfxId);
  if (request !== previewRequest) return;
  const src = ctx.createBufferSource();
  src.buffer = buffer;

  const gain = ctx.createGain();
  gain.gain.value = clamp(volume, 0, 2);

  src.connect(gain);
  gain.connect(ctx.destination);
  previewSource = src;
  src.onended = () => {
    src.disconnect();
    gain.disconnect();
    if (previewSource === src) previewSource = undefined;
  };
  src.start(0);
}

/* -------------------------------------------------------------------------- */
/* Live Voiceover Recorder (USB / XLR interfaces, Studio Mics, Headsets)      */
/* -------------------------------------------------------------------------- */

function pickBestRecordingMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return 'audio/webm';
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4;codecs=mp4a.40.2',
    'audio/mp4',
    'audio/ogg;codecs=opus',
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return '';
}

export class VoiceoverRecorder {
  private stream: MediaStream | null = null;
  private recorder: MediaRecorder | null = null;
  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private chunks: Blob[] = [];
  private rafId: number | null = null;
  private startedAt = 0;
  private pausedAt = 0;
  private pausedAccumMs = 0;
  private mimeType = 'audio/webm';
  private recording = false;
  private paused = false;
  private smoothedLevel = 0;

  /**
   * Enumerates all audio input devices (USB/XLR audio interfaces, studio mics, headsets).
   */
  async listAudioInputs(requestLabels = false): Promise<AudioInputDevice[]> {
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      !navigator.mediaDevices.enumerateDevices
    ) {
      return [];
    }

    if (requestLabels && navigator.mediaDevices.getUserMedia) {
      try {
        const temp = await navigator.mediaDevices.getUserMedia({ audio: true });
        temp.getTracks().forEach((t) => t.stop());
      } catch {
        // Proceed to list available devices even if labels stay generic
      }
    }

    const devices = await navigator.mediaDevices.enumerateDevices();
    const audioInputs = devices.filter((d) => d.kind === 'audioinput');
    const externalRe =
      /(usb|xlr|scarlett|focusrite|behringer|steinberg|rode|shure|blue|yeti|audient|presonus|motu|interface|condenser|studio|headset|bluetooth|airpods)/i;

    return audioInputs.map((d, idx) => {
      const label = d.label || `Microphone ${idx + 1}`;
      return {
        deviceId: d.deviceId,
        label,
        groupId: d.groupId,
        isDefault: d.deviceId === 'default' || idx === 0,
        isExternal: externalRe.test(label),
      };
    });
  }

  isRecording(): boolean {
    return this.recording;
  }

  isPaused(): boolean {
    return this.paused;
  }

  getElapsedSeconds(): number {
    if (!this.recording || this.startedAt <= 0) return 0;
    const refNow = this.paused && this.pausedAt > 0 ? this.pausedAt : performance.now();
    return Math.max(0, (refNow - this.startedAt - this.pausedAccumMs) / 1000);
  }

  pause(): boolean {
    if (!this.recording || this.paused || !this.recorder) return false;
    try {
      if (this.recorder.state === 'recording' && typeof this.recorder.pause === 'function') {
        this.recorder.pause();
      } else if (this.stream) {
        this.stream.getAudioTracks().forEach((tr) => {
          tr.enabled = false;
        });
      }
      this.paused = true;
      this.pausedAt = performance.now();
      return true;
    } catch {
      return false;
    }
  }

  resume(): boolean {
    if (!this.recording || !this.paused || !this.recorder) return false;
    try {
      if (this.recorder.state === 'paused' && typeof this.recorder.resume === 'function') {
        this.recorder.resume();
      } else if (this.stream) {
        this.stream.getAudioTracks().forEach((tr) => {
          tr.enabled = true;
        });
      }
      if (this.pausedAt > 0) {
        this.pausedAccumMs += performance.now() - this.pausedAt;
      }
      this.paused = false;
      this.pausedAt = 0;
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Opens the chosen audio input device, monitors live VU level (0..1 & dB),
   * and starts capturing voiceover audio.
   */
  async start(
    deviceId?: string,
    onLevel?: (level: number, db: number) => void
  ): Promise<void> {
    if (this.recording) {
      await this.cancel();
    }
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia
    ) {
      throw new Error('Microphone capture is not supported in this browser.');
    }

    const audioConstraints: MediaTrackConstraints = {
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
      channelCount: { ideal: 1 },
      sampleRate: { ideal: 48000 },
    };
    if (deviceId && deviceId !== 'default') {
      audioConstraints.deviceId = { exact: deviceId };
    }

    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: audioConstraints,
      });
    } catch {
      // Fallback if exact deviceId or raw constraints are rejected by OS driver
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: deviceId && deviceId !== 'default' ? { deviceId } : true,
      });
    }

    // Set up AnalyserNode for smooth real-time VU metering
    const Ctor = getAudioContextCtor();
    if (Ctor) {
      this.audioCtx = new Ctor();
      const source = this.audioCtx.createMediaStreamSource(this.stream);
      this.analyser = this.audioCtx.createAnalyser();
      this.analyser.fftSize = 512;
      this.analyser.smoothingTimeConstant = 0.72;
      source.connect(this.analyser);

      const timeData = new Float32Array(this.analyser.fftSize);
      this.smoothedLevel = 0;

      const tickMeter = () => {
        if (!this.recording || !this.analyser) return;
        if (this.paused) {
          this.smoothedLevel *= 0.8;
          onLevel?.(Number(this.smoothedLevel.toFixed(3)), -60);
          this.rafId = requestAnimationFrame(tickMeter);
          return;
        }
        this.analyser.getFloatTimeDomainData(timeData);
        let sumSq = 0;
        let peak = 0;
        for (let i = 0; i < timeData.length; i++) {
          const s = timeData[i];
          sumSq += s * s;
          const a = Math.abs(s);
          if (a > peak) peak = a;
        }
        const rms = Math.sqrt(sumSq / timeData.length);
        const signal = Math.max(rms * 1.4, peak * 0.75);
        const db = signal > 0.0001 ? clamp(20 * Math.log10(signal), -60, 0) : -60;
        const norm = clamp((db + 60) / 60, 0, 1);
        this.smoothedLevel = this.smoothedLevel * 0.65 + norm * 0.35;
        onLevel?.(Number(this.smoothedLevel.toFixed(3)), Number(db.toFixed(1)));
        this.rafId = requestAnimationFrame(tickMeter);
      };
      this.recording = true;
      this.paused = false;
      this.pausedAt = 0;
      this.pausedAccumMs = 0;
      this.rafId = requestAnimationFrame(tickMeter);
    } else {
      this.recording = true;
      this.paused = false;
      this.pausedAt = 0;
      this.pausedAccumMs = 0;
    }

    this.mimeType = pickBestRecordingMimeType();
    this.chunks = [];
    this.recorder = this.mimeType
      ? new MediaRecorder(this.stream, {
          mimeType: this.mimeType,
          audioBitsPerSecond: 192000,
        })
      : new MediaRecorder(this.stream);

    this.recorder.ondataavailable = (ev: BlobEvent) => {
      if (ev.data && ev.data.size > 0) {
        this.chunks.push(ev.data);
      }
    };

    this.startedAt = performance.now();
    this.recorder.start(100);
  }

  /**
   * Stops live recording and returns the playable Blob, URL, accurate duration,
   * and extracted waveform bars ready to drop onto the VO track.
   */
  async stop(): Promise<VoiceoverRecordingResult> {
    if (!this.recorder || !this.recording) {
      throw new Error('Voiceover recorder is not active.');
    }

    const recorder = this.recorder;
    const elapsedSec = Math.max(0.1, this.getElapsedSeconds());

    const blob = await new Promise<Blob>((resolve, reject) => {
      recorder.onstop = () => {
        const finalType =
          this.mimeType || recorder.mimeType || 'audio/webm';
        resolve(new Blob(this.chunks, { type: finalType }));
      };
      recorder.onerror = () => {
        reject(new Error('Voiceover recording failed during stop.'));
      };
      if (recorder.state !== 'inactive') {
        recorder.stop();
      } else {
        resolve(new Blob(this.chunks, { type: this.mimeType || 'audio/webm' }));
      }
    });

    await this.cleanup();

    const url = URL.createObjectURL(blob);
    let duration = elapsedSec;
    let waveform: number[] = [];

    const Ctor = getAudioContextCtor();
    if (Ctor) {
      const decodeCtx = new Ctor();
      try {
        const ab = await blob.arrayBuffer();
        const decoded = await decodeCtx.decodeAudioData(ab);
        if (Number.isFinite(decoded.duration) && decoded.duration > 0.05) {
          duration = decoded.duration;
        }
        waveform = extractWaveformFromBuffer(decoded, 96);
      } catch {
        waveform = await extractWaveformFromBlob(blob, 96);
      } finally {
        await decodeCtx.close().catch(() => {});
      }
    } else {
      waveform = Array.from({ length: 96 }, () => 0.25);
    }

    return {
      blob,
      url,
      duration: Number(duration.toFixed(3)),
      waveform,
      mimeType: blob.type || this.mimeType || 'audio/webm',
    };
  }

  async cancel(): Promise<void> {
    if (this.recorder && this.recorder.state !== 'inactive') {
      try {
        this.recorder.stop();
      } catch {
        // ignore
      }
    }
    await this.cleanup();
  }

  private async cleanup(): Promise<void> {
    this.recording = false;
    this.paused = false;
    this.pausedAt = 0;
    this.pausedAccumMs = 0;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.stream) {
      this.stream.getTracks().forEach((track) => track.stop());
      this.stream = null;
    }
    if (this.audioCtx) {
      await this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
    this.analyser = null;
    this.recorder = null;
    this.chunks = [];
  }
}
