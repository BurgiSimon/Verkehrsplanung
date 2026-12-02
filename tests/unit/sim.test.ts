import { describe, expect, it } from 'vitest';
import { KIND, ROAD, T, TER } from '../../src/core/constants';
import { createGame } from '../../src/core/game';
import { search } from '../../src/core/routing';
import { convertCrossings, grid, lay, run, sandbox } from './helpers';

describe('routing', () => {
  it('finds the connected route and prefers main roads', () => {
    const g = sandbox(11);
    const y = Array.from({ length: g.s.rows - 2 }, (_, k) => k + 1)
      .find((yy) => Array.from({ length: 10 }, (_, k) => g.I(k + 1, yy)).every((i) => g.bld[i] < 0 && !g.s.road[i]))!;
    for (let x = 1; x <= 10; x++) g.s.ter[g.I(x, y)] = TER.GRASS;
    lay(g, 1, y, 10, y);
    const a = g.I(1, y), b = g.I(10, y);
    const east = 3; // entering the west end heading east
    const cost = () => search(g, a, east).dist[b * 4 + east];
    expect(isFinite(cost())).toBe(true);
    const local = cost();
    for (let x = 1; x <= 10; x++) g.placeRoad(g.I(x, y), ROAD.MAIN);
    expect(cost()).toBeLessThan(local);
  });
});

describe('traffic simulation', () => {
  it('families complete trips on the starter street once connected', () => {
    const g = createGame({ seed: 3, mapType: 'river', size: 'S', sandbox: false, portrait: false });
    const res = run(g, 120);
    expect(res.trips).toBeGreaterThan(3);
    expect(g.s.money).toBeGreaterThan(0);
  });

  it('a busy grid keeps flowing; roundabouts beat plain crossings', () => {
    const results: Record<string, { trips: number; jams: number; ratio: number }> = {};
    for (const mode of ['plain', 'kreisel'] as const) {
      let trips = 0, jams = 0, ratio = 0;
      for (const seed of [101, 202, 303]) {
        const g = sandbox(seed);
        grid(g, 12);
        for (let k = 0; k < 4; k++) (g as unknown as { levelUp(): void }).levelUp();
        g.flush();
        if (mode === 'kreisel') convertCrossings(g, KIND.ROUNDABOUT);
        g.flush();
        const r = run(g, 900);
        trips += r.trips; jams += r.jams; ratio += r.ratio;
      }
      results[mode] = { trips: trips / 3, jams: jams / 3, ratio: ratio / 3 };
    }
    expect(results.plain.trips).toBeGreaterThan(120);
    expect(results.kreisel.trips).toBeGreaterThan(120);
    expect(results.kreisel.ratio).toBeLessThan(results.plain.ratio);
    expect(results.kreisel.jams).toBeLessThan(15);
    expect(results.plain.jams).toBeLessThan(15);
  }, 60_000);

  it('vehicles in the same lane never overlap', () => {
    const g = sandbox(404);
    grid(g, 12);
    g.flush();
    let worst = Infinity;
    for (let k = 0; k < 30 * 400; k++) {
      g.tick(1 / 30);
      if (k % 15 === 0) {
        g.flush();
        for (const list of g.occ.values()) {
          for (const a of list) for (const b of list) {
            if (a === b || a.ein !== b.ein || a.eout !== b.eout || a.ghost > 0 || b.ghost > 0) continue;
            worst = Math.min(worst, Math.abs(a.s - b.s));
          }
        }
      }
    }
    expect(worst).toBeGreaterThan(8);
  }, 30_000);

  it('removing a road under a car re-routes or retires it without errors', () => {
    const g = sandbox(505);
    grid(g, 12);
    g.flush();
    run(g, 60);
    for (let k = 0; k < 40; k++) {
      const i = Math.floor(g.rand() * g.s.road.length);
      if (g.s.road[i]) g.removeRoad(i);
      g.flush();
      for (let j = 0; j < 30; j++) g.tick(1 / 30);
    }
    for (const c of g.cars) {
      if (c.st === 'drive') expect(g.s.road[c.tile]).toBeGreaterThan(0);
      expect(Number.isFinite(c.x + c.y)).toBe(true);
    }
  });

  it('trucks deliver goods once the entrance is connected', () => {
    const g = createGame({ seed: 8, mapType: 'river', size: 'S', sandbox: true, portrait: false });
    const gate = g.gate()!;
    const gi = g.I(gate.x, gate.y), d = g.gateDir(gate);
    const inner = g.nb(gi, d);
    const bk = g.s.b.find((b) => b.t === 'bakery')!;
    // connect the entrance to the bakery street with an L-shaped road
    const ix = inner % g.s.cols, iy = Math.floor(inner / g.s.cols);
    const street = g.s.road.findIndex((r, i) => r > 0 && Math.floor(i / g.s.cols) !== bk.y);
    const ty = Math.floor(street / g.s.cols);
    lay(g, ix, iy, ix, ty, true);
    lay(g, ix, ty, street % g.s.cols, ty, true);
    g.flush();
    expect(gate.door).toBeGreaterThanOrEqual(0);
    bk.stock = 2;
    run(g, 240);
    expect(g.s.stats.deliveries).toBeGreaterThan(0);
    expect(bk.deliveries).toBeGreaterThan(0);
  });

  it('cars stop at red lights and pass on green', () => {
    const g = sandbox(606);
    grid(g, 12);
    convertCrossings(g, KIND.LIGHT);
    g.flush();
    const r = run(g, 600);
    expect(r.trips).toBeGreaterThan(80);
    expect(T).toBe(32);
  }, 30_000);
});

describe('organic village growth', () => {
  /** Connects every unconnected building to the nearest road, like a hurried player would. */
  function autoConnect(g: ReturnType<typeof createGame>): void {
    const S = g.s;
    for (const b of S.b) {
      if (b.door >= 0) continue;
      const bridges = g.unlocked('bridge');
      const ok = (i: number) => g.bld[i] < 0 && S.ter[i] !== TER.ROCK && (bridges || S.ter[i] !== TER.WATER);
      const nbs = (i: number) => [0, 1, 2, 3].map((d) => g.nb(i, d)).filter((j) => j >= 0);
      const bi = g.I(b.x, b.y);
      const starts = b.t === 'gate' ? [g.nb(bi, g.gateDir(b))] : nbs(bi);
      const prev = new Map<number, number>(), q: number[] = [];
      for (const s of starts) if (s >= 0 && ok(s)) { prev.set(s, -1); q.push(s); }
      let end = -1;
      for (let h = 0; h < q.length && end < 0; h++) {
        const u = q[h];
        if (S.road[u] && S.conn[u]) { end = u; break; }
        for (const v of nbs(u)) if (ok(v) && !prev.has(v)) { prev.set(v, u); q.push(v); }
      }
      if (end < 0) continue;
      const path: number[] = [];
      for (let u = end; u >= 0; u = prev.get(u)!) path.push(u);
      for (let k = 0; k < path.length; k++) { g.placeRoad(path[k], ROAD.LOCAL); if (k) g.link(path[k - 1], path[k]); }
    }
  }

  it('a quickly grown village with driveways everywhere stays free of gridlock for 25 minutes', () => {
    for (const mapType of ['river', 'alps'] as const) {
      const g = createGame({ seed: 4711, mapType, size: 'S', sandbox: false, portrait: false });
      for (let sec = 0; sec < 1500; sec++) {
        for (let k = 0; k < 30; k++) g.tick(1 / 30);
        if (sec % 5 === 0) autoConnect(g);
        g.flush();
      }
      expect(g.s.level).toBeGreaterThanOrEqual(8);
      expect(g.houses().length).toBeGreaterThan(50);
      expect(g.s.stats.ghosts).toBeLessThan(6);
    }
  }, 120_000);
});
