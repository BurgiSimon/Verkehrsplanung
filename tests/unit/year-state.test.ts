import { describe, expect, it } from 'vitest';
import { INV_KEYS, QUARTER_COLORS, START_MONEY, TER, YEAR, type MapType } from '../../src/core/constants';
import { createGame } from '../../src/core/game';
import { createYearState, dayStart, emptyChronDay, yhash } from '../../src/core/year';
import { give, grow } from './helpers';

const MAPS: MapType[] = ['river', 'lake', 'alps'];
const year = (mapType: MapType = 'river', seed = 4711) => createGame({ mode: 'year', seed, mapType, size: 'S', portrait: false });

describe('year state', () => {
  it('starts with no pieces, no quarters and the first day of the chronicle', () => {
    const yr = createYearState(true);
    expect(yr.hard).toBe(true);
    expect(Object.keys(yr.inv)).toEqual([...INV_KEYS]);
    expect(Object.values(yr.inv).every((n) => n === 0)).toBe(true);
    expect([yr.quarters, yr.vote, yr.votes, yr.offered, yr.needCross, yr.stake, yr.rests, yr.lost, yr.chron])
      .toEqual([[], null, 0, [], '', null, 0, 0, []]);
    expect([yr.ended, yr.early, yr.cont]).toEqual([false, false, false]);
    expect(yr.today).toEqual(emptyChronDay(1));
    expect(yr.hT).toBe(YEAR.house.every);
  });

  it('createGame founds the start quarter of a Dorfjahr on the classic start village', () => {
    for (const mapType of MAPS) {
      const g = year(mapType), S = g.s, yr = S.yr!;
      expect([S.mode, S.sandbox, S.money, S.earned, S.tutorial, yr.hard]).toEqual(['year', false, 0, 0, 0, false]);
      expect(g.year).toBe(true);
      const bk = S.b.find((b) => b.t === 'bakery')!;
      expect([bk.q, bk.slots, bk.born, bk.acc, bk.pins]).toEqual([0, YEAR.slots.base, S.time, YEAR.pin.firstAcc, 0]);
      expect(g.houses().length).toBe(3);
      for (const h of g.houses()) expect([h.q, h.c]).toEqual([0, QUARTER_COLORS[0]]);
      expect(yr.quarters).toEqual([{ k: 0, ax: bk.x, ay: bk.y, born: 1 }]);
      // the fog leaves the start village free (year-calendar tests the bounds in detail)
      for (const b of S.b) expect(g.inBounds(g.I(b.x, b.y))).toBe(true);
      expect(yr.bounds).not.toEqual([0, 0, S.cols - 1, S.rows - 1]);
      // the same map, buildings and starter street as the classic game
      const c = createGame({ seed: 4711, mapType, size: 'S', sandbox: false, portrait: false }).s;
      expect(S.b.map((b) => [b.t, b.x, b.y, b.pop, b.cars])).toEqual(c.b.map((b) => [b.t, b.x, b.y, b.pop, b.cars]));
      expect(Array.from(S.road)).toEqual(Array.from(c.road));
      expect(S.freeRoads).toEqual(c.freeRoads);
    }
    expect(createGame({ mode: 'year', hard: true, seed: 5, mapType: 'lake', size: 'M', portrait: false }).s.yr!.hard).toBe(true);
  });

  it('createGame without a mode is the classic game or the sandbox', () => {
    const c = createGame({ seed: 4711, mapType: 'river', size: 'S', sandbox: false, portrait: false });
    expect([c.s.mode, c.s.sandbox, c.s.yr, c.s.money, c.year]).toEqual(['cozy', false, null, START_MONEY, false]);
    expect(c.s.b.every((b) => b.q === -1 && b.slots === 0)).toBe(true);
    const sb = createGame({ seed: 4711, mapType: 'river', size: 'S', sandbox: true, portrait: false });
    expect([sb.s.mode, sb.s.sandbox, sb.s.yr]).toEqual(['sandbox', true, null]);
    expect(createGame({ mode: 'sandbox', seed: 4711, mapType: 'river', size: 'S', portrait: false }).s.sandbox).toBe(true);
  });

  it('earns nothing in the Dorfjahr', () => {
    const g = year();
    g.earn(25);
    expect([g.s.money, g.s.earned]).toEqual([0, 0]);
    const c = createGame({ seed: 4711, mapType: 'river', size: 'S', sandbox: false, portrait: false });
    c.earn(25);
    expect([c.s.money, c.s.earned]).toEqual([START_MONEY + 25, 25]);
  });

  it('a Dorfjahr played for a while has hearts and deliveries but no income', () => {
    const g = year('river', 11);
    // the helper's roads come from the Werkhof, so the village never needs money
    give(g, { road: 400, bridge: 40 });
    let rich = false;
    grow(g, 400, () => { rich ||= g.s.money !== 0 || g.s.earned !== 0; });
    expect(g.s.trips).toBeGreaterThan(0);
    expect(g.s.stats.deliveries).toBeGreaterThan(0);
    expect([g.s.money, g.s.earned, rich]).toEqual([0, 0, false]);
  });

  it('dayStart matches the day count of the game', () => {
    expect([dayStart(1), dayStart(2), dayStart(13)]).toEqual([-40, 120, 1880]);
    const g = year();
    for (const t of [0, 10, 119.9, 120, 455.5, 1000, 1879.99, 1880, 4321]) {
      g.s.time = t;
      const d = g.dayN();
      expect(dayStart(d)).toBeLessThanOrEqual(t);
      expect(t).toBeLessThan(dayStart(d + 1));
    }
  });

  it('yhash is a stable value of the village', () => {
    const a = year('river', 4711), b = year('lake', 4711), c = year('river', 4712);
    expect(yhash(a, 3, 21)).toBe(yhash(b, 3, 21));
    expect(yhash(a, 3, 21)).not.toBe(yhash(c, 3, 21));
    expect(yhash(a, 3, 21)).not.toBe(yhash(a, 3, 22));
    for (let k = 0; k < 50; k++) {
      expect(yhash(a, k, 7)).toBeGreaterThanOrEqual(0);
      expect(yhash(a, k, 7)).toBeLessThan(1);
    }
  });

  it('numbers the parts of the land that water and rock separate', () => {
    for (const mapType of MAPS) {
      const g = year(mapType), S = g.s, parts = new Set<number>();
      for (let i = 0; i < S.ter.length; i++) {
        const dry = S.ter[i] !== TER.WATER && S.ter[i] !== TER.ROCK;
        expect(g.land[i] >= 0).toBe(dry);
        if (dry) parts.add(g.land[i]);
        for (let d = 0; d < 4; d++) {
          const j = g.nb(i, d);
          if (dry && j >= 0 && g.land[j] >= 0) expect(g.land[j]).toBe(g.land[i]);
        }
      }
      // and each number is one connected piece, so land across the water has another one
      for (const p of parts) {
        const first = g.land.indexOf(p), seen = new Set([first]), todo = [first];
        while (todo.length) {
          const u = todo.pop()!;
          for (let d = 0; d < 4; d++) {
            const v = g.nb(u, d);
            if (v >= 0 && g.land[v] === p && !seen.has(v)) { seen.add(v); todo.push(v); }
          }
        }
        expect(seen.size, `${mapType}: part ${p}`).toBe(g.land.filter((q) => q === p).length);
      }
      if (mapType === 'river') expect(parts.size).toBeGreaterThan(1);
    }
  });
});
