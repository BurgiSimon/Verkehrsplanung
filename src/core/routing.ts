import { DX, DY, KIND, MAIN_SPEED, OPP, ROAD, type ServiceType } from './constants';
import type { Game } from './game';
import type { Building } from './types';

export type HeapItem = [number, number];

export function hpush(h: HeapItem[], it: HeapItem): void {
  h.push(it);
  let i = h.length - 1;
  while (i > 0) {
    const p = (i - 1) >> 1;
    if (h[p][0] <= h[i][0]) break;
    [h[p], h[i]] = [h[i], h[p]];
    i = p;
  }
}

export function hpop(h: HeapItem[]): HeapItem {
  const top = h[0], last = h.pop()!;
  if (h.length) {
    h[0] = last;
    let i = 0;
    for (;;) {
      const l = 2 * i + 1, r = l + 1;
      let m = i;
      if (l < h.length && h[l][0] < h[m][0]) m = l;
      if (r < h.length && h[r][0] < h[m][0]) m = r;
      if (m === i) break;
      [h[m], h[i]] = [h[i], h[m]];
      i = m;
    }
  }
  return top;
}

/** Cost of driving through tile v: base speed, junction delays, live traffic and remembered congestion. Closed tiles: Infinity. */
export function tileCost(g: Game, v: number): number {
  if (g.closed.has(v)) return Infinity;
  const k = g.s.kind[v], o = g.occ.get(v);
  let c = g.s.road[v] === ROAD.MAIN ? 1 / MAIN_SPEED : 1;
  c += k === KIND.ROUNDABOUT ? 0.3 : k === KIND.LIGHT ? 0.6 : g.rdeg(v) >= 3 ? 0.8 : g.deg(v) >= 3 ? 0.15 : 0;
  // level crossings: now and then the barriers are down
  if (g.s.rail[v] && k !== KIND.UNDER) c += g.xing.has(v) ? 2 : 0.4;
  if (o) c += o.length * 0.6;
  c += Math.min(2, g.heat[v] * 0.4);
  return c;
}

/**
 * Extra cost of turning around inside a plain junction: the U-turn crosses every other movement there
 * and holds up the whole junction, so drivers prefer going round the block when there is a way.
 * (Roundabouts are made for turning around.)
 */
const UTURN_COST = 2;

/** Direction to the right of a heading. */
const rightOf = (h: number): number => (h + 1) & 3;

/** A street tile with driveways but no real junction: "right in, right out" applies there. */
const isDrivewayStreet = (g: Game, u: number): boolean => !g.ctl(u) && g.rdeg(u) < 3 && g.deg(u) >= 3;

/**
 * May a vehicle that entered tile u through edge `ein` leave through road edge `d`?
 * Junctions allow everything (their admission control sorts out conflicts). On streets,
 * vehicles leave driveways turning right and only turn around at dead ends.
 */
export function moveOK(g: Game, u: number, ein: number, d: number): boolean {
  const S = g.s;
  if (g.ctl(u) || g.rdeg(u) >= 3) return true;
  if (!((S.conn[u] >> ein) & 1)) {
    if (g.deg(u) < 3) return true;
    const r = rightOf(OPP(ein));
    return d === r || !((S.conn[u] >> r) & 1);
  }
  if (d === ein) return g.rdeg(u) === 1;
  return true;
}

/** May a vehicle that entered tile t through `ein` turn into the building on edge `fout`? */
export function finalOK(g: Game, t: number, ein: number, fout: number): boolean {
  if (!isDrivewayStreet(g, t)) return true;
  const from = (fout + 1) & 3; // arriving from this edge makes the turn a right turn
  return ein === from || !((g.s.conn[t] >> from) & 1);
}

export interface Search { dist: Float64Array; prev: Int32Array }

/** Dijkstra over (tile, entry edge) states, starting on tile `src` entered through `ein`. */
export function search(g: Game, src: number, ein: number): Search {
  const N = g.s.cols * g.s.rows * 4;
  const dist = new Float64Array(N).fill(Infinity), prev = new Int32Array(N).fill(-1);
  const s0 = src * 4 + ein;
  const h: HeapItem[] = [[0, s0]];
  dist[s0] = 0;
  while (h.length) {
    const [d, st] = hpop(h);
    if (d > dist[st]) continue;
    const u = st >> 2, e = st & 3, m = g.s.conn[u];
    for (let k = 0; k < 4; k++) {
      if (!((m >> k) & 1) || !moveOK(g, u, e, k)) continue;
      const v = u + DX[k] + DY[k] * g.s.cols, ns = v * 4 + OPP(k);
      const w = d + tileCost(g, v) + (k === e && g.mustStop(u) ? UTURN_COST : 0);
      if (w < dist[ns]) { dist[ns] = w; prev[ns] = st; hpush(h, [w, ns]); }
    }
  }
  return { dist, prev };
}

/** Best arrival state at tile t that can turn into a building on edge fout, or -1. */
export function bestArrival(g: Game, S: Search, t: number, fout: number): number {
  let best = -1, bd = Infinity;
  for (let e = 0; e < 4; e++) {
    const st = t * 4 + e, d = S.dist[st];
    if (d < bd && finalOK(g, t, e, fout)) { bd = d; best = st; }
  }
  return best;
}

/** Tile sequence from the search start to state `st`. */
export function tilesTo(S: Search, st: number): number[] {
  const p: number[] = [];
  for (let u = st; u >= 0; u = S.prev[u]) p.push(u >> 2);
  return p.reverse();
}

export interface Plan { route: number[]; sein: number; fout: number }

export function plan(g: Game, from: Building, to: Building): Plan | null {
  if (from.door < 0 || to.door < 0) return null;
  const sein = OPP(from.door), fout = OPP(to.door);
  const S = search(g, g.doorT(from), sein);
  const st = bestArrival(g, S, g.doorT(to), fout);
  if (st < 0) return null;
  return { route: tilesTo(S, st), sein, fout };
}

/** Routes from one building to many others, sharing a single search. */
export function planFrom(g: Game, from: Building): (to: Building) => Plan | null {
  if (from.door < 0) return () => null;
  const sein = OPP(from.door), S = search(g, g.doorT(from), sein);
  return (to) => {
    if (to.door < 0) return null;
    const fout = OPP(to.door), st = bestArrival(g, S, g.doorT(to), fout);
    return st < 0 ? null : { route: tilesTo(S, st), sein, fout };
  };
}

export interface TripPlan extends Plan { dest: Building; cost: number }

/** Nearest reachable building among `dests` (by travel cost). */
export function planTripTo(g: Game, h: Building, dests: Building[]): TripPlan | null {
  if (h.door < 0 || !dests.length) return null;
  const sein = OPP(h.door);
  const S = search(g, g.doorT(h), sein);
  let best: Building | null = null, bst = -1, bd = Infinity;
  for (const b of dests) {
    if (b.door < 0 || b === h) continue;
    const st = bestArrival(g, S, g.doorT(b), OPP(b.door));
    if (st >= 0 && S.dist[st] < bd) { bd = S.dist[st]; best = b; bst = st; }
  }
  if (!best) return null;
  return { route: tilesTo(S, bst), dest: best, sein, fout: OPP(best.door), cost: bd };
}

/** Nearest reachable building of the given service (by travel cost). */
export function planTrip(g: Game, h: Building, serv: ServiceType): TripPlan | null {
  return planTripTo(g, h, g.s.b.filter((b) => b.t === serv));
}

/**
 * Route for a bus from tile `src` (entered through `ein`) to the stop on tile `stop`, where it halts
 * on the way straight through. `fout` is the exit straight on.
 */
export function planToStop(g: Game, src: number, ein: number, stop: number): Plan | null {
  const S = search(g, src, ein);
  let best = -1, bd = Infinity;
  for (let e = 0; e < 4; e++) {
    if (!((g.s.conn[stop] >> e) & 1) || !((g.s.conn[stop] >> OPP(e)) & 1)) continue;
    const st = stop * 4 + e;
    // the stop tile itself is the start: only a route that comes back to it counts
    if (stop === src && e === ein) continue;
    if (S.dist[st] < bd) { bd = S.dist[st]; best = st; }
  }
  if (best < 0) return null;
  return { route: tilesTo(S, best), sein: ein, fout: OPP(best & 3) };
}
