import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as LucideIcons from 'lucide-react';
import {
  ArrowLeftRight,
  Brush,
  Captions,
  Check,
  Copy,
  Download,
  Eraser,
  ExternalLink,
  Film,
  Flame,
  FolderOpen,
  Heart,
  Highlighter,
  Image as ImageIcon,
  Keyboard,
  Layers,
  Mic,
  MousePointerClick,
  Music,
  Pen,
  Play,
  Plus,
  RotateCcw,
  Scissors,
  Search,
  Shapes,
  Sliders,
  BrainCircuit,
  LayoutGrid,
  Smile,
  Snowflake,
  Square,
  Sun,
  Type,
  Undo2,
  Upload,
  Volume2,
  Wand2,
  Wrench,
  Bookmark,
  VolumeX,
} from 'lucide-react';
import type {
  AspectRatioId,
  IconStyleConfig,
  KeycapTheme,
  Lang,
  ShapeKind,
  ShapeStyleConfig,
  TextAnimationType,
  TimelineClip,
} from '../types/editor';
import {
  ASPECT_RATIOS,
  COLOR_FILTER_PRESETS,
  CURATED_ICONS,
  KEYCAP_COMBO_PRESETS,
  SFX_PRESETS,
  SHAPE_PRESETS,
  STICKER_CATEGORIES,
  SUBTITLE_STYLES,
  TEXT_TEMPLATES,
  TRANSITION_PRESETS,
  VFX_PRESETS,
  type ColorFilterPreset,
  type IconCategoryId,
  type SfxCategory,
  type TextTemplateCategory,
  type TransitionCategory,
  type VfxCategory,
} from '../lib/presets';
import { useEditorStore } from '../store/editorStore';
import { toast, useUiStore, type AssetTab } from '../store/uiStore';
import { openUrl, pickMediaFiles, type PickedMediaFile } from '../lib/platform';
import { playSfx } from '../lib/audioEngine';
import { clipsToSrt, detectSilences, getNonSilentRanges, parseSrt } from '../lib/silenceDetector';
import { PremiumVfxThumb } from './PremiumVfxThumb';
import { TEXT_EFFECTS } from '../lib/textEffects';
import { useT } from '../i18n';

export interface AssetPanelProps {
  compact?: boolean;
}

const DEV_URL = 'https://www.gestaoculturalpro.com.br';

type LucideIconComponent = LucideIcons.LucideIcon;

function getLucideIcon(name: string): LucideIconComponent {
  const map = LucideIcons as unknown as Record<string, LucideIconComponent | undefined>;
  return map[name] ?? LucideIcons.Layers;
}

const KEYCAP_THEME_META: Array<{
  id: KeycapTheme;
  label: Record<Lang, string>;
  strokeColor: string;
  fillColor: string;
}> = [
  { id: 'dark-mech', label: { pt: 'Mecânico Dark', en: 'Dark Mech', es: 'Mecánico Dark' }, strokeColor: '#475569', fillColor: '#1e293b' },
  { id: 'apple-light', label: { pt: 'Apple Light', en: 'Apple Light', es: 'Apple Light' }, strokeColor: '#cbd5e1', fillColor: '#f8fafc' },
  { id: 'glass', label: { pt: 'Vidro Glass', en: 'Frosted Glass', es: 'Cristal Glass' }, strokeColor: '#93c5fd', fillColor: 'rgba(255,255,255,0.14)' },
  { id: 'neon-cyber', label: { pt: 'Neon Cyber', en: 'Neon Cyber', es: 'Neón Cyber' }, strokeColor: '#22d3ee', fillColor: '#0f172a' },
];

function parseKeycapTokens(combo: string): string[] {
  const trimmed = combo.trim();
  if (!trimmed) return ['Ctrl', 'C'];
  const tokens = trimmed
    .split('+')
    .map((part) => part.trim())
    .filter(Boolean);
  return tokens.length > 0 ? tokens : [trimmed];
}

function getKeycapTileStyle(theme: KeycapTheme): React.CSSProperties {
  switch (theme) {
    case 'apple-light':
      return {
        background: 'linear-gradient(180deg, #ffffff 0%, #e2e8f0 100%)',
        color: '#0f172a',
        border: '1px solid #cbd5e1',
        boxShadow: '0 4px 0 #94a3b8, 0 6px 12px rgba(0,0,0,0.35), inset 0 1px 0 #ffffff',
      };
    case 'glass':
      return {
        background: 'linear-gradient(180deg, rgba(255,255,255,0.26) 0%, rgba(148,163,184,0.14) 100%)',
        color: '#f8fafc',
        border: '1px solid rgba(255,255,255,0.42)',
        boxShadow: '0 4px 0 rgba(15,23,42,0.55), 0 8px 16px rgba(0,0,0,0.35), inset 0 1px 0 rgba(255,255,255,0.5)',
        backdropFilter: 'blur(8px)',
      };
    case 'neon-cyber':
      return {
        background: 'linear-gradient(180deg, #172554 0%, #090d1f 100%)',
        color: '#67e8f9',
        border: '1px solid #22d3ee',
        boxShadow: '0 4px 0 #0e7490, 0 0 14px rgba(34,211,238,0.45), inset 0 1px 0 rgba(103,232,249,0.35)',
        textShadow: '0 0 8px rgba(34,211,238,0.85)',
      };
    case 'dark-mech':
    default:
      return {
        background: 'linear-gradient(180deg, #334155 0%, #1e293b 55%, #0f172a 100%)',
        color: '#f8fafc',
        border: '1px solid #475569',
        boxShadow: '0 4px 0 #020617, 0 7px 14px rgba(0,0,0,0.55), inset 0 1px 0 rgba(255,255,255,0.16)',
      };
  }
}

const BUTTON_QUICK_LABELS = ['Exportar', 'Salvar', 'Inscreva-se'];

const MOUSE_SHAPE_IDS: ShapeKind[] = [
  'mouse-pointer',
  'mouse-hand',
  'mouse-click-left',
  'mouse-click-right',
  'mouse-double-click',
];

function renderMouseCardSvg(shapeId: ShapeKind, accent: string): React.ReactNode {
  if (shapeId === 'mouse-pointer') {
    return (
      <svg viewBox="0 0 100 100" width="54" height="46">
        <path
          d="M 28 14 L 28 76 L 44 60 L 56 83 L 65 78 L 53 55 L 75 55 Z"
          fill="#ffffff"
          stroke="#0f172a"
          strokeWidth="3.5"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  if (shapeId === 'mouse-hand') {
    return (
      <svg viewBox="0 0 100 100" width="54" height="46">
        <circle cx="48" cy="18" r="8" fill="none" stroke="#38bdf8" strokeWidth="2.2" opacity="0.7">
          <animate attributeName="r" values="6;22" dur="1.5s" repeatCount="indefinite" />
          <animate attributeName="opacity" values="0.85;0" dur="1.5s" repeatCount="indefinite" />
        </circle>
        <path
          d="M 44 18 C 44 13 52 13 52 18 V 44 H 58 C 62 44 64 47 64 51 H 68 C 72 51 74 54 74 58 V 68 C 74 80 65 86 53 86 H 44 C 34 86 28 80 24 70 L 18 58 C 16 53 22 49 27 52 L 36 58 V 18 C 36 13 44 13 44 18 Z"
          fill="#ffffff"
          stroke="#0f172a"
          strokeWidth="3.2"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  if (shapeId === 'mouse-click-right') {
    return (
      <svg viewBox="0 0 100 100" width="54" height="46">
        <circle cx="66" cy="28" r="8" fill="none" stroke={accent} strokeWidth="2.6">
          <animate attributeName="r" values="6;24" dur="1.3s" repeatCount="indefinite" />
          <animate attributeName="opacity" values="0.95;0" dur="1.3s" repeatCount="indefinite" />
        </circle>
        <path
          d="M 30 26 C 30 14 66 14 66 26 V 68 C 66 82 30 82 30 68 Z"
          fill="#1e293b"
          stroke="#e2e8f0"
          strokeWidth="3"
        />
        <path d="M 48 16 C 58 16 66 20 66 26 V 44 H 48 Z" fill={accent} />
        <path d="M 48 16 V 44 M 30 44 H 66" stroke="#e2e8f0" strokeWidth="2.5" />
      </svg>
    );
  }
  if (shapeId === 'mouse-double-click') {
    return (
      <svg viewBox="0 0 100 100" width="54" height="46">
        <circle cx="38" cy="26" r="8" fill="none" stroke={accent} strokeWidth="2.6">
          <animate attributeName="r" values="5;28" dur="1.2s" repeatCount="indefinite" />
          <animate attributeName="opacity" values="0.95;0" dur="1.2s" repeatCount="indefinite" />
        </circle>
        <circle cx="38" cy="26" r="8" fill="none" stroke={accent} strokeWidth="2.2">
          <animate attributeName="r" values="5;28" begin="0.35s" dur="1.2s" repeatCount="indefinite" />
          <animate attributeName="opacity" values="0.9;0" begin="0.35s" dur="1.2s" repeatCount="indefinite" />
        </circle>
        <path
          d="M 38 26 L 38 78 L 51 65 L 61 84 L 69 79 L 59 60 L 78 60 Z"
          fill="#ffffff"
          stroke="#0f172a"
          strokeWidth="3.2"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  // mouse-click-left
  return (
    <svg viewBox="0 0 100 100" width="54" height="46">
      <circle cx="36" cy="24" r="8" fill="none" stroke={accent} strokeWidth="2.8">
        <animate attributeName="r" values="6;26" dur="1.35s" repeatCount="indefinite" />
        <animate attributeName="opacity" values="0.95;0" dur="1.35s" repeatCount="indefinite" />
      </circle>
      <path
        d="M 36 24 L 36 78 L 50 64 L 60 84 L 69 79 L 59 59 L 78 59 Z"
        fill="#ffffff"
        stroke="#0f172a"
        strokeWidth="3.2"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function formatDuration(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}

function hexToRgba(hex: string, alpha: number): string {
  if (!hex || hex === 'transparent') return 'transparent';
  const clean = hex.replace('#', '');
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  return hex;
}

const LOCAL_STRINGS: Record<string, Record<Lang, string>> = {
  demoScene: { pt: '+ Cena Demo', en: '+ Demo Scene', es: '+ Escena Demo' },
  addTimeline: { pt: '+ Timeline', en: '+ Timeline', es: '+ Timeline' },
  devBy: { pt: 'Desenvolvido por', en: 'Developed by', es: 'Desarrollado por' },
  supportProject: { pt: 'Apoie o projeto', en: 'Support the project', es: 'Apoya el proyecto' },
  appliedTo: { pt: 'Aplicado em', en: 'Applied to', es: 'Aplicado en' },
  vfxAsLayer: {
    pt: 'Aplicar como camada de efeito (sobre tudo)',
    en: 'Apply as effect layer (over everything)',
    es: 'Aplicar como capa de efecto (sobre todo)',
  },
  vfxLayer: { pt: 'camada de efeito', en: 'effect layer', es: 'capa de efecto' },
  vfxLayerAdded: { pt: 'Camada de efeito adicionada', en: 'Effect layer added', es: 'Capa de efecto añadida' },
  noVisualClip: {
    pt: 'Adicione um vídeo ou imagem à timeline primeiro.',
    en: 'Add a video or image clip to the timeline first.',
    es: 'Agrega un video o imagen a la línea de tiempo primero.',
  },
  aiAutoSubtitles: {
    pt: 'IA Legendas Automáticas',
    en: 'AI Auto Subtitles',
    es: 'IA Subtítulos Automáticos',
  },
  recordExternalVo: {
    pt: 'Gravar Narração (Interface Externa)',
    en: 'Record Voiceover (External Interface)',
    es: 'Grabar Narración (Interfaz Externa)',
  },
  removeSilencesAi: {
    pt: 'Remover Silêncios (IA)',
    en: 'Remove Silences (AI)',
    es: 'Eliminar Silencios (IA)',
  },
  edgeIn: { pt: 'Entrada', en: 'In', es: 'Entrada' },
  edgeOut: { pt: 'Saída', en: 'Out', es: 'Salida' },
  edgeBoth: { pt: 'Ambos', en: 'Both', es: 'Ambos' },
  transparent: { pt: 'Transparente', en: 'Transparent', es: 'Transparente' },
  glow: { pt: 'Brilho', en: 'Glow', es: 'Brillo' },
  catNeutral: { pt: 'Neutro', en: 'Neutral', es: 'Neutro' },
  catCinema: { pt: 'Cinema', en: 'Cinema', es: 'Cine' },
  catVintage: { pt: 'Vintage', en: 'Vintage', es: 'Vintage' },
  catMood: { pt: 'Clima', en: 'Mood', es: 'Ambiente' },
  catVibrant: { pt: 'Vibrante', en: 'Vibrant', es: 'Vibrante' },
  quickActions: { pt: 'Ações Rápidas no Clipe', en: 'Quick Clip Actions', es: 'Acciones Rápidas' },
  noSubsExport: {
    pt: 'Nenhuma legenda para exportar.',
    en: 'No subtitles to export.',
    es: 'No hay subtítulos para exportar.',
  },
  noAudioClip: {
    pt: 'Selecione um clipe com áudio (vídeo, áudio ou narração).',
    en: 'Select a clip with audio (video, audio, or voiceover).',
    es: 'Selecciona un clip con audio (video, audio o narración).',
  },
  strokeUndone: { pt: 'Último traço desfeito.', en: 'Last stroke undone.', es: 'Último trazo deshecho.' },
  tutorialSectionTitle: {
    pt: 'Mouse, Cliques & Teclas de Atalho',
    en: 'Mouse, Clicks & Shortcut Keycaps',
    es: 'Ratón, Clics y Atajos de Teclado',
  },
  keycapBuilderTitle: {
    pt: 'Construtor de Teclas Combinadas',
    en: 'Keycap Combo Builder',
    es: 'Constructor de Teclas Combinadas',
  },
  keycapPlaceholder: { pt: 'Ex: Ctrl+Shift+S', en: 'e.g. Ctrl+Shift+S', es: 'Ej: Ctrl+Shift+S' },
  insertKeycaps: {
    pt: '+ Inserir Teclas na Tela',
    en: '+ Insert Keycaps on Screen',
    es: '+ Insertar Teclas en Pantalla',
  },
  buttonBuilderTitle: {
    pt: 'Construtor de Clique em Botão',
    en: 'Animated Button Click Builder',
    es: 'Constructor de Clic en Botón',
  },
  buttonPlaceholder: {
    pt: 'Texto do botão (ex: Exportar)',
    en: 'Button label (e.g. Export)',
    es: 'Texto del botón (ej: Exportar)',
  },
  insertButton: {
    pt: '+ Inserir Botão Animado',
    en: '+ Insert Animated Button',
    es: '+ Insertar Botón Animado',
  },
  mousePointersTitle: {
    pt: 'Ponteiros e Cliques de Mouse',
    en: 'Mouse Pointers & Clicks',
    es: 'Punteros y Clics de Ratón',
  },
  geometricShapesTitle: {
    pt: 'Formas Geométricas & Anotações',
    en: 'Geometric Shapes & Callouts',
    es: 'Formas Geométricas y Anotaciones',
  },
  sfxMusic: { pt: 'Fundos musicais', en: 'Background music', es: 'Música de fondo' },
  sfxAll: { pt: 'Todos', en: 'All', es: 'Todos' },
  sfxTransition: { pt: 'Transições', en: 'Transitions', es: 'Transiciones' },
  sfxUi: { pt: 'UI & Mouse', en: 'UI & Mouse', es: 'UI y Ratón' },
  sfxCartoon: { pt: 'Cartoon', en: 'Cartoon', es: 'Cartoon' },
  sfxHorror: { pt: 'Terror & Suspense', en: 'Horror & Suspense', es: 'Terror y Suspense' },
  sfxSports: { pt: 'Esporte', en: 'Sports', es: 'Deporte' },
  sfxNature: { pt: 'Natureza & Paisagens', en: 'Nature & Soundscapes', es: 'Naturaleza y Paisajes' },
  sfxCinematic: { pt: 'Cinema', en: 'Cinematic', es: 'Cine' },
  sfxAlert: { pt: 'Alertas', en: 'Alerts', es: 'Alertas' },
  sfxRetro: { pt: 'Retrô', en: 'Retro', es: 'Retro' },
};

const DRAW_SWATCHES = [
  '#ffd166',
  '#38bdf8',
  '#f43f5e',
  '#10b981',
  '#a855f7',
  '#f97316',
  '#ffffff',
  '#000000',
];

const ICON_SWATCHES = ['#ffffff', '#ffd166', '#38bdf8', '#f43f5e', '#10b981', '#a855f7', '#0f172a'];

const ANIM_OPTIONS: TextAnimationType[] = [
  'none',
  'fade',
  'pop',
  'slide-up',
  'slide-down',
  'slide-left',
  'slide-right',
  'bounce',
  'zoom',
  'spin',
  'glitch',
];

const ALL_TABS: Array<{ id: AssetTab; labelKey: string; icon: LucideIconComponent; simple: boolean }> = [
  { id: 'media', labelKey: 'tabs.media', icon: FolderOpen, simple: true },
  { id: 'transitions', labelKey: 'tabs.transitions', icon: ArrowLeftRight, simple: true },
  { id: 'text', labelKey: 'tabs.text', icon: Type, simple: true },
  { id: 'subtitles', labelKey: 'tabs.subtitles', icon: Captions, simple: true },
  { id: 'stickers', labelKey: 'tabs.stickers', icon: Smile, simple: true },
  { id: 'icons', labelKey: 'tabs.icons', icon: LayoutGrid, simple: false },
  { id: 'shapes', labelKey: 'tabs.shapes', icon: Shapes, simple: false },
  { id: 'draw', labelKey: 'tabs.draw', icon: Brush, simple: false },
  { id: 'filters', labelKey: 'tabs.filters', icon: Sliders, simple: true },
  { id: 'vfx', labelKey: 'tabs.vfx', icon: Wand2, simple: false },
  { id: 'audio', labelKey: 'tabs.audio', icon: Music, simple: true },
  { id: 'utilities', labelKey: 'tabs.utilities', icon: Wrench, simple: true },
];

const pillStyle = (active: boolean): React.CSSProperties => ({
  padding: '4px 9px',
  borderRadius: 999,
  fontSize: 10.5,
  fontWeight: 700,
  whiteSpace: 'nowrap',
  border: active ? '1px solid var(--accent)' : '1px solid var(--border)',
  background: active ? 'color-mix(in srgb, var(--accent) 18%, var(--panel-2))' : 'var(--bg-elev)',
  color: active ? 'var(--accent)' : 'var(--text-muted)',
  transition: 'all 0.14s ease',
});

export const AssetPanel: React.FC<AssetPanelProps> = ({ compact = false }) => {
  const { t, lang } = useT();
  const tl = (k: keyof typeof LOCAL_STRINGS) => LOCAL_STRINGS[k]?.[lang] ?? LOCAL_STRINGS[k]?.pt ?? k;

  // Stores
  const assetTab = useUiStore((s) => s.assetTab);
  const setAssetTab = useUiStore((s) => s.setAssetTab);
  const openModal = useUiStore((s) => s.openModal);
  const drawBrush = useUiStore((s) => s.drawBrush);
  const setDrawBrush = useUiStore((s) => s.setDrawBrush);

  const mode = useEditorStore((s) => s.settings.mode);
  const project = useEditorStore((s) => s.project);
  const selectedClipId = useEditorStore((s) => s.selectedClipId);

  const importPickedFiles = useEditorStore((s) => s.importPickedFiles);
  const createDemoClip = useEditorStore((s) => s.createDemoClip);
  const addAssetToTimeline = useEditorStore((s) => s.addAssetToTimeline);
  const addAssetsSequenceToTimeline = useEditorStore((s) => s.addAssetsSequenceToTimeline);
  const [selectedMediaIds, setSelectedMediaIds] = useState<string[]>([]);
  const addTextClip = useEditorStore((s) => s.addTextClip);
  const addSubtitleClip = useEditorStore((s) => s.addSubtitleClip);
  const addStickerClip = useEditorStore((s) => s.addStickerClip);
  const addIconClip = useEditorStore((s) => s.addIconClip);
  const addShapeClip = useEditorStore((s) => s.addShapeClip);
  const addSfxClip = useEditorStore((s) => s.addSfxClip);
  const undoLastDrawingStroke = useEditorStore((s) => s.undoLastDrawingStroke);
  const updateClipTransition = useEditorStore((s) => s.updateClipTransition);
  const updateClipColor = useEditorStore((s) => s.updateClipColor);
  const updateClipVfx = useEditorStore((s) => s.updateClipVfx);
  const addEffectClip = useEditorStore((s) => s.addEffectClip);
  const updateClipTransform = useEditorStore((s) => s.updateClipTransform);
  const updateClipText = useEditorStore((s) => s.updateClipText);
  const setAspectRatio = useEditorStore((s) => s.setAspectRatio);
  const freezeFrameAtPlayhead = useEditorStore((s) => s.freezeFrameAtPlayhead);
  const detachAudio = useEditorStore((s) => s.detachAudio);
  const reverseClip = useEditorStore((s) => s.reverseClip);
  const splitAtPlayhead = useEditorStore((s) => s.splitAtPlayhead);
  const splitClipAt = useEditorStore((s) => s.splitClipAt);
  const deleteClip = useEditorStore((s) => s.deleteClip);
  const duplicateClip = useEditorStore((s) => s.duplicateClip);
  const addMarker = useEditorStore((s) => s.addMarker);
  const transcodingAssets = useEditorStore((s) => s.transcodingAssets);
  const ensurePlayable = useEditorStore((s) => s.ensurePlayable);

  // Local states
  const [dragOver, setDragOver] = useState(false);
  const [mediaFilter, setMediaFilter] = useState<'all' | 'video' | 'image' | 'audio'>('all');
  const [mediaQuery, setMediaQuery] = useState('');

  const [trCat, setTrCat] = useState<'all' | TransitionCategory>('all');
  const [trEdge, setTrEdge] = useState<'in' | 'out' | 'both'>('in');

  const [textCat, setTextCat] = useState<'all' | TextTemplateCategory>('all');

  const [subInput, setSubInput] = useState('');
  const [activeSubStyleId, setActiveSubStyleId] = useState(SUBTITLE_STYLES[0].id);
  const srtInputRef = useRef<HTMLInputElement | null>(null);

  const [stickerCat, setStickerCat] = useState(STICKER_CATEGORIES[0].id);

  const [iconQuery, setIconQuery] = useState('');
  const [iconCat, setIconCat] = useState<'all' | IconCategoryId>('all');
  const [iconStroke, setIconStroke] = useState('#ffffff');
  const [iconFill, setIconFill] = useState('transparent');
  const [iconBgShape, setIconBgShape] = useState<IconStyleConfig['bgShape']>('circle');
  const [iconBgColor, setIconBgColor] = useState('#6366f1');
  const [iconGlow, setIconGlow] = useState(true);
  const [iconAnim, setIconAnim] = useState<TextAnimationType>('pop');

  const [shapeStroke, setShapeStroke] = useState('#facc15');
  const [shapeFill, setShapeFill] = useState('rgba(56,189,248,0.22)');
  const [shapeFillTransparent, setShapeFillTransparent] = useState(false);
  const [shapeWidth, setShapeWidth] = useState(4);
  const [keycapCombo, setKeycapCombo] = useState('Ctrl+Shift+S');
  const [keycapTheme, setKeycapTheme] = useState<KeycapTheme>('dark-mech');
  const [buttonLabel, setButtonLabel] = useState('Exportar');

  const [filterCat, setFilterCat] = useState<'all' | ColorFilterPreset['category']>('all');
  const [vfxAsLayer, setVfxAsLayer] = useState(false);
  const [vfxCat, setVfxCat] = useState<'all' | 'premium' | VfxCategory>('all');

  const [sfxCat, setSfxCat] = useState<'all' | SfxCategory>('all');
  const [sfxQuery, setSfxQuery] = useState('');
  const [playingSfxId, setPlayingSfxId] = useState<string | null>(null);

  const [markerLabel, setMarkerLabel] = useState('');
  const [silenceDb, setSilenceDb] = useState(-36);
  const [minSilenceSec, setMinSilenceSec] = useState(0.5);
  const [analyzingSilence, setAnalyzingSilence] = useState(false);

  const visibleTabs = useMemo(
    () => (mode === 'simple' ? ALL_TABS.filter((tab) => tab.simple) : ALL_TABS),
    [mode],
  );

  // If simple mode hid current tab, fall back cleanly to media in render
  const effectiveTab: AssetTab = visibleTabs.some((tItem) => tItem.id === assetTab) ? assetTab : 'media';

  const selectedClip: TimelineClip | undefined = useMemo(
    () => project.clips.find((c) => c.id === selectedClipId),
    [project.clips, selectedClipId],
  );

  const targetVisualClip: TimelineClip | undefined = useMemo(() => {
    if (selectedClip && (selectedClip.kind === 'video' || selectedClip.kind === 'image')) {
      return selectedClip;
    }
    return project.clips.find((c) => c.kind === 'video' || c.kind === 'image');
  }, [selectedClip, project.clips]);

  // Filtered lists
  useEffect(() => { setSelectedMediaIds([]); }, [project.id]);

  const filteredAssets = useMemo(() => {
    const q = mediaQuery.trim().toLowerCase();
    return project.assets.filter((a) => {
      if (a.hiddenFromLibrary) return false;
      if (mediaFilter !== 'all' && a.kind !== mediaFilter) return false;
      if (q && !a.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [project.assets, mediaFilter, mediaQuery]);

  const filteredTransitions = useMemo(
    () =>
      TRANSITION_PRESETS.filter((tr) =>
        trCat === 'all' ? true : tr.category === trCat,
      ),
    [trCat],
  );

  const filteredTextTemplates = useMemo(
    () =>
      TEXT_TEMPLATES.filter((tpl) =>
        textCat === 'all' ? true : tpl.category === textCat,
      ),
    [textCat],
  );

  const filteredIcons = useMemo(() => {
    const q = iconQuery.trim().toLowerCase();
    return CURATED_ICONS.filter((ic) => {
      if (iconCat !== 'all' && ic.category !== iconCat) return false;
      if (!q) return true;
      return (
        ic.name.toLowerCase().includes(q) ||
        ic.tags.some((tg) => tg.toLowerCase().includes(q))
      );
    });
  }, [iconQuery, iconCat]);

  const filteredColorPresets = useMemo(
    () =>
      COLOR_FILTER_PRESETS.filter((f) =>
        filterCat === 'all' ? true : f.category === filterCat,
      ),
    [filterCat],
  );

  const filteredVfx = useMemo(
    () =>
      VFX_PRESETS.filter((v) =>
        vfxCat === 'all' ? true : vfxCat === 'premium' ? !!v.premium : v.category === vfxCat,
      ),
    [vfxCat],
  );

  const filteredSfx = useMemo(() => {
    const q = sfxQuery.trim().toLowerCase();
    return SFX_PRESETS.filter((s) => {
      if (sfxCat !== 'all' && s.category !== sfxCat) return false;
      if (!q) return true;
      return s.name[lang].toLowerCase().includes(q) || s.id.toLowerCase().includes(q);
    });
  }, [sfxCat, sfxQuery, lang]);

  const subtitleClips = useMemo(
    () => project.clips.filter((c) => c.kind === 'subtitle').sort((a, b) => a.start - b.start),
    [project.clips],
  );

  // Handlers
  const handlePickMedia = async () => {
    try {
      const files = await pickMediaFiles({ multiple: true });
      if (!files.length) return;
      const added = await importPickedFiles(files, true);
      if (added > 0) toast(`${added} ${t('toast.clipAdded')}`, 'ok');
    } catch (err) {
      toast(t('toast.errorGeneric', { error: String(err) }), 'error');
    }
  };

  const handleDropFiles = async (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const list = e.dataTransfer?.files;
    if (!list || list.length === 0) return;
    const picked: PickedMediaFile[] = Array.from(list).map((file) => ({
      name: file.name,
      file,
      url: URL.createObjectURL(file),
    }));
    const added = await importPickedFiles(picked, true);
    if (added > 0) toast(`${added} ${t('toast.clipAdded')}`, 'ok');
  };

  const handleDemoScene = async () => {
    await createDemoClip();
    toast(t('toast.clipAdded'), 'ok');
  };

  const handleApplyTransition = (preset: (typeof TRANSITION_PRESETS)[number]) => {
    if (!targetVisualClip) {
      toast(tl('noVisualClip'), 'warn');
      return;
    }
    const patch = {
      type: preset.id,
      duration: preset.id === 'none' ? 0 : preset.defaultDuration || 0.55,
    };
    if (trEdge === 'both') {
      updateClipTransition(targetVisualClip.id, 'in', patch);
      updateClipTransition(targetVisualClip.id, 'out', patch);
    } else {
      updateClipTransition(targetVisualClip.id, trEdge, patch);
    }
    toast(`${preset.name[lang]} · ${tl('appliedTo')} ${targetVisualClip.name}`, 'ok');
  };

  const handleAddTextTemplate = (tpl: (typeof TEXT_TEMPLATES)[number]) => {
    const id = addTextClip({ ...tpl.style }, tpl.name[lang], useEditorStore.getState().playhead);
    updateClipTransform(id, { x: tpl.defaultPosition.x, y: tpl.defaultPosition.y });
    toast(t('toast.clipAdded'), 'ok');
  };

  const handleAddSubtitleCue = () => {
    const txt = subInput.trim() || t('subtitles.textPlaceholder');
    const stylePreset = SUBTITLE_STYLES.find((s) => s.id === activeSubStyleId) ?? SUBTITLE_STYLES[0];
    addSubtitleClip(txt, useEditorStore.getState().playhead, 3.2, { ...stylePreset.style, text: txt });
    setSubInput('');
    toast(t('toast.clipAdded'), 'ok');
  };

  const handleImportSrtFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const content = await file.text();
    const cues = parseSrt(content);
    if (!cues.length) {
      toast(t('subtitles.empty'), 'warn');
      return;
    }
    const stylePreset = SUBTITLE_STYLES.find((s) => s.id === activeSubStyleId) ?? SUBTITLE_STYLES[0];
    for (const cue of cues) {
      addSubtitleClip(cue.text, cue.start, Math.max(0.4, cue.end - cue.start), {
        ...stylePreset.style,
        text: cue.text,
      });
    }
    toast(t('toast.subtitleImported', { count: cues.length }), 'ok');
  };

  const handleExportSrt = () => {
    const srt = clipsToSrt(project.clips);
    if (!srt.trim()) {
      toast(tl('noSubsExport'), 'warn');
      return;
    }
    const blob = new Blob([srt], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${project.name.replace(/[^\w\s-]/g, '').trim() || 'legendas'}.srt`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast(t('toast.subtitleExported'), 'ok');
  };

  const handleApplySubtitleStyle = (preset: (typeof SUBTITLE_STYLES)[number]) => {
    setActiveSubStyleId(preset.id);
    if (selectedClip?.kind === 'subtitle' && selectedClip.textStyle) {
      updateClipText(selectedClip.id, {
        ...preset.style,
        text: selectedClip.textStyle.text,
      });
      toast(`${preset.name[lang]} · ${tl('appliedTo')} ${selectedClip.name}`, 'ok');
    } else {
      addSubtitleClip(preset.style.text, useEditorStore.getState().playhead, 3.2, { ...preset.style });
      toast(t('toast.clipAdded'), 'ok');
    }
  };

  const handleApplyStyleAllSubtitles = () => {
    const preset = SUBTITLE_STYLES.find((s) => s.id === activeSubStyleId);
    if (!preset || subtitleClips.length === 0) return;
    for (const sc of subtitleClips) {
      updateClipText(sc.id, {
        ...preset.style,
        text: sc.textStyle?.text ?? sc.name,
      });
    }
    toast(`${preset.name[lang]} (${subtitleClips.length})`, 'ok');
  };

  const handleApplyColorPreset = (preset: ColorFilterPreset) => {
    if (!targetVisualClip) {
      toast(tl('noVisualClip'), 'warn');
      return;
    }
    updateClipColor(targetVisualClip.id, { ...preset.grade });
    toast(`${preset.name[lang]} · ${tl('appliedTo')} ${targetVisualClip.name}`, 'ok');
  };

  const handleApplyVfxPreset = (preset: (typeof VFX_PRESETS)[number]) => {
    if (preset.id === 'none' && selectedClip?.kind === 'effect') {
      updateClipVfx(selectedClip.id, { type: 'none' });
      return;
    }
    // Selected effect layer: swap its effect.
    if (selectedClip?.kind === 'effect' && preset.id !== 'none') {
      updateClipVfx(selectedClip.id, {
        type: preset.id,
        intensity: preset.defaultIntensity,
        speed: preset.defaultSpeed,
      });
      useEditorStore.getState().updateClip(selectedClip.id, { name: preset.name[lang] });
      toast(`${preset.name[lang]} · ${tl('appliedTo')} ${tl('vfxLayer')}`, 'ok');
      return;
    }
    // Effect layer: explicit choice, or nothing visual to apply to yet.
    if (preset.id !== 'none' && (vfxAsLayer || !targetVisualClip)) {
      addEffectClip(preset.id, preset.name[lang], preset.defaultIntensity, preset.defaultSpeed);
      toast(`${preset.name[lang]} · ${tl('vfxLayerAdded')}`, 'ok');
      return;
    }
    if (!targetVisualClip) {
      toast(tl('noVisualClip'), 'warn');
      return;
    }
    updateClipVfx(targetVisualClip.id, {
      type: preset.id,
      intensity: preset.defaultIntensity,
      speed: preset.defaultSpeed,
    });
    toast(`${preset.name[lang]} · ${tl('appliedTo')} ${targetVisualClip.name}`, 'ok');
  };

  const handlePreviewSfx = async (sfxId: string, durationSec?: number) => {
    setPlayingSfxId(sfxId);
    try {
      await playSfx(sfxId, 0.85);
    } catch {
      /* ignore */
    }
    const holdMs = Math.max(650, Math.round((durationSec ?? 0.65) * 1000));
    setTimeout(() => {
      setPlayingSfxId((curr) => (curr === sfxId ? null : curr));
    }, holdMs);
  };

  const handleAddSfx = async (sfxId: string, name: string) => {
    try {
      await addSfxClip(sfxId, name, useEditorStore.getState().playhead);
      toast(`${name} · ${t('toast.clipAdded')}`, 'ok');
    } catch (err) {
      toast(t('toast.errorGeneric', { error: String(err) }), 'error');
    }
  };

  const handleAutoRemoveSilences = async () => {
    const target =
      selectedClip && ['video', 'audio', 'voiceover'].includes(selectedClip.kind)
        ? selectedClip
        : project.clips.find((c) => ['video', 'audio', 'voiceover'].includes(c.kind));
    if (!target || !target.assetId) {
      toast(tl('noAudioClip'), 'warn');
      openModal('ai', true);
      return;
    }
    const asset = project.assets.find((a) => a.id === target.assetId);
    if (!asset?.src) {
      toast(tl('noAudioClip'), 'warn');
      return;
    }
    setAnalyzingSilence(true);
    try {
      const res = await fetch(asset.src);
      const buf = await res.arrayBuffer();
      const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new Ctor();
      const decoded = await ctx.decodeAudioData(buf);
      await ctx.close().catch(() => {});

      const silences = detectSilences(decoded, silenceDb, minSilenceSec);
      if (silences.length === 0) {
        toast(t('utilities.noSilences'), 'info');
        setAnalyzingSilence(false);
        return;
      }
      const keepRanges = getNonSilentRanges(target.duration, silences, 0.08);
      if (keepRanges.length === 0) {
        toast(t('utilities.noSilences'), 'info');
        setAnalyzingSilence(false);
        return;
      }

      // Split and trim silent gaps from end to start on timeline
      const cutPoints = silences
        .filter((s) => s.start > 0.1 && s.end < target.duration - 0.1)
        .sort((a, b) => b.start - a.start);

      let removedCount = 0;
      for (const seg of cutPoints) {
        const rightTime = target.start + seg.end;
        const leftTime = target.start + seg.start;
        const clipsNow = useEditorStore.getState().project.clips;
        const enclosing = clipsNow.find(
          (c) => c.trackId === target.trackId && leftTime > c.start + 0.08 && rightTime < c.start + c.duration - 0.08,
        );
        if (enclosing) {
          splitClipAt(enclosing.id, rightTime);
          const leftSplit = splitClipAt(enclosing.id, leftTime);
          if (leftSplit) {
            const afterSplit = useEditorStore.getState().project.clips;
            const silentPiece = afterSplit.find(
              (c) => c.trackId === target.trackId && Math.abs(c.start - leftTime) < 0.05,
            );
            if (silentPiece) {
              deleteClip(silentPiece.id);
              removedCount++;
            }
          }
        }
      }
      toast(t('toast.silenceCut', { count: Math.max(removedCount, silences.length) }), 'ok');
    } catch {
      openModal('ai', true);
    } finally {
      setAnalyzingSilence(false);
    }
  };

  // Current tab header info
  const activeTabMeta = ALL_TABS.find((item) => item.id === effectiveTab) ?? ALL_TABS[0];
  const ActiveHeaderIcon = activeTabMeta.icon;

  return (
    <aside
      className="asset-panel"
      style={compact ? { flexDirection: 'column', height: '100%' } : undefined}
    >
      {/* Left Icon Rail (or Horizontal Tab Strip in Compact Mobile Drawer) */}
      {compact ? (
        <div
          style={{
            display: 'flex',
            gap: 4,
            padding: '6px 8px',
            background: 'var(--bg-elev)',
            borderBottom: '1px solid var(--border)',
            overflowX: 'auto',
            flexShrink: 0,
          }}
        >
          {visibleTabs.map((tab) => {
            const IconComp = tab.icon;
            const isActive = effectiveTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setAssetTab(tab.id)}
                style={{
                  ...pillStyle(isActive),
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  padding: '6px 10px',
                }}
              >
                <IconComp size={13} />
                {t(tab.labelKey)}
              </button>
            );
          })}
        </div>
      ) : (
        <nav className="asset-rail" aria-label="Asset Categories">
          <div className="asset-rail-tabs">
            {visibleTabs.map((tab) => {
              const IconComp = tab.icon;
              return (
                <button
                  key={tab.id}
                  className={`rail-tab ${effectiveTab === tab.id ? 'active' : ''}`}
                  onClick={() => setAssetTab(tab.id)}
                  title={t(tab.labelKey)}
                >
                  <IconComp size={17} />
                  <span>{t(tab.labelKey)}</span>
                </button>
              );
            })}
          </div>

          <div className="rail-footer">
            <button
              className="icon-btn heart-btn"
              onClick={() => openModal('support', true)}
              title={tl('supportProject')}
              aria-label={tl('supportProject')}
            >
              <Heart size={15} fill="currentColor" />
            </button>
          </div>
        </nav>
      )}

      {/* Main Asset Body */}
      <div className="asset-body">
        <div className="panel-header">
          <h3>
            <ActiveHeaderIcon size={14} style={{ color: 'var(--accent)' }} />
            {t(activeTabMeta.labelKey)}
          </h3>
          {effectiveTab === 'media' && (
            <button className="btn sm primary" onClick={handlePickMedia}>
              <Upload size={12} /> {t('common.import')}
            </button>
          )}
          {effectiveTab === 'subtitles' && (
            <button className="btn sm ai-glow" onClick={() => openModal('ai', true)}>
              <BrainCircuit size={12} /> IA
            </button>
          )}
          {effectiveTab === 'audio' && (
            <button
              className="btn sm"
              style={{
                borderColor: 'rgba(244, 63, 94, 0.45)',
                color: '#fb7185',
                background: 'rgba(244, 63, 94, 0.12)',
              }}
              onClick={() => openModal('voiceover', true)}
            >
              <Mic size={12} /> REC
            </button>
          )}
        </div>

        {/* Scrollable Content */}
        <div className="asset-scroll">
          {/* ===================== 1. MEDIA ===================== */}
          {effectiveTab === 'media' && (
            <div>
              <div
                className={`dropzone ${dragOver ? 'drag-over' : ''}`}
                onClick={handlePickMedia}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={handleDropFiles}
              >
                <Upload size={22} style={{ color: 'var(--accent)' }} />
                <p>{t('media.dropHere')}</p>
                <small>{t('media.importHint')}</small>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, marginBottom: 10 }}>
                <button className="btn sm primary" onClick={handlePickMedia}>
                  <Upload size={13} /> {t('media.import')}
                </button>
                <button className="btn sm gold" onClick={handleDemoScene}>
                  <Film size={13} /> {tl('demoScene')}
                </button>
              </div>

              {/* Search & Filter */}
              <div className="search-box" style={{ margin: '0 0 8px 0' }}>
                <Search size={13} style={{ color: 'var(--text-muted)' }} />
                <input
                  value={mediaQuery}
                  onChange={(e) => setMediaQuery(e.target.value)}
                  placeholder={t('media.search')}
                />
              </div>

              <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginBottom: 8 }}>
                {(['all', 'video', 'image', 'audio'] as const).map((k) => (
                  <button key={k} style={pillStyle(mediaFilter === k)} onClick={() => setMediaFilter(k)}>
                    {t(`media.${k}`)}
                  </button>
                ))}
              </div>

              {project.assets.some((asset) => !asset.hiddenFromLibrary) && (
                <button type="button" className="btn sm" onClick={() => {
                  useEditorStore.getState().clearMediaLibrary();
                  setSelectedMediaIds([]);
                }}>{t('media.clearLibrary')}</button>
              )}

              {/* Multi-Select & Sequence to Timeline Bar */}
              {filteredAssets.length > 0 && (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: 5,
                    marginBottom: 8,
                    padding: '6px 8px',
                    borderRadius: 8,
                    background: 'var(--bg-elev)',
                    border: '1px solid var(--border)',
                  }}
                >
                  <button
                    type="button"
                    className="btn sm"
                    style={{ fontSize: 10.5, padding: '4px 7px' }}
                    onClick={() => {
                      if (selectedMediaIds.length === filteredAssets.length) {
                        setSelectedMediaIds([]);
                      } else {
                        setSelectedMediaIds(filteredAssets.map((a) => a.id));
                      }
                    }}
                  >
                    {selectedMediaIds.length === filteredAssets.length ? 'Limpar seleção' : `Selecionar tudo (${filteredAssets.length})`}
                  </button>
                  <button
                    type="button"
                    className="btn sm primary"
                    style={{ flex: 1, fontSize: 10.5, padding: '4px 8px' }}
                    onClick={() => {
                      const ids = selectedMediaIds.length > 0 ? selectedMediaIds : filteredAssets.map((a) => a.id);
                      const added = addAssetsSequenceToTimeline(ids);
                      setSelectedMediaIds([]);
                      toast(`${added} mídia(s) adicionada(s) em sequência na linha do tempo!`, 'ok');
                    }}
                  >
                    <Plus size={11} />
                    {selectedMediaIds.length > 0
                      ? `Sequência na Timeline (${selectedMediaIds.length})`
                      : `Todas em Sequência (${filteredAssets.length})`}
                  </button>
                </div>
              )}

              {filteredAssets.length === 0 ? (
                <div
                  style={{
                    textAlign: 'center',
                    padding: '22px 12px',
                    borderRadius: 10,
                    background: 'var(--bg-elev)',
                    border: '1px solid var(--border)',
                    color: 'var(--text-muted)',
                    fontSize: 12,
                  }}
                >
                  <Film size={24} style={{ opacity: 0.45, marginBottom: 6 }} />
                  <div>{t('media.empty')}</div>
                </div>
              ) : (
                <div className="card-grid-2">
                  {filteredAssets.map((asset) => {
                    const isPicked = selectedMediaIds.includes(asset.id);
                    const togglePick = (ev: React.MouseEvent) => {
                      ev.stopPropagation();
                      setSelectedMediaIds((prev) =>
                        prev.includes(asset.id) ? prev.filter((id) => id !== asset.id) : [...prev, asset.id],
                      );
                    };
                    return (
                    <div key={asset.id} className={`fx-card ${isPicked ? 'active' : ''}`}>
                      <div
                        className="fx-thumb"
                        style={{ cursor: 'pointer' }}
                        onClick={togglePick}
                      >
                        <button
                          type="button"
                          onClick={togglePick}
                          title="Selecionar para sequência"
                          style={{
                            position: 'absolute',
                            top: 5,
                            left: 5,
                            width: 20,
                            height: 20,
                            borderRadius: 6,
                            background: isPicked ? 'var(--gold)' : 'rgba(8,12,24,0.72)',
                            color: isPicked ? '#0b0e13' : '#fff',
                            border: '1.5px solid rgba(255,255,255,0.55)',
                            fontSize: 11,
                            fontWeight: 800,
                            display: 'grid',
                            placeItems: 'center',
                            zIndex: 5,
                          }}
                        >
                          {isPicked ? selectedMediaIds.indexOf(asset.id) + 1 : ''}
                        </button>
                        {asset.thumbnail ? (
                          <img
                            src={asset.thumbnail}
                            alt={asset.name}
                            style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                          />
                        ) : (
                          <div
                            style={{
                              width: '100%',
                              height: '100%',
                              display: 'flex',
                              flexDirection: 'column',
                              alignItems: 'center',
                              justifyContent: 'center',
                              gap: 4,
                              background:
                                asset.kind === 'audio'
                                  ? 'linear-gradient(135deg, #0d3b36 0%, #0f172a 100%)'
                                  : 'linear-gradient(135deg, #1e293b 0%, #0f172a 100%)',
                              padding: 8,
                            }}
                          >
                            {asset.kind === 'audio' ? (
                              <Music size={18} style={{ color: 'var(--ok)' }} />
                            ) : (
                              <ImageIcon size={18} style={{ color: 'var(--accent)' }} />
                            )}
                            {asset.waveform && asset.waveform.length > 0 && (
                              <div className="sfx-bars" style={{ width: '80%', height: 18 }}>
                                {asset.waveform.slice(0, 14).map((val, idx) => (
                                  <span
                                    key={idx}
                                    style={{
                                      height: `${Math.max(18, Math.round(val * 100))}%`,
                                      background: asset.kind === 'audio' ? 'var(--ok)' : 'var(--accent)',
                                    }}
                                  />
                                ))}
                              </div>
                            )}
                          </div>
                        )}
                        <span className="fx-badge">{formatDuration(asset.duration)}</span>
                        {asset.hasAudio && (
                          <span
                            style={{
                              position: 'absolute',
                              bottom: 4,
                              left: 4,
                              padding: '2px 5px',
                              borderRadius: 6,
                              background: 'rgba(8,12,24,0.78)',
                              color: 'var(--ok)',
                              fontSize: 9,
                              fontWeight: 700,
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 3,
                            }}
                          >
                            <Volume2 size={10} />
                          </span>
                        )}
                      </div>
                      <div className="fx-label" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 5 }}>
                        {asset.missing && (
                          <button
                            className="btn sm danger block"
                            style={{ padding: '4px 6px', fontSize: 10.5 }}
                            title="Arquivo não encontrado — selecione o novo local da mídia"
                            onClick={async () => {
                              const [file] = await pickMediaFiles({ multiple: false });
                              if (!file) return;
                              const ok = await useEditorStore.getState().relinkAsset(asset.id, file);
                              toast(ok ? `Mídia reconectada: ${file.name}` : 'Não foi possível reconectar a mídia', ok ? 'ok' : 'error');
                            }}
                          >
                            Reconectar mídia
                          </button>
                        )}
                        <span
                          title={asset.name}
                          style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                        >
                          {asset.name}
                        </span>
                        {transcodingAssets[asset.id] !== undefined && (
                          <div
                            style={{
                              fontSize: 10,
                              fontWeight: 700,
                              color: 'var(--gold)',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                            }}
                          >
                            <span>Transcodificando…</span>
                            <span>{transcodingAssets[asset.id]}%</span>
                          </div>
                        )}
                        <div style={{ display: 'flex', gap: 4 }}>
                          <button
                            className="btn sm primary"
                            style={{ flex: 1, padding: '4px 6px', fontSize: 10.5 }}
                            onClick={() => {
                              addAssetToTimeline(asset.id);
                              toast(t('toast.clipAdded'), 'ok');
                            }}
                          >
                            <Plus size={11} /> {tl('addTimeline')}
                          </button>
                          {asset.kind === 'video' && transcodingAssets[asset.id] === undefined && (
                            <button
                              className="btn sm"
                              style={{ padding: '4px 6px', fontSize: 10 }}
                              title="Otimizar / Transcodificar vídeo para prévia 100% compatível"
                              onClick={() => void ensurePlayable(asset.id, 'compat')}
                            >
                              {asset.proxyPath ? 'Reotim.' : 'Otimizar'}
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                  })}
                </div>
              )}
            </div>
          )}

          {/* ===================== 2. TRANSITIONS ===================== */}
          {effectiveTab === 'transitions' && (
            <div>
              {/* Edge Selector */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 6,
                  marginBottom: 8,
                }}
              >
                <div className="segmented" style={{ width: '100%' }}>
                  {(['in', 'out', 'both'] as const).map((edge) => (
                    <button
                      key={edge}
                      className={trEdge === edge ? 'active' : ''}
                      style={{ flex: 1, justifyContent: 'center' }}
                      onClick={() => setTrEdge(edge)}
                    >
                      {edge === 'in' ? tl('edgeIn') : edge === 'out' ? tl('edgeOut') : tl('edgeBoth')}
                    </button>
                  ))}
                </div>
              </div>

              {/* Category Pills */}
              <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginBottom: 10 }}>
                {(
                  [
                    ['all', 'transitions.catAll'],
                    ['dissolve', 'transitions.catDissolve'],
                    ['slide', 'transitions.catSlide'],
                    ['wipe', 'transitions.catWipe'],
                    ['zoom', 'transitions.catZoom'],
                    ['creative', 'transitions.catCreative'],
                  ] as const
                ).map(([cat, key]) => (
                  <button key={cat} style={pillStyle(trCat === cat)} onClick={() => setTrCat(cat)}>
                    {t(key)}
                  </button>
                ))}
              </div>

              {/* Animated A -> B Preview Cards */}
              <div className="card-grid-2">
                {filteredTransitions.map((tr) => {
                  const isActive =
                    targetVisualClip &&
                    ((trEdge !== 'out' && targetVisualClip.transitionIn.type === tr.id) ||
                      (trEdge !== 'in' && targetVisualClip.transitionOut.type === tr.id));
                  return (
                    <button
                      key={tr.id}
                      className={`fx-card ${isActive ? 'active' : ''}`}
                      onClick={() => handleApplyTransition(tr)}
                    >
                      <div className={`fx-thumb tr-${tr.id}`}>
                        <div className="mini-scene" />
                        {tr.id !== 'none' && <div className="mini-scene-b" />}
                        {tr.defaultDuration > 0 && (
                          <span className="fx-badge">{tr.defaultDuration.toFixed(2)}s</span>
                        )}
                      </div>
                      <div className="fx-label">
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {tr.name[lang]}
                        </span>
                        <span
                          style={{
                            width: 7,
                            height: 7,
                            borderRadius: '50%',
                            background: tr.accentColor,
                            flexShrink: 0,
                          }}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* ===================== 3. TEXT & TITLES ===================== */}
          {effectiveTab === 'text' && (
            <div>
              <button
                className="btn primary block"
                style={{ marginBottom: 10 }}
                onClick={() => {
                  addTextClip(undefined, t('text.addText'), useEditorStore.getState().playhead);
                  toast(t('toast.clipAdded'), 'ok');
                }}
              >
                <Plus size={14} /> {t('text.addText')}
              </button>

              <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginBottom: 10 }}>
                {(
                  [
                    ['all', 'common.all'],
                    ['lower-third', 'text.catLowerThird'],
                    ['title', 'text.catTitle'],
                    ['kinetic', 'text.catKinetic'],
                    ['cta', 'text.catCta'],
                    ['premium', 'text.catPremium'],
                  ] as const
                ).map(([cat, key]) => (
                  <button key={cat} style={pillStyle(textCat === cat)} onClick={() => setTextCat(cat)}>
                    {t(key)}
                  </button>
                ))}
              </div>

              <div className="card-grid-2">
                {filteredTextTemplates.map((tpl) => {
                  const s = tpl.style;
                  const sampleLine = s.text.split('\n')[0].slice(0, 18);
                  return (
                    <button
                      key={tpl.id}
                      className="fx-card"
                      onClick={() => handleAddTextTemplate(tpl)}
                    >
                      <div className="fx-thumb text-preview-thumb">
                        <div
                          className="text-preview-sample"
                          style={{
                            fontFamily: s.fontFamily,
                            fontWeight: s.fontWeight,
                            fontSize: 11.5,
                            color: s.color,
                            background:
                              s.bgOpacity > 0 ? hexToRgba(s.bgColor, s.bgOpacity) : 'transparent',
                            borderRadius: Math.min(12, s.bgRadius),
                            padding: s.bgOpacity > 0 ? '4px 7px' : '2px 4px',
                            textShadow: s.shadowBlur
                              ? `0 2px ${Math.min(10, s.shadowBlur)}px ${s.shadowColor}`
                              : undefined,
                            WebkitTextStroke:
                              s.strokeWidth > 0 ? `${Math.min(1.5, s.strokeWidth * 0.35)}px ${s.strokeColor}` : undefined,
                            letterSpacing: Math.min(2, s.letterSpacing * 0.4),
                            textAlign: s.align,
                            maxWidth: '100%',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                            ...(s.effect && s.effect !== 'none'
                              ? (TEXT_EFFECTS.find((fx) => fx.id === s.effect)?.css as React.CSSProperties)
                              : {}),
                            ...(s.effect && s.effect !== 'none' ? { fontSize: 14 } : {}),
                          }}
                        >
                          {sampleLine}
                        </div>
                        <span className="fx-badge">{s.animationIn}</span>
                      </div>
                      <div className="fx-label">
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {tpl.name[lang]}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* ===================== 4. SUBTITLES ===================== */}
          {effectiveTab === 'subtitles' && (
            <div>
              {/* Quick Add Subtitle Cue */}
              <div className="prop-group" style={{ marginBottom: 10 }}>
                <div className="prop-group-title">
                  <span>{t('subtitles.addCue')}</span>
                  <span>{t('subtitles.cuesCount', { count: subtitleClips.length })}</span>
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                  <input
                    className="input"
                    style={{ padding: '6px 9px', fontSize: 12 }}
                    value={subInput}
                    onChange={(e) => setSubInput(e.target.value)}
                    placeholder={t('subtitles.textPlaceholder')}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleAddSubtitleCue();
                    }}
                  />
                  <button className="btn sm primary" onClick={handleAddSubtitleCue}>
                    <Plus size={13} />
                  </button>
                </div>

                {/* SRT Import / Export */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                  <input
                    ref={srtInputRef}
                    type="file"
                    accept=".srt,.vtt,text/plain"
                    style={{ display: 'none' }}
                    onChange={handleImportSrtFile}
                  />
                  <button className="btn sm" onClick={() => srtInputRef.current?.click()}>
                    <Upload size={12} /> {t('subtitles.importSrt')}
                  </button>
                  <button className="btn sm" onClick={handleExportSrt}>
                    <Download size={12} /> {t('subtitles.exportSrt')}
                  </button>
                </div>

                <button
                  className="btn sm ai-glow block"
                  onClick={() => openModal('ai', true)}
                >
                  <BrainCircuit size={13} /> {tl('aiAutoSubtitles')}
                </button>
              </div>

              {/* Dynamic Subtitle Style Cards */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  marginBottom: 8,
                }}
              >
                <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
                  {t('subtitles.style')}
                </span>
                {subtitleClips.length > 0 && (
                  <button
                    className="link-btn"
                    style={{ fontSize: 10.5, color: 'var(--accent)' }}
                    onClick={handleApplyStyleAllSubtitles}
                  >
                    {t('subtitles.applyStyleAll')}
                  </button>
                )}
              </div>

              <div className="card-grid-2">
                {SUBTITLE_STYLES.map((preset) => {
                  const s = preset.style;
                  const active = activeSubStyleId === preset.id;
                  return (
                    <button
                      key={preset.id}
                      className={`fx-card ${active ? 'active' : ''}`}
                      onClick={() => handleApplySubtitleStyle(preset)}
                    >
                      <div className="fx-thumb" style={{ display: 'grid', placeItems: 'end center', padding: 7 }}>
                        <div className="mini-scene" style={{ opacity: 0.55 }} />
                        <div
                          className="text-preview-sample"
                          style={{
                            position: 'relative',
                            zIndex: 2,
                            fontFamily: s.fontFamily,
                            fontWeight: s.fontWeight,
                            fontSize: 10.5,
                            color: s.color,
                            background: s.bgOpacity > 0 ? hexToRgba(s.bgColor, s.bgOpacity) : 'transparent',
                            borderRadius: Math.min(12, s.bgRadius),
                            padding: s.bgOpacity > 0 ? '3px 7px' : '1px 3px',
                            textShadow: `0 1px 6px ${s.shadowColor}`,
                            WebkitTextStroke:
                              s.strokeWidth > 0 ? `${Math.min(1.2, s.strokeWidth * 0.25)}px ${s.strokeColor}` : undefined,
                            textAlign: 'center',
                            maxWidth: '96%',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {s.highlightColor ? (
                            <>
                              <span>GCP </span>
                              <span style={{ color: s.highlightColor }}>VIDEO</span>
                            </>
                          ) : (
                            'GCP VIDEO'
                          )}
                        </div>
                      </div>
                      <div className="fx-label">
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {preset.name[lang]}
                        </span>
                        <span
                          style={{
                            width: 7,
                            height: 7,
                            borderRadius: '50%',
                            background: preset.previewAccent,
                            flexShrink: 0,
                          }}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* ===================== 5. STICKERS ===================== */}
          {effectiveTab === 'stickers' && (
            <div>
              <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginBottom: 10 }}>
                {STICKER_CATEGORIES.map((cat) => (
                  <button
                    key={cat.id}
                    style={pillStyle(stickerCat === cat.id)}
                    onClick={() => setStickerCat(cat.id)}
                  >
                    {t(cat.labelKey)}
                  </button>
                ))}
              </div>

              <div className="card-grid-4">
                {(STICKER_CATEGORIES.find((c) => c.id === stickerCat) ?? STICKER_CATEGORIES[0]).items.map(
                  (emoji, idx) => (
                    <button
                      key={`${stickerCat}_${idx}`}
                      className="fx-card"
                      style={{
                        alignItems: 'center',
                        justifyContent: 'center',
                        aspectRatio: '1 / 1',
                        fontSize: 28,
                      }}
                      onClick={() => {
                        addStickerClip(emoji, useEditorStore.getState().playhead);
                        toast(`${emoji} · ${t('toast.clipAdded')}`, 'ok');
                      }}
                      title={t('stickers.add')}
                    >
                      <span>{emoji}</span>
                    </button>
                  ),
                )}
              </div>
            </div>
          )}

          {/* ===================== 6. CUSTOMIZABLE ICON BANK ===================== */}
          {effectiveTab === 'icons' && (
            <div>
              {/* Live Customizer Bar */}
              <div className="prop-group" style={{ marginBottom: 10 }}>
                <div className="prop-group-title">
                  <span>{t('icons.title')}</span>
                  <span style={{ color: 'var(--accent)' }}>{filteredIcons.length}</span>
                </div>

                {/* Colors Row */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 6 }}>
                  <label style={{ fontSize: 10, color: 'var(--text-muted)', display: 'flex', flexDirection: 'column', gap: 3 }}>
                    {t('icons.strokeColor')}
                    <input
                      type="color"
                      value={iconStroke}
                      onChange={(e) => setIconStroke(e.target.value)}
                      style={{ width: '100%', height: 26, borderRadius: 6, border: '1px solid var(--border)', background: 'transparent', cursor: 'pointer' }}
                    />
                  </label>
                  <label style={{ fontSize: 10, color: 'var(--text-muted)', display: 'flex', flexDirection: 'column', gap: 3 }}>
                    {t('icons.fillColor')}
                    <div style={{ display: 'flex', gap: 3 }}>
                      <input
                        type="color"
                        value={iconFill === 'transparent' ? '#38bdf8' : iconFill}
                        onChange={(e) => setIconFill(e.target.value)}
                        style={{ flex: 1, height: 26, borderRadius: 6, border: '1px solid var(--border)', background: 'transparent', cursor: 'pointer' }}
                      />
                      <button
                        className="icon-btn"
                        style={{
                          width: 26,
                          height: 26,
                          fontSize: 10,
                          borderColor: iconFill === 'transparent' ? 'var(--accent)' : undefined,
                        }}
                        onClick={() => setIconFill(iconFill === 'transparent' ? '#38bdf8' : 'transparent')}
                        title={tl('transparent')}
                      >
                        ∅
                      </button>
                    </div>
                  </label>
                  <label style={{ fontSize: 10, color: 'var(--text-muted)', display: 'flex', flexDirection: 'column', gap: 3 }}>
                    {t('icons.bgColor')}
                    <input
                      type="color"
                      value={iconBgColor}
                      onChange={(e) => setIconBgColor(e.target.value)}
                      style={{ width: '100%', height: 26, borderRadius: 6, border: '1px solid var(--border)', background: 'transparent', cursor: 'pointer' }}
                    />
                  </label>
                </div>

                {/* Quick Stroke Swatches */}
                <div style={{ display: 'flex', gap: 5, alignItems: 'center' }}>
                  {ICON_SWATCHES.map((sw) => (
                    <button
                      key={sw}
                      onClick={() => setIconStroke(sw)}
                      style={{
                        width: 18,
                        height: 18,
                        borderRadius: '50%',
                        background: sw,
                        border: iconStroke === sw ? '2px solid var(--accent)' : '1px solid var(--border-strong)',
                      }}
                      title={sw}
                    />
                  ))}
                </div>

                {/* Background Shape */}
                <div className="segmented" style={{ width: '100%' }}>
                  {(
                    [
                      ['none', 'icons.bgNone'],
                      ['circle', 'icons.bgCircle'],
                      ['rounded', 'icons.bgRounded'],
                      ['pill', 'icons.bgPill'],
                    ] as const
                  ).map(([shape, key]) => (
                    <button
                      key={shape}
                      className={iconBgShape === shape ? 'active' : ''}
                      style={{ flex: 1, justifyContent: 'center', fontSize: 10, padding: '4px 4px' }}
                      onClick={() => setIconBgShape(shape)}
                    >
                      {shape === 'none' ? '∅' : shape === 'circle' ? '●' : shape === 'rounded' ? '▢' : '▭'}{' '}
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {t(key).split(' ')[0]}
                      </span>
                    </button>
                  ))}
                </div>

                {/* Glow & Animation Row */}
                <div style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: 6, alignItems: 'center' }}>
                  <button
                    className={`btn sm ${iconGlow ? 'primary' : ''}`}
                    onClick={() => setIconGlow((v) => !v)}
                  >
                    <Sun size={12} /> {tl('glow')}
                  </button>
                  <select
                    className="select"
                    style={{ padding: '4px 8px', fontSize: 11 }}
                    value={iconAnim}
                    onChange={(e) => setIconAnim(e.target.value as TextAnimationType)}
                  >
                    {ANIM_OPTIONS.map((anim) => (
                      <option key={anim} value={anim}>
                        {t('icons.animation')}: {anim}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Search */}
              <div className="search-box" style={{ margin: '0 0 8px 0' }}>
                <Search size={13} style={{ color: 'var(--text-muted)' }} />
                <input
                  value={iconQuery}
                  onChange={(e) => setIconQuery(e.target.value)}
                  placeholder={t('icons.search')}
                />
              </div>

              {/* Category Pills */}
              <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginBottom: 10 }}>
                {(
                  [
                    ['all', 'icons.catAll'],
                    ['cinema', 'icons.catCinema'],
                    ['social', 'icons.catSocial'],
                    ['arrows', 'icons.catArrows'],
                    ['audio', 'icons.catAudio'],
                    ['ui', 'icons.catUi'],
                    ['shapes', 'icons.catShapes'],
                    ['business', 'icons.catBusiness'],
                    ['education', 'icons.catEducation'],
                    ['culture', 'icons.catCulture'],
                  ] as const
                ).map(([cat, key]) => (
                  <button key={cat} style={pillStyle(iconCat === cat)} onClick={() => setIconCat(cat)}>
                    {t(key)}
                  </button>
                ))}
              </div>

              {/* Real Live-Styled Lucide Icons Grid */}
              <div className="card-grid-4">
                {filteredIcons.map((entry) => {
                  const IconComp = getLucideIcon(entry.name);
                  const bgRadius =
                    iconBgShape === 'circle'
                      ? '50%'
                      : iconBgShape === 'pill'
                      ? '999px'
                      : iconBgShape === 'rounded'
                      ? '10px'
                      : '0px';
                  return (
                    <button
                      key={entry.name}
                      className="fx-card"
                      style={{
                        alignItems: 'center',
                        justifyContent: 'center',
                        padding: '10px 4px 6px',
                        gap: 5,
                      }}
                      title={entry.name}
                      onClick={() => {
                        addIconClip(
                          entry.name,
                          {
                            iconName: entry.name,
                            strokeColor: iconStroke,
                            fillColor: iconFill,
                            strokeWidth: 2,
                            bgColor: iconBgColor,
                            bgShape: iconBgShape,
                            glowColor: iconGlow ? iconBgColor : 'transparent',
                            glowBlur: iconGlow ? 14 : 0,
                            animation: iconAnim,
                          },
                          useEditorStore.getState().playhead,
                        );
                        toast(`${entry.name} · ${t('toast.clipAdded')}`, 'ok');
                      }}
                    >
                      <div
                        style={{
                          width: iconBgShape === 'pill' ? 44 : 36,
                          height: 36,
                          borderRadius: bgRadius,
                          background: iconBgShape === 'none' ? 'transparent' : iconBgColor,
                          display: 'grid',
                          placeItems: 'center',
                          boxShadow: iconGlow ? `0 0 12px ${iconBgColor}` : undefined,
                          transition: 'transform 0.15s',
                        }}
                      >
                        <IconComp
                          size={20}
                          color={iconStroke}
                          fill={iconFill}
                          strokeWidth={2}
                        />
                      </div>
                      <span
                        style={{
                          fontSize: 9,
                          color: 'var(--text-muted)',
                          maxWidth: '100%',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {entry.name}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* ===================== 7. SHAPES ===================== */}
          {effectiveTab === 'shapes' && (() => {
            const keycapPreset = SHAPE_PRESETS.find((s) => s.id === 'keycap-combo');
            const buttonPreset = SHAPE_PRESETS.find((s) => s.id === 'button-click');
            const mousePresets = MOUSE_SHAPE_IDS.map((id) =>
              SHAPE_PRESETS.find((s) => s.id === id),
            ).filter((s): s is (typeof SHAPE_PRESETS)[number] => Boolean(s));
            const classicShapes = SHAPE_PRESETS.filter((s) => s.category !== 'tutorial');
            const keycapTokens = parseKeycapTokens(keycapCombo);
            const activeKeycapThemeMeta =
              KEYCAP_THEME_META.find((tm) => tm.id === keycapTheme) ?? KEYCAP_THEME_META[0];
            const tileStyle = getKeycapTileStyle(keycapTheme);

            return (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {/* === SECTION 1: Mouse, Cliques & Teclas de Atalho === */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    fontSize: 11,
                    fontWeight: 800,
                    textTransform: 'uppercase',
                    letterSpacing: 0.5,
                    color: 'var(--accent)',
                    padding: '2px 2px 0',
                  }}
                >
                  <Keyboard size={13} />
                  <span>{tl('tutorialSectionTitle')}</span>
                </div>

                {/* 1A. Construtor de Teclas Combinadas (keycap-combo) */}
                <div className="prop-group">
                  <div className="prop-group-title">
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                      <Keyboard size={12} style={{ color: 'var(--accent)' }} />
                      {tl('keycapBuilderTitle')}
                    </span>
                    <span style={{ fontSize: 10, color: 'var(--gold)', fontWeight: 800 }}>3D</span>
                  </div>

                  {/* Live 3D Visual Keycap Preview */}
                  <div
                    style={{
                      minHeight: 68,
                      padding: '12px 10px',
                      borderRadius: 10,
                      background:
                        keycapTheme === 'apple-light'
                          ? 'radial-gradient(circle at 50% 35%, #334155, #0f172a 85%)'
                          : keycapTheme === 'neon-cyber'
                          ? 'radial-gradient(circle at 50% 50%, rgba(34,211,238,0.18), #040712 85%)'
                          : 'radial-gradient(circle at 50% 30%, rgba(99,102,241,0.18), #070b14 85%)',
                      border: '1px solid var(--border)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexWrap: 'wrap',
                      gap: 6,
                    }}
                  >
                    {keycapTokens.map((tok, idx) => (
                      <React.Fragment key={`${tok}-${idx}`}>
                        {idx > 0 && (
                          <span
                            style={{
                              fontSize: 12,
                              fontWeight: 800,
                              color: keycapTheme === 'neon-cyber' ? '#22d3ee' : 'rgba(226,232,240,0.7)',
                            }}
                          >
                            +
                          </span>
                        )}
                        <span
                          style={{
                            ...tileStyle,
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            minWidth: tok.length > 2 ? 40 : 32,
                            height: 32,
                            padding: '0 10px',
                            borderRadius: 7,
                            fontFamily: 'JetBrains Mono, Inter, monospace',
                            fontSize: 12,
                            fontWeight: 800,
                            letterSpacing: 0.3,
                            transform: 'translateY(-1px)',
                          }}
                        >
                          {tok}
                        </span>
                      </React.Fragment>
                    ))}
                  </div>

                  {/* Editable Combo Input */}
                  <input
                    className="input"
                    style={{ padding: '6px 9px', fontSize: 12, fontFamily: 'JetBrains Mono, monospace', fontWeight: 700 }}
                    value={keycapCombo}
                    onChange={(e) => setKeycapCombo(e.target.value)}
                    placeholder={tl('keycapPlaceholder')}
                  />

                  {/* Quick Combo Pills (12 KEYCAP_COMBO_PRESETS) */}
                  <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                    {KEYCAP_COMBO_PRESETS.map((kp) => (
                      <button
                        key={kp.id}
                        type="button"
                        style={{
                          ...pillStyle(keycapCombo.trim().toLowerCase() === kp.combo.toLowerCase()),
                          fontFamily: 'JetBrains Mono, monospace',
                          fontSize: 10,
                          padding: '3px 7px',
                        }}
                        title={kp.label[lang]}
                        onClick={() => setKeycapCombo(kp.combo)}
                      >
                        {kp.combo}
                      </button>
                    ))}
                  </div>

                  {/* 4 Keycap Theme Buttons */}
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 5 }}>
                    {KEYCAP_THEME_META.map((tm) => {
                      const active = keycapTheme === tm.id;
                      return (
                        <button
                          key={tm.id}
                          type="button"
                          className={`btn sm ${active ? 'primary' : ''}`}
                          style={{ justifyContent: 'center', fontSize: 10.5 }}
                          onClick={() => setKeycapTheme(tm.id)}
                        >
                          {tm.label[lang]}
                        </button>
                      );
                    })}
                  </div>

                  {/* Insert Keycaps CTA */}
                  <button
                    type="button"
                    className="btn sm primary block"
                    onClick={() => {
                      const cleanLabel = keycapCombo.trim() || 'Ctrl+C';
                      addShapeClip(
                        'keycap-combo',
                        {
                          ...(keycapPreset?.defaultConfig ?? {}),
                          label: cleanLabel,
                          keycapTheme,
                          strokeColor: activeKeycapThemeMeta.strokeColor,
                          fillColor: activeKeycapThemeMeta.fillColor,
                        },
                        useEditorStore.getState().playhead,
                      );
                      toast(`${cleanLabel} · ${t('toast.clipAdded')}`, 'ok');
                    }}
                  >
                    {tl('insertKeycaps')}
                  </button>
                </div>

                {/* 1B. Construtor de Clique em Botão (button-click) */}
                <div className="prop-group">
                  <div className="prop-group-title">
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                      <MousePointerClick size={12} style={{ color: 'var(--accent)' }} />
                      {tl('buttonBuilderTitle')}
                    </span>
                  </div>

                  {/* Live Animated Button Click Preview */}
                  <div
                    style={{
                      position: 'relative',
                      height: 58,
                      borderRadius: 10,
                      background: 'radial-gradient(circle at 50% 50%, rgba(37,99,235,0.16), #070b14 85%)',
                      border: '1px solid var(--border)',
                      display: 'grid',
                      placeItems: 'center',
                      overflow: 'hidden',
                    }}
                  >
                    <div
                      style={{
                        position: 'relative',
                        padding: '6px 18px',
                        borderRadius: 9,
                        background: 'linear-gradient(135deg, #2563eb, #38bdf8)',
                        color: '#ffffff',
                        fontWeight: 800,
                        fontSize: 12,
                        boxShadow: '0 4px 14px rgba(37,99,235,0.45)',
                      }}
                    >
                      {buttonLabel.trim() || 'Exportar'}
                      <svg
                        viewBox="0 0 48 48"
                        width="28"
                        height="28"
                        style={{ position: 'absolute', right: -12, bottom: -13, pointerEvents: 'none' }}
                      >
                        <circle cx="14" cy="14" r="5" fill="none" stroke="#fde047" strokeWidth="2.2">
                          <animate attributeName="r" values="4;14" dur="1.3s" repeatCount="indefinite" />
                          <animate attributeName="opacity" values="0.95;0" dur="1.3s" repeatCount="indefinite" />
                        </circle>
                        <path
                          d="M 14 14 L 14 38 L 21 31 L 26 41 L 30 39 L 25 29 L 34 29 Z"
                          fill="#ffffff"
                          stroke="#0f172a"
                          strokeWidth="2.2"
                          strokeLinejoin="round"
                        />
                      </svg>
                    </div>
                  </div>

                  <input
                    className="input"
                    style={{ padding: '6px 9px', fontSize: 12 }}
                    value={buttonLabel}
                    onChange={(e) => setButtonLabel(e.target.value)}
                    placeholder={tl('buttonPlaceholder')}
                  />

                  <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                    {BUTTON_QUICK_LABELS.map((lbl) => (
                      <button
                        key={lbl}
                        type="button"
                        style={pillStyle(buttonLabel.trim() === lbl)}
                        onClick={() => setButtonLabel(lbl)}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    className="btn sm primary block"
                    onClick={() => {
                      const cleanLabel = buttonLabel.trim() || 'Exportar';
                      addShapeClip(
                        'button-click',
                        {
                          ...(buttonPreset?.defaultConfig ?? {}),
                          label: cleanLabel,
                          clickRipple: true,
                        },
                        useEditorStore.getState().playhead,
                      );
                      toast(`${cleanLabel} · ${t('toast.clipAdded')}`, 'ok');
                    }}
                  >
                    {tl('insertButton')}
                  </button>
                </div>

                {/* 1C. Ponteiros e Cliques de Mouse */}
                <div className="prop-group">
                  <div className="prop-group-title">
                    <span>{tl('mousePointersTitle')}</span>
                    <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>{mousePresets.length}</span>
                  </div>
                  <div className="card-grid-2">
                    {mousePresets.map((sh) => (
                      <button
                        key={sh.id}
                        type="button"
                        className="fx-card"
                        onClick={() => {
                          addShapeClip(sh.id, { ...sh.defaultConfig }, useEditorStore.getState().playhead);
                          toast(`${sh.name[lang]} · ${t('toast.clipAdded')}`, 'ok');
                        }}
                      >
                        <div
                          className="fx-thumb"
                          style={{
                            display: 'grid',
                            placeItems: 'center',
                            background: 'radial-gradient(circle at 50% 50%, rgba(56,189,248,0.14), #0a0f1d 80%)',
                          }}
                        >
                          {renderMouseCardSvg(sh.id, sh.defaultConfig.strokeColor)}
                        </div>
                        <div className="fx-label">
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{sh.name[lang]}</span>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>

                {/* === SECTION 2: Classic 10 Geometric Shapes === */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    fontSize: 11,
                    fontWeight: 800,
                    textTransform: 'uppercase',
                    letterSpacing: 0.5,
                    color: 'var(--text-muted)',
                    padding: '4px 2px 0',
                  }}
                >
                  <Shapes size={13} />
                  <span>{tl('geometricShapesTitle')}</span>
                </div>

                {/* Shape Customizer */}
                <div className="prop-group">
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                    <label style={{ fontSize: 10.5, color: 'var(--text-muted)', display: 'flex', flexDirection: 'column', gap: 3 }}>
                      {t('shapes.strokeColor')}
                      <input
                        type="color"
                        value={shapeStroke}
                        onChange={(e) => setShapeStroke(e.target.value)}
                        style={{ width: '100%', height: 26, borderRadius: 6, border: '1px solid var(--border)', background: 'transparent', cursor: 'pointer' }}
                      />
                    </label>
                    <label style={{ fontSize: 10.5, color: 'var(--text-muted)', display: 'flex', flexDirection: 'column', gap: 3 }}>
                      {t('shapes.fillColor')}
                      <div style={{ display: 'flex', gap: 4 }}>
                        <input
                          type="color"
                          value={shapeFill.startsWith('#') ? shapeFill : '#38bdf8'}
                          onChange={(e) => {
                            setShapeFillTransparent(false);
                            setShapeFill(e.target.value);
                          }}
                          style={{ flex: 1, height: 26, borderRadius: 6, border: '1px solid var(--border)', background: 'transparent', cursor: 'pointer' }}
                        />
                        <button
                          className="icon-btn"
                          style={{
                            width: 26,
                            height: 26,
                            fontSize: 10,
                            borderColor: shapeFillTransparent ? 'var(--accent)' : undefined,
                          }}
                          onClick={() => setShapeFillTransparent((v) => !v)}
                          title={tl('transparent')}
                        >
                          ∅
                        </button>
                      </div>
                    </label>
                  </div>

                  <div className="slider-row">
                    <div className="slider-head">
                      <span>{t('shapes.strokeWidth')}</span>
                      <span>{shapeWidth}px</span>
                    </div>
                    <input
                      type="range"
                      min={1}
                      max={12}
                      value={shapeWidth}
                      onChange={(e) => setShapeWidth(Number(e.target.value))}
                    />
                  </div>
                </div>

                {/* 10 Classic Vector Shape Cards */}
                <div className="card-grid-2">
                  {classicShapes.map((sh) => {
                    const effectiveFill = shapeFillTransparent
                      ? 'transparent'
                      : sh.id === 'arrow' || sh.id === 'curved-arrow' || sh.id === 'highlight-frame'
                      ? 'transparent'
                      : shapeFill;
                    return (
                      <button
                        key={sh.id}
                        className="fx-card"
                        onClick={() => {
                          const stylePatch: Partial<ShapeStyleConfig> = {
                            ...sh.defaultConfig,
                            strokeColor: shapeStroke,
                            fillColor: shapeFillTransparent ? 'transparent' : effectiveFill,
                            strokeWidth: shapeWidth,
                          };
                          addShapeClip(sh.id, stylePatch, useEditorStore.getState().playhead);
                          toast(`${sh.name[lang]} · ${t('toast.clipAdded')}`, 'ok');
                        }}
                      >
                        <div
                          className="fx-thumb"
                          style={{
                            display: 'grid',
                            placeItems: 'center',
                            background: 'radial-gradient(circle at 50% 50%, rgba(56,189,248,0.12), #0a0f1d 80%)',
                          }}
                        >
                          <svg viewBox="0 0 100 100" width="66" height="54">
                            <path
                              d={sh.svgPreview}
                              fill={effectiveFill}
                              stroke={shapeStroke}
                              strokeWidth={shapeWidth}
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          </svg>
                        </div>
                        <div className="fx-label">
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{sh.name[lang]}</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })()}

          {/* ===================== 8. ON-SCREEN DRAWING ===================== */}
          {effectiveTab === 'draw' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <button
                className={`btn block ${drawBrush.active ? 'gold' : 'primary'}`}
                onClick={() => setDrawBrush({ active: !drawBrush.active })}
              >
                <Brush size={15} />
                {drawBrush.active ? t('draw.disable') : t('draw.enable')}
              </button>

              {drawBrush.active && (
                <div
                  style={{
                    padding: '8px 10px',
                    borderRadius: 9,
                    background: 'rgba(245, 185, 66, 0.14)',
                    border: '1px solid rgba(245, 185, 66, 0.45)',
                    color: 'var(--gold)',
                    fontSize: 11.5,
                    fontWeight: 600,
                  }}
                >
                  {t('draw.activeBanner')}
                </div>
              )}

              <div className="prop-group">
                <div className="prop-group-title">{t('draw.title')}</div>
                <div className="card-grid-2">
                  {(
                    [
                      ['pen', 'draw.pen', Pen],
                      ['highlighter', 'draw.highlighter', Highlighter],
                      ['neon', 'draw.neon', Flame],
                      ['eraser', 'draw.eraser', Eraser],
                    ] as const
                  ).map(([toolId, key, ToolIcon]) => {
                    const active = drawBrush.tool === toolId;
                    return (
                      <button
                        key={toolId}
                        className={`btn sm ${active ? 'primary' : ''}`}
                        onClick={() => setDrawBrush({ tool: toolId, active: true })}
                      >
                        <ToolIcon size={13} /> {t(key)}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="prop-group">
                <div className="prop-group-title">
                  <span>{t('draw.color')}</span>
                  <span style={{ color: drawBrush.color }}>{drawBrush.color}</span>
                </div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                  {DRAW_SWATCHES.map((sw) => (
                    <button
                      key={sw}
                      onClick={() => setDrawBrush({ color: sw })}
                      style={{
                        width: 24,
                        height: 24,
                        borderRadius: '50%',
                        background: sw,
                        border: drawBrush.color === sw ? '2.5px solid var(--accent)' : '1px solid var(--border-strong)',
                        boxShadow: drawBrush.color === sw ? '0 0 8px var(--accent-glow)' : undefined,
                      }}
                    />
                  ))}
                  <input
                    type="color"
                    value={drawBrush.color}
                    onChange={(e) => setDrawBrush({ color: e.target.value })}
                    style={{ width: 28, height: 26, borderRadius: 6, border: '1px solid var(--border)', background: 'transparent', cursor: 'pointer' }}
                  />
                </div>

                <div className="slider-row" style={{ marginTop: 4 }}>
                  <div className="slider-head">
                    <span>{t('draw.brushSize')}</span>
                    <span>{drawBrush.width}px</span>
                  </div>
                  <input
                    type="range"
                    min={2}
                    max={40}
                    value={drawBrush.width}
                    onChange={(e) => setDrawBrush({ width: Number(e.target.value) })}
                  />
                </div>

                {/* Live Stroke Preview */}
                <div
                  style={{
                    height: 36,
                    borderRadius: 8,
                    background: '#080c17',
                    border: '1px solid var(--border)',
                    display: 'grid',
                    placeItems: 'center',
                  }}
                >
                  <div
                    style={{
                      width: '72%',
                      height: Math.min(24, Math.max(2, drawBrush.width * 0.6)),
                      borderRadius: 99,
                      background: drawBrush.tool === 'eraser' ? '#64748b' : drawBrush.color,
                      opacity: drawBrush.tool === 'highlighter' ? 0.45 : 1,
                      boxShadow: drawBrush.tool === 'neon' ? `0 0 12px ${drawBrush.color}` : undefined,
                    }}
                  />
                </div>
              </div>

              <button
                className="btn block"
                onClick={() => {
                  undoLastDrawingStroke();
                  toast(tl('strokeUndone'), 'info');
                }}
              >
                <Undo2 size={14} /> {t('draw.undoStroke')}
              </button>

              <p style={{ margin: 0, fontSize: 11, color: 'var(--text-muted)', lineHeight: 1.45 }}>
                {t('draw.hint')}
              </p>
            </div>
          )}

          {/* ===================== 9. COLOR FILTERS ===================== */}
          {effectiveTab === 'filters' && (
            <div>
              <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginBottom: 10 }}>
                {(
                  [
                    ['all', t('common.all')],
                    ['neutral', tl('catNeutral')],
                    ['cinema', tl('catCinema')],
                    ['vintage', tl('catVintage')],
                    ['mood', tl('catMood')],
                    ['vibrant', tl('catVibrant')],
                  ] as const
                ).map(([cat, label]) => (
                  <button key={cat} style={pillStyle(filterCat === cat)} onClick={() => setFilterCat(cat)}>
                    {label}
                  </button>
                ))}
              </div>

              <div className="card-grid-2">
                {filteredColorPresets.map((preset) => {
                  const active = targetVisualClip?.color.presetId === preset.id;
                  return (
                    <button
                      key={preset.id}
                      className={`fx-card ${active ? 'active' : ''}`}
                      onClick={() => handleApplyColorPreset(preset)}
                    >
                      <div className="fx-thumb">
                        <div className="mini-scene" style={{ filter: preset.cssFilter }} />
                        {preset.grade.vignette > 0 && (
                          <div
                            style={{
                              position: 'absolute',
                              inset: 0,
                              pointerEvents: 'none',
                              background: `radial-gradient(circle, transparent 42%, rgba(0,0,0,${(
                                preset.grade.vignette / 115
                              ).toFixed(2)}) 100%)`,
                            }}
                          />
                        )}
                        {active && (
                          <span className="fx-badge">
                            <Check size={10} />
                          </span>
                        )}
                      </div>
                      <div className="fx-label">
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {preset.name[lang]}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* ===================== 10. VFX SPECIAL EFFECTS ===================== */}
          {effectiveTab === 'vfx' && (
            <div>
              <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginBottom: 10 }}>
                {(
                  [
                    ['all', 'vfx.catAll'],
                    ['glitch', 'vfx.catGlitch'],
                    ['retro', 'vfx.catRetro'],
                    ['motion', 'vfx.catMotion'],
                    ['fire', 'vfx.catFire'],
                    ['tech', 'vfx.catTech'],
                    ['party', 'vfx.catParty'],
                    ['weather', 'vfx.catWeather'],
                    ['light', 'vfx.catLight'],
                    ['stylize', 'vfx.catStylize'],
                    ['premium', 'vfx.catPremium'],
                  ] as const
                ).map(([cat, key]) => (
                  <button key={cat} style={pillStyle(vfxCat === cat)} onClick={() => setVfxCat(cat)}>
                    {t(key)}
                  </button>
                ))}
              </div>

              <label className="vfx-layer-toggle">
                <input type="checkbox" checked={vfxAsLayer} onChange={(e) => setVfxAsLayer(e.target.checked)} />
                <span>{tl('vfxAsLayer')}</span>
              </label>

              <div className="card-grid-2">
                {filteredVfx.map((vfx) => {
                  const active =
                    (selectedClip?.kind === 'effect' ? selectedClip : targetVisualClip)?.vfx.type === vfx.id;
                  return (
                    <button
                      key={vfx.id}
                      className={`fx-card ${active ? 'active' : ''}`}
                      onClick={() => handleApplyVfxPreset(vfx)}
                    >
                      <div className={`fx-thumb vfx-${vfx.id}`}>
                        {vfx.premium ? <PremiumVfxThumb type={vfx.id} active={active} /> : <div className="mini-scene" />}
                        {vfx.premium && !active && <span className="fx-badge fx-premium">PRO</span>}
                        {active && (
                          <span className="fx-badge">
                            <Check size={10} />
                          </span>
                        )}
                      </div>
                      <div className="fx-label">
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {vfx.name[lang]}
                        </span>
                        <span
                          style={{
                            width: 7,
                            height: 7,
                            borderRadius: '50%',
                            background: vfx.accentColor,
                            flexShrink: 0,
                          }}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* ===================== 11. AUDIO & PROCEDURAL SFX ===================== */}
          {effectiveTab === 'audio' && (
            <div>
              {/* Hero Voiceover Card */}
              <div
                className="prop-group"
                style={{
                  marginBottom: 10,
                  background: 'linear-gradient(135deg, rgba(244,63,94,0.16), rgba(249,115,22,0.12))',
                  borderColor: 'rgba(244,63,94,0.38)',
                }}
              >
                <button
                  className="btn block"
                  style={{
                    background: 'linear-gradient(135deg, #e11d48 0%, #f97316 100%)',
                    color: '#fff',
                    borderColor: 'transparent',
                    boxShadow: '0 4px 16px rgba(225, 29, 72, 0.35)',
                  }}
                  onClick={() => openModal('voiceover', true)}
                >
                  <Mic size={15} /> {tl('recordExternalVo')}
                </button>
                <div style={{ fontSize: 10.5, color: 'var(--text-muted)', lineHeight: 1.35 }}>
                  {t('voiceover.externalHint')}
                </div>
              </div>

              {/* SFX Search & Categories */}
              <div className="search-box" style={{ margin: '0 0 8px 0' }}>
                <Search size={13} style={{ color: 'var(--text-muted)' }} />
                <input
                  value={sfxQuery}
                  onChange={(e) => setSfxQuery(e.target.value)}
                  placeholder={t('sfx.search')}
                />
                <span style={{ fontSize: 10, color: 'var(--text-muted)', fontWeight: 700, flexShrink: 0 }}>
                  {filteredSfx.length}/{SFX_PRESETS.length}
                </span>
              </div>

              <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginBottom: 10 }}>
                {(
                  [
                    ['all', 'sfxAll'],
                    ['music', 'sfxMusic'],
                    ['transition', 'sfxTransition'],
                    ['ui', 'sfxUi'],
                    ['cartoon', 'sfxCartoon'],
                    ['horror', 'sfxHorror'],
                    ['sports', 'sfxSports'],
                    ['nature', 'sfxNature'],
                    ['cinematic', 'sfxCinematic'],
                    ['alert', 'sfxAlert'],
                    ['retro', 'sfxRetro'],
                  ] as const
                ).map(([cat, labelKey]) => (
                  <button key={cat} style={pillStyle(sfxCat === cat)} onClick={() => setSfxCat(cat)}>
                    {tl(labelKey)}
                  </button>
                ))}
              </div>

              {/* Procedural SFX & Soundscapes Cards */}
              <div>
                {filteredSfx.map((sfx) => {
                  const SfxIcon = getLucideIcon(sfx.icon);
                  const isPlaying = playingSfxId === sfx.id;
                  return (
                    <div
                      key={sfx.id}
                      className="sfx-card"
                      style={isPlaying ? { borderColor: 'var(--ok)' } : undefined}
                    >
                      <button
                        className={`icon-btn ${isPlaying ? 'active' : ''}`}
                        style={{ width: 28, height: 28, flexShrink: 0 }}
                        onClick={() => handlePreviewSfx(sfx.id, sfx.duration)}
                        title={t('sfx.preview')}
                      >
                        <Play size={12} fill={isPlaying ? 'currentColor' : 'none'} />
                      </button>

                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 4,
                            fontSize: 11.5,
                            fontWeight: 700,
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}
                        >
                          <SfxIcon size={12} style={{ color: 'var(--accent)', flexShrink: 0 }} />
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {sfx.name[lang]}
                          </span>
                        </div>
                        <div style={{ fontSize: 9.5, color: 'var(--text-muted)' }}>
                          {sfx.duration.toFixed(2)}s
                        </div>
                      </div>

                      <div className="sfx-bars" aria-hidden="true">
                        {sfx.waveform.slice(0, 12).map((amp, i) => (
                          <span
                            key={i}
                            style={{
                              height: `${Math.max(18, Math.round(amp * 100))}%`,
                              animationDelay: `${i * 45}ms`,
                              background: isPlaying ? 'var(--ok)' : undefined,
                            }}
                          />
                        ))}
                      </div>

                      <button
                        className="btn sm primary"
                        style={{ padding: '4px 7px', fontSize: 10.5, flexShrink: 0 }}
                        onClick={() => handleAddSfx(sfx.id, sfx.name[lang])}
                        title={t('sfx.addToTimeline')}
                      >
                        <Plus size={11} />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* ===================== 12. UTILITIES ===================== */}
          {effectiveTab === 'utilities' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {/* Aspect Ratio Quick Switcher */}
              <div className="prop-group">
                <div className="prop-group-title">
                  <span>{t('topbar.aspectRatio')}</span>
                  <span style={{ color: 'var(--accent)' }}>{project.aspectRatio}</span>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 5 }}>
                  {ASPECT_RATIOS.map((ar) => {
                    const active = project.aspectRatio === ar.id;
                    const ratioMap: Record<AspectRatioId, { w: number; h: number }> = {
                      '16:9': { w: 22, h: 13 },
                      '9:16': { w: 12, h: 20 },
                      '1:1': { w: 16, h: 16 },
                      '4:5': { w: 14, h: 18 },
                      '21:9': { w: 24, h: 10 },
                    };
                    const box = ratioMap[ar.id];
                    return (
                      <button
                        key={ar.id}
                        className={`fx-card ${active ? 'active' : ''}`}
                        style={{
                          alignItems: 'center',
                          justifyContent: 'center',
                          padding: '7px 3px',
                          gap: 5,
                        }}
                        onClick={() => {
                          setAspectRatio(ar.id);
                          toast(`${ar.label} (${ar.width}×${ar.height})`, 'ok');
                        }}
                        title={ar.description[lang]}
                      >
                        <div
                          style={{
                            width: box.w,
                            height: box.h,
                            borderRadius: 3,
                            border: `1.5px solid ${active ? 'var(--gold)' : 'var(--accent)'}`,
                            background: active ? 'rgba(245,185,66,0.2)' : 'rgba(56,189,248,0.12)',
                          }}
                        />
                        <span style={{ fontSize: 10, fontWeight: 700 }}>{ar.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Quick Clip Studio Actions */}
              <div className="prop-group">
                <div className="prop-group-title">{tl('quickActions')}</div>
                <div className="card-grid-2">
                  <button
                    className="btn sm"
                    onClick={() => {
                      const ok = splitAtPlayhead();
                      if (ok) toast(t('toast.clipSplit'), 'ok');
                      else toast(t('inspector.noSelection'), 'warn');
                    }}
                  >
                    <Scissors size={12} /> {t('timeline.split')}
                  </button>
                  <button
                    className="btn sm"
                    onClick={() => {
                      if (!selectedClipId) {
                        toast(t('inspector.noSelection'), 'warn');
                        return;
                      }
                      duplicateClip();
                      toast(t('toast.clipDuplicated'), 'ok');
                    }}
                  >
                    <Copy size={12} /> {t('timeline.duplicate')}
                  </button>
                  <button
                    className="btn sm"
                    onClick={() => {
                      if (!selectedClipId) {
                        toast(t('inspector.noSelection'), 'warn');
                        return;
                      }
                      freezeFrameAtPlayhead();
                      toast(t('utilities.freezeFrame'), 'ok');
                    }}
                  >
                    <Snowflake size={12} /> {t('utilities.freezeFrame').split(' (')[0]}
                  </button>
                  <button
                    className="btn sm"
                    onClick={() => {
                      if (selectedClip?.kind !== 'video') {
                        toast(tl('noAudioClip'), 'warn');
                        return;
                      }
                      detachAudio();
                      toast(t('media.detachAudio'), 'ok');
                    }}
                  >
                    <Layers size={12} /> {t('media.detachAudio')}
                  </button>
                  <button
                    className="btn sm"
                    style={{ gridColumn: '1 / -1' }}
                    onClick={() => {
                      if (!selectedClipId) {
                        toast(t('inspector.noSelection'), 'warn');
                        return;
                      }
                      reverseClip();
                      toast(t('utilities.reverse'), 'ok');
                    }}
                  >
                    <RotateCcw size={12} /> {t('utilities.reverse')}
                  </button>
                </div>
              </div>

              {/* Markers */}
              <div className="prop-group">
                <div className="prop-group-title">{t('utilities.markersTitle')}</div>
                <div style={{ display: 'flex', gap: 6 }}>
                  <input
                    className="input"
                    style={{ padding: '5px 8px', fontSize: 11.5 }}
                    value={markerLabel}
                    onChange={(e) => setMarkerLabel(e.target.value)}
                    placeholder={t('utilities.markerLabel')}
                  />
                  <button
                    className="btn sm primary"
                    onClick={() => {
                      addMarker(markerLabel.trim() || undefined, useEditorStore.getState().playhead);
                      setMarkerLabel('');
                      toast(t('utilities.addMarker'), 'ok');
                    }}
                  >
                    <Bookmark size={12} /> {t('common.add')}
                  </button>
                </div>
              </div>

              {/* Silence Detector & AI Cut */}
              <div className="prop-group">
                <div className="prop-group-title">
                  <span>{t('utilities.silenceTitle')}</span>
                  <VolumeX size={13} style={{ color: 'var(--accent)' }} />
                </div>
                <p style={{ margin: 0, fontSize: 11, color: 'var(--text-muted)' }}>
                  {t('utilities.silenceDesc')}
                </p>
                <div className="slider-row">
                  <div className="slider-head">
                    <span>{t('utilities.silenceThreshold')}</span>
                    <span>{silenceDb} dB</span>
                  </div>
                  <input
                    type="range"
                    min={-55}
                    max={-15}
                    value={silenceDb}
                    onChange={(e) => setSilenceDb(Number(e.target.value))}
                  />
                </div>
                <div className="slider-row">
                  <div className="slider-head">
                    <span>{t('utilities.minSilence')}</span>
                    <span>{minSilenceSec.toFixed(2)}s</span>
                  </div>
                  <input
                    type="range"
                    min={0.2}
                    max={2.0}
                    step={0.05}
                    value={minSilenceSec}
                    onChange={(e) => setMinSilenceSec(Number(e.target.value))}
                  />
                </div>
                <button
                  className="btn sm ai-glow block"
                  disabled={analyzingSilence}
                  onClick={handleAutoRemoveSilences}
                >
                  <BrainCircuit size={13} />
                  {analyzingSilence ? t('utilities.analyzing') : tl('removeSilencesAi')}
                </button>
              </div>
            </div>
          )}
        </div>

        {/* GCP Signature Attribution Card */}
        <div style={{ padding: '8px 10px', borderTop: '1px solid var(--border)', background: 'var(--bg-elev)' }}>
          <div className="dev-badge" style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
            <div>
              <span>{tl('devBy')} </span>
              <strong style={{ display: 'inline' }}>Bruno Albertini</strong>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, flexWrap: 'wrap' }}>
              <button
                className="dev-org"
                onClick={() => openUrl(DEV_URL)}
                style={{ fontSize: 10.5 }}
              >
                Gestão Cultural Pro <ExternalLink size={10} />
              </button>
              <button
                onClick={() => openModal('support', true)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  padding: '3px 7px',
                  borderRadius: 99,
                  fontSize: 10,
                  fontWeight: 700,
                  background: 'color-mix(in srgb, var(--pink) 18%, var(--panel))',
                  border: '1px solid color-mix(in srgb, var(--pink) 42%, transparent)',
                  color: 'var(--pink)',
                }}
              >
                {tl('supportProject')} ♥
              </button>
            </div>
          </div>
        </div>
      </div>
    </aside>
  );
};

// Keep Square icon referenced cleanly if needed by tree-shakers
void Square;
