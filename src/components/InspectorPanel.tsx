import React, { useEffect, useMemo } from 'react';
import * as LucideIcons from 'lucide-react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Copy,
  Film,
  FlipHorizontal2,
  FlipVertical2,
  Gauge,
  Layers,
  Move,
  Palette,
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
  AudioDspConfig,
  BlendMode,
  ColorGrade,
  IconStyleConfig,
  Lang,
  TextAnimationType,
  TimelineClip,
  TransitionType,
  VfxType,
} from '../types/editor';
import {
  ASPECT_RATIOS,
  EQ_PRESETS,
  MASK_PRESETS,
  SHAPE_PRESETS,
  TRANSITION_PRESETS,
  VFX_PRESETS,
  defaultAudioDsp,
  defaultColorGrade,
  defaultMask,
  defaultTransform,
  defaultVfx,
} from '../lib/presets';
import { useEditorStore } from '../store/editorStore';
import { toast, useUiStore, type InspectorTab } from '../store/uiStore';
import { useT } from '../i18n';

export interface InspectorPanelProps {
  compact?: boolean;
}

type LucideIconComponent = LucideIcons.LucideIcon;

function getLucideIcon(name: string): LucideIconComponent {
  const map = LucideIcons as unknown as Record<string, LucideIconComponent | undefined>;
  return map[name] ?? LucideIcons.Sparkles;
}

const FONT_FAMILIES = [
  { label: 'Inter (Modern Sans)', value: 'Inter, system-ui, sans-serif' },
  { label: 'Montserrat (Bold Studio)', value: 'Montserrat, Inter, sans-serif' },
  { label: 'Impact (Viral Pop)', value: 'Impact, Montserrat, sans-serif' },
  { label: 'Georgia (Cinema Serif)', value: 'Georgia, Times New Roman, serif' },
  { label: 'JetBrains Mono (Code/Story)', value: 'JetBrains Mono, monospace' },
  { label: 'Arial (Broadcast)', value: 'Arial, Helvetica, sans-serif' },
];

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
  'glitch',
  'zoom',
  'spin',
  'karaoke',
];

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
  const setAspectRatio = useEditorStore((s) => s.setAspectRatio);
  const updateClip = useEditorStore((s) => s.updateClip);
  const updateClipTransform = useEditorStore((s) => s.updateClipTransform);
  const updateClipColor = useEditorStore((s) => s.updateClipColor);
  const updateClipMask = useEditorStore((s) => s.updateClipMask);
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

  const clip: TimelineClip | undefined = useMemo(
    () => project.clips.find((c) => c.id === selectedClipId),
    [project.clips, selectedClipId],
  );

  const isVisual = Boolean(
    clip && !['audio', 'voiceover', 'sfx'].includes(clip.kind),
  );
  const hasAudio = Boolean(
    clip && ['video', 'audio', 'voiceover', 'sfx'].includes(clip.kind),
  );
  const hasStyleEditor = Boolean(
    clip && ['text', 'subtitle', 'icon', 'shape'].includes(clip.kind),
  );

  const availableTabs = useMemo(() => {
    const list: Array<{ id: InspectorTab; label: string; icon: LucideIconComponent }> = [];
    if (isVisual) {
      list.push({ id: 'transform', label: tl('tabTransform'), icon: Move });
    }
    if (hasStyleEditor) {
      list.push({ id: 'text', label: tl('tabStyle'), icon: Type });
    }
    if (isVisual) {
      list.push({ id: 'color', label: tl('tabColor'), icon: Palette });
      list.push({ id: 'mask', label: tl('tabMask'), icon: Scissors });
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
        {/* ===================== TRANSFORM ===================== */}
        {effectiveTab === 'transform' && isVisual && (
          <>
            <div className="prop-group">
              <div className="prop-group-title">
                <span>{t('inspector.transform')}</span>
                <button
                  className="link-btn"
                  style={{ fontSize: 10.5, color: 'var(--accent)' }}
                  onClick={() => updateClipTransform(clip.id, defaultTransform())}
                >
                  <RotateCcw size={11} /> {t('common.reset')}
                </button>
              </div>

              <SliderRow
                label={t('inspector.posX')}
                value={clip.transform.x}
                display={`${clip.transform.x.toFixed(0)}%`}
                min={-100}
                max={100}
                defaultValue={0}
                onChange={(x) => updateClipTransform(clip.id, { x })}
              />
              <SliderRow
                label={t('inspector.posY')}
                value={clip.transform.y}
                display={`${clip.transform.y.toFixed(0)}%`}
                min={-100}
                max={100}
                defaultValue={0}
                onChange={(y) => updateClipTransform(clip.id, { y })}
              />
              <SliderRow
                label={t('inspector.scale')}
                value={clip.transform.scale}
                display={`${Math.round(clip.transform.scale * 100)}%`}
                min={0.05}
                max={4}
                step={0.01}
                defaultValue={1}
                onChange={(scale) => updateClipTransform(clip.id, { scale })}
              />
              <SliderRow
                label={t('inspector.rotation')}
                value={clip.transform.rotation}
                display={`${clip.transform.rotation.toFixed(0)}°`}
                min={-360}
                max={360}
                defaultValue={0}
                onChange={(rotation) => updateClipTransform(clip.id, { rotation })}
              />
              <SliderRow
                label={t('inspector.opacity')}
                value={clip.transform.opacity}
                display={`${Math.round(clip.transform.opacity * 100)}%`}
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
        {effectiveTab === 'mask' && isVisual && (
          <>
            <div className="prop-group">
              <div className="prop-group-title">
                <span>{t('masks.shape')}</span>
                <button
                  className="link-btn"
                  style={{ fontSize: 10.5, color: 'var(--accent)' }}
                  onClick={() => updateClipMask(clip.id, defaultMask())}
                >
                  <RotateCcw size={11} /> {t('common.reset')}
                </button>
              </div>

              <div className="card-grid-2">
                {MASK_PRESETS.map((m) => {
                  const active = clip.mask.shape === m.id;
                  return (
                    <button
                      key={m.id}
                      className={`fx-card ${active ? 'active' : ''}`}
                      onClick={() => updateClipMask(clip.id, { shape: m.id })}
                    >
                      <div
                        className="fx-thumb"
                        style={{
                          aspectRatio: '16 / 9',
                          background: '#080c17',
                          display: 'grid',
                          placeItems: 'center',
                        }}
                      >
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
                            stroke={active ? '#f5b942' : 'rgba(255,255,255,0.55)'}
                            strokeWidth={active ? 3 : 1.8}
                            strokeDasharray={m.id === 'none' ? '4 4' : undefined}
                          />
                        </svg>
                      </div>
                      <div className="fx-label">
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {m.name[lang]}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {clip.mask.shape !== 'none' && (
              <div className="prop-group">
                <SliderRow
                  label={t('masks.posX')}
                  value={clip.mask.x}
                  display={`${clip.mask.x}%`}
                  min={0}
                  max={100}
                  defaultValue={50}
                  onChange={(x) => updateClipMask(clip.id, { x })}
                />
                <SliderRow
                  label={t('masks.posY')}
                  value={clip.mask.y}
                  display={`${clip.mask.y}%`}
                  min={0}
                  max={100}
                  defaultValue={50}
                  onChange={(y) => updateClipMask(clip.id, { y })}
                />
                <SliderRow
                  label={t('masks.scale')}
                  value={clip.mask.scale}
                  display={`${clip.mask.scale}%`}
                  min={10}
                  max={200}
                  defaultValue={100}
                  onChange={(scale) => updateClipMask(clip.id, { scale })}
                />
                <SliderRow
                  label={t('masks.rotation')}
                  value={clip.mask.rotation}
                  display={`${clip.mask.rotation}°`}
                  min={-180}
                  max={180}
                  defaultValue={0}
                  onChange={(rotation) => updateClipMask(clip.id, { rotation })}
                />
                <SliderRow
                  label={t('masks.feather')}
                  value={clip.mask.feather}
                  display={`${clip.mask.feather}%`}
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
            )}
          </>
        )}

        {/* ===================== VFX & TRANSITIONS ===================== */}
        {effectiveTab === 'vfx' && isVisual && (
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
                      {FONT_FAMILIES.map((ff) => (
                        <option key={ff.value} value={ff.value}>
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
                            {a}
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
              return (
                <div className="prop-group">
                  <div className="prop-group-title">
                    <span>{t('shapes.title')}</span>
                    <span style={{ color: 'var(--accent)' }}>{shapePreset?.name[lang] ?? sh.shape}</span>
                  </div>

                  {shapePreset && (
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
              <ToggleRow
                label={t('audio.normalizeLufs')}
                checked={clip.audio.normalizeLufs}
                onChange={(normalizeLufs) => updateClipAudio(clip.id, { normalizeLufs })}
              />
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
                disabled={clip.kind !== 'video'}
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
