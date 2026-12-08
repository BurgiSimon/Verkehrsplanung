import { afterAll, describe, expect, it } from 'vitest';
import changelog from '../../CHANGELOG.md?raw';
import readme from '../../README.md?raw';
import indexHtml from '../../index.html?raw';
import manifest from '../../public/manifest.webmanifest?raw';
import { QUARTER_COLORS, SERVICES, TOWN_NAMES } from '../../src/core/constants';
import {
  ASPHALT_MAIN_YEAR, ASPHALT_YEAR, BAR_BG, CREAM, FOG, FOG_DARK, FOG_DARK_WINTER, FOG_WINTER, HOOK, MARCH, MARCH_LINE, PLANK, POLE, SHUTTER, SIGN_BLUE, SWISS_RED,
  WINDSCREEN,
} from '../../src/render/palette';
import { icon } from '../../src/render/sprites';
import { KEYS_DE, KEYS_EN, setLang, t } from '../../src/ui/i18n';
import { ICON } from '../../src/ui/icons';
import styles from '../../src/styles.css?raw';

// Kreiselglück borrows genre mechanics, never another game's name, look or texts.

/** Names of other traffic games, put together from pieces so this file does not spell them out. */
const OTHER_GAMES = new RegExp(['mini', '[\\s_-]*', '(?:motor', 'ways?|metro)'].join(''), 'i');
/** The studio that made them, from pieces too. */
const OTHER_STUDIOS = new RegExp(['dino', 'saur', '[\\s_-]*', 'polo'].join(''), 'i');
/** Swiss brands the game must not lean on, from pieces; in any case, as neither is an ordinary word. */
const BRANDS = new RegExp(['S', 'BB', '|', 'Post', 'auto'].join(''), 'i');
/**
 * The postal brand by its name, from pieces. Case matters: mid-sentence, with a small article,
 * the words may mean the village's own post office; the brand's name itself never appears.
 */
const POST_BRAND = new RegExp(['\\bD', 'ie\\s+P', 'ost\\b', '|', 'Schweizerische[n]?\\s+P', 'ost\\b', '|', 'P', 'ost', 'Finance'].join(''));
/** The national flag or its cross as a motif, from pieces. */
const FLAG = new RegExp([
  'schweizer', '[\\s-]*', '(?:kreuz|fahne|flagge)\\b', '|',
  'swiss', '[\\s-]+', '(?:flag|cross)', '|',
  'weiss(?:e[nrs]?)?', '[\\s-]+', 'kreuz\\b', '|',
  'white', '[\\s-]+', 'cross',
].join(''), 'i');
/** A cross, flag or banner on its own (the documents speak of crossings, never of a cross). */
const MOTIF = new RegExp(['\\b(?:Kreuz', '(?:e|es)?', '|Fahnen?', '|Flaggen?)\\b'].join(''));
const POST_YELLOW = '#ffcc00';
/** Every script of the game as text (Vite inlines them). */
const SOURCES = import.meta.glob<string>('../../src/**/*.ts', { query: '?raw', import: 'default', eager: true });
/** The one colour allowed near Post yellow: the 2.0 post colour that old saves are migrated from. */
const MIGRATION = "OLD_POST = '#e9b81f'";

const REAL_TOWNS = [
  'Zürich', 'Genf', 'Basel', 'Lausanne', 'Bern', 'Winterthur', 'Luzern', 'St. Gallen', 'Lugano', 'Biel', 'Thun', 'Köniz',
  'La Chaux-de-Fonds', 'Fribourg', 'Schaffhausen', 'Chur', 'Vernier', 'Neuchâtel', 'Uster', 'Sion', 'Lancy', 'Emmen', 'Yverdon',
  'Zug', 'Kriens', 'Rapperswil', 'Dübendorf', 'Montreux', 'Dietikon', 'Frauenfeld', 'Wetzikon', 'Baar', 'Riehen', 'Wädenswil',
  'Aarau', 'Allschwil', 'Renens', 'Bulle', 'Bellinzona', 'Olten',
];

function texts(): Record<string, string> {
  const all = (keys: string[]) => keys.map((k) => t(k)).join('\n');
  setLang('de');
  const de = all(KEYS_DE);
  setLang('en');
  const en = all(KEYS_EN);
  return { de, en, 'index.html': indexHtml, 'README.md': readme, 'CHANGELOG.md': changelog, 'manifest.webmanifest': manifest };
}

/** What the README, the changelog (as a whole and its 3.0.0 section) and the installed app's manifest tell players. */
function docs(): Record<string, string> {
  const m = JSON.parse(manifest) as Record<string, unknown>;
  const at = changelog.indexOf('## 3.0.0'), next = changelog.indexOf('\n## ', at + 1);
  return {
    'README.md': readme,
    'CHANGELOG.md': changelog,
    'CHANGELOG.md ## 3.0.0': at < 0 ? '' : changelog.slice(at, next < 0 ? undefined : next),
    ...Object.fromEntries(['name', 'short_name', 'description'].map((k) => [`manifest ${k}`, typeof m[k] === 'string' ? m[k] : ''])),
  };
}

type RGB = [number, number, number];

/** Linear RGB (0–1) of a #rrggbb colour. */
function linear(hex: string): RGB {
  const n = parseInt(hex.slice(1), 16);
  const lin = (c: number) => (c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  return [lin((n >> 16) & 255), lin((n >> 8) & 255), lin(n & 255)];
}

/** CIELAB (D65) of a #rrggbb colour, or of a colour given in linear RGB. */
function lab(c: string | RGB): RGB {
  const [r, g, b] = typeof c === 'string' ? linear(c) : c;
  const f = (v: number) => (v > 216 / 24389 ? Math.cbrt(v) : ((24389 / 27) * v + 16) / 116);
  const fx = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047);
  const fy = f(0.2126 * r + 0.7152 * g + 0.0722 * b);
  const fz = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

/** Colour difference ΔE*76. */
const deltaE = (a: string | RGB, b: string | RGB): number => {
  const p = lab(a), q = lab(b);
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
};

/** WCAG contrast ratio of two colours. */
function contrast(a: string, b: string): number {
  const lum = (hex: string) => { const [r, g, bl] = linear(hex); return 0.2126 * r + 0.7152 * g + 0.0722 * bl; };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Machado et al. (2009) simulation matrices at severity 1, for linear RGB. */
const CVD: Record<string, number[][]> = {
  deut: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.011820, 0.042940, 0.968881]],
  prot: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  trit: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.303900]],
};

/** A colour as seen with a colour vision deficiency (linear RGB, clamped to the gamut). */
function simulate(hex: string, m: number[][]): RGB {
  const c = linear(hex);
  return m.map((row) => Math.max(0, Math.min(1, row[0] * c[0] + row[1] * c[1] + row[2] * c[2]))) as RGB;
}

/** Smallest ΔE between any two of the colours. */
function minPair(cols: (string | RGB)[]): number {
  let min = Infinity;
  for (let i = 0; i < cols.length; i++) for (let j = i + 1; j < cols.length; j++) min = Math.min(min, deltaE(cols[i], cols[j]));
  return min;
}

describe('Kreiselglück keeps its own identity', () => {
  afterAll(() => setLang('de'));

  it('names no other traffic game and no Swiss transport brand', () => {
    expect(OTHER_GAMES.test(['Mini', ' Motor', 'ways'].join(''))).toBe(true);
    expect(OTHER_GAMES.test(['mini', 'metro'].join(''))).toBe(true);
    for (const [where, text] of Object.entries(texts())) {
      expect(text.match(OTHER_GAMES), where).toBeNull();
      expect(text.match(OTHER_STUDIOS), where).toBeNull();
      expect(text.match(BRANDS), where).toBeNull();
      expect(text.match(FLAG), where).toBeNull();
    }
  });

  it('the README, the changelog and the manifest name no other game, studio, brand or flag motif', () => {
    // the patterns find what they look for and leave the village's own words alone
    expect(OTHER_STUDIOS.test(['Dinosaur', ' Polo', ' Club'].join(''))).toBe(true);
    for (const s of [['S', 'BB'], ['s', 'bb'], ['Post', 'Auto'], ['Post', 'auto'], ['POST', 'AUTO']]) expect(BRANDS.test(s.join('')), s.join('')).toBe(true);
    for (const s of [['Die', ' Post'], ['Schweizerische', ' Post'], ['Post', 'Finance']]) expect(POST_BRAND.test(s.join('')), s.join('')).toBe(true);
    expect(POST_BRAND.test('Stufe 4 Ampeln, Linien und Post. Poststellen sind rosa, und auf der Post wartet man.')).toBe(false);
    for (const s of [['Schweizer', 'kreuz'], ['Schweizer', ' Fahne'], ['Swiss', ' flag'], ['weisses', ' Kreuz'], ['white', ' cross']]) {
      expect(FLAG.test(s.join('')), s.join('')).toBe(true);
    }
    expect(FLAG.test('Ein Schweizer Dorf: Kreuzungen, die Gleise kreuzen.')).toBe(false);
    expect(MOTIF.test(['eine Münze ohne ', 'Kreuz'].join(''))).toBe(true);
    expect(MOTIF.test('An Kreuzungen kreuzen sich die Wege.')).toBe(false);

    const d = docs();
    expect(d['CHANGELOG.md ## 3.0.0']).toMatch(/^## 3\.0\.0\n/);
    expect(d['CHANGELOG.md ## 3.0.0']).not.toContain('## 2.0.0');
    for (const k of ['name', 'short_name', 'description']) expect(d[`manifest ${k}`], k).not.toBe('');
    for (const [where, text] of Object.entries(d)) {
      for (const re of [OTHER_GAMES, OTHER_STUDIOS, BRANDS, POST_BRAND, FLAG, MOTIF]) expect(text.match(re), where).toBeNull();
    }
  });

  it('towns are made up', () => {
    for (const town of TOWN_NAMES) expect(REAL_TOWNS).not.toContain(town);
  });

  it('no brand colour comes close to Post yellow', () => {
    // the 2.0 post office colour was too close
    expect(deltaE('#e9b81f', POST_YELLOW)).toBeLessThan(30);
    for (const [k, s] of Object.entries(SERVICES)) expect(deltaE(s.color, POST_YELLOW), k).toBeGreaterThanOrEqual(30);
  });

  it('no colour anywhere in the code, styles or page comes close to Post yellow', () => {
    const files: Record<string, string> = { ...SOURCES, 'src/styles.css': styles, 'index.html': indexHtml };
    expect(Object.keys(SOURCES).length).toBeGreaterThan(10);
    const near: string[] = [];
    let seen = 0;
    for (const [file, text] of Object.entries(files)) {
      for (const m of text.replace(MIGRATION, '').matchAll(/#(?:[0-9a-f]{6}|[0-9a-f]{3})\b/gi)) {
        seen++;
        const hex = m[0].length === 4 ? '#' + [...m[0].slice(1)].map((c) => c + c).join('') : m[0];
        if (deltaE(hex.toLowerCase(), POST_YELLOW) < 30) near.push(`${file}: ${m[0]}`);
      }
    }
    expect(seen).toBeGreaterThan(200);
    expect(near).toEqual([]);
  });

  it('the coin is a plain coin, not a Swiss flag', () => {
    expect(ICON.coin.toLowerCase()).not.toContain('#d52b1e');
    // the 2.0 coin was a red disc with two white bars crossing
    expect(ICON.coin).not.toMatch(/<rect/);
    expect(ICON.coin).not.toMatch(/fill="#fff"/);
  });

  it('the post office pictogram is not Post yellow either', () => {
    const used: string[] = [];
    const ctx = new Proxy({}, {
      get: () => () => {},
      set: (_, p, v) => { if (p === 'fillStyle' || p === 'strokeStyle') used.push(v); return true; },
    }) as CanvasRenderingContext2D;
    icon(ctx, 'post', 0, 0, 7);
    expect(used.length).toBeGreaterThan(0);
    // the 2.0 envelope was yellow
    expect(deltaE('#f0bf2a', POST_YELLOW)).toBeLessThan(30);
    for (const c of used) expect(deltaE(c, POST_YELLOW), c).toBeGreaterThanOrEqual(30);
  });

  describe('the quarter palette', () => {
    it('is pinned', () => {
      expect([...QUARTER_COLORS]).toEqual(['#f39a3b', '#9fe3ff', '#e78ad8', '#c3d96a', '#a98bff', '#33c7b5']);
    });

    it('stands out on the year asphalt', () => {
      const local = Math.min(...QUARTER_COLORS.map((c) => contrast(c, ASPHALT_YEAR)));
      const main = Math.min(...QUARTER_COLORS.map((c) => contrast(c, ASPHALT_MAIN_YEAR)));
      expect(local).toBeGreaterThanOrEqual(3.5);
      expect(main).toBeGreaterThanOrEqual(4.5);
      expect(local).toBeCloseTo(3.55, 2);
      expect(main).toBeCloseTo(4.53, 2);
    });

    it('keeps the quarters apart, also with colour vision deficiencies', () => {
      const cols = [...QUARTER_COLORS];
      expect(minPair(cols)).toBeGreaterThanOrEqual(25);
      expect(minPair(cols)).toBeCloseTo(31.0, 1);
      const seen = Object.fromEntries(Object.entries(CVD).map(([k, m]) => [k, minPair(cols.map((c) => simulate(c, m)))]));
      for (const [k, v] of Object.entries(seen)) expect(v, k).toBeGreaterThanOrEqual(12);
      expect(seen.deut).toBeCloseTo(13.8, 1);
      expect(seen.prot).toBeCloseTo(16.6, 1);
      expect(seen.trit).toBeCloseTo(17.5, 1);
    });

    it('stays clear of Swiss red, sign blue and Post yellow', () => {
      for (const c of QUARTER_COLORS) {
        expect(deltaE(c, SWISS_RED), c).toBeGreaterThanOrEqual(35);
        expect(deltaE(c, SIGN_BLUE), c).toBeGreaterThanOrEqual(35);
        expect(deltaE(c, POST_YELLOW), c).toBeGreaterThanOrEqual(30);
      }
    });

    it('the other year colours are not Post yellow either', () => {
      for (const c of [ASPHALT_YEAR, ASPHALT_MAIN_YEAR, CREAM, PLANK, HOOK, SHUTTER, BAR_BG, POLE, FOG, FOG_WINTER, FOG_DARK, FOG_DARK_WINTER, MARCH, MARCH_LINE, WINDSCREEN]) {
        expect(deltaE(c, POST_YELLOW), c).toBeGreaterThanOrEqual(30);
      }
    });
  });
});
