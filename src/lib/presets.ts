import type {
  AspectRatioId,
  AudioDspConfig,
  ColorGrade,
  ExportPreset,
  IconStyleConfig,
  Lang,
  MaskConfig,
  MaskShape,
  ProjectData,
  ShapeKind,
  ShapeStyleConfig,
  TextStyleConfig,
  TransitionConfig,
  TransitionType,
  TransformConfig,
  VfxConfig,
  VfxType,
} from '../types/editor';

export interface AspectRatioPreset {
  id: AspectRatioId;
  label: string;
  width: number;
  height: number;
  description: Record<Lang, string>;
}

export const ASPECT_RATIOS: AspectRatioPreset[] = [
  {
    id: '16:9',
    label: '16:9',
    width: 1920,
    height: 1080,
    description: {
      pt: 'Widescreen (YouTube / TV)',
      en: 'Widescreen (YouTube / TV)',
      es: 'Panorámico (YouTube / TV)',
    },
  },
  {
    id: '9:16',
    label: '9:16',
    width: 1080,
    height: 1920,
    description: {
      pt: 'Vertical (Reels / TikTok / Shorts)',
      en: 'Vertical (Reels / TikTok / Shorts)',
      es: 'Vertical (Reels / TikTok / Shorts)',
    },
  },
  {
    id: '1:1',
    label: '1:1',
    width: 1080,
    height: 1080,
    description: {
      pt: 'Quadrado (Feed / LinkedIn)',
      en: 'Square (Feed / LinkedIn)',
      es: 'Cuadrado (Feed / LinkedIn)',
    },
  },
  {
    id: '4:5',
    label: '4:5',
    width: 1080,
    height: 1350,
    description: {
      pt: 'Retrato Feed (Instagram)',
      en: 'Portrait Feed (Instagram)',
      es: 'Retrato Feed (Instagram)',
    },
  },
  {
    id: '21:9',
    label: '21:9',
    width: 2560,
    height: 1080,
    description: {
      pt: 'Cinema Ultrawide',
      en: 'Cinema Ultrawide',
      es: 'Cine Ultrawide',
    },
  },
];

// ============================================================================
// Transitions (21)
// ============================================================================

export type TransitionCategory = 'none' | 'dissolve' | 'slide' | 'wipe' | 'zoom' | 'creative';

export interface TransitionPreset {
  id: TransitionType;
  name: Record<Lang, string>;
  category: TransitionCategory;
  defaultDuration: number;
  previewClass: string;
  accentColor: string;
}

export const TRANSITION_PRESETS: TransitionPreset[] = [
  {
    id: 'none',
    name: { pt: 'Nenhuma', en: 'None', es: 'Ninguna' },
    category: 'none',
    defaultDuration: 0,
    previewClass: 'tr-none',
    accentColor: '#64748b',
  },
  {
    id: 'cross-dissolve',
    name: { pt: 'Cross Dissolve', en: 'Cross Dissolve', es: 'Disolución Cruzada' },
    category: 'dissolve',
    defaultDuration: 0.6,
    previewClass: 'tr-dissolve',
    accentColor: '#6366f1',
  },
  {
    id: 'dip-black',
    name: { pt: 'Fade para Preto', en: 'Dip to Black', es: 'Fundido a Negro' },
    category: 'dissolve',
    defaultDuration: 0.7,
    previewClass: 'tr-dip-black',
    accentColor: '#334155',
  },
  {
    id: 'dip-white',
    name: { pt: 'Fade para Branco', en: 'Dip to White', es: 'Fundido a Blanco' },
    category: 'dissolve',
    defaultDuration: 0.6,
    previewClass: 'tr-dip-white',
    accentColor: '#e2e8f0',
  },
  {
    id: 'slide-left',
    name: { pt: 'Deslizar Esquerda', en: 'Slide Left', es: 'Deslizar Izquierda' },
    category: 'slide',
    defaultDuration: 0.5,
    previewClass: 'tr-slide-left',
    accentColor: '#3b82f6',
  },
  {
    id: 'slide-right',
    name: { pt: 'Deslizar Direita', en: 'Slide Right', es: 'Deslizar Derecha' },
    category: 'slide',
    defaultDuration: 0.5,
    previewClass: 'tr-slide-right',
    accentColor: '#2563eb',
  },
  {
    id: 'slide-up',
    name: { pt: 'Deslizar Cima', en: 'Slide Up', es: 'Deslizar Arriba' },
    category: 'slide',
    defaultDuration: 0.5,
    previewClass: 'tr-slide-up',
    accentColor: '#0ea5e9',
  },
  {
    id: 'slide-down',
    name: { pt: 'Deslizar Baixo', en: 'Slide Down', es: 'Deslizar Abajo' },
    category: 'slide',
    defaultDuration: 0.5,
    previewClass: 'tr-slide-down',
    accentColor: '#06b6d4',
  },
  {
    id: 'wipe-left',
    name: { pt: 'Cortina Esquerda', en: 'Wipe Left', es: 'Barrido Izquierda' },
    category: 'wipe',
    defaultDuration: 0.55,
    previewClass: 'tr-wipe-left',
    accentColor: '#10b981',
  },
  {
    id: 'wipe-right',
    name: { pt: 'Cortina Direita', en: 'Wipe Right', es: 'Barrido Derecha' },
    category: 'wipe',
    defaultDuration: 0.55,
    previewClass: 'tr-wipe-right',
    accentColor: '#059669',
  },
  {
    id: 'wipe-up',
    name: { pt: 'Cortina Cima', en: 'Wipe Up', es: 'Barrido Arriba' },
    category: 'wipe',
    defaultDuration: 0.55,
    previewClass: 'tr-wipe-up',
    accentColor: '#14b8a6',
  },
  {
    id: 'wipe-down',
    name: { pt: 'Cortina Baixo', en: 'Wipe Down', es: 'Barrido Abajo' },
    category: 'wipe',
    defaultDuration: 0.55,
    previewClass: 'tr-wipe-down',
    accentColor: '#0d9488',
  },
  {
    id: 'zoom-in',
    name: { pt: 'Zoom Aproximar', en: 'Zoom In', es: 'Zoom Acercar' },
    category: 'zoom',
    defaultDuration: 0.45,
    previewClass: 'tr-zoom-in',
    accentColor: '#8b5cf6',
  },
  {
    id: 'zoom-out',
    name: { pt: 'Zoom Afastar', en: 'Zoom Out', es: 'Zoom Alejar' },
    category: 'zoom',
    defaultDuration: 0.45,
    previewClass: 'tr-zoom-out',
    accentColor: '#a855f7',
  },
  {
    id: 'whip-pan',
    name: { pt: 'Whip Pan', en: 'Whip Pan', es: 'Barrido Rápido' },
    category: 'zoom',
    defaultDuration: 0.35,
    previewClass: 'tr-whip-pan',
    accentColor: '#d946ef',
  },
  {
    id: 'spin',
    name: { pt: 'Giro Dinâmico', en: 'Dynamic Spin', es: 'Giro Dinámico' },
    category: 'zoom',
    defaultDuration: 0.5,
    previewClass: 'tr-spin',
    accentColor: '#ec4899',
  },
  {
    id: 'iris-circle',
    name: { pt: 'Íris Circular', en: 'Circle Iris', es: 'Iris Circular' },
    category: 'creative',
    defaultDuration: 0.65,
    previewClass: 'tr-iris-circle',
    accentColor: '#f59e0b',
  },
  {
    id: 'glitch-cut',
    name: { pt: 'Corte Glitch', en: 'Glitch Cut', es: 'Corte Glitch' },
    category: 'creative',
    defaultDuration: 0.35,
    previewClass: 'tr-glitch-cut',
    accentColor: '#f43f5e',
  },
  {
    id: 'flash',
    name: { pt: 'Flash de Câmera', en: 'Camera Flash', es: 'Flash de Cámara' },
    category: 'creative',
    defaultDuration: 0.3,
    previewClass: 'tr-flash',
    accentColor: '#fbbf24',
  },
  {
    id: 'blur-dissolve',
    name: { pt: 'Dissolve com Blur', en: 'Blur Dissolve', es: 'Disolución Desenfocada' },
    category: 'creative',
    defaultDuration: 0.6,
    previewClass: 'tr-blur-dissolve',
    accentColor: '#38bdf8',
  },
  {
    id: 'film-burn',
    name: { pt: 'Queima de Película', en: 'Film Burn', es: 'Quemado de Película' },
    category: 'creative',
    defaultDuration: 0.65,
    previewClass: 'tr-film-burn',
    accentColor: '#fb923c',
  },
];

// ============================================================================
// Color Filter Presets (24)
// ============================================================================

export interface ColorFilterPreset {
  id: string;
  name: Record<Lang, string>;
  category: 'neutral' | 'cinema' | 'vintage' | 'mood' | 'vibrant';
  grade: ColorGrade;
  cssFilter: string;
}

export function defaultColorGrade(): ColorGrade {
  return {
    presetId: 'original',
    exposure: 0,
    contrast: 0,
    saturation: 0,
    temperature: 0,
    tint: 0,
    highlights: 0,
    shadows: 0,
    vibrance: 0,
    vignette: 0,
    sharpen: 0,
    hue: 0,
    grain: 0,
  };
}

export function colorGradeToCssFilter(grade: ColorGrade): string {
  const brightness = Math.max(0.2, 1 + grade.exposure / 120 + grade.highlights / 400 + grade.shadows / 500);
  const contrast = Math.max(0.2, 1 + grade.contrast / 100);
  const saturate = Math.max(0, 1 + (grade.saturation + grade.vibrance * 0.45) / 100);
  const sepia = grade.temperature > 0 ? Math.min(0.65, (grade.temperature / 100) * 0.45) : 0;
  const hue = grade.hue + (grade.temperature < 0 ? grade.temperature * 0.25 : 0) + grade.tint * 0.18;

  const parts: string[] = [];
  if (Math.abs(brightness - 1) > 0.01) parts.push(`brightness(${brightness.toFixed(2)})`);
  if (Math.abs(contrast - 1) > 0.01) parts.push(`contrast(${contrast.toFixed(2)})`);
  if (Math.abs(saturate - 1) > 0.01) parts.push(`saturate(${saturate.toFixed(2)})`);
  if (sepia > 0.01) parts.push(`sepia(${sepia.toFixed(2)})`);
  if (Math.abs(hue) > 0.5) parts.push(`hue-rotate(${Math.round(hue)}deg)`);
  return parts.length > 0 ? parts.join(' ') : 'none';
}

function makeFilter(
  id: string,
  name: Record<Lang, string>,
  category: ColorFilterPreset['category'],
  partial: Partial<ColorGrade>,
  cssOverride?: string,
): ColorFilterPreset {
  const grade: ColorGrade = { ...defaultColorGrade(), ...partial, presetId: id };
  return {
    id,
    name,
    category,
    grade,
    cssFilter: cssOverride ?? colorGradeToCssFilter(grade),
  };
}

export const COLOR_FILTER_PRESETS: ColorFilterPreset[] = [
  makeFilter('original', { pt: 'Original', en: 'Original', es: 'Original' }, 'neutral', {}, 'none'),
  makeFilter(
    'cinema-teal-orange',
    { pt: 'Cinema Teal & Orange', en: 'Cinema Teal & Orange', es: 'Cine Teal y Naranja' },
    'cinema',
    { exposure: 4, contrast: 22, saturation: 14, temperature: 16, tint: -8, shadows: -12, highlights: 10, vibrance: 18, vignette: 24, hue: -8 },
  ),
  makeFilter(
    'kodak-gold',
    { pt: 'Kodak Gold', en: 'Kodak Gold', es: 'Kodak Gold' },
    'vintage',
    { exposure: 8, contrast: 14, saturation: 18, temperature: 32, tint: 4, highlights: 12, shadows: 8, vibrance: 16, vignette: 18, grain: 16 },
  ),
  makeFilter(
    'noir-bw',
    { pt: 'Noir P&B', en: 'Noir B&W', es: 'Noir B&N' },
    'mood',
    { exposure: -4, contrast: 38, saturation: -100, shadows: -18, highlights: 14, vignette: 35, sharpen: 18, grain: 20 },
    'grayscale(1) contrast(1.38) brightness(0.96)',
  ),
  makeFilter(
    'cyberpunk-neon',
    { pt: 'Cyberpunk Neon', en: 'Cyberpunk Neon', es: 'Cyberpunk Neón' },
    'vibrant',
    { exposure: 2, contrast: 28, saturation: 36, temperature: -24, tint: 34, vibrance: 32, vignette: 26, hue: -18 },
  ),
  makeFilter(
    'golden-hour',
    { pt: 'Hora Dourada', en: 'Golden Hour', es: 'Hora Dorada' },
    'vibrant',
    { exposure: 10, contrast: 10, saturation: 22, temperature: 42, tint: 6, highlights: 16, vibrance: 20, vignette: 14 },
  ),
  makeFilter(
    'pastel-dream',
    { pt: 'Sonho Pastel', en: 'Pastel Dream', es: 'Sueño Pastel' },
    'mood',
    { exposure: 14, contrast: -14, saturation: -12, temperature: 10, tint: 16, highlights: 18, shadows: 22, vibrance: 8 },
  ),
  makeFilter(
    'moody-matte',
    { pt: 'Matte Sombrio', en: 'Moody Matte', es: 'Mate Sombrío' },
    'mood',
    { exposure: -8, contrast: 12, saturation: -22, temperature: -10, shadows: 14, highlights: -12, vignette: 32, grain: 12 },
  ),
  makeFilter(
    'crisp-hdr',
    { pt: 'HDR Nítido', en: 'Crisp HDR', es: 'HDR Nítido' },
    'vibrant',
    { exposure: 6, contrast: 24, saturation: 18, highlights: -8, shadows: 18, vibrance: 26, sharpen: 34 },
  ),
  makeFilter(
    'vhs-retro',
    { pt: 'VHS Retrô', en: 'VHS Retro', es: 'VHS Retro' },
    'vintage',
    { exposure: 2, contrast: -8, saturation: 12, temperature: 14, tint: 18, shadows: 16, vignette: 28, hue: 8, grain: 42 },
  ),
  makeFilter(
    'nordic-cold',
    { pt: 'Frio Nórdico', en: 'Nordic Cold', es: 'Frío Nórdico' },
    'mood',
    { exposure: 4, contrast: 16, saturation: -18, temperature: -36, tint: -6, highlights: 10, vignette: 18 },
  ),
  makeFilter(
    'sunset-glow',
    { pt: 'Brilho do Pôr do Sol', en: 'Sunset Glow', es: 'Resplandor Atardecer' },
    'vibrant',
    { exposure: 6, contrast: 16, saturation: 28, temperature: 46, tint: 18, vibrance: 24, vignette: 20 },
  ),
  makeFilter(
    'bleach-bypass',
    { pt: 'Bleach Bypass', en: 'Bleach Bypass', es: 'Bleach Bypass' },
    'cinema',
    { exposure: -4, contrast: 42, saturation: -48, shadows: -16, highlights: 18, sharpen: 22, vignette: 30, grain: 18 },
  ),
  makeFilter(
    'sepia-classic',
    { pt: 'Sépia Clássico', en: 'Sepia Classic', es: 'Sepia Clásico' },
    'vintage',
    { exposure: 4, contrast: 10, saturation: -42, temperature: 65, vignette: 26, grain: 22 },
    'sepia(0.75) contrast(1.1) brightness(1.02)',
  ),
  makeFilter(
    'documentary-warm',
    { pt: 'Documentário Quente', en: 'Documentary Warm', es: 'Documental Cálido' },
    'cinema',
    { exposure: 2, contrast: 14, saturation: 6, temperature: 18, shadows: 8, highlights: -6, vignette: 16, sharpen: 10 },
  ),
  makeFilter(
    'tokyo-night',
    { pt: 'Noite de Tóquio', en: 'Tokyo Night', es: 'Noche de Tokio' },
    'cinema',
    { exposure: -6, contrast: 26, saturation: 24, temperature: -28, tint: 24, shadows: -10, vibrance: 22, vignette: 30, hue: -14 },
  ),
  makeFilter(
    'emerald-studio',
    { pt: 'Estúdio Esmeralda', en: 'Emerald Studio', es: 'Estudio Esmeralda' },
    'cinema',
    { exposure: 2, contrast: 18, saturation: 10, temperature: -12, tint: -24, shadows: -6, vibrance: 16, vignette: 20 },
  ),
  makeFilter(
    'rose-film',
    { pt: 'Filme Rosé', en: 'Rose Film', es: 'Película Rosé' },
    'vintage',
    { exposure: 10, contrast: 6, saturation: 8, temperature: 16, tint: 28, shadows: 12, vignette: 14, grain: 14 },
  ),
  makeFilter(
    'matte-fade',
    { pt: 'Matte Desbotado', en: 'Matte Fade', es: 'Mate Deslavado' },
    'vintage',
    { exposure: 8, contrast: -20, saturation: -18, temperature: 8, shadows: 26, highlights: -10, grain: 12 },
  ),
  makeFilter(
    'high-key',
    { pt: 'High Key Luminoso', en: 'High Key Bright', es: 'High Key Luminoso' },
    'neutral',
    { exposure: 24, contrast: 8, saturation: 4, highlights: 22, shadows: 20, sharpen: 10 },
  ),
  makeFilter(
    'deep-contrast',
    { pt: 'Contraste Profundo', en: 'Deep Contrast', es: 'Contraste Profundo' },
    'cinema',
    { exposure: -6, contrast: 44, saturation: 12, shadows: -24, highlights: 16, vignette: 24, sharpen: 16 },
  ),
  makeFilter(
    'cyber-blue',
    { pt: 'Azul Cibernético', en: 'Cyber Blue', es: 'Azul Cibernético' },
    'vibrant',
    { exposure: 0, contrast: 22, saturation: 20, temperature: -44, tint: -10, vibrance: 18, vignette: 22, hue: -12 },
  ),
  makeFilter(
    'forest-mood',
    { pt: 'Clima Floresta', en: 'Forest Mood', es: 'Ambiente Bosque' },
    'mood',
    { exposure: -6, contrast: 16, saturation: -8, temperature: -8, tint: -18, shadows: -10, vignette: 26 },
  ),
  makeFilter(
    'vintage-1978',
    { pt: 'Vintage 1978', en: 'Vintage 1978', es: 'Vintage 1978' },
    'vintage',
    { exposure: 6, contrast: -6, saturation: -14, temperature: 36, tint: 10, shadows: 18, vignette: 32, grain: 36 },
  ),
];

// ============================================================================
// Special Effects / VFX (18)
// ============================================================================

export type VfxCategory = 'none' | 'glitch' | 'retro' | 'motion' | 'light' | 'weather' | 'stylize';

export interface VfxPreset {
  id: VfxType;
  name: Record<Lang, string>;
  category: VfxCategory;
  previewClass: string;
  defaultIntensity: number;
  defaultSpeed: number;
  accentColor: string;
}

export const VFX_PRESETS: VfxPreset[] = [
  {
    id: 'none',
    name: { pt: 'Nenhum', en: 'None', es: 'Ninguno' },
    category: 'none',
    previewClass: 'vfx-none',
    defaultIntensity: 0,
    defaultSpeed: 1,
    accentColor: '#64748b',
  },
  {
    id: 'glitch-rgb',
    name: { pt: 'Glitch RGB', en: 'Glitch RGB', es: 'Glitch RGB' },
    category: 'glitch',
    previewClass: 'vfx-glitch-rgb',
    defaultIntensity: 65,
    defaultSpeed: 1.4,
    accentColor: '#f43f5e',
  },
  {
    id: 'vhs-retro',
    name: { pt: 'VHS Retrô', en: 'VHS Retro', es: 'VHS Retro' },
    category: 'retro',
    previewClass: 'vfx-vhs',
    defaultIntensity: 60,
    defaultSpeed: 1.0,
    accentColor: '#a855f7',
  },
  {
    id: 'film-grain',
    name: { pt: 'Grão de Película', en: 'Film Grain', es: 'Grano de Película' },
    category: 'retro',
    previewClass: 'vfx-grain',
    defaultIntensity: 45,
    defaultSpeed: 1.2,
    accentColor: '#d97706',
  },
  {
    id: 'chromatic',
    name: { pt: 'Aberração Cromática', en: 'Chromatic Aberration', es: 'Aberración Cromática' },
    category: 'glitch',
    previewClass: 'vfx-chromatic',
    defaultIntensity: 55,
    defaultSpeed: 1.0,
    accentColor: '#06b6d4',
  },
  {
    id: 'camera-shake',
    name: { pt: 'Tremor de Câmera', en: 'Camera Shake', es: 'Temblor de Cámara' },
    category: 'motion',
    previewClass: 'vfx-shake',
    defaultIntensity: 50,
    defaultSpeed: 1.6,
    accentColor: '#f97316',
  },
  {
    id: 'ken-burns',
    name: { pt: 'Zoom Ken Burns', en: 'Ken Burns Zoom', es: 'Zoom Ken Burns' },
    category: 'motion',
    previewClass: 'vfx-ken-burns',
    defaultIntensity: 40,
    defaultSpeed: 0.8,
    accentColor: '#3b82f6',
  },
  {
    id: 'vignette-pulse',
    name: { pt: 'Pulso de Vinheta', en: 'Vignette Pulse', es: 'Pulso de Viñeta' },
    category: 'light',
    previewClass: 'vfx-vignette-pulse',
    defaultIntensity: 55,
    defaultSpeed: 1.0,
    accentColor: '#6366f1',
  },
  {
    id: 'cinema-flicker',
    name: { pt: 'Flicker de Cinema', en: 'Cinema Flicker', es: 'Parpadeo de Cine' },
    category: 'retro',
    previewClass: 'vfx-flicker',
    defaultIntensity: 40,
    defaultSpeed: 1.5,
    accentColor: '#eab308',
  },
  {
    id: 'pixelate',
    name: { pt: 'Pixelar / Censura', en: 'Pixelate Censor', es: 'Pixelar / Censura' },
    category: 'stylize',
    previewClass: 'vfx-pixelate',
    defaultIntensity: 60,
    defaultSpeed: 1.0,
    accentColor: '#10b981',
  },
  {
    id: 'mirror-split',
    name: { pt: 'Espelho Dividido', en: 'Mirror Split', es: 'Espejo Dividido' },
    category: 'stylize',
    previewClass: 'vfx-mirror',
    defaultIntensity: 70,
    defaultSpeed: 1.0,
    accentColor: '#14b8a6',
  },
  {
    id: 'kaleidoscope',
    name: { pt: 'Caleidoscópio', en: 'Kaleidoscope', es: 'Caleidoscopio' },
    category: 'stylize',
    previewClass: 'vfx-kaleidoscope',
    defaultIntensity: 65,
    defaultSpeed: 0.9,
    accentColor: '#ec4899',
  },
  {
    id: 'spotlight',
    name: { pt: 'Holofote', en: 'Spotlight', es: 'Foco de Luz' },
    category: 'light',
    previewClass: 'vfx-spotlight',
    defaultIntensity: 65,
    defaultSpeed: 0.8,
    accentColor: '#fbbf24',
  },
  {
    id: 'neon-glow',
    name: { pt: 'Brilho Neon', en: 'Neon Glow', es: 'Brillo Neón' },
    category: 'light',
    previewClass: 'vfx-neon',
    defaultIntensity: 60,
    defaultSpeed: 1.0,
    accentColor: '#22d3ee',
  },
  {
    id: 'snow',
    name: { pt: 'Neve Caindo', en: 'Snowfall', es: 'Nieve Cayendo' },
    category: 'weather',
    previewClass: 'vfx-snow',
    defaultIntensity: 55,
    defaultSpeed: 1.0,
    accentColor: '#e2e8f0',
  },
  {
    id: 'rain',
    name: { pt: 'Chuva Cinemática', en: 'Cinematic Rain', es: 'Lluvia Cinematográfica' },
    category: 'weather',
    previewClass: 'vfx-rain',
    defaultIntensity: 60,
    defaultSpeed: 1.5,
    accentColor: '#38bdf8',
  },
  {
    id: 'bokeh',
    name: { pt: 'Brilho Bokeh', en: 'Bokeh Sparkle', es: 'Destellos Bokeh' },
    category: 'light',
    previewClass: 'vfx-bokeh',
    defaultIntensity: 55,
    defaultSpeed: 0.9,
    accentColor: '#f59e0b',
  },
  {
    id: 'halftone',
    name: { pt: 'Meio-Tom HQ', en: 'Halftone Comic', es: 'Semitono Cómic' },
    category: 'stylize',
    previewClass: 'vfx-halftone',
    defaultIntensity: 55,
    defaultSpeed: 1.0,
    accentColor: '#8b5cf6',
  },
];

// ============================================================================
// Masks (10)
// ============================================================================

export interface MaskPreset {
  id: MaskShape;
  name: Record<Lang, string>;
  svgPath: string;
  clipPath: string;
}

export const MASK_PRESETS: MaskPreset[] = [
  {
    id: 'none',
    name: { pt: 'Sem Máscara', en: 'None', es: 'Sin Máscara' },
    svgPath: 'M 4 4 H 96 V 96 H 4 Z',
    clipPath: 'none',
  },
  {
    id: 'circle',
    name: { pt: 'Círculo', en: 'Circle', es: 'Círculo' },
    svgPath: 'M 50 10 A 40 40 0 1 0 50 90 A 40 40 0 1 0 50 10 Z',
    clipPath: 'circle(42% at 50% 50%)',
  },
  {
    id: 'oval',
    name: { pt: 'Oval', en: 'Oval', es: 'Óvalo' },
    svgPath: 'M 50 16 A 42 34 0 1 0 50 84 A 42 34 0 1 0 50 16 Z',
    clipPath: 'ellipse(44% 34% at 50% 50%)',
  },
  {
    id: 'rounded',
    name: { pt: 'Retângulo Arredondado', en: 'Rounded', es: 'Redondeado' },
    svgPath: 'M 22 12 H 78 Q 88 12 88 22 V 78 Q 88 88 78 88 H 22 Q 12 88 12 78 V 22 Q 12 12 22 12 Z',
    clipPath: 'inset(8% 8% 8% 8% round 18%)',
  },
  {
    id: 'star',
    name: { pt: 'Estrela', en: 'Star', es: 'Estrella' },
    svgPath: 'M 50 8 L 62 36 L 92 38 L 69 57 L 76 88 L 50 72 L 24 88 L 31 57 L 8 38 L 38 36 Z',
    clipPath: 'polygon(50% 6%, 62% 36%, 94% 38%, 69% 58%, 77% 90%, 50% 72%, 23% 90%, 31% 58%, 6% 38%, 38% 36%)',
  },
  {
    id: 'heart',
    name: { pt: 'Coração', en: 'Heart', es: 'Corazón' },
    svgPath: 'M 50 86 C 20 66 8 48 8 32 C 8 18 20 10 32 10 C 41 10 47 16 50 22 C 53 16 59 10 68 10 C 80 10 92 18 92 32 C 92 48 80 66 50 86 Z',
    clipPath: 'polygon(50% 88%, 16% 56%, 10% 34%, 24% 14%, 42% 16%, 50% 26%, 58% 16%, 76% 14%, 90% 34%, 84% 56%)',
  },
  {
    id: 'split-h',
    name: { pt: 'Divisão Horizontal', en: 'Split Horizontal', es: 'División Horizontal' },
    svgPath: 'M 4 4 H 96 V 50 H 4 Z',
    clipPath: 'inset(0 0 50% 0)',
  },
  {
    id: 'split-v',
    name: { pt: 'Divisão Vertical', en: 'Split Vertical', es: 'División Vertical' },
    svgPath: 'M 4 4 H 50 V 96 H 4 Z',
    clipPath: 'inset(0 50% 0 0)',
  },
  {
    id: 'diagonal',
    name: { pt: 'Diagonal', en: 'Diagonal', es: 'Diagonal' },
    svgPath: 'M 4 4 H 96 L 4 96 Z',
    clipPath: 'polygon(0 0, 100% 0, 0 100%)',
  },
  {
    id: 'filmstrip',
    name: { pt: 'Faixa Cinema (2.39:1)', en: 'Filmstrip', es: 'Franja Cine' },
    svgPath: 'M 4 22 H 96 V 78 H 4 Z',
    clipPath: 'inset(18% 0 18% 0)',
  },
];

// ============================================================================
// Text & Title Templates (16)
// ============================================================================

export type TextTemplateCategory = 'lower-third' | 'title' | 'kinetic' | 'cta';

export interface TextTemplatePreset {
  id: string;
  name: Record<Lang, string>;
  category: TextTemplateCategory;
  defaultPosition: { x: number; y: number };
  style: TextStyleConfig;
}

export const TEXT_TEMPLATES: TextTemplatePreset[] = [
  {
    id: 'lower-third-broadcast',
    name: { pt: 'Tarja Jornalismo', en: 'Lower Third Broadcast', es: 'Tercio Noticias' },
    category: 'lower-third',
    defaultPosition: { x: -16, y: 34 },
    style: {
      text: 'BRUNO ALBERTINI\nDireção e Produção Cultural',
      templateId: 'lower-third-broadcast',
      fontFamily: 'Inter, system-ui, sans-serif',
      fontSize: 36,
      fontWeight: 800,
      color: '#ffffff',
      strokeColor: '#000000',
      strokeWidth: 0,
      bgColor: '#1d4ed8',
      bgOpacity: 0.92,
      bgRadius: 8,
      shadowBlur: 14,
      shadowColor: 'rgba(0,0,0,0.45)',
      align: 'left',
      letterSpacing: 1,
      lineHeight: 1.25,
      animationIn: 'slide-left',
      animationOut: 'fade',
      highlightColor: '#facc15',
    },
  },
  {
    id: 'lower-third-minimal',
    name: { pt: 'Tarja Minimalista', en: 'Lower Third Minimal', es: 'Tercio Minimalista' },
    category: 'lower-third',
    defaultPosition: { x: -18, y: 36 },
    style: {
      text: 'Nome do Entrevistado\nCargo / Instituição',
      templateId: 'lower-third-minimal',
      fontFamily: 'Inter, system-ui, sans-serif',
      fontSize: 32,
      fontWeight: 600,
      color: '#f8fafc',
      strokeColor: '#000000',
      strokeWidth: 0,
      bgColor: '#0f172a',
      bgOpacity: 0.72,
      bgRadius: 12,
      shadowBlur: 10,
      shadowColor: 'rgba(0,0,0,0.35)',
      align: 'left',
      letterSpacing: 0.5,
      lineHeight: 1.3,
      animationIn: 'slide-up',
      animationOut: 'fade',
    },
  },
  {
    id: 'lower-third-neon',
    name: { pt: 'Tarja Neon Cyber', en: 'Lower Third Neon', es: 'Tercio Neón' },
    category: 'lower-third',
    defaultPosition: { x: -14, y: 34 },
    style: {
      text: 'AO VIVO • ESTÚDIO PRO',
      templateId: 'lower-third-neon',
      fontFamily: 'Montserrat, Inter, sans-serif',
      fontSize: 34,
      fontWeight: 800,
      color: '#22d3ee',
      strokeColor: '#083344',
      strokeWidth: 2,
      bgColor: '#090d16',
      bgOpacity: 0.85,
      bgRadius: 10,
      shadowBlur: 20,
      shadowColor: '#22d3ee',
      align: 'left',
      letterSpacing: 2,
      lineHeight: 1.2,
      animationIn: 'glitch',
      animationOut: 'fade',
      highlightColor: '#ec4899',
    },
  },
  {
    id: 'lower-third-cultural',
    name: { pt: 'Tarja Cultural GCP', en: 'Lower Third Cultural', es: 'Tercio Cultural GCP' },
    category: 'lower-third',
    defaultPosition: { x: -15, y: 35 },
    style: {
      text: 'GESTÃO CULTURAL PRO\nProjeto Cultural Independente',
      templateId: 'lower-third-cultural',
      fontFamily: 'Georgia, serif',
      fontSize: 34,
      fontWeight: 700,
      color: '#fef3c7',
      strokeColor: '#000000',
      strokeWidth: 0,
      bgColor: '#064e3b',
      bgOpacity: 0.9,
      bgRadius: 10,
      shadowBlur: 16,
      shadowColor: 'rgba(0,0,0,0.5)',
      align: 'left',
      letterSpacing: 1.2,
      lineHeight: 1.28,
      animationIn: 'slide-up',
      animationOut: 'fade',
      highlightColor: '#f59e0b',
    },
  },
  {
    id: 'cinema-title',
    name: { pt: 'Título de Cinema', en: 'Cinema Title', es: 'Título de Cine' },
    category: 'title',
    defaultPosition: { x: 0, y: 0 },
    style: {
      text: 'HISTÓRIA EM MOVIMENTO',
      templateId: 'cinema-title',
      fontFamily: 'Georgia, Times New Roman, serif',
      fontSize: 64,
      fontWeight: 700,
      color: '#f8fafc',
      strokeColor: '#000000',
      strokeWidth: 0,
      bgColor: '#000000',
      bgOpacity: 0,
      bgRadius: 0,
      shadowBlur: 24,
      shadowColor: 'rgba(0,0,0,0.8)',
      align: 'center',
      letterSpacing: 8,
      lineHeight: 1.15,
      animationIn: 'zoom',
      animationOut: 'fade',
    },
  },
  {
    id: 'capcut-kinetic-pop',
    name: { pt: 'Cinético Pop Viral', en: 'Kinetic Pop Viral', es: 'Cinético Pop Viral' },
    category: 'kinetic',
    defaultPosition: { x: 0, y: 18 },
    style: {
      text: 'OLHA ESSE RESULTADO!',
      templateId: 'capcut-kinetic-pop',
      fontFamily: 'Impact, Montserrat, sans-serif',
      fontSize: 56,
      fontWeight: 900,
      color: '#facc15',
      strokeColor: '#000000',
      strokeWidth: 6,
      bgColor: '#000000',
      bgOpacity: 0,
      bgRadius: 0,
      shadowBlur: 12,
      shadowColor: 'rgba(0,0,0,0.85)',
      align: 'center',
      letterSpacing: 1.5,
      lineHeight: 1.1,
      animationIn: 'pop',
      animationOut: 'pop',
      highlightColor: '#ffffff',
    },
  },
  {
    id: 'typewriter-story',
    name: { pt: 'Máquina de Escrever', en: 'Typewriter Story', es: 'Máquina de Escribir' },
    category: 'kinetic',
    defaultPosition: { x: 0, y: 0 },
    style: {
      text: 'Capítulo 01: O começo de tudo...',
      templateId: 'typewriter-story',
      fontFamily: 'JetBrains Mono, monospace',
      fontSize: 40,
      fontWeight: 600,
      color: '#f1f5f9',
      strokeColor: '#000000',
      strokeWidth: 0,
      bgColor: '#090d16',
      bgOpacity: 0.72,
      bgRadius: 8,
      shadowBlur: 10,
      shadowColor: 'rgba(0,0,0,0.5)',
      align: 'center',
      letterSpacing: 1,
      lineHeight: 1.3,
      animationIn: 'typewriter',
      animationOut: 'fade',
    },
  },
  {
    id: 'glitch-cyber',
    name: { pt: 'Glitch Cyber', en: 'Glitch Cyber', es: 'Glitch Cyber' },
    category: 'kinetic',
    defaultPosition: { x: 0, y: 0 },
    style: {
      text: 'NEXT LEVEL EDIT',
      templateId: 'glitch-cyber',
      fontFamily: 'Montserrat, sans-serif',
      fontSize: 58,
      fontWeight: 900,
      color: '#ffffff',
      strokeColor: '#ec4899',
      strokeWidth: 3,
      bgColor: '#000000',
      bgOpacity: 0,
      bgRadius: 0,
      shadowBlur: 22,
      shadowColor: '#06b6d4',
      align: 'center',
      letterSpacing: 4,
      lineHeight: 1.1,
      animationIn: 'glitch',
      animationOut: 'glitch',
      highlightColor: '#22d3ee',
    },
  },
  {
    id: 'karaoke-gold',
    name: { pt: 'Karaokê Dourado', en: 'Karaoke Gold', es: 'Karaoke Dorado' },
    category: 'kinetic',
    defaultPosition: { x: 0, y: 26 },
    style: {
      text: 'Palavra em destaque ao vivo',
      templateId: 'karaoke-gold',
      fontFamily: 'Montserrat, Inter, sans-serif',
      fontSize: 46,
      fontWeight: 800,
      color: '#ffffff',
      strokeColor: '#111827',
      strokeWidth: 5,
      bgColor: '#000000',
      bgOpacity: 0.35,
      bgRadius: 14,
      shadowBlur: 14,
      shadowColor: 'rgba(0,0,0,0.8)',
      align: 'center',
      letterSpacing: 0.5,
      lineHeight: 1.2,
      animationIn: 'karaoke',
      animationOut: 'fade',
      highlightColor: '#fbbf24',
    },
  },
  {
    id: 'callout-badge',
    name: { pt: 'Selo de Destaque', en: 'Callout Badge', es: 'Etiqueta Destacada' },
    category: 'cta',
    defaultPosition: { x: 24, y: -32 },
    style: {
      text: 'DICA PRO ★',
      templateId: 'callout-badge',
      fontFamily: 'Inter, system-ui, sans-serif',
      fontSize: 30,
      fontWeight: 800,
      color: '#111827',
      strokeColor: '#000000',
      strokeWidth: 0,
      bgColor: '#fbbf24',
      bgOpacity: 0.96,
      bgRadius: 999,
      shadowBlur: 14,
      shadowColor: 'rgba(0,0,0,0.4)',
      align: 'center',
      letterSpacing: 1.5,
      lineHeight: 1.1,
      animationIn: 'bounce',
      animationOut: 'fade',
    },
  },
  {
    id: 'follow-cta',
    name: { pt: 'Chamada Inscreva-se', en: 'Follow & Subscribe CTA', es: 'Llamado Suscríbete' },
    category: 'cta',
    defaultPosition: { x: 0, y: 32 },
    style: {
      text: 'CURTA • COMENTE • COMPARTILHE',
      templateId: 'follow-cta',
      fontFamily: 'Montserrat, sans-serif',
      fontSize: 34,
      fontWeight: 800,
      color: '#ffffff',
      strokeColor: '#000000',
      strokeWidth: 0,
      bgColor: '#e11d48',
      bgOpacity: 0.94,
      bgRadius: 14,
      shadowBlur: 18,
      shadowColor: 'rgba(225,29,72,0.55)',
      align: 'center',
      letterSpacing: 1.8,
      lineHeight: 1.2,
      animationIn: 'bounce',
      animationOut: 'slide-down',
    },
  },
  {
    id: 'chapter-card',
    name: { pt: 'Cartão de Capítulo', en: 'Chapter Card', es: 'Tarjeta de Capítulo' },
    category: 'title',
    defaultPosition: { x: 0, y: 0 },
    style: {
      text: 'PARTE 02\nBastidores da Produção',
      templateId: 'chapter-card',
      fontFamily: 'Inter, system-ui, sans-serif',
      fontSize: 50,
      fontWeight: 800,
      color: '#ffffff',
      strokeColor: '#000000',
      strokeWidth: 0,
      bgColor: '#111827',
      bgOpacity: 0.86,
      bgRadius: 18,
      shadowBlur: 24,
      shadowColor: 'rgba(0,0,0,0.6)',
      align: 'center',
      letterSpacing: 2,
      lineHeight: 1.3,
      animationIn: 'slide-up',
      animationOut: 'fade',
      highlightColor: '#10b981',
    },
  },
  {
    id: 'end-credits',
    name: { pt: 'Créditos Finais', en: 'End Credits', es: 'Créditos Finales' },
    category: 'title',
    defaultPosition: { x: 0, y: 0 },
    style: {
      text: 'DIREÇÃO & EDIÇÃO\nBruno Albertini | Gestão Cultural Pro\n\nOBRIGADO POR ASSISTIR',
      templateId: 'end-credits',
      fontFamily: 'Inter, system-ui, sans-serif',
      fontSize: 34,
      fontWeight: 600,
      color: '#f8fafc',
      strokeColor: '#000000',
      strokeWidth: 0,
      bgColor: '#000000',
      bgOpacity: 0.55,
      bgRadius: 12,
      shadowBlur: 12,
      shadowColor: 'rgba(0,0,0,0.8)',
      align: 'center',
      letterSpacing: 2,
      lineHeight: 1.45,
      animationIn: 'slide-up',
      animationOut: 'fade',
    },
  },
  {
    id: 'quote-card',
    name: { pt: 'Citação Editorial', en: 'Quote Card', es: 'Cita Editorial' },
    category: 'title',
    defaultPosition: { x: 0, y: 0 },
    style: {
      text: '“A cultura transforma territórios\ne conecta gerações.”',
      templateId: 'quote-card',
      fontFamily: 'Georgia, serif',
      fontSize: 44,
      fontWeight: 600,
      color: '#fefce8',
      strokeColor: '#000000',
      strokeWidth: 0,
      bgColor: '#1e1b4b',
      bgOpacity: 0.78,
      bgRadius: 16,
      shadowBlur: 18,
      shadowColor: 'rgba(0,0,0,0.55)',
      align: 'center',
      letterSpacing: 0.6,
      lineHeight: 1.35,
      animationIn: 'fade',
      animationOut: 'fade',
    },
  },
  {
    id: 'minimal-subtitle',
    name: { pt: 'Legenda Limpa', en: 'Minimal Subtitle', es: 'Subtítulo Limpio' },
    category: 'lower-third',
    defaultPosition: { x: 0, y: 38 },
    style: {
      text: 'Legenda limpa e legível para qualquer tela',
      templateId: 'minimal-subtitle',
      fontFamily: 'Inter, system-ui, sans-serif',
      fontSize: 34,
      fontWeight: 600,
      color: '#ffffff',
      strokeColor: '#000000',
      strokeWidth: 2,
      bgColor: '#000000',
      bgOpacity: 0.55,
      bgRadius: 8,
      shadowBlur: 8,
      shadowColor: 'rgba(0,0,0,0.7)',
      align: 'center',
      letterSpacing: 0.2,
      lineHeight: 1.25,
      animationIn: 'fade',
      animationOut: 'fade',
    },
  },
  {
    id: 'breaking-news',
    name: { pt: 'Plantão Urgente', en: 'Breaking News', es: 'Última Hora' },
    category: 'cta',
    defaultPosition: { x: 0, y: 36 },
    style: {
      text: 'URGENTE • NOVA ATUALIZAÇÃO DISPONÍVEL',
      templateId: 'breaking-news',
      fontFamily: 'Montserrat, Impact, sans-serif',
      fontSize: 34,
      fontWeight: 900,
      color: '#ffffff',
      strokeColor: '#000000',
      strokeWidth: 0,
      bgColor: '#dc2626',
      bgOpacity: 0.96,
      bgRadius: 6,
      shadowBlur: 14,
      shadowColor: 'rgba(0,0,0,0.6)',
      align: 'center',
      letterSpacing: 2,
      lineHeight: 1.15,
      animationIn: 'slide-right',
      animationOut: 'slide-left',
      highlightColor: '#fde047',
    },
  },
];

// ============================================================================
// Dynamic Subtitle Styles (8)
// ============================================================================

export interface SubtitleStylePreset {
  id: string;
  name: Record<Lang, string>;
  previewAccent: string;
  style: TextStyleConfig;
}

export const SUBTITLE_STYLES: SubtitleStylePreset[] = [
  {
    id: 'capcut-yellow-pop',
    name: { pt: 'Pop Amarelo Viral', en: 'Yellow Pop Viral', es: 'Pop Amarillo Viral' },
    previewAccent: '#facc15',
    style: {
      text: 'Legenda dinâmica de alto impacto',
      templateId: 'capcut-yellow-pop',
      fontFamily: 'Montserrat, Impact, sans-serif',
      fontSize: 44,
      fontWeight: 900,
      color: '#facc15',
      strokeColor: '#000000',
      strokeWidth: 6,
      bgColor: '#000000',
      bgOpacity: 0,
      bgRadius: 0,
      shadowBlur: 10,
      shadowColor: 'rgba(0,0,0,0.9)',
      align: 'center',
      letterSpacing: 0.8,
      lineHeight: 1.15,
      animationIn: 'pop',
      animationOut: 'fade',
      highlightColor: '#ffffff',
    },
  },
  {
    id: 'netflix-clean',
    name: { pt: 'Cinema Streaming', en: 'Cinema Clean', es: 'Cine Streaming' },
    previewAccent: '#f8fafc',
    style: {
      text: 'Legenda limpa estilo cinema',
      templateId: 'netflix-clean',
      fontFamily: 'Inter, Helvetica Neue, sans-serif',
      fontSize: 38,
      fontWeight: 600,
      color: '#ffffff',
      strokeColor: '#000000',
      strokeWidth: 2,
      bgColor: '#000000',
      bgOpacity: 0,
      bgRadius: 0,
      shadowBlur: 12,
      shadowColor: 'rgba(0,0,0,0.95)',
      align: 'center',
      letterSpacing: 0.2,
      lineHeight: 1.25,
      animationIn: 'fade',
      animationOut: 'fade',
    },
  },
  {
    id: 'neon-pill',
    name: { pt: 'Pílula Neon', en: 'Neon Pill', es: 'Cápsula Neón' },
    previewAccent: '#22d3ee',
    style: {
      text: 'Legenda em destaque neon',
      templateId: 'neon-pill',
      fontFamily: 'Inter, system-ui, sans-serif',
      fontSize: 36,
      fontWeight: 800,
      color: '#ffffff',
      strokeColor: '#000000',
      strokeWidth: 0,
      bgColor: '#6366f1',
      bgOpacity: 0.92,
      bgRadius: 999,
      shadowBlur: 18,
      shadowColor: '#22d3ee',
      align: 'center',
      letterSpacing: 0.6,
      lineHeight: 1.2,
      animationIn: 'pop',
      animationOut: 'fade',
      highlightColor: '#22d3ee',
    },
  },
  {
    id: 'karaoke-fill',
    name: { pt: 'Karaokê Preenchido', en: 'Karaoke Fill', es: 'Karaoke Relleno' },
    previewAccent: '#10b981',
    style: {
      text: 'Destaque palavra por palavra',
      templateId: 'karaoke-fill',
      fontFamily: 'Montserrat, sans-serif',
      fontSize: 42,
      fontWeight: 800,
      color: '#ffffff',
      strokeColor: '#000000',
      strokeWidth: 4,
      bgColor: '#064e3b',
      bgOpacity: 0.78,
      bgRadius: 12,
      shadowBlur: 10,
      shadowColor: 'rgba(0,0,0,0.7)',
      align: 'center',
      letterSpacing: 0.5,
      lineHeight: 1.2,
      animationIn: 'karaoke',
      animationOut: 'fade',
      highlightColor: '#34d399',
    },
  },
  {
    id: 'documentary-serif',
    name: { pt: 'Documentário Serifa', en: 'Documentary Serif', es: 'Documental Serif' },
    previewAccent: '#fde68a',
    style: {
      text: 'Legenda editorial para documentários',
      templateId: 'documentary-serif',
      fontFamily: 'Georgia, serif',
      fontSize: 36,
      fontWeight: 500,
      color: '#fef3c7',
      strokeColor: '#000000',
      strokeWidth: 1,
      bgColor: '#000000',
      bgOpacity: 0.45,
      bgRadius: 6,
      shadowBlur: 10,
      shadowColor: 'rgba(0,0,0,0.8)',
      align: 'center',
      letterSpacing: 0.5,
      lineHeight: 1.3,
      animationIn: 'fade',
      animationOut: 'fade',
    },
  },
  {
    id: 'minimal-shadow',
    name: { pt: 'Sombra Minimalista', en: 'Minimal Shadow', es: 'Sombra Minimalista' },
    previewAccent: '#94a3b8',
    style: {
      text: 'Texto discreto e elegante',
      templateId: 'minimal-shadow',
      fontFamily: 'Inter, system-ui, sans-serif',
      fontSize: 34,
      fontWeight: 500,
      color: '#f1f5f9',
      strokeColor: '#000000',
      strokeWidth: 0,
      bgColor: '#000000',
      bgOpacity: 0,
      bgRadius: 0,
      shadowBlur: 14,
      shadowColor: 'rgba(0,0,0,0.9)',
      align: 'center',
      letterSpacing: 0.3,
      lineHeight: 1.25,
      animationIn: 'slide-up',
      animationOut: 'fade',
    },
  },
  {
    id: 'broadcast-box',
    name: { pt: 'Caixa Broadcast', en: 'Broadcast Box', es: 'Caja Broadcast' },
    previewAccent: '#3b82f6',
    style: {
      text: 'Legenda padrão TV e acessibilidade',
      templateId: 'broadcast-box',
      fontFamily: 'Inter, Arial, sans-serif',
      fontSize: 34,
      fontWeight: 700,
      color: '#ffffff',
      strokeColor: '#000000',
      strokeWidth: 0,
      bgColor: '#000000',
      bgOpacity: 0.85,
      bgRadius: 6,
      shadowBlur: 4,
      shadowColor: 'rgba(0,0,0,0.6)',
      align: 'center',
      letterSpacing: 0.2,
      lineHeight: 1.25,
      animationIn: 'none',
      animationOut: 'none',
    },
  },
  {
    id: 'high-contrast',
    name: { pt: 'Alto Contraste', en: 'High Contrast', es: 'Alto Contraste' },
    previewAccent: '#fbbf24',
    style: {
      text: 'Máxima legibilidade em telas móveis',
      templateId: 'high-contrast',
      fontFamily: 'Inter, system-ui, sans-serif',
      fontSize: 40,
      fontWeight: 800,
      color: '#fde047',
      strokeColor: '#000000',
      strokeWidth: 3,
      bgColor: '#000000',
      bgOpacity: 0.92,
      bgRadius: 8,
      shadowBlur: 6,
      shadowColor: '#000000',
      align: 'center',
      letterSpacing: 0.5,
      lineHeight: 1.2,
      animationIn: 'fade',
      animationOut: 'fade',
    },
  },
];

// ============================================================================
// Offline Procedural Sound Effects / SFX (16)
// ============================================================================

export type SfxCategory = 'transition' | 'ui' | 'cinematic' | 'alert' | 'retro';

export interface SfxPreset {
  id: string;
  name: Record<Lang, string>;
  category: SfxCategory;
  duration: number;
  icon: string;
  waveform: number[];
}

export const SFX_PRESETS: SfxPreset[] = [
  {
    id: 'whoosh',
    name: { pt: 'Whoosh Rápido', en: 'Whoosh', es: 'Whoosh Rápido' },
    category: 'transition',
    duration: 0.65,
    icon: 'Wind',
    waveform: [0.1, 0.18, 0.3, 0.48, 0.72, 0.95, 1.0, 0.88, 0.65, 0.45, 0.3, 0.2, 0.14, 0.1, 0.08, 0.06],
  },
  {
    id: 'swoosh',
    name: { pt: 'Swoosh Suave', en: 'Swoosh', es: 'Swoosh Suave' },
    category: 'transition',
    duration: 0.5,
    icon: 'MoveRight',
    waveform: [0.08, 0.22, 0.42, 0.78, 0.92, 0.84, 0.6, 0.38, 0.22, 0.14, 0.1, 0.08, 0.06, 0.05, 0.04, 0.04],
  },
  {
    id: 'pop',
    name: { pt: 'Pop Bolha', en: 'Pop', es: 'Pop Burbuja' },
    category: 'ui',
    duration: 0.18,
    icon: 'CircleDot',
    waveform: [0.25, 0.95, 1.0, 0.62, 0.3, 0.14, 0.08, 0.05, 0.04, 0.03, 0.03, 0.03, 0.02, 0.02, 0.02, 0.02],
  },
  {
    id: 'click',
    name: { pt: 'Clique UI', en: 'UI Click', es: 'Clic UI' },
    category: 'ui',
    duration: 0.1,
    icon: 'MousePointerClick',
    waveform: [0.95, 0.75, 0.35, 0.14, 0.06, 0.04, 0.03, 0.02, 0.02, 0.02, 0.02, 0.02, 0.02, 0.02, 0.02, 0.02],
  },
  {
    id: 'camera-shutter',
    name: { pt: 'Obturador de Câmera', en: 'Camera Shutter', es: 'Obturador de Cámara' },
    category: 'ui',
    duration: 0.26,
    icon: 'Camera',
    waveform: [0.85, 0.92, 0.32, 0.15, 0.78, 0.95, 0.42, 0.18, 0.1, 0.06, 0.04, 0.03, 0.03, 0.02, 0.02, 0.02],
  },
  {
    id: 'bell-ding',
    name: { pt: 'Sino Ding', en: 'Bell Ding', es: 'Campana Ding' },
    category: 'alert',
    duration: 1.1,
    icon: 'Bell',
    waveform: [1.0, 0.88, 0.76, 0.64, 0.56, 0.48, 0.42, 0.36, 0.3, 0.25, 0.2, 0.16, 0.13, 0.1, 0.08, 0.06],
  },
  {
    id: 'cinematic-boom',
    name: { pt: 'Impacto Cinema', en: 'Cinematic Boom', es: 'Impacto Cine' },
    category: 'cinematic',
    duration: 1.6,
    icon: 'Flame',
    waveform: [0.95, 1.0, 0.92, 0.84, 0.76, 0.68, 0.6, 0.52, 0.44, 0.38, 0.32, 0.26, 0.21, 0.16, 0.12, 0.08],
  },
  {
    id: 'riser-tension',
    name: { pt: 'Riser de Tensão', en: 'Riser Tension', es: 'Subida de Tensión' },
    category: 'cinematic',
    duration: 1.8,
    icon: 'TrendingUp',
    waveform: [0.06, 0.09, 0.12, 0.16, 0.22, 0.28, 0.36, 0.44, 0.54, 0.64, 0.74, 0.84, 0.92, 0.98, 1.0, 0.2],
  },
  {
    id: 'glitch-zap',
    name: { pt: 'Glitch Zap', en: 'Glitch Zap', es: 'Glitch Zap' },
    category: 'retro',
    duration: 0.42,
    icon: 'Zap',
    waveform: [0.9, 0.25, 0.98, 0.4, 0.85, 0.18, 0.92, 0.65, 0.28, 0.78, 0.35, 0.2, 0.14, 0.08, 0.05, 0.03],
  },
  {
    id: 'success-fanfare',
    name: { pt: 'Fanfarra Sucesso', en: 'Success Fanfare', es: 'Fanfarria Éxito' },
    category: 'alert',
    duration: 1.2,
    icon: 'Trophy',
    waveform: [0.55, 0.72, 0.42, 0.78, 0.86, 0.5, 0.92, 1.0, 0.85, 0.72, 0.6, 0.48, 0.38, 0.28, 0.18, 0.1],
  },
  {
    id: 'notification',
    name: { pt: 'Notificação Moderna', en: 'Notification', es: 'Notificación' },
    category: 'alert',
    duration: 0.55,
    icon: 'MessageCircle',
    waveform: [0.7, 0.85, 0.52, 0.3, 0.88, 0.95, 0.7, 0.52, 0.38, 0.26, 0.18, 0.12, 0.08, 0.06, 0.04, 0.03],
  },
  {
    id: 'typewriter-key',
    name: { pt: 'Tecla Máquina', en: 'Typewriter Key', es: 'Tecla Máquina' },
    category: 'retro',
    duration: 0.14,
    icon: 'Keyboard',
    waveform: [0.92, 0.65, 0.82, 0.28, 0.12, 0.06, 0.04, 0.03, 0.02, 0.02, 0.02, 0.02, 0.02, 0.02, 0.02, 0.02],
  },
  {
    id: 'vinyl-scratch',
    name: { pt: 'Scratch de Vinil', en: 'Vinyl Scratch', es: 'Scratch de Vinilo' },
    category: 'retro',
    duration: 0.55,
    icon: 'Disc3',
    waveform: [0.3, 0.78, 0.95, 0.62, 0.34, 0.86, 1.0, 0.74, 0.46, 0.82, 0.58, 0.34, 0.22, 0.14, 0.08, 0.05],
  },
  {
    id: 'bass-drop',
    name: { pt: 'Bass Drop', en: 'Bass Drop', es: 'Caída de Graves' },
    category: 'cinematic',
    duration: 1.4,
    icon: 'AudioWaveform',
    waveform: [1.0, 0.96, 0.92, 0.88, 0.82, 0.76, 0.7, 0.64, 0.56, 0.48, 0.4, 0.32, 0.24, 0.18, 0.12, 0.08],
  },
  {
    id: 'laser-sweep',
    name: { pt: 'Raio Laser', en: 'Laser Sweep', es: 'Barrido Láser' },
    category: 'transition',
    duration: 0.48,
    icon: 'Sparkles',
    waveform: [0.92, 0.98, 0.86, 0.78, 0.7, 0.62, 0.54, 0.46, 0.38, 0.3, 0.22, 0.16, 0.11, 0.08, 0.05, 0.03],
  },
  {
    id: 'chime-sparkle',
    name: { pt: 'Brilho Mágico', en: 'Chime Sparkle', es: 'Destello Mágico' },
    category: 'alert',
    duration: 1.0,
    icon: 'Sparkle',
    waveform: [0.42, 0.78, 0.64, 0.92, 0.74, 0.86, 0.68, 0.76, 0.58, 0.48, 0.4, 0.32, 0.25, 0.18, 0.12, 0.08],
  },
];

// ============================================================================
// Sticker Categories
// ============================================================================

export interface StickerCategory {
  id: string;
  labelKey: string;
  items: string[];
}

export const STICKER_CATEGORIES: StickerCategory[] = [
  {
    id: 'reactions',
    labelKey: 'stickers.catReactions',
    items: ['🔥', '😍', '🤩', '😂', '👏', '🤯', '😱', '🥳', '😎', '💯', '🙌', '❤️', '💥', '✨', '⚡', '🫶'],
  },
  {
    id: 'social',
    labelKey: 'stickers.catSocial',
    items: ['👍', '🔔', '📢', '💬', '📲', '🔴', '▶️', '📌', '🔗', '🆕', '🆓', '✅', '🚀', '📈', '💡', '👀'],
  },
  {
    id: 'cinema',
    labelKey: 'stickers.catCinema',
    items: ['🎬', '🎥', '🎞️', '📽️', '🎭', '🍿', '🌟', '🎫', '📺', '📸', '🖼️', '🎨', '✂️', '⏱️', '🎙️', '📹'],
  },
  {
    id: 'audio',
    labelKey: 'stickers.catAudio',
    items: ['🎵', '🎶', '🎧', '🎤', '🔊', '🥁', '🎸', '🎹', '🎺', '🎻', '📻', '💿', '🎼', '🔉', '🎙️', '🎷'],
  },
  {
    id: 'arrows',
    labelKey: 'stickers.catArrows',
    items: ['➡️', '⬅️', '⬆️', '⬇️', '↗️', '↘️', '⤵️', '🔄', '👆', '👇', '👈', '👉', '🎯', '❗', '❓', '⚠️'],
  },
  {
    id: 'badges',
    labelKey: 'stickers.catBadges',
    items: ['🏆', '🥇', '🥈', '🥉', '👑', '💎', '🎖️', '🏅', '⭐', '🌟', '💫', '🛡️', '🎓', '📜', '🎉', '🎊'],
  },
  {
    id: 'nature',
    labelKey: 'stickers.catNature',
    items: ['🌿', '🌱', '🌺', '🌻', '☀️', '🌙', '🌈', '🌊', '🌎', '🇧🇷', '🏛️', '📚', '☕', '🕊️', '🦋', '🌳'],
  },
];

// ============================================================================
// Curated Lucide Icons (127 verified names across 9 categories)
// ============================================================================

export type IconCategoryId =
  | 'cinema'
  | 'social'
  | 'arrows'
  | 'audio'
  | 'ui'
  | 'shapes'
  | 'business'
  | 'education'
  | 'culture';

export interface CuratedIconEntry {
  name: string;
  category: IconCategoryId;
  tags: string[];
}

export const CURATED_ICONS: CuratedIconEntry[] = [
  // Cinema (18)
  { name: 'Film', category: 'cinema', tags: ['video', 'movie', 'reel'] },
  { name: 'Clapperboard', category: 'cinema', tags: ['action', 'scene', 'cinema'] },
  { name: 'Video', category: 'cinema', tags: ['camera', 'record', 'clip'] },
  { name: 'Camera', category: 'cinema', tags: ['photo', 'shot', 'lens'] },
  { name: 'Aperture', category: 'cinema', tags: ['lens', 'focus', 'iris'] },
  { name: 'Play', category: 'cinema', tags: ['start', 'media', 'button'] },
  { name: 'Pause', category: 'cinema', tags: ['stop', 'media'] },
  { name: 'Scissors', category: 'cinema', tags: ['cut', 'split', 'trim'] },
  { name: 'Sparkles', category: 'cinema', tags: ['vfx', 'magic', 'effect'] },
  { name: 'Wand2', category: 'cinema', tags: ['ai', 'magic', 'edit'] },
  { name: 'Layers', category: 'cinema', tags: ['tracks', 'overlay', 'stack'] },
  { name: 'Sliders', category: 'cinema', tags: ['grade', 'adjust', 'mix'] },
  { name: 'Focus', category: 'cinema', tags: ['target', 'frame', 'camera'] },
  { name: 'Tv', category: 'cinema', tags: ['broadcast', 'screen', 'media'] },
  { name: 'MonitorPlay', category: 'cinema', tags: ['preview', 'stream', 'player'] },
  { name: 'Projector', category: 'cinema', tags: ['cinema', 'screening'] },
  { name: 'Popcorn', category: 'cinema', tags: ['movie', 'entertainment'] },
  { name: 'Ticket', category: 'cinema', tags: ['event', 'show', 'cinema'] },

  // Social (18)
  { name: 'Heart', category: 'social', tags: ['like', 'love', 'favorite'] },
  { name: 'ThumbsUp', category: 'social', tags: ['like', 'approve', 'good'] },
  { name: 'ThumbsDown', category: 'social', tags: ['dislike', 'no'] },
  { name: 'Share2', category: 'social', tags: ['share', 'social', 'network'] },
  { name: 'MessageCircle', category: 'social', tags: ['comment', 'chat', 'reply'] },
  { name: 'Send', category: 'social', tags: ['share', 'dm', 'paperplane'] },
  { name: 'Bookmark', category: 'social', tags: ['save', 'favorite'] },
  { name: 'Bell', category: 'social', tags: ['subscribe', 'notify', 'alert'] },
  { name: 'UserPlus', category: 'social', tags: ['follow', 'add', 'member'] },
  { name: 'Users', category: 'social', tags: ['community', 'audience', 'team'] },
  { name: 'AtSign', category: 'social', tags: ['mention', 'handle', 'email'] },
  { name: 'Hash', category: 'social', tags: ['hashtag', 'tag', 'trend'] },
  { name: 'Instagram', category: 'social', tags: ['reels', 'stories', 'social'] },
  { name: 'Youtube', category: 'social', tags: ['video', 'channel', 'shorts'] },
  { name: 'Globe', category: 'social', tags: ['web', 'world', 'site'] },
  { name: 'Link', category: 'social', tags: ['url', 'bio', 'website'] },
  { name: 'ExternalLink', category: 'social', tags: ['open', 'url', 'cta'] },
  { name: 'Megaphone', category: 'social', tags: ['announce', 'promo', 'cta'] },

  // Arrows (14)
  { name: 'ArrowRight', category: 'arrows', tags: ['next', 'direction', 'point'] },
  { name: 'ArrowLeft', category: 'arrows', tags: ['back', 'direction'] },
  { name: 'ArrowUp', category: 'arrows', tags: ['up', 'top', 'rise'] },
  { name: 'ArrowDown', category: 'arrows', tags: ['down', 'below', 'description'] },
  { name: 'ArrowUpRight', category: 'arrows', tags: ['diagonal', 'growth', 'link'] },
  { name: 'CornerDownRight', category: 'arrows', tags: ['callout', 'turn', 'reply'] },
  { name: 'MoveRight', category: 'arrows', tags: ['slide', 'swipe', 'next'] },
  { name: 'ChevronRight', category: 'arrows', tags: ['next', 'arrow'] },
  { name: 'ChevronsRight', category: 'arrows', tags: ['fast', 'forward'] },
  { name: 'Undo2', category: 'arrows', tags: ['undo', 'return'] },
  { name: 'Redo2', category: 'arrows', tags: ['redo', 'repeat'] },
  { name: 'RefreshCw', category: 'arrows', tags: ['loop', 'sync', 'reload'] },
  { name: 'Pointer', category: 'arrows', tags: ['tap', 'hand', 'click'] },
  { name: 'MousePointerClick', category: 'arrows', tags: ['click', 'cta', 'button'] },

  // Audio (12)
  { name: 'Volume2', category: 'audio', tags: ['sound', 'loud', 'speaker'] },
  { name: 'VolumeX', category: 'audio', tags: ['mute', 'silent'] },
  { name: 'Mic', category: 'audio', tags: ['voiceover', 'record', 'podcast'] },
  { name: 'MicOff', category: 'audio', tags: ['muted', 'mic'] },
  { name: 'Headphones', category: 'audio', tags: ['listen', 'monitor', 'music'] },
  { name: 'Music', category: 'audio', tags: ['song', 'soundtrack', 'audio'] },
  { name: 'Radio', category: 'audio', tags: ['broadcast', 'live', 'fm'] },
  { name: 'AudioWaveform', category: 'audio', tags: ['voice', 'wave', 'sfx'] },
  { name: 'Disc3', category: 'audio', tags: ['vinyl', 'album', 'dj'] },
  { name: 'Speaker', category: 'audio', tags: ['audio', 'studio', 'bass'] },
  { name: 'Podcast', category: 'audio', tags: ['talk', 'show', 'stream'] },
  { name: 'SlidersHorizontal', category: 'audio', tags: ['eq', 'mixer', 'dsp'] },

  // UI (21)
  { name: 'Check', category: 'ui', tags: ['done', 'ok', 'yes'] },
  { name: 'CheckCircle2', category: 'ui', tags: ['verified', 'success', 'ok'] },
  { name: 'X', category: 'ui', tags: ['close', 'wrong', 'no'] },
  { name: 'AlertTriangle', category: 'ui', tags: ['warning', 'caution', 'alert'] },
  { name: 'Info', category: 'ui', tags: ['details', 'help', 'tip'] },
  { name: 'HelpCircle', category: 'ui', tags: ['question', 'faq', 'help'] },
  { name: 'Star', category: 'ui', tags: ['rating', 'favorite', 'top'] },
  { name: 'Zap', category: 'ui', tags: ['fast', 'energy', 'power'] },
  { name: 'Flame', category: 'ui', tags: ['hot', 'viral', 'trending'] },
  { name: 'Crown', category: 'ui', tags: ['king', 'pro', 'vip'] },
  { name: 'Award', category: 'ui', tags: ['badge', 'prize', 'medal'] },
  { name: 'Trophy', category: 'ui', tags: ['winner', 'award', 'champion'] },
  { name: 'ShieldCheck', category: 'ui', tags: ['safe', 'verified', 'security'] },
  { name: 'Lock', category: 'ui', tags: ['private', 'secure'] },
  { name: 'Unlock', category: 'ui', tags: ['open', 'free'] },
  { name: 'Eye', category: 'ui', tags: ['views', 'watch', 'visible'] },
  { name: 'EyeOff', category: 'ui', tags: ['hidden', 'spoiler'] },
  { name: 'Search', category: 'ui', tags: ['find', 'zoom', 'inspect'] },
  { name: 'Settings', category: 'ui', tags: ['config', 'gear', 'options'] },
  { name: 'Clock', category: 'ui', tags: ['time', 'duration', 'schedule'] },
  { name: 'Calendar', category: 'ui', tags: ['date', 'event', 'agenda'] },

  // Shapes (10)
  { name: 'Circle', category: 'shapes', tags: ['round', 'shape', 'dot'] },
  { name: 'Square', category: 'shapes', tags: ['box', 'frame', 'shape'] },
  { name: 'Triangle', category: 'shapes', tags: ['delta', 'shape'] },
  { name: 'Hexagon', category: 'shapes', tags: ['polygon', 'tech'] },
  { name: 'Diamond', category: 'shapes', tags: ['gem', 'luxury', 'shape'] },
  { name: 'Octagon', category: 'shapes', tags: ['stop', 'polygon'] },
  { name: 'Sparkle', category: 'shapes', tags: ['star', 'shine', 'glint'] },
  { name: 'Sun', category: 'shapes', tags: ['day', 'light', 'bright'] },
  { name: 'Moon', category: 'shapes', tags: ['night', 'dark'] },
  { name: 'Cloud', category: 'shapes', tags: ['sky', 'storage', 'weather'] },

  // Business (12)
  { name: 'Briefcase', category: 'business', tags: ['work', 'office', 'job'] },
  { name: 'TrendingUp', category: 'business', tags: ['growth', 'chart', 'profit'] },
  { name: 'BarChart3', category: 'business', tags: ['analytics', 'stats', 'data'] },
  { name: 'PieChart', category: 'business', tags: ['metrics', 'report'] },
  { name: 'Target', category: 'business', tags: ['goal', 'focus', 'marketing'] },
  { name: 'Lightbulb', category: 'business', tags: ['idea', 'tip', 'creative'] },
  { name: 'Rocket', category: 'business', tags: ['launch', 'startup', 'fast'] },
  { name: 'DollarSign', category: 'business', tags: ['money', 'price', 'finance'] },
  { name: 'CreditCard', category: 'business', tags: ['payment', 'buy', 'shop'] },
  { name: 'ShoppingBag', category: 'business', tags: ['store', 'ecommerce'] },
  { name: 'Gift', category: 'business', tags: ['bonus', 'giveaway', 'present'] },
  { name: 'Tag', category: 'business', tags: ['price', 'label', 'sale'] },

  // Education (10)
  { name: 'GraduationCap', category: 'education', tags: ['course', 'learn', 'class'] },
  { name: 'BookOpen', category: 'education', tags: ['read', 'guide', 'story'] },
  { name: 'PenTool', category: 'education', tags: ['design', 'vector', 'draw'] },
  { name: 'Pencil', category: 'education', tags: ['write', 'edit', 'note'] },
  { name: 'Highlighter', category: 'education', tags: ['mark', 'emphasize'] },
  { name: 'NotebookPen', category: 'education', tags: ['script', 'notes', 'study'] },
  { name: 'Compass', category: 'education', tags: ['explore', 'guide', 'direction'] },
  { name: 'Brain', category: 'education', tags: ['mind', 'ai', 'smart'] },
  { name: 'Atom', category: 'education', tags: ['science', 'physics', 'tech'] },
  { name: 'Microscope', category: 'education', tags: ['research', 'lab', 'detail'] },

  // Culture (12)
  { name: 'Palette', category: 'culture', tags: ['art', 'color', 'paint'] },
  { name: 'Theater', category: 'culture', tags: ['drama', 'stage', 'culture'] },
  { name: 'Music2', category: 'culture', tags: ['melody', 'concert', 'art'] },
  { name: 'Guitar', category: 'culture', tags: ['band', 'show', 'live'] },
  { name: 'Landmark', category: 'culture', tags: ['museum', 'heritage', 'history'] },
  { name: 'MapPin', category: 'culture', tags: ['location', 'place', 'city'] },
  { name: 'Flag', category: 'culture', tags: ['milestone', 'country', 'marker'] },
  { name: 'Leaf', category: 'culture', tags: ['nature', 'eco', 'green'] },
  { name: 'Flower2', category: 'culture', tags: ['botanical', 'spring', 'beauty'] },
  { name: 'Coffee', category: 'culture', tags: ['break', 'cafe', 'vlog'] },
  { name: 'Utensils', category: 'culture', tags: ['food', 'gastronomy', 'recipe'] },
  { name: 'CameraOff', category: 'culture', tags: ['privacy', 'off'] },
];

// ============================================================================
// Vector Shapes (10)
// ============================================================================

export interface ShapePreset {
  id: ShapeKind;
  name: Record<Lang, string>;
  defaultConfig: ShapeStyleConfig;
  svgPreview: string;
}

export const SHAPE_PRESETS: ShapePreset[] = [
  {
    id: 'arrow',
    name: { pt: 'Seta Reta', en: 'Straight Arrow', es: 'Flecha Recta' },
    defaultConfig: {
      shape: 'arrow',
      strokeColor: '#facc15',
      fillColor: '#facc15',
      strokeWidth: 4,
      opacity: 1,
      widthPct: 24,
      heightPct: 12,
      animation: 'slide-right',
    },
    svgPreview: 'M 10 50 H 76 M 58 28 L 84 50 L 58 72',
  },
  {
    id: 'curved-arrow',
    name: { pt: 'Seta Curva', en: 'Curved Arrow', es: 'Flecha Curva' },
    defaultConfig: {
      shape: 'curved-arrow',
      strokeColor: '#f43f5e',
      fillColor: 'transparent',
      strokeWidth: 5,
      opacity: 1,
      widthPct: 22,
      heightPct: 22,
      animation: 'pop',
    },
    svgPreview: 'M 14 78 Q 22 24 80 28 M 64 14 L 84 28 L 66 44',
  },
  {
    id: 'rect',
    name: { pt: 'Retângulo', en: 'Rectangle', es: 'Rectángulo' },
    defaultConfig: {
      shape: 'rect',
      strokeColor: '#3b82f6',
      fillColor: 'rgba(59,130,246,0.2)',
      strokeWidth: 4,
      opacity: 1,
      widthPct: 30,
      heightPct: 20,
      animation: 'fade',
    },
    svgPreview: 'M 12 22 H 88 V 78 H 12 Z',
  },
  {
    id: 'rounded-box',
    name: { pt: 'Caixa Arredondada', en: 'Rounded Box', es: 'Caja Redondeada' },
    defaultConfig: {
      shape: 'rounded-box',
      strokeColor: '#10b981',
      fillColor: 'rgba(16,185,129,0.22)',
      strokeWidth: 4,
      opacity: 1,
      widthPct: 32,
      heightPct: 20,
      animation: 'pop',
    },
    svgPreview: 'M 24 20 H 76 Q 88 20 88 32 V 68 Q 88 80 76 80 H 24 Q 12 80 12 68 V 32 Q 12 20 24 20 Z',
  },
  {
    id: 'circle',
    name: { pt: 'Círculo Destaque', en: 'Circle', es: 'Círculo' },
    defaultConfig: {
      shape: 'circle',
      strokeColor: '#ef4444',
      fillColor: 'transparent',
      strokeWidth: 5,
      opacity: 1,
      widthPct: 20,
      heightPct: 20,
      animation: 'zoom',
    },
    svgPreview: 'M 50 14 A 36 36 0 1 0 50 86 A 36 36 0 1 0 50 14 Z',
  },
  {
    id: 'star',
    name: { pt: 'Estrela', en: 'Star', es: 'Estrella' },
    defaultConfig: {
      shape: 'star',
      strokeColor: '#fbbf24',
      fillColor: '#fbbf24',
      strokeWidth: 3,
      opacity: 1,
      widthPct: 18,
      heightPct: 18,
      animation: 'bounce',
    },
    svgPreview: 'M 50 10 L 62 36 L 90 38 L 68 56 L 75 86 L 50 70 L 25 86 L 32 56 L 10 38 L 38 36 Z',
  },
  {
    id: 'speech-bubble',
    name: { pt: 'Balão de Fala', en: 'Speech Bubble', es: 'Globo de Diálogo' },
    defaultConfig: {
      shape: 'speech-bubble',
      strokeColor: '#ffffff',
      fillColor: '#1e293b',
      strokeWidth: 3,
      opacity: 0.94,
      widthPct: 32,
      heightPct: 22,
      animation: 'pop',
    },
    svgPreview: 'M 18 16 H 82 Q 90 16 90 24 V 62 Q 90 70 82 70 H 40 L 22 86 V 70 H 18 Q 10 70 10 62 V 24 Q 10 16 18 16 Z',
  },
  {
    id: 'highlight-frame',
    name: { pt: 'Moldura de Foco', en: 'Highlight Frame', es: 'Marco de Enfoque' },
    defaultConfig: {
      shape: 'highlight-frame',
      strokeColor: '#22d3ee',
      fillColor: 'transparent',
      strokeWidth: 5,
      opacity: 1,
      widthPct: 36,
      heightPct: 24,
      animation: 'zoom',
    },
    svgPreview: 'M 14 34 V 14 H 34 M 66 14 H 86 V 34 M 86 66 V 86 H 66 M 34 86 H 14 V 66',
  },
  {
    id: 'blur-censor',
    name: { pt: 'Tarja Censura / Blur', en: 'Blur Censor', es: 'Censura / Desenfoque' },
    defaultConfig: {
      shape: 'blur-censor',
      strokeColor: '#94a3b8',
      fillColor: 'rgba(15,23,42,0.88)',
      strokeWidth: 2,
      opacity: 0.96,
      widthPct: 28,
      heightPct: 16,
      animation: 'none',
    },
    svgPreview: 'M 10 26 H 90 V 74 H 10 Z',
  },
  {
    id: 'progress-bar',
    name: { pt: 'Barra de Progresso', en: 'Progress Bar', es: 'Barra de Progreso' },
    defaultConfig: {
      shape: 'progress-bar',
      strokeColor: '#6366f1',
      fillColor: '#22d3ee',
      strokeWidth: 2,
      opacity: 0.95,
      widthPct: 86,
      heightPct: 3,
      animation: 'none',
    },
    svgPreview: 'M 8 44 H 92 V 56 H 8 Z',
  },
];

// ============================================================================
// Audio EQ Presets (8)
// ============================================================================

export interface EqPreset {
  id: string;
  name: Record<Lang, string>;
  bands: [number, number, number, number, number]; // 60, 230, 910, 3600, 14000 Hz
}

export const EQ_PRESETS: EqPreset[] = [
  { id: 'flat', name: { pt: 'Flat (Neutro)', en: 'Flat', es: 'Plano (Neutro)' }, bands: [0, 0, 0, 0, 0] },
  { id: 'voice-clarity', name: { pt: 'Clareza de Voz', en: 'Voice Clarity', es: 'Claridad de Voz' }, bands: [-4, -1, 2, 5, 3] },
  { id: 'podcast-warmth', name: { pt: 'Calor de Podcast', en: 'Podcast Warmth', es: 'Calidez Podcast' }, bands: [2, 3, 0, 3, 1] },
  { id: 'bass-boost', name: { pt: 'Reforço de Graves', en: 'Bass Boost', es: 'Refuerzo Graves' }, bands: [7, 4, 0, -1, 1] },
  { id: 'radio-vintage', name: { pt: 'Rádio Vintage', en: 'Radio Vintage', es: 'Radio Vintage' }, bands: [-10, -4, 6, 4, -8] },
  { id: 'cinema-punch', name: { pt: 'Impacto Cinema', en: 'Cinema Punch', es: 'Impacto Cine' }, bands: [5, 1, -2, 3, 4] },
  { id: 'bright-treble', name: { pt: 'Agudos Brilhantes', en: 'Bright Treble', es: 'Agudos Brillantes' }, bands: [-2, 0, 1, 4, 7] },
  { id: 'de-muffle', name: { pt: 'Desabafar Áudio', en: 'De-Muffle', es: 'Aclarar Audio' }, bands: [-5, -4, 2, 5, 6] },
];

// ============================================================================
// Export Presets (19) & Target Bitrate Helper
// ============================================================================

export const EXPORT_PRESETS: ExportPreset[] = [
  {
    id: 'youtube-4k-60',
    name: 'YouTube 4K 60fps',
    category: 'social',
    icon: 'Youtube',
    width: 3840,
    height: 2160,
    fps: 60,
    format: 'mp4',
    videoBitrateKbps: 35000,
    audioBitrateKbps: 320,
    badge: '4K',
    description: 'Ultra HD 2160p a 60fps para máxima nitidez no YouTube.',
  },
  {
    id: 'youtube-1080p',
    name: 'YouTube 1080p HD',
    category: 'social',
    icon: 'Youtube',
    width: 1920,
    height: 1080,
    fps: 30,
    format: 'mp4',
    videoBitrateKbps: 10000,
    audioBitrateKbps: 192,
    badge: 'HD',
    description: 'Full HD 16:9 equilibrado para upload rápido.',
  },
  {
    id: 'youtube-shorts',
    name: 'YouTube Shorts',
    category: 'social',
    icon: 'Smartphone',
    width: 1080,
    height: 1920,
    fps: 60,
    format: 'mp4',
    videoBitrateKbps: 12000,
    audioBitrateKbps: 192,
    badge: '9:16',
    description: 'Vertical 1080×1920 fluido para Shorts.',
  },
  {
    id: 'instagram-reels',
    name: 'Instagram Reels',
    category: 'social',
    icon: 'Instagram',
    width: 1080,
    height: 1920,
    fps: 30,
    format: 'mp4',
    videoBitrateKbps: 8500,
    audioBitrateKbps: 192,
    badge: '9:16',
    description: 'Otimizado para evitar recompressão excessiva nos Reels.',
  },
  {
    id: 'instagram-feed-45',
    name: 'Instagram Feed 4:5',
    category: 'social',
    icon: 'Instagram',
    width: 1080,
    height: 1350,
    fps: 30,
    format: 'mp4',
    videoBitrateKbps: 7500,
    audioBitrateKbps: 192,
    badge: '4:5',
    description: 'Formato retrato que ocupa máxima área no feed.',
  },
  {
    id: 'instagram-square-11',
    name: 'Instagram Square 1:1',
    category: 'social',
    icon: 'Square',
    width: 1080,
    height: 1080,
    fps: 30,
    format: 'mp4',
    videoBitrateKbps: 6500,
    audioBitrateKbps: 192,
    badge: '1:1',
    description: 'Vídeo quadrado clássico para feed e carrossel.',
  },
  {
    id: 'instagram-stories',
    name: 'Instagram Stories',
    category: 'social',
    icon: 'Smartphone',
    width: 1080,
    height: 1920,
    fps: 30,
    format: 'mp4',
    videoBitrateKbps: 7000,
    audioBitrateKbps: 160,
    badge: '9:16',
    description: 'Leve e nítido para Stories de carregamento imediato.',
  },
  {
    id: 'tiktok-hd',
    name: 'TikTok HD',
    category: 'social',
    icon: 'Music2',
    width: 1080,
    height: 1920,
    fps: 60,
    format: 'mp4',
    videoBitrateKbps: 10000,
    audioBitrateKbps: 192,
    badge: '60fps',
    description: 'Alta definição vertical com áudio cristalino.',
  },
  {
    id: 'whatsapp-compact-16',
    name: 'WhatsApp Compact 16MB',
    category: 'messenger',
    icon: 'MessageCircle',
    width: 854,
    height: 480,
    fps: 30,
    format: 'mp4',
    videoBitrateKbps: 1400,
    audioBitrateKbps: 96,
    targetSizeMb: 15.5,
    badge: '16 MB',
    description: 'Compactado automaticamente para envio garantido no WhatsApp.',
  },
  {
    id: 'whatsapp-hd-64',
    name: 'WhatsApp HD 64MB',
    category: 'messenger',
    icon: 'MessageCircle',
    width: 1280,
    height: 720,
    fps: 30,
    format: 'mp4',
    videoBitrateKbps: 3800,
    audioBitrateKbps: 128,
    targetSizeMb: 62,
    badge: '64 MB',
    description: 'HD 720p respeitando o limite de mídia rápida.',
  },
  {
    id: 'discord-8mb',
    name: 'Discord 8MB',
    category: 'messenger',
    icon: 'Send',
    width: 854,
    height: 480,
    fps: 30,
    format: 'mp4',
    videoBitrateKbps: 950,
    audioBitrateKbps: 96,
    targetSizeMb: 7.8,
    badge: '8 MB',
    description: 'Ajusta bitrate automaticamente para caber em 8 MB.',
  },
  {
    id: 'discord-nitro-25mb',
    name: 'Discord Nitro 25MB',
    category: 'messenger',
    icon: 'Send',
    width: 1280,
    height: 720,
    fps: 30,
    format: 'mp4',
    videoBitrateKbps: 2600,
    audioBitrateKbps: 128,
    targetSizeMb: 24.5,
    badge: '25 MB',
    description: 'Compactação inteligente de até 25 MB em 720p.',
  },
  {
    id: 'linkedin-hd',
    name: 'LinkedIn HD',
    category: 'social',
    icon: 'Briefcase',
    width: 1920,
    height: 1080,
    fps: 30,
    format: 'mp4',
    videoBitrateKbps: 8000,
    audioBitrateKbps: 192,
    badge: 'HD',
    description: 'Ideal para palestras, portfólio e vídeos institucionais.',
  },
  {
    id: 'x-twitter-hd',
    name: 'X / Twitter HD',
    category: 'social',
    icon: 'Globe',
    width: 1920,
    height: 1080,
    fps: 60,
    format: 'mp4',
    videoBitrateKbps: 9000,
    audioBitrateKbps: 192,
    badge: 'HD',
    description: 'Compatibilidade máxima com o player do X/Twitter.',
  },
  {
    id: 'cinema-master-h265',
    name: 'Cinema Master H.265',
    category: 'cinema',
    icon: 'Clapperboard',
    width: 3840,
    height: 2160,
    fps: 24,
    format: 'mov',
    videoBitrateKbps: 42000,
    audioBitrateKbps: 320,
    badge: 'MASTER',
    description: 'Arquivo mestre de altíssima fidelidade para festivais e arquivo.',
  },
  {
    id: 'animated-gif',
    name: 'Animated GIF',
    category: 'web',
    icon: 'Sparkles',
    width: 640,
    height: 360,
    fps: 15,
    format: 'gif',
    videoBitrateKbps: 2000,
    audioBitrateKbps: 0,
    badge: 'GIF',
    description: 'Loop animado leve para web, documentação e memes.',
  },
  {
    id: 'audio-mp3-320',
    name: 'Audio MP3 320k',
    category: 'audio',
    icon: 'Music',
    width: 0,
    height: 0,
    fps: 0,
    format: 'mp3',
    videoBitrateKbps: 0,
    audioBitrateKbps: 320,
    audioOnly: true,
    badge: 'MP3',
    description: 'Somente áudio em MP3 de alta qualidade (320 kbps).',
  },
  {
    id: 'audio-wav-studio',
    name: 'Audio WAV Studio',
    category: 'audio',
    icon: 'AudioWaveform',
    width: 0,
    height: 0,
    fps: 0,
    format: 'wav',
    videoBitrateKbps: 0,
    audioBitrateKbps: 1411,
    audioOnly: true,
    badge: 'WAV',
    description: 'Áudio PCM sem compressão para masterização e podcasts.',
  },
  {
    id: 'audio-flac-lossless',
    name: 'Audio FLAC Lossless',
    category: 'audio',
    icon: 'Disc3',
    width: 0,
    height: 0,
    fps: 0,
    format: 'flac',
    videoBitrateKbps: 0,
    audioBitrateKbps: 960,
    audioOnly: true,
    badge: 'FLAC',
    description: 'Compressão sem perdas para arquivamento de áudio.',
  },
];

/**
 * Computes the video bitrate (kbps) required to fit a video of `durationSec`
 * within `targetSizeMb`, reserving container overhead (~4%) and audio bitrate.
 */
export function calculateTargetBitrate(
  durationSec: number,
  targetSizeMb: number,
  audioBitrateKbps = 128,
): number {
  const safeDuration = Math.max(1, durationSec);
  const usableMb = Math.max(0.5, targetSizeMb * 0.96);
  const totalKilobits = usableMb * 8 * 1024;
  const totalKbps = totalKilobits / safeDuration;
  const videoKbps = Math.floor(totalKbps - Math.max(0, audioBitrateKbps));
  return Math.max(250, Math.min(80000, videoKbps));
}

export function estimateFileSizeMb(
  durationSec: number,
  videoBitrateKbps: number,
  audioBitrateKbps: number,
  audioOnly = false,
): number {
  const safeDuration = Math.max(0, durationSec);
  const totalKbps = (audioOnly ? 0 : Math.max(0, videoBitrateKbps)) + Math.max(0, audioBitrateKbps);
  const mb = ((totalKbps * safeDuration) / (8 * 1024)) * 1.04;
  return Number(mb.toFixed(2));
}

// ============================================================================
// Default Factories
// ============================================================================

export function defaultTransform(): TransformConfig {
  return {
    x: 0,
    y: 0,
    scale: 1,
    rotation: 0,
    opacity: 1,
    flipH: false,
    flipV: false,
    blendMode: 'source-over',
  };
}

export function defaultMask(): MaskConfig {
  return {
    shape: 'none',
    x: 50,
    y: 50,
    scale: 100,
    rotation: 0,
    feather: 0,
    invert: false,
  };
}

export function defaultVfx(): VfxConfig {
  return {
    type: 'none',
    intensity: 0,
    speed: 1,
  };
}

export function defaultTransition(): TransitionConfig {
  return {
    type: 'none',
    duration: 0.5,
  };
}

export function defaultAudioDsp(): AudioDspConfig {
  return {
    volume: 1,
    muted: false,
    fadeIn: 0,
    fadeOut: 0,
    pan: 0,
    pitch: 0,
    noiseReduction: 0,
    noiseThreshold: -42,
    voiceIsolation: false,
    highPassHz: 0,
    lowPassHz: 20000,
    eqPreset: 'flat',
    eqBands: [0, 0, 0, 0, 0],
    reverbPreset: 'none',
    reverbMix: 0,
    reverbDecay: 1.2,
    compressor: false,
    compressorThreshold: -18,
    compressorRatio: 3,
    echoMix: 0,
    echoDelayMs: 220,
    autoDucking: false,
    normalizeLufs: false,
  };
}

export function defaultTextStyle(text = 'Novo Texto'): TextStyleConfig {
  return {
    text,
    templateId: 'minimal-subtitle',
    fontFamily: 'Inter, system-ui, sans-serif',
    fontSize: 44,
    fontWeight: 700,
    color: '#ffffff',
    strokeColor: '#000000',
    strokeWidth: 2,
    bgColor: '#000000',
    bgOpacity: 0.45,
    bgRadius: 10,
    shadowBlur: 12,
    shadowColor: 'rgba(0,0,0,0.7)',
    align: 'center',
    letterSpacing: 0.5,
    lineHeight: 1.25,
    animationIn: 'fade',
    animationOut: 'fade',
  };
}

export function defaultIconStyle(iconName = 'Sparkles'): IconStyleConfig {
  return {
    iconName,
    strokeColor: '#ffffff',
    fillColor: 'transparent',
    strokeWidth: 2,
    bgColor: '#6366f1',
    bgShape: 'circle',
    glowColor: '#22d3ee',
    glowBlur: 12,
    animation: 'pop',
  };
}

export function defaultShapeStyle(shape: ShapeKind = 'arrow'): ShapeStyleConfig {
  const preset = SHAPE_PRESETS.find((s) => s.id === shape);
  return preset
    ? { ...preset.defaultConfig }
    : {
        shape,
        strokeColor: '#facc15',
        fillColor: 'transparent',
        strokeWidth: 4,
        opacity: 1,
        widthPct: 24,
        heightPct: 16,
        animation: 'fade',
      };
}

export function createDefaultProject(
  name = 'Projeto Sem Título',
  aspectRatio: AspectRatioId = '16:9',
): ProjectData {
  const ratio = ASPECT_RATIOS.find((r) => r.id === aspectRatio) ?? ASPECT_RATIOS[0];
  return {
    id: `proj_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    name,
    version: '1.0.0',
    updatedAt: Date.now(),
    aspectRatio: ratio.id,
    width: ratio.width,
    height: ratio.height,
    fps: 30,
    backgroundColor: '#000000',
    tracks: [
      {
        id: 'track_overlay_1',
        name: 'Sobreposição / Texto',
        kind: 'overlay',
        muted: false,
        solo: false,
        locked: false,
        hidden: false,
        volume: 1,
        height: 52,
      },
      {
        id: 'track_subtitle_1',
        name: 'Legendas',
        kind: 'subtitle',
        muted: false,
        solo: false,
        locked: false,
        hidden: false,
        volume: 1,
        height: 44,
      },
      {
        id: 'track_video_1',
        name: 'Vídeo Principal',
        kind: 'video',
        muted: false,
        solo: false,
        locked: false,
        hidden: false,
        volume: 1,
        height: 76,
      },
      {
        id: 'track_vo_1',
        name: 'Narração',
        kind: 'voiceover',
        muted: false,
        solo: false,
        locked: false,
        hidden: false,
        volume: 1,
        height: 54,
      },
      {
        id: 'track_audio_1',
        name: 'Áudio / Trilha',
        kind: 'audio',
        muted: false,
        solo: false,
        locked: false,
        hidden: false,
        volume: 1,
        height: 58,
      },
    ],
    clips: [],
    assets: [],
    markers: [],
    inPoint: null,
    outPoint: null,
  };
}
