import { detectLang, type Lang } from './ui/i18n';

export interface Settings {
  lang: Lang;
  music: number;
  sfx: number;
  muted: boolean;
  reducedMotion: boolean;
  grid: boolean;
}

const KEY = 'kreiselglueck:settings';

export function loadSettings(): Settings {
  const prefersReduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const base: Settings = { lang: detectLang(), music: 0.6, sfx: 0.8, muted: false, reducedMotion: prefersReduced, grid: false };
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (raw && typeof raw === 'object') {
      if (raw.lang === 'de' || raw.lang === 'en') base.lang = raw.lang;
      if (typeof raw.music === 'number') base.music = Math.max(0, Math.min(1, raw.music));
      if (typeof raw.sfx === 'number') base.sfx = Math.max(0, Math.min(1, raw.sfx));
      if (typeof raw.muted === 'boolean') base.muted = raw.muted;
      if (typeof raw.reducedMotion === 'boolean') base.reducedMotion = raw.reducedMotion;
      if (typeof raw.grid === 'boolean') base.grid = raw.grid;
    }
  } catch { /* storage unavailable: defaults */ }
  return base;
}

export function saveSettings(s: Settings): void {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* ignore */ }
}
