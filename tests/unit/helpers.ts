import { KIND, ROAD, TER } from '../../src/core/constants';
import { createGame, type Game } from '../../src/core/game';
import type { MapSize, MapType } from '../../src/core/constants';
import type { Building, Inv, InvKey } from '../../src/core/types';
import { needRoad } from '../../src/core/werkhof';

/** A sandbox village; `rail: false` leaves out the regional railway (for tests of road traffic alone). */
export function sandbox(seed: number, mapType: MapType = 'river', size: MapSize = 'S', rail = true): Game {
  return createGame({ seed, mapType, size, sandbox: true, portrait: false, rail });
}

/** A Dorfjahr village whose places never run out of patience. */
export function yearGame(seed: number, mapType: MapType = 'river', size: MapSize = 'S'): Game {
  const g = createGame({ mode: 'year', seed, mapType, size, portrait: false });
  g.noPatience = true;
  return g;
}

/** Lifts the fog of a Dorfjahr from the whole map. */
export function noFog(g: Game): void {
  g.s.yr!.bounds = [0, 0, g.s.cols - 1, g.s.rows - 1];
}

/** Puts pieces into the Werkhof of a Dorfjahr. */
export function give(g: Game, pieces: Partial<Inv>): void {
  for (const [k, n] of Object.entries(pieces)) g.s.yr!.inv[k as InvKey] += n;
}

/** Lays a straight road from (x0,y0) to (x1,y1) through buildable tiles. */
export function lay(g: Game, x0: number, y0: number, x1: number, y1: number, bridges = false): void {
  const dx = Math.sign(x1 - x0), dy = Math.sign(y1 - y0);
  let prev = -1;
  for (let x = x0, y = y0; ; x += dx, y += dy) {
    const i = g.I(x, y);
    const ok = g.bld[i] < 0 && g.s.ter[i] !== TER.ROCK && (bridges || g.s.ter[i] !== TER.WATER);
    if (ok && g.placeRoad(i, ROAD.LOCAL)) {
      if (prev >= 0) g.link(prev, i);
      prev = i;
    } else prev = -1;
    if (x === x1 && y === y1) break;
  }
}

/**
 * Lays the shortest street from building a to building b (over water and through rock too, but not
 * across tracks), takes the Werkhof pieces it needs in a Dorfjahr, and updates the network.
 * Returns the street's tiles from a to b.
 */
export function connect(g: Game, a: Building, b: Building): number[] {
  const S = g.s;
  const ok = (i: number) => !S.rail[i] && (S.road[i] > 0 || (g.bld[i] < 0 && S.ter[i] !== TER.PARK));
  // the entrance can only be reached from the map side
  const sides = (x: Building) => (x.t === 'gate' ? [g.gateDir(x)] : [0, 1, 2, 3]);
  const ends = (x: Building) => (x.door >= 0 ? [g.doorT(x)] : sides(x).map((d) => g.nb(g.I(x.x, x.y), d)).filter((i) => i >= 0 && ok(i)));
  const goal = new Set(ends(b)), q = ends(a), prev = new Map<number, number>(q.map((i) => [i, -1]));
  let end = -1;
  for (let h = 0; h < q.length && end < 0; h++) {
    const u = q[h];
    if (goal.has(u)) { end = u; break; }
    for (let d = 0; d < 4; d++) {
      const v = g.nb(u, d);
      if (v >= 0 && !prev.has(v) && ok(v)) { prev.set(v, u); q.push(v); }
    }
  }
  if (end < 0) throw new Error(`no way from ${a.t} ${a.id} to ${b.t} ${b.id}`);
  const path: number[] = [];
  for (let u = end; u >= 0; u = prev.get(u)!) path.unshift(u);
  for (const i of path) {
    const k = S.yr ? needRoad(g, i, ROAD.LOCAL) : null;
    if (k) give(g, { [k]: 1 });
    if (!g.placeRoad(i)) throw new Error(`cannot build on tile ${i}`);
  }
  for (let k = 1; k < path.length; k++) g.link(path[k - 1], path[k]);
  // also when every tile was street already: a building just placed beside it gets its door
  g.netDirty = true;
  g.flush();
  return path;
}

/** A street grid every third row/column on the start side of the map. */
export function grid(g: Game, maxX: number): void {
  const [sx, sy] = g.s.start;
  for (let y = 1; y < g.s.rows - 1; y++) if ((y - sy) % 3 === 0) lay(g, 1, y, maxX, y);
  for (let x = 1; x < maxX; x++) if ((x - sx) % 3 === 0) lay(g, x, 1, x, g.s.rows - 2);
}

export function convertCrossings(g: Game, kind: number): number {
  let n = 0;
  for (let i = 0; i < g.s.road.length; i++) {
    if (g.s.road[i] && g.rdeg(i) >= 4) {
      if (kind === KIND.ROUNDABOUT) g.toggleKreisel(i);
      else g.placeLight(i);
      n++;
    }
  }
  return n;
}

export interface RunResult { trips: number; jams: number; houses: number; ratio: number }

export function run(g: Game, seconds: number): RunResult {
  const seen = new Set<string>();
  let jams = 0;
  const trips0 = g.s.trips;
  for (let sec = 0; sec < seconds; sec++) {
    for (let k = 0; k < 30; k++) {
      g.tick(1 / 30);
      for (const c of g.cars) {
        if (c.stuck > 15.9) {
          const key = `${c.id}:${Math.floor(g.s.time / 20)}`;
          if (!seen.has(key)) { seen.add(key); jams++; }
        }
      }
    }
    g.flush();
  }
  return {
    trips: g.s.trips - trips0,
    jams,
    houses: g.houses().length,
    ratio: g.tripStat.n ? g.tripStat.r / g.tripStat.n : 0,
  };
}

/** Connects every building without a driveway to the nearest street, like a hurried player (who pays for it, or uses pieces in a Dorfjahr). */
export function autoConnect(g: Game, skipGate = false): void {
  const S = g.s, gate = g.gate();
  // with skipGate the entrance stays unconnected: no road on its entry tile either
  const keep = skipGate && gate ? g.nb(g.I(gate.x, gate.y), g.gateDir(gate)) : -1;
  for (const b of S.b) {
    if (b.door >= 0 || (skipGate && b.t === 'gate')) continue;
    const bridges = g.unlocked('bridge');
    const ok = (i: number) => i !== keep && g.bld[i] < 0 && S.ter[i] !== TER.ROCK && (bridges || S.ter[i] !== TER.WATER);
    const nbs = (i: number) => [0, 1, 2, 3].map((d) => g.nb(i, d)).filter((j) => j >= 0);
    const bi = g.I(b.x, b.y);
    const starts = b.t === 'gate' ? [g.nb(bi, g.gateDir(b))] : nbs(bi);
    const prev = new Map<number, number>(), q: number[] = [];
    // tracks are crossed straight over (a level crossing), never followed
    const railOK = (v: number, d: number) => S.ter[v] === TER.GRASS && !S.stop[v] && !S.portals.includes(v)
      && !(S.rconn[v] & (d & 1 ? 10 : 5)) && (!S.road[v] || !(S.conn[v] & (d & 1 ? 5 : 10)));
    for (const s of starts) if (s >= 0 && ok(s) && !S.rail[s]) { prev.set(s, -1); q.push(s); }
    let end = -1;
    for (let h = 0; h < q.length && end < 0; h++) {
      const u = q[h];
      if (S.road[u] && S.conn[u] && !S.rail[u]) { end = u; break; }
      for (let d = 0; d < 4; d++) {
        const v = g.nb(u, d);
        if (v < 0 || !ok(v) || prev.has(v)) continue;
        if (!S.rail[v]) { prev.set(v, u); q.push(v); continue; }
        const w = g.nb(v, d);
        if (!railOK(v, d) || w < 0 || !ok(w) || S.rail[w] || prev.has(w)) continue;
        prev.set(v, u);
        prev.set(w, v);
        q.push(w);
      }
    }
    if (end < 0) continue;
    const path: number[] = [];
    for (let u = end; u >= 0; u = prev.get(u)!) path.push(u);
    let cost = 0;
    for (const i of path) if (!S.road[i]) cost += S.ter[i] === TER.WATER ? 40 : 12;
    if (S.mode === 'cozy' && S.money < cost + 20) continue;
    for (let k = 0; k < path.length; k++) { g.placeRoad(path[k], ROAD.LOCAL); if (k) g.link(path[k - 1], path[k]); }
  }
}

/** Plays `seconds` of game time and connects new buildings every 5 s (the gate too, unless skipGate). */
export function grow(g: Game, seconds: number, each?: (sec: number) => void, skipGate = false): void {
  for (let sec = 0; sec < seconds; sec++) {
    for (let k = 0; k < 30; k++) g.tick(1 / 30);
    if (sec % 5 === 0) autoConnect(g, skipGate);
    g.flush();
    each?.(sec);
  }
}

/**
 * A hurried Dorfjahr player: takes slip A of an open vote and links every building without a
 * driveway to the nearest street, inside the bounds and around the Baugespann, over water and
 * through rock only where land is much longer. Pieces the Werkhof lacks are put in first.
 */
export function autoYear(g: Game): void {
  const S = g.s;
  if (S.yr?.vote) g.vote('a');
  let built = false;
  for (const b of S.b) {
    if (b.door >= 0) continue;
    const path = yearWay(g, b);
    if (!path) continue;
    for (let k = 0; k < path.length; k++) {
      const i = path[k];
      if (!S.road[i]) {
        const need = needRoad(g, i, ROAD.LOCAL);
        if (need && g.free(need) < 1) give(g, { [need]: 1 });
        if (!g.placeRoad(i)) throw new Error(`autoYear cannot build on tile ${i}`);
        built = true;
      }
      if (k) g.link(path[k - 1], i);
    }
  }
  if (built) g.flush();
}

/** The cheapest way from building b to a linked street (water and rock count 4 tiles), from b's side; null if there is none. */
function yearWay(g: Game, b: Building): number[] | null {
  const S = g.s, N = S.ter.length;
  const ok = (i: number) => i >= 0 && g.inBounds(i) && g.bld[i] < 0 && !g.isStake(i) && S.ter[i] !== TER.PARK;
  const step = (i: number) => (!S.road[i] && (S.ter[i] === TER.WATER || S.ter[i] === TER.ROCK) ? 4 : 1);
  // tracks are crossed straight over (a level crossing), never followed
  const railOK = (v: number, d: number) => S.ter[v] === TER.GRASS && !S.stop[v] && !S.portals.includes(v)
    && !(S.rconn[v] & (d & 1 ? 10 : 5)) && (!S.road[v] || !(S.conn[v] & (d & 1 ? 5 : 10)));
  const cost = new Array<number>(N).fill(Infinity), prev = new Int32Array(N).fill(-1), via = new Int32Array(N).fill(-1);
  const queue: number[][] = [];
  const push = (i: number, c: number, from: number, over = -1) => {
    if (c >= cost[i]) return;
    cost[i] = c;
    prev[i] = from;
    via[i] = over;
    (queue[c] ??= []).push(i);
  };
  const bi = g.I(b.x, b.y);
  for (const d of b.t === 'gate' ? [g.gateDir(b)] : [0, 1, 2, 3]) {
    const s = g.nb(bi, d);
    if (ok(s) && !S.rail[s]) push(s, step(s), -1);
  }
  for (let c = 0; c < queue.length; c++) {
    for (const u of queue[c] ?? []) {
      if (cost[u] !== c) continue;
      if (S.road[u] && S.conn[u] && !S.rail[u]) {
        const path: number[] = [];
        for (let x = u; x >= 0; x = prev[x]) { path.unshift(x); if (via[x] >= 0) path.unshift(via[x]); }
        return path;
      }
      for (let d = 0; d < 4; d++) {
        const v = g.nb(u, d);
        if (!ok(v)) continue;
        if (!S.rail[v]) { push(v, c + step(v), u); continue; }
        const w = g.nb(v, d);
        if (railOK(v, d) && ok(w) && !S.rail[w]) push(w, c + 1 + step(w), u, v);
      }
    }
  }
  return null;
}
