import React, { useEffect, useMemo, useState } from 'react';
import * as LucideIcons from 'lucide-react';
import {
  AlignCenter,
  Sparkles,
  Pipette,
  AlignLeft,
  AlignRight,
  ChevronLeft,
  ChevronRight,
  Copy,
  Crosshair,
  Film,
  FlipHorizontal2,
  FlipVertical2,
  Focus,
  Gauge,
  Keyboard,
  Layers,
  Move,
  Palette,
  Plus,
  RotateCcw,
  Scissors,
  Clapperboard,
  Sliders,
  Snowflake,
  Trash2,
  Type,
  Volume2,
  VolumeX,
  Wand2,
} from 'lucide-react';
import type {
  AnimatedButtonStyle,
  AudioDspConfig,
  BlendMode,
  ColorGrade,
  IconStyleConfig,
  KeycapTheme,
  Lang,
  MaskEasing,
  TextAnimationType,
  TimelineClip,
  TransitionType,
  VfxType,
  VideoFrameStyle,
} from '../types/editor';
import {
  ANIMATED_BUTTON_STYLES,
  ASPECT_RATIOS,
  BUTTON_COLOR_PALETTES,
  EQ_PRESETS,
  MASK_MOTION_PRESETS,
  MASK_PRESETS,
  PAN_ZOOM_PRESETS,
  SHAPE_PRESETS,
  TRANSITION_PRESETS,
  VFX_PRESETS,
  VOICE_FX_PRESETS,
  defaultAudioDsp,
  defaultColorGrade,
  defaultMask,
  defaultTransform,
  defaultVfx,
} from '../lib/presets';
import { VIDEO_FRAME_PRESETS } from '../lib/videoFrames';
import { formatKeycapFromEvent } from '../lib/shortcuts';
import { useEditorStore } from '../store/editorStore';
import { toast, useUiStore, type InspectorTab } from '../store/uiStore';
import { ClipEffectLayers, ProjectEffectLayers } from './EffectLayersPanel';
import { listClipEffects } from '../lib/clipEffects';
import { MotionPanel } from './MotionPanel';
import { KeyPanel } from './KeyPanel';
import { TrackObjectButton } from './TrackObjectButton';
import { FONT_LIBRARY } from '../lib/fonts';
import { TEXT_EFFECTS } from '../lib/textEffects';
import { autoTransformKeyframes, canEditVisualAt, clipTime, evaluateTransform, frameTolerance } from '../lib/keyframes';
import { evaluateMaskAtTime } from '../lib/compositor';
import { useT } from '../i18n';

export interface InspectorPanelProps {
  compact?: boolean;
}

type LucideIconComponent = LucideIcons.LucideIcon;

function getLucideIcon(name: string): LucideIconComponent {
  const map = LucideIcons as unknown as Record<string, LucideIconComponent | undefined>;
  return map[name] ?? LucideIcons.Layers;
}

const FONT_FAMILIES = FONT_LIBRARY;

const BLEND_MODES: Array<{ value: BlendMode; label: string }> = [
  { value: 'source-over', label: 'Normal' },
  { value: 'screen', label: 'Screen' },
  { value: 'multiply', label: 'Multiply' },
  { value: 'overlay', label: 'Overlay' },
  { value: 'lighten', label: 'Lighten' },
  { value: 'darken', label: 'Darken' },
  { value: 'soft-light', label: 'Soft Light' },
];

const TEXT_ANIMS: TextAnimationType[] = [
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
];

const MASK_EASINGS: Array<{ value: MaskEasing; label: Record<Lang, string> }> = [
  { value: 'ease-in-out', label: { pt: 'Suave (Ease In-Out)', en: 'Smooth (Ease In-Out)', es: 'Suave (Ease In-Out)' } },
  { value: 'linear', label: { pt: 'Linear (Constante)', en: 'Linear (Constant)', es: 'Lineal (Constante)' } },
  { value: 'ease-out', label: { pt: 'Desacelerar (Ease Out)', en: 'Decelerate (Ease Out)', es: 'Desacelerar (Ease Out)' } },
  { value: 'spring', label: { pt: 'Elástico (Spring)', en: 'Spring Bounce', es: 'Elástico (Spring)' } },
];

const FOCUS_RING_SWATCHES = ['#fbbf24', '#38bdf8', '#f43f5e', '#10b981', '#a855f7', '#ffffff'];

const KEYCAP_THEMES: Array<{
  id: KeycapTheme;
  label: Record<Lang, string>;
}> = [
  { id: 'dark-mech', label: { pt: 'Mecânico Dark', en: 'Dark Mech', es: 'Mecánico Dark' } },
  { id: 'apple-light', label: { pt: 'Apple Light', en: 'Apple Light', es: 'Apple Light' } },
  { id: 'glass', label: { pt: 'Vidro Glass', en: 'Frosted Glass', es: 'Cristal Glass' } },
  { id: 'neon-cyber', label: { pt: 'Neon Cyber', en: 'Neon Cyber', es: 'Neón Cyber' } },
];

function getInspectorKeycapStyle(theme: KeycapTheme): React.CSSProperties {
  switch (theme) {
    case 'apple-light':
      return {
        background: 'linear-gradient(180deg, #ffffff 0%, #e2e8f0 100%)',
        color: '#0f172a',
        border: '1px solid #cbd5e1',
        boxShadow: '0 3px 0 #94a3b8, 0 5px 10px rgba(0,0,0,0.35)',
      };
    case 'glass':
      return {
        background: 'linear-gradient(180deg, rgba(255,255,255,0.24) 0%, rgba(148,163,184,0.14) 100%)',
        color: '#f8fafc',
        border: '1px solid rgba(255,255,255,0.42)',
        boxShadow: '0 3px 0 rgba(15,23,42,0.55), 0 6px 12px rgba(0,0,0,0.35)',
      };
    case 'neon-cyber':
      return {
        background: 'linear-gradient(180deg, #172554 0%, #090d1f 100%)',
        color: '#67e8f9',
        border: '1px solid #22d3ee',
        boxShadow: '0 3px 0 #0e7490, 0 0 12px rgba(34,211,238,0.45)',
      };
    case 'dark-mech':
    default:
      return {
        background: 'linear-gradient(180deg, #334155 0%, #1e293b 55%, #0f172a 100%)',
        color: '#f8fafc',
        border: '1px solid #475569',
        boxShadow: '0 3px 0 #020617, 0 5px 10px rgba(0,0,0,0.5)',
      };
  }
}

const SPEED_PRESETS = [0.25, 0.5, 1, 1.5, 2, 4];

const EQ_BAND_LABELS = ['60Hz', '230Hz', '910Hz', '3.6k', '14k'];

const LOCAL_STRINGS: Record<string, Record<Lang, string>> = {
  projectBg: { pt: 'Cor de Fundo', en: 'Background Color', es: 'Color de Fondo' },
  clipsTracks: { pt: 'Clipes / Pistas', en: 'Clips / Tracks', es: 'Clips / Pistas' },
  tipsTitle: { pt: 'Dicas Rápidas do Estúdio', en: 'Quick Studio Tips', es: 'Consejos Rápidos' },
  tip1: {
    pt: 'Clique em um clipe na linha do tempo para ajustar cor, máscara, áudio DSP e velocidade.',
    en: 'Click any clip on the timeline to adjust color, mask, audio DSP, and speed.',
    es: 'Haz clic en un clip de la línea de tiempo para ajustar color, máscara, audio DSP y velocidad.',
  },
  tip2: {
    pt: 'Dê dois cliques em qualquer controle deslizante para restaurar o valor padrão.',
    en: 'Double-click any slider to reset it back to its default value.',
    es: 'Haz doble clic en cualquier deslizador para restaurar su valor por defecto.',
  },
  tip3: {
    pt: 'Use a tecla Espaço para reproduzir e S para cortar o clipe exatamente na agulha.',
    en: 'Press Space to play/pause and S to split the clip right at the playhead.',
    es: 'Usa Espacio para reproducir y S para cortar el clip justo en el cabezal.',
  },
  transitionIn: { pt: 'Transição de Entrada', en: 'Transition In', es: 'Transición de Entrada' },
  transitionOut: { pt: 'Transição de Saída', en: 'Transition Out', es: 'Transición de Salida' },
  noiseRack: { pt: 'Redutor de Ruído & Voz', en: 'Noise Reduction & Voice', es: 'Reductor de Ruido y Voz' },
  dynamicsRack: { pt: 'Dinâmica & Espaço', en: 'Dynamics & Space', es: 'Dinámica y Espacio' },
  masterMix: { pt: 'Mixagem & Envelope', en: 'Mix & Envelope', es: 'Mezcla y Envolvente' },
  transparent: { pt: 'Transparente', en: 'Transparent', es: 'Transparente' },
  tabTransform: { pt: 'Transf.', en: 'Transf.', es: 'Transf.' },
  tabColor: { pt: 'Cor', en: 'Color', es: 'Color' },
  tabMask: { pt: 'Máscara', en: 'Mask', es: 'Máscara' },
  tabVfx: { pt: 'VFX', en: 'VFX', es: 'VFX' },
  tabMotion: { pt: 'Animar', en: 'Animate', es: 'Animar' },
  tabKey: { pt: 'Chroma', en: 'Chroma', es: 'Chroma' },
  fontEffects: { pt: 'Efeitos de Fonte', en: 'Font Effects', es: 'Efectos de Fuente' },
  effectColor: { pt: 'Cor do efeito', en: 'Effect color', es: 'Color del efecto' },
  tabStyle: { pt: 'Estilo', en: 'Style', es: 'Estilo' },
  tabAudio: { pt: 'Áudio', en: 'Audio', es: 'Audio' },
  tabSpeed: { pt: 'Veloc.', en: 'Speed', es: 'Veloc.' },
  reversed: { pt: 'Invertido', en: 'Reversed', es: 'Invertido' },
  normalDir: { pt: 'Normal', en: 'Normal', es: 'Normal' },
  kindVideo: { pt: 'Vídeo', en: 'Video', es: 'Video' },
  kindImage: { pt: 'Imagem', en: 'Image', es: 'Imagen' },
  kindAudio: { pt: 'Áudio', en: 'Audio', es: 'Audio' },
  kindVoiceover: { pt: 'Narração', en: 'Voiceover', es: 'Narración' },
  kindSfx: { pt: 'SFX', en: 'SFX', es: 'SFX' },
  kindText: { pt: 'Texto', en: 'Text', es: 'Texto' },
  kindSubtitle: { pt: 'Legenda', en: 'Subtitle', es: 'Subtítulo' },
  kindSticker: { pt: 'Sticker', en: 'Sticker', es: 'Sticker' },
  kindIcon: { pt: 'Ícone', en: 'Icon', es: 'Ícono' },
  kindShape: { pt: 'Forma', en: 'Shape', es: 'Forma' },
  kindDrawing: { pt: 'Desenho', en: 'Drawing', es: 'Dibujo' },
  kindEffect: { pt: 'Camada de Efeito', en: 'Effect Layer', es: 'Capa de Efecto' },
  focusMasksTitle: { pt: 'Máscaras de Foco & Destaque', en: 'Focus & Spotlight Masks', es: 'Máscaras de Enfoque' },
  focusBadge: { pt: 'FOCO', en: 'FOCUS', es: 'FOCO' },
  classicMasksTitle: { pt: 'Máscaras Clássicas', en: 'Classic Masks', es: 'Máscaras Clásicas' },
  focusSettingsTitle: { pt: 'Destaque de Foco', en: 'Focus Highlight Controls', es: 'Controles de Enfoque' },
  dimOutside: { pt: 'Escurecer Fundo', en: 'Dim Outside', es: 'Oscurecer Fondo' },
  ringColor: { pt: 'Cor do Anel', en: 'Ring Color', es: 'Color del Anillo' },
  ringWidth: { pt: 'Espessura do Anel', en: 'Ring Width', es: 'Grosor del Anillo' },
  kfBoxTitle: { pt: 'Animação por Keyframes', en: 'Keyframe Animation', es: 'Animación por Keyframes' },
  autoKfLabel: { pt: 'Auto-Keyframe Dinâmico', en: 'Dynamic Auto-Keyframe', es: 'Auto-Keyframe Dinámico' },
  autoKfHint: {
    pt: 'Mova a agulha na timeline e arraste a máscara no vídeo ou nos controles — os keyframes são criados sozinhos!',
    en: 'Move the timeline playhead and drag the mask on the video or sliders — keyframes are created automatically!',
    es: 'Mueve el cabezal en la línea de tiempo y arrastra la máscara en el video o controles — ¡los keyframes se crean solos!',
  },
  kfAdd: { pt: '+ Keyframe', en: '+ Keyframe', es: '+ Keyframe' },
  kfRemove: { pt: 'Remover', en: 'Remove', es: 'Quitar' },
  kfClear: { pt: 'Limpar', en: 'Clear', es: 'Limpiar' },
  kfEasing: { pt: 'Curva / Easing', en: 'Easing Curve', es: 'Curva / Easing' },
  kfPresetsTitle: {
    pt: 'Movimentos Inteligentes (1-Clique)',
    en: 'Smart Motion Presets (1-Click)',
    es: 'Movimientos Inteligentes (1-Clic)',
  },
  kfAddedToast: { pt: 'Keyframe salvo!', en: 'Keyframe saved!', es: '¡Keyframe guardado!' },
  kfClearedToast: { pt: 'Keyframes limpos.', en: 'Keyframes cleared.', es: 'Keyframes eliminados.' },
  shapeLabelField: { pt: 'Texto / Atalho', en: 'Text / Shortcut', es: 'Texto / Atajo' },
  keycapThemeField: { pt: 'Tema das Teclas', en: 'Keycap Theme', es: 'Tema de Teclas' },
  clickRippleToggle: { pt: 'Onda de Clique', en: 'Click Ripple Wave', es: 'Onda de Clic' },
  appliedTo: { pt: 'Aplicado em', en: 'Applied to', es: 'Aplicado en' },
};

interface SliderRowProps {
  label: string;
  value: number;
  display: string;
  min: number;
  max: number;
  step?: number;
  defaultValue?: number;
  onChange: (v: number) => void;
}

const SliderRow: React.FC<SliderRowProps> = ({
  label,
  value,
  display,
  min,
  max,
  step = 1,
  defaultValue,
  onChange,
}) => (
  <div className="slider-row">
    <div className="slider-head">
      <span>{label}</span>
      <span>{display}</span>
    </div>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
      onDoubleClick={() => {
        if (defaultValue !== undefined) onChange(defaultValue);
      }}
    />
  </div>
);

interface ToggleRowProps {
  label: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}

const ToggleRow: React.FC<ToggleRowProps> = ({ label, checked, onChange }) => (
  <button
    type="button"
    aria-pressed={checked}
    onClick={() => onChange(!checked)}
    style={{
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
      width: '100%',
      padding: '6px 8px',
      borderRadius: 8,
      background: checked
        ? 'color-mix(in srgb, var(--accent) 14%, var(--panel-2))'
        : 'var(--panel-2)',
      border: checked ? '1px solid var(--accent)' : '1px solid var(--border)',
      fontSize: 11.5,
      fontWeight: 600,
      textAlign: 'left',
      color: checked ? 'var(--text)' : 'var(--text-muted)',
      transition: 'all 0.14s ease',
    }}
  >
    <span>{label}</span>
    <span
      style={{
        width: 30,
        height: 16,
        borderRadius: 99,
        background: checked ? 'var(--accent)' : 'var(--border-strong)',
        position: 'relative',
        flexShrink: 0,
        transition: 'background 0.15s',
      }}
    >
      <span
        style={{
          position: 'absolute',
          top: 2,
          left: checked ? 16 : 2,
          width: 12,
          height: 12,
          borderRadius: '50%',
          background: '#fff',
          transition: 'left 0.15s',
        }}
      />
    </span>
  </button>
);

export const InspectorPanel: React.FC<InspectorPanelProps> = ({ compact = false }) => {
  const { t, lang } = useT();
  const tl = (k: keyof typeof LOCAL_STRINGS) => LOCAL_STRINGS[k]?.[lang] ?? LOCAL_STRINGS[k]?.pt ?? k;

  const inspectorTab = useUiStore((s) => s.inspectorTab);
  const setInspectorTab = useUiStore((s) => s.setInspectorTab);

  const project = useEditorStore((s) => s.project);
  const selectedClipId = useEditorStore((s) => s.selectedClipId);
  const setPlayhead = useEditorStore((s) => s.setPlayhead);
  const setAspectRatio = useEditorStore((s) => s.setAspectRatio);
  const updateClip = useEditorStore((s) => s.updateClip);
  const updateClipTransform = useEditorStore((s) => s.updateClipTransform);
  const updateClipPanZoom = useEditorStore((s) => s.updateClipPanZoom);
  const applyPanZoomPreset = useEditorStore((s) => s.applyPanZoomPreset);
  const updateClipColor = useEditorStore((s) => s.updateClipColor);
  const updateClipMask = useEditorStore((s) => s.updateClipMask);
  const upsertMaskKeyframe = useEditorStore((s) => s.upsertMaskKeyframe);
  const deleteMaskKeyframe = useEditorStore((s) => s.deleteMaskKeyframe);
  const clearMaskKeyframes = useEditorStore((s) => s.clearMaskKeyframes);
  const applyMaskMotionPreset = useEditorStore((s) => s.applyMaskMotionPreset);
  const updateClipVfx = useEditorStore((s) => s.updateClipVfx);
  const updateClipTransition = useEditorStore((s) => s.updateClipTransition);
  const updateClipAudio = useEditorStore((s) => s.updateClipAudio);
  const updateClipText = useEditorStore((s) => s.updateClipText);
  const updateClipIcon = useEditorStore((s) => s.updateClipIcon);
  const updateClipShape = useEditorStore((s) => s.updateClipShape);
  const duplicateClip = useEditorStore((s) => s.duplicateClip);
  const deleteClip = useEditorStore((s) => s.deleteClip);
  const freezeFrameAtPlayhead = useEditorStore((s) => s.freezeFrameAtPlayhead);
  const detachAudio = useEditorStore((s) => s.detachAudio);
  const reverseClip = useEditorStore((s) => s.reverseClip);
  const getTotalDuration = useEditorStore((s) => s.getTotalDuration);
  const workspaceMode = useEditorStore((s) => s.settings.mode);
  const setMode = useEditorStore((s) => s.setMode);

  const clip: TimelineClip | undefined = useMemo(
    () => project.clips.find((c) => c.id === selectedClipId),
    [project.clips, selectedClipId],
  );

  const [capturingKeycap, setCapturingKeycap] = useState(false);

  useEffect(() => {
    setCapturingKeycap(false);
  }, [selectedClipId]);

  useEffect(() => {
    if (!capturingKeycap || !clip || clip.shapeStyle?.shape !== 'keycap-combo') return;
    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') {
        setCapturingKeycap(false);
        return;
      }
      const formatted = formatKeycapFromEvent(e, lang);
      if (formatted) {
        updateClipShape(clip.id, { label: formatted });
        setCapturingKeycap(false);
        toast(
          lang === 'en'
            ? `Captured: ${formatted}`
            : lang === 'es'
              ? `Capturado: ${formatted}`
              : `Atalho capturado: ${formatted}`,
          'ok'
        );
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [capturingKeycap, clip, lang, updateClipShape]);

  const isVisual = Boolean(
    clip && !['audio', 'voiceover', 'sfx', 'effect'].includes(clip.kind),
  );
  const isEffect = clip?.kind === 'effect';
  const hasAudio = Boolean(
    clip && ['video', 'audio', 'voiceover', 'sfx'].includes(clip.kind),
  );
  const hasStyleEditor = Boolean(
    clip && ['text', 'subtitle', 'icon', 'shape'].includes(clip.kind),
  );

  const availableTabs = useMemo(() => {
    const list: Array<{ id: InspectorTab; label: string; icon: LucideIconComponent }> = [];
    if (clip) {
      const count = listClipEffects(clip, lang).length;
      list.push({ id: 'layers', label: count ? `${t('fx.tab')} ${count}` : t('fx.tab'), icon: Layers });
    }
    if (isVisual) {
      list.push({ id: 'transform', label: tl('tabTransform'), icon: Move });
      list.push({ id: 'motion', label: tl('tabMotion'), icon: Sparkles });
    }
    if (hasStyleEditor) {
      list.push({ id: 'text', label: tl('tabStyle'), icon: Type });
    }
    if (isVisual) {
      list.push({ id: 'color', label: tl('tabColor'), icon: Palette });
      list.push({ id: 'mask', label: tl('tabMask'), icon: Scissors });
      if (clip && (clip.kind === 'video' || clip.kind === 'image')) {
        list.push({ id: 'key', label: tl('tabKey'), icon: Pipette });
      }
      list.push({ id: 'vfx', label: tl('tabVfx'), icon: Wand2 });
    }
    if (clip?.kind === 'effect') {
      list.push({ id: 'vfx', label: tl('tabVfx'), icon: Wand2 });
    }
    if (hasAudio) {
      list.push({ id: 'audio', label: tl('tabAudio'), icon: Volume2 });
    }
    if (clip) {
      list.push({ id: 'speed', label: tl('tabSpeed'), icon: Gauge });
    }
    return list;
  }, [clip, isVisual, hasAudio, hasStyleEditor, lang]);

  // Keep inspectorTab valid whenever selected clip kind changes
  useEffect(() => {
    if (!clip || availableTabs.length === 0) return;
    if (!availableTabs.some((tb) => tb.id === inspectorTab)) {
      if (hasStyleEditor) {
        setInspectorTab('text');
      } else if (hasAudio && !isVisual) {
        setInspectorTab('audio');
      } else {
        setInspectorTab(availableTabs[0].id);
      }
    }
  }, [clip?.id, availableTabs, inspectorTab, hasStyleEditor, hasAudio, isVisual, setInspectorTab]);

  const effectiveTab: InspectorTab = availableTabs.some((tb) => tb.id === inspectorTab)
    ? inspectorTab
    : availableTabs[0]?.id ?? 'transform';
  const playhead = useEditorStore(state =>
    clip && (effectiveTab === 'mask' || effectiveTab === 'transform' && !state.playing) ? state.playhead : 0,
  );
  const transform = clip ? evaluateTransform(clip, clipTime(clip, playhead)) : defaultTransform();
  const transformKey = clip?.transformKeyframes?.find(key =>
    Math.abs(key.time - clipTime(clip, playhead)) < frameTolerance(project.fps),
  );

  // =================== NO CLIP SELECTED: PROJECT SUMMARY ===================
  if (!clip) {
    const totalDur = getTotalDuration();
    return (
      <aside className="inspector-panel" style={compact ? { height: '100%' } : undefined}>
        <div className="panel-header">
          <h3>
            <Sliders size={14} style={{ color: 'var(--accent)' }} />
            {t('utilities.projectStats')}
          </h3>
        </div>
        <div className="inspector-body" style={compact ? { padding: 10 } : undefined}>
          <ProjectEffectLayers />
          <div className="prop-group">
            <div className="prop-group-title">
              <span>{project.name}</span>
              <span style={{ color: 'var(--accent)' }}>{project.aspectRatio}</span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, fontSize: 11.5 }}>
              <div style={{ padding: '7px 9px', borderRadius: 8, background: 'var(--panel-2)', border: '1px solid var(--border)' }}>
                <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>{t('media.resolution')}</div>
                <div style={{ fontWeight: 700, fontFamily: 'JetBrains Mono, monospace' }}>
                  {project.width}×{project.height}
                </div>
              </div>
              <div style={{ padding: '7px 9px', borderRadius: 8, background: 'var(--panel-2)', border: '1px solid var(--border)' }}>
                <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>{t('media.fps')}</div>
                <div style={{ fontWeight: 700, fontFamily: 'JetBrains Mono, monospace' }}>
                  {project.fps} fps
                </div>
              </div>
              <div style={{ padding: '7px 9px', borderRadius: 8, background: 'var(--panel-2)', border: '1px solid var(--border)' }}>
                <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>{tl('clipsTracks')}</div>
                <div style={{ fontWeight: 700 }}>
                  {project.clips.length} / {project.tracks.length}
                </div>
              </div>
              <div style={{ padding: '7px 9px', borderRadius: 8, background: 'var(--panel-2)', border: '1px solid var(--border)' }}>
                <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>{t('media.duration')}</div>
                <div style={{ fontWeight: 700, fontFamily: 'JetBrains Mono, monospace' }}>
                  {totalDur.toFixed(1)}s
                </div>
              </div>
            </div>

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '6px 9px',
                borderRadius: 8,
                background: 'var(--panel-2)',
                border: '1px solid var(--border)',
                fontSize: 11.5,
              }}
            >
              <span style={{ color: 'var(--text-muted)' }}>{tl('projectBg')}</span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontFamily: 'JetBrains Mono, monospace', fontSize: 11 }}>
                <span
                  style={{
                    width: 14,
                    height: 14,
                    borderRadius: 4,
                    background: project.backgroundColor,
                    border: '1px solid var(--border-strong)',
                  }}
                />
                {project.backgroundColor}
              </span>
            </div>
          </div>

          {/* Quick Aspect Ratio Switch */}
          <div className="prop-group">
            <div className="prop-group-title">{t('topbar.aspectRatio')}</div>
            <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
              {ASPECT_RATIOS.map((ar) => (
                <button
                  key={ar.id}
                  className={`btn sm ${project.aspectRatio === ar.id ? 'primary' : ''}`}
                  style={{ flex: '1 1 auto' }}
                  onClick={() => setAspectRatio(ar.id)}
                >
                  {ar.label}
                </button>
              ))}
            </div>
          </div>

          {/* Studio Tips */}
          <div className="prop-group">
            <div className="prop-group-title">
              <span>{tl('tipsTitle')}</span>
              <Clapperboard size={12} style={{ color: 'var(--gold)' }} />
            </div>
            <p style={{ margin: 0, fontSize: 11.5, color: 'var(--text-muted)', lineHeight: 1.45 }}>
              • {tl('tip1')}
            </p>
            <p style={{ margin: 0, fontSize: 11.5, color: 'var(--text-muted)', lineHeight: 1.45 }}>
              • {tl('tip2')}
            </p>
            <p style={{ margin: 0, fontSize: 11.5, color: 'var(--text-muted)', lineHeight: 1.45 }}>
              • {tl('tip3')}
            </p>
          </div>
        </div>
      </aside>
    );
  }

  const kindLabelMap: Record<TimelineClip['kind'], string> = {
    video: tl('kindVideo'),
    image: tl('kindImage'),
    audio: tl('kindAudio'),
    voiceover: tl('kindVoiceover'),
    sfx: tl('kindSfx'),
    text: tl('kindText'),
    subtitle: tl('kindSubtitle'),
    sticker: tl('kindSticker'),
    icon: tl('kindIcon'),
    shape: tl('kindShape'),
    drawing: tl('kindDrawing'),
    effect: tl('kindEffect'),
  };

  const colorFields: Array<{
    key: keyof Omit<ColorGrade, 'presetId'>;
    labelKey: string;
    min: number;
    max: number;
    unit?: string;
  }> = [
    { key: 'exposure', labelKey: 'filters.exposure', min: -100, max: 100 },
    { key: 'contrast', labelKey: 'filters.contrast', min: -100, max: 100 },
    { key: 'saturation', labelKey: 'filters.saturation', min: -100, max: 100 },
    { key: 'temperature', labelKey: 'filters.temperature', min: -100, max: 100 },
    { key: 'tint', labelKey: 'filters.tint', min: -100, max: 100 },
    { key: 'highlights', labelKey: 'filters.highlights', min: -100, max: 100 },
    { key: 'shadows', labelKey: 'filters.shadows', min: -100, max: 100 },
    { key: 'vibrance', labelKey: 'filters.vibrance', min: -100, max: 100 },
    { key: 'vignette', labelKey: 'filters.vignette', min: 0, max: 100, unit: '%' },
    { key: 'sharpen', labelKey: 'filters.sharpen', min: 0, max: 100, unit: '%' },
    { key: 'hue', labelKey: 'filters.hue', min: -180, max: 180, unit: '°' },
    { key: 'grain', labelKey: 'filters.grain', min: 0, max: 100, unit: '%' },
  ];

  const handleSpeedChange = (nextSpeed: number) => {
    const clamped = Math.max(0.1, Math.min(8, Number(nextSpeed.toFixed(2))));
    const baseSource = clip.sourceDuration || clip.duration * clip.speed;
    const newDuration = Math.max(0.2, Number((baseSource / clamped).toFixed(2)));
    updateClip(clip.id, { speed: clamped, duration: newDuration }, false);
  };

  if (workspaceMode === 'simple') {
    return (
      <aside className="inspector-panel" style={compact ? { height: '100%' } : undefined}>
        <div className="panel-header" style={{ gap: 6 }}>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--gold)', textTransform: 'uppercase' }}>
              Modo Simples · Ajustes Rápidos
            </div>
            <div style={{ fontWeight: 700, fontSize: 12.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {clip.name}
            </div>
          </div>
          <button
            className="icon-btn"
            style={{ width: 28, height: 28, color: '#fda4af' }}
            title={t('timeline.delete')}
            onClick={() => {
              deleteClip(clip.id);
              toast(t('toast.clipDeleted'), 'info');
            }}
          >
            <Trash2 size={13} />
          </button>
        </div>

        <div className="inspector-body">
          {clip.textStyle && (
            <div className="prop-group">
              <div className="prop-group-title">Texto</div>
              <textarea
                className="textarea"
                rows={2}
                value={clip.textStyle.text}
                onChange={(e) => updateClipText(clip.id, { text: e.target.value })}
              />
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <input
                  type="color"
                  value={clip.textStyle.color}
                  onChange={(e) => updateClipText(clip.id, { color: e.target.value })}
                  style={{ width: 32, height: 28, border: 'none', background: 'transparent' }}
                />
                <div style={{ flex: 1 }}>
                  <SliderRow
                    label="Tamanho"
                    value={clip.textStyle.fontSize}
                    display={`${clip.textStyle.fontSize}px`}
                    min={16}
                    max={120}
                    step={1}
                    defaultValue={48}
                    onChange={(fontSize) => updateClipText(clip.id, { fontSize })}
                  />
                </div>
              </div>
            </div>
          )}

          {isVisual && (
            <div className="prop-group">
              <div className="prop-group-title">Enquadramento & Pan/Zoom</div>
              <SliderRow
                label="Zoom / Escala"
                value={clip.transform.scale}
                display={`${Math.round(clip.transform.scale * 100)}%`}
                min={0.25}
                max={3}
                step={0.02}
                defaultValue={1}
                onChange={(scale) => updateClipTransform(clip.id, { scale })}
              />
              <SliderRow
                label="Rotação"
                value={clip.transform.rotation}
                display={`${Math.round(clip.transform.rotation)}°`}
                min={-180}
                max={180}
                step={1}
                defaultValue={0}
                onChange={(rotation) => updateClipTransform(clip.id, { rotation })}
              />
              {(clip.kind === 'video' || clip.kind === 'image') && (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 5, marginTop: 2 }}>
                  {PAN_ZOOM_PRESETS.slice(0, 6).map((pz) => (
                    <button
                      key={pz.id}
                      type="button"
                      className={`btn sm ${(clip.panZoom?.presetId ?? 'none') === pz.id ? 'primary' : ''}`}
                      style={{ fontSize: 10.5, padding: '5px 6px' }}
                      onClick={() => applyPanZoomPreset(clip.id, pz.id)}
                    >
                      {pz.name[lang] ?? pz.name.pt}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {hasAudio && (
            <div className="prop-group">
              <div className="prop-group-title">Áudio & Voz</div>
              <SliderRow
                label="Volume"
                value={clip.audio.volume}
                display={`${Math.round(clip.audio.volume * 100)}%`}
                min={0}
                max={2}
                step={0.05}
                defaultValue={1}
                onChange={(volume) => updateClipAudio(clip.id, { volume, muted: false })}
              />
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 5 }}>
                {VOICE_FX_PRESETS.slice(0, 4).map((vfx) => (
                  <button
                    key={vfx.id}
                    type="button"
                    className="btn sm"
                    style={{ fontSize: 10.5 }}
                    onClick={() => {
                      updateClipAudio(clip.id, vfx.dsp);
                      toast(`Voz: ${vfx.name[lang] ?? vfx.name.pt}`, 'ok');
                    }}
                  >
                    {vfx.name[lang] ?? vfx.name.pt}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="prop-group">
            <div className="prop-group-title">Velocidade</div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 5 }}>
              {[0.5, 1, 1.5, 2].map((sp) => (
                <button
                  key={sp}
                  type="button"
                  className={`btn sm ${Math.abs(clip.speed - sp) < 0.05 ? 'primary' : ''}`}
                  onClick={() => handleSpeedChange(sp)}
                >
                  {sp}×
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            className="btn sm block"
            style={{ borderColor: 'var(--accent)', color: 'var(--accent)' }}
            onClick={() => setMode('pro')}
          >
            Abrir Modo Pro (Máscaras, Keyframes, EQ & Cor)
          </button>
        </div>
      </aside>
    );
  }

  return (
    <aside className="inspector-panel" style={compact ? { height: '100%' } : undefined}>
      {/* Clip Header */}
      <div className="panel-header" style={{ gap: 6 }}>
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span
              style={{
                padding: '2px 6px',
                borderRadius: 6,
                fontSize: 9.5,
                fontWeight: 800,
                textTransform: 'uppercase',
                background: 'color-mix(in srgb, var(--accent) 18%, var(--panel-2))',
                color: 'var(--accent)',
                flexShrink: 0,
              }}
            >
              {kindLabelMap[clip.kind]}
            </span>
            <input
              value={clip.name}
              onChange={(e) => updateClip(clip.id, { name: e.target.value }, false)}
              style={{
                background: 'transparent',
                border: 'none',
                outline: 'none',
                fontWeight: 700,
                fontSize: 12.5,
                minWidth: 0,
                width: '100%',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
              aria-label={t('inspector.clipName')}
            />
          </div>
        </div>
        <div style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
          <button
            className="icon-btn"
            style={{ width: 28, height: 28 }}
            title={t('timeline.duplicate')}
            onClick={() => {
              duplicateClip(clip.id);
              toast(t('toast.clipDuplicated'), 'ok');
            }}
          >
            <Copy size={13} />
          </button>
          <button
            className="icon-btn"
            style={{ width: 28, height: 28, color: '#fda4af' }}
            title={t('timeline.delete')}
            onClick={() => {
              deleteClip(clip.id);
              toast(t('toast.clipDeleted'), 'info');
            }}
          >
            <Trash2 size={13} />
          </button>
        </div>
      </div>

      {/* Contextual Tabs */}
      <div className="inspector-tabs">
        {availableTabs.map((tab) => {
          const IconComp = tab.icon;
          return (
            <button
              key={tab.id}
              className={effectiveTab === tab.id ? 'active' : ''}
              onClick={() => setInspectorTab(tab.id)}
            >
              <IconComp size={12} />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Inspector Tab Body */}
      <div className="inspector-body" style={compact ? { padding: 10, gap: 10 } : undefined}>
        {/* ===================== EFFECT LAYERS ===================== */}
        {effectiveTab === 'layers' && <ClipEffectLayers clip={clip} />}

        {/* ===================== TRANSFORM ===================== */}
        {effectiveTab === 'transform' && isVisual && (
          <>
            <div className="prop-group">
              <div className="prop-group-title">
                <span>{t('inspector.transform')}</span>
                <button
                  className="link-btn"
                  style={{ fontSize: 10.5, color: 'var(--accent)' }}
                  onClick={() => updateClip(clip.id, { transform: defaultTransform(), transformKeyframes: [] })}
                >
                  <RotateCcw size={11} /> {t('common.reset')}
                </button>
              </div>

              <ToggleRow
                label="Auto-Keyframe"
                checked={autoTransformKeyframes(clip)}
                onChange={autoTransformKeyframe => updateClip(clip.id, { autoTransformKeyframe })}
              />
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <button type="button" className="btn sm" disabled={!canEditVisualAt(clip, playhead) || Boolean(transformKey)}
                  onClick={() => updateClipTransform(clip.id, {}, true)}>
                  {tl('kfAdd')}
                </button>
                <button type="button" className="btn sm" disabled={!transformKey || !canEditVisualAt(clip, playhead)}
                  onClick={() => transformKey && useEditorStore.getState().deleteTransformKeyframe(clip.id, transformKey.time)}>
                  {tl('kfRemove')}
                </button>
              </div>

              <SliderRow
                label={t('inspector.posX')}
                value={transform.x}
                display={`${transform.x.toFixed(0)}%`}
                min={-100}
                max={100}
                defaultValue={0}
                onChange={(x) => updateClipTransform(clip.id, { x })}
              />
              <SliderRow
                label={t('inspector.posY')}
                value={transform.y}
                display={`${transform.y.toFixed(0)}%`}
                min={-100}
                max={100}
                defaultValue={0}
                onChange={(y) => updateClipTransform(clip.id, { y })}
              />
              <SliderRow
                label={t('inspector.scale')}
                value={transform.scale}
                display={`${Math.round(transform.scale * 100)}%`}
                min={0.05}
                max={4}
                step={0.01}
                defaultValue={1}
                onChange={(scale) => updateClipTransform(clip.id, { scale })}
              />
              <SliderRow
                label={t('inspector.rotation')}
                value={transform.rotation}
                display={`${transform.rotation.toFixed(0)}°`}
                min={-360}
                max={360}
                defaultValue={0}
                onChange={(rotation) => updateClipTransform(clip.id, { rotation })}
              />
              <SliderRow
                label={t('inspector.opacity')}
                value={transform.opacity}
                display={`${Math.round(transform.opacity * 100)}%`}
                min={0}
                max={1}
                step={0.01}
                defaultValue={1}
                onChange={(opacity) => updateClipTransform(clip.id, { opacity })}
              />

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, marginTop: 2 }}>
                <button
                  className={`btn sm ${clip.transform.flipH ? 'primary' : ''}`}
                  onClick={() => updateClipTransform(clip.id, { flipH: !clip.transform.flipH })}
                >
                  <FlipHorizontal2 size={13} /> {t('inspector.flipH').split(' ')[0]} H
                </button>
                <button
                  className={`btn sm ${clip.transform.flipV ? 'primary' : ''}`}
                  onClick={() => updateClipTransform(clip.id, { flipV: !clip.transform.flipV })}
                >
                  <FlipVertical2 size={13} /> {t('inspector.flipV').split(' ')[0]} V
                </button>
              </div>

              <div className="field" style={{ marginBottom: 0, marginTop: 2 }}>
                <label>{t('inspector.blendMode')}</label>
                <select
                  className="select"
                  style={{ padding: '6px 8px', fontSize: 11.5 }}
                  value={clip.transform.blendMode}
                  onChange={(e) =>
                    updateClipTransform(clip.id, { blendMode: e.target.value as BlendMode })
                  }
                >
                  {BLEND_MODES.map((bm) => (
                    <option key={bm.value} value={bm.value}>
                      {bm.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Smart Pan & Zoom Studio */}
            {(clip.kind === 'video' || clip.kind === 'image') && (
              <div className="prop-group">
                <div className="prop-group-title">
                  <span>Pan & Zoom Inteligente</span>
                  <span style={{ fontSize: 10, color: clip.panZoom?.enabled ? 'var(--gold)' : 'var(--text-muted)' }}>
                    {clip.panZoom?.enabled ? 'ATIVO' : 'OFF'}
                  </span>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 5 }}>
                  {PAN_ZOOM_PRESETS.map((pz) => {
                    const active = (clip.panZoom?.presetId ?? 'none') === pz.id;
                    return (
                      <button
                        key={pz.id}
                        type="button"
                        className={`btn sm ${active ? 'primary' : ''}`}
                        style={{ justifyContent: 'space-between', fontSize: 10.5, padding: '5px 7px' }}
                        onClick={() => {
                          applyPanZoomPreset(clip.id, pz.id);
                          toast(`Pan/Zoom: ${pz.name[lang] ?? pz.name.pt}`, 'ok');
                        }}
                      >
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {pz.name[lang] ?? pz.name.pt}
                        </span>
                        <span style={{ opacity: 0.75, fontSize: 9.5 }}>{pz.badge}</span>
                      </button>
                    );
                  })}
                </div>
                {clip.panZoom?.enabled && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 4 }}>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                      <SliderRow
                        label="Escala Início"
                        value={clip.panZoom.startScale}
                        display={`${Math.round(clip.panZoom.startScale * 100)}%`}
                        min={0.5}
                        max={2.5}
                        step={0.02}
                        defaultValue={1}
                        onChange={(startScale) => updateClipPanZoom(clip.id, { startScale, presetId: 'custom' })}
                      />
                      <SliderRow
                        label="Escala Fim"
                        value={clip.panZoom.endScale}
                        display={`${Math.round(clip.panZoom.endScale * 100)}%`}
                        min={0.5}
                        max={2.5}
                        step={0.02}
                        defaultValue={1.3}
                        onChange={(endScale) => updateClipPanZoom(clip.id, { endScale, presetId: 'custom' })}
                      />
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                      <SliderRow
                        label="Pan X Início"
                        value={clip.panZoom.startX}
                        display={`${Math.round(clip.panZoom.startX)}%`}
                        min={-45}
                        max={45}
                        step={1}
                        defaultValue={0}
                        onChange={(startX) => updateClipPanZoom(clip.id, { startX, presetId: 'custom' })}
                      />
                      <SliderRow
                        label="Pan X Fim"
                        value={clip.panZoom.endX}
                        display={`${Math.round(clip.panZoom.endX)}%`}
                        min={-45}
                        max={45}
                        step={1}
                        defaultValue={0}
                        onChange={(endX) => updateClipPanZoom(clip.id, { endX, presetId: 'custom' })}
                      />
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                      <SliderRow
                        label="Pan Y Início"
                        value={clip.panZoom.startY}
                        display={`${Math.round(clip.panZoom.startY)}%`}
                        min={-45}
                        max={45}
                        step={1}
                        defaultValue={0}
                        onChange={(startY) => updateClipPanZoom(clip.id, { startY, presetId: 'custom' })}
                      />
                      <SliderRow
                        label="Pan Y Fim"
                        value={clip.panZoom.endY}
                        display={`${Math.round(clip.panZoom.endY)}%`}
                        min={-45}
                        max={45}
                        step={1}
                        defaultValue={0}
                        onChange={(endY) => updateClipPanZoom(clip.id, { endY, presetId: 'custom' })}
                      />
                    </div>
                    <select
                      className="select"
                      style={{ padding: '5px 8px', fontSize: 11 }}
                      value={clip.panZoom.easing}
                      onChange={(e) =>
                        updateClipPanZoom(clip.id, { easing: e.target.value as MaskEasing })
                      }
                    >
                      <option value="ease-in-out">Curva: Suave (Ease In-Out)</option>
                      <option value="linear">Curva: Constante (Linear)</option>
                      <option value="ease-out">Curva: Desacelerar (Ease Out)</option>
                      <option value="spring">Curva: Elástica Dinâmica (Spring)</option>
                    </select>
                  </div>
                )}
              </div>
            )}

            {/* Timing Box */}
            <div className="prop-group">
              <div className="prop-group-title">{t('inspector.timing')}</div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                <div className="field" style={{ marginBottom: 0 }}>
                  <label>{t('inspector.start')}</label>
                  <input
                    className="input"
                    type="number"
                    step={0.1}
                    min={0}
                    style={{ padding: '5px 8px', fontSize: 11.5 }}
                    value={Number(clip.start.toFixed(2))}
                    onChange={(e) =>
                      updateClip(clip.id, { start: Math.max(0, Number(e.target.value) || 0) }, false)
                    }
                  />
                </div>
                <div className="field" style={{ marginBottom: 0 }}>
                  <label>{t('inspector.duration')}</label>
                  <input
                    className="input"
                    type="number"
                    step={0.1}
                    min={0.15}
                    style={{ padding: '5px 8px', fontSize: 11.5 }}
                    value={Number(clip.duration.toFixed(2))}
                    onChange={(e) =>
                      updateClip(
                        clip.id,
                        { duration: Math.max(0.15, Number(e.target.value) || 0.2) },
                        false,
                      )
                    }
                  />
                </div>
              </div>
            </div>
          </>
        )}

        {/* ===================== COLOR GRADING ===================== */}
        {effectiveTab === 'motion' && isVisual && <MotionPanel clip={clip} />}

        {effectiveTab === 'key' && (clip.kind === 'video' || clip.kind === 'image') && <KeyPanel clip={clip} />}

        {effectiveTab === 'color' && isVisual && (
          <div className="prop-group">
            <div className="prop-group-title">
              <span>{t('filters.adjustments')}</span>
              <button
                className="link-btn"
                style={{ fontSize: 10.5, color: 'var(--accent)' }}
                onClick={() => updateClipColor(clip.id, defaultColorGrade())}
              >
                <RotateCcw size={11} /> {t('filters.reset')}
              </button>
            </div>

            {colorFields.map((f) => {
              const val = clip.color[f.key];
              return (
                <SliderRow
                  key={f.key}
                  label={t(f.labelKey)}
                  value={val}
                  display={`${val > 0 && f.min < 0 ? '+' : ''}${val}${f.unit ?? ''}`}
                  min={f.min}
                  max={f.max}
                  defaultValue={0}
                  onChange={(next) =>
                    updateClipColor(clip.id, {
                      [f.key]: next,
                      presetId: 'custom',
                    })
                  }
                />
              );
            })}
          </div>
        )}

        {/* ===================== MASK ===================== */}
        {effectiveTab === 'mask' && isVisual && (() => {
          const focusMasks = MASK_PRESETS.filter((m) => m.isFocus);
          const classicMasks = MASK_PRESETS.filter((m) => !m.isFocus);
          const isFocusMask = clip.mask.shape.startsWith('focus-');
          const keyframes = (clip.mask.keyframes ?? []).filter(key => key.time >= 0 && key.time <= clip.duration).sort((a, b) => a.time - b.time);
          const safeDur = Math.max(0.05, clip.duration);
          const localTime = Math.max(0, Math.min(safeDur, playhead - clip.start));
          const playheadPct = (localTime / safeDur) * 100;
          const nearKf = keyframes.find((kf) => Math.abs(kf.time - localTime) < frameTolerance(project.fps));
          const prevKf = [...keyframes].reverse().find((kf) => kf.time < localTime - frameTolerance(project.fps));
          const nextKf = keyframes.find((kf) => kf.time > localTime + frameTolerance(project.fps));
          const activeEasing: MaskEasing =
            nearKf?.easing ?? keyframes[keyframes.length - 1]?.easing ?? 'ease-in-out';

          const renderMaskCard = (m: (typeof MASK_PRESETS)[number]) => {
            const active = clip.mask.shape === m.id;
            return (
              <button
                key={m.id}
                type="button"
                className={`fx-card ${active ? 'active' : ''}`}
                onClick={() =>
                  updateClipMask(clip.id, {
                    shape: m.id,
                    ...(m.isFocus
                      ? {
                          dimOutside: clip.mask.dimOutside ?? 68,
                          ringColor: clip.mask.ringColor ?? '#fbbf24',
                          ringWidth: clip.mask.ringWidth ?? 4,
                        }
                      : {}),
                  })
                }
              >
                <div
                  className="fx-thumb"
                  style={{
                    aspectRatio: '16 / 9',
                    background: '#080c17',
                    display: 'grid',
                    placeItems: 'center',
                    position: 'relative',
                  }}
                >
                  {m.isFocus && (
                    <div
                      className="mini-scene"
                      style={{
                        opacity: 0.25,
                        filter: 'brightness(0.45)',
                      }}
                    />
                  )}
                  <div
                    className="mini-scene"
                    style={{
                      clipPath: m.clipPath === 'none' ? undefined : m.clipPath,
                      transition: 'clip-path 0.2s ease',
                    }}
                  />
                  <svg
                    viewBox="0 0 100 100"
                    preserveAspectRatio="none"
                    style={{
                      position: 'relative',
                      zIndex: 3,
                      width: '100%',
                      height: '100%',
                      pointerEvents: 'none',
                    }}
                  >
                    <path
                      d={m.svgPath}
                      fill="none"
                      stroke={active ? '#f5b942' : m.isFocus ? '#fbbf24' : 'rgba(255,255,255,0.55)'}
                      strokeWidth={active ? 3.2 : m.isFocus ? 2.4 : 1.8}
                      strokeDasharray={m.id === 'none' ? '4 4' : undefined}
                    />
                  </svg>
                  {m.isFocus && (
                    <span
                      style={{
                        position: 'absolute',
                        top: 4,
                        right: 4,
                        zIndex: 4,
                        padding: '1px 5px',
                        borderRadius: 4,
                        fontSize: 8.5,
                        fontWeight: 900,
                        letterSpacing: 0.4,
                        background: 'rgba(251, 191, 36, 0.24)',
                        border: '1px solid rgba(251, 191, 36, 0.65)',
                        color: '#fde047',
                      }}
                    >
                      {tl('focusBadge')}
                    </span>
                  )}
                </div>
                <div className="fx-label">
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {m.name[lang]}
                  </span>
                </div>
              </button>
            );
          };

          return (
            <>
              {/* 4 Featured Focus & Highlight Masks */}
              <div
                className="prop-group"
                style={{
                  borderColor: isFocusMask ? 'rgba(251, 191, 36, 0.48)' : undefined,
                  background: isFocusMask
                    ? 'color-mix(in srgb, #f59e0b 6%, var(--panel))'
                    : undefined,
                }}
              >
                <div className="prop-group-title">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, color: 'var(--gold)' }}>
                    <Focus size={12} />
                    {tl('focusMasksTitle')}
                  </span>
                  <button
                    type="button"
                    className="link-btn"
                    style={{ fontSize: 10.5, color: 'var(--accent)' }}
                    onClick={() => updateClip(clip.id, { mask: defaultMask() })}
                  >
                    <RotateCcw size={11} /> {t('common.reset')}
                  </button>
                </div>

                <div className="card-grid-2">
                  {focusMasks.map(renderMaskCard)}
                </div>
              </div>

              {/* 10 Classic Masks */}
              <div className="prop-group">
                <div className="prop-group-title">
                  <span>{tl('classicMasksTitle')}</span>
                  <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>{classicMasks.length}</span>
                </div>
                <div className="card-grid-2">
                  {classicMasks.map(renderMaskCard)}
                </div>
              </div>

              {clip.mask.shape !== 'none' && (
                <>
                  {/* Dedicated Focus Highlight Sliders (for focus-* masks) */}
                  {isFocusMask && (
                    <div
                      className="prop-group"
                      style={{
                        borderColor: 'rgba(251, 191, 36, 0.42)',
                        background: 'color-mix(in srgb, #fbbf24 7%, var(--panel))',
                      }}
                    >
                      <div className="prop-group-title">
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, color: 'var(--gold)' }}>
                          <Crosshair size={12} />
                          {tl('focusSettingsTitle')}
                        </span>
                      </div>

                      <SliderRow
                        label={tl('dimOutside')}
                        value={clip.mask.dimOutside ?? 68}
                        display={`${clip.mask.dimOutside ?? 68}%`}
                        min={0}
                        max={95}
                        defaultValue={68}
                        onChange={(dimOutside) => updateClipMask(clip.id, { dimOutside })}
                      />

                      <div className="field" style={{ marginBottom: 0 }}>
                        <label>{tl('ringColor')}</label>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                          {FOCUS_RING_SWATCHES.map((sw) => {
                            const active = (clip.mask.ringColor ?? '#fbbf24').toLowerCase() === sw.toLowerCase();
                            return (
                              <button
                                key={sw}
                                type="button"
                                onClick={() => updateClipMask(clip.id, { ringColor: sw })}
                                style={{
                                  width: 20,
                                  height: 20,
                                  borderRadius: '50%',
                                  background: sw,
                                  border: active ? '2px solid var(--accent)' : '1px solid var(--border-strong)',
                                  boxShadow: active ? `0 0 8px ${sw}` : undefined,
                                }}
                              />
                            );
                          })}
                          <input
                            type="color"
                            value={clip.mask.ringColor ?? '#fbbf24'}
                            onChange={(e) => updateClipMask(clip.id, { ringColor: e.target.value })}
                            style={{
                              width: 28,
                              height: 22,
                              borderRadius: 6,
                              border: '1px solid var(--border)',
                              background: 'transparent',
                              cursor: 'pointer',
                            }}
                          />
                        </div>
                      </div>

                      <SliderRow
                        label={tl('ringWidth')}
                        value={clip.mask.ringWidth ?? 4}
                        display={`${clip.mask.ringWidth ?? 4}px`}
                        min={0}
                        max={12}
                        defaultValue={4}
                        onChange={(ringWidth) => updateClipMask(clip.id, { ringWidth })}
                      />
                    </div>
                  )}

                  {/* Mask Geometry Sliders (live-evaluated at current playhead for dynamic keyframes) */}
                  {(() => {
                    const lt = Math.max(0, Math.min(clip.duration, playhead - clip.start));
                    const evalMask = evaluateMaskAtTime(clip.mask, lt);
                    const mx = Math.round(evalMask.x);
                    const my = Math.round(evalMask.y);
                    const ms = Math.round(evalMask.scale);
                    const mr = Math.round(evalMask.rotation);
                    const mf = Math.round(evalMask.feather);
                    return (
                      <div className="prop-group">
                        <SliderRow
                          label={t('masks.posX')}
                          value={mx}
                          display={`${mx}%`}
                          min={0}
                          max={100}
                          defaultValue={50}
                          onChange={(x) => updateClipMask(clip.id, { x })}
                        />
                        <SliderRow
                          label={t('masks.posY')}
                          value={my}
                          display={`${my}%`}
                          min={0}
                          max={100}
                          defaultValue={50}
                          onChange={(y) => updateClipMask(clip.id, { y })}
                        />
                        <SliderRow
                          label={t('masks.scale')}
                          value={ms}
                          display={`${ms}%`}
                          min={10}
                          max={200}
                          defaultValue={100}
                          onChange={(scale) => updateClipMask(clip.id, { scale })}
                        />
                        <SliderRow
                          label={t('masks.rotation')}
                          value={mr}
                          display={`${mr}°`}
                          min={-180}
                          max={180}
                          defaultValue={0}
                          onChange={(rotation) => updateClipMask(clip.id, { rotation })}
                        />
                        <SliderRow
                          label={t('masks.feather')}
                          value={mf}
                          display={`${mf}%`}
                          min={0}
                          max={100}
                          defaultValue={0}
                          onChange={(feather) => updateClipMask(clip.id, { feather })}
                        />
                        <ToggleRow
                          label={t('masks.invert')}
                          checked={clip.mask.invert}
                          onChange={(invert) => updateClipMask(clip.id, { invert })}
                        />
                      </div>
                    );
                  })()}

                  {clip.kind === 'video' && <TrackObjectButton clip={clip} />}

                  {/* Dynamic Keyframe Animation Studio Box */}
                  <div
                    className="prop-group"
                    style={{
                      borderColor: keyframes.length > 0 ? 'rgba(245, 185, 66, 0.45)' : undefined,
                    }}
                  >
                    <div className="prop-group-title">
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                        <span style={{ color: '#fbbf24', fontSize: 12 }}>◆</span>
                        {tl('kfBoxTitle')}
                      </span>
                      <span
                        style={{
                          padding: '1px 6px',
                          borderRadius: 99,
                          fontSize: 9.5,
                          fontWeight: 800,
                          fontFamily: 'JetBrains Mono, monospace',
                          background: keyframes.length > 0 ? 'rgba(251,191,36,0.2)' : 'var(--panel-2)',
                          color: keyframes.length > 0 ? '#fde047' : 'var(--text-muted)',
                        }}
                      >
                        {keyframes.length} KF
                      </span>
                    </div>

                    <ToggleRow
                      label={tl('autoKfLabel')}
                      checked={clip.mask.autoKeyframe ?? true}
                      onChange={(autoKeyframe) => updateClipMask(clip.id, { autoKeyframe })}
                    />
                    <p style={{ margin: 0, fontSize: 10.5, color: 'var(--text-muted)', lineHeight: 1.4 }}>
                      {tl('autoKfHint')}
                    </p>

                    {/* Interactive Keyframe Mini-Timeline */}
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          fontSize: 9.5,
                          fontFamily: 'JetBrains Mono, monospace',
                          color: 'var(--text-muted)',
                        }}
                      >
                        <span>0.00s</span>
                        <span style={{ color: 'var(--accent)', fontWeight: 700 }}>
                          {localTime.toFixed(2)}s
                        </span>
                        <span>{safeDur.toFixed(2)}s</span>
                      </div>

                      <div
                        role="slider"
                        aria-label="Mask Keyframe Mini-Timeline"
                        aria-valuemin={0}
                        aria-valuemax={Number(safeDur.toFixed(2))}
                        aria-valuenow={Number(localTime.toFixed(2))}
                        tabIndex={0}
                        onClick={(e) => {
                          const rect = e.currentTarget.getBoundingClientRect();
                          const pct = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
                          setPlayhead(clip.start + pct * safeDur);
                        }}
                        style={{
                          position: 'relative',
                          height: 30,
                          borderRadius: 8,
                          background: '#080c17',
                          border: '1px solid var(--border)',
                          cursor: 'pointer',
                          overflow: 'visible',
                        }}
                      >
                        {/* Center horizontal guide rail */}
                        <div
                          style={{
                            position: 'absolute',
                            left: 8,
                            right: 8,
                            top: '50%',
                            height: 2,
                            transform: 'translateY(-50%)',
                            borderRadius: 99,
                            background: 'rgba(148,163,184,0.28)',
                          }}
                        />

                        {/* Active Playhead Indicator Line */}
                        <div
                          style={{
                            position: 'absolute',
                            top: 2,
                            bottom: 2,
                            left: `calc(${playheadPct}% - 1px)`,
                            width: 2,
                            background: 'var(--accent)',
                            boxShadow: '0 0 8px var(--accent)',
                            pointerEvents: 'none',
                            zIndex: 2,
                          }}
                        />

                        {/* Golden Diamond Keyframe Markers */}
                        {keyframes.map((kf) => {
                          const pct = Math.max(0, Math.min(100, (kf.time / safeDur) * 100));
                          const isNear = nearKf?.id === kf.id;
                          return (
                            <button
                              key={kf.id}
                              type="button"
                              title={`◆ ${kf.time.toFixed(2)}s (${kf.easing})`}
                              onClick={(e) => {
                                e.stopPropagation();
                                setPlayhead(clip.start + kf.time);
                              }}
                              style={{
                                position: 'absolute',
                                top: '50%',
                                left: `${pct}%`,
                                transform: 'translate(-50%, -50%)',
                                width: 16,
                                height: 16,
                                padding: 0,
                                border: 'none',
                                background: 'transparent',
                                color: isNear ? '#fef08a' : '#f59e0b',
                                fontSize: isNear ? 14 : 12,
                                lineHeight: 1,
                                textShadow: isNear
                                  ? '0 0 10px rgba(254, 240, 138, 0.95)'
                                  : '0 0 6px rgba(245, 158, 11, 0.7)',
                                cursor: 'pointer',
                                zIndex: 3,
                                display: 'grid',
                                placeItems: 'center',
                              }}
                            >
                              ◆
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Keyframe Action Row */}
                    <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', alignItems: 'center' }}>
                      <button
                        type="button"
                        className="btn sm primary"
                        style={{ flex: '1 1 auto', fontSize: 10.5 }}
                        disabled={!canEditVisualAt(clip, playhead)}
                        onClick={() => {
                          upsertMaskKeyframe(clip.id);
                          toast(tl('kfAddedToast'), 'ok');
                        }}
                      >
                        <Plus size={11} /> Keyframe
                      </button>
                      <button
                        type="button"
                        className="icon-btn"
                        style={{ width: 26, height: 26, opacity: prevKf ? 1 : 0.4 }}
                        disabled={!prevKf}
                        title="◀"
                        onClick={() => {
                          if (prevKf) setPlayhead(clip.start + prevKf.time);
                        }}
                      >
                        <ChevronLeft size={13} />
                      </button>
                      <button
                        type="button"
                        className="icon-btn"
                        style={{ width: 26, height: 26, opacity: nextKf ? 1 : 0.4 }}
                        disabled={!nextKf}
                        title="▶"
                        onClick={() => {
                          if (nextKf) setPlayhead(clip.start + nextKf.time);
                        }}
                      >
                        <ChevronRight size={13} />
                      </button>
                      <button
                        type="button"
                        className="btn sm"
                        style={{ fontSize: 10.5, opacity: nearKf ? 1 : 0.45 }}
                        disabled={!nearKf}
                        onClick={() => {
                          if (nearKf) deleteMaskKeyframe(clip.id, nearKf.id);
                        }}
                      >
                        {tl('kfRemove')}
                      </button>
                      <button
                        type="button"
                        className="btn sm danger"
                        style={{ fontSize: 10.5, opacity: keyframes.length > 0 ? 1 : 0.45 }}
                        disabled={keyframes.length === 0}
                        onClick={() => {
                          clearMaskKeyframes(clip.id);
                          toast(tl('kfClearedToast'), 'info');
                        }}
                      >
                        {tl('kfClear')}
                      </button>
                    </div>

                    {/* Easing Selector */}
                    <div className="field" style={{ marginBottom: 0 }}>
                      <label>{tl('kfEasing')}</label>
                      <select
                        className="select"
                        style={{ padding: '6px 8px', fontSize: 11.5 }}
                        value={activeEasing}
                        onChange={(e) => {
                          const easing = e.target.value as MaskEasing;
                          upsertMaskKeyframe(clip.id, nearKf ? nearKf.time : localTime, { easing });
                        }}
                      >
                        {MASK_EASINGS.map((es) => (
                          <option key={es.value} value={es.value}>
                            {es.label[lang]}
                          </option>
                        ))}
                      </select>
                    </div>

                    {/* 1-Click Smart Motion Presets */}
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 5, marginTop: 2 }}>
                      <div style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--text-muted)' }}>
                        {tl('kfPresetsTitle')}
                      </div>
                      <div className="card-grid-2">
                        {MASK_MOTION_PRESETS.map((preset) => (
                          <button
                            key={preset.id}
                            type="button"
                            className="btn sm"
                            style={{
                              justifyContent: 'flex-start',
                              gap: 6,
                              padding: '6px 8px',
                              fontSize: 10.5,
                              overflow: 'hidden',
                            }}
                            title={preset.description[lang]}
                            onClick={() => {
                              applyMaskMotionPreset(clip.id, preset.id);
                              toast(`${preset.name[lang]} · ${tl('appliedTo')} ${clip.name}`, 'ok');
                            }}
                          >
                            <span
                              style={{
                                width: 7,
                                height: 7,
                                borderRadius: '50%',
                                background: preset.accentColor,
                                flexShrink: 0,
                              }}
                            />
                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {preset.name[lang]}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                  <MotionPanel clip={clip} target="mask" />
                </>
              )}
            </>
          );
        })()}

        {/* ===================== VFX & TRANSITIONS ===================== */}
        {effectiveTab === 'vfx' && (isVisual || isEffect) && (
          <>
            <div className="prop-group">
              <div className="prop-group-title">
                <span>{t('vfx.title')}</span>
                <button
                  className="link-btn"
                  style={{ fontSize: 10.5, color: 'var(--accent)' }}
                  onClick={() => updateClipVfx(clip.id, defaultVfx())}
                >
                  <RotateCcw size={11} /> {t('common.reset')}
                </button>
              </div>

              <select
                className="select"
                style={{ padding: '6px 8px', fontSize: 12 }}
                value={clip.vfx.type}
                onChange={(e) => {
                  const nextType = e.target.value as VfxType;
                  const preset = VFX_PRESETS.find((v) => v.id === nextType);
                  updateClipVfx(clip.id, {
                    type: nextType,
                    intensity: preset?.defaultIntensity ?? 55,
                    speed: preset?.defaultSpeed ?? 1,
                  });
                }}
              >
                {VFX_PRESETS.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name[lang]}
                  </option>
                ))}
              </select>

              {clip.vfx.type !== 'none' && (
                <>
                  <div className={`fx-thumb vfx-${clip.vfx.type}`} style={{ borderRadius: 8, height: 66 }}>
                    <div className="mini-scene" />
                  </div>
                  <SliderRow
                    label={t('vfx.intensity')}
                    value={clip.vfx.intensity}
                    display={`${clip.vfx.intensity}%`}
                    min={0}
                    max={100}
                    defaultValue={55}
                    onChange={(intensity) => updateClipVfx(clip.id, { intensity })}
                  />
                  <SliderRow
                    label={t('vfx.speed')}
                    value={clip.vfx.speed}
                    display={`${clip.vfx.speed.toFixed(1)}x`}
                    min={0.2}
                    max={3.0}
                    step={0.1}
                    defaultValue={1}
                    onChange={(speed) => updateClipVfx(clip.id, { speed })}
                  />
                </>
              )}
            </div>

            {/* Transition In */}
            <div className="prop-group">
              <div className="prop-group-title">{tl('transitionIn')}</div>
              <select
                className="select"
                style={{ padding: '6px 8px', fontSize: 12 }}
                value={clip.transitionIn.type}
                onChange={(e) => {
                  const type = e.target.value as TransitionType;
                  const preset = TRANSITION_PRESETS.find((tr) => tr.id === type);
                  updateClipTransition(clip.id, 'in', {
                    type,
                    duration: type === 'none' ? 0 : preset?.defaultDuration || 0.55,
                  });
                }}
              >
                {TRANSITION_PRESETS.map((tr) => (
                  <option key={tr.id} value={tr.id}>
                    {tr.name[lang]}
                  </option>
                ))}
              </select>
              {clip.transitionIn.type !== 'none' && (
                <SliderRow
                  label={t('transitions.duration')}
                  value={clip.transitionIn.duration}
                  display={`${clip.transitionIn.duration.toFixed(2)}s`}
                  min={0.15}
                  max={3.0}
                  step={0.05}
                  defaultValue={0.55}
                  onChange={(duration) => updateClipTransition(clip.id, 'in', { duration })}
                />
              )}
            </div>

            {/* Transition Out */}
            <div className="prop-group">
              <div className="prop-group-title">{tl('transitionOut')}</div>
              <select
                className="select"
                style={{ padding: '6px 8px', fontSize: 12 }}
                value={clip.transitionOut.type}
                onChange={(e) => {
                  const type = e.target.value as TransitionType;
                  const preset = TRANSITION_PRESETS.find((tr) => tr.id === type);
                  updateClipTransition(clip.id, 'out', {
                    type,
                    duration: type === 'none' ? 0 : preset?.defaultDuration || 0.55,
                  });
                }}
              >
                {TRANSITION_PRESETS.map((tr) => (
                  <option key={tr.id} value={tr.id}>
                    {tr.name[lang]}
                  </option>
                ))}
              </select>
              {clip.transitionOut.type !== 'none' && (
                <SliderRow
                  label={t('transitions.duration')}
                  value={clip.transitionOut.duration}
                  display={`${clip.transitionOut.duration.toFixed(2)}s`}
                  min={0.15}
                  max={3.0}
                  step={0.05}
                  defaultValue={0.55}
                  onChange={(duration) => updateClipTransition(clip.id, 'out', { duration })}
                />
              )}
            </div>
          </>
        )}

        {/* ===================== TEXT / SUBTITLE / ICON / SHAPE EDITOR ===================== */}
        {effectiveTab === 'text' && hasStyleEditor && (
          <>
            {/* Text & Subtitle Editor */}
            {(clip.kind === 'text' || clip.kind === 'subtitle') && clip.textStyle && (
              <>
                <div className="prop-group">
                  <div className="prop-group-title">{t('text.content')}</div>
                  <textarea
                    className="textarea"
                    rows={3}
                    value={clip.textStyle.text}
                    placeholder={t('text.placeholder')}
                    onChange={(e) => updateClipText(clip.id, { text: e.target.value })}
                  />

                  <div className="field" style={{ marginBottom: 0 }}>
                    <label>{t('text.font')}</label>
                    <select
                      className="select"
                      style={{ padding: '6px 8px', fontSize: 11.5 }}
                      value={clip.textStyle.fontFamily}
                      onChange={(e) => updateClipText(clip.id, { fontFamily: e.target.value })}
                    >
                      {!FONT_FAMILIES.some((ff) => ff.value === clip.textStyle?.fontFamily) && (
                        <option value={clip.textStyle.fontFamily}>
                          {clip.textStyle.fontFamily.split(',')[0].replace(/'/g, '')}
                        </option>
                      )}
                      {FONT_FAMILIES.map((ff) => (
                        <option key={ff.value} value={ff.value} style={{ fontFamily: ff.value }}>
                          {ff.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <SliderRow
                    label={t('text.fontSize')}
                    value={clip.textStyle.fontSize}
                    display={`${clip.textStyle.fontSize}px`}
                    min={14}
                    max={140}
                    defaultValue={44}
                    onChange={(fontSize) => updateClipText(clip.id, { fontSize })}
                  />
                  <SliderRow
                    label={t('text.fontWeight')}
                    value={clip.textStyle.fontWeight}
                    display={`${clip.textStyle.fontWeight}`}
                    min={400}
                    max={900}
                    step={100}
                    defaultValue={700}
                    onChange={(fontWeight) => updateClipText(clip.id, { fontWeight })}
                  />

                  {/* Alignment */}
                  <div className="segmented" style={{ width: '100%' }}>
                    {(
                      [
                        ['left', AlignLeft],
                        ['center', AlignCenter],
                        ['right', AlignRight],
                      ] as const
                    ).map(([al, IconAl]) => (
                      <button
                        key={al}
                        className={clip.textStyle?.align === al ? 'active' : ''}
                        style={{ flex: 1, justifyContent: 'center' }}
                        onClick={() => updateClipText(clip.id, { align: al })}
                      >
                        <IconAl size={13} />
                      </button>
                    ))}
                  </div>
                </div>

                {/* Font effects */}
                <div className="prop-group">
                  <div className="prop-group-title">
                    <span>{tl('fontEffects')}</span>
                    {clip.textStyle.effect && clip.textStyle.effect !== 'none' && (
                      <input
                        type="color"
                        title={tl('effectColor')}
                        value={clip.textStyle.effectColor || '#22d3ee'}
                        onChange={(e) => updateClipText(clip.id, { effectColor: e.target.value })}
                        style={{ width: 34, height: 22, borderRadius: 6, border: '1px solid var(--border)', background: 'transparent' }}
                      />
                    )}
                  </div>
                  <div className="font-fx-grid">
                    {TEXT_EFFECTS.map((fx) => {
                      const active = (clip.textStyle?.effect || 'none') === fx.id;
                      return (
                        <button
                          key={fx.id}
                          type="button"
                          className={`font-fx-chip ${active ? 'active' : ''}`}
                          title={fx.name[lang]}
                          onClick={() =>
                            updateClipText(clip.id, { effect: fx.id, effectColor: fx.id === 'none' ? undefined : fx.color })
                          }
                        >
                          <span className="font-fx-sample" style={{ ...(fx.css as React.CSSProperties), fontFamily: clip.textStyle?.fontFamily }}>
                            Aa
                          </span>
                          <span className="font-fx-name">
                            {fx.name[lang]}
                            {fx.premium && <span className="motion-pro">✦</span>}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Colors, Stroke & Background Pill */}
                <div className="prop-group">
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 6 }}>
                    <label style={{ fontSize: 10.5, color: 'var(--text-muted)', display: 'flex', flexDirection: 'column', gap: 3 }}>
                      {t('text.color')}
                      <input
                        type="color"
                        value={clip.textStyle.color}
                        onChange={(e) => updateClipText(clip.id, { color: e.target.value })}
                        style={{ width: '100%', height: 28, borderRadius: 6, border: '1px solid var(--border)', background: 'transparent' }}
                      />
                    </label>
                    <label style={{ fontSize: 10.5, color: 'var(--text-muted)', display: 'flex', flexDirection: 'column', gap: 3 }}>
                      {t('text.stroke')}
                      <input
                        type="color"
                        value={clip.textStyle.strokeColor}
                        onChange={(e) => updateClipText(clip.id, { strokeColor: e.target.value })}
                        style={{ width: '100%', height: 28, borderRadius: 6, border: '1px solid var(--border)', background: 'transparent' }}
                      />
                    </label>
                    <label style={{ fontSize: 10.5, color: 'var(--text-muted)', display: 'flex', flexDirection: 'column', gap: 3 }}>
                      {t('text.highlightColor')}
                      <input
                        type="color"
                        value={clip.textStyle.highlightColor || '#ffd166'}
                        onChange={(e) => updateClipText(clip.id, { highlightColor: e.target.value })}
                        style={{ width: '100%', height: 28, borderRadius: 6, border: '1px solid var(--border)', background: 'transparent' }}
                      />
                    </label>
                  </div>

                  <SliderRow
                    label={t('text.strokeWidth')}
                    value={clip.textStyle.strokeWidth}
                    display={`${clip.textStyle.strokeWidth}px`}
                    min={0}
                    max={12}
                    defaultValue={2}
                    onChange={(strokeWidth) => updateClipText(clip.id, { strokeWidth })}
                  />

                  <div style={{ display: 'grid', gridTemplateColumns: '76px 1fr', gap: 8, alignItems: 'center' }}>
                    <label style={{ fontSize: 10.5, color: 'var(--text-muted)', display: 'flex', flexDirection: 'column', gap: 3 }}>
                      {t('text.background')}
                      <input
                        type="color"
                        value={clip.textStyle.bgColor}
                        onChange={(e) => updateClipText(clip.id, { bgColor: e.target.value })}
                        style={{ width: '100%', height: 28, borderRadius: 6, border: '1px solid var(--border)', background: 'transparent' }}
                      />
                    </label>
                    <SliderRow
                      label={t('text.bgOpacity')}
                      value={clip.textStyle.bgOpacity}
                      display={`${Math.round(clip.textStyle.bgOpacity * 100)}%`}
                      min={0}
                      max={1}
                      step={0.05}
                      defaultValue={0.5}
                      onChange={(bgOpacity) => updateClipText(clip.id, { bgOpacity })}
                    />
                  </div>

                  <SliderRow
                    label={t('text.bgRadius')}
                    value={Math.min(48, clip.textStyle.bgRadius)}
                    display={`${clip.textStyle.bgRadius}px`}
                    min={0}
                    max={48}
                    defaultValue={10}
                    onChange={(bgRadius) => updateClipText(clip.id, { bgRadius })}
                  />
                </div>

                {/* Animations */}
                <div className="prop-group">
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                    <div className="field" style={{ marginBottom: 0 }}>
                      <label>{t('text.animIn')}</label>
                      <select
                        className="select"
                        style={{ padding: '5px 7px', fontSize: 11.5 }}
                        value={clip.textStyle.animationIn}
                        onChange={(e) =>
                          updateClipText(clip.id, { animationIn: e.target.value as TextAnimationType })
                        }
                      >
                        {TEXT_ANIMS.map((a) => (
                          <option key={a} value={a}>
                            {a === 'chalk-write'
                              ? 'Giz na Lousa (Escrevendo)'
                              : a === 'brush-write'
                                ? 'Pincel (Escrevendo)'
                                : a === 'handwrite'
                                  ? 'Escrevendo à Mão'
                                  : a === 'marker-write'
                                    ? 'Marca-Texto (Escrevendo)'
                                    : a}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="field" style={{ marginBottom: 0 }}>
                      <label>{t('text.animOut')}</label>
                      <select
                        className="select"
                        style={{ padding: '5px 7px', fontSize: 11.5 }}
                        value={clip.textStyle.animationOut}
                        onChange={(e) =>
                          updateClipText(clip.id, { animationOut: e.target.value as TextAnimationType })
                        }
                      >
                        {TEXT_ANIMS.map((a) => (
                          <option key={a} value={a}>
                            {a}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {(['chalk-write', 'brush-write', 'handwrite', 'marker-write', 'typewriter'] as TextAnimationType[]).includes(
                    clip.textStyle.animationIn
                  ) && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 6 }}>
                      <SliderRow
                        label={
                          lang === 'en'
                            ? 'Writing speed'
                            : lang === 'es'
                              ? 'Velocidad de escritura'
                              : 'Velocidade da escrita'
                        }
                        value={clip.textStyle.writeSpeed ?? 1}
                        display={`${(clip.textStyle.writeSpeed ?? 1).toFixed(2)}×`}
                        min={0.25}
                        max={4}
                        step={0.05}
                        defaultValue={1}
                        onChange={(writeSpeed) => updateClipText(clip.id, { writeSpeed })}
                      />
                      {clip.textStyle.animationIn !== 'typewriter' && (
                        <ToggleRow
                          label={
                            lang === 'en'
                              ? 'Show animated chalk / brush / pen'
                              : lang === 'es'
                                ? 'Mostrar tiza / pincel / pluma animada'
                                : 'Mostrar giz / pincel / caneta escrevendo'
                          }
                          checked={clip.textStyle.showPen ?? true}
                          onChange={(showPen) => updateClipText(clip.id, { showPen })}
                        />
                      )}
                    </div>
                  )}
                </div>
              </>
            )}

            {/* Icon Editor */}
            {clip.kind === 'icon' && clip.iconStyle && (() => {
              const ic = clip.iconStyle;
              const IconPreview = getLucideIcon(ic.iconName);
              const bgRadius =
                ic.bgShape === 'circle'
                  ? '50%'
                  : ic.bgShape === 'pill'
                  ? '999px'
                  : ic.bgShape === 'rounded'
                  ? '14px'
                  : '0px';
              return (
                <div className="prop-group">
                  <div className="prop-group-title">
                    <span>{t('icons.title')}</span>
                    <span style={{ color: 'var(--accent)' }}>{ic.iconName}</span>
                  </div>

                  {/* Live Preview */}
                  <div
                    style={{
                      height: 82,
                      borderRadius: 10,
                      background: '#080c17',
                      border: '1px solid var(--border)',
                      display: 'grid',
                      placeItems: 'center',
                    }}
                  >
                    <div
                      style={{
                        width: ic.bgShape === 'pill' ? 74 : 56,
                        height: 56,
                        borderRadius: bgRadius,
                        background: ic.bgShape === 'none' ? 'transparent' : ic.bgColor,
                        display: 'grid',
                        placeItems: 'center',
                        boxShadow:
                          ic.glowBlur > 0 ? `0 0 ${ic.glowBlur}px ${ic.glowColor}` : undefined,
                      }}
                    >
                      <IconPreview
                        size={30}
                        color={ic.strokeColor}
                        fill={ic.fillColor}
                        strokeWidth={ic.strokeWidth}
                      />
                    </div>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 6 }}>
                    <label style={{ fontSize: 10.5, color: 'var(--text-muted)', display: 'flex', flexDirection: 'column', gap: 3 }}>
                      {t('icons.strokeColor')}
                      <input
                        type="color"
                        value={ic.strokeColor}
                        onChange={(e) => updateClipIcon(clip.id, { strokeColor: e.target.value })}
                        style={{ width: '100%', height: 28, borderRadius: 6, border: '1px solid var(--border)', background: 'transparent' }}
                      />
                    </label>
                    <label style={{ fontSize: 10.5, color: 'var(--text-muted)', display: 'flex', flexDirection: 'column', gap: 3 }}>
                      {t('icons.fillColor')}
                      <div style={{ display: 'flex', gap: 3 }}>
                        <input
                          type="color"
                          value={ic.fillColor === 'transparent' ? '#38bdf8' : ic.fillColor}
                          onChange={(e) => updateClipIcon(clip.id, { fillColor: e.target.value })}
                          style={{ flex: 1, height: 28, borderRadius: 6, border: '1px solid var(--border)', background: 'transparent' }}
                        />
                        <button
                          className="icon-btn"
                          style={{ width: 26, height: 28, fontSize: 10 }}
                          onClick={() =>
                            updateClipIcon(clip.id, {
                              fillColor: ic.fillColor === 'transparent' ? '#38bdf8' : 'transparent',
                            })
                          }
                          title={tl('transparent')}
                        >
                          ∅
                        </button>
                      </div>
                    </label>
                    <label style={{ fontSize: 10.5, color: 'var(--text-muted)', display: 'flex', flexDirection: 'column', gap: 3 }}>
                      {t('icons.bgColor')}
                      <input
                        type="color"
                        value={ic.bgColor}
                        onChange={(e) => updateClipIcon(clip.id, { bgColor: e.target.value })}
                        style={{ width: '100%', height: 28, borderRadius: 6, border: '1px solid var(--border)', background: 'transparent' }}
                      />
                    </label>
                  </div>

                  {/* Background Shape */}
                  <div className="field" style={{ marginBottom: 0 }}>
                    <label>{t('icons.bgShape')}</label>
                    <div className="segmented" style={{ width: '100%' }}>
                      {(['none', 'circle', 'rounded', 'pill'] as IconStyleConfig['bgShape'][]).map((sh) => (
                        <button
                          key={sh}
                          className={ic.bgShape === sh ? 'active' : ''}
                          style={{ flex: 1, justifyContent: 'center', fontSize: 10.5 }}
                          onClick={() => updateClipIcon(clip.id, { bgShape: sh })}
                        >
                          {sh === 'none'
                            ? t('icons.bgNone').split(' ')[0]
                            : sh === 'circle'
                            ? t('icons.bgCircle')
                            : sh === 'rounded'
                            ? 'Box'
                            : t('icons.bgPill')}
                        </button>
                      ))}
                    </div>
                  </div>

                  <SliderRow
                    label={t('icons.strokeWidth')}
                    value={ic.strokeWidth}
                    display={`${ic.strokeWidth.toFixed(1)}px`}
                    min={1}
                    max={4}
                    step={0.25}
                    defaultValue={2}
                    onChange={(strokeWidth) => updateClipIcon(clip.id, { strokeWidth })}
                  />

                  <div style={{ display: 'grid', gridTemplateColumns: '76px 1fr', gap: 8, alignItems: 'center' }}>
                    <label style={{ fontSize: 10.5, color: 'var(--text-muted)', display: 'flex', flexDirection: 'column', gap: 3 }}>
                      {t('icons.glowColor')}
                      <input
                        type="color"
                        value={ic.glowColor === 'transparent' ? '#22d3ee' : ic.glowColor}
                        onChange={(e) => updateClipIcon(clip.id, { glowColor: e.target.value })}
                        style={{ width: '100%', height: 28, borderRadius: 6, border: '1px solid var(--border)', background: 'transparent' }}
                      />
                    </label>
                    <SliderRow
                      label={t('icons.glowBlur')}
                      value={ic.glowBlur}
                      display={`${ic.glowBlur}px`}
                      min={0}
                      max={36}
                      defaultValue={12}
                      onChange={(glowBlur) => updateClipIcon(clip.id, { glowBlur })}
                    />
                  </div>

                  <div className="field" style={{ marginBottom: 0 }}>
                    <label>{t('icons.animation')}</label>
                    <select
                      className="select"
                      style={{ padding: '6px 8px', fontSize: 11.5 }}
                      value={ic.animation}
                      onChange={(e) =>
                        updateClipIcon(clip.id, { animation: e.target.value as TextAnimationType })
                      }
                    >
                      {TEXT_ANIMS.map((a) => (
                        <option key={a} value={a}>
                          {a}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              );
            })()}

            {/* Shape Editor */}
            {clip.kind === 'shape' && clip.shapeStyle && (() => {
              const sh = clip.shapeStyle;
              const shapePreset = SHAPE_PRESETS.find((p) => p.id === sh.shape);
              const isKeycap = sh.shape === 'keycap-combo';
              const isButton = sh.shape === 'button-click';
              const isFrame = sh.shape === 'video-frame';
              const isMouse = sh.shape.startsWith('mouse-');
              const isVectorDrawShape = !isKeycap && !isButton && !isFrame && !isMouse && sh.shape !== 'blur-censor';
              const activeKeycapTheme: KeycapTheme = sh.keycapTheme ?? 'dark-mech';
              const keycapTokens = (sh.label || 'Ctrl+C')
                .split('+')
                .map((p) => p.trim())
                .filter(Boolean);

              return (
                <div className="prop-group">
                  <div className="prop-group-title">
                    <span>{t('shapes.title')}</span>
                    <span style={{ color: 'var(--accent)' }}>
                      {isFrame
                        ? VIDEO_FRAME_PRESETS.find((f) => f.id === sh.frameStyle)?.name[lang] ?? 'Frame'
                        : shapePreset?.name[lang] ?? sh.shape}
                    </span>
                  </div>

                  {/* Live Shape Preview */}
                  {isKeycap ? (
                    <div
                      style={{
                        minHeight: 72,
                        padding: '10px 8px',
                        borderRadius: 10,
                        background: '#080c17',
                        border: '1px solid var(--border)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexWrap: 'wrap',
                        gap: 5,
                        opacity: sh.opacity,
                      }}
                    >
                      {(keycapTokens.length ? keycapTokens : ['Ctrl', 'C']).map((tok, idx) => (
                        <React.Fragment key={`${tok}-${idx}`}>
                          {idx > 0 && (
                            <span style={{ fontSize: 11, fontWeight: 800, color: 'var(--text-muted)' }}>+</span>
                          )}
                          <span
                            style={{
                              ...getInspectorKeycapStyle(activeKeycapTheme),
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              minWidth: 28,
                              height: 28,
                              padding: '0 8px',
                              borderRadius: 6,
                              fontFamily: 'JetBrains Mono, monospace',
                              fontSize: 11,
                              fontWeight: 800,
                            }}
                          >
                            {tok}
                          </span>
                        </React.Fragment>
                      ))}
                    </div>
                  ) : isButton ? (
                    <div
                      style={{
                        height: 72,
                        borderRadius: 10,
                        background: '#080c17',
                        border: '1px solid var(--border)',
                        display: 'grid',
                        placeItems: 'center',
                        opacity: sh.opacity,
                      }}
                    >
                      <span
                        style={{
                          padding: '6px 16px',
                          borderRadius:
                            sh.buttonStyle === 'pill-glow' ||
                            sh.buttonStyle === 'gradient-cta' ||
                            sh.buttonStyle === 'outline-pulse' ||
                            sh.buttonStyle === 'like-btn' ||
                            sh.buttonStyle === 'dislike-btn' ||
                            sh.buttonStyle === 'bell-notify' ||
                            sh.buttonStyle === 'sub-like-bell'
                              ? 999
                              : 8,
                          background:
                            sh.fillColor === 'transparent'
                              ? '#2563eb'
                              : sh.accentColor
                                ? `linear-gradient(135deg, ${sh.fillColor}, ${sh.accentColor})`
                                : sh.fillColor,
                          border: `${Math.min(3, sh.strokeWidth)}px solid ${sh.strokeColor}`,
                          color: sh.textColor || '#ffffff',
                          fontWeight: 800,
                          fontSize: 12,
                        }}
                      >
                        {sh.label || 'Inscreva-se'}
                      </span>
                    </div>
                  ) : isFrame ? (
                    <div
                      style={{
                        height: 68,
                        borderRadius: 10,
                        background: '#080c17',
                        border: `2px solid ${sh.strokeColor}`,
                        boxShadow: `inset 0 0 0 2px ${sh.accentColor || '#38bdf8'}55`,
                        display: 'flex',
                        flexDirection: 'column',
                        justifyContent: 'center',
                        alignItems: 'center',
                        gap: 2,
                        padding: 8,
                        opacity: sh.opacity,
                      }}
                    >
                      <strong style={{ fontSize: 11.5, color: sh.textColor || '#ffffff' }}>
                        {sh.label || 'Frame de Vídeo'}
                      </strong>
                      {sh.sublabel && (
                        <span style={{ fontSize: 9.5, color: sh.accentColor || '#facc15' }}>
                          {sh.sublabel}
                        </span>
                      )}
                    </div>
                  ) : (
                    shapePreset && (
                      <div
                        style={{
                          height: 76,
                          borderRadius: 10,
                          background: '#080c17',
                          border: '1px solid var(--border)',
                          display: 'grid',
                          placeItems: 'center',
                        }}
                      >
                        <svg viewBox="0 0 100 100" width="76" height="60" style={{ opacity: sh.opacity }}>
                          <path
                            d={shapePreset.svgPreview}
                            fill={sh.fillColor}
                            stroke={sh.strokeColor}
                            strokeWidth={sh.strokeWidth}
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </svg>
                      </div>
                    )
                  )}

                  {/* Editable Label / Shortcut for keycap-combo, button-click, video-frame */}
                  {(isKeycap || isButton || isFrame) && (
                    <div className="field" style={{ marginBottom: 0 }}>
                      <label>{isFrame ? (lang === 'en' ? 'Frame Title' : 'Título da Moldura') : tl('shapeLabelField')}</label>
                      <div style={{ display: 'flex', gap: 5 }}>
                        <input
                          className="input"
                          style={{
                            flex: 1,
                            padding: '6px 8px',
                            fontSize: 12,
                            fontFamily: isKeycap ? 'JetBrains Mono, monospace' : undefined,
                            fontWeight: isKeycap ? 700 : 600,
                            borderColor: isKeycap && capturingKeycap ? 'var(--gold)' : undefined,
                          }}
                          value={sh.label ?? (isKeycap ? 'Ctrl+C' : 'Exportar')}
                          onChange={(e) => updateClipShape(clip.id, { label: e.target.value })}
                          placeholder={isKeycap ? 'Ctrl+Shift+S' : 'Exportar'}
                        />
                        {isKeycap && (
                          <button
                            type="button"
                            className={`btn sm ${capturingKeycap ? 'gold' : ''}`}
                            onClick={() => setCapturingKeycap((v) => !v)}
                            title={lang === 'en' ? 'Capture shortcut from keyboard' : 'Capturar atalho do teclado'}
                          >
                            <Keyboard size={12} />
                            {capturingKeycap ? '…' : lang === 'en' ? 'Capture' : 'Capturar'}
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Subtitle / Ticker input for video-frame */}
                  {isFrame && (
                    <>
                      <div className="field" style={{ marginBottom: 0 }}>
                        <label>{lang === 'en' ? 'Subtitle / Ticker' : 'Subtítulo / Legenda'}</label>
                        <input
                          className="input"
                          style={{ padding: '6px 8px', fontSize: 12 }}
                          value={sh.sublabel ?? ''}
                          onChange={(e) => updateClipShape(clip.id, { sublabel: e.target.value })}
                        />
                      </div>
                      <div className="field" style={{ marginBottom: 0 }}>
                        <label>{lang === 'en' ? 'Frame Style' : 'Modelo de Moldura'}</label>
                        <select
                          className="select"
                          style={{ padding: '5px 8px', fontSize: 11.5 }}
                          value={sh.frameStyle || 'news-breaking'}
                          onChange={(e) => {
                            const nextId = e.target.value as VideoFrameStyle;
                            const preset = VIDEO_FRAME_PRESETS.find((f) => f.id === nextId);
                            updateClipShape(clip.id, {
                              frameStyle: nextId,
                              ...(preset
                                ? {
                                    strokeColor: preset.strokeColor,
                                    accentColor: preset.accentColor,
                                    fillColor: preset.fillColor,
                                    textColor: preset.textColor,
                                  }
                                : {}),
                            });
                          }}
                        >
                          {VIDEO_FRAME_PRESETS.map((fp) => (
                            <option key={fp.id} value={fp.id}>
                              {fp.name[lang]}
                            </option>
                          ))}
                        </select>
                      </div>
                    </>
                  )}

                  {/* Animated Button Style & Palettes */}
                  {isButton && (
                    <>
                      <div className="field" style={{ marginBottom: 0 }}>
                        <label>{lang === 'en' ? 'Button Style' : 'Estilo do Botão'}</label>
                        <select
                          className="select"
                          style={{ padding: '5px 8px', fontSize: 11.5 }}
                          value={sh.buttonStyle || 'primary-3d'}
                          onChange={(e) => {
                            const nextId = e.target.value as AnimatedButtonStyle;
                            const preset = ANIMATED_BUTTON_STYLES.find((b) => b.id === nextId);
                            updateClipShape(clip.id, {
                              buttonStyle: nextId,
                              ...(preset
                                ? {
                                    fillColor: preset.defaultFill,
                                    accentColor: preset.defaultAccent,
                                    strokeColor: preset.defaultStroke,
                                    textColor: preset.defaultText,
                                  }
                                : {}),
                            });
                          }}
                        >
                          {ANIMATED_BUTTON_STYLES.map((bs) => (
                            <option key={bs.id} value={bs.id}>
                              {bs.name[lang]}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', alignItems: 'center' }}>
                        {BUTTON_COLOR_PALETTES.map((pal) => (
                          <button
                            key={pal.id}
                            type="button"
                            title={pal.label}
                            onClick={() =>
                              updateClipShape(clip.id, {
                                fillColor: pal.fill,
                                accentColor: pal.accent,
                                strokeColor: pal.stroke,
                                textColor: pal.text,
                              })
                            }
                            style={{
                              width: 19,
                              height: 19,
                              borderRadius: '50%',
                              background: `linear-gradient(135deg, ${pal.fill}, ${pal.accent})`,
                              border: '1px solid var(--border-strong)',
                              cursor: 'pointer',
                            }}
                          />
                        ))}
                      </div>
                    </>
                  )}

                  {/* Keycap Theme Selector for keycap-combo */}
                  {isKeycap && (
                    <div className="field" style={{ marginBottom: 0 }}>
                      <label>{tl('keycapThemeField')}</label>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 5 }}>
                        {KEYCAP_THEMES.map((tm) => (
                          <button
                            key={tm.id}
                            type="button"
                            className={`btn sm ${activeKeycapTheme === tm.id ? 'primary' : ''}`}
                            style={{ justifyContent: 'center', fontSize: 10.5 }}
                            onClick={() => updateClipShape(clip.id, { keycapTheme: tm.id })}
                          >
                            {tm.label[lang]}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Progressive Draw-on-Screen Animation for Vector Shapes */}
                  {isVectorDrawShape && (
                    <>
                      <ToggleRow
                        label={
                          lang === 'en'
                            ? 'Animate drawing progressively on screen'
                            : lang === 'es'
                              ? 'Animar dibujando en pantalla'
                              : 'Desenhar aos poucos na tela'
                        }
                        checked={Boolean(sh.drawReveal)}
                        onChange={(drawReveal) => updateClipShape(clip.id, { drawReveal })}
                      />
                      {sh.drawReveal && (
                        <SliderRow
                          label={
                            lang === 'en'
                              ? 'Drawing speed'
                              : lang === 'es'
                                ? 'Velocidad del dibujo'
                                : 'Velocidade do desenho'
                          }
                          value={sh.drawSpeed ?? 1}
                          display={`${(sh.drawSpeed ?? 1).toFixed(2)}×`}
                          min={0.25}
                          max={4}
                          step={0.05}
                          defaultValue={1}
                          onChange={(drawSpeed) => updateClipShape(clip.id, { drawSpeed })}
                        />
                      )}
                    </>
                  )}

                  {/* Click Ripple Toggle for mouse-* and button-click */}
                  {(isMouse || isButton) && (
                    <ToggleRow
                      label={tl('clickRippleToggle')}
                      checked={sh.clickRipple ?? true}
                      onChange={(clickRipple) => updateClipShape(clip.id, { clickRipple })}
                    />
                  )}

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                    <label style={{ fontSize: 10.5, color: 'var(--text-muted)', display: 'flex', flexDirection: 'column', gap: 3 }}>
                      {t('shapes.strokeColor')}
                      <input
                        type="color"
                        value={sh.strokeColor}
                        onChange={(e) => updateClipShape(clip.id, { strokeColor: e.target.value })}
                        style={{ width: '100%', height: 28, borderRadius: 6, border: '1px solid var(--border)', background: 'transparent' }}
                      />
                    </label>
                    <label style={{ fontSize: 10.5, color: 'var(--text-muted)', display: 'flex', flexDirection: 'column', gap: 3 }}>
                      {t('shapes.fillColor')}
                      <div style={{ display: 'flex', gap: 3 }}>
                        <input
                          type="color"
                          value={sh.fillColor.startsWith('#') ? sh.fillColor : '#38bdf8'}
                          onChange={(e) => updateClipShape(clip.id, { fillColor: e.target.value })}
                          style={{ flex: 1, height: 28, borderRadius: 6, border: '1px solid var(--border)', background: 'transparent' }}
                        />
                        <button
                          className="icon-btn"
                          style={{ width: 26, height: 28, fontSize: 10 }}
                          onClick={() =>
                            updateClipShape(clip.id, {
                              fillColor: sh.fillColor === 'transparent' ? '#38bdf8' : 'transparent',
                            })
                          }
                          title={tl('transparent')}
                        >
                          ∅
                        </button>
                      </div>
                    </label>
                    {(isButton || isFrame) && (
                      <>
                        <label style={{ fontSize: 10.5, color: 'var(--text-muted)', display: 'flex', flexDirection: 'column', gap: 3 }}>
                          {lang === 'en' ? 'Accent Color' : 'Cor Destaque'}
                          <input
                            type="color"
                            value={sh.accentColor || '#38bdf8'}
                            onChange={(e) => updateClipShape(clip.id, { accentColor: e.target.value })}
                            style={{ width: '100%', height: 28, borderRadius: 6, border: '1px solid var(--border)', background: 'transparent' }}
                          />
                        </label>
                        <label style={{ fontSize: 10.5, color: 'var(--text-muted)', display: 'flex', flexDirection: 'column', gap: 3 }}>
                          {lang === 'en' ? 'Text Color' : 'Cor do Texto'}
                          <input
                            type="color"
                            value={sh.textColor || '#ffffff'}
                            onChange={(e) => updateClipShape(clip.id, { textColor: e.target.value })}
                            style={{ width: '100%', height: 28, borderRadius: 6, border: '1px solid var(--border)', background: 'transparent' }}
                          />
                        </label>
                      </>
                    )}
                  </div>

                  <SliderRow
                    label={t('shapes.strokeWidth')}
                    value={sh.strokeWidth}
                    display={`${sh.strokeWidth}px`}
                    min={1}
                    max={16}
                    defaultValue={4}
                    onChange={(strokeWidth) => updateClipShape(clip.id, { strokeWidth })}
                  />
                  <SliderRow
                    label={t('shapes.width')}
                    value={sh.widthPct}
                    display={`${sh.widthPct}%`}
                    min={5}
                    max={100}
                    defaultValue={28}
                    onChange={(widthPct) => updateClipShape(clip.id, { widthPct })}
                  />
                  <SliderRow
                    label={t('shapes.height')}
                    value={sh.heightPct}
                    display={`${sh.heightPct}%`}
                    min={2}
                    max={100}
                    defaultValue={20}
                    onChange={(heightPct) => updateClipShape(clip.id, { heightPct })}
                  />
                  <SliderRow
                    label={t('shapes.opacity')}
                    value={sh.opacity}
                    display={`${Math.round(sh.opacity * 100)}%`}
                    min={0}
                    max={1}
                    step={0.02}
                    defaultValue={1}
                    onChange={(opacity) => updateClipShape(clip.id, { opacity })}
                  />

                  <div className="field" style={{ marginBottom: 0 }}>
                    <label>{t('shapes.animation')}</label>
                    <select
                      className="select"
                      style={{ padding: '6px 8px', fontSize: 11.5 }}
                      value={sh.animation}
                      onChange={(e) =>
                        updateClipShape(clip.id, { animation: e.target.value as TextAnimationType })
                      }
                    >
                      {TEXT_ANIMS.map((a) => (
                        <option key={a} value={a}>
                          {a}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              );
            })()}
          </>
        )}

        {/* ===================== PRO AUDIO DSP RACK ===================== */}
        {effectiveTab === 'audio' && hasAudio && (
          <>
            {/* Efeitos de Voz em 1 Clique (Megafone, Rádio, Caverna, etc.) */}
            <div className="prop-group">
              <div className="prop-group-title">
                <span>Efeitos de Voz (1 Clique)</span>
                <span style={{ fontSize: 10, color: 'var(--gold)' }}>Megafone · Rádio · Caverna</span>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 5 }}>
                {VOICE_FX_PRESETS.map((vfx) => (
                  <button
                    key={vfx.id}
                    type="button"
                    className="btn sm"
                    style={{ justifyContent: 'flex-start', fontSize: 11, padding: '5px 8px' }}
                    onClick={() => {
                      updateClipAudio(clip.id, vfx.dsp);
                      toast(`Efeito de voz: ${vfx.name[lang] ?? vfx.name.pt}`, 'ok');
                    }}
                  >
                    {vfx.name[lang] ?? vfx.name.pt}
                  </button>
                ))}
              </div>
            </div>

            {/* Master & Envelope */}
            <div className="prop-group">
              <div className="prop-group-title">
                <span>{tl('masterMix')}</span>
                <button
                  className="link-btn"
                  style={{ fontSize: 10.5, color: 'var(--accent)' }}
                  onClick={() => updateClipAudio(clip.id, defaultAudioDsp())}
                >
                  <RotateCcw size={11} /> {t('audio.reset')}
                </button>
              </div>

              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <button
                  className={`btn sm ${clip.audio.muted ? 'danger' : ''}`}
                  onClick={() => updateClipAudio(clip.id, { muted: !clip.audio.muted })}
                >
                  {clip.audio.muted ? <VolumeX size={13} /> : <Volume2 size={13} />}
                  {clip.audio.muted ? t('audio.unmute') : t('audio.mute')}
                </button>
                <div style={{ flex: 1 }}>
                  <SliderRow
                    label={t('audio.volume')}
                    value={clip.audio.volume}
                    display={`${Math.round(clip.audio.volume * 100)}%`}
                    min={0}
                    max={2}
                    step={0.02}
                    defaultValue={1}
                    onChange={(volume) => updateClipAudio(clip.id, { volume, muted: false })}
                  />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <SliderRow
                  label={t('audio.fadeIn')}
                  value={clip.audio.fadeIn}
                  display={`${clip.audio.fadeIn.toFixed(1)}s`}
                  min={0}
                  max={5}
                  step={0.1}
                  defaultValue={0}
                  onChange={(fadeIn) => updateClipAudio(clip.id, { fadeIn })}
                />
                <SliderRow
                  label={t('audio.fadeOut')}
                  value={clip.audio.fadeOut}
                  display={`${clip.audio.fadeOut.toFixed(1)}s`}
                  min={0}
                  max={5}
                  step={0.1}
                  defaultValue={0}
                  onChange={(fadeOut) => updateClipAudio(clip.id, { fadeOut })}
                />
              </div>

              <SliderRow
                label={t('audio.pan')}
                value={clip.audio.pan}
                display={
                  clip.audio.pan === 0
                    ? 'C'
                    : clip.audio.pan < 0
                    ? `L ${Math.round(Math.abs(clip.audio.pan) * 100)}%`
                    : `R ${Math.round(clip.audio.pan * 100)}%`
                }
                min={-1}
                max={1}
                step={0.05}
                defaultValue={0}
                onChange={(pan) => updateClipAudio(clip.id, { pan })}
              />
              <SliderRow
                label={t('audio.pitch')}
                value={clip.audio.pitch}
                display={`${clip.audio.pitch > 0 ? '+' : ''}${clip.audio.pitch} st`}
                min={-12}
                max={12}
                step={1}
                defaultValue={0}
                onChange={(pitch) => updateClipAudio(clip.id, { pitch })}
              />
            </div>

            {/* Customizable Noise Reduction Rack */}
            <div className="prop-group">
              <div className="prop-group-title">{tl('noiseRack')}</div>
              <SliderRow
                label={t('audio.noiseReduction')}
                value={clip.audio.noiseReduction}
                display={`${clip.audio.noiseReduction}%`}
                min={0}
                max={100}
                defaultValue={0}
                onChange={(noiseReduction) => updateClipAudio(clip.id, { noiseReduction })}
              />
              <SliderRow
                label={t('audio.noiseThreshold')}
                value={clip.audio.noiseThreshold}
                display={`${clip.audio.noiseThreshold} dB`}
                min={-60}
                max={-10}
                defaultValue={-42}
                onChange={(noiseThreshold) => updateClipAudio(clip.id, { noiseThreshold })}
              />
              <SliderRow
                label={t('audio.highPass')}
                value={clip.audio.highPassHz}
                display={`${clip.audio.highPassHz} Hz`}
                min={0}
                max={400}
                step={5}
                defaultValue={0}
                onChange={(highPassHz) => updateClipAudio(clip.id, { highPassHz })}
              />
              <ToggleRow
                label={t('audio.voiceIsolation')}
                checked={clip.audio.voiceIsolation}
                onChange={(voiceIsolation) => updateClipAudio(clip.id, { voiceIsolation })}
              />
            </div>

            {/* 5-Band Visual Equalizer */}
            <div className="prop-group">
              <div className="prop-group-title">{t('audio.eq')}</div>
              <select
                className="select"
                style={{ padding: '6px 8px', fontSize: 11.5 }}
                value={clip.audio.eqPreset}
                onChange={(e) => {
                  const preset = EQ_PRESETS.find((eq) => eq.id === e.target.value);
                  if (preset) {
                    updateClipAudio(clip.id, {
                      eqPreset: preset.id,
                      eqBands: [...preset.bands] as [number, number, number, number, number],
                    });
                  }
                }}
              >
                {EQ_PRESETS.map((eq) => (
                  <option key={eq.id} value={eq.id}>
                    {eq.name[lang]}
                  </option>
                ))}
                {clip.audio.eqPreset === 'custom' && (
                  <option value="custom">{t('common.custom')}</option>
                )}
              </select>

              <div className="eq-grid">
                {clip.audio.eqBands.map((bandDb, idx) => {
                  const pct = ((bandDb + 12) / 24) * 100;
                  return (
                    <div key={EQ_BAND_LABELS[idx]} className="eq-col">
                      <span style={{ fontFamily: 'JetBrains Mono, monospace', color: 'var(--accent)', fontSize: 9.5 }}>
                        {bandDb > 0 ? `+${bandDb}` : bandDb}
                      </span>
                      <div
                        style={{
                          position: 'relative',
                          width: 24,
                          height: 76,
                          borderRadius: 6,
                          background: 'var(--panel-2)',
                          border: '1px solid var(--border)',
                          display: 'flex',
                          alignItems: 'flex-end',
                          justifyContent: 'center',
                          overflow: 'hidden',
                        }}
                      >
                        <div
                          style={{
                            width: '100%',
                            height: `${pct}%`,
                            background:
                              bandDb >= 0
                                ? 'linear-gradient(0deg, var(--accent), var(--accent-2))'
                                : 'linear-gradient(0deg, #64748b, var(--accent))',
                            opacity: 0.45,
                            pointerEvents: 'none',
                          }}
                        />
                        <input
                          type="range"
                          min={-12}
                          max={12}
                          step={1}
                          value={bandDb}
                          onChange={(e) => {
                            const next = [...clip.audio.eqBands] as [number, number, number, number, number];
                            next[idx] = Number(e.target.value);
                            updateClipAudio(clip.id, { eqBands: next, eqPreset: 'custom' });
                          }}
                          onDoubleClick={() => {
                            const next = [...clip.audio.eqBands] as [number, number, number, number, number];
                            next[idx] = 0;
                            updateClipAudio(clip.id, { eqBands: next, eqPreset: 'custom' });
                          }}
                          style={{
                            position: 'absolute',
                            width: 72,
                            height: 24,
                            transform: 'rotate(-90deg)',
                            transformOrigin: 'center',
                            top: 26,
                            background: 'transparent',
                            margin: 0,
                          }}
                        />
                      </div>
                      <span>{EQ_BAND_LABELS[idx]}</span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Reverb Studio */}
            <div className="prop-group">
              <div className="prop-group-title">{t('audio.reverb')}</div>
              <select
                className="select"
                style={{ padding: '6px 8px', fontSize: 11.5 }}
                value={clip.audio.reverbPreset}
                onChange={(e) => {
                  const reverbPreset = e.target.value as AudioDspConfig['reverbPreset'];
                  updateClipAudio(clip.id, {
                    reverbPreset,
                    reverbMix: reverbPreset === 'none' ? 0 : Math.max(20, clip.audio.reverbMix),
                  });
                }}
              >
                <option value="none">{t('audio.reverbNone')}</option>
                <option value="room">{t('audio.reverbRoom')}</option>
                <option value="studio">{t('audio.reverbStudio')}</option>
                <option value="hall">{t('audio.reverbHall')}</option>
                <option value="plate">{t('audio.reverbPlate')}</option>
                <option value="cathedral">{t('audio.reverbCathedral')}</option>
              </select>

              {clip.audio.reverbPreset !== 'none' && (
                <>
                  <SliderRow
                    label={t('audio.reverbMix')}
                    value={clip.audio.reverbMix}
                    display={`${clip.audio.reverbMix}%`}
                    min={0}
                    max={100}
                    defaultValue={25}
                    onChange={(reverbMix) => updateClipAudio(clip.id, { reverbMix })}
                  />
                  <SliderRow
                    label={t('audio.reverbDecay')}
                    value={clip.audio.reverbDecay}
                    display={`${clip.audio.reverbDecay.toFixed(1)}s`}
                    min={0.2}
                    max={5.0}
                    step={0.1}
                    defaultValue={1.2}
                    onChange={(reverbDecay) => updateClipAudio(clip.id, { reverbDecay })}
                  />
                </>
              )}
            </div>

            {/* Dynamics & Extras */}
            <div className="prop-group">
              <div className="prop-group-title">{tl('dynamicsRack')}</div>
              <ToggleRow
                label={t('audio.compressor')}
                checked={clip.audio.compressor}
                onChange={(compressor) => updateClipAudio(clip.id, { compressor })}
              />
              {clip.audio.compressor && (
                <>
                  <SliderRow
                    label={t('audio.compressorThreshold')}
                    value={clip.audio.compressorThreshold}
                    display={`${clip.audio.compressorThreshold} dB`}
                    min={-40}
                    max={0}
                    defaultValue={-18}
                    onChange={(compressorThreshold) =>
                      updateClipAudio(clip.id, { compressorThreshold })
                    }
                  />
                  <SliderRow
                    label={t('audio.compressorRatio')}
                    value={clip.audio.compressorRatio}
                    display={`${clip.audio.compressorRatio}:1`}
                    min={1}
                    max={12}
                    step={0.5}
                    defaultValue={3}
                    onChange={(compressorRatio) => updateClipAudio(clip.id, { compressorRatio })}
                  />
                </>
              )}

              <SliderRow
                label={t('audio.echoMix')}
                value={clip.audio.echoMix}
                display={`${clip.audio.echoMix}%`}
                min={0}
                max={100}
                defaultValue={0}
                onChange={(echoMix) => updateClipAudio(clip.id, { echoMix })}
              />
              {clip.audio.echoMix > 0 && (
                <SliderRow
                  label={t('audio.echoDelay')}
                  value={clip.audio.echoDelayMs}
                  display={`${clip.audio.echoDelayMs} ms`}
                  min={60}
                  max={600}
                  step={10}
                  defaultValue={220}
                  onChange={(echoDelayMs) => updateClipAudio(clip.id, { echoDelayMs })}
                />
              )}

              <ToggleRow
                label={t('audio.autoDucking')}
                checked={clip.audio.autoDucking}
                onChange={(autoDucking) => updateClipAudio(clip.id, { autoDucking })}
              />
              {clip.audio.autoDucking && (
                <div style={{ fontSize: 10.5, color: 'var(--ok)', padding: '2px 4px', lineHeight: 1.35 }}>
                  {lang === 'en'
                    ? 'Active: automatically lowers this track (-12 dB) whenever narration or dialogue speaks.'
                    : lang === 'es'
                      ? 'Activo: reduce esta pista (-12 dB) automáticamente cuando hay voz o narración.'
                      : 'Ativo: reduz esta trilha (-12 dB) automaticamente sempre que houver narração ou fala (preview e exportação).'}
                </div>
              )}
              <ToggleRow
                label={t('audio.normalizeLufs')}
                checked={clip.audio.normalizeLufs}
                onChange={(normalizeLufs) => updateClipAudio(clip.id, { normalizeLufs })}
              />
              {clip.audio.normalizeLufs && (
                <div style={{ fontSize: 10.5, color: 'var(--ok)', padding: '2px 4px', lineHeight: 1.35 }}>
                  {lang === 'en'
                    ? 'Active: balances perceived loudness to -14 LUFS broadcast/streaming target.'
                    : lang === 'es'
                      ? 'Activo: equilibra el volumen percibido al estándar -14 LUFS.'
                      : 'Ativo: calibra o volume percebido para o padrão -14 LUFS (YouTube/TV) no preview e na exportação.'}
                </div>
              )}
            </div>
          </>
        )}

        {/* ===================== SPEED & UTILITIES ===================== */}
        {effectiveTab === 'speed' && (
          <>
            <div className="prop-group">
              <div className="prop-group-title">
                <span>{t('utilities.speedTitle')}</span>
                <span style={{ color: 'var(--accent)' }}>{clip.speed.toFixed(2)}x</span>
              </div>

              <SliderRow
                label={t('utilities.speed')}
                value={clip.speed}
                display={`${clip.speed.toFixed(2)}x`}
                min={0.1}
                max={8.0}
                step={0.05}
                defaultValue={1}
                onChange={handleSpeedChange}
              />

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 5 }}>
                {SPEED_PRESETS.map((sp) => (
                  <button
                    key={sp}
                    className={`btn sm ${Math.abs(clip.speed - sp) < 0.02 ? 'primary' : ''}`}
                    onClick={() => handleSpeedChange(sp)}
                  >
                    {sp}x
                  </button>
                ))}
              </div>
            </div>

            <div className="prop-group">
              <div className="prop-group-title">{t('utilities.title')}</div>

              <ToggleRow
                label={`${t('utilities.reverse')} (${clip.reversed ? tl('reversed') : tl('normalDir')})`}
                checked={Boolean(clip.reversed)}
                onChange={() => reverseClip(clip.id)}
              />

              <button
                className="btn sm block"
                onClick={() => {
                  freezeFrameAtPlayhead(clip.id);
                  toast(t('utilities.freezeFrame'), 'ok');
                }}
              >
                <Snowflake size={13} /> {t('utilities.freezeFrame')}
              </button>

              <button
                className="btn sm block"
                disabled={clip.kind !== 'video' || Boolean(clip.audioDetached)}
                onClick={() => {
                  detachAudio(clip.id);
                  toast(t('media.detachAudio'), 'ok');
                }}
              >
                <Layers size={13} /> {t('media.detachAudio')}
              </button>
            </div>
          </>
        )}
      </div>
    </aside>
  );
};

// Keep Film icon available cleanly
void Film;
