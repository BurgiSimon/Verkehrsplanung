/**
 * People: how families get about (car, on foot, by bus or train), the places at shops and
 * workplaces, and queues when a place is full.
 *
 * A trip by car is a Vehicle (traffic.ts). Everyone else is a Pax: they walk along the sidewalks,
 * wait at stops, ride buses and trains, and wait in line at busy shops.
 */
import {
  BUS, DX, DY, FARE, HOUR, HOUSE_COLORS, PATIENCE, RW, SERVICES, STOP, T, VMAX, WALK, WORK,
  type Mode, type Purpose,
} from './constants';
import { capOf, isOpen, isShop, sellsGoods } from './buildings';
import type { Game } from './game';
import type { Pt } from './geometry';
import { mainStations, regioRuns } from './rail';
import { hash, pick } from './rng';
import { plan, planTripTo } from './routing';
import { boardOK, lineCycle, lineInfos, rideTime, type LineInfo } from './transit';
import type { Building, Leg, Pax, Train, Vehicle, Visitor } from './types';
import { fulfilPin } from './year';

/** Distance of the sidewalk from the middle of the street. */
const SW = RW / 2 + 2.6;
/** Seconds someone waits at a stop before they give up on it. */
const STOP_PATIENCE = 50;
/** Furthest walk (tiles) someone takes when there is no other way. */
const WALK_MAX = 12;

export const isPax = (w: Visitor): w is Pax => 'legs' in w;

// ---------------------------------------------------------------- the walking network

const isStation = (g: Game, i: number) => g.s.stop[i] === STOP.STATION && !g.s.road[i];

/** Walking distances (tiles) from tile `src` along streets; stations are reached from the streets beside them. */
export function walkFrom(g: Game, src: number): Int16Array {
  const key = `w${src}`, hit = g.walkCache.get(key);
  if (hit) return hit;
  const S = g.s, D = new Int16Array(S.cols * S.rows).fill(-1), q = [src];
  D[src] = 0;
  for (let h = 0; h < q.length; h++) {
    const u = q[h];
    if (D[u] >= 24) break;
    const road = S.road[u] > 0;
    for (let d = 0; d < 4; d++) {
      const v = g.nb(u, d);
      if (v < 0 || D[v] >= 0) continue;
      if (road && (S.conn[u] >> d) & 1) { D[v] = D[u] + 1; q.push(v); }
      else if (road && isStation(g, v)) D[v] = D[u] + 1; // a platform: reached, not walked through
      else if (!road && u === src && S.road[v]) { D[v] = 1; q.push(v); }
    }
  }
  g.walkCache.set(key, D);
  return D;
}

/** Walking distance to a building's door, or -1. */
const bDist = (g: Game, D: Int16Array, b: Building): number => (b.door < 0 ? -1 : D[g.doorT(b)]);

/** Road (and platform) tiles from the source of D to tile t, both included. */
function tilePath(g: Game, D: Int16Array, t: number): number[] {
  const S = g.s, out = [t];
  let cur = t;
  for (let n = 0; D[cur] > 0 && n < 64; n++) {
    let next = -1;
    for (let d = 0; d < 4; d++) {
      const v = g.nb(cur, d);
      if (v < 0 || D[v] !== D[cur] - 1) continue;
      const linked = S.road[cur] && S.road[v] ? ((S.conn[cur] >> d) & 1) > 0 : true;
      if (linked) { next = v; break; }
    }
    if (next < 0) break;
    out.push(next);
    cur = next;
  }
  return out.reverse();
}

const centre = (g: Game, i: number): Pt => [(i % g.s.cols) * T + T / 2, Math.floor(i / g.s.cols) * T + T / 2];

/** In front of a building, on the way to its door. */
const front = (b: Building): Pt => [b.x * T + T / 2 + DX[b.door] * T * 0.34, b.y * T + T / 2 + DY[b.door] * T * 0.34];

/** One end of a walk: a building or a stop tile. */
type Spot = { b: Building } | { t: number };

const spotTile = (g: Game, s: Spot): number => ('b' in s ? g.doorT(s.b) : s.t);
const spotPt = (g: Game, s: Spot): Pt => ('b' in s ? front(s.b) : centre(g, s.t));

interface Walk { pts: Pt[]; cum: number[]; tiles: number }

/** The way on foot between two spots, along the sidewalks (keeping right). */
function walkWay(g: Game, from: Spot, to: Spot): Walk | null {
  if (('b' in from && from.b.door < 0) || ('b' in to && to.b.door < 0)) return null;
  const D = walkFrom(g, spotTile(g, from)), t = spotTile(g, to);
  if (D[t] < 0) return null;
  const tiles = tilePath(g, D, t), S = g.s;
  const pts: Pt[] = [spotPt(g, from)];
  for (let k = 0; k + 1 < tiles.length; k++) {
    const a = tiles[k], b = tiles[k + 1], d = g.dirTo(a, b), ca = centre(g, a), cb = centre(g, b);
    if (S.road[a] && S.road[b]) {
      const ox = -DY[d] * SW, oy = DX[d] * SW;
      pts.push([ca[0] + ox, ca[1] + oy], [cb[0] + ox, cb[1] + oy]);
    } else pts.push(ca, cb);
  }
  if (tiles.length === 1) { const c = centre(g, t); pts.push([c[0] + SW * 0.7, c[1] + SW * 0.7]); }
  pts.push(spotPt(g, to));
  const cum = [0];
  for (let k = 1; k < pts.length; k++) cum.push(cum[k - 1] + Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]));
  return { pts, cum, tiles: D[t] };
}

/** Walking distance from a building to a stop (a bus stop on the street or a station beside it). */
const stopDist = (D: Int16Array, stop: number): number => D[stop];

// ---------------------------------------------------------------- planning

export interface TransitPlan { legs: Leg[]; est: number; dest: Building; mode: 'bus' | 'train' }

/** Best trip by bus or train from building `from` to one of `dests` (walk, ride, walk). */
export function planTransit(g: Game, from: Building, dests: Building[]): TransitPlan | null {
  if (from.door < 0) return null;
  const infos = lineInfos(g);
  if (!infos.length) return null;
  const D0 = walkFrom(g, g.doorT(from));
  let best: TransitPlan | null = null;
  for (const b of dests) {
    if (b.door < 0 || b === from) continue;
    const Db = walkFrom(g, g.doorT(b));
    for (const L of infos) {
      const stops = [...new Set(L.cyc)];
      for (const a of stops) {
        const da = stopDist(D0, a);
        if (da < 0 || da > WALK.toStop) continue;
        for (const c of stops) {
          if (c === a) continue;
          const dc = stopDist(Db, c);
          if (dc < 0 || dc > WALK.toStop) continue;
          const ride = rideTime(L, a, c);
          if (!Number.isFinite(ride)) continue;
          // people check the timetable, so the wait is shorter than half the headway
          const est = ((da + dc) * T) / WALK.speed + L.headway / 3 + ride + 2;
          if (!best || est < best.est) {
            best = {
              est, dest: b, mode: L.mode,
              legs: [{ m: 'walk', line: -1, from: -1, to: a }, { m: 'ride', line: L.id, from: a, to: c }, { m: 'walk', line: -1, from: c, to: -1 }],
            };
          }
        }
      }
    }
  }
  return best;
}

/** Nearest station of the regional railway within walking distance of a building, or -1. */
export function stationNear(g: Game, b: Building, far = WALK.toStop + 2): number {
  if (b.door < 0 || !regioRuns(g)) return -1;
  const D = walkFrom(g, g.doorT(b));
  let best = -1, bd = far + 1;
  for (const s of mainStations(g)) {
    const d = stopDist(D, s);
    if (d >= 0 && d < bd) { bd = d; best = s; }
  }
  return best;
}

let paxId = 1e6;

function newPax(g: Game, home: Building, dest: Building, serv: Purpose, ext: 0 | 1 | 2, mode: Mode, legs: Leg[], ideal: number, wk: number): Pax {
  return {
    id: ++paxId, home, dest, serv, ext, ph: 'out', st: 'walk', mode, legs, li: 0, pts: [], cum: [], s: 0,
    x: home.x * T + T / 2, y: home.y * T + T / 2, stop: -1, to: -1, line: -1, veh: null, t: 0, tt: 0, ideal,
    paid: false, in: false, qd: false, wk, fare: 0, dead: false,
    color: ext ? pick(HOUSE_COLORS, g.rand) : home.c, pin: g.pinTag,
  };
}

/** A family member sets off on foot (possibly to a stop). */
function goPax(g: Game, b: Building, dest: Building, serv: Purpose, mode: Mode, legs: Leg[], est: number, wk: number): void {
  const p = newPax(g, b, dest, serv, 0, mode, legs, est, wk);
  b.out++;
  if (wk < 0) b.leis++;
  g.pax.push(p);
  startLeg(g, p);
}

/**
 * Someone of family b sets off for `purpose` (worker wk commutes). 'busy': nobody can go right now
 * (the car is away); 'none': there is no way at all.
 */
export function startTrip(g: Game, b: Building, purpose: Purpose, wk = -1): 'ok' | 'busy' | 'none' {
  const S = g.s;
  if (b.door < 0) return 'none';
  if (purpose === 'work' && b.jobs[wk] === -2) return commuteOut(g, b, wk, b.carsOut < b.cars);
  const all = purpose === 'work'
    ? [S.b[b.jobs[wk]]].filter((x): x is Building => !!x && x.door >= 0)
    : S.b.filter((x) => x.t === purpose && x.door >= 0 && x !== b);
  return chooseWay(g, b, purpose, all, wk, false);
}

/** Year mode: someone of family b sets off to fill an order at destination D; the traveller carries the order. */
export function startTripTo(g: Game, b: Building, D: Building): 'ok' | 'busy' | 'none' {
  if (b.door < 0 || D.door < 0 || !isShop(D.t)) return 'none';
  g.pinTag = D.id;
  try {
    const r = chooseWay(g, b, D.t, [D], -1, true);
    // the car is at home and still there is no way: no use trying again soon
    return r === 'busy' && b.carsOut < b.cars ? 'none' : r;
  } finally { g.pinTag = -1; }
}

/**
 * How someone of family b gets to one of `all`: short ways on foot, the family car if one is at
 * home, otherwise (or when it is quicker) bus or train. A packed shop sends people elsewhere or
 * later, unless they go to fill an order (`pinned`).
 */
function chooseWay(g: Game, b: Building, purpose: Purpose, all: Building[], wk: number, pinned: boolean): 'ok' | 'busy' | 'none' {
  if (!all.length) return 'none';
  const dests = pinned || purpose === 'work' ? all : all.filter((x) => !crowded(g, x));
  if (!dests.length) return 'busy';
  const carFree = b.carsOut < b.cars;
  const eco = hash(b.id * 13 + (g.s.seed % 977), 9) < 0.25;
  const D = walkFrom(g, g.doorT(b));
  let wb: Building | null = null, wd = 99;
  for (const d of dests) { const k = bDist(g, D, d); if (k >= 0 && k < wd) { wd = k; wb = d; } }
  const car = carFree ? planTripTo(g, b, dests) : null;
  // the car also has to be fetched and parked
  const tCar = car ? (car.cost * T) / VMAX + 6 : Infinity;
  const tr = planTransit(g, b, dests);
  const tWalk = wb ? (wd * T) / WALK.speed + 1 : Infinity;
  const r = g.rand();
  const walkP = wd <= 1 ? 0.85 : wd <= 2 ? 0.6 : wd <= WALK.direct ? 0.35 : 0;
  // a short way: on foot (or when there is no car, as far as people are willing to walk)
  if (wb && (r < walkP + (eco ? 0.25 : 0) || (!car && wd <= WALK.carless && (!tr || tWalk <= tr.est * 1.3)))) {
    goPax(g, b, wb, purpose, 'walk', [{ m: 'walk', line: -1, from: -1, to: -1 }], tWalk, wk);
    return 'ok';
  }
  // bus and train are slower door to door; how much slower people accept depends on the family
  const slack = eco ? 5 : purpose === 'work' ? 3.5 : 3;
  if (tr && (!car || (tr.est < tCar * slack && g.rand() < (eco ? 0.95 : 0.6)))) {
    goPax(g, b, tr.dest, purpose, tr.mode, tr.legs, tr.est, wk);
    return 'ok';
  }
  if (car) {
    g.spawnVehicle('car', b, car.dest, purpose, car, 0, wk);
    return 'ok';
  }
  // no car at home: a longer walk still beats staying in
  if (wb && wd <= WALK_MAX) {
    goPax(g, b, wb, purpose, 'walk', [{ m: 'walk', line: -1, from: -1, to: -1 }], tWalk, wk);
    return 'ok';
  }
  return b.cars > 0 ? 'busy' : 'none';
}

/** Visitors inside, in the queue and on their way to building b. */
export function crowd(g: Game, b: Building): number {
  let n = b.vis + b.queue.length;
  for (const c of g.cars) if (c.dest === b && c.ph === 'out' && c.st !== 'park' && c.kind === 'car') n++;
  for (const p of g.pax) if (p.dest === b && p.ph === 'out' && !p.in && !p.qd) n++;
  return n;
}

/** Too full to go there now. */
const crowded = (g: Game, b: Building): boolean => crowd(g, b) >= capOf(b) * 2 + 1;

/** A job outside the village: by train if one stops nearby (and often even with a car), else by car via the entrance. */
function commuteOut(g: Game, b: Building, wk: number, carFree: boolean): 'ok' | 'busy' | 'none' {
  const st = stationNear(g, b);
  if (st >= 0 && (!carFree || g.rand() < 0.6)) {
    const D = walkFrom(g, g.doorT(b)), est = (stopDist(D, st) * T) / WALK.speed + REGIO_WAIT;
    goPax(g, b, b, 'work', 'train', [{ m: 'walk', line: -1, from: -1, to: st }, { m: 'ride', line: -1, from: st, to: -1 }], est, wk);
    return 'ok';
  }
  const gate = g.gate();
  if (carFree && gate && gate.door >= 0) {
    const p = plan(g, b, gate);
    if (p) { g.spawnVehicle('car', b, gate, 'work', p, 0, wk); return 'ok'; }
  }
  return carFree ? 'none' : 'busy';
}

/** Average wait for a regional train, for estimates. */
const REGIO_WAIT = 20;

// ---------------------------------------------------------------- moving people about

function setWalk(p: Pax, w: Walk): void {
  p.pts = w.pts;
  p.cum = w.cum;
  p.s = 0;
  p.st = 'walk';
  p.x = w.pts[0][0];
  p.y = w.pts[0][1];
}

/** The building at one end of the current trip: where it starts (out: home) or ends. */
const origin = (p: Pax): Building => (p.ph === 'out' ? p.home : p.dest);
const target = (p: Pax): Building => (p.ph === 'out' ? p.dest : p.home);

function startLeg(g: Game, p: Pax): void {
  const leg = p.legs[p.li];
  if (!leg) { legsDone(g, p); return; }
  if (leg.m === 'walk') {
    const from: Spot = leg.from < 0 ? { b: origin(p) } : { t: leg.from };
    const to: Spot = leg.to < 0 ? { b: target(p) } : { t: leg.to };
    const w = walkWay(g, from, to);
    if (!w) { strandPax(g, p); return; }
    setWalk(p, w);
    return;
  }
  // a ride: wait at the stop
  p.st = 'wait';
  p.stop = leg.from;
  p.line = leg.line;
  p.to = leg.to;
  p.t = 0;
  const L = g.waiting.get(leg.from);
  if (L) L.push(p); else g.waiting.set(leg.from, [p]);
}

function nextLeg(g: Game, p: Pax): void {
  p.li++;
  startLeg(g, p);
}

/** Every leg walked and ridden: at the destination, or back home. */
function legsDone(g: Game, p: Pax): void {
  if (p.ph === 'out') {
    p.x = -99;
    enterDest(g, p);
    return;
  }
  p.dead = true;
  if (p.ext) { g.finishExternal(p.ext, p.tt, p.ideal, p.paid, p.dest); return; }
  const b = p.home;
  b.out = Math.max(0, b.out - 1);
  g.completeTrip(b, p.dest.t, p.tt, p.ideal, p.mode, p.paid, p.wk, p.fare);
}

/** The trip cannot go on (the way is gone): the person is home again, the trip failed. */
function strandPax(g: Game, p: Pax): void {
  if (p.dead) return;
  p.dead = true;
  unwait(g, p);
  if (p.in || p.qd) leaveDest(g, p);
  g.emit({ type: 'puff', x: p.x, y: p.y, color: '#ffffff' });
  if (p.ext) return;
  p.home.out = Math.max(0, p.home.out - 1);
  if (p.ph === 'back') g.completeTrip(p.home, p.dest.t, p.tt + 20, p.ideal, p.mode, p.paid, p.wk, p.fare);
  else g.tripFailed(p.home, p.wk);
}

function unwait(g: Game, p: Pax): void {
  if (p.st !== 'wait') return;
  const L = g.waiting.get(p.stop);
  if (!L) return;
  const k = L.indexOf(p);
  if (k >= 0) L.splice(k, 1);
  if (!L.length) g.waiting.delete(p.stop);
}

/** Heads back from the destination: the same way of travelling if it still works. */
function startBackPax(g: Game, p: Pax): void {
  p.ph = 'back';
  p.li = 0;
  if (p.ext) {
    const st = stationNear(g, p.dest, WALK_MAX);
    if (st < 0) { p.dead = true; g.finishExternal(p.ext, p.tt, p.ideal, p.paid, p.dest); return; }
    p.legs = [{ m: 'walk', line: -1, from: -1, to: st }, { m: 'ride', line: -1, from: st, to: -1 }];
  } else if (p.mode === 'bus' || p.mode === 'train') {
    const tr = planTransit(g, p.dest, [p.home]);
    p.legs = tr ? tr.legs : [{ m: 'walk', line: -1, from: -1, to: -1 }];
    p.ideal += tr ? tr.est : p.ideal;
  } else {
    p.legs = [{ m: 'walk', line: -1, from: -1, to: -1 }];
    p.ideal *= 2;
  }
  startLeg(g, p);
}

/** Someone from outside arrives by train: they wait for the next regional train that stops near their destination. */
export function arriveByTrain(g: Game, dest: Building, ext: 1 | 2, serv: Purpose): boolean {
  const st = stationNear(g, dest, WALK_MAX);
  if (st < 0) return false;
  const p = newPax(g, dest, dest, serv, ext, 'train', [{ m: 'ride', line: -1, from: -1, to: st }, { m: 'walk', line: -1, from: st, to: -1 }], 25, -1);
  p.st = 'inbound';
  p.to = st;
  p.x = -99;
  g.pax.push(p);
  return true;
}

/** Guests who come by regional train, now and then (more in summer and during a festival). */
export function trainVisitors(g: Game, tr: Train): void {
  const S = g.s, h = g.hour();
  // the Dorfjahr has no guests from outside
  if (g.year || S.level < 2 || h < 8 || h > 19) return;
  const se = g.season();
  const chance = (se === 1 ? 0.7 : se === 3 ? 0.25 : 0.45) * (g.festival ? 1.6 : 1);
  if (g.rand() > chance) return;
  const spots = S.b.filter((b) => b.t !== 'house' && b.t !== 'gate' && b.t !== 'work' && SERVICES[b.t].tourist && b.door >= 0 && isOpen(b.t, h));
  const n = 1 + Math.floor(g.rand() * 3);
  for (let k = 0; k < n && tr.pax.length < tr.cap; k++) {
    const fest = spots.filter((b) => b.t === g.festival);
    const dest = fest.length && g.rand() < 0.6 ? pick(fest, g.rand) : spots.length ? pick(spots, g.rand) : null;
    if (!dest) return;
    const st = stationNear(g, dest, WALK_MAX);
    if (st < 0 || !tr.halts.includes(st)) continue;
    const p = newPax(g, dest, dest, dest.t as Purpose, 2, 'train', [{ m: 'ride', line: -1, from: -1, to: st }, { m: 'walk', line: -1, from: st, to: -1 }], 25, -1);
    p.st = 'ride';
    p.to = st;
    p.veh = tr;
    p.x = -99;
    tr.pax.push(p);
    g.pax.push(p);
  }
}

// ---------------------------------------------------------------- vehicles and stops

/** Lets out everyone who wants to get off at `stop`. Returns how many. */
export function alightAll(g: Game, veh: Vehicle | Train, stop: number): number {
  let n = 0;
  const keep: Pax[] = [];
  for (const p of veh.pax) {
    if (p.to !== stop) { keep.push(p); continue; }
    p.veh = null;
    p.x = veh.x;
    p.y = veh.y;
    n++;
    nextLeg(g, p);
  }
  veh.pax = keep;
  return n;
}

function board(g: Game, veh: Vehicle | Train, stop: number, cap: number, ok: (p: Pax) => boolean, fare: number, train: boolean): number {
  const L = g.waiting.get(stop);
  if (!L) return 0;
  let n = 0;
  for (const p of L.slice()) {
    if (veh.pax.length >= cap) break;
    if (!ok(p)) continue;
    L.splice(L.indexOf(p), 1);
    p.st = 'ride';
    p.veh = veh;
    if (!p.ext) p.fare += fare;
    veh.pax.push(p);
    if (train) g.s.stats.trainRides++; else g.s.stats.busRides++;
    n++;
  }
  if (!L.length) g.waiting.delete(stop);
  return n;
}

export function boardBus(g: Game, c: Vehicle, stop: number): number {
  const l = g.s.lines.find((q) => q.id === c.line);
  if (!l) return 0;
  const cyc = lineCycle(l);
  return board(g, c, stop, BUS.cap, (p) => p.line === c.line && boardOK(cyc, c.ci, stop, p.to), FARE.bus, false);
}

export function boardTrain(g: Game, tr: Train, stop: number): number {
  if (tr.kind === 'regio') {
    const ahead = tr.halts.slice(1);
    return board(g, tr, stop, tr.cap, (p) => p.line === -1 && (p.to === -1 || ahead.includes(p.to)), FARE.train, true);
  }
  const l = g.s.lines.find((q) => q.id === tr.line);
  if (!l) return 0;
  const cyc = lineCycle(l);
  return board(g, tr, stop, tr.cap, (p) => p.line === tr.line && boardOK(cyc, tr.ci, stop, p.to), FARE.train, true);
}

/** The vehicle someone rides (or the line they wait for) is gone: they walk on from `tile`. */
export function dropPax(g: Game, p: Pax, tile: number): void {
  unwait(g, p);
  p.veh = null;
  if (tile < 0 || p.ext) { strandPax(g, p); return; }
  const w = walkWay(g, { t: tile }, { b: target(p) });
  if (!w) { strandPax(g, p); return; }
  p.legs = [...p.legs.slice(0, p.li + 1), { m: 'walk', line: -1, from: tile, to: -1 }];
  p.li++;
  setWalk(p, w);
}

/** A regional train with this person on board has left the map. */
export function offMap(g: Game, p: Pax): void {
  p.veh = null;
  if (p.ext) { p.dead = true; g.finishExternal(p.ext, p.tt, p.ideal, p.paid, p.dest); return; }
  if (p.ph === 'out') {
    // at work outside the village until the evening
    const from = p.legs[p.li]?.from ?? -1;
    p.st = 'away';
    p.paid = true;
    p.t = g.workStay(p.home, p.wk);
    p.ph = 'back';
    p.legs = [{ m: 'ride', line: -1, from: -1, to: from }, { m: 'walk', line: -1, from, to: -1 }];
    p.li = 0;
    p.to = from;
    p.x = -99;
    return;
  }
  strandPax(g, p);
}

// ---------------------------------------------------------------- places and queues

/** Takes a visitor in, or puts them in the queue. Workplaces: commuters park if there is room. */
export function enterDest(g: Game, w: Visitor): void {
  const d = w.dest, S = g.s, pax = isPax(w);
  if (d.t === 'work') {
    d.staff++;
    d.visits++;
    if (!pax) {
      if (d.vis < capOf(d)) { d.vis++; w.in = true; } else { d.noPark++; w.tt += 6; }
    }
    w.paid = true;
    w.t = w.ext ? Math.max(8, (WORK.end[0] + g.rand() * (WORK.end[1] - WORK.end[0]) - g.hour()) * HOUR) : g.workStay(w.home, w.wk);
    if (!S.sandbox) g.earn(2);
    if (pax) w.st = 'stay';
    return;
  }
  if (d.vis < capOf(d) && !d.queue.length) serve(g, w, 0);
  else {
    w.qd = true;
    w.t = PATIENCE;
    d.queue.push(w);
    if (pax) w.st = 'queue';
  }
}

function serve(g: Game, w: Visitor, waited: number): void {
  const d = w.dest;
  d.vis++;
  w.in = true;
  w.qd = false;
  w.tt += waited;
  const goods = sellsGoods(d.t);
  // in the Dorfjahr an empty shelf never spoils a trip
  w.paid = !goods || d.stock > 0 || g.s.sandbox || g.year;
  if (goods && d.stock > 0) d.stock--;
  d.visits++;
  if (w.pin === d.id) fulfilPin(g, d, w);
  if (d.t !== 'house' && d.t !== 'gate' && d.t !== 'work') {
    const [a, b] = SERVICES[d.t].stay;
    w.t = a + g.rand() * (b - a);
  } else w.t = 2;
  if (isPax(w)) w.st = 'stay';
}

/** Lets in whoever waits, as places become free. */
export function admitQueue(g: Game, b: Building): void {
  while (b.queue.length && b.vis < capOf(b)) {
    const w = b.queue.shift()!;
    if (w.dead || !w.qd) continue;
    serve(g, w, PATIENCE - w.t);
  }
}

/** A visitor leaves (served or tired of waiting). */
export function leaveDest(g: Game, w: Visitor): void {
  const d = w.dest;
  if (w.in) { w.in = false; d.vis = Math.max(0, d.vis - 1); }
  if (w.qd) {
    w.qd = false;
    const k = d.queue.indexOf(w);
    if (k >= 0) d.queue.splice(k, 1);
    w.paid = false;
    w.tt += PATIENCE;
    if (!w.ext) w.home.hap = Math.max(0, w.home.hap - 6);
  }
  if (d.queue.length) admitQueue(g, d);
}

// ---------------------------------------------------------------- the step

export function stepPax(g: Game, dt: number): void {
  const spd = WALK.speed * (g.snow ? 0.85 : 1);
  for (const p of g.pax) {
    if (p.dead) continue;
    switch (p.st) {
      case 'walk': {
        p.tt += dt;
        p.s += spd * dt;
        const end = p.cum[p.cum.length - 1] ?? 0;
        if (p.s >= end) { nextLeg(g, p); break; }
        let k = 1;
        while (k < p.cum.length - 1 && p.cum[k] < p.s) k++;
        const a = p.pts[k - 1], b = p.pts[k], seg = p.cum[k] - p.cum[k - 1] || 1, t = (p.s - p.cum[k - 1]) / seg;
        p.x = a[0] + (b[0] - a[0]) * t;
        p.y = a[1] + (b[1] - a[1]) * t;
        break;
      }
      case 'wait':
        p.tt += dt;
        p.t += dt;
        if (p.t > STOP_PATIENCE) giveUpWait(g, p);
        break;
      case 'ride':
        p.tt += dt;
        if (p.veh) { p.x = p.veh.x; p.y = p.veh.y; }
        break;
      case 'stay':
      case 'queue':
        p.t -= dt;
        if (p.t <= 0) { leaveDest(g, p); startBackPax(g, p); }
        break;
      case 'away':
        p.t -= dt;
        if (p.t <= 0) p.st = 'inbound';
        break;
      case 'inbound':
        break;
    }
  }
  if (g.pax.some((p) => p.dead)) g.pax = g.pax.filter((p) => !p.dead);
  // where people stand while they wait
  for (const [stop, L] of g.waiting) {
    const c = centre(g, stop), st = g.s.stop[stop] === STOP.STATION, ax = g.s.conn[stop] & 5 || g.s.rconn[stop] & 5 ? 1 : 0;
    L.forEach((p, k) => {
      const side = k % 2 ? 1 : -1, along = ((k >> 1) % 5 - 2) * 3.2;
      const off = st ? 9 : SW + 1;
      p.x = c[0] + (ax ? side * off : along);
      p.y = c[1] + (ax ? along : side * off);
    });
  }
}

/** Waited too long at a stop: walk instead if it is not too far, or give up and go home. */
function giveUpWait(g: Game, p: Pax): void {
  unwait(g, p);
  if (p.ext) { strandPax(g, p); return; }
  const w = walkWay(g, { t: p.stop }, { b: target(p) });
  if (w && w.tiles <= WALK_MAX) {
    p.legs = [...p.legs.slice(0, p.li), { m: 'walk', line: -1, from: p.stop, to: -1 }];
    setWalk(p, w);
    return;
  }
  if (p.ph === 'out') {
    const home = walkWay(g, { t: p.stop }, { b: p.home });
    if (home) {
      // the trip is off: back home on foot
      p.ph = 'back';
      p.paid = false;
      p.legs = [{ m: 'walk', line: -1, from: p.stop, to: -1 }];
      p.li = 0;
      setWalk(p, home);
      return;
    }
  }
  strandPax(g, p);
}

/** Commute, leisure or not at all: the quickest way from home to the next stop, for the info panel. */
export function bestLine(g: Game, b: Building): LineInfo | null {
  if (b.door < 0) return null;
  const D = walkFrom(g, g.doorT(b));
  let best: LineInfo | null = null, bd = WALK.toStop + 1;
  for (const L of lineInfos(g)) {
    for (const s of L.cyc) {
      const d = stopDist(D, s);
      if (d >= 0 && d < bd) { bd = d; best = L; }
    }
  }
  return best;
}

/** Stops of any line within walking distance of a building (for the coverage view). */
export function servedBy(g: Game, b: Building): number {
  if (b.door < 0) return -1;
  const D = walkFrom(g, g.doorT(b));
  let bd = -1;
  for (const L of lineInfos(g)) for (const s of L.cyc) {
    const d = stopDist(D, s);
    if (d >= 0 && d <= WALK.toStop && (bd < 0 || d < bd)) bd = d;
  }
  return bd;
}

