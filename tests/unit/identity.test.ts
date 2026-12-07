import { afterAll, describe, expect, it } from 'vitest';
import changelog from '../../CHANGELOG.md?raw';
import readme from '../../README.md?raw';
import indexHtml from '../../index.html?raw';
import manifest from '../../public/manifest.webmanifest?raw';
import { SERVICES, TOWN_NAMES } from '../../src/core/constants';
import { icon } from '../../src/render/sprites';
import { KEYS_DE, KEYS_EN, setLang, t } from '../../src/ui/i18n';

// Kreiselglück borrows genre mechanics, never another game's name, look or texts.

/** Names of other traffic games, put together from pieces so this file does not spell them out. */
const OTHER_GAMES = new RegExp(['mini', '[\\s_-]*', '(?:motor', 'ways?|metro)'].join(''), 'i');
/** Swiss brands the game must not lean on. */
const BRANDS = /SBB|PostAuto|Postauto/;
const POST_YELLOW = '#ffcc00';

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

/** CIELAB (D65) of a #rrggbb colour. */
function lab(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  const lin = (c: number) => (c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  const r = lin((n >> 16) & 255), g = lin((n >> 8) & 255), b = lin(n & 255);
  const f = (v: number) => (v > 216 / 24389 ? Math.cbrt(v) : ((24389 / 27) * v + 16) / 116);
  const fx = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047);
  const fy = f(0.2126 * r + 0.7152 * g + 0.0722 * b);
  const fz = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

/** Colour difference ΔE*76. */
const deltaE = (a: string, b: string): number => {
  const p = lab(a), q = lab(b);
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
};

describe('Kreiselglück keeps its own identity', () => {
  afterAll(() => setLang('de'));

  it('names no other traffic game and no Swiss transport brand', () => {
    expect(OTHER_GAMES.test(['Mini', ' Motor', 'ways'].join(''))).toBe(true);
    expect(OTHER_GAMES.test(['mini', 'metro'].join(''))).toBe(true);
    for (const [where, text] of Object.entries(texts())) {
      expect(text.match(OTHER_GAMES), where).toBeNull();
      expect(text.match(BRANDS), where).toBeNull();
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
});
