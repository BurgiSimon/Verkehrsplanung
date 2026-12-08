import { detectLang, type Lang } from './ui/i18n';

export interface Settings {
  lang: Lang;
  music: number;
  sfx: number;
  muted: boolean;
  reducedMotion: boolean;
  grid: boolean;
  /** Nights run three times faster (all modes). */
  nightFast: boolean;
}

const KEY = 'kreiselglueck:settings';

/** Copies the valid fields of `raw` onto `base`. */
export function applySettings(base: Settings, raw: unknown): Settings {
  if (!raw || typeof raw !== 'object') return base;
  const r = raw as Record<string, unknown>;
  if (r.lang === 'de' || r.lang === 'en') base.lang = r.lang;
  if (typeof r.music === 'number' && Number.isFinite(r.music)) base.music = Math.max(0, Math.min(1, r.music));
  if (typeof r.sfx === 'number' && Number.isFinite(r.sfx)) base.sfx = Math.max(0, Math.min(1, r.sfx));
  if (typeof r.muted === 'boolean') base.muted = r.muted;
  if (typeof r.reducedMotion === 'boolean') base.reducedMotion = r.reducedMotion;
  if (typeof r.grid === 'boolean') base.grid = r.grid;
  if (typeof r.nightFast === 'boolean') base.nightFast = r.nightFast;
  return base;
}

/**
 * Defaults, then the stored settings, then the settings inside a host snapshot
 * (embeds without storage keep them there).
 */
export function loadSettings(hostData?: unknown): Settings {
  const prefersReduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const base: Settings = { lang: detectLang(), music: 0.6, sfx: 0.8, muted: false, reducedMotion: prefersReduced, grid: false, nightFast: true };
  try {
    applySettings(base, JSON.parse(localStorage.getItem(KEY) || 'null'));
  } catch { /* storage unavailable: defaults */ }
  if (hostData && typeof hostData === 'object') applySettings(base, (hostData as { settings?: unknown }).settings);
  return base;
}

/** False when the browser could not store them. */
export function saveSettings(s: Settings): boolean {
  try { localStorage.setItem(KEY, JSON.stringify(s)); return true; } catch { return false; }
}
