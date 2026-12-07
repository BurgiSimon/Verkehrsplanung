import { describe, expect, it } from 'vitest';
import { KIND, MAP_SIZES, MAX_HOUSES, TER, tripsForLevel } from '../../src/core/constants';
import { Game, MAX_LEVEL, createGame } from '../../src/core/game';
import { SaveError, deserialize, exportString, importString, serialize } from '../../src/core/save';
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
    expect(s.v).toBe(3);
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
