import type { AudioDspConfig, TimelineClip } from '../types/editor';

export const EQ_FREQUENCIES = [60, 230, 910, 3600, 14000] as const;

export const SFX_IDS = [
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
] as const;

export type SfxId = (typeof SFX_IDS)[number];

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
  const count = Math.max(8, Math.floor(samples));
  const channels = buffer.numberOfChannels;
  if (channels === 0 || buffer.length === 0) {
    return Array.from({ length: count }, () => 0.12);
  }

  const length = buffer.length;
  const blockSize = Math.max(1, Math.floor(length / count));
  const rawPeaks = new Float32Array(count);
  let maxPeak = 0;

  for (let ch = 0; ch < channels; ch++) {
    const data = buffer.getChannelData(ch);
    for (let i = 0; i < count; i++) {
      const start = i * blockSize;
      const end = Math.min(length, start + blockSize);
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
    bars.push(Number(clamp(value, 0.05, 1.0).toFixed(3)));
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
    return Array.from({ length: samples }, () => 0.2);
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
    return Array.from({ length: samples }, (_, i) =>
      Number((0.12 + Math.abs(Math.sin(i * 0.37)) * 0.48).toFixed(3))
    );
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

  /**
   * Updates all real-time DSP parameters for an attached clip without audio clicks.
   */
  updateClipDsp(
    clipId: string,
    dsp: AudioDspConfig,
    trackVolume = 1,
    isMuted = false,
    envelopeMultiplier = 1,
    duckMultiplier = 1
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

    // Dynamics Compressor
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

    // Volume + LUFS normalization lift + Auto-ducking + Fade envelope
    const lufsLift = dsp.normalizeLufs ? 1.18 : 1.0;
    const effectiveMuted = isMuted || dsp.muted;
    const finalGain = effectiveMuted
      ? 0
      : clamp(dsp.volume ?? 1, 0, 2) *
        clamp(trackVolume, 0, 2) *
        clamp(envelopeMultiplier, 0, 1) *
        clamp(duckMultiplier, 0.15, 1) *
        lufsLift;

    chain.outputGain.gain.setTargetAtTime(finalGain, now, 0.012);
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
/* Procedural Offline SFX Synthesizer (16 built-in studio sound effects)      */
/* -------------------------------------------------------------------------- */

const SFX_DURATIONS: Record<SfxId, number> = {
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

function normalizeSfxId(raw: string): SfxId {
  return (SFX_IDS as readonly string[]).includes(raw) ? (raw as SfxId) : 'pop';
}

export function getSfxDuration(sfxId: string): number {
  return SFX_DURATIONS[normalizeSfxId(sfxId)];
}

/**
 * Synthesizes a stereo AudioBuffer for any of the 16 procedural SFX IDs
 * using OfflineAudioContext.
 */
export async function renderSfxBuffer(sfxId: string): Promise<AudioBuffer> {
  const id = normalizeSfxId(sfxId);
  const duration = SFX_DURATIONS[id];
  const sampleRate = 44100;
  const OfflineCtor = getOfflineAudioContextCtor();
  if (!OfflineCtor) {
    throw new Error('OfflineAudioContext is not supported in this environment.');
  }

  const ctx = new OfflineCtor(2, Math.ceil(sampleRate * duration), sampleRate);
  const master = ctx.createGain();
  master.gain.value = 0.9;
  master.connect(ctx.destination);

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
  }

  return ctx.startRendering();
}

/**
 * Renders any of the 16 built-in SFX into a cached playable WAV Object URL + waveform.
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
export async function playSfx(sfxId: string, volume = 0.85): Promise<void> {
  const ctx = audioEngine.getContext();
  if (!ctx) return;
  await audioEngine.resume();

  const buffer = await renderSfxBuffer(sfxId);
  const src = ctx.createBufferSource();
  src.buffer = buffer;

  const gain = ctx.createGain();
  gain.gain.value = clamp(volume, 0, 2);

  src.connect(gain);
  gain.connect(ctx.destination);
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
  private mimeType = 'audio/webm';
  private recording = false;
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
      this.rafId = requestAnimationFrame(tickMeter);
    } else {
      this.recording = true;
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
    const elapsedSec = Math.max(0.1, (performance.now() - this.startedAt) / 1000);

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
