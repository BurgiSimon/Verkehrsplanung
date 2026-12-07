/**
 * Bus and train lines: their stops, the vehicles that run on them and travel time estimates
 * that people use to decide whether to take them.
 */
import { BUS, COST, LINE_COLORS, OPP, REGIO_EVERY, STOP, T, TRAIN, VEHICLES, VMAX } from './constants';
import { PN } from './geometry';
import type { Game } from './game';
import { alightAll, boardBus, dropPax } from './people';
import { mainStations, railPlanToStop, regioRuns, syncTrains } from './rail';
import { planToStop } from './routing';
import { eoutAt } from './traffic';
import type { Line, Vehicle } from './types';
import { fleetKey } from './werkhof';

/** Stops in the order vehicles serve them: round and round, or there and back again. */
export function lineCycle(l: Pick<Line, 'stops' | 'loop'>): number[] {
  const s = l.stops;
  if (s.length < 2) return s.slice();
  return l.loop ? s.slice() : [...s, ...s.slice(1, -1).reverse()];
}

/** Stops from cycle position i (exclusive) until `to` is reached, or Infinity. */
export function hops(cyc: number[], i: number, to: number): number {
  const n = cyc.length;
  for (let j = 1; j <= n; j++) if (cyc[(i + j) % n] === to) return j;
  return Infinity;
}

/** May someone at `stop` who wants to get to `to` board a vehicle at cycle position ci? (Not the long way round.) */
export function boardOK(cyc: number[], ci: number, stop: number, to: number): boolean {
  const h = hops(cyc, ci, to);
  if (!Number.isFinite(h)) return false;
  let best = Infinity;
  for (let k = 0; k < cyc.length; k++) if (cyc[k] === stop) best = Math.min(best, hops(cyc, k, to));
  return h <= best;
}

/** Everything a traveller needs to know about a line. Line id -1 is the regional railway. */
export interface LineInfo {
  id: number;
  mode: 'bus' | 'train';
  cyc: number[];
  /** Estimated seconds from cyc[k] to cyc[k + 1]. */
  seg: number[];
  /** Seconds between two vehicles. */
  headway: number;
}

const infoCache = new WeakMap<Game, { key: string; infos: LineInfo[] }>();

function segTime(g: Game, a: number, b: number, speed: number, dwell: number): number {
  const c = g.s.cols, d = Math.abs((a % c) - (b % c)) + Math.abs(Math.floor(a / c) - Math.floor(b / c));
  return (d * 1.3 * T) / speed + dwell;
}

export function lineInfos(g: Game): LineInfo[] {
  const S = g.s;
  const key = `${g.netV}|${S.lines.map((l) => `${l.id}:${l.n}:${l.loop ? 1 : 0}:${l.stops.join(',')}`).join(';')}`;
  const hit = infoCache.get(g);
  if (hit && hit.key === key) return hit.infos;
  const infos: LineInfo[] = [];
  for (const l of S.lines) {
    const cyc = lineCycle(l);
    if (cyc.length < 2 || l.n < 1) continue;
    const bus = l.mode === 'bus';
    const speed = bus ? VMAX * VEHICLES.bus.speed * 0.75 : TRAIN.speed * 0.6;
    const seg = cyc.map((a, k) => segTime(g, a, cyc[(k + 1) % cyc.length], speed, bus ? BUS.dwell : TRAIN.dwell));
    const round = seg.reduce((x, y) => x + y, 0);
    infos.push({ id: l.id, mode: bus ? 'bus' : 'train', cyc, seg, headway: round / l.n });
  }
  if (regioRuns(g)) {
    const st = mainStations(g);
    if (st.length >= 2) {
      const cyc = [...st, ...st.slice(1, -1).reverse()];
      const seg = cyc.map((a, k) => segTime(g, a, cyc[(k + 1) % cyc.length], TRAIN.speed * 0.8, TRAIN.dwell));
      infos.push({ id: -1, mode: 'train', cyc, seg, headway: REGIO_EVERY * 3 });
    }
  }
  infoCache.set(g, { key, infos });
  return infos;
}

/** Estimated riding time from stop a to stop b on a line (the shorter way), or Infinity. */
export function rideTime(L: LineInfo, a: number, b: number): number {
  let best = Infinity;
  const n = L.cyc.length;
  for (let i = 0; i < n; i++) {
    if (L.cyc[i] !== a) continue;
    let t = 0;
    for (let j = 1; j <= n; j++) {
      t += L.seg[(i + j - 1) % n];
      if (L.cyc[(i + j) % n] === b) { best = Math.min(best, t); break; }
    }
  }
  return best;
}

// ---------------------------------------------------------------- editing

/** Why a line with these stops cannot be made (an i18n key), or ''. */
export function lineProblem(g: Game, mode: 'bus' | 'rail', stops: number[], loop = false): string {
  const kind = mode === 'bus' ? STOP.BUS : STOP.STATION;
  if (stops.length < 2 || new Set(stops).size < 2) return 'toast.lineShort';
  if (stops.some((i) => g.s.stop[i] !== kind)) return 'toast.lineStops';
  const cyc = lineCycle({ stops, loop: loop && stops.length >= 3 });
  for (let k = 0; k < cyc.length; k++) if (!linked(g, mode, cyc[k], cyc[(k + 1) % cyc.length])) return 'toast.lineGap';
  return '';
}

/** Can a vehicle of the line get from stop a to stop b? */
export function linked(g: Game, mode: 'bus' | 'rail', a: number, b: number): boolean {
  const m = mode === 'bus' ? g.s.conn[a] : g.s.rconn[a];
  for (let e = 0; e < 4; e++) {
    if (!((m >> e) & 1)) continue;
    if (mode === 'bus' ? planToStop(g, a, e, b) : railPlanToStop(g, a, e, b)) return true;
  }
  return false;
}

export function createLine(g: Game, mode: 'bus' | 'rail', stops: number[], loop: boolean): Line | null {
  const S = g.s;
  const why = lineProblem(g, mode, stops, loop);
  if (why) { g.toast(why); return null; }
  if (!g.take(fleetKey(mode)) || !g.payOther(mode === 'bus' ? COST.bus : COST.train)) return null;
  const id = S.lines.reduce((m, l) => Math.max(m, l.id), 0) + 1;
  const l: Line = { id, mode, stops: stops.slice(), loop: loop && stops.length >= 3, n: 1, color: LINE_COLORS[(id - 1) % LINE_COLORS.length] };
  S.lines.push(l);
  g.netDirty = true;
  g.editN++;
  g.emit({ type: 'sfx', name: mode === 'bus' ? 'bus' : 'horn' });
  return l;
}

/** Adds or takes away vehicles (half the price back; in the Dorfjahr they come from the Werkhof). */
export function setLineVehicles(g: Game, l: Line, n: number): boolean {
  const max = l.mode === 'bus' ? BUS.max : TRAIN.max, price = l.mode === 'bus' ? COST.bus : COST.train;
  n = Math.max(1, Math.min(max, n));
  if (n === l.n) return false;
  if (n < l.n) g.refund(Math.floor(price / 2) * (l.n - n));
  else if (!g.take(fleetKey(l.mode), n - l.n) || !g.payOther(price * (n - l.n))) return false;
  l.n = n;
  g.netDirty = true;
  g.editN++;
  return true;
}

export function deleteLine(g: Game, l: Line): void {
  const S = g.s;
  g.refund(Math.floor((l.mode === 'bus' ? COST.bus : COST.train) / 2) * l.n);
  S.lines = S.lines.filter((q) => q !== l);
  strand(g, l.id);
  g.netDirty = true;
  g.editN++;
  g.emit({ type: 'sfx', name: 'erase' });
}

export function setLineLoop(g: Game, l: Line, loop: boolean): void {
  l.loop = loop && l.stops.length >= 3;
  for (const c of g.cars) if (c.line === l.id) c.ci = Math.min(c.ci, lineCycle(l).length - 1);
  for (const t of g.trains) if (t.line === l.id) t.ci = Math.min(t.ci, lineCycle(l).length - 1);
  g.netDirty = true;
  g.editN++;
}

/** People waiting for a line that is gone look for another way. */
function strand(g: Game, line: number, stop = -1): void {
  for (const [t, L] of g.waiting) {
    for (const p of L.filter((q) => q.line === line || t === stop)) dropPax(g, p, t);
  }
}

/** A stop was removed: lines skip it, lines with fewer than two stops end. */
export function removeStopFromLines(g: Game, i: number): void {
  const S = g.s;
  for (const l of S.lines) l.stops = l.stops.filter((t) => t !== i);
  const gone = S.lines.filter((l) => new Set(l.stops).size < 2);
  for (const l of gone) g.refund(Math.floor((l.mode === 'bus' ? COST.bus : COST.train) / 2) * l.n);
  S.lines = S.lines.filter((l) => new Set(l.stops).size >= 2);
  for (const l of S.lines) if (!l.loop || l.stops.length < 3) l.loop = l.loop && l.stops.length >= 3;
  strand(g, -99, i);
  for (const l of gone) strand(g, l.id);
}

// ---------------------------------------------------------------- buses

const lineOf = (g: Game, id: number): Line | undefined => g.s.lines.find((l) => l.id === id);

/** Where a bus halts on the stop tile it drives to. */
const stopPoint = (ein: number, fout: number): number => PN[ein * 4 + fout].len * 0.62;

function spawnBus(g: Game, l: Line): boolean {
  const cyc = lineCycle(l), S = g.s, s0 = cyc[0];
  if (!S.road[s0] || S.b.length === 0) return false;
  for (let e = 0; e < 4; e++) {
    if (!((S.conn[s0] >> e) & 1)) continue;
    const p = planToStop(g, s0, e, cyc[1]);
    if (!p) continue;
    const c = g.spawnVehicle('bus', S.b[0], S.b[0], null, p);
    c.line = l.id;
    c.ci = 1;
    c.color = l.color;
    const last = p.route.length - 1;
    c.stopS = stopPoint(last === 0 ? e : OPP(g.dirTo(p.route[last - 1], p.route[last])), p.fout);
    return true;
  }
  return false;
}

/** Makes the number of buses and trains on each line match the line. */
export function syncLines(g: Game): void {
  const S = g.s, ids = new Set(S.lines.filter((l) => l.mode === 'bus').map((l) => l.id));
  for (const c of g.cars) if (c.kind === 'bus' && !c.dead && !ids.has(c.line)) g.poof(c, c.home);
  for (const l of S.lines) {
    if (l.mode !== 'bus') continue;
    const mine = g.cars.filter((c) => !c.dead && c.kind === 'bus' && c.line === l.id);
    for (let k = mine.length; k < l.n; k++) if (!spawnBus(g, l)) break;
    for (let k = l.n; k < mine.length; k++) g.poof(mine[k], mine[k].home);
  }
  g.cars = g.cars.filter((c) => !c.dead);
  syncTrains(g);
}

/** The bus has reached its stop: people get off and on. */
export function busAtStop(g: Game, c: Vehicle): void {
  if (c.dwell > 0) return;
  const stop = c.route[c.route.length - 1];
  const out = alightAll(g, c, stop), inn = boardBus(g, c, stop);
  c.dwell = BUS.dwell + BUS.perPax * (out + inn);
  c.v = 0;
  c.stopS = -1;
  if (out + inn) g.emit({ type: 'sfx', name: 'bus' });
}

/** Dwell is over: on to the next stop of the line. */
export function busDepart(g: Game, c: Vehicle): void {
  const l = lineOf(g, c.line);
  if (!l) { g.poof(c, c.home); return; }
  const cyc = lineCycle(l);
  for (let k = 0; k < cyc.length; k++) {
    c.ci = (c.ci + 1) % cyc.length;
    const p = planToStop(g, c.tile, c.ein, cyc[c.ci]);
    if (!p) continue;
    setRoute(g, c, p.route, p.fout);
    return;
  }
  c.dwell = 2; // nowhere to go right now: wait a little
}

function setRoute(g: Game, c: Vehicle, route: number[], fout: number): void {
  c.route = route;
  c.ri = 0;
  c.sein = c.ein;
  c.fout = fout;
  c.eout = eoutAt(g, c, 0);
  const last = route.length - 1;
  const ein = last === 0 ? c.ein : OPP(g.dirTo(route[last - 1], route[last]));
  c.stopS = stopPoint(ein, fout);
  c.grant = -1;
  c.claim = -1;
  c.reqT = -1;
}

/** After the network changed: the bus drives on to its stop by the new way, or vanishes if it cannot. */
export function replanBus(g: Game, c: Vehicle): boolean {
  const l = lineOf(g, c.line);
  if (!l) return false;
  const cyc = lineCycle(l);
  if (c.ci >= cyc.length) c.ci = 0;
  const target = cyc[c.ci];
  if (c.st === 'pend') {
    const s0 = c.route[0];
    if (!g.s.road[s0]) return false;
    const p = planToStop(g, s0, c.sein, target);
    if (!p) return false;
    c.route = p.route;
    c.fout = p.fout;
    const last = p.route.length - 1;
    c.stopS = stopPoint(last === 0 ? c.sein : OPP(g.dirTo(p.route[last - 1], p.route[last])), p.fout);
    return true;
  }
  if (!g.s.road[c.tile] || !((g.s.conn[c.tile] >> c.eout) & 1)) {
    // driving through its own stop tile, or the way on is gone
    return c.dwell > 0 || (c.ri === c.route.length - 1 && g.s.road[c.tile] > 0);
  }
  if (c.dwell > 0 || c.ri === c.route.length - 1) return true;
  const n = g.nb(c.tile, c.eout);
  if (n < 0 || !g.s.road[n]) return false;
  const p = planToStop(g, n, OPP(c.eout), target);
  if (!p) return false;
  c.route = [c.tile, ...p.route];
  c.ri = 0;
  c.sein = c.ein;
  c.fout = p.fout;
  const last = c.route.length - 1;
  c.stopS = stopPoint(OPP(g.dirTo(c.route[last - 1], c.route[last])), p.fout);
  return true;
}
