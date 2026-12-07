/**
 * Vehicle movement and junction control.
 *
 * Every road tile is traversed along a precomputed lane path chosen by its entry and exit edge.
 * Vehicles follow the vehicle ahead in their lane until their paths part. Junction tiles (three or more
 * connections, roundabouts and traffic lights) must be entered with a grant, handed out first-come-first-served
 * with a position-aware conflict check, a "don't block the box" exit check and a one-tile lookahead.
 * A grant also claims the next tile when that is a junction or a street with driveways, so two
 * neighbouring tiles are crossed as one: nobody gets stuck in between waiting for the other.
 * Vehicles that keep waiting for a conflicting movement reserve their own movement (fairness), and a car
 * that has waited long at its door does the same at the junction it has to cross right after its door tile.
 */
import { KIND, LIGHT_CLEAR, LIGHT_DEFAULT, MAIN_SPEED, OPP, ROAD, T, TAU, VMAX } from './constants';
import { CONFS, DEL, PN, PR, RR, SHARED, TH, posAt, type LanePath } from './geometry';
import type { Game } from './game';
import { bestArrival, moveOK, search, tilesTo } from './routing';
import { busAtStop, busDepart, replanBus } from './transit';
import type { Vehicle } from './types';

/** Seconds without moving after which a vehicle squeezes through (gridlock safety net). */
export let STUCK_LIMIT = 24;
export const setStuckLimit = (v: number): void => { STUCK_LIMIT = v; };

/** Seconds a car waits at its door (where it blocks nobody) before others have to make way for it. */
const DOOR_PATIENCE = 20;

const gapOf = (a: Vehicle, b: Vehicle): number => (a.vlen + b.vlen) / 2 + 2.5;

/** How a vehicle may enter tile n with a movement. */
const FREE = 0, THROUGH = 1, GRANT = 2;
type Rule = typeof FREE | typeof THROUGH | typeof GRANT;

/**
 * FREE: plain road without driveways, only follow the vehicle ahead.
 * THROUGH: road-to-road on a street with driveways; has priority but yields to vehicles already turning.
 *   (A dead end with a single driveway counts too: a car turning round there crosses the way out of it.)
 * GRANT: junctions, roundabouts, lights, and turning into or out of a driveway.
 */
export function entryRule(g: Game, n: number, ein: number, eout: number): Rule {
  if (g.ctl(n) || g.rdeg(n) >= 3 || g.isXing(n)) return GRANT;
  if (g.deg(n) === g.rdeg(n)) return FREE;
  const road = g.s.conn[n];
  return (road >> ein) & 1 && (road >> eout) & 1 ? THROUGH : GRANT;
}

const isDrivewayMove = (g: Game, n: number, ein: number, eout: number): boolean =>
  !g.ctl(n) && g.rdeg(n) < 3 && !((g.s.conn[n] >> ein) & 1 && (g.s.conn[n] >> eout) & 1);

/** Current green axis of a traffic light: 0 = north–south, 1 = east–west, -1 = all red. */
export function phase(g: Game, i: number): number {
  const a = g.s.lightA[i] || LIGHT_DEFAULT, b = g.s.lightB[i] || LIGHT_DEFAULT;
  const cy = a + b + 2 * LIGHT_CLEAR;
  let t = (g.s.time + i * 1.7) % cy;
  if (t < a) return 0;
  t -= a;
  if (t < LIGHT_CLEAR) return -1;
  t -= LIGHT_CLEAR;
  return t < b ? 1 : -1;
}

function bag(m: Map<number, Vehicle[]>, k: number): Vehicle[] {
  let a = m.get(k);
  if (!a) { a = []; m.set(k, a); }
  return a;
}

/**
 * Does vehicle o hold up a vehicle behind it that entered its tile the same way but leaves through eout?
 * Turning and straight paths share the entry lane only for the first few metres; once o is past
 * that part, the one behind can take its own path (a car turning right need not wait for one turning left).
 */
const inLane = (g: Game, o: Vehicle, eout: number): boolean =>
  o.eout === eout || g.ctl(o.tile) || o.s - o.vlen / 2 < SHARED[o.ein * 4 + o.eout][o.ein * 4 + eout];

/** The rearmost vehicle that entered tile n through ein (and that holds up a movement towards eout, if given). */
function laneLast(g: Game, n: number, ein: number, ex: Vehicle | null, eout = -1): Vehicle | null {
  let m: Vehicle | null = null;
  const L = g.occ.get(n);
  if (L) for (const o of L) if (o !== ex && o.ein === ein && (eout < 0 || inLane(g, o, eout)) && (!m || o.s < m.s)) m = o;
  return m;
}

export const eoutAt = (g: Game, c: Vehicle, ri: number): number =>
  ri < c.route.length - 1 ? g.dirTo(c.route[ri], c.route[ri + 1]) : c.fout;
export const einAt = (g: Game, c: Vehicle, ri: number): number => (ri === 0 ? c.sein : OPP(eoutAt(g, c, ri - 1)));
export const pathFor = (g: Game, n: number, ein: number, eout: number): LanePath =>
  (g.s.kind[n] === KIND.ROUNDABOUT ? PR : PN)[ein * 4 + eout];

function unbag(m: Map<number, Vehicle[]>, k: number, c: Vehicle): void {
  const L = m.get(k), i = L ? L.indexOf(c) : -1;
  if (i >= 0) L!.splice(i, 1);
}

export function unOcc(g: Game, c: Vehicle): void {
  if (c.tile >= 0) unbag(g.occ, c.tile, c);
}

/** Gives a claim back, for everyone at once (not only from the next step on). */
function dropClaim(g: Game, c: Vehicle): void {
  if (c.claim >= 0) unbag(g.cl, c.claim, c);
  c.claim = -1;
}

export function setPos(g: Game, c: Vehicle): void {
  const p = posAt(c.path, c.s);
  c.x = (c.tile % g.s.cols) * T + p[0];
  c.y = Math.floor(c.tile / g.s.cols) * T + p[1];
  c.ang = p[2];
}

function enterTile(g: Game, c: Vehicle, ri: number): void {
  unOcc(g, c);
  c.ri = ri;
  c.tile = c.route[ri];
  c.ein = einAt(g, c, ri);
  c.eout = eoutAt(g, c, ri);
  c.path = pathFor(g, c.tile, c.ein, c.eout);
  c.len = c.path.len;
  c.grant = -1;
  c.reqT = -1;
  if (c.claim !== c.route[ri + 1]) c.claim = -1;
  bag(g.occ, c.tile).push(c);
}

export function launch(g: Game, c: Vehicle): void {
  c.st = 'drive';
  c.tile = -1;
  enterTile(g, c, 0);
  c.s = 0;
  c.v = VMAX * 0.25;
  c.lim = 0;
  c.pendT = 0;
  setPos(g, c);
}

function exitRoom(g: Game, n: number, eout: number, c: Vehicle, G: Vehicle[]): boolean {
  const m = g.nb(n, eout);
  if (m < 0 || !g.s.road[m]) return true;
  let k = 1;
  for (const o of g.occ.get(n) ?? []) if (o.eout === eout) k++;
  for (const o of G) if (o !== c && o.geout === eout) k++;
  for (const o of g.cl.get(n) ?? []) if (o !== c && o.ceout === eout) k++;
  const last = laneLast(g, m, OPP(eout), null);
  return !last || last.s > 13 * k + (c.vlen - 10) + 2;
}

/** Why the last admission check failed (diagnostics). */
export let admitReason = '';
const why = (r: string, v: 1 | 2): 1 | 2 => { admitReason = r; return v; };

/** A movement reserved on a tile by a vehicle that has waited for it since time t (fairness). */
export interface Hold { mv: number; t: number }

/** Does one of the reservations on a tile conflict with movement mv there? */
const reserved = (blk: readonly Hold[], mv: number): boolean => blk.some((b) => CONFS[b.mv][mv] >= 0);

/** 0 = admitted, 1 = blocked by a conflicting vehicle, 2 = not ready (space, signal, order). */
export function admit(g: Game, c: Vehicle, n: number, ein: number, eout: number, blk: readonly Hold[], skip = -1, look = false): 0 | 1 | 2 {
  const G = g.gr.get(n) ?? [], O0 = g.occ.get(n) ?? [];
  const O = skip < 0 ? O0 : O0.filter((o) => !(o.ri < o.route.length - 1 && o.route[o.ri + 1] === skip));
  const ll = laneLast(g, n, ein, c, eout);
  if (ll && ll.s < gapOf(c, ll)) return why('lane', 2);
  if (!look && c.st === 'drive') {
    for (const o of g.occ.get(c.tile) ?? []) {
      if (o !== c && o.eout === c.eout && o.grant !== n && o.len - o.s < c.len - c.s) return why('order', 2);
    }
  }
  // a grant or claim held by a vehicle behind us in the same lane (e.g. left over from a ghost) must not hold us up
  const atEntry = c.st === 'drive' && c.tile === g.nb(n, ein);
  const behind = (o: Vehicle): boolean => atEntry && (o.st !== 'drive' || o.tile !== c.tile || o.s < c.s);
  for (const o of G) if (o !== c && o.gein === ein && !behind(o)) return why('grantedSameEntry', 2);
  const CL = g.cl.get(n) ?? [];
  for (const o of CL) if (o !== c && o.cein === ein && !behind(o)) return why('claimedSameEntry', 2);
  if (!exitRoom(g, n, eout, c, G)) return why('exitRoom', 2);
  // level crossing: barriers down. A car that holds a claim on it is already committed (it stands in the junction
  // before); the train waits for it instead.
  if (g.isXing(n) && g.xing.has(n) && c.claim !== n) return why('barrier', 2);
  if (!look && g.s.kind[n] === KIND.LIGHT && phase(g, n) !== (ein & 1)) return why('red', 2);
  if (g.s.kind[n] === KIND.ROUNDABOUT) {
    if (O.length + G.length >= 4) return why('ringFull', 2);
    const cx = (n % g.s.cols) * T + T / 2, cy = Math.floor(n / g.s.cols) * T + T / 2, ti = TH[ein] - DEL;
    for (const o of O) {
      if (o.path.r0 === undefined || o.path.r1 === undefined || o.s < o.path.r0 - 1 || o.s >= o.path.r1) continue;
      const d = (((Math.atan2(o.y - cy, o.x - cx) - ti) % TAU) + TAU) % TAU;
      if (d < 1.35 || d > TAU - 0.6) return why('ringGap', 1);
    }
    return 0;
  }
  const mv = ein * 4 + eout;
  const drive = isDrivewayMove(g, n, ein, eout), busy = drive ? 2 : 1;
  for (const o of O) {
    const z = CONFS[o.ein * 4 + o.eout][mv];
    if (z >= 0 && o.s < z + 7) return why('conflictInside', busy);
  }
  for (const o of G) if (o !== c && o.gein >= 0 && CONFS[o.gein * 4 + o.geout][mv] >= 0) return why('conflictGranted', busy);
  // a claim holder is already committed to cross; it never waits for us, so don't reserve against it
  for (const o of CL) if (o !== c && CONFS[o.cein * 4 + o.ceout][mv] >= 0) return why('conflictClaimed', 2);
  if (drive) {
    // turning into or out of a driveway: wait for a gap in the street traffic
    // (one standing still is no oncoming traffic: it gives way to a vehicle on the tile anyway)
    const S = g.s;
    for (let e = 0; e < 4; e++) {
      if (!((S.conn[n] >> e) & 1)) continue;
      const m = g.nb(n, e);
      for (const o of g.occ.get(m) ?? []) {
        if (o === c || o.ri >= o.route.length - 1 || o.route[o.ri + 1] !== n) continue;
        if (o.len - o.s > 26 || o.v < 2) continue;
        if (CONFS[e * 4 + eoutAt(g, o, o.ri + 1)][mv] >= 0) return why('gap', 2);
      }
    }
    return 0;
  }
  return reserved(blk, mv) ? why('reserved', 2) : 0;
}

/** Is tile t a junction (or a roundabout or light)? */
const inBox = (g: Game, t: number): boolean => t >= 0 && (g.ctl(t) || g.rdeg(t) >= 3);

/** Would a vehicle crossing tile n with movement mv have to give way to someone turning or committed there? */
function mustYield(g: Game, c: Vehicle, n: number, mv: number): boolean {
  for (const o of g.occ.get(n) ?? []) {
    const z = CONFS[o.ein * 4 + o.eout][mv];
    if (o !== c && z >= 0 && o.s < z + 7) return true;
  }
  for (const o of g.gr.get(n) ?? []) if (o !== c && o.gein >= 0 && CONFS[o.gein * 4 + o.geout][mv] >= 0) return true;
  for (const o of g.cl.get(n) ?? []) if (o !== c && CONFS[o.cein * 4 + o.ceout][mv] >= 0) return true;
  return false;
}

/**
 * A vehicle that has waited a long time at a junction looks for another way out of it
 * (like a driver giving up on a blocked turn) instead of waiting for the jam to clear.
 */
function tryDetour(g: Game, c: Vehicle, n: number, nein: number, neout: number): boolean {
  if (c.kind === 'bus') return false;
  const tgt = c.ph === 'out' ? c.dest : c.home;
  if (tgt.door < 0) return false;
  let best: number[] | null = null, bestCost = Infinity;
  for (let d = 0; d < 4; d++) {
    if (d === neout || !((g.s.conn[n] >> d) & 1) || !moveOK(g, n, nein, d)) continue;
    if (admit(g, c, n, nein, d, []) !== 0) continue;
    const m = g.nb(n, d), R = search(g, m, OPP(d)), st = bestArrival(g, R, g.doorT(tgt), OPP(tgt.door));
    if (st >= 0 && R.dist[st] < bestCost) { bestCost = R.dist[st]; best = tilesTo(R, st); }
  }
  if (!best) return false;
  c.route = [...c.route.slice(0, c.ri + 2), ...best];
  c.detourT = g.s.time;
  dropClaim(g, c); // it was taken for the old movement
  return true;
}

/** A request to enter tile n; `door` marks the extra place in the queue a car at its door keeps at the junction after its door tile. */
interface Req { c: Vehicle; ein: number; eout: number; door?: boolean }

export function step(g: Game, dt: number): void {
  const S = g.s;
  S.time += dt;
  g.occ.clear();
  g.gr.clear();
  g.cl.clear();
  for (const c of g.cars) {
    if (c.dead) continue;
    if (c.st === 'drive') bag(g.occ, c.tile).push(c);
    if (c.grant >= 0) bag(g.gr, c.grant).push(c);
    if (c.claim >= 0) bag(g.cl, c.claim).push(c);
  }
  const reqs = new Map<number, Req[]>();
  const req = (n: number, c: Vehicle, ein: number, eout: number, door = false) => {
    if (c.reqT < 0) c.reqT = S.time;
    let a = reqs.get(n);
    if (!a) { a = []; reqs.set(n, a); }
    a.push(door ? { c, ein, eout, door } : { c, ein, eout });
  };

  // 1. decide how far every vehicle may drive this step
  for (const c of g.cars) {
    if (c.dead) continue;
    if (c.st === 'park') {
      c.t -= dt;
      if (c.t <= 0) g.startBack(c);
      continue;
    }
    c.tt += dt;
    if (c.kind === 'bus' && c.dwell > 0 && c.st === 'drive') {
      // a bus at its stop: people get off and on
      c.dwell -= dt;
      c.lim = c.s;
      c.hold = true;
      c.red = false;
      if (c.dwell <= 0) { c.dwell = 0; busDepart(g, c); }
      continue;
    }
    if (c.st === 'pend') {
      const n = c.route[0];
      c.pendT += dt;
      if (c.pendT > 60) { g.giveUp(c); continue; } // waiting at the door blocks nobody: postpone instead of forcing in
      const eout = eoutAt(g, c, 0);
      if (entryRule(g, n, c.sein, eout) === GRANT) {
        req(n, c, c.sein, eout);
        // it only leaves when it can cross the junction after its door tile in the same go: it queues there too
        const m = c.route.length > 1 ? c.route[1] : -1;
        if (m >= 0 && !inBox(g, n) && g.mustStop(m)) req(m, c, OPP(eout), eoutAt(g, c, 1), true);
      } else {
        const ll = laneLast(g, n, c.sein, null);
        if (!ll || ll.s > gapOf(c, ll) + 1) launch(g, c);
      }
      continue;
    }
    let lim = Infinity, lead: Vehicle | null = null;
    const L = g.occ.get(c.tile) ?? [];
    c.red = false;
    for (const o of L) {
      if (o !== c && o.ein === c.ein && o.s > c.s && inLane(g, o, c.eout) && o.s - gapOf(c, o) < lim) { lim = o.s - gapOf(c, o); lead = o; }
    }
    if (c.ri < c.route.length - 1) {
      const n = c.route[c.ri + 1], nein = OPP(c.eout), neout = eoutAt(g, c, c.ri + 1);
      const rule = entryRule(g, n, nein, neout), adm = rule === GRANT;
      if (c.grant === n && c.stuck > 10 && !c.hold && c.s > c.len - 7) {
        // holding a grant without being able to move blocks others: give it back and queue again
        unbag(g.gr, n, c);
        c.grant = -1;
        dropClaim(g, c);
        c.reqT = S.time;
        c.stuck = 6;
      }
      if (c.claim >= 0 && c.stuck > 10) dropClaim(g, c); // same for a claim that cannot be used
      c.red = adm && S.kind[n] === KIND.LIGHT && c.grant !== n && phase(g, n) !== (nein & 1);
      if (rule === THROUGH && !(c.ghost > 0) && mustYield(g, c, n, nein * 4 + neout)) {
        // street traffic has priority but never drives into a car that is already turning
        lim = Math.min(lim, c.len - 5.5);
      }
      if (adm && c.grant !== n) {
        if (c.ghost > 0) { c.grant = n; c.gein = nein; c.geout = neout; }
        else {
          lim = Math.min(lim, c.len - 5.5);
          if (S.kind[c.tile] === KIND.ROUNDABOUT) {
            // leaving a roundabout: ask early and with priority so the ring never jams
            c.reqT = Math.min(c.reqT < 0 ? S.time : c.reqT, S.time - 60);
            req(n, c, nein, neout);
          } else if (c.s > c.len - 18 && (!g.mustStop(n) || c.claim === n || (c.s > c.len - 8 && c.v < 4))) {
            // everyone stops briefly at a plain junction, except a claim holder: it stopped at the one before
            if (c.stuck > 8 && !c.hold && S.time - c.detourT > 6 && c.s > c.len - 7 && tryDetour(g, c, n, nein, neout)) {
              req(n, c, nein, eoutAt(g, c, c.ri + 1));
            } else req(n, c, nein, neout);
          }
        }
      }
      if (!adm || c.grant === n) {
        const lc = laneLast(g, n, nein, c, neout);
        if (lc && c.len + lc.s - gapOf(c, lc) < lim) { lim = c.len + lc.s - gapOf(c, lc); lead = lc; }
      }
    }
    if (S.kind[c.tile] === KIND.ROUNDABOUT && c.path.r0 !== undefined && c.path.r1 !== undefined) {
      const p = c.path, r0 = p.r0 ?? 0, r1 = p.r1 ?? 0;
      const cx = (c.tile % S.cols) * T + T / 2, cy = Math.floor(c.tile / S.cols) * T + T / 2;
      const ring = (o: Vehicle) => o !== c && o.path.r0 !== undefined && o.path.r1 !== undefined && o.s >= o.path.r0 - 1 && o.s < o.path.r1 + 4;
      const ang = (o: Vehicle) => Math.atan2(o.y - cy, o.x - cx);
      // the stop line before the ring; a vehicle past it is committed to merge (stopping there would leave its nose in the ring)
      const stop = (r: number) => Math.max(0, r - 6), committed = (o: Vehicle, q0: number) => o.s >= stop(q0) + 0.5 && o.s < q0 - 1;
      if (c.s < stop(r0) + 0.5) {
        const ti = TH[c.ein] - DEL;
        for (const o of L) {
          if (!ring(o)) continue;
          const d = (((ang(o) - ti) % TAU) + TAU) % TAU;
          if (d < 0.95 || d > TAU - 0.3) { lim = Math.min(lim, stop(r0)); lead = o; }
        }
      } else if (c.s < r1) {
        const tc = ang(c);
        for (const o of L) {
          if (!ring(o)) continue;
          const a = (((tc - ang(o)) % TAU) + TAU) % TAU, l2 = c.s + a * RR - (c.vlen + o.vlen) / 2;
          if (a > 0.02 && a < 1.1 && l2 < lim) { lim = l2; lead = o; }
        }
        // the ring gives way to a vehicle that is committed to merge, at its merge point
        for (const o of L) {
          if (o === c || o.path.r0 === undefined || !committed(o, o.path.r0)) continue;
          const a = (((tc - (TH[o.ein] - DEL)) % TAU) + TAU) % TAU, l2 = c.s + a * RR - (c.vlen + o.vlen) / 2 - 1;
          if (a > 0.02 && a < 1.3 && l2 < lim) { lim = Math.max(c.s, l2); lead = o; }
        }
      }
      if (c.s >= r0 - 1) {
        // vehicles from other entries already on the exit this one takes are ahead of it in the same lane
        for (const o of L) {
          if (o === c || o.ein === c.ein || o.eout !== c.eout || o.path.r1 === undefined || o.s < o.path.r1) continue;
          const ahead = o.s - o.path.r1 - (c.s - r1);
          if (ahead > 0 && c.s + ahead - gapOf(c, o) < lim) { lim = c.s + ahead - gapOf(c, o); lead = o; }
        }
      }
    }
    if (c.kind === 'bus' && c.stopS >= 0 && c.ri === c.route.length - 1) lim = Math.min(lim, c.stopS);
    if (c.ghost > 0) { lim = Infinity; c.ghost -= dt; }
    c.hold = c.red || !!(lead && lead.hold && lim - c.s < 8);
    c.lim = lim;
  }

  // 2. hand out junction grants, oldest request first
  const prevBlk = g.blk;
  g.blk = new Map();
  for (const [n, list] of reqs) {
    list.sort((a, b) => a.c.reqT - b.c.reqT);
    const blk: Hold[] = [];
    g.blk.set(n, blk);
    for (const r of list) {
      if (r.door) {
        // a car at its door queueing for the junction after its door tile: once it could drive out but the
        // junction keeps it waiting, it reserves its way across like the vehicles waiting at the junction.
        // If it already drove off this step, this place in the queue has served its purpose.
        if (r.c.st !== 'pend') continue;
        const out = admit(g, r.c, r.c.route[0], r.c.sein, eoutAt(g, r.c, 0), []) === 0;
        if (out && S.time - r.c.reqT > DOOR_PATIENCE && admit(g, r.c, n, r.ein, r.eout, blk) === 1) {
          blk.push({ mv: r.ein * 4 + r.eout, t: r.c.reqT });
        }
        continue;
      }
      // Reservations hold back vehicles that want to enter a junction, but never one that is
      // - leaving the junction it stands in (waiting there would block that one as well),
      // - on a tile that a vehicle inside this junction is about to drive onto: that vehicle was let
      //   in on the understanding that whoever comes from there drives on into this junction,
      // - or crossing with a claim, i.e. together with the junction before (it goes first).
      const t = r.c.st === 'drive' ? r.c.tile : -1;
      const boxed = inBox(g, t);
      const makesWay = t >= 0 && (g.occ.get(n) ?? []).some((o) => o.ri < o.route.length - 1 && o.route[o.ri + 1] === t);
      let res = admit(g, r.c, n, r.ein, r.eout, boxed || makesWay || r.c.claim === n ? [] : blk);
      let claim = -1, cein = -1, ceout = -1;
      if (res === 0) {
        // don't stop inside a junction if the next tile would hold us up (including the reservations
        // of vehicles that have waited there, unless we already stand in a junction; a car at its door
        // queues there as well, so only earlier ones count), and claim that tile along with this one;
        // lights and roundabouts keep their own discipline
        const k = r.c.st === 'pend' ? 0 : r.c.ri + 1;
        if (k + 1 < r.c.route.length) {
          const m = r.c.route[k + 1];
          const m2 = eoutAt(g, r.c, k + 1), rule = entryRule(g, m, OPP(r.eout), m2);
          const mb = prevBlk.get(m) ?? [], pend = r.c.st === 'pend';
          const held = boxed ? [] : pend ? mb.filter((b) => b.t < r.c.reqT) : mb;
          if (rule === GRANT && admit(g, r.c, m, OPP(r.eout), m2, held, n, true) !== 0) res = 2;
          else if (rule === THROUGH && mustYield(g, r.c, m, OPP(r.eout) * 4 + m2)) res = 2;
          else if (rule !== FREE && !g.ctl(m)) { claim = m; cein = OPP(r.eout); ceout = m2; }
        }
      }
      if (res === 0) {
        if (r.c.st === 'pend') launch(g, r.c);
        else {
          r.c.grant = n;
          r.c.gein = r.ein;
          r.c.geout = r.eout;
          bag(g.gr, n).push(r.c);
        }
        if (claim >= 0) {
          r.c.claim = claim;
          r.c.cein = cein;
          r.c.ceout = ceout;
          bag(g.cl, claim).push(r.c);
        }
      } else if (res === 1 && S.time - r.c.reqT > 2 && !isDrivewayMove(g, n, r.ein, r.eout)) blk.push({ mv: r.ein * 4 + r.eout, t: r.c.reqT });
    }
  }

  // 3. move
  for (const c of g.cars) {
    if (c.dead || c.st !== 'drive') continue;
    const lim = c.lim;
    const vm = VMAX * c.vspd * (c.path.turn ? 0.7 : 1) * (S.road[c.tile] === ROAD.MAIN ? MAIN_SPEED : 1) * (c.ghost > 0 ? 1.15 : 1) * (g.snow ? 0.75 : 1);
    const tgt = Math.max(0, Math.min(vm, (lim - c.s) * 3));
    c.brake = tgt < c.v - 2 || (c.v < 1 && lim - c.s < 4);
    c.v += (tgt - c.v) * Math.min(1, dt * (tgt < c.v ? 9 : 2.2));
    let ns = c.s + c.v * dt;
    if (ns > lim) ns = Math.max(c.s, lim);
    c.s = ns;
    if (c.v >= 1) c.stuck = 0;
    else if (!c.hold) c.stuck += dt;
    if (c.v < 2) g.heatAcc[c.tile] += dt;
    if (c.stuck > 7 && g.rand() < dt * 0.05) g.emit({ type: 'sfx', name: 'honk' });
    if (c.stuck > STUCK_LIMIT) {
      c.ghost = 3;
      c.stuck = 0;
      S.mood = Math.max(0, S.mood - 0.5);
      S.stats.ghosts++;
    }
    if (c.kind === 'bus' && c.stopS >= 0 && c.ri === c.route.length - 1 && c.s >= c.stopS - 0.6) busAtStop(g, c);
    while (c.s >= c.len) {
      if (c.ri === c.route.length - 1) {
        if (c.kind === 'bus') { c.s = c.len - 0.01; busAtStop(g, c); break; }
        g.arrive(c);
        break;
      }
      const n = c.route[c.ri + 1];
      if (c.grant !== n && !(c.ghost > 0) && entryRule(g, n, OPP(c.eout), eoutAt(g, c, c.ri + 1)) === GRANT) { c.s = c.len; break; }
      const rest = c.s - c.len;
      enterTile(g, c, c.ri + 1);
      c.s = rest;
    }
    if (!c.dead && c.st === 'drive') setPos(g, c);
  }
  if (g.cars.some((c) => c.dead)) g.cars = g.cars.filter((c) => !c.dead);
}

/** Re-route every vehicle after the road network changed. */
export function netChanged(g: Game): void {
  g.netDirty = false;
  g.updateDoors();
  g.blk.clear();
  g.occ.clear();
  for (const c of g.cars) if (!c.dead && c.st === 'drive') bag(g.occ, c.tile).push(c);
  for (const c of g.cars) {
    if (c.dead) continue;
    c.grant = -1;
    c.claim = -1;
    c.reqT = -1;
    if (c.st === 'park') continue;
    if (c.kind === 'bus') { if (!replanBus(g, c)) g.poof(c, c.home); continue; }
    const tgt = c.ph === 'out' ? c.dest : c.home;
    if (c.st === 'pend') {
      const p = c.ph === 'out' ? g.replanOut(c) : g.planBetween(c.dest, c.home);
      if (!p) { g.poof(c, c.ph === 'out' ? c.home : c.dest); continue; }
      c.route = p.route;
      c.sein = p.sein;
      c.fout = p.fout;
      continue;
    }
    if (!g.s.road[c.tile] || !((g.cm(c.tile) >> c.eout) & 1)) { g.poof(c, c.home); continue; }
    if (c.ri === c.route.length - 1) continue;
    const n = g.nb(c.tile, c.eout);
    if (n < 0 || !g.s.road[n] || tgt.door < 0) { g.poof(c, c.home); continue; }
    const R = search(g, n, OPP(c.eout)), st = bestArrival(g, R, g.doorT(tgt), OPP(tgt.door));
    if (st < 0) { g.poof(c, c.home); continue; }
    c.route = [c.tile, ...tilesTo(R, st)];
    c.ri = 0;
    c.sein = c.ein;
    c.fout = OPP(tgt.door);
  }
  g.cars = g.cars.filter((c) => !c.dead);
}
