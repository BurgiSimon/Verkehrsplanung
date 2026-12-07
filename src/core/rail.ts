/**
 * Railways: double-track lines on their own layer, trains with moving-block reservations,
 * level crossings with barriers, the regional railway that crosses every map, and local lines.
 *
 * A train's head follows lane paths like a car (right-hand running, the same tile geometry);
 * the wagons follow a breadcrumb trail of head positions. Before entering a tile the train reserves
 * it with its movement; it keeps the reservation until its tail has left the tile. Two movements
 * may share a tile when they never come close (the two tracks of a double line, for example).
 */
import { CONFS, PN, posAt } from './geometry';
import { DX, DY, OPP, REGIO_EVERY, STOP, T, TRAIN } from './constants';
import type { Game } from './game';
import type { Foot, Line, Train } from './types';
import { alightAll, boardTrain, dropPax, offMap, trainVisitors } from './people';
import { hpop, hpush, type HeapItem } from './routing';
import { lineCycle } from './transit';

/** Distance (along the track) at which the barriers of a level crossing go down ahead of a train. */
const WARN = T * 7;
/** A train waiting longer than this for a reservation squeezes through (safety net). */
const TRAIN_STUCK = 30;
/** Every so many trains on the regional railway is a through train that stops nowhere. */
const IR_EVERY = 3;

/** May a train that entered tile u through `ein` leave through `d`? (U-turns only at the end of a track.) */
export function railMoveOK(g: Game, u: number, ein: number, d: number): boolean {
  if (!((g.s.rconn[u] >> d) & 1)) return false;
  if (d === ein) return g.tdeg(u) === 1;
  return true;
}

/** Off-map direction of a portal tile, or -1. */
export function portalDir(g: Game, i: number): number {
  for (let d = 0; d < 4; d++) if ((g.s.rconn[i] >> d) & 1 && g.nb(i, d) < 0) return d;
  return -1;
}

interface RSearch { dist: Float64Array; prev: Int32Array }

/** Dijkstra over (tile, entry edge) states of the rail network. `only`: stay on these tiles. */
function rsearch(g: Game, src: number, ein: number, only?: Uint8Array): RSearch {
  const N = g.s.cols * g.s.rows * 4;
  const dist = new Float64Array(N).fill(Infinity), prev = new Int32Array(N).fill(-1);
  const h: HeapItem[] = [[0, src * 4 + ein]];
  dist[src * 4 + ein] = 0;
  while (h.length) {
    const [d, st] = hpop(h);
    if (d > dist[st]) continue;
    const u = st >> 2, e = st & 3;
    for (let k = 0; k < 4; k++) {
      if (!railMoveOK(g, u, e, k)) continue;
      const v = g.nb(u, k);
      if (v < 0 || !g.s.rail[v] || (only && !only[v])) continue;
      const ns = v * 4 + OPP(k), w = d + 1 + (k !== OPP(e) ? 0.3 : 0);
      if (w < dist[ns]) { dist[ns] = w; prev[ns] = st; hpush(h, [w, ns]); }
    }
  }
  return { dist, prev };
}

function rtiles(R: RSearch, st: number): number[] {
  const p: number[] = [];
  for (let u = st; u >= 0; u = R.prev[u]) p.push(u >> 2);
  return p.reverse();
}

/** Route from (src, ein) to a station tile, arriving to run straight through it. */
export function railPlanToStop(g: Game, src: number, ein: number, stop: number): { route: number[]; fout: number } | null {
  const R = rsearch(g, src, ein);
  let best = -1, bd = Infinity;
  for (let e = 0; e < 4; e++) {
    if (!((g.s.rconn[stop] >> e) & 1) || !((g.s.rconn[stop] >> OPP(e)) & 1)) continue;
    if (stop === src && e === ein) continue;
    const st = stop * 4 + e;
    if (R.dist[st] < bd) { bd = R.dist[st]; best = st; }
  }
  if (best < 0) return null;
  return { route: rtiles(R, best), fout: OPP(best & 3) };
}

const mainCache = new WeakMap<Game, { v: number; from: number; r: number[] | null }[]>();

/** Tiles of the regional railway from one portal to the other, in order. */
export function mainRoute(g: Game, from: number): number[] | null {
  const S = g.s, to = S.portals.find((p) => p !== from);
  if (to === undefined) return null;
  const cache = mainCache.get(g) ?? [];
  const hit = cache.find((c) => c.v === g.netV && c.from === from);
  if (hit) return hit.r;
  const R = rsearch(g, from, portalDir(g, from), S.rmain);
  let best = -1, bd = Infinity;
  for (let e = 0; e < 4; e++) if (R.dist[to * 4 + e] < bd) { bd = R.dist[to * 4 + e]; best = to * 4 + e; }
  const r = best < 0 ? null : rtiles(R, best);
  mainCache.set(g, [...cache.filter((c) => c.v === g.netV), { v: g.netV, from, r }]);
  return r;
}

/** Stations on the regional railway, in order from the first portal. */
export function mainStations(g: Game): number[] {
  const S = g.s;
  if (S.portals.length < 2) return [];
  const r = mainRoute(g, S.portals[0]);
  return r ? r.filter((i) => S.stop[i] === STOP.STATION) : [];
}

/** Regional trains stop in the village once it has a station on the railway. */
export function regioRuns(g: Game): boolean { return mainStations(g).length > 0; }

// ---------------------------------------------------------------- reservations

function trainAt(g: Game, tile: number): Foot[] {
  const out: Foot[] = [];
  for (const t of g.trains) for (const f of t.foot) if (f.tile === tile) out.push(f);
  return out;
}

/** May a train reserve tile n for movement mv? */
function canTake(g: Game, tr: Train, n: number, mv: number): boolean {
  for (const o of g.trains) {
    if (o === tr || o.dead) continue;
    for (const f of o.foot) {
      if (f.tile !== n) continue;
      if (f.mv >> 2 === mv >> 2 || (f.mv & 3) === (mv & 3) || CONFS[f.mv][mv] >= 0) return false;
    }
  }
  if (g.isXing(n)) {
    // the crossing must be clear of road traffic, and nobody may be about to enter it
    if ((g.occ.get(n) ?? []).length || (g.gr.get(n) ?? []).length || (g.cl.get(n) ?? []).length) return false;
  }
  return true;
}

const tileX = (g: Game, i: number) => (i % g.s.cols) * T;
const tileY = (g: Game, i: number) => Math.floor(i / g.s.cols) * T;

function setTrainPos(g: Game, tr: Train): void {
  if (tr.tile < 0) return;
  const p = posAt(tr.path, Math.min(tr.s, tr.path.len));
  let x = tileX(g, tr.tile) + p[0], y = tileY(g, tr.tile) + p[1];
  // past the end of the route on the way off the map: straight on
  if (tr.s > tr.path.len && tr.ri === tr.route.length - 1) {
    const ex = tr.s - tr.path.len;
    x += DX[tr.fout] * ex;
    y += DY[tr.fout] * ex;
  }
  tr.x = x;
  tr.y = y;
  tr.ang = p[2];
}

const eoutOf = (g: Game, tr: Train, ri: number): number => (ri < tr.route.length - 1 ? g.dirTo(tr.route[ri], tr.route[ri + 1]) : tr.fout);
const einOf = (g: Game, tr: Train, ri: number): number => (ri === 0 ? tr.sein : OPP(eoutOf(g, tr, ri - 1)));

function enterTile(g: Game, tr: Train, ri: number): void {
  tr.ri = ri;
  tr.tile = tr.route[ri];
  tr.ein = einOf(g, tr, ri);
  tr.eout = eoutOf(g, tr, ri);
  tr.path = PN[tr.ein * 4 + tr.eout];
  // the foot entry for this tile was made when it was reserved; now the head is on it
  const f = tr.foot.find((q) => q.tile === tr.tile && q.at < 0);
  if (f) f.at = tr.odo - tr.s;
}

/** Index of the next route tile not yet reserved. */
function nextFree(tr: Train): number {
  let k = tr.ri + 1;
  while (k < tr.route.length && tr.foot.some((f) => f.tile === tr.route[k] && f.at < 0 && f.len >= 0)) k++;
  return k;
}

function reserve(g: Game, tr: Train, k: number): boolean {
  const n = tr.route[k], mv = einOf(g, tr, k) * 4 + eoutOf(g, tr, k);
  if (tr.ghost <= 0 && !canTake(g, tr, n, mv)) return false;
  tr.foot.push({ tile: n, mv, at: -1, len: PN[mv].len });
  return true;
}

// ---------------------------------------------------------------- spawning

let trainId = 1;

function newTrain(kind: Train['kind'], line: number, wagons: number, color: string): Train {
  const len = 20 + wagons * TRAIN.wagon;
  return {
    id: trainId++, line, kind, wagons, len, route: [], ri: 0, tile: -1, ein: 0, eout: 0, path: PN[0], sein: 0, fout: 0,
    s: 0, v: 0, odo: 0, foot: [], trail: [], st: 'run', t: 0, ci: 0, halts: [], stopS: -1, pax: [],
    cap: TRAIN.cap * wagons, color, wait: 0, ghost: 0, dead: false, x: 0, y: 0, ang: 0,
  };
}

/** Places the head of a train at the start of route[0] with the rest of it trailing behind (off the map or on the track). */
function place(g: Game, tr: Train, route: number[], sein: number, fout: number): boolean {
  tr.route = route;
  tr.sein = sein;
  tr.fout = fout;
  tr.foot = [];
  if (!reserve(g, tr, 0)) return false;
  tr.odo = tr.len + 4;
  enterTile(g, tr, 0);
  tr.s = 0;
  setTrainPos(g, tr);
  // the trail behind the head: straight back the way it came
  tr.trail = [];
  const bx = tr.x, by = tr.y, dx = DX[OPP(sein)], dy = DY[OPP(sein)];
  for (let k = Math.ceil(tr.len / 3) + 2; k >= 0; k--) tr.trail.push(bx + dx * k * 3, by + dy * k * 3, tr.odo - k * 3);
  return true;
}

/** Starts a regional train at one portal; `ir`: a through train that stops nowhere. */
function spawnRegio(g: Game, dir: number, ir: boolean): void {
  const S = g.s;
  if (S.portals.length < 2) return;
  const from = S.portals[dir % 2], route = mainRoute(g, from);
  if (!route) return;
  const to = route[route.length - 1];
  const tr = newTrain(ir ? 'ir' : 'regio', -1, ir ? 5 : 3, ir ? '#c8102e' : '#d33a2c');
  if (!place(g, tr, route, portalDir(g, from), portalDir(g, to))) return;
  if (!ir) {
    tr.halts = route.filter((i) => S.stop[i] === STOP.STATION);
    // people from outside who come to the village by train
    for (const p of g.pax) {
      if (p.st !== 'inbound' || tr.pax.length >= tr.cap) continue;
      if (!tr.halts.includes(p.to)) continue;
      p.st = 'ride';
      p.veh = tr;
      tr.pax.push(p);
    }
    trainVisitors(g, tr);
  }
  g.trains.push(tr);
  g.emit({ type: 'sfx', name: 'horn' });
}

/** Trains of the village's own lines start at their first station. */
function spawnLocal(g: Game, l: Line): boolean {
  const cyc = lineCycle(l);
  if (cyc.length < 2) return false;
  const s0 = cyc[0], S = g.s;
  // enter the station along the track: from one of its two ends
  for (let e = 0; e < 4; e++) {
    if (!((S.rconn[s0] >> e) & 1)) continue;
    const p = railPlanToStop(g, s0, e, cyc[1]);
    if (!p) continue;
    const tr = newTrain('local', l.id, 2, l.color);
    tr.ci = 1;
    if (!place(g, tr, p.route, e, p.fout)) continue;
    tr.stopS = PN[einOf(g, tr, tr.route.length - 1) * 4 + tr.fout].len - 3;
    g.trains.push(tr);
    return true;
  }
  return false;
}

/** Makes the number of trains on each local line match the line. */
export function syncTrains(g: Game): void {
  const ids = new Set(g.s.lines.filter((l) => l.mode === 'rail').map((l) => l.id));
  for (const tr of g.trains) if (tr.kind === 'local' && !ids.has(tr.line)) removeTrain(g, tr);
  for (const l of g.s.lines) {
    if (l.mode !== 'rail') continue;
    const mine = g.trains.filter((t) => !t.dead && t.line === l.id);
    for (let k = mine.length; k < l.n; k++) if (!spawnLocal(g, l)) break;
    for (let k = l.n; k < mine.length; k++) removeTrain(g, mine[k]);
  }
  g.trains = g.trains.filter((t) => !t.dead);
}

function removeTrain(g: Game, tr: Train): void {
  for (const p of tr.pax) dropPax(g, p, tr.tile);
  tr.pax = [];
  tr.foot = [];
  tr.dead = true;
  g.emit({ type: 'puff', x: tr.x, y: tr.y, color: '#ffffff' });
}

// ---------------------------------------------------------------- stepping

/** Distance from the head to the end of the reserved track (Infinity on the way off the map). */
function room(g: Game, tr: Train): number {
  let d = tr.path.len - tr.s;
  for (let k = tr.ri + 1; k < tr.route.length; k++) {
    const f = tr.foot.find((q) => q.tile === tr.route[k] && q.at < 0);
    if (!f) return d;
    d += f.len;
  }
  // the whole rest of the route is reserved: a portal lets it run on
  return tr.kind !== 'local' && g.nb(tr.route[tr.route.length - 1], tr.fout) < 0 ? Infinity : d;
}

/** Distance from the head to the next stop point, or Infinity. */
function toStop(g: Game, tr: Train): number {
  if (tr.kind === 'ir') return Infinity;
  let d = -tr.s;
  for (let k = tr.ri; k < tr.route.length; k++) {
    const i = tr.route[k], len = PN[einOf(g, tr, k) * 4 + eoutOf(g, tr, k)].len;
    if (tr.kind === 'regio' ? tr.halts[0] === i : tr.stopS >= 0 && k === tr.route.length - 1) return d + len - 3;
    d += len;
  }
  return Infinity;
}

export function stepRail(g: Game, dt: number): void {
  const S = g.s;
  // regional trains: every REGIO_EVERY seconds, alternating directions; every third one is a through train
  if (S.portals.length >= 2) {
    g.regioT -= dt;
    if (g.regioT <= 0) {
      g.regioT = REGIO_EVERY;
      g.regioN++;
      spawnRegio(g, g.regioN, g.regioN % IR_EVERY === 0);
    }
  }
  const warn = new Set<number>();
  for (const tr of g.trains) {
    if (tr.dead) continue;
    if (tr.st === 'dwell') {
      tr.t -= dt;
      tr.v = 0;
      if (tr.t <= 0) depart(g, tr);
    } else drive(g, tr, dt);
    if (tr.dead) continue;
    // level crossings ahead (and under the train) close their barriers; not beyond the first one it has not
    // reserved yet: while it waits for that one to clear, the ones further on stay open (no circular waits)
    let d = -tr.s;
    for (let k = tr.ri; k < tr.route.length && d < WARN; k++) {
      const i = tr.route[k];
      if (g.isXing(i)) {
        warn.add(i);
        if (!tr.foot.some((f) => f.tile === i)) break;
      }
      d += PN[einOf(g, tr, k) * 4 + eoutOf(g, tr, k)].len;
    }
    for (const f of tr.foot) if (g.isXing(f.tile)) warn.add(f.tile);
  }
  if (g.trains.some((t) => t.dead)) g.trains = g.trains.filter((t) => !t.dead);
  g.xing = warn;
  for (const i of new Set([...g.barrier.keys(), ...warn])) {
    const v = Math.max(0, Math.min(1, (g.barrier.get(i) ?? 0) + (warn.has(i) ? dt * 1.6 : -dt * 1.2)));
    if (v <= 0 && !warn.has(i)) g.barrier.delete(i); else g.barrier.set(i, v);
  }
}

function drive(g: Game, tr: Train, dt: number): void {
  const S = g.s;
  // reserve ahead: braking distance plus a margin
  const need = (tr.v * tr.v) / (2 * TRAIN.decel) + 48;
  let r = room(g, tr);
  while (r < need) {
    const k = nextFree(tr);
    if (k >= tr.route.length || !reserve(g, tr, k)) break;
    r = room(g, tr);
  }
  const ts = toStop(g, tr), lim = Math.min(r, ts);
  const vmax = TRAIN.speed * (tr.path.turn ? 0.55 : 1) * (g.snow ? 0.8 : 1) * (tr.kind === 'local' ? 0.75 : 1);
  // brake to stand at the limit; the last metre at walking pace
  const vstop = Math.max(lim > 0.05 ? Math.min(4, lim * 4) : 0, Math.sqrt(Math.max(0, 2 * TRAIN.decel * (lim - 0.5))));
  const tgt = Math.min(vmax, vstop);
  tr.v = tgt > tr.v ? Math.min(tgt, tr.v + TRAIN.accel * dt) : Math.max(tgt, tr.v - TRAIN.decel * 1.5 * dt);
  const mv = Math.max(0, Math.min(tr.v * dt, lim));
  if (mv >= lim - 1e-6 && lim < 1) tr.v = 0;
  // waiting for a reservation that never comes: squeeze through once
  if (tr.v < 0.5 && lim > 2 && r < 1) {
    tr.wait += dt;
    if (tr.wait > TRAIN_STUCK) { tr.ghost = 4; tr.wait = 0; S.stats.ghosts++; }
  } else tr.wait = 0;
  if (tr.ghost > 0) tr.ghost -= dt;
  tr.s += mv;
  tr.odo += mv;
  while (tr.s >= tr.path.len && tr.ri < tr.route.length - 1) {
    const rest = tr.s - tr.path.len;
    enterTile(g, tr, tr.ri + 1);
    tr.s = rest;
  }
  setTrainPos(g, tr);
  // breadcrumbs for the wagons
  const n = tr.trail.length;
  if (!n || tr.odo - tr.trail[n - 1] >= 2.5) tr.trail.push(tr.x, tr.y, tr.odo);
  while (tr.trail.length > 6 && tr.odo - tr.trail[5] > tr.len + 6) tr.trail.splice(0, 3);
  // give back tiles the tail has left
  tr.foot = tr.foot.filter((f) => f.at < 0 || tr.odo - tr.len < f.at + f.len);
  // at a stop
  if (tr.kind !== 'ir' && ts < Infinity && toStop(g, tr) < 0.05) { tr.v = 0; arriveStop(g, tr); }
  // off the map completely: gone
  if (tr.ri === tr.route.length - 1 && g.nb(tr.tile, tr.fout) < 0 && tr.s - tr.path.len > tr.len + 4) {
    leaveMap(g, tr);
  }
}

function arriveStop(g: Game, tr: Train): void {
  const st = tr.tile;
  const out = alightAll(g, tr, st);
  const inn = boardTrain(g, tr, st);
  tr.st = 'dwell';
  tr.t = TRAIN.dwell + (out + inn) * 0.15;
  if (tr.kind === 'regio') tr.halts.shift();
  g.emit({ type: 'sfx', name: 'bell' });
}

function depart(g: Game, tr: Train): void {
  tr.st = 'run';
  if (tr.kind !== 'local') return;
  const l = g.s.lines.find((q) => q.id === tr.line);
  const cyc = l ? lineCycle(l) : [];
  if (cyc.length < 2) { removeTrain(g, tr); return; }
  // on to the next station of the line, from where the train stands
  for (let k = 0; k < cyc.length; k++) {
    tr.ci = (tr.ci + 1) % cyc.length;
    const p = railPlanToStop(g, tr.tile, tr.ein, cyc[tr.ci]);
    if (!p) continue;
    // keep the reservations of the tiles the train covers; the route now starts here
    const s = tr.s;
    tr.route = p.route;
    tr.sein = tr.ein;
    tr.fout = p.fout;
    tr.ri = 0;
    tr.eout = eoutOf(g, tr, 0);
    tr.path = PN[tr.ein * 4 + tr.eout];
    tr.s = Math.min(s, tr.path.len);
    tr.stopS = PN[einOf(g, tr, tr.route.length - 1) * 4 + tr.fout].len - 3;
    const f = tr.foot.find((q) => q.tile === tr.tile && q.at >= 0);
    if (f) f.mv = tr.ein * 4 + tr.eout;
    return;
  }
  tr.st = 'dwell';
  tr.t = 3;
}

function leaveMap(g: Game, tr: Train): void {
  for (const p of tr.pax) offMap(g, p);
  tr.pax = [];
  tr.foot = [];
  tr.dead = true;
}

/** Local trains re-plan after the network changed (regional trains keep their own railway). */
export function railNetChanged(g: Game): void {
  for (const tr of g.trains) {
    if (tr.dead) continue;
    const ok = tr.route.slice(tr.ri).every((i) => g.s.rail[i]) && tr.foot.every((f) => g.s.rail[f.tile]);
    if (!ok) { removeTrain(g, tr); continue; }
    if (tr.kind !== 'local' || tr.st === 'dwell') continue;
    const l = g.s.lines.find((q) => q.id === tr.line);
    const cyc = l ? lineCycle(l) : [];
    if (cyc.length < 2) { removeTrain(g, tr); continue; }
    if (tr.ci >= cyc.length) tr.ci = 0;
    const p = railPlanToStop(g, tr.tile, tr.ein, cyc[tr.ci]);
    if (!p) continue;
    // keep the tiles already reserved; the route now starts on the current tile
    tr.foot = tr.foot.filter((f) => f.at >= 0);
    tr.route = p.route;
    tr.sein = tr.ein;
    tr.fout = p.fout;
    tr.ri = 0;
    const eout = eoutOf(g, tr, 0);
    if (eout !== tr.eout) {
      // only the movement on the current tile may not change under the train
      removeTrain(g, tr);
      continue;
    }
    tr.stopS = PN[einOf(g, tr, tr.route.length - 1) * 4 + tr.fout].len - 3;
  }
  g.trains = g.trains.filter((t) => !t.dead);
  syncTrains(g);
}

/** Positions of a train's wagons for drawing: [x, y, angle] for the locomotive and every wagon. */
export function wagonPoses(tr: Train): [number, number, number][] {
  const out: [number, number, number][] = [];
  const T3 = tr.trail, n = T3.length / 3;
  const at = (o: number): [number, number] => {
    for (let k = n - 1; k > 0; k--) {
      const o0 = T3[(k - 1) * 3 + 2], o1 = T3[k * 3 + 2];
      if (o0 <= o) {
        const t = o1 > o0 ? (o - o0) / (o1 - o0) : 0;
        return [T3[(k - 1) * 3] + (T3[k * 3] - T3[(k - 1) * 3]) * t, T3[(k - 1) * 3 + 1] + (T3[k * 3 + 1] - T3[(k - 1) * 3 + 1]) * t];
      }
    }
    return n ? [T3[0], T3[1]] : [tr.x, tr.y];
  };
  const head = 20;
  const segs = [head, ...Array.from({ length: tr.wagons }, () => TRAIN.wagon)];
  let o = tr.odo;
  for (const L of segs) {
    const a = at(o), b = at(o - L + 1.5);
    out.push([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, Math.atan2(a[1] - b[1], a[0] - b[0])]);
    o -= L;
  }
  return out;
}

export { trainAt };
