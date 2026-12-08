import { QUARTER_COLORS, QUARTER_SHAPES } from '../core/constants';

export interface SeasonPalette {
  g: [string, string];
  edge: string;
  tuft: string;
  acc: string[];
  leaf: string[];
  water: string;
  shore: string;
  rock: string;
  /** Park lawn and the gravel of its paths. */
  park: string;
  path: string;
  /** Track ballast. */
  ballast: string;
}

/** Spring, summer, autumn, winter. */
export const PAL: SeasonPalette[] = [
  { g: ['#97cf6f', '#8fc969'], edge: '#74ad55', tuft: 'rgba(52,110,40,.35)', acc: ['#f7b5cb', '#fff3a1', '#ffffff'], leaf: ['#82c65c', '#6fb64f'], water: '#4aa5de', shore: '#a5d9f2', rock: '#a7b39a', park: '#86c766', path: '#e8d9b0', ballast: '#b6ad9e' },
  { g: ['#7dbd58', '#77b853'], edge: '#5f9d43', tuft: 'rgba(40,95,30,.35)', acc: ['#fff1b0', '#ffffff'], leaf: ['#3f9542', '#4fa34b', '#5aa84a'], water: '#3d9ad8', shore: '#9ad1ef', rock: '#98a68c', park: '#6db24f', path: '#e6d5a8', ballast: '#b3aa9a' },
  { g: ['#b7bb62', '#b0b55d'], edge: '#949b4d', tuft: 'rgba(110,90,30,.35)', acc: ['#d98b3a', '#c25a2c'], leaf: ['#e68a2e', '#d4552f', '#c99a3a'], water: '#3f90c8', shore: '#a0cde8', rock: '#a3a38f', park: '#a7b25a', path: '#e3cfa0', ballast: '#b0a796' },
  { g: ['#eef3f7', '#e9f0f4'], edge: '#cfdbe4', tuft: 'rgba(150,170,185,.45)', acc: ['#ffffff'], leaf: ['#9a7a5c'], water: '#9dcbe3', shore: '#dff1fa', rock: '#dfe6eb', park: '#e4ece6', path: '#f3f1ea', ballast: '#d5d8dc' },
];

export const ASPHALT = '#5a616c';
export const ASPHALT_MAIN = '#474d57';
export const SWISS_RED = '#d52b1e';
export const SIGN_BLUE = '#2f6fb5';

// ---------------------------------------------------------------- Dorfjahr (year mode)

/** Quarter colour and emblem, by quarter index. */
export const QUARTER = QUARTER_COLORS.map((c, k) => ({ c, shape: QUARTER_SHAPES[k] }));
/** Darker asphalt of the year village, so the quarter colours stand out on it. */
export const ASPHALT_YEAR = '#40464f';
export const ASPHALT_MAIN_YEAR = '#31363e';
/** Paper of the order slips, gables and outlines. */
export const CREAM = '#fff6df';
/** Wood of the slip board and its hooks. */
export const PLANK = '#8a5a3c';
export const HOOK = '#5b3b26';
/** Shutter of a destination on its Ruhetag. */
export const SHUTTER = '#9b7b5a';
/** Background of the Geduld bar. */
export const BAR_BG = '#e9e1cf';
/** Light-wood poles of the Baugespann. */
export const POLE = '#c8a46a';
/** Nebelmeer outside the playable area, and its winter tone: a cool mist a little darker than the snow, so the bounds stay clear. */
export const FOG = '#eef2f4';
export const FOG_WINTER = '#c9d3dc';
/** The same fog in the dark colour scheme, so it does not glare around the dark panels. */
export const FOG_DARK = '#2a2f33';
export const FOG_DARK_WINTER = '#343c44';

/** Nebelmeer colour for a season (3: winter) and colour scheme. */
export function fogColor(se: number, dark: boolean): string {
  return dark ? (se === 3 ? FOG_DARK_WINTER : FOG_DARK) : se === 3 ? FOG_WINTER : FOG;
}
/** Marchsteine (boundary stones) and their outline. */
export const MARCH = '#d9d4c7';
export const MARCH_LINE = '#8f8a7d';
export const WINDSCREEN = '#2d3a4a';

/** Mixes two #rrggbb colours (t = 0: a, 1: b). */
export function mix(a: string, b: string, t: number): string {
  const x = parseInt(a.slice(1), 16), y = parseInt(b.slice(1), 16);
  const c = (s: number) => Math.round(((x >> s) & 255) + (((y >> s) & 255) - ((x >> s) & 255)) * t);
  return `rgb(${c(16)},${c(8)},${c(0)})`;
}

/** A #rrggbb colour at opacity a. */
export function rgba(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
}

export function shade(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  const r = n >> 16, g = (n >> 8) & 255, b = n & 255, t = a < 0 ? 0 : 255, p = Math.abs(a);
  return `rgb(${Math.round(r + (t - r) * p)},${Math.round(g + (t - g) * p)},${Math.round(b + (t - b) * p)})`;
}
