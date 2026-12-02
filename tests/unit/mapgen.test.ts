import { describe, expect, it } from 'vitest';
import { MAP_SIZES, TER, type MapSize, type MapType } from '../../src/core/constants';
import { generateMap } from '../../src/core/mapgen';
import { createGame } from '../../src/core/game';

const TYPES: MapType[] = ['river', 'lake', 'alps'];
const SIZES: MapSize[] = ['S', 'M', 'L'];

describe('map generator', () => {
  it('is deterministic for a seed', () => {
    const a = generateMap(42, 'river', 'S', false), b = generateMap(42, 'river', 'S', false);
    expect(Array.from(a.ter)).toEqual(Array.from(b.ter));
    expect(a.start).toEqual(b.start);
  });

  for (const type of TYPES) for (const size of SIZES) {
    it(`${type}/${size}: open start, water, entrance on the border`, () => {
      for (const seed of [1, 7, 99, 1234, 98765]) {
        const m = generateMap(seed, type, size, false);
        expect([m.cols, m.rows]).toEqual(MAP_SIZES[size]);
        const [sx, sy] = m.start;
        expect(m.ter[sy * m.cols + sx]).toBe(TER.GRASS);
        expect(m.ter.some((t) => t === TER.WATER)).toBe(true);
        expect(m.gate).not.toBeNull();
        const [gx, gy] = m.gate!;
        expect(gx === 0 || gy === 0 || gx === m.cols - 1 || gy === m.rows - 1).toBe(true);
      }
    });
  }

  it('transposes for portrait screens', () => {
    const l = generateMap(5, 'lake', 'M', false), p = generateMap(5, 'lake', 'M', true);
    expect([p.cols, p.rows]).toEqual([l.rows, l.cols]);
    expect(p.ter[3 * p.cols + 7]).toBe(l.ter[7 * l.cols + 3]);
    expect(p.start).toEqual([l.start[1], l.start[0]]);
  });

  it('a new game has a bakery on a main street, three families and an entrance', () => {
    for (const mapType of TYPES) {
      const g = createGame({ seed: 77, mapType, size: 'S', sandbox: false, portrait: false });
      expect(g.s.b.filter((b) => b.t === 'bakery')).toHaveLength(1);
      expect(g.houses()).toHaveLength(3);
      expect(g.gate()).toBeDefined();
      expect(g.s.road.reduce((a, b) => a + b, 0)).toBeGreaterThanOrEqual(4);
      expect(g.s.b.find((b) => b.t === 'bakery')!.door).toBeGreaterThanOrEqual(0);
    }
  });
});
