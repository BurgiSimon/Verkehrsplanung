import { describe, expect, it } from 'vitest';
import { ACHIEVEMENTS, checkAchievements } from '../../src/core/achievements';
import { COST, DAY, KIND, ROAD, TER, type MapType } from '../../src/core/constants';
import { Game, createGame, isShop, sellsGoods } from '../../src/core/game';
import { deserialize, serialize } from '../../src/core/save';
import { autoConnect, grid, grow, sandbox } from './helpers';

const levelUp = (g: Game): void => (g as unknown as { levelUp(): void }).levelUp();
const cozy = (seed: number, mapType: MapType = 'river') => createGame({ seed, mapType, size: 'S', sandbox: false, portrait: false });
const secs = (g: Game, n: number) => { for (let k = 0; k < n * 30; k++) g.tick(1 / 30); g.flush(); };
const reload = (g: Game) => new Game(deserialize(JSON.parse(JSON.stringify(serialize(g.s)))));
/** Sim time at which day n starts. */
const dayStart = (n: number) => (((n - 1) * 24 - 6) / 24) * DAY;

/** First tile matching f, scanning the map. */
function find(g: Game, f: (i: number) => boolean): number {
  for (let i = 0; i < g.s.road.length; i++) if (f(i)) return i;
  throw new Error('no tile found');
}

describe('delivery vans', () => {
  it('spread over empty shops instead of chasing the same one', () => {
    const g = sandbox(21);
    grid(g, 14);
    for (let k = 0; k < 4; k++) levelUp(g);
    autoConnect(g);
    g.flush();
    const gate = g.gate()!, shops = g.s.b.filter((b) => isShop(b.t) && b.door >= 0);
    expect(gate.door).toBeGreaterThanOrEqual(0);
    expect(shops.length).toBeGreaterThanOrEqual(4);
    for (const b of shops) b.stock = 0;
    const seen = new Set<number>(), order: number[] = [];
    for (let s = 0; s < 90; s++) {
      secs(g, 1);
      for (const c of g.cars) if (c.kind === 'truck' && !seen.has(c.id)) { seen.add(c.id); order.push(c.dest.id); }
    }
    expect(order.length).toBeGreaterThanOrEqual(4);
    // the first four vans go to four different shops
    expect(new Set(order.slice(0, 4)).size).toBe(4);
  });

  it('try again soon when the fleet is busy instead of skipping a whole round', () => {
    const g = sandbox(21);
    grid(g, 14);
    levelUp(g);
    autoConnect(g);
    g.flush();
    const gate = g.gate()!;
    for (const b of g.shops()) b.stock = 0;
    gate.trucks = 99; // all vans out
    gate.dispatchT = 0;
    secs(g, 1);
    expect(g.cars.some((c) => c.kind === 'truck')).toBe(false);
    gate.trucks = 0; // a van came back
    secs(g, 1);
    expect(g.cars.some((c) => c.kind === 'truck')).toBe(true);
  });

  it('keep the shops stocked late in the game', () => {
    for (const mapType of ['river', 'lake', 'alps'] as MapType[]) {
      const g = cozy(4711, mapType);
      let sum = 0, n = 0;
      grow(g, 2400, (sec) => {
        if (sec < 1440 || sec % 10) return;
        sum += g.shops().filter((b) => b.door >= 0 && sellsGoods(b.t) && b.stock === 0).length;
        n++;
      });
      // before vans counted the ones already on the way, 3 to 7 shops sat empty here
      expect(sum / n, mapType).toBeLessThan(2);
      expect(g.status().emptyShops, mapType).toBeLessThanOrEqual(2);
    }
  }, 60_000);
});

describe('badges cannot be farmed', () => {
  it('planting trees and undoing them earns nothing', () => {
    const g = cozy(12);
    const i = find(g, (k) => g.s.ter[k] === TER.GRASS && !g.s.road[k] && !g.s.rail[k] && g.bld[k] < 0);
    const money = g.s.money;
    for (let k = 0; k < 25; k++) {
      g.pushUndo();
      expect(g.plant(i)).toBe(true);
      g.undo();
    }
    expect(g.s.money).toBe(money);
    expect(g.s.stats.trees).toBe(0);
    expect(checkAchievements(g)).not.toContain('green');
  });

  it('refunded bridges, main roads and roundabouts no longer count', () => {
    const g = sandbox(21);
    grid(g, 14);
    g.flush();
    Object.assign(g.s, { sandbox: false, money: 10_000, level: 5 });
    const water = find(g, (k) => g.s.ter[k] === TER.WATER && !g.s.road[k]);
    for (let k = 0; k < 6; k++) { g.placeRoad(water); g.erase(water); }
    expect(g.s.stats.bridges).toBe(0);
    // undo takes a bridge back as well
    g.pushUndo();
    g.placeRoad(water);
    expect(g.s.stats.bridges).toBe(1);
    g.undo();
    expect(g.s.stats.bridges).toBe(0);

    const grass = find(g, (k) => g.freeT(k) && g.s.ter[k] === TER.GRASS);
    for (let k = 0; k < 25; k++) { g.placeRoad(grass, ROAD.MAIN); g.erase(grass); }
    for (let k = 0; k < 25; k++) { g.placeRoad(grass); g.placeRoad(grass, ROAD.MAIN); g.erase(grass); }
    expect(g.s.stats.mainRoads).toBe(0);

    const [c, c2] = Array.from(g.s.road.keys()).filter((k) => g.s.road[k] && g.s.kind[k] === KIND.PLAIN && g.deg(k) >= 3);
    const money = g.s.money;
    g.toggleKreisel(c); g.toggleKreisel(c); // built and taken away
    g.toggleKreisel(c); g.placeLight(c); g.erase(c); // replaced by lights, then removed
    g.toggleKreisel(c); g.erase(c); // removed with the eraser
    expect(g.s.money).toBe(money);
    g.toggleKreisel(c); g.removeRoad(c); // removed together with the road
    expect(g.s.stats.roundabouts).toBe(0);
    const got = checkAchievements(g);
    for (const id of ['bridge', 'main', 'kreisel']) expect(got).not.toContain(id);
    // a roundabout that stays earns the badge
    g.toggleKreisel(c2);
    expect(checkAchievements(g)).toContain('kreisel');
  });
});

describe('free starter street and tree clearing', () => {
  it('selling the free starter street earns nothing', () => {
    const g = cozy(4711);
    const free = [...g.s.freeRoads], money = g.s.money;
    expect(free.length).toBeGreaterThan(3);
    for (const i of free) expect(g.erase(i)).toBe(true);
    expect(g.s.money).toBe(money);
    expect(g.s.freeRoads).toEqual([]);
    // a road built there later is paid for and refunded as usual
    g.placeRoad(free[0]);
    g.erase(free[0]);
    expect(g.s.money).toBe(money);
  });

  it('an upgraded starter tile gives back only the upgrade', () => {
    const g = cozy(4711);
    g.s.level = 3;
    const i = g.s.freeRoads[0], money = g.s.money;
    g.placeRoad(i, ROAD.MAIN);
    expect(g.s.money).toBe(money - (COST.main - COST.road));
    g.erase(i);
    expect(g.s.money).toBe(money);
  });

  it('undo cannot turn the starter street into paid road', () => {
    const g = cozy(4711);
    const i = g.s.freeRoads[0], money = g.s.money;
    g.pushUndo();
    g.erase(i);
    g.undo();
    expect(g.s.road[i]).toBeGreaterThan(0);
    g.erase(i);
    expect(g.s.money).toBe(money);
  });

  it('the starter street stays free after saving and loading', () => {
    const g = cozy(4711);
    const s2 = deserialize(JSON.parse(JSON.stringify(serialize(g.s))));
    expect(s2.freeRoads).toEqual(g.s.freeRoads);
  });

  it('clearing a tree costs the same fee as building a road on it', () => {
    const g = cozy(4711);
    const i = find(g, (k) => g.s.ter[k] === TER.TREE);
    const money = g.s.money, toasts: string[] = [];
    g.on((e) => { if (e.type === 'toast') toasts.push(`${e.key} ${e.params?.n}`); });
    expect(g.erase(i)).toBe(true);
    expect(g.s.money).toBe(money - COST.clearTree);
    // the eraser is otherwise free, so a single tap says what it cost
    expect(toasts).toEqual([`toast.treeFee ${COST.clearTree}`]);
    const j = find(g, (k) => g.s.ter[k] === TER.TREE);
    g.s.money = 1;
    expect(g.erase(j)).toBe(false);
    expect(g.s.ter[j]).toBe(TER.TREE);
    // in the sandbox it stays free and quiet
    const sb = sandbox(4711), quiet: string[] = [];
    sb.on((e) => { if (e.type === 'toast') quiet.push(e.key); });
    expect(sb.erase(find(sb, (k) => sb.s.ter[k] === TER.TREE))).toBe(true);
    expect(quiet).toEqual([]);
  });
});

describe('statistics of the day', () => {
  it('survive saving and loading', () => {
    const g = cozy(4711);
    grow(g, 60);
    const before = g.todayStats();
    expect(before.trips).toBeGreaterThan(2);
    const g2 = reload(g);
    expect(g2.todayStats()).toEqual(before);
  });

  it('a day saved right after midnight is still recorded in full', () => {
    const g = cozy(4711);
    g.s.time = dayStart(3) + 0.2; // day 3 has just begun, the day change was not recorded yet
    g.s.stats.days = [{ day: 1, trips: 4, time: 40, deliveries: 0, mood: 70 }];
    g.s.stats.today = { day: 2, trips: 9, time: 90, deliveries: 1, modes: { car: 9, walk: 0, bus: 0, train: 0 }, visitors: 0 };
    const g2 = reload(g);
    secs(g2, 2);
    expect(g2.s.stats.days.map((d) => [d.day, d.trips])).toEqual([[1, 4], [2, 9]]);
    expect(g2.todayStats().day).toBe(3);
    expect(g2.s.stats.today.day).toBe(3);
  });

  it('stale or made-up totals are dropped', () => {
    const g = cozy(4711);
    g.s.stats.today = { day: 40, trips: 9, time: 90, deliveries: 1, modes: { car: 9, walk: 0, bus: 0, train: 0 }, visitors: 0 };
    const g2 = reload(g);
    expect(g2.todayStats().trips).toBe(0);
  });
});

describe('four seasons badge', () => {
  it('comes after a whole year, not at the start of winter', () => {
    const g = cozy(4711);
    const seasons = ACHIEVEMENTS.find((a) => a.id === 'seasons')!;
    g.s.time = dayStart(10);
    expect(g.season()).toBe(3);
    expect(seasons.value(g)).toBeLessThan(seasons.target);
    expect(checkAchievements(g)).not.toContain('seasons');
    g.s.time = dayStart(12) + DAY * 0.9;
    expect(checkAchievements(g)).not.toContain('seasons');
    g.s.time = dayStart(13);
    expect(checkAchievements(g)).toContain('seasons');
  });
});

describe('level-ups', () => {
  it('a huge heart count cannot trigger thousands of level-ups at once', () => {
    const g = sandbox(4711);
    autoConnect(g);
    g.flush();
    g.s.trips = 1e9;
    const t0 = performance.now();
    let n = 0;
    while (g.s.trips === 1e9 && n++ < 3000) g.tick(1 / 30);
    expect(g.s.trips).toBe(1e9 + 1);
    expect(g.s.level).toBeLessThanOrEqual(4);
    expect(performance.now() - t0).toBeLessThan(3000);
  });
});
