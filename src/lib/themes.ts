import type { Lang, ThemeId } from '../types/editor';

export type ConcreteThemeId = Exclude<ThemeId, 'system'>;
export type ColorScheme = 'dark' | 'light';

export interface ThemeVars {
  '--bg': string;
  '--bg-elev': string;
  '--panel': string;
  '--panel-2': string;
  '--border': string;
  '--text': string;
  '--text-muted': string;
  '--accent': string;
  '--accent-2': string;
  '--gold': string;
  '--danger': string;
  '--ok': string;
  '--playhead': string;
  '--timeline-bg': string;
  '--clip-video': string;
  '--clip-audio': string;
  '--clip-text': string;
  '--clip-overlay': string;
  '--clip-sub': string;
  '--clip-vo': string;
  '--glass': string;
  '--shadow': string;
}

export interface ThemeDefinition {
  id: ConcreteThemeId;
  name: Record<Lang, string>;
  scheme: ColorScheme;
  swatch: [string, string, string];
  vars: ThemeVars;
}

export const THEMES: Record<ConcreteThemeId, ThemeDefinition> = {
  'midnight-studio': {
    id: 'midnight-studio',
    name: {
      pt: 'Midnight Studio',
      en: 'Midnight Studio',
      es: 'Midnight Studio',
    },
    scheme: 'dark',
    swatch: ['#0a0e1a', '#6366f1', '#22d3ee'],
    vars: {
      '--bg': '#0a0e1a',
      '--bg-elev': '#11172a',
      '--panel': '#141c33',
      '--panel-2': '#1b2542',
      '--border': 'rgba(148, 163, 184, 0.16)',
      '--text': '#f1f5f9',
      '--text-muted': '#94a3b8',
      '--accent': '#6366f1',
      '--accent-2': '#22d3ee',
      '--gold': '#f59e0b',
      '--danger': '#ef4444',
      '--ok': '#10b981',
      '--playhead': '#f43f5e',
      '--timeline-bg': '#070b15',
      '--clip-video': '#3b82f6',
      '--clip-audio': '#10b981',
      '--clip-text': '#a855f7',
      '--clip-overlay': '#ec4899',
      '--clip-sub': '#f59e0b',
      '--clip-vo': '#06b6d4',
      '--glass': 'rgba(17, 23, 42, 0.78)',
      '--shadow': '0 16px 40px rgba(0, 0, 0, 0.48)',
    },
  },
  'obsidian-pro': {
    id: 'obsidian-pro',
    name: {
      pt: 'Obsidian Pro',
      en: 'Obsidian Pro',
      es: 'Obsidian Pro',
    },
    scheme: 'dark',
    swatch: ['#0d0e11', '#3b82f6', '#8b5cf6'],
    vars: {
      '--bg': '#0d0e11',
      '--bg-elev': '#15171c',
      '--panel': '#1a1d24',
      '--panel-2': '#222630',
      '--border': 'rgba(255, 255, 255, 0.1)',
      '--text': '#f8fafc',
      '--text-muted': '#9ca3af',
      '--accent': '#3b82f6',
      '--accent-2': '#8b5cf6',
      '--gold': '#eab308',
      '--danger': '#f43f5e',
      '--ok': '#22c55e',
      '--playhead': '#ef4444',
      '--timeline-bg': '#090a0d',
      '--clip-video': '#2563eb',
      '--clip-audio': '#16a34a',
      '--clip-text': '#9333ea',
      '--clip-overlay': '#db2777',
      '--clip-sub': '#d97706',
      '--clip-vo': '#0891b2',
      '--glass': 'rgba(21, 23, 28, 0.82)',
      '--shadow': '0 18px 42px rgba(0, 0, 0, 0.55)',
    },
  },
  'emerald-gcp': {
    id: 'emerald-gcp',
    name: {
      pt: 'Emerald GCP',
      en: 'Emerald GCP',
      es: 'Emerald GCP',
    },
    scheme: 'dark',
    swatch: ['#071311', '#10b981', '#f59e0b'],
    vars: {
      '--bg': '#071311',
      '--bg-elev': '#0c1e1b',
      '--panel': '#102723',
      '--panel-2': '#17342f',
      '--border': 'rgba(52, 211, 153, 0.18)',
      '--text': '#ecfdf5',
      '--text-muted': '#86a99f',
      '--accent': '#10b981',
      '--accent-2': '#14b8a6',
      '--gold': '#f59e0b',
      '--danger': '#f43f5e',
      '--ok': '#34d399',
      '--playhead': '#f59e0b',
      '--timeline-bg': '#040d0b',
      '--clip-video': '#059669',
      '--clip-audio': '#0d9488',
      '--clip-text': '#d97706',
      '--clip-overlay': '#8b5cf6',
      '--clip-sub': '#eab308',
      '--clip-vo': '#06b6d4',
      '--glass': 'rgba(12, 30, 27, 0.82)',
      '--shadow': '0 16px 40px rgba(0, 12, 9, 0.52)',
    },
  },
  'imovie-clean': {
    id: 'imovie-clean',
    name: {
      pt: 'Studio Clean (Claro)',
      en: 'Studio Clean (Light)',
      es: 'Studio Clean (Claro)',
    },
    scheme: 'light',
    swatch: ['#f5f6f8', '#0071e3', '#5856d6'],
    vars: {
      '--bg': '#f5f6f8',
      '--bg-elev': '#ffffff',
      '--panel': '#ffffff',
      '--panel-2': '#eceef2',
      '--border': 'rgba(15, 23, 42, 0.12)',
      '--text': '#111827',
      '--text-muted': '#5b6472',
      '--accent': '#0071e3',
      '--accent-2': '#5856d6',
      '--gold': '#d97706',
      '--danger': '#dc2626',
      '--ok': '#059669',
      '--playhead': '#e11d48',
      '--timeline-bg': '#e8ebf0',
      '--clip-video': '#2563eb',
      '--clip-audio': '#059669',
      '--clip-text': '#7c3aed',
      '--clip-overlay': '#db2777',
      '--clip-sub': '#d97706',
      '--clip-vo': '#0284c7',
      '--glass': 'rgba(255, 255, 255, 0.84)',
      '--shadow': '0 12px 32px rgba(15, 23, 42, 0.1)',
    },
  },
  'dracula-cinema': {
    id: 'dracula-cinema',
    name: {
      pt: 'Dracula Cinema',
      en: 'Dracula Cinema',
      es: 'Dracula Cinema',
    },
    scheme: 'dark',
    swatch: ['#1e1f29', '#bd93f9', '#ff79c6'],
    vars: {
      '--bg': '#1e1f29',
      '--bg-elev': '#252736',
      '--panel': '#282a36',
      '--panel-2': '#343746',
      '--border': 'rgba(189, 147, 249, 0.2)',
      '--text': '#f8f8f2',
      '--text-muted': '#9aa2c4',
      '--accent': '#bd93f9',
      '--accent-2': '#ff79c6',
      '--gold': '#f1fa8c',
      '--danger': '#ff5555',
      '--ok': '#50fa7b',
      '--playhead': '#ff79c6',
      '--timeline-bg': '#171821',
      '--clip-video': '#6272a4',
      '--clip-audio': '#2eb872',
      '--clip-text': '#9d6ef5',
      '--clip-overlay': '#e05fa9',
      '--clip-sub': '#d4a72c',
      '--clip-vo': '#45b7d1',
      '--glass': 'rgba(37, 39, 54, 0.84)',
      '--shadow': '0 16px 38px rgba(10, 10, 18, 0.5)',
    },
  },
  'nordic-frost': {
    id: 'nordic-frost',
    name: {
      pt: 'Nordic Frost (Claro)',
      en: 'Nordic Frost (Light)',
      es: 'Nordic Frost (Claro)',
    },
    scheme: 'light',
    swatch: ['#eef3f7', '#2e6f95', '#3b9e8c'],
    vars: {
      '--bg': '#eef3f7',
      '--bg-elev': '#f8fbfd',
      '--panel': '#ffffff',
      '--panel-2': '#e3ecf3',
      '--border': 'rgba(46, 52, 64, 0.13)',
      '--text': '#1f2937',
      '--text-muted': '#5c6b7c',
      '--accent': '#2e6f95',
      '--accent-2': '#3b9e8c',
      '--gold': '#c98a1c',
      '--danger': '#c94a53',
      '--ok': '#2f8f6b',
      '--playhead': '#d94862',
      '--timeline-bg': '#dde6ee',
      '--clip-video': '#3b82a6',
      '--clip-audio': '#2f8f6b',
      '--clip-text': '#6c5ce7',
      '--clip-overlay': '#b85086',
      '--clip-sub': '#c98a1c',
      '--clip-vo': '#1e88a8',
      '--glass': 'rgba(248, 251, 253, 0.86)',
      '--shadow': '0 12px 28px rgba(31, 41, 55, 0.09)',
    },
  },
  'catppuccin-mocha': {
    id: 'catppuccin-mocha',
    name: {
      pt: 'Catppuccin Mocha',
      en: 'Catppuccin Mocha',
      es: 'Catppuccin Mocha',
    },
    scheme: 'dark',
    swatch: ['#1e1e2e', '#cba6f7', '#89b4fa'],
    vars: {
      '--bg': '#181825',
      '--bg-elev': '#1e1e2e',
      '--panel': '#242437',
      '--panel-2': '#313244',
      '--border': 'rgba(205, 214, 244, 0.14)',
      '--text': '#cdd6f4',
      '--text-muted': '#a6adc8',
      '--accent': '#cba6f7',
      '--accent-2': '#89b4fa',
      '--gold': '#f9e2af',
      '--danger': '#f38ba8',
      '--ok': '#a6e3a1',
      '--playhead': '#f38ba8',
      '--timeline-bg': '#11111b',
      '--clip-video': '#5e81ac',
      '--clip-audio': '#40a070',
      '--clip-text': '#9d7cd8',
      '--clip-overlay': '#d46b9d',
      '--clip-sub': '#d99f4c',
      '--clip-vo': '#4fb3c8',
      '--glass': 'rgba(30, 30, 46, 0.84)',
      '--shadow': '0 16px 40px rgba(8, 8, 16, 0.52)',
    },
  },
  'solar-paper': {
    id: 'solar-paper',
    name: {
      pt: 'Solar Paper (Claro)',
      en: 'Solar Paper (Light)',
      es: 'Solar Paper (Claro)',
    },
    scheme: 'light',
    swatch: ['#fdf6e3', '#cb4b16', '#2aa198'],
    vars: {
      '--bg': '#f6efe0',
      '--bg-elev': '#fdf6e3',
      '--panel': '#fffaf0',
      '--panel-2': '#ece3ce',
      '--border': 'rgba(101, 123, 131, 0.22)',
      '--text': '#2c3a40',
      '--text-muted': '#657b83',
      '--accent': '#cb4b16',
      '--accent-2': '#2aa198',
      '--gold': '#b58900',
      '--danger': '#dc322f',
      '--ok': '#6c8f1a',
      '--playhead': '#dc322f',
      '--timeline-bg': '#e7dec8',
      '--clip-video': '#268bd2',
      '--clip-audio': '#2aa198',
      '--clip-text': '#6c71c4',
      '--clip-overlay': '#d33682',
      '--clip-sub': '#b58900',
      '--clip-vo': '#cb4b16',
      '--glass': 'rgba(253, 246, 227, 0.88)',
      '--shadow': '0 12px 28px rgba(44, 58, 64, 0.1)',
    },
  },
};

export const THEME_LIST: ThemeDefinition[] = [
  THEMES['midnight-studio'],
  THEMES['obsidian-pro'],
  THEMES['emerald-gcp'],
  THEMES['imovie-clean'],
  THEMES['dracula-cinema'],
  THEMES['nordic-frost'],
  THEMES['catppuccin-mocha'],
  THEMES['solar-paper'],
];

export const ACCENT_SWATCHES: string[] = [
  '#6366f1',
  '#10b981',
  '#3b82f6',
  '#ec4899',
  '#f59e0b',
  '#ef4444',
  '#06b6d4',
  '#8b5cf6',
  '#cb4b16',
];

interface GcpNativeBars {
  setLightBars?: (light: boolean) => void;
}

export function resolveTheme(themeId: ThemeId): ThemeDefinition {
  if (themeId === 'system') {
    const prefersLight =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-color-scheme: light)').matches;
    return prefersLight ? THEMES['imovie-clean'] : THEMES['midnight-studio'];
  }
  return THEMES[themeId] ?? THEMES['midnight-studio'];
}

export function applyTheme(themeId: ThemeId, accentOverride?: string): ThemeDefinition {
  const theme = resolveTheme(themeId);
  if (typeof document !== 'undefined') {
    const root = document.documentElement;
    root.setAttribute('data-theme', theme.id);
    root.setAttribute('data-scheme', theme.scheme);

    const vars: ThemeVars = { ...theme.vars };
    if (accentOverride && /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(accentOverride.trim())) {
      vars['--accent'] = accentOverride.trim();
    }

    (Object.keys(vars) as Array<keyof ThemeVars>).forEach((key) => {
      root.style.setProperty(key, vars[key]);
    });
  }

  if (typeof window !== 'undefined') {
    const native = (window as unknown as { GcpNative?: GcpNativeBars }).GcpNative;
    try {
      native?.setLightBars?.(theme.scheme === 'light');
    } catch {
      // Ignore bridge errors on desktop/browser
    }
  }

  return theme;
}
