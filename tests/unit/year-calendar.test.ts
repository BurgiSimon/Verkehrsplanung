import { describe, expect, it } from 'vitest';
import { HOUR, MAX_HOUSES, ROAD, SEASON_DAYS, TER, YEAR, type MapSize, type MapType } from '../../src/core/constants';
import { Game, createGame } from '../../src/core/game';
import { deserialize, serialize } from '../../src/core/save';
import type { Building, GameEvent } from '../../src/core/types';
import { dayOf, dayStart, endYear, levelAt, placeStake, ruhetag, stakeAt, voteAt, yearStars } from '../../src/core/year';
import { autoYear, give, yearGame } from './helpers';

type Box = [number, number, number, number];
interface Timed { t: number; e: GameEvent }

/** A year played to its end by the hurried player (patience off), with what happened when. */
interface YearRun {
  g: Game;
  ev: Timed[];
  /** Bounds of the new game. */
  first: Box;
  /** Bounds at the start of the second a level came in, and right after it, by level. */
  before: Map<number, Box>;
  after: Map<number, Box>;
  /** Every bounds the year had. */
  boxes: Box[];
  ms: number;
}

const RUNS: [number, MapType][] = [[4711, 'river'], [4711, 'lake'], [4711, 'alps'], [17, 'river'], [17, 'lake'], [17, 'alps']];
const played = new Map<string, YearRun>();

/** Every event of the game from now on, with its sim time. */
function timed(g: Game): Timed[] {
  const out: Timed[] = [];
  g.on((e) => out.push({ t: g.s.time, e }));
  return out;
}

/** One sim second; the hurried player builds after it if `auto`. */
function second(g: Game, auto = true): void {
  for (let k = 0; k < 30; k++) g.tick(1 / 30);
  if (auto) autoYear(g);
  g.flush();
}

/** Plays until sim time t (or until time stands still at the end of the year). */
function playTo(g: Game, t: number, auto = true): void {
  while (g.s.time < t) {
    const before = g.s.time;
    second(g, auto);
    if (g.s.time === before) return;
  }
}

/** The whole first year of a village, played once and shared by the tests. */
function playYear(seed: number, mapType: MapType, size: MapSize = 'S'): YearRun {
  const key = `${seed}|${mapType}|${size}`, done = played.get(key);
  if (done) return done;
  const t0 = performance.now(), g = yearGame(seed, mapType, size), S = g.s, yr = S.yr!, ev = timed(g);
  const box = (): Box => [...yr.bounds];
  const run: YearRun = { g, ev, first: box(), before: new Map(), after: new Map(), boxes: [box()], ms: 0 };
  let start = box();
  g.on((e) => {
    if (e.type === 'level') { run.before.set(e.level, start); run.after.set(e.level, box()); }
    if (e.type === 'bounds') run.boxes.push(box());
  });
  while (!yr.ended) {
    start = box();
    second(g);
  }
  run.ms = performance.now() - t0;
  played.set(key, run);
  return run;
}

/** A copy of the game through a save. */
const reload = (g: Game): Game => new Game(deserialize(JSON.parse(JSON.stringify(serialize(g.s)))));
const cheb = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
const places = (g: Game): Building[] => g.s.b.filter((b) => b.t !== 'house' && b.t !== 'gate');
const of = <K extends GameEvent['type']>(ev: Timed[], type: K) => ev.filter((x): x is { t: number; e: Extract<GameEvent, { type: K }> } => x.e.type === type);
const inBox = ([x0, y0, x1, y1]: Box, x: number, y: number) => x >= x0 && x <= x1 && y >= y0 && y <= y1;
const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, k) => a + k);

describe('year calendar: times', () => {
  it('puts the poles up at 20:00 the evening before and opens the place between 09:00 and 14:00', () => {
    const g = yearGame(4711);
    expect(Math.abs(stakeAt(2) - 93.33)).toBeLessThanOrEqual(0.01);
    expect(stakeAt(2) - g.s.time).toBeCloseTo(83.33, 1);
    const hours = new Set<number>();
    for (let L = 2; L <= 30; L++) {
      const t = levelAt(g, L);
      expect(t).toBeGreaterThanOrEqual(dayStart(L) + 9 * HOUR);
      expect(t).toBeLessThanOrEqual(dayStart(L) + 14 * HOUR);
      expect(stakeAt(L)).toBeCloseTo(dayStart(L) - 4 * HOUR, 9);
      expect(voteAt(L)).toBeCloseTo(dayStart(L) + 6 * HOUR, 9);
      hours.add(Math.floor((t - dayStart(L)) / HOUR));
    }
    // the hour differs from day to day
    expect(hours.size).toBeGreaterThan(2);
    expect([dayOf(dayStart(5)), dayOf(dayStart(5) - 0.01), dayOf(10)]).toEqual([5, 4, 1]);
  });
});

describe('year calendar: a whole year', () => {
  it('has twelve levels, five quarters and twelve places, all inside the bounds, in under 20 s', () => {
    for (const [seed, map] of RUNS) {
      const { g, ms } = playYear(seed, map), S = g.s, yr = S.yr!, tag = `${map} ${seed}`;
      expect(S.level, tag).toBe(12);
      expect(yr.quarters.map((q) => [q.k, q.born]), tag).toEqual([[0, 1], [1, 2], [2, 4], [3, 6], [4, 8]]);
      const ps = places(g);
      expect(ps.length, tag).toBe(12);
      for (const D of ps) expect(D.q >= 0 && g.inBounds(g.I(D.x, D.y)), tag).toBe(true);
      // a quarter's first place stands on its anchor
      for (const q of yr.quarters) expect(ps.some((D) => D.q === q.k && D.x === q.ax && D.y === q.ay), tag).toBe(true);
      expect(g.houses().length, tag).toBeLessThanOrEqual(MAX_HOUSES.S);
      expect(ms, tag).toBeLessThan(20000);
    }
    // six years of up to 20 s each; the first test to play them pays for all, so it needs more than the default
  }, 120_000);

  it('builds every home where its quarter has a place on the same land, and keeps the anchors apart', () => {
    for (const [seed, map] of RUNS) {
      const { g } = playYear(seed, map), S = g.s, yr = S.yr!, tag = `${map} ${seed}`, ps = places(g);
      const land = (b: { x: number; y: number }) => g.land[g.I(b.x, b.y)];
      for (const h of g.houses()) {
        expect(h.q, tag).toBeGreaterThanOrEqual(0);
        expect(ps.some((D) => D.q === h.q && land(D) === land(h)), `${tag}: home ${h.id}`).toBe(true);
        expect(g.inBounds(g.I(h.x, h.y)), tag).toBe(true);
      }
      // every quarter has homes, and new ones drive a car at least
      for (const q of yr.quarters) expect(g.houses().some((h) => h.q === q.k), tag).toBe(true);
      expect(g.houses().slice(3).every((h) => h.cars >= 1), tag).toBe(true);
      for (const a of yr.quarters) {
        for (const b of yr.quarters) if (a !== b) expect(cheb({ x: a.ax, y: a.ay }, { x: b.ax, y: b.ay }), tag).toBeGreaterThanOrEqual(YEAR.quarter.sepMin);
      }
    }
  });

  it('puts up every Baugespann within a second of its time and opens the place on its tile at the level', () => {
    for (const [seed, map] of RUNS) {
      const { g, ev } = playYear(seed, map), S = g.s, tag = `${map} ${seed}`;
      const stakes = of(ev, 'stake'), levels = of(ev, 'level');
      expect(stakes.length, tag).toBe(11);
      expect(levels.map((l) => l.e.level), tag).toEqual(range(2, 12));
      for (let L = 2; L <= 12; L++) {
        const s = stakes[L - 2], l = levels[L - 2];
        expect(s.t - stakeAt(L), `${tag} L${L}`).toBeGreaterThanOrEqual(0);
        expect(s.t - stakeAt(L), `${tag} L${L}`).toBeLessThanOrEqual(1);
        expect(l.t - levelAt(g, L), `${tag} L${L}`).toBeGreaterThanOrEqual(0);
        expect(l.t - levelAt(g, L), `${tag} L${L}`).toBeLessThanOrEqual(1);
        expect(l.e.added, tag).toBe(s.e.t);
        const D = S.b[g.bld[g.I(s.e.x, s.e.y)]];
        expect([D.t, D.q], `${tag} L${L}`).toEqual([s.e.t, s.e.q]);
        expect(S.yr!.chron[L - 1].dest, tag).toEqual([D.id]);
      }
      // the first nine levels bring the services in their order
      expect(stakes.slice(0, 8).map((s) => s.e.t), tag).toEqual(['cafe', 'farm', 'post', 'badi', 'lib', 'school', 'doctor', 'market']);
      expect(of(ev, 'quarter').map((q) => q.e.q), tag).toEqual([1, 2, 3, 4]);
    }
  });

  it('starts the bounds around the village, widens them by two at levels 4 and 8 and keeps them on the map', () => {
    for (const [seed, map, size] of [...RUNS.map(([s, m]) => [s, m, 'S'] as const), [4711, 'river', 'M'] as const]) {
      const { g, first, before, after, boxes } = playYear(seed, map, size), S = g.s, tag = `${map} ${seed} ${size}`;
      const fresh = yearGame(seed, map, size);
      for (const b of fresh.s.b) {
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          if (fresh.inb(b.x + dx, b.y + dy)) expect(inBox(first, b.x + dx, b.y + dy), `${tag} ${b.t}`).toBe(true);
        }
      }
      for (const i of fresh.s.freeRoads) expect(inBox(first, i % S.cols, Math.floor(i / S.cols)), tag).toBe(true);
      const [w, h] = YEAR.bounds[size];
      expect(first[2] - first[0] + 1, tag).toBeGreaterThanOrEqual(w);
      expect(first[3] - first[1] + 1, tag).toBeGreaterThanOrEqual(h);
      for (const L of [4, 8]) {
        const [x0, y0, x1, y1] = before.get(L)!;
        expect(after.get(L), `${tag} L${L}`).toEqual([Math.max(0, x0 - 2), Math.max(0, y0 - 2), Math.min(S.cols - 1, x1 + 2), Math.min(S.rows - 1, y1 + 2)]);
      }
      for (let k = 0; k < boxes.length; k++) {
        const [x0, y0, x1, y1] = boxes[k];
        expect(x0 >= 0 && y0 >= 0 && x1 < S.cols && y1 < S.rows, tag).toBe(true);
        // the fog only ever draws back
        if (k) expect(x0 <= boxes[k - 1][0] && y0 <= boxes[k - 1][1] && x1 >= boxes[k - 1][2] && y1 >= boxes[k - 1][3], tag).toBe(true);
      }
    }
    // on the bigger map the fog still covers land at level 4, so the level widens it for real
    const m = playYear(4711, 'river', 'M');
    expect(m.after.get(4)).not.toEqual(m.before.get(4));
  });

  it('a first place across the water brings three bridge pieces at once and slot A of the next vote', () => {
    let found = false;
    for (const seed of [4711, 17, 5, 99, 2024]) {
      const g = yearGame(seed, 'river'), S = g.s, yr = S.yr!, ev = timed(g);
      let bridges = yr.inv.bridge;
      while (!found && g.dayN() <= 6) {
        bridges = yr.inv.bridge;
        second(g, false);
        const cross = of(ev, 'grant').find((x) => x.e.why === 'cross');
        if (!cross) continue;
        found = true;
        const stake = of(ev, 'stake').at(-1)!.e, i = g.I(stake.x, stake.y);
        expect(cross.e).toEqual({ type: 'grant', item: 'bridge', n: YEAR.cross, why: 'cross' });
        expect(yr.inv.bridge - bridges).toBe(YEAR.cross);
        expect([yr.needCross, g.regionA()[i], g.land[i] === g.land[g.I(S.start[0], S.start[1])]]).toEqual(['bridge', 0, false]);
        playTo(g, voteAt(g.dayN() + 1) + 1, false);
        expect(yr.vote!.a).toEqual({ item: 'bridge', n: YEAR.cross });
        expect(yr.vote!.b.item).not.toBe('bridge');
        g.vote('b');
        expect(yr.needCross).toBe('');
      }
      if (found) break;
    }
    expect(found).toBe(true);
  });
});

describe('year calendar: the end of the year', () => {
  it('ends at midnight after day 12 with a chronicle of the twelve days, and time stands still in that day', () => {
    for (const [seed, map] of RUNS) {
      const { g, ev } = playYear(seed, map), S = g.s, yr = S.yr!, tag = `${map} ${seed}`;
      expect([yr.ended, yr.early], tag).toEqual([true, false]);
      expect(S.time - dayStart(13), tag).toBeGreaterThanOrEqual(0);
      expect(S.time - dayStart(13), tag).toBeLessThan(1);
      // the village stays in its last winter day until it plays on
      expect([g.dayN(), g.season(), of(ev, 'day').at(-1)!.e.day, of(ev, 'season').at(-1)!.e.season], tag).toEqual([12, 3, 12, 3]);
      const st = g.yearStatus();
      expect([st.day, st.dayInYear, st.yearN, st.season, st.band[11].now, st.band[11].p], tag).toEqual([12, 12, 1, 3, true, 1]);
      expect(of(ev, 'yearEnd').map((x) => x.e.early), tag).toEqual([false]);
      expect(yr.chron.map((c) => c.day), tag).toEqual(range(1, 12));
      expect(yr.chron.reduce((n, c) => n + c.hearts, 0), tag).toBe(S.trips);
      expect(yr.chron.filter((c) => c.q >= 0).map((c) => [c.day, c.q]), tag).toEqual([[1, 1], [3, 2], [5, 3], [7, 4]]);
      expect(yr.chron.slice(1).every((c) => c.pick !== ''), tag).toBe(true);
      expect(yr.chron.some((c) => c.jam > 0), tag).toBe(true);
      expect(yearStars(S), tag).toBe(3);
      const t = S.time;
      second(g);
      expect(S.time, tag).toBe(t);
    }
  });

  it('plays on into day 13: a new place on S, the sixth quarter on M', () => {
    for (const size of ['S', 'M'] as const) {
      const g = reload(playYear(4711, 'river', size).g), S = g.s, yr = S.yr!, ev = timed(g);
      expect([yr.ended, yr.cont]).toEqual([true, false]);
      g.continueYear(false);
      expect([yr.cont, yr.hard]).toEqual([true, false]);
      playTo(g, dayStart(14) + 2);
      const levels = of(ev, 'level');
      expect(levels.map((l) => [l.e.level, dayOf(l.t)]), size).toEqual([[13, 13]]);
      expect(of(ev, 'yearEnd'), size).toEqual([]);
      // the new year begins with spring once the village plays on
      expect([of(ev, 'day').map((x) => x.e.day), of(ev, 'season').map((x) => x.e.season)], size).toEqual([[13, 14], [0]]);
      if (size === 'S') expect(yr.quarters.length).toBe(5);
      else {
        expect(yr.quarters.length).toBe(6);
        expect(yr.quarters[5]).toMatchObject({ k: 5, born: 13 });
        expect(of(ev, 'quarter').map((q) => q.e.q)).toEqual([5]);
      }
      expect(places(g).length, size).toBe(13);
      // the votes go on too
      expect(of(ev, 'vote').map((v) => v.e.vote.day), size).toEqual([13]);
      expect(yr.chron.map((c) => c.day), size).toEqual(range(1, 13));
      expect(g.yearStatus()).toMatchObject({ day: 14, dayInYear: 2, yearN: 2 });
    }
  });

  it('gives the year badges: a whole year, five quarters, and always open only without a Ruhetag', () => {
    for (const [seed, map] of RUNS) {
      const a = playYear(seed, map).g.s.achievements;
      expect([a.year1, a.noRest, a.quarters5, a.level10], `${map} ${seed}`).toEqual([12, 12, 7, 10]);
    }
    const tired = yearGame(17), badges: string[] = [];
    tired.on((e) => { if (e.type === 'achievement') badges.push(e.id); });
    tired.s.yr!.rests = 2;
    endYear(tired, false);
    expect(badges).toEqual(['year1']);
    expect(yearStars(tired.s)).toBe(2);
    // a Herausforderung that ended early gets neither, and no stars
    const early = yearGame(17);
    early.s.yr!.hard = true;
    endYear(early, true);
    expect([early.s.achievements.year1, early.s.achievements.noRest, yearStars(early.s)]).toEqual([undefined, undefined, 0]);
    // the day it ended on is in the chronicle
    expect(early.s.yr!.chron.map((c) => c.day)).toEqual([1]);
  });

  it('a Herausforderung ended early and played on gently goes on to its last day and ends there', () => {
    const g = yearGame(4711), S = g.s, yr = S.yr!, ev = timed(g);
    yr.hard = true;
    playTo(g, dayStart(3) + 10 * HOUR);
    ruhetag(g, S.b.find((b) => b.t === 'bakery')!);
    const day = g.dayN(), t = S.time;
    expect([yr.ended, yr.early, day, yr.chron.at(-1)!.day]).toEqual([true, true, 3, 3]);
    second(g);
    expect(S.time).toBe(t);
    g.continueYear(true);
    expect([yr.ended, yr.early, yr.cont, yr.hard]).toEqual([false, false, false, false]);
    playTo(g, dayStart(14));
    expect([yr.ended, yr.early, yr.cont, g.dayN()]).toEqual([true, false, false, 12]);
    expect(of(ev, 'yearEnd').map((x) => [x.e.early, dayOf(x.t)])).toEqual([[true, 3], [false, 13]]);
    expect(yr.chron.map((c) => c.day)).toEqual(range(1, 12));
    expect(yr.chron.reduce((n, c) => n + c.hearts, 0)).toBe(S.trips);
    expect([S.achievements.year1, S.achievements.noRest, yr.rests, yearStars(S)]).toEqual([12, undefined, 1, 2]);
  });

  it('only snow comes along in the Dorfjahr, and only in winter', () => {
    let snow = 0;
    for (const [seed, map] of RUNS) {
      const { g, ev } = playYear(seed, map);
      for (const x of of(ev, 'event')) {
        expect(x.e.k, `${map} ${seed}`).toBe('snow');
        if (x.e.start) { snow++; expect(dayOf(x.t)).toBeGreaterThan(3 * SEASON_DAYS); }
      }
      expect([g.s.quests, of(ev, 'quest')]).toEqual([[], []]);
    }
    expect(snow).toBeGreaterThan(0);
  });
});

/** Land and streets a family gets to from b's sides, across tracks only straight over, past no building. */
function reachable(g: Game, b: Building): Set<number> {
  const S = g.s, seen = new Set<number>(), q: number[] = [];
  const open = (i: number) => i >= 0 && g.bld[i] < 0 && !S.rail[i] && (S.road[i] > 0 || (S.ter[i] !== TER.WATER && S.ter[i] !== TER.ROCK));
  const go = (u: number, d: number) => { const v = g.nb(u, d); return v >= 0 && S.rail[v] && g.crossable(v, d) ? g.nb(v, d) : v; };
  const add = (i: number) => { if (open(i) && !seen.has(i)) { seen.add(i); q.push(i); } };
  for (let d = 0; d < 4; d++) add(g.nb(g.I(b.x, b.y), d));
  for (let k = 0; k < q.length; k++) for (let d = 0; d < 4; d++) add(go(q[k], d));
  return seen;
}

describe('year calendar: room and reach', () => {
  it('every quarter gets homes, and homes and places stay reachable and never walled in', () => {
    // villages where quarters once landed on islets, places cut homes off or poles took a last free side
    const cases: [number, MapType, boolean][] = [
      [8, 'alps', true], [59, 'alps', true], [30, 'lake', true], [3, 'alps', true], [1, 'river', true],
      [916, 'river', false], [108, 'lake', false], [1724, 'alps', false], [10, 'river', false],
    ];
    for (const [seed, map, auto] of cases) {
      const g = yearGame(seed, map), S = g.s, tag = `${map} ${seed}`;
      while (!S.yr!.ended) second(g, auto);
      const ps = places(g);
      // a quarter is founded with YEAR.house.newQuarter homes as room allows: on cramped land (alps 8, its last quarter) one fewer
      for (const q of S.yr!.quarters) expect(g.houses().filter((h) => h.q === q.k).length, `${tag} q${q.k}`).toBeGreaterThanOrEqual(YEAR.house.newQuarter - 1);
      for (const h of g.houses()) {
        const r = reachable(g, h);
        expect(ps.some((D) => D.q === h.q && [0, 1, 2, 3].some((d) => r.has(g.nb(g.I(D.x, D.y), d)))), `${tag} home ${h.id}`).toBe(true);
      }
      for (const b of [...g.houses(), ...ps]) {
        const free = [0, 1, 2, 3].some((d) => { const j = g.nb(g.I(b.x, b.y), d); return j >= 0 && (g.freeT(j) || (S.road[j] > 0 && !S.rail[j])); });
        expect(b.door >= 0 || free, `${tag} ${b.t} ${b.id}`).toBe(true);
      }
    }
  }, 60_000);

  it('a first place across water or rock brings the pieces of the shorter way to the start', () => {
    /** Pieces of one kind a street from tile i to the start's land needs, the other kind blocking. */
    const need = (g: Game, i: number, over: number): number => {
      const S = g.s, home = g.land[g.I(S.start[0], S.start[1])], cost = new Map([[i, 0]]), q: number[][] = [[i]];
      for (let c = 0; c < q.length; c++) for (const u of q[c] ?? []) {
        if (cost.get(u) !== c) continue;
        if (g.land[u] === home) return c;
        for (let d = 0; d < 4; d++) {
          const v = g.nb(u, d);
          if (v < 0 || g.bld[v] >= 0) continue;
          const w = S.road[v] || g.land[v] >= 0 ? 0 : S.ter[v] === over ? 1 : -1;
          if (w >= 0 && c + w < (cost.get(v) ?? Infinity)) { cost.set(v, c + w); (q[c + w] ??= []).push(v); }
        }
      }
      return Infinity;
    };
    let grants = 0;
    for (const [seed, map, size] of [...range(1, 8).map((k) => [k, 'alps', 'S'] as const), [1, 'lake', 'M'], [3, 'lake', 'M']] as const) {
      const g = yearGame(seed, map, size), yr = g.s.yr!, tag = `${map} ${seed} ${size}`;
      g.on((e) => {
        if (e.type !== 'grant' || e.why !== 'cross') return;
        grants++;
        const i = g.I(yr.stake!.x, yr.stake!.y), b = need(g, i, TER.WATER), t = need(g, i, TER.ROCK);
        expect(e.item, tag).toBe(b <= t ? 'bridge' : 'tunnel');
        expect(e.n, tag).toBe(Math.max(YEAR.cross, Math.min(b, t)));
      });
      playTo(g, stakeAt(9) + 1, false);
    }
    expect(grants).toBeGreaterThanOrEqual(3);
    // a place on a small island far out in the lake gets every bridge piece of the way
    const g = yearGame(1, 'lake', 'M'), S = g.s, ev = timed(g), home = g.land[g.I(S.start[0], S.start[1])];
    const size = (p: number) => g.land.filter((v) => v === p).length;
    const isle = Math.min(...[...new Set(g.land)].filter((p) => p >= 0 && p !== home).map(size));
    const i = g.land.findIndex((p, k) => p !== home && size(p) === isle && g.freeT(k));
    S.yr!.quarters.push({ k: 1, ax: i % S.cols, ay: Math.floor(i / S.cols), born: 2 });
    expect(placeStake(g, 3)).toBe(true);
    const st = S.yr!.stake!, far = need(g, g.I(st.x, st.y), TER.WATER);
    expect(far).toBeGreaterThan(YEAR.cross);
    expect(of(ev, 'grant').map((x) => x.e)).toEqual([{ type: 'grant', item: 'bridge', n: far, why: 'cross' }]);
  });
});

describe('year calendar: saves and the Baugespann', () => {
  it('a save with an open vote and standing poles keeps both, and the calendar goes on without doubles', () => {
    const g = yearGame(4711), S = g.s;
    playTo(g, voteAt(3) + HOUR / 2, false);
    expect(S.yr!.vote).not.toBe(null);
    expect(S.yr!.stake).not.toBe(null);
    const h = reload(g), yr = h.s.yr!, ev = timed(h), stake = { ...S.yr!.stake! };
    expect(yr.vote).toEqual(S.yr!.vote);
    expect(yr.stake).toEqual(S.yr!.stake);
    expect([yr.votes, yr.quarters, yr.bounds, yr.inv, yr.today]).toEqual([S.yr!.votes, S.yr!.quarters, S.yr!.bounds, S.yr!.inv, S.yr!.today]);
    playTo(h, dayStart(4) + 15 * HOUR, false);
    expect(of(ev, 'level').map((l) => l.e.level)).toEqual([3, 4]);
    expect(of(ev, 'stake').map((s) => dayOf(s.t))).toEqual([3]);
    expect(of(ev, 'voted').map((v) => [dayOf(v.t), v.e.auto])).toEqual([[3, true], [4, true]]);
    expect(of(ev, 'vote').map((v) => v.e.vote.day)).toEqual([4]);
    expect(of(ev, 'grant').filter((x) => x.e.why === 'base').length).toBe(1);
    expect(places(h).map((D) => D.t)).toEqual(['bakery', 'cafe', 'farm', 'post']);
    expect(h.s.b[h.bld[h.I(stake.x, stake.y)]].t).toBe(stake.t);
  });

  it('keeps streets, tracks and parks off the poles; a tree there gives way to the place', () => {
    const g = yearGame(4711), S = g.s, keys: string[] = [];
    g.on((e) => { if (e.type === 'toast') keys.push(e.key); });
    playTo(g, stakeAt(2) + 1, false);
    const st = S.yr!.stake!, i = g.I(st.x, st.y);
    expect([g.isStake(i), g.isStake(i + 1)]).toEqual([true, false]);
    give(g, { road: 5, rail: 5, park: 5, main: 5 });
    expect([g.placeRoad(i), g.placeRoad(i, ROAD.MAIN), g.placeRail(i), g.plantPark(i)]).toEqual([false, false, false, false]);
    expect(keys).toEqual(Array(4).fill('toast.stakeTile'));
    expect([S.road[i], S.rail[i], g.freeT(i)]).toEqual([0, 0, true]);
    expect(g.plant(i)).toBe(true);
    playTo(g, levelAt(g, 2) + 1, false);
    expect(S.b[g.bld[i]]).toMatchObject({ t: st.t, q: st.q });
    expect(g.isStake(i)).toBe(false);
  });

  it('opens the place on another tile of the quarter when an undo brought a street back under the poles', () => {
    const g = yearGame(4711), S = g.s, ev = timed(g);
    playTo(g, stakeAt(3) + 1, false);
    const st = S.yr!.stake!, i = g.I(st.x, st.y);
    // what an undo to a time before the poles does
    S.road[i] = ROAD.LOCAL;
    playTo(g, levelAt(g, 3) + 1, false);
    const D = places(g).at(-1)!;
    expect([D.t, D.q, S.level, S.yr!.stake]).toEqual([st.t, st.q, 3, null]);
    expect(g.I(D.x, D.y)).not.toBe(i);
    expect(cheb(D, { x: S.yr!.quarters[st.q].ax, y: S.yr!.quarters[st.q].ay })).toBeLessThanOrEqual(YEAR.dest.radius);
    expect(of(ev, 'invalidate').some((x) => x.e.tiles?.includes(i))).toBe(true);
  });
});

describe('year calendar: status for the HUD', () => {
  it('tells the day, the pieces, what comes next and the twelve days of the year', () => {
    const g = yearGame(4711), S = g.s, yr = S.yr!;
    let st = g.yearStatus();
    expect([st.day, st.dayInYear, st.yearN, st.season, st.hearts, st.rests, st.hard]).toEqual([1, 1, 1, 0, 0, 0, false]);
    expect([st.free.road, st.free.park, st.free.kreisel]).toEqual([YEAR.start.road.S, YEAR.start.park, 0]);
    expect(st.inv).toEqual(yr.inv);
    expect(st.inv).not.toBe(yr.inv);
    expect([st.nextVoteDay, st.nextStake, st.nextQuarterDay]).toEqual([2, null, 2]);
    expect(st.band.map((c) => c.day)).toEqual(range(1, 12));
    expect(st.band.map((c) => c.season)).toEqual([0, 0, 0, 1, 1, 1, 2, 2, 2, 3, 3, 3]);
    expect(st.band.map((c) => [c.done, c.now])).toEqual(range(1, 12).map((d) => [false, d === 1]));
    expect(st.band[0].p).toBeCloseTo((S.time - dayStart(1)) / (24 * HOUR), 6);
    expect(st.band.map((c) => c.quarter)).toEqual([0, 1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1]);
    expect(st.band.filter((c) => c.vote).map((c) => c.day)).toEqual([2]);
    playTo(g, stakeAt(2) + 1, false);
    st = g.yearStatus();
    expect(st.nextStake).toEqual({ day: 2, t: 'cafe', q: 1 });
    expect([st.nextQuarterDay, st.band[1].stake, st.band[1].quarter]).toEqual([2, true, 1]);
    playTo(g, voteAt(2) + 1, false);
    st = g.yearStatus();
    expect([st.nextVoteDay, st.band[0].done, st.band[0].p, st.band[1].now]).toEqual([3, true, 1, true]);
    expect(st.band.filter((c) => c.vote).map((c) => c.day)).toEqual([2]);
    playTo(g, levelAt(g, 2) + 1, false);
    st = g.yearStatus();
    expect([st.nextVoteDay, st.nextStake, st.nextQuarterDay, st.band[3].quarter]).toEqual([3, null, 4, 2]);
    expect(st.band.filter((c) => c.vote).map((c) => c.day)).toEqual([3]);
    // in the second year the band shows days 13 to 24
    S.time = dayStart(13) + HOUR;
    st = g.yearStatus();
    expect([st.day, st.dayInYear, st.yearN, st.band[0].day, st.band[11].day, st.band[0].now]).toEqual([13, 1, 2, 13, 24, true]);
  });

  it('the classic game has no poles and no votes', () => {
    const c = createGame({ seed: 4711, mapType: 'river', size: 'S', sandbox: false, portrait: false });
    for (let s = 0; s < 120; s++) for (let k = 0; k < 30; k++) c.tick(1 / 30);
    expect([c.s.yr, c.isStake(c.I(c.s.start[0], c.s.start[1])), c.vote('a'), c.s.level]).toEqual([null, false, false, 1]);
  });
});
