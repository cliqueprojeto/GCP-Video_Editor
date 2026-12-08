import type {
  AiProviderConfig,
  AudioDspConfig,
  ColorGrade,
  DrawingStroke,
  IconStyleConfig,
  Lang,
  ProjectData,
  ShapeKind,
  ShapeStyleConfig,
  TextAnimationType,
  TextStyleConfig,
  TransitionType,
  VfxType,
} from '../types/editor';
import { chatWithAi, PROVIDERS } from './providers';
import { TRANSITION_PRESETS, VFX_PRESETS } from '../lib/presets';
import { TEXT_EFFECTS } from '../lib/textEffects';
import { FONT_LIBRARY } from '../lib/fonts';
import { MOTION_PRESETS } from '../lib/motion';

export type AiDirectorMode =
  | 'auto-subtitles'
  | 'auto-cut'
  | 'create-visuals'
  | 'color-audio-fix'
  | 'video-description'
  | 'free-prompt';

export type AiTimelineAction =
  | {
      type: 'add_text';
      text: string;
      start: number;
      duration: number;
      x?: number;
      y?: number;
      style?: Partial<TextStyleConfig>;
    }
  | {
      type: 'add_subtitle';
      text: string;
      start: number;
      duration: number;
      animationIn?: TextAnimationType;
      highlightColor?: string;
    }
  | {
      type: 'add_sticker';
      emoji: string;
      start: number;
      duration: number;
      x?: number;
      y?: number;
      scale?: number;
    }
  | {
      type: 'add_icon';
      iconName: string;
      start: number;
      duration: number;
      x?: number;
      y?: number;
      scale?: number;
      style?: Partial<IconStyleConfig>;
    }
  | {
      type: 'add_shape';
      shape: ShapeKind;
      start: number;
      duration: number;
      x?: number;
      y?: number;
      style?: Partial<ShapeStyleConfig>;
    }
  | {
      type: 'add_drawing';
      start: number;
      duration: number;
      strokes: DrawingStroke[];
    }
  | {
      type: 'split_clip';
      clipId: string;
      atTime: number;
    }
  | {
      type: 'trim_clip';
      clipId: string;
      trimStart?: number;
      duration?: number;
    }
  | {
      type: 'apply_filter';
      clipId?: string; // omitted => apply to all visual clips
      color: Partial<ColorGrade>;
    }
  | {
      type: 'apply_vfx';
      clipId?: string;
      vfxType: VfxType;
      intensity?: number;
      speed?: number;
    }
  | {
      type: 'apply_transition';
      clipId?: string;
      edge?: 'in' | 'out' | 'both';
      transitionType: TransitionType;
      duration?: number;
    }
  | {
      type: 'apply_audio_dsp';
      clipId?: string;
      audio: Partial<AudioDspConfig>;
    }
  | {
      type: 'add_marker';
      time: number;
      label: string;
      color?: string;
    }
  | {
      type: 'add_effect_layer';
      vfxType: VfxType;
      start: number;
      duration: number;
      intensity?: number;
      speed?: number;
    }
  | {
      type: 'apply_motion';
      clipId?: string; // omitted => last added overlay / all text clips
      in?: string;
      out?: string;
      loop?: string;
      path?: string;
    }
  | {
      type: 'chroma_key';
      clipId?: string;
      mode?: 'chroma' | 'color' | 'luma-dark' | 'luma-light';
      color?: string;
      bgMode?: 'transparent' | 'color' | 'blur';
      bgColor?: string;
    }
  | {
      type: 'cut_silences';
      target?: 'audio-only' | 'video-audio' | 'selected';
      thresholdDb?: number;
      minSilenceSec?: number;
      closeGaps?: boolean;
    }
  | {
      type: 'sync_audio';
    }
  | {
      type: 'detach_audio';
      clipId?: string;
    }
  | {
      type: 'set_metadata';
      title?: string;
      description?: string;
      chapters?: Array<{ time: number; timestamp: string; label: string }>;
      hashtags?: string[];
    };

export interface VideoChapter {
  time: number;
  timestamp: string;
  label: string;
}

export interface VideoDescriptionPack {
  title: string;
  description: string;
  chapters: VideoChapter[];
  hashtags: string[];
  youtubeFormatted: string;
  instagramFormatted: string;
  tiktokFormatted: string;
}

export interface AiDirectorResult {
  summary: string;
  actions: AiTimelineAction[];
  descriptionPack?: VideoDescriptionPack;
  usedLocalFallback?: boolean;
  rawResponse?: string;
  /** Real provider error (shown to the user) when the local fallback had to be used. */
  error?: string;
}

const VALID_SHAPES = new Set<ShapeKind>([
  'arrow',
  'curved-arrow',
  'rect',
  'rounded-box',
  'circle',
  'star',
  'speech-bubble',
  'highlight-frame',
  'blur-censor',
  'progress-bar',
  'button-click',
  'keycap-combo',
  'video-frame',
]);

const VALID_TRANSITIONS = new Set<TransitionType>(TRANSITION_PRESETS.map((t) => t.id));

const VALID_VFX = new Set<VfxType>(VFX_PRESETS.map((v) => v.id));
const VALID_TEXT_EFFECTS = new Set<string>(TEXT_EFFECTS.map((e) => e.id));
const VALID_FONTS = new Map(FONT_LIBRARY.map((f) => [f.family.toLowerCase(), f.value]));
const motionIds = (cat: string) => new Set(MOTION_PRESETS.filter((m) => m.category === cat).map((m) => m.id));
const VALID_MOTION = { in: motionIds('in'), out: motionIds('out'), loop: motionIds('loop'), path: motionIds('path') };

/** Keeps only safe, known text-style fields proposed by the AI. */
function sanitizeTextStyle(raw: unknown): Partial<TextStyleConfig> | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const o = raw as Record<string, unknown>;
  const out: Partial<TextStyleConfig> = {};
  const hex = (v: unknown) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : undefined);
  if (typeof o.fontSize === 'number') out.fontSize = clamp(o.fontSize, 12, 220);
  if (typeof o.fontWeight === 'number') out.fontWeight = clamp(Math.round(o.fontWeight / 100) * 100, 100, 900);
  if (typeof o.fontFamily === 'string') {
    const key = o.fontFamily.split(',')[0].replace(/['"]/g, '').trim().toLowerCase();
    const f = VALID_FONTS.get(key);
    if (f) out.fontFamily = f;
  }
  if (hex(o.color)) out.color = hex(o.color);
  if (hex(o.bgColor)) out.bgColor = hex(o.bgColor);
  if (hex(o.strokeColor)) out.strokeColor = hex(o.strokeColor);
  if (hex(o.effectColor)) out.effectColor = hex(o.effectColor);
  if (typeof o.bgOpacity === 'number') out.bgOpacity = clamp(o.bgOpacity, 0, 1);
  if (typeof o.strokeWidth === 'number') out.strokeWidth = clamp(o.strokeWidth, 0, 12);
  if (typeof o.effect === 'string' && VALID_TEXT_EFFECTS.has(o.effect)) out.effect = o.effect as TextStyleConfig['effect'];
  if (typeof o.animationIn === 'string' && VALID_TEXT_ANIMS.has(o.animationIn as TextAnimationType)) out.animationIn = o.animationIn as TextAnimationType;
  if (typeof o.animationOut === 'string' && VALID_TEXT_ANIMS.has(o.animationOut as TextAnimationType)) out.animationOut = o.animationOut as TextAnimationType;
  return Object.keys(out).length ? out : undefined;
}

const VALID_TEXT_ANIMS = new Set<TextAnimationType>([
  'none',
  'fade',
  'pop',
  'slide-up',
  'slide-down',
  'slide-left',
  'slide-right',
  'bounce',
  'typewriter',
  'chalk-write',
  'brush-write',
  'handwrite',
  'marker-write',
  'glitch',
  'zoom',
  'spin',
  'karaoke',
]);

const clamp = (v: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, v));

const toFiniteNumber = (v: unknown, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? v : fallback;

function formatTimestamp(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return hrs > 0 ? `${hrs}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

const totalDurationForAi = (project: ProjectData): number => getTimelineDuration(project);

function getTimelineDuration(project: ProjectData): number {
  let maxEnd = 0;
  for (const clip of project.clips) {
    const end = clip.start + clip.duration;
    if (end > maxEnd) maxEnd = end;
  }
  return maxEnd > 0 ? maxEnd : 12;
}

/* -------------------------------------------------------------------------- */
/* Structured Action Parser & Sanitizer                                       */
/* -------------------------------------------------------------------------- */

function sanitizeAction(raw: unknown): AiTimelineAction | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const type = typeof obj.type === 'string' ? obj.type.trim() : '';

  switch (type) {
    case 'add_text': {
      const text = String(obj.text ?? '').trim();
      if (!text) return null;
      return {
        type: 'add_text',
        text,
        start: Math.max(0, toFiniteNumber(obj.start, 0)),
        duration: clamp(toFiniteNumber(obj.duration, 3.5), 0.3, 120),
        x: typeof obj.x === 'number' ? clamp(obj.x, -95, 95) : undefined,
        y: typeof obj.y === 'number' ? clamp(obj.y, -95, 95) : undefined,
        style: sanitizeTextStyle(obj.style),
      };
    }

    case 'add_subtitle': {
      const text = String(obj.text ?? '').trim();
      if (!text) return null;
      const anim =
        typeof obj.animationIn === 'string' &&
        VALID_TEXT_ANIMS.has(obj.animationIn as TextAnimationType)
          ? (obj.animationIn as TextAnimationType)
          : 'karaoke';
      return {
        type: 'add_subtitle',
        text,
        start: Math.max(0, toFiniteNumber(obj.start, 0)),
        duration: clamp(toFiniteNumber(obj.duration, 3), 0.3, 60),
        animationIn: anim,
        highlightColor:
          typeof obj.highlightColor === 'string' ? obj.highlightColor : undefined,
      };
    }

    case 'add_sticker': {
      const emoji = String(obj.emoji ?? '✨').trim() || '✨';
      return {
        type: 'add_sticker',
        emoji,
        start: Math.max(0, toFiniteNumber(obj.start, 0)),
        duration: clamp(toFiniteNumber(obj.duration, 3), 0.3, 60),
        x: typeof obj.x === 'number' ? clamp(obj.x, -95, 95) : undefined,
        y: typeof obj.y === 'number' ? clamp(obj.y, -95, 95) : undefined,
        scale: typeof obj.scale === 'number' ? clamp(obj.scale, 0.2, 3) : undefined,
      };
    }

    case 'add_icon': {
      const iconName = String(obj.iconName ?? 'sparkles').trim() || 'sparkles';
      return {
        type: 'add_icon',
        iconName,
        start: Math.max(0, toFiniteNumber(obj.start, 0)),
        duration: clamp(toFiniteNumber(obj.duration, 3.5), 0.3, 60),
        x: typeof obj.x === 'number' ? clamp(obj.x, -95, 95) : undefined,
        y: typeof obj.y === 'number' ? clamp(obj.y, -95, 95) : undefined,
        scale: typeof obj.scale === 'number' ? clamp(obj.scale, 0.2, 3) : undefined,
        style:
          obj.style && typeof obj.style === 'object'
            ? (obj.style as Partial<IconStyleConfig>)
            : undefined,
      };
    }

    case 'add_shape': {
      const rawShape = String(obj.shape ?? 'rounded-box') as ShapeKind;
      const shape: ShapeKind = VALID_SHAPES.has(rawShape) ? rawShape : 'rounded-box';
      return {
        type: 'add_shape',
        shape,
        start: Math.max(0, toFiniteNumber(obj.start, 0)),
        duration: clamp(toFiniteNumber(obj.duration, 4), 0.3, 120),
        x: typeof obj.x === 'number' ? clamp(obj.x, -95, 95) : undefined,
        y: typeof obj.y === 'number' ? clamp(obj.y, -95, 95) : undefined,
        style:
          obj.style && typeof obj.style === 'object'
            ? (obj.style as Partial<ShapeStyleConfig>)
            : undefined,
      };
    }

    case 'add_drawing': {
      const rawStrokes = Array.isArray(obj.strokes) ? obj.strokes : [];
      const strokes: DrawingStroke[] = rawStrokes
        .filter((s): s is Record<string, unknown> => Boolean(s && typeof s === 'object'))
        .map((s, idx) => {
          const pts = Array.isArray(s.points)
            ? s.points
                .filter((p): p is { x: number; y: number } =>
                  Boolean(
                    p &&
                      typeof p === 'object' &&
                      typeof (p as { x?: unknown }).x === 'number' &&
                      typeof (p as { y?: unknown }).y === 'number'
                  )
                )
                .map((p) => ({ x: clamp(p.x, 0, 1), y: clamp(p.y, 0, 1) }))
            : [];
          const toolRaw = String(s.tool ?? 'neon');
          const tool: DrawingStroke['tool'] =
            toolRaw === 'pen' ||
            toolRaw === 'highlighter' ||
            toolRaw === 'neon' ||
            toolRaw === 'eraser'
              ? toolRaw
              : 'neon';
          return {
            id: typeof s.id === 'string' ? s.id : `ai-stroke-${idx + 1}`,
            tool,
            color: typeof s.color === 'string' ? s.color : '#22d3ee',
            width: clamp(toFiniteNumber(s.width, 6), 1, 36),
            points: pts,
          };
        })
        .filter((s) => s.points.length >= 2);

      if (strokes.length === 0) return null;
      return {
        type: 'add_drawing',
        start: Math.max(0, toFiniteNumber(obj.start, 0)),
        duration: clamp(toFiniteNumber(obj.duration, 3.5), 0.3, 60),
        strokes,
      };
    }

    case 'split_clip': {
      const clipId = String(obj.clipId ?? '').trim();
      if (!clipId) return null;
      return {
        type: 'split_clip',
        clipId,
        atTime: Math.max(0.1, toFiniteNumber(obj.atTime, 1)),
      };
    }

    case 'trim_clip': {
      const clipId = String(obj.clipId ?? '').trim();
      if (!clipId) return null;
      return {
        type: 'trim_clip',
        clipId,
        trimStart:
          typeof obj.trimStart === 'number' ? Math.max(0, obj.trimStart) : undefined,
        duration:
          typeof obj.duration === 'number' ? Math.max(0.2, obj.duration) : undefined,
      };
    }

    case 'apply_filter': {
      const color =
        obj.color && typeof obj.color === 'object'
          ? (obj.color as Partial<ColorGrade>)
          : {};
      return {
        type: 'apply_filter',
        clipId: typeof obj.clipId === 'string' && obj.clipId ? obj.clipId : undefined,
        color,
      };
    }

    case 'add_effect_layer': {
      const rawVfx = String(obj.vfxType ?? obj.vfx ?? '') as VfxType;
      if (!VALID_VFX.has(rawVfx) || rawVfx === 'none') return null;
      return {
        type: 'add_effect_layer',
        vfxType: rawVfx,
        start: Math.max(0, toFiniteNumber(obj.start, 0)),
        duration: clamp(toFiniteNumber(obj.duration, 3), 0.3, 60),
        intensity: typeof obj.intensity === 'number' ? clamp(obj.intensity, 0, 100) : 75,
        speed: typeof obj.speed === 'number' ? clamp(obj.speed, 0.2, 3) : 1,
      };
    }

    case 'apply_motion': {
      const pick = (k: 'in' | 'out' | 'loop' | 'path') =>
        typeof obj[k] === 'string' && VALID_MOTION[k].has(obj[k] as string) ? (obj[k] as string) : undefined;
      const act = {
        type: 'apply_motion' as const,
        clipId: typeof obj.clipId === 'string' && obj.clipId ? obj.clipId : undefined,
        in: pick('in'),
        out: pick('out'),
        loop: pick('loop'),
        path: pick('path'),
      };
      return act.in || act.out || act.loop || act.path ? act : null;
    }

    case 'chroma_key': {
      const mode = ['chroma', 'color', 'luma-dark', 'luma-light'].includes(String(obj.mode))
        ? (obj.mode as 'chroma' | 'color' | 'luma-dark' | 'luma-light')
        : undefined;
      const bgMode = ['transparent', 'color', 'blur'].includes(String(obj.bgMode))
        ? (obj.bgMode as 'transparent' | 'color' | 'blur')
        : undefined;
      const hex = (v: unknown) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : undefined);
      return {
        type: 'chroma_key',
        clipId: typeof obj.clipId === 'string' && obj.clipId ? obj.clipId : undefined,
        mode,
        color: hex(obj.color),
        bgMode,
        bgColor: hex(obj.bgColor),
      };
    }

    case 'apply_vfx': {
      const rawVfx = String(obj.vfxType ?? obj.vfx ?? 'none') as VfxType;
      const vfxType: VfxType = VALID_VFX.has(rawVfx) ? rawVfx : 'film-grain';
      return {
        type: 'apply_vfx',
        clipId: typeof obj.clipId === 'string' && obj.clipId ? obj.clipId : undefined,
        vfxType,
        intensity:
          typeof obj.intensity === 'number' ? clamp(obj.intensity, 0, 100) : 55,
        speed: typeof obj.speed === 'number' ? clamp(obj.speed, 0.2, 3) : 1,
      };
    }

    case 'apply_transition': {
      const rawTr = String(
        obj.transitionType ?? obj.transition ?? 'cross-dissolve'
      ) as TransitionType;
      const transitionType: TransitionType = VALID_TRANSITIONS.has(rawTr)
        ? rawTr
        : 'cross-dissolve';
      const edge =
        obj.edge === 'in' || obj.edge === 'out' || obj.edge === 'both'
          ? obj.edge
          : 'in';
      return {
        type: 'apply_transition',
        clipId: typeof obj.clipId === 'string' && obj.clipId ? obj.clipId : undefined,
        edge,
        transitionType,
        duration: clamp(toFiniteNumber(obj.duration, 0.65), 0.15, 3.0),
      };
    }

    case 'apply_audio_dsp': {
      const audio =
        obj.audio && typeof obj.audio === 'object'
          ? (obj.audio as Partial<AudioDspConfig>)
          : {};
      return {
        type: 'apply_audio_dsp',
        clipId: typeof obj.clipId === 'string' && obj.clipId ? obj.clipId : undefined,
        audio,
      };
    }

    case 'add_marker': {
      const label = String(obj.label ?? 'Chapter').trim() || 'Chapter';
      return {
        type: 'add_marker',
        time: Math.max(0, toFiniteNumber(obj.time, 0)),
        label,
        color: typeof obj.color === 'string' ? obj.color : '#22d3ee',
      };
    }

    case 'cut_silences': {
      const rawTarget = String(obj.target ?? 'audio-only');
      const target: 'audio-only' | 'video-audio' | 'selected' =
        rawTarget === 'video-audio' || rawTarget === 'selected' ? rawTarget : 'audio-only';
      return {
        type: 'cut_silences',
        target,
        thresholdDb:
          typeof obj.thresholdDb === 'number' ? clamp(obj.thresholdDb, -55, -15) : -36,
        minSilenceSec:
          typeof obj.minSilenceSec === 'number' ? clamp(obj.minSilenceSec, 0.2, 3) : 0.45,
        closeGaps: typeof obj.closeGaps === 'boolean' ? obj.closeGaps : true,
      };
    }

    case 'sync_audio': {
      return { type: 'sync_audio' };
    }

    case 'detach_audio': {
      return {
        type: 'detach_audio',
        clipId: typeof obj.clipId === 'string' ? obj.clipId : undefined,
      };
    }

    case 'set_metadata': {
      return {
        type: 'set_metadata',
        title: typeof obj.title === 'string' ? obj.title.trim() : undefined,
        description:
          typeof obj.description === 'string' ? obj.description.trim() : undefined,
        chapters: Array.isArray(obj.chapters)
          ? obj.chapters
              .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === 'object'))
              .map((c) => {
                const t = Math.max(0, toFiniteNumber(c.time, 0));
                return {
                  time: t,
                  timestamp:
                    typeof c.timestamp === 'string' && c.timestamp
                      ? c.timestamp
                      : formatTimestamp(t),
                  label: String(c.label ?? 'Section').trim(),
                };
              })
          : undefined,
        hashtags: Array.isArray(obj.hashtags)
          ? obj.hashtags.map((h) => String(h).trim()).filter(Boolean)
          : undefined,
      };
    }

    default:
      return null;
  }
}

/**
 * Robustly extracts structured `AiTimelineAction[]` and a human-readable summary
 * from raw LLM output (handling markdown code blocks, surrounding prose, or raw arrays).
 */
export function parseAiActions(rawText: string): {
  summary: string;
  actions: AiTimelineAction[];
} {
  const text = (rawText || '').trim();
  if (!text) {
    return { summary: '', actions: [] };
  }

  const candidates: string[] = [];

  // 1. Markdown fenced JSON blocks
  const fenceRegex = /```(?:json)?\s*([\s\S]*?)```/gi;
  let match: RegExpExecArray | null;
  while ((match = fenceRegex.exec(text)) !== null) {
    if (match[1]?.trim()) candidates.push(match[1].trim());
  }

  // 2. Outermost JSON object or array
  const firstBrace = text.indexOf('{');
  const lastBrace = text.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    candidates.push(text.slice(firstBrace, lastBrace + 1));
  }
  const firstBracket = text.indexOf('[');
  const lastBracket = text.lastIndexOf(']');
  if (firstBracket >= 0 && lastBracket > firstBracket) {
    candidates.push(text.slice(firstBracket, lastBracket + 1));
  }

  for (const jsonCandidate of candidates) {
    try {
      const parsed: unknown = JSON.parse(jsonCandidate);
      if (Array.isArray(parsed)) {
        const actions = parsed
          .map(sanitizeAction)
          .filter((a): a is AiTimelineAction => a !== null);
        if (actions.length > 0) {
          return {
            summary: `${actions.length} timeline action(s) generated.`,
            actions,
          };
        }
      } else if (parsed && typeof parsed === 'object') {
        const obj = parsed as Record<string, unknown>;
        if (Array.isArray(obj.actions)) {
          const actions = obj.actions
            .map(sanitizeAction)
            .filter((a): a is AiTimelineAction => a !== null);
          const summary =
            typeof obj.summary === 'string' && obj.summary.trim()
              ? obj.summary.trim()
              : `${actions.length} timeline action(s) ready.`;
          return { summary, actions };
        }
        // Single action object
        const single = sanitizeAction(obj);
        if (single) {
          return {
            summary:
              typeof obj.summary === 'string'
                ? obj.summary
                : `Action ${single.type} ready.`,
            actions: [single],
          };
        }
      }
    } catch {
      // Try next candidate
    }
  }

  return {
    summary: text.slice(0, 320),
    actions: [],
  };
}

/* -------------------------------------------------------------------------- */
/* Video Description & Chapter Pack Generator (YouTube / Instagram / TikTok)  */
/* -------------------------------------------------------------------------- */

/**
 * Generates ready-to-publish YouTube, Instagram, and TikTok titles, descriptions,
 * timestamped chapters (from timeline markers, subtitles, or clips), and hashtags.
 */
export function generateVideoDescription(
  project: ProjectData,
  lang: Lang = 'pt'
): VideoDescriptionPack {
  const cleanTitle = (project.name || 'GCP Video').trim();
  const chapters: VideoChapter[] = [];

  // 1. Prefer explicit timeline markers
  if (project.markers.length > 0) {
    const sorted = [...project.markers].sort((a, b) => a.time - b.time);
    if (sorted[0].time > 1.5) {
      chapters.push({
        time: 0,
        timestamp: '00:00',
        label: lang === 'pt' ? 'Introdução' : lang === 'es' ? 'Introducción' : 'Intro',
      });
    }
    for (const m of sorted) {
      chapters.push({
        time: m.time,
        timestamp: formatTimestamp(m.time),
        label: m.label || (lang === 'pt' ? 'Capítulo' : 'Chapter'),
      });
    }
  } else {
    // 2. Fall back to main video clips or text titles
    const visualClips = project.clips
      .filter((c) => c.kind === 'video' || c.kind === 'text')
      .sort((a, b) => a.start - b.start);

    if (visualClips.length > 0) {
      const seenTimes = new Set<number>();
      for (const clip of visualClips) {
        const rounded = Math.floor(clip.start);
        if (seenTimes.has(rounded)) continue;
        seenTimes.add(rounded);
        const rawLabel =
          clip.kind === 'text' && clip.textStyle?.text
            ? clip.textStyle.text.split('\n')[0].slice(0, 48)
            : clip.name.replace(/\.[^.]+$/, '');
        chapters.push({
          time: clip.start,
          timestamp: formatTimestamp(clip.start),
          label: rawLabel || (lang === 'pt' ? 'Cena' : 'Scene'),
        });
        if (chapters.length >= 10) break;
      }
    }
  }

  if (chapters.length === 0) {
    chapters.push(
      {
        time: 0,
        timestamp: '00:00',
        label: lang === 'pt' ? 'Abertura' : lang === 'es' ? 'Apertura' : 'Opening',
      },
      {
        time: Math.floor(getTimelineDuration(project) * 0.5),
        timestamp: formatTimestamp(getTimelineDuration(project) * 0.5),
        label: lang === 'pt' ? 'Destaques' : lang === 'es' ? 'Destacados' : 'Highlights',
      }
    );
  }

  // Extract subtitle lines to enrich summary
  const subtitleSnippets = project.clips
    .filter((c) => c.kind === 'subtitle' && c.textStyle?.text)
    .sort((a, b) => a.start - b.start)
    .slice(0, 4)
    .map((c) => c.textStyle!.text.trim());

  const chaptersBlock = chapters
    .map((c) => `${c.timestamp} ${c.label}`)
    .join('\n');

  const isVertical = project.aspectRatio === '9:16' || project.aspectRatio === '4:5';

  const hashtags =
    lang === 'pt'
      ? [
          '#video',
          '#edicaodevideo',
          '#conteudo',
          isVertical ? '#reels' : '#youtube',
          isVertical ? '#shorts' : '#producaoaudiovisual',
          '#gcpvideoeditor',
        ]
      : lang === 'es'
        ? [
            '#video',
            '#ediciondevideo',
            '#contenido',
            isVertical ? '#reels' : '#youtube',
            isVertical ? '#shorts' : '#creadores',
            '#gcpvideoeditor',
          ]
        : [
            '#video',
            '#videoediting',
            '#contentcreator',
            isVertical ? '#reels' : '#youtube',
            isVertical ? '#shorts' : '#filmmaking',
            '#gcpvideoeditor',
          ];

  const introSentence =
    subtitleSnippets.length > 0
      ? subtitleSnippets.join(' ')
      : lang === 'pt'
        ? `Confira "${cleanTitle}" — editado com precisão audiovisual, ritmo dinâmico e acabamento de estúdio.`
        : lang === 'es'
          ? `Mira "${cleanTitle}" — editado con precisión audiovisual, ritmo dinámico y acabado de estudio.`
          : `Watch "${cleanTitle}" — crafted with crisp pacing, studio audio polish, and visual storytelling.`;

  const ctaLine =
    lang === 'pt'
      ? 'Curta, comente e inscreva-se para mais vídeos!'
      : lang === 'es'
        ? '¡Dale me gusta, comenta y suscríbete para más videos!'
        : 'Like, comment, and subscribe for more videos!';

  const chaptersHeader =
    lang === 'pt' ? 'Capítulos:' : lang === 'es' ? 'Capítulos:' : 'Chapters:';

  const youtubeFormatted = `${cleanTitle}\n\n${introSentence}\n\n${chaptersHeader}\n${chaptersBlock}\n\n${ctaLine}\n\n${hashtags.join(' ')}`;
  const instagramFormatted = `${cleanTitle} ✨\n\n${introSentence}\n\n${ctaLine}\n.\n.\n${hashtags.join(' ')}`;
  const tiktokFormatted = `${cleanTitle} — ${introSentence.slice(0, 120)} ${hashtags.slice(0, 5).join(' ')}`;

  return {
    title: cleanTitle,
    description: introSentence,
    chapters,
    hashtags,
    youtubeFormatted,
    instagramFormatted,
    tiktokFormatted,
  };
}

/* -------------------------------------------------------------------------- */
/* Intelligent Local / Offline Smart Director Fallback                        */
/* -------------------------------------------------------------------------- */

/**
 * Generates high-value timeline editing actions locally (offline / rule-based)
 * when no cloud API key is configured or for instant creative helpers.
 */
export function generateLocalSmartActions(
  project: ProjectData,
  prompt: string,
  mode: AiDirectorMode,
  lang: Lang = 'pt'
): AiDirectorResult {
  const totalDur = getTimelineDuration(project);
  const videoClips = project.clips
    .filter((c) => c.kind === 'video' || c.kind === 'image')
    .sort((a, b) => a.start - b.start);
  const audioClips = project.clips.filter(
    (c) =>
      c.kind === 'video' ||
      c.kind === 'audio' ||
      c.kind === 'voiceover'
  );
  const lower = (prompt || '').toLowerCase();

  if (mode === 'video-description') {
    const pack = generateVideoDescription(project, lang);
    const actions: AiTimelineAction[] = [
      {
        type: 'set_metadata',
        title: pack.title,
        description: pack.youtubeFormatted,
        chapters: pack.chapters,
        hashtags: pack.hashtags,
      },
    ];
    if (project.markers.length === 0) {
      for (const ch of pack.chapters.slice(0, 6)) {
        actions.push({
          type: 'add_marker',
          time: ch.time,
          label: ch.label,
          color: '#10b981',
        });
      }
    }
    return {
      summary:
        lang === 'pt'
          ? `Pacote de descrição gerado para YouTube, Instagram e TikTok com ${pack.chapters.length} capítulos e ${pack.hashtags.length} hashtags.`
          : lang === 'es'
            ? `Paquete de descripción generado para YouTube, Instagram y TikTok con ${pack.chapters.length} capítulos y ${pack.hashtags.length} hashtags.`
            : `Generated YouTube, Instagram & TikTok description pack with ${pack.chapters.length} chapters and ${pack.hashtags.length} hashtags.`,
      actions,
      descriptionPack: pack,
      usedLocalFallback: true,
    };
  }

  if (mode === 'auto-subtitles') {
    const segments =
      lang === 'pt'
        ? [
            'Bem-vindo! Assista até o final para ver todos os detalhes.',
            'Aqui está o ponto principal que transforma o resultado.',
            'Salve este vídeo e compartilhe com quem precisa ver isso!',
          ]
        : lang === 'es'
          ? [
              '¡Bienvenido! Quédate hasta el final para ver todos los detalles.',
              'Aquí está el punto clave que transforma el resultado.',
              '¡Guarda este video y compártelo con quien lo necesite!',
            ]
          : [
              'Welcome! Watch until the end to catch every detail.',
              'Here is the key highlight that makes the difference.',
              'Save this video and share it with your audience!',
            ];

    const slice = Math.max(2.2, Math.min(4.0, totalDur / segments.length));
    const actions: AiTimelineAction[] = segments.map((text, idx) => ({
      type: 'add_subtitle',
      text,
      start: Number((idx * slice).toFixed(2)),
      duration: Number(Math.max(1.8, slice - 0.15).toFixed(2)),
      animationIn: 'karaoke',
      highlightColor: '#facc15',
    }));

    return {
      summary:
        lang === 'pt'
          ? `Criadas ${actions.length} legendas estilo karaokê sincronizadas com a linha do tempo.`
          : lang === 'es'
            ? `Se crearon ${actions.length} subtítulos estilo karaoke sincronizados en la línea de tiempo.`
            : `Created ${actions.length} karaoke-style subtitle blocks timed to the sequence.`,
      actions,
      usedLocalFallback: true,
    };
  }

  if (mode === 'auto-cut') {
    const actions: AiTimelineAction[] = [];
    for (const clip of videoClips) {
      if (clip.duration >= 9) {
        const split1 = Number((clip.start + clip.duration * 0.35).toFixed(2));
        const split2 = Number((clip.start + clip.duration * 0.7).toFixed(2));
        actions.push({ type: 'split_clip', clipId: clip.id, atTime: split1 });
        actions.push({
          type: 'add_marker',
          time: split1,
          label: lang === 'pt' ? 'Corte dinâmico 1' : 'Dynamic Cut 1',
          color: '#f59e0b',
        });
        actions.push({
          type: 'add_marker',
          time: split2,
          label: lang === 'pt' ? 'Corte dinâmico 2' : 'Dynamic Cut 2',
          color: '#f59e0b',
        });
      }
      actions.push({
        type: 'apply_transition',
        clipId: clip.id,
        edge: 'in',
        transitionType: 'cross-dissolve',
        duration: 0.45,
      });
    }
    if (actions.length === 0) {
      actions.push({
        type: 'add_marker',
        time: Number((totalDur * 0.5).toFixed(2)),
        label: lang === 'pt' ? 'Ponto de corte sugerido' : 'Suggested Cut Point',
        color: '#f59e0b',
      });
    }
    return {
      summary:
        lang === 'pt'
          ? `Ritmo de edição otimizado com ${actions.length} marcações/cortes e transições suaves.`
          : lang === 'es'
            ? `Ritmo de edición optimizado con ${actions.length} cortes/marcadores y transiciones suaves.`
            : `Optimized pacing with ${actions.length} rhythmic cut points and smooth transitions.`,
      actions,
      usedLocalFallback: true,
    };
  }

  if (mode === 'color-audio-fix') {
    const actions: AiTimelineAction[] = [
      {
        type: 'apply_filter',
        color: {
          presetId: 'cinema-teal-orange',
          exposure: 6,
          contrast: 14,
          saturation: 12,
          vibrance: 16,
          temperature: 8,
          vignette: 22,
          sharpen: 15,
        },
      },
      {
        type: 'apply_audio_dsp',
        audio: {
          noiseReduction: 48,
          voiceIsolation: true,
          highPassHz: 85,
          compressor: true,
          compressorThreshold: -18,
          compressorRatio: 4,
          eqPreset: 'voice-clarity',
          eqBands: [-2, -1, 1, 3.5, 2],
          normalizeLufs: true,
        },
      },
    ];

    if (videoClips.length > 1) {
      for (let i = 1; i < videoClips.length; i++) {
        actions.push({
          type: 'apply_transition',
          clipId: videoClips[i].id,
          edge: 'in',
          transitionType: 'cross-dissolve',
          duration: 0.55,
        });
      }
    }

    return {
      summary:
        lang === 'pt'
          ? `Correção cinematográfica de cor aplicada e estúdio de áudio configurado (redução de ruído, isolamento vocal, EQ e compressor em ${audioClips.length} faixa(s)).`
          : lang === 'es'
            ? `Corrección cinematográfica de color aplicada y estudio de audio configurado (reducción de ruido, aislamiento vocal, EQ y compresor).`
            : `Applied cinematic color balance and broadcast vocal DSP chain (noise reduction, voice isolation, EQ, and dynamics compressor).`,
      actions,
      usedLocalFallback: true,
    };
  }

  if (mode === 'create-visuals') {
    const hookText =
      prompt.trim().length > 3 && prompt.trim().length <= 64
        ? prompt.trim()
        : lang === 'pt'
          ? 'DESTAQUE PRINCIPAL'
          : lang === 'es'
            ? 'PUNTO CLAVE'
            : 'KEY HIGHLIGHT';

    const actions: AiTimelineAction[] = [
      {
        type: 'add_text',
        text: hookText,
        start: 0.4,
        duration: Math.min(4.0, totalDur),
        x: 0,
        y: -55,
        style: {
          fontSize: 52,
          fontWeight: 800,
          color: '#ffffff',
          bgColor: '#0f172a',
          bgOpacity: 0.78,
          bgRadius: 16,
          animationIn: 'pop',
          animationOut: 'fade',
        },
      },
      {
        type: 'add_icon',
        iconName: 'sparkles',
        start: 0.5,
        duration: Math.min(3.8, totalDur),
        x: 68,
        y: -55,
        scale: 0.85,
        style: {
          strokeColor: '#38bdf8',
          fillColor: '#facc15',
          bgColor: 'rgba(15,23,42,0.75)',
          bgShape: 'circle',
          glowColor: '#38bdf8',
          glowBlur: 18,
          animation: 'pop',
        },
      },
      {
        type: 'add_shape',
        shape: 'progress-bar',
        start: 0,
        duration: totalDur,
        x: 0,
        y: 88,
        style: {
          strokeColor: '#10b981',
          fillColor: '#10b981',
          widthPct: 86,
          heightPct: 2.2,
          opacity: 0.92,
          animation: 'fade',
        },
      },
      {
        type: 'add_shape',
        shape: 'curved-arrow',
        start: Math.min(1.5, totalDur * 0.25),
        duration: 3.0,
        x: -25,
        y: 12,
        style: {
          strokeColor: '#facc15',
          fillColor: 'transparent',
          strokeWidth: 5,
          widthPct: 22,
          heightPct: 16,
          opacity: 0.95,
          animation: 'slide-right',
        },
      },
    ];

    return {
      summary:
        lang === 'pt'
          ? 'Pacote visual criado: título animado, ícone vetorial brilhante, seta de destaque e barra de progresso.'
          : lang === 'es'
            ? 'Paquete visual creado: título animado, icono vectorial luminoso, flecha destacada y barra de progreso.'
            : 'Created visual motion pack: animated title card, glowing vector icon, callout arrow, and live progress bar.',
      actions,
      usedLocalFallback: true,
    };
  }

  // Free-prompt intelligent keyword matcher
  const actions: AiTimelineAction[] = [];

  if (/(sil[eê]nc|pausa|mudo|silence|quiet|mute\s*gap)/i.test(lower)) {
    const wantsVideo = /(v[ií]deo|clipes?\s*de\s*v[ií]deo|video\s*\+\s*[áa]udio)/i.test(lower) && !/(somente|s[oó]|apenas)\s*(o\s*)?[áa]udio/i.test(lower);
    const target: 'audio-only' | 'video-audio' = wantsVideo ? 'video-audio' : 'audio-only';
    actions.push({
      type: 'cut_silences',
      target,
      thresholdDb: -36,
      minSilenceSec: 0.45,
      closeGaps: true,
    });
    return {
      summary:
        lang === 'en'
          ? target === 'audio-only'
            ? 'Silence cutter prepared for the Audio / Voiceover track separately (video stays untouched).'
            : 'Silence cutter prepared for Video + Audio clips (detached/silent videos are preserved).'
          : target === 'audio-only'
            ? 'Corte de silêncios preparado somente na trilha de Áudio / Narração (mantendo o vídeo intacto).'
            : 'Corte de silêncios preparado para Vídeo + Áudio (vídeos com áudio separado são preservados).',
      actions,
      usedLocalFallback: true,
    };
  }

  if (/(sincroniz|alinhar\s*[áa]udio|sync\s*audio|align\s*audio)/i.test(lower)) {
    actions.push({ type: 'sync_audio' });
    return {
      summary:
        lang === 'en'
          ? 'Automatic audio waveform synchronization ready to align your audio and video tracks.'
          : 'Sincronização automática de áudio por correlação de espectro pronta para alinhar áudio e vídeo.',
      actions,
      usedLocalFallback: true,
    };
  }

  if (/(separar\s*[áa]udio|extrair\s*[áa]udio|detach\s*audio)/i.test(lower)) {
    actions.push({ type: 'detach_audio' });
    return {
      summary:
        lang === 'en'
          ? 'Will detach audio from video to a separate audio track and clear the video clip waveform.'
          : 'Separar o áudio do vídeo para a trilha de áudio, removendo o espectro do clipe de vídeo.',
      actions,
      usedLocalFallback: true,
    };
  }

  if (/(duck|abaixar\s*m[uú]sica|normaliz|lufs)/i.test(lower)) {
    const duck = /(duck|abaixar\s*m[uú]sica)/i.test(lower);
    const norm = /(normaliz|lufs)/i.test(lower);
    actions.push({
      type: 'apply_audio_dsp',
      audio: {
        ...(duck ? { autoDucking: true } : {}),
        ...(norm ? { normalizeLufs: true } : {}),
      },
    });
    return {
      summary:
        lang === 'en'
          ? `Audio dynamics ready (${[duck && 'Auto-Ducking', norm && 'Normalize -14 LUFS'].filter(Boolean).join(' + ')}).`
          : `Dinâmica de áudio pronta (${[duck && 'Auto-Ducking', norm && 'Normalizar -14 LUFS'].filter(Boolean).join(' + ')}).`,
      actions,
      usedLocalFallback: true,
    };
  }

  if (/(legenda|subtit|caption|karaoke)/i.test(lower)) {
    return generateLocalSmartActions(project, prompt, 'auto-subtitles', lang);
  }
  if (/(descri|cap[ií]tul|chapter|youtube|hashtag)/i.test(lower)) {
    return generateLocalSmartActions(project, prompt, 'video-description', lang);
  }
  if (/(ru[ií]do|noise|voz|voice|audio|[áa]udio|cor|color|grade|cinema)/i.test(lower)) {
    return generateLocalSmartActions(project, prompt, 'color-audio-fix', lang);
  }
  // Premium effect layers (explosions, lightning, short circuit, hacker terminal…)
  const premiumMap: Array<[RegExp, VfxType]> = [
    [/explos|explosi|boom/i, 'explosion'],
    [/curto.?circ|short.?circ|cortocirc|fa[ií]sca|spark/i, 'electric-sparks'],
    [/\braio|lightning|rayo|tempestade|storm/i, 'lightning'],
    [/hacker|terminal|c[oó]digo|code/i, 'hacker-terminal'],
    [/matrix/i, 'matrix-rain'],
    [/fogo|fire|fuego|chama|flame/i, 'fire'],
    [/fuma[cç]a|smoke|humo/i, 'smoke'],
    [/nevasca|blizzard|snowstorm|ventisca/i, 'snow-storm'],
    [/fogos|firework/i, 'fireworks'],
    [/confete|confetti|confeti|festa|party|fiesta/i, 'confetti'],
    [/cora[cç][aã]o|heart|amor|love/i, 'hearts'],
    [/holog/i, 'hologram'],
    [/t[eé]rmic|thermal/i, 'thermal'],
    [/vis[aã]o noturna|night.?vision/i, 'night-vision'],
    [/brilho|sparkle|m[aá]gic/i, 'sparkles'],
    [/n[eé]voa|fog|niebla/i, 'fog'],
    [/filme antigo|old film|pel[ií]cula antigua/i, 'old-film'],
  ];
  const premiumHits = premiumMap.filter(([re]) => re.test(lower)).slice(0, 3);
  premiumHits.forEach(([, vfx], idx) => {
    actions.push({
      type: 'add_effect_layer',
      vfxType: vfx,
      start: Math.min(Math.max(0, totalDurationForAi(project) - 3), idx * 1.5),
      duration: 3,
      intensity: 80,
    });
  });
  if (/(chroma|tela verde|fundo verde|green.?screen|pantalla verde|remover fundo|remove background|quitar fondo|trocar fundo)/i.test(lower)) {
    actions.push({
      type: 'chroma_key',
      mode: /azul|blue/i.test(lower) ? 'chroma' : /branco|white|blanco/i.test(lower) ? 'color' : 'chroma',
      color: /azul|blue/i.test(lower) ? '#0047bb' : /branco|white|blanco/i.test(lower) ? '#ffffff' : '#00ff00',
      bgMode: /desfoc|blur/i.test(lower) ? 'blur' : 'transparent',
    });
  }
  if (/(anima|animate|movimento|motion|flutu|float|pulsa|pulse|órbita|orbit)/i.test(lower)) {
    actions.push({
      type: 'apply_motion',
      in: 'pop',
      loop: /flutu|float/i.test(lower) ? 'float' : 'pulse',
      path: /órbita|orbit/i.test(lower) ? 'orbit' : undefined,
      out: 'fade',
    });
  }
  if (premiumHits.length === 0 && /(glitch|vhs|neon|retro|shake|bokeh|neve|snow|chuva|rain)/i.test(lower)) {
    const vfx: VfxType = /vhs|retro/i.test(lower)
      ? 'vhs-retro'
      : /neon/i.test(lower)
        ? 'neon-glow'
        : /shake|trem/i.test(lower)
          ? 'camera-shake'
          : /bokeh/i.test(lower)
            ? 'bokeh'
            : /snow|neve/i.test(lower)
              ? 'snow'
              : /rain|chuva/i.test(lower)
                ? 'rain'
                : 'glitch-rgb';
    actions.push({ type: 'apply_vfx', vfxType: vfx, intensity: 60, speed: 1.1 });
  }
  if (/(seta|arrow|destaque|highlight|censur|blur)/i.test(lower)) {
    const shape: ShapeKind = /censur|blur/i.test(lower)
      ? 'blur-censor'
      : /highlight|destaque/i.test(lower)
        ? 'highlight-frame'
        : 'curved-arrow';
    actions.push({
      type: 'add_shape',
      shape,
      start: 0.5,
      duration: Math.min(4, totalDur),
      x: 0,
      y: 0,
      style: {
        strokeColor: '#22d3ee',
        strokeWidth: 5,
        widthPct: 26,
        heightPct: 18,
        opacity: 0.95,
        animation: 'pop',
      },
    });
  }
  if (/(desenh|draw|tra[çc]o|rabisc)/i.test(lower)) {
    actions.push({
      type: 'add_drawing',
      start: 0.5,
      duration: Math.min(4, totalDur),
      strokes: [
        {
          id: 'ai-neon-underline',
          tool: 'neon',
          color: '#22d3ee',
          width: 7,
          points: [
            { x: 0.25, y: 0.72 },
            { x: 0.45, y: 0.69 },
            { x: 0.65, y: 0.71 },
            { x: 0.78, y: 0.68 },
          ],
        },
      ],
    });
  }

  if (actions.length === 0) {
    return generateLocalSmartActions(project, prompt, 'create-visuals', lang);
  }

  return {
    summary:
      lang === 'pt'
        ? `Ações criativas geradas (${actions.length}) com base no seu pedido.`
        : lang === 'es'
          ? `Se generaron ${actions.length} acciones creativas según tu solicitud.`
          : `Generated ${actions.length} creative timeline action(s) matching your request.`,
    actions,
    usedLocalFallback: true,
  };
}

/* -------------------------------------------------------------------------- */
/* AI Video Director Orchestrator                                             */
/* -------------------------------------------------------------------------- */

export function buildProjectContextSummary(project: ProjectData): string {
  const duration = getTimelineDuration(project);
  const clipLines = project.clips.slice(0, 40).map((c) => {
    const extra =
      c.textStyle?.text
        ? ` text="${c.textStyle.text.slice(0, 60)}"`
        : c.stickerEmoji
          ? ` emoji="${c.stickerEmoji}"`
          : c.iconStyle?.iconName
            ? ` icon="${c.iconStyle.iconName}"`
            : '';
    return `- id=${c.id} kind=${c.kind} name="${c.name}" start=${c.start.toFixed(2)}s dur=${c.duration.toFixed(2)}s${extra}`;
  });
  const markerLines = project.markers
    .slice(0, 20)
    .map((m) => `- ${formatTimestamp(m.time)} (${m.time.toFixed(2)}s): ${m.label}`);

  return [
    `Project: "${project.name}" | ${project.width}x${project.height} (${project.aspectRatio}) @ ${project.fps}fps | TotalDuration: ${duration.toFixed(2)}s`,
    `Clips (${project.clips.length}):`,
    ...(clipLines.length > 0 ? clipLines : ['- (empty timeline)']),
    `Markers (${project.markers.length}):`,
    ...(markerLines.length > 0 ? markerLines : ['- (none)']),
  ].join('\n');
}

function buildDirectorSystemPrompt(mode: AiDirectorMode, lang: Lang): string {
  const langName =
    lang === 'pt' ? 'Portuguese (PT-BR)' : lang === 'es' ? 'Spanish' : 'English';

  const modeInstructions: Record<AiDirectorMode, string> = {
    'auto-subtitles':
      'Generate crisp, punchy timed `add_subtitle` actions (karaoke style) across the timeline.',
    'auto-cut':
      'Analyze clip durations and suggest rhythmic `split_clip`, `trim_clip`, `add_marker`, and crisp `apply_transition` actions.',
    'create-visuals':
      'Design engaging motion overlays using `add_text` (with premium fonts and font effects), `add_icon`, `add_shape`, `add_sticker`, `add_drawing` strokes, `add_effect_layer` premium effects and `apply_motion` animations.',
    'color-audio-fix':
      'Propose cinematic `apply_filter`, studio vocal `apply_audio_dsp` (EQ, noise reduction, voice isolation, compressor), and tasteful `apply_transition` / `apply_vfx` polish.',
    'video-description':
      'Produce a `set_metadata` action with SEO title, engaging description, timestamped `chapters`, and `hashtags`, plus `add_marker` for key chapters.',
    'free-prompt':
      'Fulfill the editor request precisely using any combination of supported timeline actions.',
  };

  return `You are an expert Video Director & Post-Production Editor inside GCP-Video Editor.
Always respond in ${langName} for the summary and generated text/titles/subtitles.
Return ONLY a valid JSON object with the exact shape:
{
  "summary": "Brief human-friendly summary of what was applied",
  "actions": [ ... ]
}

Supported action types inside "actions":
1. { "type": "add_text", "text": "...", "start": 0, "duration": 3.5, "x": 0, "y": -50, "style": { "fontSize": 48, "color": "#ffffff", "bgColor": "#0f172a", "bgOpacity": 0.75, "animationIn": "pop", "animationOut": "fade" } }
2. { "type": "add_subtitle", "text": "...", "start": 0, "duration": 3, "animationIn": "karaoke", "highlightColor": "#facc15" }
3. { "type": "add_sticker", "emoji": "🔥", "start": 1, "duration": 2.5, "x": 60, "y": -40, "scale": 1 }
4. { "type": "add_icon", "iconName": "sparkles|play|heart|star|flame|bolt|check|bell|mic|camera|crown|rocket|trophy|target", "start": 0.5, "duration": 3, "x": 65, "y": -55, "style": { "strokeColor": "#38bdf8", "fillColor": "#facc15", "bgShape": "circle", "glowBlur": 16, "animation": "pop" } }
5. { "type": "add_shape", "shape": "arrow|curved-arrow|rect|rounded-box|circle|star|speech-bubble|highlight-frame|blur-censor|progress-bar", "start": 0, "duration": 4, "x": 0, "y": 0, "style": { "strokeColor": "#22d3ee", "fillColor": "transparent", "strokeWidth": 4, "widthPct": 28, "heightPct": 16 } }
6. { "type": "add_drawing", "start": 0.5, "duration": 3.5, "strokes": [{ "id": "s1", "tool": "neon|pen|highlighter", "color": "#22d3ee", "width": 6, "points": [{"x":0.2,"y":0.7},{"x":0.8,"y":0.7}] }] }
7. { "type": "split_clip", "clipId": "<existing-id>", "atTime": 4.5 }
8. { "type": "trim_clip", "clipId": "<existing-id>", "trimStart": 0.5, "duration": 6 }
9. { "type": "apply_filter", "clipId": "<optional>", "color": { "exposure": 5, "contrast": 14, "saturation": 10, "temperature": 8, "vignette": 20 } }
10. { "type": "apply_vfx", "clipId": "<optional>", "vfxType": "${[...VALID_VFX].filter((v) => v !== 'none').join('|')}", "intensity": 55, "speed": 1 }
11. { "type": "apply_transition", "clipId": "<optional>", "edge": "in|out|both", "transitionType": "${[...VALID_TRANSITIONS].filter((v) => v !== 'none').join('|')}", "duration": 0.6 }
12. { "type": "apply_audio_dsp", "clipId": "<optional>", "audio": { "noiseReduction": 45, "voiceIsolation": true, "highPassHz": 85, "compressor": true, "eqBands": [-2, -1, 1, 3, 2], "reverbPreset": "none|room|studio|hall|plate|cathedral", "reverbMix": 15, "autoDucking": false, "normalizeLufs": true } }
13. { "type": "add_marker", "time": 5, "label": "Highlight", "color": "#22d3ee" }
14. { "type": "set_metadata", "title": "...", "description": "...", "chapters": [{"time":0,"timestamp":"00:00","label":"Intro"}], "hashtags": ["#video"] }
15. { "type": "add_effect_layer", "vfxType": "explosion|fire|lightning|electric-sparks|hacker-terminal|confetti|... (any apply_vfx id)", "start": 2, "duration": 3, "intensity": 80 }  — an effect over everything (explosions, lightning, short circuit, hacker terminal, snowstorm, confetti…)
16. { "type": "apply_motion", "clipId": "<optional, default = all text clips>", "in": "${[...VALID_MOTION.in].join('|')}", "loop": "${[...VALID_MOTION.loop].join('|')}", "path": "${[...VALID_MOTION.path].join('|')}", "out": "${[...VALID_MOTION.out].join('|')}" }
17. { "type": "chroma_key", "clipId": "<optional>", "mode": "chroma|color|luma-dark|luma-light", "color": "#00ff00", "bgMode": "transparent|color|blur", "bgColor": "#0f172a" }  — removes a green screen or a selected background color (omit color to auto-detect)
18. { "type": "cut_silences", "target": "audio-only|video-audio|selected", "thresholdDb": -36, "minSilenceSec": 0.45, "closeGaps": true }  — detects and removes silent pauses (use "audio-only" to cut only the audio/voiceover track without touching video!)
19. { "type": "sync_audio" }  — aligns audio and video tracks automatically by waveform correlation
20. { "type": "detach_audio", "clipId": "<optional>" }  — detaches audio from video onto a separate audio track and clears the video waveform
Text styles may also use "fontFamily": "${FONT_LIBRARY.map((f) => f.family).join('|')}", "animationIn": "pop|fade|typewriter|chalk-write|brush-write|handwrite|marker-write|karaoke|...", and "effect": "${[...VALID_TEXT_EFFECTS].filter((v) => v !== 'none').join('|')}" with "effectColor".

Mode focus (${mode}): ${modeInstructions[mode]}
Do NOT wrap with explanations outside JSON.`;
}

/**
 * Runs the structured AI Video Director against the configured provider, with
 * seamless offline/rule-based fallback when no API key is configured.
 */
export async function runAiDirector(
  config: AiProviderConfig,
  project: ProjectData,
  prompt: string,
  mode: AiDirectorMode,
  lang: Lang = 'pt'
): Promise<AiDirectorResult> {
  const meta = PROVIDERS[config.kind];
  const hasCredentials = !meta.needsKey || Boolean((config.apiKey || '').trim());

  if (!hasCredentials) {
    return generateLocalSmartActions(project, prompt, mode, lang);
  }

  const systemPrompt = buildDirectorSystemPrompt(mode, lang);
  const projectSummary = buildProjectContextSummary(project);
  const userPrompt = [
    projectSummary,
    '',
    `Mode: ${mode}`,
    `User Request: ${prompt.trim() || `(Execute ${mode} best practices for this timeline)`}`,
  ].join('\n');

  try {
    const rawResponse = await chatWithAi(config, systemPrompt, userPrompt);
    const parsed = parseAiActions(rawResponse);

    let descriptionPack: VideoDescriptionPack | undefined;
    if (mode === 'video-description') {
      const metaAction = parsed.actions.find((a) => a.type === 'set_metadata');
      const basePack = generateVideoDescription(project, lang);
      if (metaAction && metaAction.type === 'set_metadata') {
        const title = metaAction.title || basePack.title;
        const description = metaAction.description || basePack.description;
        const chapters =
          metaAction.chapters && metaAction.chapters.length > 0
            ? metaAction.chapters
            : basePack.chapters;
        const hashtags =
          metaAction.hashtags && metaAction.hashtags.length > 0
            ? metaAction.hashtags
            : basePack.hashtags;
        const chaptersStr = chapters
          .map((c) => `${c.timestamp} ${c.label}`)
          .join('\n');
        descriptionPack = {
          title,
          description,
          chapters,
          hashtags,
          youtubeFormatted: `${title}\n\n${description}\n\n${chaptersStr}\n\n${hashtags.join(' ')}`,
          instagramFormatted: `${title}\n\n${description}\n\n${hashtags.join(' ')}`,
          tiktokFormatted: `${title} — ${description.slice(0, 120)} ${hashtags.slice(0, 5).join(' ')}`,
        };
      } else {
        descriptionPack = basePack;
      }
    }

    if (parsed.actions.length === 0) {
      const fallback = generateLocalSmartActions(project, prompt, mode, lang);
      return {
        ...fallback,
        summary: parsed.summary || fallback.summary,
        rawResponse,
      };
    }

    return {
      summary: parsed.summary,
      actions: parsed.actions,
      descriptionPack,
      usedLocalFallback: false,
      rawResponse,
    };
  } catch (err) {
    // Local fallback keeps the editor useful, but the real provider error is reported.
    const fallback = generateLocalSmartActions(project, prompt, mode, lang);
    return {
      ...fallback,
      usedLocalFallback: true,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
