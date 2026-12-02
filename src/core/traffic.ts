/**
 * Vehicle movement and junction control.
 *
 * Every road tile is traversed along a precomputed lane path chosen by its entry and exit edge.
 * Vehicles follow the vehicle ahead in their lane. Junction tiles (three or more connections,
 * roundabouts and traffic lights) must be entered with a grant, handed out first-come-first-served
 * with a position-aware conflict check, a "don't block the box" exit check and a one-tile lookahead.
 */
import { KIND, LIGHT_CLEAR, LIGHT_DEFAULT, MAIN_SPEED, OPP, ROAD, T, TAU, VMAX } from './constants';
import { CONFS, DEL, PN, PR, RR, TH, posAt, type LanePath } from './geometry';
import type { Game } from './game';
import { dijkstra, recon } from './routing';
import type { Vehicle } from './types';

const gapOf = (a: Vehicle, b: Vehicle): number => (a.vlen + b.vlen) / 2 + 2.5;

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

function laneLast(g: Game, n: number, ein: number, ex: Vehicle | null): Vehicle | null {
  let m: Vehicle | null = null;
  const L = g.occ.get(n);
  if (L) for (const o of L) if (o !== ex && o.ein === ein && (!m || o.s < m.s)) m = o;
  return m;
}

export const eoutAt = (g: Game, c: Vehicle, ri: number): number =>
  ri < c.route.length - 1 ? g.dirTo(c.route[ri], c.route[ri + 1]) : c.fout;
export const einAt = (g: Game, c: Vehicle, ri: number): number => (ri === 0 ? c.sein : OPP(eoutAt(g, c, ri - 1)));
export const pathFor = (g: Game, n: number, ein: number, eout: number): LanePath =>
  (g.s.kind[n] === KIND.ROUNDABOUT ? PR : PN)[ein * 4 + eout];

export function unOcc(g: Game, c: Vehicle): void {
  if (c.tile < 0) return;
  const L = g.occ.get(c.tile);
  if (L) {
    const k = L.indexOf(c);
    if (k >= 0) L.splice(k, 1);
  }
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
  const last = laneLast(g, m, OPP(eout), null);
  return !last || last.s > 13 * k + (c.vlen - 10) + 2;
}

/** 0 = admitted, 1 = blocked by a conflicting vehicle, 2 = not ready (space, signal, order). */
function admit(g: Game, c: Vehicle, n: number, ein: number, eout: number, blk: number[], skip = -1, look = false): 0 | 1 | 2 {
  const G = g.gr.get(n) ?? [], O0 = g.occ.get(n) ?? [];
  const O = skip < 0 ? O0 : O0.filter((o) => !(o.ri < o.route.length - 1 && o.route[o.ri + 1] === skip));
  const ll = laneLast(g, n, ein, c);
  if (ll && ll.s < gapOf(c, ll)) return 2;
  if (!look && c.st === 'drive') {
    for (const o of g.occ.get(c.tile) ?? []) {
      if (o !== c && o.eout === c.eout && o.grant !== n && o.len - o.s < c.len - c.s) return 2;
    }
  }
  for (const o of G) if (o !== c && o.gein === ein) return 2;
  if (!exitRoom(g, n, eout, c, G)) return 2;
  if (!look && g.s.kind[n] === KIND.LIGHT && phase(g, n) !== (ein & 1)) return 2;
  if (g.s.kind[n] === KIND.ROUNDABOUT) {
    if (O.length + G.length >= 4) return 2;
    const cx = (n % g.s.cols) * T + T / 2, cy = Math.floor(n / g.s.cols) * T + T / 2, ti = TH[ein] - DEL;
    for (const o of O) {
      if (o.path.r0 === undefined || o.path.r1 === undefined || o.s < o.path.r0 - 1 || o.s >= o.path.r1) continue;
      const d = (((Math.atan2(o.y - cy, o.x - cx) - ti) % TAU) + TAU) % TAU;
      if (d < 1.35 || d > TAU - 0.6) return 1;
    }
    return 0;
  }
  const mv = ein * 4 + eout;
  for (const o of O) {
    const z = CONFS[o.ein * 4 + o.eout][mv];
    if (z >= 0 && o.s < z + 7) return 1;
  }
  for (const o of G) if (o !== c && o.gein >= 0 && CONFS[o.gein * 4 + o.geout][mv] >= 0) return 1;
  for (const b of blk) if (CONFS[b][mv] >= 0) return 2;
  return 0;
}

interface Req { c: Vehicle; ein: number; eout: number }

export function step(g: Game, dt: number): void {
  const S = g.s;
  S.time += dt;
  g.occ.clear();
  g.gr.clear();
  for (const c of g.cars) {
    if (c.dead) continue;
    if (c.st === 'drive') bag(g.occ, c.tile).push(c);
    if (c.grant >= 0) bag(g.gr, c.grant).push(c);
  }
  const reqs = new Map<number, Req[]>();
  const req = (n: number, c: Vehicle, ein: number, eout: number) => {
    if (c.reqT < 0) c.reqT = S.time;
    let a = reqs.get(n);
    if (!a) { a = []; reqs.set(n, a); }
    a.push({ c, ein, eout });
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
    if (c.st === 'pend') {
      const n = c.route[0];
      c.pendT += dt;
      if (c.pendT > 18) { launch(g, c); c.ghost = 3; S.stats.ghosts++; continue; }
      if (g.needAdm(n)) req(n, c, c.sein, eoutAt(g, c, 0));
      else {
        const ll = laneLast(g, n, c.sein, null);
        if (!ll || ll.s > gapOf(c, ll) + 1) launch(g, c);
      }
      continue;
    }
    let lim = Infinity, lead: Vehicle | null = null;
    const L = g.occ.get(c.tile) ?? [];
    c.red = false;
    for (const o of L) {
      if (o !== c && o.ein === c.ein && o.s > c.s && o.s - gapOf(c, o) < lim) { lim = o.s - gapOf(c, o); lead = o; }
    }
    if (c.ri < c.route.length - 1) {
      const n = c.route[c.ri + 1], nein = OPP(c.eout), adm = g.needAdm(n);
      c.red = adm && S.kind[n] === KIND.LIGHT && c.grant !== n && phase(g, n) !== (nein & 1);
      if (adm && c.grant !== n) {
        if (c.ghost > 0) { c.grant = n; c.gein = nein; c.geout = eoutAt(g, c, c.ri + 1); }
        else {
          lim = Math.min(lim, c.len - 5.5);
          if (S.kind[c.tile] === KIND.ROUNDABOUT) {
            // leaving a roundabout: ask early and with priority so the ring never jams
            c.reqT = Math.min(c.reqT < 0 ? S.time : c.reqT, S.time - 60);
            req(n, c, nein, eoutAt(g, c, c.ri + 1));
          } else if (c.s > c.len - 18 && (!g.mustStop(n) || (c.s > c.len - 8 && c.v < 4))) {
            req(n, c, nein, eoutAt(g, c, c.ri + 1));
          }
        }
      }
      if (!adm || c.grant === n) {
        const lc = laneLast(g, n, nein, c);
        if (lc && c.len + lc.s - gapOf(c, lc) < lim) { lim = c.len + lc.s - gapOf(c, lc); lead = lc; }
      }
    }
    if (S.kind[c.tile] === KIND.ROUNDABOUT && c.path.r0 !== undefined && c.path.r1 !== undefined) {
      const p = c.path, r0 = p.r0 ?? 0, r1 = p.r1 ?? 0;
      const cx = (c.tile % S.cols) * T + T / 2, cy = Math.floor(c.tile / S.cols) * T + T / 2;
      const ring = (o: Vehicle) => o !== c && o.path.r0 !== undefined && o.path.r1 !== undefined && o.s >= o.path.r0 - 1 && o.s < o.path.r1 + 4;
      const ang = (o: Vehicle) => Math.atan2(o.y - cy, o.x - cx);
      if (c.s < r0 - 1) {
        const ti = TH[c.ein] - DEL;
        for (const o of L) {
          if (!ring(o)) continue;
          const d = (((ang(o) - ti) % TAU) + TAU) % TAU;
          if (d < 0.95 || d > TAU - 0.3) { lim = Math.min(lim, Math.max(0, r0 - 6)); lead = o; }
        }
      } else if (c.s < r1) {
        const tc = ang(c);
        for (const o of L) {
          if (!ring(o)) continue;
          const a = (((tc - ang(o)) % TAU) + TAU) % TAU, l2 = c.s + a * RR - (c.vlen + o.vlen) / 2;
          if (a > 0.02 && a < 1.1 && l2 < lim) { lim = l2; lead = o; }
        }
      }
    }
    if (c.ghost > 0) { lim = Infinity; c.ghost -= dt; }
    c.hold = c.red || !!(lead && lead.hold && lim - c.s < 8);
    c.lim = lim;
  }

  // 2. hand out junction grants, oldest request first
  for (const [n, list] of reqs) {
    list.sort((a, b) => a.c.reqT - b.c.reqT);
    const blk: number[] = [];
    for (const r of list) {
      let res = admit(g, r.c, n, r.ein, r.eout, blk);
      if (res === 0) {
        // don't stop inside a junction if the next one is blocked
        const k = r.c.st === 'pend' ? 0 : r.c.ri + 1;
        if (k + 1 < r.c.route.length) {
          const m = r.c.route[k + 1];
          if (g.needAdm(m) && admit(g, r.c, m, OPP(r.eout), eoutAt(g, r.c, k + 1), [], n, true) !== 0) res = 2;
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
      } else if (res === 1 && S.time - r.c.reqT > 2) blk.push(r.ein * 4 + r.eout);
    }
  }

  // 3. move
  for (const c of g.cars) {
    if (c.dead || c.st !== 'drive') continue;
    const lim = c.lim;
    const vm = VMAX * c.vspd * (c.path.turn ? 0.7 : 1) * (S.road[c.tile] === ROAD.MAIN ? MAIN_SPEED : 1) * (c.ghost > 0 ? 1.15 : 1);
    const tgt = Math.max(0, Math.min(vm, (lim - c.s) * 3));
    c.v += (tgt - c.v) * Math.min(1, dt * (tgt < c.v ? 9 : 2.2));
    let ns = c.s + c.v * dt;
    if (ns > lim) ns = Math.max(c.s, lim);
    c.s = ns;
    if (c.v >= 1) c.stuck = 0;
    else if (!c.hold) c.stuck += dt;
    if (c.v < 2) g.heatAcc[c.tile] += dt;
    if (c.stuck > 7 && g.rand() < dt * 0.05) g.emit({ type: 'sfx', name: 'honk' });
    if (c.stuck > 16) {
      c.ghost = 3;
      c.stuck = 0;
      S.mood = Math.max(0, S.mood - 0.5);
      S.stats.ghosts++;
    }
    while (c.s >= c.len) {
      if (c.ri === c.route.length - 1) { g.arrive(c); break; }
      const n = c.route[c.ri + 1];
      if (g.needAdm(n) && c.grant !== n && !(c.ghost > 0)) { c.s = c.len; break; }
      const rest = c.s - c.len;
      enterTile(g, c, c.ri + 1);
      c.s = rest;
    }
    if (!c.dead && c.st === 'drive') setPos(g, c);
  }
  if (g.cars.some((c) => c.dead)) g.cars = g.cars.filter((c) => !c.dead);
  g.economy(dt);
}

/** Re-route every vehicle after the road network changed. */
export function netChanged(g: Game): void {
  g.netDirty = false;
  g.updateDoors();
  g.occ.clear();
  for (const c of g.cars) if (!c.dead && c.st === 'drive') bag(g.occ, c.tile).push(c);
  for (const c of g.cars) {
    if (c.dead) continue;
    c.grant = -1;
    c.reqT = -1;
    if (c.st === 'park') continue;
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
    const D = dijkstra(g, n), t = g.doorT(tgt);
    if (!isFinite(D.dist[t])) { g.poof(c, c.home); continue; }
    c.route = [c.tile, ...recon(D.prev, t)];
    c.ri = 0;
    c.sein = c.ein;
    c.fout = OPP(tgt.door);
  }
  g.cars = g.cars.filter((c) => !c.dead);
}
