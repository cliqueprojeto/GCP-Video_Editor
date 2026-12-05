import { useCallback, useSyncExternalStore } from 'react';
import type { Lang } from '../types/editor';
import { pt, type TranslationDict, type TranslationKey } from './pt';
import { en } from './en';
import { es } from './es';

export type { TranslationKey, TranslationDict };
export { pt, en, es };

export const DICTS: Record<Lang, TranslationDict> = {
  pt,
  en,
  es,
};

export function detectSystemLang(): Lang {
  if (typeof navigator === 'undefined') return 'pt';
  const candidates: string[] = [];
  if (Array.isArray(navigator.languages)) {
    candidates.push(...navigator.languages);
  }
  if (navigator.language) {
    candidates.push(navigator.language);
  }
  for (const raw of candidates) {
    const lc = raw.toLowerCase();
    if (lc.startsWith('pt')) return 'pt';
    if (lc.startsWith('es')) return 'es';
    if (lc.startsWith('en')) return 'en';
  }
  return 'en';
}

let currentLang: Lang = detectSystemLang();
const listeners = new Set<() => void>();

export function getCurrentLang(): Lang {
  return currentLang;
}

export function setCurrentLang(lang: Lang): void {
  if (currentLang === lang) return;
  currentLang = lang;
  if (typeof document !== 'undefined') {
    document.documentElement.lang = lang === 'pt' ? 'pt-BR' : lang;
  }
  listeners.forEach((fn) => fn());
}

export function subscribeLang(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function t(
  lang: Lang,
  key: string,
  vars?: Record<string, string | number>,
): string {
  const dict = DICTS[lang] ?? pt;
  const fallback = pt as Record<string, string>;
  let text = (dict as Record<string, string>)[key] ?? fallback[key] ?? key;
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      text = text.replace(new RegExp(`\\{${k}\\}`, 'g'), String(v));
    }
  }
  return text;
}

export function useLang(): [Lang, (lang: Lang) => void] {
  const lang = useSyncExternalStore(subscribeLang, getCurrentLang, getCurrentLang);
  return [lang, setCurrentLang];
}

export function useT(): {
  t: (key: string, vars?: Record<string, string | number>) => string;
  lang: Lang;
  setLang: (lang: Lang) => void;
} {
  const [lang, setLang] = useLang();
  const translate = useCallback(
    (key: string, vars?: Record<string, string | number>) => t(lang, key, vars),
    [lang],
  );
  return { t: translate, lang, setLang };
}
