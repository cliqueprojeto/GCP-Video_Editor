/**
 * Effects applied to a clip, as a list of layers: what is there, how to remove it, how to hide it
 * for a moment without losing its settings, and how to move a transition between the clip edges.
 *
 * Hidden effects stay in the project (`clip.fxHidden`) and `effectiveClip` strips them where the
 * picture and the sound are made (compositor, export, audio plan), so hiding and showing again
 * gives back exactly the same settings.
 */
import type { Lang } from '../types/editor';
import type { TimelineClip, TransitionConfig } from '../types/editor';
import { hasActiveColorGrade } from './canvasColor';
import { hasMotion } from './motion';
import {
  COLOR_FILTER_PRESETS,
  MASK_PRESETS,
  TRANSITION_PRESETS,
  VFX_PRESETS,
  defaultAudioDsp,
  defaultColorGrade,
  defaultTransition,
} from './presets';

export type EffectKey =
  | 'transitionIn'
  | 'transitionOut'
  | 'vfx'
  | 'color'
  | 'mask'
  | 'key'
  | 'motion'
  | 'panZoom'
  | 'keyframes'
  | 'backdrop'
  | 'audioFx';

export type EffectGroup = 'transition' | 'visual' | 'motion' | 'audio';

export interface AppliedEffect {
  key: EffectKey;
  group: EffectGroup;
  label: string;
  detail: string;
  hidden: boolean;
  /** Hiding is offered where the effect can be left out of preview and export without loss. */
  hideable: boolean;
}

type Names = Record<Lang, string>;
const L = (pt: string, en: string, es: string): Names => ({ pt, en, es });

const LABELS: Record<EffectKey, Names> = {
  transitionIn: L('Transição de entrada', 'Transition in', 'Transición de entrada'),
  transitionOut: L('Transição de saída', 'Transition out', 'Transición de salida'),
  vfx: L('Efeito visual (VFX)', 'Visual effect (VFX)', 'Efecto visual (VFX)'),
  color: L('Cor e filtro', 'Color and filter', 'Color y filtro'),
  mask: L('Máscara', 'Mask', 'Máscara'),
  key: L('Chroma key', 'Chroma key', 'Chroma key'),
  motion: L('Animação', 'Animation', 'Animación'),
  panZoom: L('Pan & zoom', 'Pan & zoom', 'Pan y zoom'),
  keyframes: L('Keyframes', 'Keyframes', 'Keyframes'),
  backdrop: L('Fundo desfocado', 'Blurred backdrop', 'Fondo desenfocado'),
  audioFx: L('Efeitos de áudio', 'Audio effects', 'Efectos de audio'),
};

const GROUPS: Record<EffectKey, EffectGroup> = {
  transitionIn: 'transition',
  transitionOut: 'transition',
  vfx: 'visual',
  color: 'visual',
  mask: 'visual',
  key: 'visual',
  backdrop: 'visual',
  motion: 'motion',
  panZoom: 'motion',
  keyframes: 'motion',
  audioFx: 'audio',
};

const VISUAL_KINDS = new Set<TimelineClip['kind']>(['video', 'image']);

function presetName<T extends { id: string; name: Names }>(list: T[], id: string, lang: Lang): string {
  return list.find((p) => p.id === id)?.name[lang] ?? id;
}

function hasAudioFx(clip: TimelineClip): boolean {
  const a = clip.audio;
  if (!a) return false;
  return (
    (a.noiseReduction || 0) > 0 ||
    a.voiceIsolation ||
    (a.highPassHz || 0) > 0 ||
    (a.lowPassHz || 20000) < 20000 ||
    (a.eqBands ?? []).some((b) => Math.abs(b) > 0.05) ||
    (a.reverbPreset !== 'none' && (a.reverbMix || 0) > 0) ||
    a.compressor ||
    (a.echoMix || 0) > 0 ||
    Math.abs(a.pitch || 0) > 0.05
  );
}

/** Whether each effect is present on the clip (hidden or not). */
function present(clip: TimelineClip): Record<EffectKey, boolean> {
  const visual = VISUAL_KINDS.has(clip.kind);
  const c = clip.color;
  return {
    transitionIn: clip.transitionIn?.type !== 'none' && !!clip.transitionIn,
    transitionOut: clip.transitionOut?.type !== 'none' && !!clip.transitionOut,
    vfx: clip.kind !== 'effect' && !!clip.vfx && clip.vfx.type !== 'none',
    color: visual && !!c && (hasActiveColorGrade(c) || (c.vignette || 0) > 1 || (c.grain || 0) > 1),
    mask: !!clip.mask && clip.mask.shape !== 'none',
    key: visual && !!clip.key?.enabled,
    motion: hasMotion(clip.motion),
    panZoom: visual && !!clip.panZoom?.enabled,
    keyframes: (clip.transformKeyframes?.length ?? 0) > 0,
    backdrop: visual && clip.backdrop === 'blur',
    audioFx: (clip.kind === 'video' ? !clip.audioDetached : true) && hasAudioFx(clip),
  };
}

function detail(clip: TimelineClip, key: EffectKey, lang: Lang): string {
  switch (key) {
    case 'transitionIn':
      return `${presetName(TRANSITION_PRESETS, clip.transitionIn.type, lang)} · ${clip.transitionIn.duration.toFixed(1)}s`;
    case 'transitionOut':
      return `${presetName(TRANSITION_PRESETS, clip.transitionOut.type, lang)} · ${clip.transitionOut.duration.toFixed(1)}s`;
    case 'vfx':
      return `${presetName(VFX_PRESETS, clip.vfx.type, lang)} · ${Math.round(clip.vfx.intensity)}%`;
    case 'color': {
      const id = clip.color.presetId;
      return id && id !== 'none' && id !== 'original'
        ? presetName(COLOR_FILTER_PRESETS, id, lang)
        : L('Ajustes manuais', 'Manual adjustments', 'Ajustes manuales')[lang];
    }
    case 'mask':
      return presetName(MASK_PRESETS, clip.mask.shape, lang);
    case 'key':
      return clip.key?.mode ?? '';
    case 'motion': {
      const m = clip.motion!;
      return [m.in, m.loop, m.path, m.out].filter((v) => v && v !== 'none').join(' · ');
    }
    case 'panZoom':
      return clip.panZoom?.presetId ?? '';
    case 'keyframes':
      return `${clip.transformKeyframes?.length ?? 0}`;
    case 'backdrop':
      return '';
    case 'audioFx': {
      const a = clip.audio;
      const parts: string[] = [];
      if ((a.noiseReduction || 0) > 0) parts.push(L('Redução de ruído', 'Noise reduction', 'Reducción de ruido')[lang]);
      if (a.voiceIsolation) parts.push(L('Isolar voz', 'Voice isolation', 'Aislar voz')[lang]);
      if ((a.eqBands ?? []).some((b) => Math.abs(b) > 0.05)) parts.push('EQ');
      if (a.reverbPreset !== 'none' && (a.reverbMix || 0) > 0) parts.push('Reverb');
      if (a.compressor) parts.push(L('Compressor', 'Compressor', 'Compresor')[lang]);
      if ((a.echoMix || 0) > 0) parts.push('Eco');
      if (Math.abs(a.pitch || 0) > 0.05) parts.push('Pitch');
      if ((a.highPassHz || 0) > 0 || (a.lowPassHz || 20000) < 20000) parts.push(L('Filtros', 'Filters', 'Filtros')[lang]);
      return parts.join(' · ');
    }
  }
}

const ORDER: EffectKey[] = [
  'transitionIn', 'transitionOut', 'vfx', 'color', 'mask', 'key', 'backdrop', 'motion', 'panZoom', 'keyframes', 'audioFx',
];

/** Effects on the clip, in the order they are applied, hidden ones included. */
export function listClipEffects(clip: TimelineClip, lang: Lang = 'pt'): AppliedEffect[] {
  const has = present(clip);
  const hidden = new Set(clip.fxHidden ?? []);
  return ORDER.filter((key) => has[key]).map((key) => ({
    key,
    group: GROUPS[key],
    label: LABELS[key][lang],
    detail: detail(clip, key, lang),
    hidden: hidden.has(key),
    hideable: key !== 'audioFx',
  }));
}

/** Patch that takes the effect off the clip (keeps everything else). */
export function removeEffectPatch(clip: TimelineClip, key: EffectKey): Partial<TimelineClip> {
  const fxHidden = (clip.fxHidden ?? []).filter((k) => k !== key);
  const base: Partial<TimelineClip> = { fxHidden: fxHidden.length ? fxHidden : undefined };
  switch (key) {
    case 'transitionIn':
      return { ...base, transitionIn: { ...defaultTransition(), duration: clip.transitionIn.duration } };
    case 'transitionOut':
      return { ...base, transitionOut: { ...defaultTransition(), duration: clip.transitionOut.duration } };
    case 'vfx':
      return { ...base, vfx: { ...clip.vfx, type: 'none' } };
    case 'color':
      return { ...base, color: defaultColorGrade() };
    case 'mask':
      return { ...base, mask: { ...clip.mask, shape: 'none' } };
    case 'key':
      return clip.key ? { ...base, key: { ...clip.key, enabled: false } } : base;
    case 'motion':
      return { ...base, motion: undefined };
    case 'panZoom':
      return clip.panZoom ? { ...base, panZoom: { ...clip.panZoom, enabled: false } } : base;
    case 'keyframes':
      return { ...base, transformKeyframes: [] };
    case 'backdrop':
      return { ...base, backdrop: undefined };
    case 'audioFx': {
      const d = defaultAudioDsp();
      const a = clip.audio;
      // Level, panning and fades are mixing, not effects: they stay.
      return {
        ...base,
        audio: { ...d, volume: a.volume, muted: a.muted, pan: a.pan, fadeIn: a.fadeIn, fadeOut: a.fadeOut, autoDucking: a.autoDucking, normalizeLufs: a.normalizeLufs },
      };
    }
  }
}

export function setEffectHiddenPatch(clip: TimelineClip, key: EffectKey, hidden: boolean): Partial<TimelineClip> {
  const set = new Set(clip.fxHidden ?? []);
  if (hidden) set.add(key);
  else set.delete(key);
  return { fxHidden: set.size ? ORDER.filter((k) => set.has(k)) : undefined };
}

const effectiveCache = new WeakMap<TimelineClip, TimelineClip>();

/** The clip as the picture and the sound are made: hidden effects left out. */
export function effectiveClip(clip: TimelineClip): TimelineClip {
  if (!clip.fxHidden?.length) return clip;
  const cached = effectiveCache.get(clip);
  if (cached) return cached;
  let out: TimelineClip = clip;
  for (const key of clip.fxHidden) out = { ...out, ...removeEffectPatch(out, key as EffectKey) };
  out = { ...out, fxHidden: undefined };
  effectiveCache.set(clip, out);
  return out;
}

export type TransitionTarget = 'in' | 'out' | 'both';

/** Patch that moves (or mirrors) the transition of one edge to the other edge or to both. */
export function moveTransitionPatch(
  clip: TimelineClip,
  from: 'in' | 'out',
  to: TransitionTarget,
): Partial<TimelineClip> {
  const cfg: TransitionConfig = { ...(from === 'in' ? clip.transitionIn : clip.transitionOut) };
  if (cfg.type === 'none') return {};
  const off: TransitionConfig = { ...defaultTransition(), duration: cfg.duration };
  const hidden = clip.fxHidden?.filter((k) => k !== 'transitionIn' && k !== 'transitionOut');
  const base: Partial<TimelineClip> = { fxHidden: hidden?.length ? hidden : undefined };
  if (to === 'both') return { ...base, transitionIn: { ...cfg }, transitionOut: { ...cfg } };
  if (to === from) return {};
  // The other edge's transition, if any, takes this edge's place (a swap).
  const other = from === 'in' ? clip.transitionOut : clip.transitionIn;
  const back: TransitionConfig = other && other.type !== 'none' ? { ...other } : off;
  return to === 'in'
    ? { ...base, transitionIn: { ...cfg }, transitionOut: back }
    : { ...base, transitionOut: { ...cfg }, transitionIn: back };
}
