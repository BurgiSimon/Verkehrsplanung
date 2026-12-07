import { describe, expect, it } from 'vitest';
import { KIND, MAP_SIZES, MAX_HOUSES, SERVICES, TER, tripsForLevel } from '../../src/core/constants';
import { Game, MAX_LEVEL, createGame } from '../../src/core/game';
import { SaveError, deserialize, exportString, importString, serialize } from '../../src/core/save';
import type { Building, GameState } from '../../src/core/types';
import { emptyChronDay, emptyInv } from '../../src/core/year';
import { autoConnect, grid, lay, run, sandbox } from './helpers';

describe('save files', () => {
  it('round-trips a played game', () => {
    const g = sandbox(21);
    grid(g, 12);
    g.flush();
    for (let i = 0; i < g.s.road.length; i++) if (g.s.road[i] && g.rdeg(i) >= 4) { g.placeLight(i); g.setLightTime(i, 0, 3); break; }
    run(g, 120);
    const json = JSON.parse(JSON.stringify(serialize(g.s)));
    const s2 = deserialize(json);
    expect(Array.from(s2.road)).toEqual(Array.from(g.s.road));
    expect(Array.from(s2.conn)).toEqual(Array.from(g.s.conn));
    expect(Array.from(s2.lightA)).toEqual(Array.from(g.s.lightA));
    expect(s2.b.map((b) => [b.x, b.y, b.t, b.stock])).toEqual(g.s.b.map((b) => [b.x, b.y, b.t, b.stock]));
    expect(s2.trips).toBe(g.s.trips);
    const g2 = new Game(s2);
    run(g2, 30);
  });

  it('export strings survive copy and paste', () => {
    const g = createGame({ seed: 5, mapType: 'alps', size: 'M', sandbox: false, portrait: true, town: 'Zürichsee-Dörfli' });
    const s2 = importString(`  ${exportString(g.s)}\n`);
    expect(s2.town).toBe('Zürichsee-Dörfli');
    expect(s2.cols).toBe(g.s.cols);
  });

  it('rejects garbage', () => {
    expect(() => importString('hello')).toThrow(SaveError);
    expect(() => deserialize({ v: 2, cols: 10, rows: 10, ter: 'AAAA' })).toThrow(SaveError);
    expect(() => deserialize(null)).toThrow(SaveError);
  });

  it('migrates a prototype (v1) save and adds an entrance', () => {
    const cols = 24, rows = 15, N = cols * rows;
    const road = new Array(N).fill(0), conn = new Array(N).fill(0), kind = new Array(N).fill(0), split = new Array(N).fill(0);
    for (let x = 3; x <= 8; x++) { road[7 * cols + x] = 1; conn[7 * cols + x] = (x > 3 ? 8 : 0) | (x < 8 ? 2 : 0); }
    kind[7 * cols + 5] = 2;
    split[7 * cols + 5] = 1;
    const v1 = {
      v: 1, cols, rows, seed: 9, town: 'Altdorf', start: [5, 7], ter: new Array(N).fill(0), road, conn, kind, split,
      b: [{ x: 5, y: 6, t: 'bakery', c: '#e0893a', n: '', door: 2 }, { x: 4, y: 8, t: 'house', c: '#d9503f', n: 'Frei', door: 0 }],
      money: 321, earned: 50, trips: 14, level: 2, mood: 66, time: 500, sandbox: false, hT: 5,
    };
    const s = deserialize(v1);
    expect(s.v).toBe(4);
    expect(s.mode).toBe('cozy');
    expect(s.money).toBe(321);
    expect(s.kind[7 * cols + 5]).toBe(KIND.LIGHT);
    expect(s.lightA[7 * cols + 5]).toBe(9);
    const g = new Game(s);
    g.addGateIfMissing();
    expect(g.gate()).toBeDefined();
    expect(g.s.b.find((b) => b.t === 'bakery')!.door).toBe(2);
  });
});

/** Top-left corner (x, y) of free land spanning x-1..x+5 and y-1..y+3. */
function freeBlock(g: Game): [number, number] {
  const S = g.s;
  const free = (x: number, y: number) => g.inb(x, y) && !S.road[g.I(x, y)] && !S.rail[g.I(x, y)] && g.bld[g.I(x, y)] < 0 && (S.ter[g.I(x, y)] === TER.GRASS || S.ter[g.I(x, y)] === TER.TREE);
  for (let y = 2; y < S.rows - 5; y++) for (let x = 2; x < S.cols - 7; x++) {
    let ok = true;
    for (let yy = y - 1; yy <= y + 3 && ok; yy++) for (let xx = x - 1; xx <= x + 5 && ok; xx++) ok = free(xx, yy);
    if (ok) return [x, y];
  }
  throw new Error('no free block');
}

describe('review regressions', () => {
  it('a huge seed still recreates the same map after saving', () => {
    const g = createGame({ seed: 9999999999, mapType: 'river', size: 'S', sandbox: false, portrait: false });
    const again = createGame({ seed: deserialize(JSON.parse(JSON.stringify(serialize(g.s)))).seed, mapType: 'river', size: 'S', sandbox: false, portrait: false });
    expect(Array.from(again.s.ter)).toEqual(Array.from(g.s.ter));
  });

  it('link refuses tiles without road', () => {
    const g = sandbox(31);
    const i = g.s.road.findIndex((r, k) => !r && g.bld[k] < 0 && g.s.ter[k] === 0 && !g.s.road[k + 1] && g.bld[k + 1] < 0 && g.s.ter[k + 1] === 0);
    g.placeRoad(i);
    expect(g.link(i, i + 1)).toBe(false);
    expect(g.s.conn[i]).toBe(0);
  });

  it('undo keeps money consistent when a house was built on an erased road', () => {
    const g = createGame({ seed: 12, mapType: 'river', size: 'S', sandbox: false, portrait: false });
    const i = g.s.road.findIndex((r) => r > 0);
    g.pushUndo();
    g.erase(i);
    const afterErase = g.s.money;
    g.addBuilding(i % g.s.cols, Math.floor(i / g.s.cols), 'house');
    g.undo();
    expect(g.s.road[i]).toBe(0);
    expect(g.s.money).toBe(afterErase);
    expect(g.s.ter[i]).toBe(0);
  });

  it('a house keeps its driveway when a stray road appears beside it', () => {
    const g = sandbox(77, 'river', 'S', false);
    const [x, y] = freeBlock(g);
    lay(g, x, y, x + 4, y); // street with a junction at x+2
    lay(g, x + 2, y - 1, x + 2, y);
    const h = g.addBuilding(x + 1, y + 1, 'house');
    g.netDirty = true;
    g.flush();
    expect(h.door).toBe(0); // the only road: right next to the junction
    lay(g, x + 1, y + 2, x + 1, y + 3); // two linked tiles that lead nowhere
    g.flush();
    expect(h.door).toBe(0);
    expect(g.s.conn[g.I(x + 1, y + 2)]).toBeGreaterThan(0);
  });

  it('a new house picks the calmer of two streets for its driveway', () => {
    const g = sandbox(77, 'river', 'S', false);
    const [x, y] = freeBlock(g);
    lay(g, x, y, x + 4, y); // busy street with a crossing at x+2
    lay(g, x + 2, y - 1, x + 2, y);
    lay(g, x + 2, y, x + 2, y + 2);
    lay(g, x + 1, y + 2, x + 2, y + 2); // quiet side street
    g.flush();
    expect(g.mustStop(g.I(x + 2, y))).toBe(true);
    // the house sits on the corner between the crossing arm (north side is next to the crossing) and the quiet street
    const h = g.addBuilding(x + 1, y + 1, 'house');
    g.netDirty = true; // as the town's growth does after placing a building
    g.flush();
    expect(h.door).toBe(2); // south: the quiet street, not the street right next to the crossing
  });
});

describe('crafted saves', () => {
  /** A valid save of a small village, as plain JSON. */
  const base = (): Record<string, unknown> => JSON.parse(JSON.stringify(serialize(createGame({ seed: 4711, mapType: 'river', size: 'S', sandbox: false, portrait: false }).s)));
  /** A plain grass map of the given size. */
  const blank = (cols: number, rows: number): Record<string, unknown> => {
    const zero = btoa('\0'.repeat(cols * rows));
    return {
      ...base(), cols, rows, start: [1, 1], ter: zero, road: zero, conn: zero, kind: zero, lightA: zero, lightB: zero,
      rail: zero, rconn: zero, rmain: zero, stop: zero, portals: [], lines: [], b: [],
    };
  };

  it('a huge heart count cannot freeze the game', () => {
    const s = deserialize({ ...base(), trips: 1e9, level: 7 });
    expect(s.level).toBe(7);
    expect(s.trips).toBeLessThan(tripsForLevel(8));
    const g = new Game(s);
    autoConnect(g);
    const t0 = performance.now();
    run(g, 60);
    expect(performance.now() - t0).toBeLessThan(5000);
    expect(g.s.level).toBeLessThanOrEqual(8);
  });

  it('keeps the hearts of a village at the highest level', () => {
    const s = deserialize({ ...base(), trips: 1e9, level: 5000 });
    expect(s.level).toBe(MAX_LEVEL);
    expect(s.trips).toBe(1e9);
  });

  it('refuses maps bigger than the game ever makes', () => {
    const [w, h] = MAP_SIZES.L;
    expect(() => deserialize(blank(80, 80))).toThrow(SaveError);
    expect(() => deserialize(blank(w + 1, h))).toThrow(SaveError);
    expect(() => deserialize(blank(w, h + 1))).toThrow(SaveError);
    expect(deserialize(blank(w, h)).cols).toBe(w);
    expect(deserialize(blank(h, w)).rows).toBe(w); // portrait
  });

  it('keeps no more buildings than a real village has', () => {
    const [w, h] = MAP_SIZES.L, raw = blank(w, h);
    const b: unknown[] = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) b.push({ x, y, t: x % 4 === 0 ? 'gate' : x % 2 ? 'house' : 'bakery', c: '#d9503f', n: 'Frei' });
    raw.b = b;
    raw.level = 4;
    const s = deserialize(raw);
    expect(s.b.filter((q) => q.t === 'house').length).toBe(MAX_HOUSES.L);
    expect(s.b.filter((q) => q.t === 'gate').length).toBe(1);
    expect(s.b.filter((q) => q.t === 'bakery').length).toBe(6);
  });

  it('cleans up colours, badges, the starter street and today\'s totals', () => {
    const raw = base();
    const free = raw.freeRoads as number[];
    raw.b = [{ x: 2, y: 2, t: 'house', c: 'url(javascript:alert(1))', n: 'Frei' }, { x: 5, y: 5, t: 'cafe', c: 42 }];
    raw.achievements = Object.fromEntries(Array.from({ length: 5000 }, (_, k) => [`a${k}`, 1]));
    raw.freeRoads = [...free, free[0], -1, 1e9, 'x', 2.5];
    raw.stats = { ...(raw.stats as object), today: { day: 'x', trips: -5, time: 1e99, deliveries: 3 } };
    const s = deserialize(raw);
    expect(s.b.map((q) => q.c)).toEqual(['#d9503f', '#a0634a']);
    expect(Object.keys(s.achievements).length).toBeLessThanOrEqual(64);
    expect(s.freeRoads).toEqual(free);
    expect(s.stats.today).toEqual({ day: 0, trips: 0, time: 1e9, deliveries: 3, modes: { car: 0, walk: 0, bus: 0, train: 0 }, visitors: 0 });
  });

  it('loads older saves without today\'s totals or a starter street list', () => {
    const raw = base();
    delete raw.freeRoads;
    delete (raw.stats as Record<string, unknown>).today;
    const s = deserialize(raw);
    expect(s.freeRoads).toEqual([]);
    const g = new Game(s);
    expect(g.todayStats().trips).toBe(0);
    expect(g.s.stats.today.day).toBe(g.dayN());
  });
});

describe('save version 4', () => {
  const json = (s: GameState): Record<string, unknown> => JSON.parse(JSON.stringify(serialize(s)));
  const cozy = () => json(createGame({ seed: 4711, mapType: 'river', size: 'S', sandbox: false, portrait: false }).s);
  const year = () => createGame({ mode: 'year', seed: 4711, mapType: 'river', size: 'S', portrait: false });
  /** A version 3 save: no mode, no year state. */
  const v3 = (): Record<string, unknown> => {
    const raw = cozy();
    delete raw.mode;
    delete raw.yr;
    return { ...raw, v: 3 };
  };
  const yearFields = (b: Building) => [b.q, b.pins, b.acc, b.pat, b.slots, b.born, b.calm, b.rests];

  it('round-trips a Dorfjahr', () => {
    const g = year(), S = g.s, yr = S.yr!;
    run(g, 20);
    Object.assign(yr.inv, { road: 42, kreisel: 1, train: 1, rail: 12 });
    yr.quarters.push({ k: 1, ax: 3, ay: 4, born: 2 });
    yr.bounds = [2, 1, 20, 12];
    yr.vote = { day: 2, a: { item: 'kreisel', n: 1 }, b: { item: 'train', n: 1, plus: { rail: 12, station: 2 } }, base: 10, at: 120 };
    Object.assign(yr, { hard: true, votes: 1, offered: ['kreisel', 'train'], needCross: 'bridge', rests: 2, lost: 3, ended: true, early: true, cont: true, hT: 5.5 });
    yr.stake = { x: 5, y: 6, t: 'cafe', q: 1, at: 93.3 };
    yr.chron.push({ day: 1, hearts: 12, rests: 1, restAt: [1], dest: [1], q: 0, pick: '', jam: 1.5 });
    yr.today = { ...emptyChronDay(2), hearts: 4, pick: 'kreisel' };
    Object.assign(S.b.find((b) => b.t === 'bakery')!, { pins: 5, acc: 0.25, pat: 0.75, slots: 6, calm: 140, rests: 2 });
    const s2 = deserialize(json(S));
    expect([s2.v, s2.mode, s2.sandbox, s2.money]).toEqual([4, 'year', false, 0]);
    expect(s2.trips).toBe(S.trips);
    expect(s2.yr).toEqual(yr);
    expect(s2.b.map(yearFields)).toEqual(S.b.map(yearFields));
    // Geduld and the order fraction are kept to three decimals
    S.b[1].acc = 0.123456;
    expect(deserialize(json(S)).b[1].acc).toBe(0.123);
  });

  it('writes year fields only for the Dorfjahr', () => {
    const raw = cozy();
    expect([raw.mode, raw.yr]).toEqual(['cozy', null]);
    expect((raw.b as Record<string, unknown>[])[1]).not.toHaveProperty('pins');
    expect((json(year().s).b as Record<string, unknown>[])[1]).toHaveProperty('pins');
  });

  it('loads a version 3 save as the classic game or the sandbox', () => {
    const s = deserialize(v3());
    expect([s.v, s.mode, s.sandbox, s.yr]).toEqual([4, 'cozy', false, null]);
    expect(s.b.every((b) => b.q === -1)).toBe(true);
    const sb = deserialize({ ...v3(), sandbox: true });
    expect([sb.mode, sb.sandbox]).toEqual(['sandbox', true]);
    // version 3 knows no modes; version 4 falls back to the sandbox flag for unknown ones
    expect(deserialize({ ...v3(), mode: 'year' }).mode).toBe('cozy');
    expect(deserialize({ ...cozy(), mode: 'party', sandbox: true }).mode).toBe('sandbox');
    expect(deserialize({ ...cozy(), mode: 'sandbox' }).sandbox).toBe(true);
  });

  it('gives the post office of older saves its new colour', () => {
    const raw = v3(), b = raw.b as Record<string, unknown>[];
    const used = new Set(b.map((q) => `${q.x},${q.y}`));
    let x = 1;
    while (used.has(`${x},1`)) x++;
    b.push({ x, y: 1, t: 'post', c: '#E9B81F', n: '' }, { x: x + 1, y: 1, t: 'house', c: '#e9b81f', n: 'Frei' });
    const s = deserialize(raw);
    expect(s.b.find((q) => q.t === 'post')!.c).toBe(SERVICES.post.color);
    expect(s.b.find((q) => q.x === x + 1 && q.y === 1)!.c).toBe('#e9b81f');
  });

  it('gives homes without a household one when the game loads', () => {
    const raw = v3();
    raw.b = (raw.b as Record<string, unknown>[]).map((b) => (b.t === 'house' ? { ...b, pop: 0, cars: 0, jobs: [] } : b));
    const g = new Game(deserialize(raw));
    expect(g.houses().length).toBe(3);
    for (const h of g.houses()) expect(h.pop).toBeGreaterThanOrEqual(1);
  });

  it('refuses a Dorfjahr without its year state', () => {
    const raw = json(year().s);
    expect(() => deserialize({ ...raw, yr: null })).toThrow(SaveError);
    expect(() => deserialize({ ...raw, yr: 'x' })).toThrow(SaveError);
    expect(() => deserialize({ ...raw, v: 5 })).toThrow(SaveError);
  });

  it('keeps the hearts of a Dorfjahr and room for its destinations', () => {
    const g = year(), raw = json(g.s);
    const s = deserialize({ ...raw, trips: 500 });
    expect([s.level, s.trips]).toEqual([1, 500]);
    expect(deserialize({ ...cozy(), trips: 500 }).trips).toBe(tripsForLevel(2) - 1);
    // five more destinations next to the bakery of level 1: a Dorfjahr keeps level + 4, the classic game level + 2
    const free: number[] = [];
    for (let i = 0; free.length < 5; i++) if (g.bld[i] < 0 && !g.s.rail[i]) free.push(i);
    const shops = (save: Record<string, unknown>) => {
      const b = save.b as Record<string, unknown>[];
      b.push(...free.map((i, k) => ({ x: i % g.s.cols, y: Math.floor(i / g.s.cols), t: ['cafe', 'farm', 'post', 'lib', 'school'][k], c: '#a0634a', n: '' })));
      return deserialize(save).b.filter((q) => q.t !== 'house' && q.t !== 'gate').length;
    };
    expect(shops(raw)).toBe(1 + 4);
    expect(shops(cozy())).toBe(1 + 2);
  });

  it('clamps a damaged Dorfjahr', () => {
    const raw = json(year().s), yr = raw.yr as Record<string, unknown>, cols = raw.cols as number, rows = raw.rows as number;
    const bad = {
      ...yr,
      inv: { road: -5, main: 1e9, bridge: 2.6, nope: 3 },
      quarters: [{ k: 0, ax: 1, ay: 1, born: 1 }, { k: 0, ax: 2, ay: 2, born: 1 }, { k: 9, ax: 1, ay: 1 }, { k: 2, ax: 999, ay: 1 }, 'x', { k: 3, ax: 4, ay: 5, born: -3 }],
      bounds: [5, 5, 2, 2],
      vote: { day: 2, a: { item: 'kreisel', n: 500 }, b: { item: 'nope', n: 1 }, base: 10, at: 0 },
      offered: ['kreisel', 'x', 7], needCross: 'ferry', stake: { x: 1, y: 1, t: 'casino', q: 1, at: 0 },
      rests: -1, lost: 1e12, votes: 'many', ended: 'yes', hard: 1,
      chron: Array.from({ length: 600 }, (_, d) => ({ day: d + 1, hearts: -4, restAt: [1, -1, 'x'], pick: 'nope' })),
      today: 'x', hT: 999,
    };
    const b = raw.b as Record<string, unknown>[];
    b[1] = { ...b[1], q: 9, pins: 99, acc: 5, pat: -1, slots: 40, born: 'x', calm: Infinity, rests: -2 };
    const s = deserialize({ ...raw, yr: bad }), y = s.yr!;
    expect(y.inv).toEqual({ ...emptyInv(), main: 9999, bridge: 3 });
    expect(y.quarters).toEqual([{ k: 0, ax: 1, ay: 1, born: 1 }, { k: 3, ax: 4, ay: 5, born: 1 }]);
    expect(y.bounds).toEqual([0, 0, cols - 1, rows - 1]);
    expect([y.vote, y.offered, y.needCross, y.stake]).toEqual([null, ['kreisel'], '', null]);
    expect([y.rests, y.lost, y.votes, y.ended, y.hard]).toEqual([0, 1e6, 0, false, false]);
    expect(y.chron.length).toBe(500);
    expect(y.chron[0]).toEqual({ ...emptyChronDay(1), restAt: [1] });
    expect(y.today).toEqual(emptyChronDay(1));
    expect(y.hT).toBe(60);
    expect(yearFields(s.b[1])).toEqual([5, 20, 1, 0, 8, 0, 0, 0]);
    // bounds beyond the map end at its edge; sane slips stay, with their amounts clamped
    const ok = deserialize({ ...raw, yr: { ...yr, bounds: [-4, 2, 99, 99], vote: { day: 3, a: { item: 'kreisel', n: 500 }, b: { item: 'road', n: 0, plus: { rail: 3, x: 1 } }, base: 10, at: 5 } } }).yr!;
    expect(ok.bounds).toEqual([0, 2, cols - 1, rows - 1]);
    expect(ok.vote).toEqual({ day: 3, a: { item: 'kreisel', n: 99 }, b: { item: 'road', n: 1, plus: { rail: 3 } }, base: 10, at: 5 });
  });
});
