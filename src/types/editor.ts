import type { PremiumVfxType } from '../lib/vfxPremium';
export type Lang = 'pt' | 'en' | 'es';

export type ThemeId =
  | 'midnight-studio'
  | 'obsidian-pro'
  | 'emerald-gcp'
  | 'imovie-clean'
  | 'dracula-cinema'
  | 'nordic-frost'
  | 'catppuccin-mocha'
  | 'solar-paper'
  | 'system';

export type WorkspaceMode = 'simple' | 'pro';

export type AspectRatioId = '16:9' | '9:16' | '1:1' | '4:5' | '21:9';

export type TrackKind = 'video' | 'overlay' | 'subtitle' | 'audio' | 'voiceover';

export type ClipKind =
  | 'video'
  | 'image'
  | 'audio'
  | 'voiceover'
  | 'sfx'
  | 'text'
  | 'subtitle'
  | 'sticker'
  | 'icon'
  | 'shape'
  | 'drawing'
  /** Adjustment layer: applies its VFX to everything composited below it. */
  | 'effect';

export type BlendMode =
  | 'source-over'
  | 'screen'
  | 'multiply'
  | 'overlay'
  | 'lighten'
  | 'darken'
  | 'soft-light';

export type MaskShape =
  | 'none'
  | 'circle'
  | 'oval'
  | 'rounded'
  | 'star'
  | 'heart'
  | 'split-h'
  | 'split-v'
  | 'diagonal'
  | 'filmstrip'
  | 'focus-spotlight'
  | 'focus-pill'
  | 'focus-frame'
  | 'focus-loupe';

export type MaskEasing = 'linear' | 'ease-in-out' | 'ease-out' | 'spring';

export interface MaskKeyframe {
  id: string;
  time: number; // seconds relative to clip start
  x: number;
  y: number;
  scale: number;
  rotation: number;
  feather: number;
  easing: MaskEasing;
}

export type TransitionType =
  | 'none'
  | 'cross-dissolve'
  | 'dip-black'
  | 'dip-white'
  | 'slide-left'
  | 'slide-right'
  | 'slide-up'
  | 'slide-down'
  | 'wipe-left'
  | 'wipe-right'
  | 'wipe-up'
  | 'wipe-down'
  | 'zoom-in'
  | 'zoom-out'
  | 'whip-pan'
  | 'spin'
  | 'iris-circle'
  | 'glitch-cut'
  | 'flash'
  | 'blur-dissolve'
  | 'film-burn'
  | 'diamond'
  | 'star-iris'
  | 'heart-iris'
  | 'clock-wipe'
  | 'barn-door-h'
  | 'barn-door-v'
  | 'blinds'
  | 'checkerboard'
  | 'diagonal-wipe'
  | 'zoom-blur'
  | 'spin-zoom'
  | 'bounce-in'
  | 'light-leak'
  | 'lightning-flash'
  | 'shake-cut'
  | 'bubbles-reveal';

export type VfxType =
  | 'none'
  | 'glitch-rgb'
  | 'vhs-retro'
  | 'film-grain'
  | 'chromatic'
  | 'camera-shake'
  | 'ken-burns'
  | 'vignette-pulse'
  | 'cinema-flicker'
  | 'pixelate'
  | 'mirror-split'
  | 'kaleidoscope'
  | 'spotlight'
  | 'neon-glow'
  | 'snow'
  | 'rain'
  | 'bokeh'
  | 'halftone'
  | PremiumVfxType;

export type TextAnimationType =
  | 'none'
  | 'fade'
  | 'pop'
  | 'slide-up'
  | 'slide-down'
  | 'slide-left'
  | 'slide-right'
  | 'bounce'
  | 'typewriter'
  | 'glitch'
  | 'zoom'
  | 'spin'
  | 'karaoke'
  | 'chalk-write'
  | 'brush-write'
  | 'handwrite'
  | 'marker-write';

export type KeycapTheme = 'dark-mech' | 'apple-light' | 'glass' | 'neon-cyber';

export type AnimatedButtonStyle =
  | 'primary-3d'
  | 'pill-glow'
  | 'neon-cyber'
  | 'glass-frost'
  | 'youtube-sub'
  | 'like-btn'
  | 'dislike-btn'
  | 'bell-notify'
  | 'sub-like-bell'
  | 'gradient-cta'
  | 'outline-pulse'
  | 'play-cta';

export type VideoFrameStyle =
  | 'news-breaking'
  | 'news-interview'
  | 'cinema-letterbox'
  | 'sports-scoreboard'
  | 'gaming-webcam'
  | 'social-reels'
  | 'social-instagram'
  | 'social-youtube'
  | 'social-live'
  | 'party-neon'
  | 'wedding-gold'
  | 'birthday-confetti'
  | 'edu-chalkboard'
  | 'edu-whiteboard'
  | 'corporate-webinar'
  | 'camera-viewfinder'
  | 'polaroid-vintage'
  | 'pip-floating';

export type ShapeKind =
  | 'arrow'
  | 'curved-arrow'
  | 'rect'
  | 'rounded-box'
  | 'circle'
  | 'star'
  | 'speech-bubble'
  | 'highlight-frame'
  | 'blur-censor'
  | 'progress-bar'
  | 'mouse-pointer'
  | 'mouse-hand'
  | 'mouse-click-left'
  | 'mouse-click-right'
  | 'mouse-double-click'
  | 'button-click'
  | 'keycap-combo'
  | 'video-frame';

export interface ColorGrade {
  presetId: string;
  exposure: number;    // -100..100
  contrast: number;    // -100..100
  saturation: number;  // -100..100
  temperature: number; // -100..100
  tint: number;        // -100..100
  highlights: number;  // -100..100
  shadows: number;     // -100..100
  vibrance: number;    // -100..100
  vignette: number;    // 0..100
  sharpen: number;     // 0..100
  hue: number;         // -180..180
  grain: number;       // 0..100
}

export interface MaskConfig {
  shape: MaskShape;
  x: number;       // 0..100%
  y: number;       // 0..100%
  scale: number;   // 10..200%
  rotation: number;// -180..180
  feather: number; // 0..100
  invert: boolean;
  autoKeyframe?: boolean;
  keyframes?: MaskKeyframe[];
  motion?: MotionConfig;
  dimOutside?: number; // 0..100% darkness outside focus masks
  ringColor?: string;
  ringWidth?: number;  // 0..12 px
}

export interface TransformConfig {
  x: number;       // -100..100 (% offset from center)
  y: number;       // -100..100
  scale: number;   // 0.05..4
  rotation: number;// -360..360
  opacity: number; // 0..1
  flipH: boolean;
  flipV: boolean;
  blendMode: BlendMode;
}

export interface TransformKeyframe {
  time: number;
  values: Pick<TransformConfig, 'x' | 'y' | 'scale' | 'rotation' | 'opacity'>;
  easing: MaskEasing;
}

/** Chroma key / color-select background removal (see src/lib/chromaKey.ts). */
export interface KeyConfig {
  enabled: boolean;
  /** chroma: green/blue screen · color: any picked color · luma-dark / luma-light: remove dark or light areas */
  mode: 'chroma' | 'color' | 'luma-dark' | 'luma-light';
  color: string;
  similarity: number; // 0..100
  smoothness: number; // 0..100
  spill: number; // 0..100
  /** What replaces the removed area. */
  bgMode: 'transparent' | 'color' | 'blur';
  bgColor: string;
  invert?: boolean;
}

/** Animation bank selection (see src/lib/motion.ts). 'none' disables a slot. */
export interface MotionConfig {
  in: string;
  out: string;
  loop: string;
  path: string;
  inDuration: number; // seconds
  outDuration: number; // seconds
  loopSpeed: number; // cycles per second
  amount: number; // 0..2 strength multiplier
}

export interface AudioDspConfig {
  volume: number;         // 0..2
  muted: boolean;
  fadeIn: number;         // seconds
  fadeOut: number;        // seconds
  pan: number;            // -1..1
  pitch: number;          // -12..12 semitones
  noiseReduction: number; // 0..100
  noiseThreshold: number; // -60..-10 dB
  voiceIsolation: boolean;
  highPassHz: number;     // 0..400
  lowPassHz: number;      // 1000..20000
  eqPreset: string;
  eqBands: [number, number, number, number, number]; // 60, 230, 910, 3600, 14000 Hz (-12..+12 dB)
  reverbPreset: 'none' | 'room' | 'studio' | 'hall' | 'plate' | 'cathedral';
  reverbMix: number;      // 0..100
  reverbDecay: number;    // 0.2..5.0s
  compressor: boolean;
  compressorThreshold: number; // -40..0 dB
  compressorRatio: number;     // 1..12
  echoMix: number;        // 0..100
  echoDelayMs: number;    // 60..600
  autoDucking: boolean;
  normalizeLufs: boolean;
}

export interface TextStyleConfig {
  text: string;
  templateId: string;
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  color: string;
  strokeColor: string;
  strokeWidth: number;
  bgColor: string;
  bgOpacity: number;
  bgRadius: number;
  shadowBlur: number;
  shadowColor: string;
  align: 'left' | 'center' | 'right';
  letterSpacing: number;
  lineHeight: number;
  animationIn: TextAnimationType;
  animationOut: TextAnimationType;
  highlightColor?: string;
  /** Font effect (neon, gold, 3D, chalk, brush…). See src/lib/textEffects.ts. */
  effect?: TextEffectType;
  /** Secondary color used by the font effect (glow, extrude, outline). */
  effectColor?: string;
  /** Speed multiplier for handwriting / chalk / brush / typewriter reveal (0.25..4.0, default 1.0). */
  writeSpeed?: number;
  /** Whether to draw the animated chalk / brush / pen tip while writing. */
  showPen?: boolean;
}

export type TextEffectType =
  | 'none'
  | 'neon'
  | 'gold'
  | 'chrome'
  | 'fire'
  | 'ice'
  | 'gradient'
  | 'rainbow'
  | 'shine'
  | 'extrude-3d'
  | 'long-shadow'
  | 'outline'
  | 'double-outline'
  | 'comic'
  | 'glitch'
  | 'retro-80s'
  | 'hologram'
  | 'emboss'
  | 'chalk'
  | 'brush'
  | 'handwritten'
  | 'marker';

export interface IconStyleConfig {
  iconName: string;
  strokeColor: string;
  fillColor: string;
  strokeWidth: number;
  bgColor: string;
  bgShape: 'none' | 'circle' | 'rounded' | 'pill';
  glowColor: string;
  glowBlur: number;
  animation: TextAnimationType;
}

export interface ShapeStyleConfig {
  shape: ShapeKind;
  strokeColor: string;
  fillColor: string;
  strokeWidth: number;
  opacity: number;
  widthPct: number;
  heightPct: number;
  animation: TextAnimationType;
  label?: string;
  sublabel?: string;
  keycapTheme?: KeycapTheme;
  buttonStyle?: AnimatedButtonStyle;
  frameStyle?: VideoFrameStyle;
  textColor?: string;
  accentColor?: string;
  clickRipple?: boolean;
  /** Animate vector shapes progressively as if being drawn on screen. */
  drawReveal?: boolean;
  /** Draw-on-screen speed multiplier (0.25..4.0, default 1.0). */
  drawSpeed?: number;
}

export interface DrawingStroke {
  id: string;
  tool: 'pen' | 'highlighter' | 'neon' | 'eraser';
  color: string;
  width: number;
  points: Array<{ x: number; y: number }>; // normalized 0..1
}

export interface TransitionConfig {
  type: TransitionType;
  duration: number; // 0.15..3.0s
}

export interface VfxConfig {
  type: VfxType;
  intensity: number; // 0..100
  speed: number;     // 0.2..3.0
}

export interface MediaAsset {
  hiddenFromLibrary?: boolean;
  id: string;
  name: string;
  kind: 'video' | 'image' | 'audio';
  src: string;         // objectURL or convertFileSrc URL
  localPath?: string;  // original disk path for FFmpeg export
  proxyPath?: string;  // 720p proxy path for smooth 4K editing
  audioPath?: string;  // audio-only copy played by the native preview engine
  duration: number;
  width: number;
  height: number;
  fps: number;
  hasAudio: boolean;
  thumbnail?: string;
  waveform?: number[];
  sizeBytes?: number;
  codec?: string;
  sfxId?: string;
  /** True when the media file could not be found in this session (relink needed). */
  missing?: boolean;
  /** True when the WebView cannot decode the original and a compatibility proxy is in use. */
  transcoded?: boolean;
}

export interface PanZoomConfig {
  enabled: boolean;
  presetId: string;
  startX: number;     // -50..50
  startY: number;     // -50..50
  startScale: number; // 0.5..3.0
  endX: number;       // -50..50
  endY: number;       // -50..50
  endScale: number;   // 0.5..3.0
  easing: MaskEasing;
}

export interface TimelineClip {
  /** Blurred, enlarged copy of the picture behind it where it does not cover the frame. */
  backdrop?: 'blur';
  id: string;
  trackId: string;
  assetId?: string;
  kind: ClipKind;
  name: string;
  start: number;       // timeline start in seconds
  duration: number;    // visible duration in seconds
  trimStart: number;   // media offset start in seconds
  sourceDuration: number;
  speed: number;       // 0.1..16
  reversed?: boolean;
  frozen?: boolean;
  colorTag?: string;
  transform: TransformConfig;
  autoTransformKeyframe?: boolean;
  transformKeyframes?: TransformKeyframe[];
  panZoom?: PanZoomConfig;
  color: ColorGrade;
  mask: MaskConfig;
  vfx: VfxConfig;
  transitionIn: TransitionConfig;
  transitionOut: TransitionConfig;
  audio: AudioDspConfig;
  /** True after detaching audio to a separate track so the video clip hides its waveform and stays silent. */
  audioDetached?: boolean;
  textStyle?: TextStyleConfig;
  stickerEmoji?: string;
  iconStyle?: IconStyleConfig;
  shapeStyle?: ShapeStyleConfig;
  strokes?: DrawingStroke[];
  sfxId?: string;
  /** Clips sharing a groupId move, delete and duplicate together. */
  groupId?: string;
  /** Animation bank: entrance / exit / loop / movement path. */
  motion?: MotionConfig;
  /** Chroma key / background replacement for video and image clips. */
  key?: KeyConfig;
  /** Effects kept in the project but left out of preview and export for now (see clipEffects.ts). */
  fxHidden?: string[];
}

export interface TimelineTrack {
  id: string;
  name: string;
  kind: TrackKind;
  muted: boolean;
  solo: boolean;
  locked: boolean;
  hidden: boolean;
  volume: number;
  height: number;
}

export interface TimelineMarker {
  id: string;
  time: number;
  label: string;
  color: string;
}

export interface ProjectData {
  id: string;
  name: string;
  version: string;
  updatedAt: number;
  aspectRatio: AspectRatioId;
  /** How full-frame clips adapt when the aspect ratio changes (default: smart). */
  reframe?: 'smart' | 'fill' | 'fit' | 'blur' | 'keep';
  width: number;
  height: number;
  fps: number;
  backgroundColor: string;
  tracks: TimelineTrack[];
  clips: TimelineClip[];
  assets: MediaAsset[];
  markers: TimelineMarker[];
  inPoint: number | null;
  outPoint: number | null;
}

export type ShortcutAction =
  | 'playPause'
  | 'split'
  | 'deleteClip'
  | 'rippleDelete'
  | 'undo'
  | 'redo'
  | 'duplicate'
  | 'stepBack'
  | 'stepForward'
  | 'waveformZoomIn'
  | 'waveformZoomOut'
  | 'zoomIn'
  | 'zoomOut'
  | 'fitTimeline'
  | 'toggleSnap'
  | 'addMarker'
  | 'prevMarker'
  | 'nextMarker'
  | 'toggleMute'
  | 'toggleSolo'
  | 'recordVoiceover'
  | 'openExport'
  | 'openAi'
  | 'saveProject'
  | 'setInPoint'
  | 'setOutPoint'
  | 'toggleDraw'
  | 'selectAll'
  | 'deselectAll'
  | 'selectTrack'
  | 'groupClips'
  | 'ungroupClips';

export type ShortcutMap = Record<ShortcutAction, string>;

export type AiProviderId =
  | 'anthropic'
  | 'openai'
  | 'gemini'
  | 'groq'
  | 'mistral'
  | 'deepseek'
  | 'xai'
  | 'openrouter'
  | 'ollama'
  | 'custom';

export interface AiModelInfo {
  id: string;
  name: string;
  qualityScore: number;
  costScore: number; // higher = cheaper
  costBenefitScore: number;
  tier: 'flagship' | 'balanced' | 'fast' | 'local';
  isBestCostBenefit?: boolean;
  isBestQuality?: boolean;
  supportsVision?: boolean;
  supportsAudio?: boolean;
  verified?: boolean;
}

export interface AiProviderConfig {
  kind: AiProviderId;
  apiKey: string;
  baseUrl: string;
  selectedModel: string;
  autoSelectBest: boolean;
  models: AiModelInfo[];
  lastTestedAt?: number;
  lastStatus?: 'ok' | 'error';
  lastError?: string;
}

export interface HardwareSettings {
  gpuAcceleration: boolean;
  preferredEncoder: string;
  autoProxy4k: boolean;
  proxyResolution: 540 | 720 | 1080;
  ramCacheLimitMb: number;
  previewQuality: 'full' | 'half' | 'quarter';
  realtimeWaveforms: boolean;
  /** Adjusts preview quality, RAM cache and proxies to the detected RAM/GPU automatically. */
  autoTune?: boolean;
  /**
   * Builds a light, seek-friendly editing copy when a video is imported (desktop + FFmpeg),
   * before editing starts. `auto` decides from the machine and the file. Export always reads
   * the original file.
   */
  optimizeOnImport?: 'auto' | 'always' | 'off';
  /**
   * Desktop preview engine. `native`: each video is decoded by FFmpeg in its own native thread
   * and the preview shows exactly the frame of the needle. `webview`: the WebView's <video>.
   */
  previewEngine?: 'native' | 'webview';
  /** Set once the WebView became the default engine (1.13.3): earlier choices are reset once. */
  previewEngineV2?: boolean;
  /**
   * Latência da saída de áudio em milissegundos (placa, PipeWire/Bluetooth). A prévia nativa
   * segue a posição do áudio decodificado, que adianta o som realmente ouvido por esse tempo:
   * a imagem espera esse intervalo para chegar junto com o som. 0 = sem compensação.
   */
  audioLatencyMs?: number;
}

export interface PermissionSettings {
  asked: boolean;
  /** The macOS permission guide was already shown on this computer. */
  macGuide?: boolean;
  mic?: 'granted' | 'denied' | 'prompt';
  camera?: 'granted' | 'denied' | 'prompt';
  media?: 'granted' | 'denied' | 'prompt';
  notify?: 'granted' | 'denied' | 'prompt';
  at?: number;
}

export interface AppSettings {
  lang: Lang;
  langExplicit: boolean;
  theme: ThemeId;
  accentOverride?: string;
  mode: WorkspaceMode;
  shortcuts: ShortcutMap;
  hardware: HardwareSettings;
  ai: AiProviderConfig;
  permissions: PermissionSettings;
  autoCheckUpdates: boolean;
}

export interface ExportPreset {
  id: string;
  name: string;
  category: 'social' | 'messenger' | 'streaming' | 'cinema' | 'web' | 'audio';
  icon: string;
  width: number;
  height: number;
  fps: number;
  format: 'mp4' | 'webm' | 'mov' | 'gif' | 'mp3' | 'wav' | 'flac';
  videoBitrateKbps: number;
  audioBitrateKbps: number;
  targetSizeMb?: number;
  audioOnly?: boolean;
  badge?: string;
  description: string;
}
