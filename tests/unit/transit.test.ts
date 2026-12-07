import { describe, expect, it } from 'vitest';
import { BUS, DAY, KIND, ROAD, STOP, TER } from '../../src/core/constants';
import { Game, capOf, createGame } from '../../src/core/game';
import { MISSIONS, checkMission, goalValue, missionDef, setupMission } from '../../src/core/missions';
import { checkQuests, questProgress } from '../../src/core/quests';
import { mainStations } from '../../src/core/rail';
import { deserialize, serialize } from '../../src/core/save';
import { createLine, deleteLine, lineProblem, linked, setLineLoop, setLineVehicles } from '../../src/core/transit';
import { grid, sandbox } from './helpers';

const tick = (g: Game, sec: number, each?: () => void) => {
  for (let k = 0; k < sec * 30; k++) { g.tick(1 / 30); if (each && k % 10 === 0) each(); }
  g.flush();
};
const xy = (g: Game, i: number): [number, number] => [i % g.s.cols, Math.floor(i / g.s.cols)];
const dist = (g: Game, i: number, x: number, y: number) => { const [a, b] = xy(g, i); return Math.abs(a - x) + Math.abs(b - y); };

/** A grown sandbox village with a street grid (no railway). */
function village(seed = 707): Game {
  const g = sandbox(seed, 'river', 'M', false);
  grid(g, 20);
  for (let k = 0; k < 4; k++) g.levelUp();
  g.flush();
  tick(g, DAY);
  return g;
}

/** Bus stops next to the shops and among the homes, all on one street network. */
function busStops(g: Game): number[] {
  const spots: number[] = [];
  for (let i = 0; i < g.s.road.length; i++) if (g.s.road[i] && !g.stopProblem(i)) spots.push(i);
  const targets = [...g.s.b.filter((b) => b.t !== 'house' && b.t !== 'gate' && b.t !== 'work' && b.door >= 0), ...g.houses().filter((_, k) => k % 4 === 0)];
  const pick: number[] = [];
  for (const b of targets) {
    const best = spots.filter((i) => !pick.includes(i) && (!pick.length || linked(g, 'bus', pick[0], i))).sort((p, q) => dist(g, p, b.x, b.y) - dist(g, q, b.x, b.y))[0];
    if (best !== undefined && dist(g, best, b.x, b.y) <= 3 && pick.every((j) => dist(g, j, ...xy(g, best)) >= 3)) pick.push(best);
  }
  return pick;
}

describe('bus stops and lines', () => {
  it('stops go on straight streets only', () => {
    const g = village();
    const S = g.s;
    const grass = S.ter.findIndex((t, i) => t === TER.GRASS && !S.road[i] && g.bld[i] < 0);
    expect(g.stopProblem(grass)).toBe('toast.stopRoad');
    const junction = S.road.findIndex((r, i) => r > 0 && g.rdeg(i) >= 3);
    expect(g.stopProblem(junction)).toBe('toast.stopStraight');
    const straight = S.road.findIndex((r, i) => r > 0 && !g.stopProblem(i));
    const money = S.money;
    expect(g.placeStop(straight, STOP.BUS)).toBe('ok');
    expect(g.placeStop(straight, STOP.BUS)).toBe('exists');
    expect(S.stop[straight]).toBe(STOP.BUS);
    // sandbox: free; a stop keeps the street straight (no side street can join it)
    expect(S.money).toBe(money);
    expect(g.erase(straight)).toBe(true);
    expect(S.stop[straight]).toBe(0);
    expect(S.road[straight]).toBeGreaterThan(0);
  });

  it('explains why a line cannot open', () => {
    const g = village();
    const stops = busStops(g);
    for (const i of stops) g.placeStop(i, STOP.BUS);
    expect(lineProblem(g, 'bus', stops.slice(0, 1))).toBe('toast.lineShort');
    expect(lineProblem(g, 'bus', [stops[0], stops[0]])).toBe('toast.lineShort');
    expect(lineProblem(g, 'rail', stops.slice(0, 2))).toBe('toast.lineStops');
    expect(lineProblem(g, 'bus', stops.slice(0, 3))).toBe('');
  });

  it('buses carry people, never more than fit, and closing a line drops them safely', () => {
    const g = village();
    const stops = busStops(g);
    expect(stops.length).toBeGreaterThanOrEqual(4);
    for (const i of stops) expect(g.placeStop(i, STOP.BUS)).toBe('ok');
    const l = createLine(g, 'bus', stops, false)!;
    expect(l).toBeTruthy();
    expect(setLineVehicles(g, l, 3)).toBe(true);
    tick(g, 2);
    expect(g.cars.filter((c) => c.kind === 'bus' && !c.dead)).toHaveLength(3);
    let most = 0;
    tick(g, DAY * 4, () => { for (const c of g.cars) if (c.kind === 'bus') most = Math.max(most, c.pax.length); });
    expect(g.s.stats.busRides).toBeGreaterThan(5);
    expect(most).toBeLessThanOrEqual(BUS.cap);
    // a loop and back again keeps running
    setLineLoop(g, l, true);
    tick(g, 20);
    setLineLoop(g, l, false);
    tick(g, 20);
    deleteLine(g, l);
    tick(g, 5);
    expect(g.cars.some((c) => c.kind === 'bus' && !c.dead)).toBe(false);
    expect(g.pax.every((p) => !p.veh || !('dead' in p.veh) || !p.veh.dead)).toBe(true);
    // people who were waiting or riding walk on and the village keeps going
    tick(g, 60);
    expect(g.s.lines).toHaveLength(0);
  }, 60_000);
});

describe('railway', () => {
  it('has a main line with portals; it cannot be torn up', () => {
    const g = sandbox(808, 'river', 'M', true);
    const S = g.s;
    expect(S.portals.length).toBe(2);
    const main = S.rmain.findIndex((m, i) => m > 0 && !S.road[i]);
    expect(main).toBeGreaterThanOrEqual(0);
    expect(g.erase(main)).toBe(false);
    expect(S.rail[main]).toBe(1);
  });

  it('a station on the main line brings regional trains that stop and bring visitors', () => {
    const g = sandbox(808, 'river', 'M', true);
    const S = g.s;
    const st = S.rmain.findIndex((m, i) => m > 0 && !g.stationProblem(i));
    expect(st).toBeGreaterThanOrEqual(0);
    expect(g.placeStop(st, STOP.STATION)).toBe('ok');
    expect(mainStations(g)).toEqual([st]);
    let dwelled = false;
    tick(g, 200, () => { if (g.trains.some((tr) => tr.kind === 'regio' && tr.st === 'dwell')) dwelled = true; });
    expect(dwelled).toBe(true);
    // through trains never stop
    expect(g.trains.every((tr) => tr.kind !== 'ir' || tr.st === 'run')).toBe(true);
  }, 30_000);

  it('roads cross tracks only straight; barriers close for a train', () => {
    const g = sandbox(808, 'river', 'M', true);
    const S = g.s;
    // a straight main line tile with grass on both sides of the crossing street
    const C = S.cols;
    const x = S.rmain.findIndex((m, i) => {
      if (!m || S.road[i] || S.stop[i] || S.portals.includes(i) || S.ter[i] !== TER.GRASS) return false;
      const vert = (S.rconn[i] & 5) === 5;
      const [a, b] = vert ? [i - 1, i + 1] : [i - C, i + C];
      return (S.rconn[i] === 5 || S.rconn[i] === 10) && [a, b].every((j) => j >= 0 && j < S.ter.length && S.ter[j] === TER.GRASS && g.bld[j] < 0 && !S.rail[j] && !S.road[j]);
    });
    expect(x).toBeGreaterThanOrEqual(0);
    const vert = (S.rconn[x] & 5) === 5;
    const [a, b] = vert ? [x - 1, x + 1] : [x - C, x + C];
    for (const i of [a, x, b]) expect(g.placeRoad(i, ROAD.LOCAL)).toBe(true);
    expect(g.link(a, x)).toBe(true);
    expect(g.link(x, b)).toBe(true);
    expect(g.isXing(x)).toBe(true);
    // a road along the track is refused
    const along = vert ? x - C : x - 1;
    if (S.rail[along] && !S.road[along] && S.ter[along] === TER.GRASS) {
      g.placeRoad(along, ROAD.LOCAL);
      expect(g.link(x, along)).toBe(false);
    }
    let closed = 0;
    tick(g, 120, () => { closed = Math.max(closed, g.barrier.get(x) ?? 0); });
    expect(closed).toBeGreaterThan(0.9);
    // an overpass: no barriers any more
    expect(g.toggleUnder(x)).toBe(true);
    expect(S.kind[x]).toBe(KIND.UNDER);
    expect(g.isXing(x)).toBe(false);
  }, 30_000);
});

describe('people and capacity', () => {
  it('shops never hold more customers than places; homes have people', () => {
    const g = village(909);
    let over = 0, queued = 0;
    tick(g, DAY * 2, () => {
      for (const b of g.s.b) {
        if (b.t === 'house' || b.t === 'gate') continue;
        if (b.vis > capOf(b)) over++;
        queued = Math.max(queued, b.queue.length);
      }
    });
    expect(over).toBe(0);
    for (const h of g.houses()) {
      expect(h.pop).toBeGreaterThanOrEqual(1);
      expect(h.cars).toBeGreaterThanOrEqual(0);
    }
    const st = g.s.stats;
    expect(st.today.modes.car + st.days.reduce((a, d) => a + (d.modes?.car ?? 0), 0)).toBeGreaterThan(0);
    expect(st.walks).toBeGreaterThan(0);
  }, 60_000);

  it('workplaces get staff and people commute', () => {
    const g = village(1010);
    const works = g.s.b.filter((b) => b.t === 'work');
    expect(works.length).toBeGreaterThan(0);
    expect(g.houses().some((h) => h.jobs.some((j) => j >= 0))).toBe(true);
    tick(g, DAY * 2);
    expect(g.s.stats.commutes).toBeGreaterThan(0);
  }, 60_000);
});

describe('missions and quests', () => {
  it('a mission starts at its level, counts from its start and gives stars', () => {
    const def = missionDef('kreisel')!;
    const g = createGame({ mapType: def.map, size: def.size, seed: def.seed, sandbox: false, portrait: false });
    setupMission(g, def);
    const m = g.s.mission!;
    expect(g.s.level).toBe(def.level);
    expect(g.s.money).toBe(def.money);
    expect(goalValue(g, { k: 'trips', n: 1 })).toBe(0);
    g.s.trips += 50;
    expect(goalValue(g, { k: 'trips', n: 1 })).toBe(50);
    let ended: { done: boolean; stars: number } | null = null;
    g.on((e) => { if (e.type === 'mission') ended = { done: e.done, stars: e.stars }; });
    checkMission(g);
    expect(ended).toBeNull();
    // two roundabouts on any junctions
    let n = 0;
    for (let i = 0; i < g.s.road.length && n < 2; i++) if (g.s.road[i]) { g.s.kind[i] = KIND.ROUNDABOUT; n++; }
    checkMission(g);
    expect(m.done).toBe(true);
    expect(ended).toEqual({ done: true, stars: 3 });
  });

  it('a mission fails when time runs out', () => {
    const def = MISSIONS[1];
    const g = createGame({ mapType: def.map, size: def.size, seed: def.seed, sandbox: false, portrait: false });
    setupMission(g, def);
    g.s.time += DAY * (def.days + 0.1);
    checkMission(g);
    expect(g.s.mission!.failed).toBe(true);
  });

  it('every mission map can be set up', () => {
    for (const def of MISSIONS) {
      const g = createGame({ mapType: def.map, size: def.size, seed: def.seed, sandbox: false, portrait: false });
      setupMission(g, def);
      expect(g.s.mission?.id).toBe(def.id);
      expect(g.s.b.some((b) => b.t === 'house')).toBe(true);
    }
  });

  it('a finished quest pays its reward', () => {
    const g = createGame({ seed: 4, mapType: 'river', size: 'S', sandbox: false, portrait: false });
    g.s.tutorial = -1;
    g.s.quests.push({ id: 1, k: 'trips', target: 5, prog: 0, reward: 77, until: g.dayN() + 2, b: -1, base: g.s.trips });
    const q = g.s.quests[0];
    expect(questProgress(g, q)).toBe(0);
    g.s.trips += 5;
    const money = g.s.money;
    checkQuests(g);
    expect(g.s.quests).toHaveLength(0);
    expect(g.s.money).toBe(money + 77);
    expect(g.s.stats.quests).toBe(1);
  });
});

describe('saves with transit', () => {
  it('round-trips tracks, stations, stops, lines, quests and the mission', () => {
    const g = village(1111);
    const stops = busStops(g).slice(0, 4);
    for (const i of stops) g.placeStop(i, STOP.BUS);
    const l = createLine(g, 'bus', stops, false)!;
    setLineVehicles(g, l, 2);
    g.s.quests.push({ id: 3, k: 'walk', target: 9, prog: 0, reward: 50, until: 9, b: -1, base: 1 });
    tick(g, 60);
    const s2 = deserialize(JSON.parse(JSON.stringify(serialize(g.s))));
    expect(Array.from(s2.stop)).toEqual(Array.from(g.s.stop));
    expect(Array.from(s2.rail)).toEqual(Array.from(g.s.rail));
    expect(s2.lines.map((x) => [x.id, x.mode, x.stops, x.loop, x.n])).toEqual(g.s.lines.map((x) => [x.id, x.mode, x.stops, x.loop, x.n]));
    expect(s2.quests).toHaveLength(1);
    expect(s2.stats.busRides).toBe(g.s.stats.busRides);
    expect(s2.b.map((b) => [b.pop, b.cars, b.lvl])).toEqual(g.s.b.map((b) => [b.pop, b.cars, b.lvl]));
    // the loaded village runs on, with its buses back on the line
    const g2 = new Game(s2);
    tick(g2, 30);
    expect(g2.cars.filter((c) => c.kind === 'bus' && !c.dead)).toHaveLength(2);
  }, 60_000);
});
