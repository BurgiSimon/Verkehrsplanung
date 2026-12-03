import { checkAchievements } from './achievements';
import {
  COST, DAY, DELIVERY_AMOUNT, DX, DY, FAMILY_NAMES, HOUSE_COLORS, KIND, LEVEL_BONUS, LIGHT_DEFAULT, LIGHT_MAX, LIGHT_MIN,
  MOOD_GROWTH, OPP, ROAD, SEASON_DAYS, SERVICES, SERVICE_TYPES, START_MONEY, STOCK_MAX, STOCK_START, T, TER, TOWN_NAMES,
  UNLOCK, VEHICLES, VMAX, LEVELS, houseCap, tripsForLevel,
  type BuildingType, type MapSize, type MapType, type ServiceType, type Tool, type VehicleKind,
} from './constants';
import { PN } from './geometry';
import { generateMap } from './mapgen';
import { pick, rng } from './rng';
import { plan, planFrom, planTrip, type Plan, type TripPlan } from './routing';
import { netChanged, step, unOcc, type Hold } from './traffic';
import type { Building, DayStat, GameEvent, GameState, Stats, TodayStat, Vehicle } from './types';

export const SAVE_VERSION = 2;
/** Highest level; saves are clamped to it as well. */
export const MAX_LEVEL = 999;

export const isShop = (t: BuildingType): t is ServiceType => t !== 'house' && t !== 'gate';

export function emptyStats(): Stats {
  return {
    days: [], today: { day: 0, trips: 0, time: 0, deliveries: 0 },
    deliveries: 0, trees: 0, bridges: 0, lightTweaks: 0, roundabouts: 0, mainRoads: 0, nightTrips: 0, ghosts: 0,
  };
}

export function makeBuilding(id: number, x: number, y: number, t: BuildingType, c: string, n: string): Building {
  return {
    id, x, y, t, c, n, door: -1, stock: isShop(t) ? STOCK_START : 0, visits: 0, deliveries: 0, log: [],
    want: null, wt: 2, waitUn: 0, tryT: 0, car: null, vis: 0, trucks: 0, dispatchT: 6, vanT: 0,
  };
}

/** Badge counters that undo rolls back together with the map. */
type BuildCounters = Pick<Stats, 'trees' | 'bridges' | 'mainRoads' | 'roundabouts' | 'lightTweaks'>;

interface UndoSnap {
  ter: Uint8Array; road: Uint8Array; conn: Uint8Array; kind: Uint8Array;
  lightA: Uint8Array; lightB: Uint8Array; money: number; earned: number;
  counters: BuildCounters; freeRoads: number[];
}

export type Listener = (e: GameEvent) => void;

export class Game {
  s: GameState;
  /** Driveway bits per road tile (towards buildings). Derived. */
  drive = new Uint8Array(0);
  /** Building index per tile or -1. Derived. */
  bld = new Int16Array(0);
  /** Congestion memory per tile (average waiting vehicles). */
  heat = new Float32Array(0);
  heatAcc = new Float32Array(0);
  cars: Vehicle[] = [];
  occ = new Map<number, Vehicle[]>();
  gr = new Map<number, Vehicle[]>();
  /** Vehicles holding a claim on each tile (see Vehicle.claim). */
  cl = new Map<number, Vehicle[]>();
  /** Movements reserved by long-waiting vehicles at each junction during the last step (fairness). */
  blk = new Map<number, Hold[]>();
  netDirty = false;
  /** Incremented on every player edit; used to detect no-op gestures. */
  editN = 0;
  readonly rand: () => number;
  tripStat = { n: 0, r: 0 };
  private carId = 0;
  private hAcc = 0;
  private secAcc = 0;
  private listeners: Listener[] = [];
  private undoStack: UndoSnap[] = [];
  private lastDay = 0;
  private lastSeason = 0;

  constructor(state: GameState, rand?: () => number) {
    this.s = state;
    this.rand = rand ?? rng(state.seed * 7 + Math.floor(state.time) + 13);
    this.rebuildRuntime();
  }

  rebuildRuntime(): void {
    const N = this.s.cols * this.s.rows;
    this.drive = new Uint8Array(N);
    this.bld = new Int16Array(N).fill(-1);
    this.heat = new Float32Array(N);
    this.heatAcc = new Float32Array(N);
    this.s.b.forEach((b, k) => { b.id = k; this.bld[this.I(b.x, b.y)] = k; });
    this.cars = [];
    this.occ.clear();
    this.gr.clear();
    this.cl.clear();
    this.blk.clear();
    this.updateDoors();
    this.lastDay = this.dayN();
    this.lastSeason = this.season();
    this.restoreToday();
  }

  /** Keeps the saved running totals of today, or starts a fresh day. */
  private restoreToday(): void {
    const S = this.s, day = this.dayN(), td = S.stats.today, last = S.stats.days[S.stats.days.length - 1];
    if (td.day === day) return;
    // saved in the second after midnight: the day change still has to record that day
    if (td.day === day - 1 && td.day >= 1 && (!last || last.day < td.day)) { this.lastDay = td.day; return; }
    S.stats.today = { day, trips: 0, time: 0, deliveries: 0 };
  }

  // ---------------------------------------------------------------- events
  on(fn: Listener): () => void {
    this.listeners.push(fn);
    return () => { this.listeners = this.listeners.filter((f) => f !== fn); };
  }
  emit(e: GameEvent): void { for (const fn of this.listeners) fn(e); }
  private toast(key: string, params?: Record<string, string | number>): void { this.emit({ type: 'toast', key, params }); }

  // ---------------------------------------------------------------- grid helpers
  I(x: number, y: number): number { return y * this.s.cols + x; }
  inb(x: number, y: number): boolean { return x >= 0 && y >= 0 && x < this.s.cols && y < this.s.rows; }
  nb(i: number, d: number): number {
    const x = (i % this.s.cols) + DX[d], y = Math.floor(i / this.s.cols) + DY[d];
    return this.inb(x, y) ? this.I(x, y) : -1;
  }
  dirTo(a: number, b: number): number {
    const d = b - a;
    return d === -this.s.cols ? 0 : d === 1 ? 1 : d === this.s.cols ? 2 : 3;
  }
  cm(i: number): number { return this.s.conn[i] | this.drive[i]; }
  deg(i: number): number { let m = this.cm(i), n = 0; while (m) { n += m & 1; m >>= 1; } return n; }
  rdeg(i: number): number { let m = this.s.conn[i], n = 0; while (m) { n += m & 1; m >>= 1; } return n; }
  needAdm(i: number): boolean { return this.s.kind[i] !== KIND.PLAIN || this.deg(i) >= 3; }
  mustStop(i: number): boolean { return this.s.kind[i] === KIND.PLAIN && this.rdeg(i) >= 3; }

  hour(): number { return (6 + (this.s.time / DAY) * 24) % 24; }
  dayN(): number { return Math.floor(((this.s.time / DAY) * 24 + 6) / 24) + 1; }
  season(): number { return Math.floor((this.dayN() - 1) / SEASON_DAYS) % 4; }
  /** Darkness of the night overlay, 0 – 0.55. */
  dark(): number {
    const h = this.hour();
    if (h >= 7 && h < 18) return 0;
    if (h >= 18 && h < 21) return ((h - 18) / 3) * 0.55;
    if (h >= 5 && h < 7) return ((7 - h) / 2) * 0.55;
    return 0.55;
  }
  dusk(): number {
    const h = this.hour();
    if (h >= 17.5 && h < 20.5) return Math.sin(((h - 17.5) / 3) * Math.PI);
    if (h >= 5 && h < 7.5) return Math.sin(((h - 5) / 2.5) * Math.PI) * 0.6;
    return 0;
  }
  unlocked(t: Tool | 'bridge'): boolean { return this.s.sandbox || this.s.level >= UNLOCK[t]; }

  // ---------------------------------------------------------------- buildings
  freeT(i: number): boolean {
    return (this.s.ter[i] === TER.GRASS || this.s.ter[i] === TER.TREE) && !this.s.road[i] && this.bld[i] < 0;
  }
  gateDir(b: Building): number {
    if (b.x === 0) return 1;
    if (b.x === this.s.cols - 1) return 3;
    if (b.y === 0) return 2;
    return 0;
  }
  gate(): Building | undefined { return this.s.b.find((b) => b.t === 'gate'); }
  shops(): Building[] { return this.s.b.filter((b) => isShop(b.t)); }
  houses(): Building[] { return this.s.b.filter((b) => b.t === 'house'); }

  /** Land reachable from the start without crossing water. */
  regionA(): Uint8Array {
    const m = new Uint8Array(this.s.cols * this.s.rows), q = [this.I(this.s.start[0], this.s.start[1])];
    m[q[0]] = 1;
    while (q.length) {
      const u = q.pop()!;
      for (let d = 0; d < 4; d++) {
        const v = this.nb(u, d);
        if (v >= 0 && !m[v] && this.s.ter[v] !== TER.WATER) { m[v] = 1; q.push(v); }
      }
    }
    return m;
  }

  addBuilding(x: number, y: number, t: BuildingType): Building {
    const h = t === 'house';
    const b = makeBuilding(this.s.b.length, x, y, t,
      h ? pick(HOUSE_COLORS, this.rand) : t === 'gate' ? '#2f6fb5' : SERVICES[t].color,
      h ? pick(FAMILY_NAMES, this.rand) : '');
    const i = this.I(x, y);
    if (this.s.ter[i] === TER.TREE) this.s.ter[i] = TER.GRASS;
    this.s.b.push(b);
    this.bld[i] = b.id;
    this.emit({ type: 'invalidate', tiles: [i] });
    return b;
  }

  /**
   * Tiles from which a road could still link up with the town entrance: a flood fill through roads
   * and buildable land (water too once bridges are unlocked). Tile `block` counts as built on.
   */
  reachMask(block = -1, seeds = this.reachSeeds()): Uint8Array {
    const S = this.s, m = new Uint8Array(S.cols * S.rows), bridges = this.unlocked('bridge'), q: number[] = [];
    const pass = (i: number) => i !== block && this.bld[i] < 0
      && (S.road[i] > 0 || S.ter[i] === TER.GRASS || S.ter[i] === TER.TREE || (bridges && S.ter[i] === TER.WATER));
    const add = (i: number) => { if (i >= 0 && !m[i] && pass(i)) { m[i] = 1; q.push(i); } };
    for (const i of seeds) add(i);
    while (q.length) {
      const u = q.pop()!;
      for (let d = 0; d < 4; d++) add(this.nb(u, d));
    }
    return m;
  }

  /**
   * Where the reach fill starts: the entry tile of the town entrance. Vans come from there, so every
   * building must be able to link up with it. (The tiles around the starter bakery are no good as a
   * start: one of them may be a pocket that houses have walled in.)
   */
  private reachSeeds(): number[] {
    const S = this.s, gate = this.gate(), home = S.b.find((b) => b.t !== 'gate');
    if (gate) {
      const seeds = [this.nb(this.I(gate.x, gate.y), this.gateDir(gate))];
      if (!home || this.reachable(home, this.reachMask(-1, seeds))) return seeds;
    }
    // no entrance, or an old save where it is walled in already: grow from the village centre instead
    if (!home) return [this.I(S.start[0], S.start[1])];
    if (home.door >= 0) return [this.doorT(home)];
    return [0, 1, 2, 3].map((d) => this.nb(this.I(home.x, home.y), d));
  }

  /** Does tile i have a neighbour in mask m? */
  private touches(i: number, m: Uint8Array): boolean {
    for (let d = 0; d < 4; d++) { const j = this.nb(i, d); if (j >= 0 && m[j]) return true; }
    return false;
  }

  /** Could a road still reach building b (for the gate: its entry tile)? */
  private reachable(b: Building, m: Uint8Array): boolean {
    const i = this.I(b.x, b.y);
    if (b.t !== 'gate') return this.touches(i, m);
    const e = this.nb(i, this.gateDir(b));
    return e >= 0 && m[e] > 0;
  }

  placeBuilding(t: BuildingType, away = false): Building | null {
    const S = this.s, A = this.regionA(), gate = this.gate(), seeds = this.reachSeeds(), reach = this.reachMask(-1, seeds);
    const gateIn = gate ? this.nb(this.I(gate.x, gate.y), this.gateDir(gate)) : -1;
    const dests = S.b.filter((b) => isShop(b.t)), same = S.b.filter((b) => b.t === t);
    const [sx, sy] = S.start;
    const bridges = this.unlocked('bridge');
    const cands: [number, number][] = [];
    for (let y = 1; y < S.rows - 1; y++) for (let x = 1; x < S.cols - 1; x++) {
      const i = this.I(x, y);
      if (!this.freeT(i) || i === gateIn) continue;
      let acc = 0, adjB = 0, adjR = 0, adjW = 0;
      for (let d = 0; d < 4; d++) {
        const j = this.nb(i, d);
        if (S.road[j]) { acc++; adjR++; } else if (this.freeT(j)) acc++;
        if (this.bld[j] >= 0) adjB++;
        if (S.ter[j] === TER.WATER) adjW++;
      }
      if (acc < 2 || adjB > 1) continue;
      let near = 99;
      for (const b of S.b) if (b.t !== 'gate') near = Math.min(near, Math.max(Math.abs(b.x - x), Math.abs(b.y - y)));
      const dc = Math.hypot(x - sx, y - sy), inA = A[i];
      let sc: number;
      if (t === 'house') {
        if (near > 2 && S.b.some((b) => b.t !== 'gate')) continue;
        sc = (away ? (adjR ? -30 : 0) + (near === 2 ? 3 : 0) : adjR * 3) - dc * 0.12 + (inA || bridges ? 0 : -60) - adjW;
      } else {
        if (near < 2) continue;
        let dd = 99, ds = 99;
        for (const b of dests) dd = Math.min(dd, Math.hypot(b.x - x, b.y - y));
        for (const b of same) ds = Math.min(ds, Math.hypot(b.x - x, b.y - y));
        const far = Math.max(S.cols, S.rows) / 2;
        sc = t === 'bakery' ? -dc
          : t === 'cafe' ? (inA ? 0 : -40) - Math.abs(dc - 6)
          : t === 'farm' ? (inA ? -20 : 0) - Math.abs(dc - far) * 0.4
          : t === 'post' ? -Math.abs(dc - 8) * 0.6 + Math.min(dd, 8) * 0.5
          : t === 'badi' ? (adjW ? 12 : -20) + (inA ? 0 : 4) - dc * 0.05
          : -Math.abs(dc - 10) * 0.5 + (inA ? 0 : 3);
        if (same.length) sc += Math.min(ds, 14) * 0.8;
        if (dd < 3) sc -= 6;
      }
      sc += this.rand() * 1.5;
      cands.push([sc, i]);
    }
    cands.sort((a, b) => b[0] - a[0]);
    // take the best spot that a road can reach and that cuts off neither the gate nor another building
    const before = S.b.filter((b) => this.reachable(b, reach));
    let tries = 0;
    for (const [, i] of cands) {
      if (!this.touches(i, reach)) continue;
      const m = this.reachMask(i, seeds);
      if (this.touches(i, m) && before.every((b) => this.reachable(b, m))) return this.addBuilding(i % S.cols, Math.floor(i / S.cols), t);
      if (++tries >= 40) break;
    }
    return null;
  }

  updateDoors(): void {
    const old = this.drive.slice();
    this.drive.fill(0);
    for (const b of this.s.b) {
      const ok = (k: number) => {
        const x = b.x + DX[k], y = b.y + DY[k];
        return this.inb(x, y) && this.s.road[this.I(x, y)] > 0;
      };
      if (b.t === 'gate') {
        const d = this.gateDir(b);
        b.door = ok(d) ? d : -1;
      } else if (b.door < 0 || !ok(b.door)) {
        // A new driveway goes onto the calmest street next to the building. Once placed it stays put:
        // moving it would reroute the household and could even point it at a road that leads nowhere.
        let best = -1, bp = Infinity;
        for (let k = 0; k < 4; k++) {
          const d = (b.id + k) % 4;
          if (!ok(d)) continue;
          const p = this.doorPenalty(this.I(b.x + DX[d], b.y + DY[d]));
          if (p < bp) { best = d; bp = p; }
        }
        b.door = best;
      }
      if (b.door >= 0) this.drive[this.I(b.x + DX[b.door], b.y + DY[b.door])] |= 1 << OPP(b.door);
    }
    // driveways that appeared, moved or went away must be redrawn
    const changed: number[] = [];
    for (let i = 0; i < old.length; i++) if (old[i] !== this.drive[i]) changed.push(i);
    if (changed.length) this.emit({ type: 'invalidate', tiles: changed });
  }

  /**
   * How much a driveway on road tile i gets in the way of traffic: driveways on junctions
   * (and right next to them) make cars turn in and out where the junction queues are,
   * which is where gridlocks start.
   */
  private doorPenalty(i: number): number {
    if (!this.s.conn[i]) return 3; // a lone road tile leads nowhere
    if (this.mustStop(i)) return 2;
    for (let d = 0; d < 4; d++) if ((this.s.conn[i] >> d) & 1 && this.mustStop(this.nb(i, d))) return 1;
    return 0;
  }

  /** Adds a town entrance on the border if the map has none (used for migrated saves). */
  addGateIfMissing(): void {
    if (this.gate()) return;
    const S = this.s, [sx, sy] = S.start, A = this.regionA();
    let best: [number, number] | null = null, bd = Infinity;
    for (let y = 0; y < S.rows; y++) for (let x = 0; x < S.cols; x++) {
      if (x !== 0 && y !== 0 && x !== S.cols - 1 && y !== S.rows - 1) continue;
      if ((x === 0 || x === S.cols - 1) && (y === 0 || y === S.rows - 1)) continue;
      const i = this.I(x, y);
      if (!this.freeT(i) || !A[i]) continue;
      const tmp = makeBuilding(0, x, y, 'gate', '', '');
      const inner = this.nb(i, this.gateDir(tmp));
      if (inner < 0 || this.bld[inner] >= 0 || S.ter[inner] === TER.WATER || S.ter[inner] === TER.ROCK) continue;
      const d = Math.hypot(x - sx, y - sy);
      if (d < bd) { bd = d; best = [x, y]; }
    }
    if (best) { this.addBuilding(best[0], best[1], 'gate'); this.updateDoors(); }
  }

  doorT(b: Building): number { return this.I(b.x + DX[b.door], b.y + DY[b.door]); }

  treesNear(b: Building): number {
    let n = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const x = b.x + dx, y = b.y + dy;
      if (this.inb(x, y) && this.s.ter[this.I(x, y)] === TER.TREE) n++;
    }
    return n;
  }

  // ---------------------------------------------------------------- editing
  private changed(i: number | number[] | null): void {
    this.editN++;
    this.netDirty = true;
    this.emit({ type: 'invalidate', tiles: i === null || Array.isArray(i) ? i : [i] });
  }
  canPay(c: number): boolean { return this.s.sandbox || this.s.money >= c; }
  private pay(c: number): boolean {
    if (this.s.sandbox) return true;
    if (this.s.money < c) {
      this.toast('toast.money');
      this.emit({ type: 'sfx', name: 'error' });
      return false;
    }
    this.s.money -= c;
    return true;
  }
  private refund(c: number): void { if (!this.s.sandbox) this.s.money += c; }

  /** A refunded roundabout no longer counts for badges. */
  private dropKreisel(i: number): void {
    if (this.s.kind[i] === KIND.ROUNDABOUT) this.s.stats.roundabouts = Math.max(0, this.s.stats.roundabouts - 1);
  }

  /** Refunds the road on tile i (and its junction), as if it had never been built. */
  private refundRoad(i: number): void {
    const S = this.s, st = S.stats, k = S.freeRoads.indexOf(i);
    if (S.kind[i]) this.refund(S.kind[i] === KIND.ROUNDABOUT ? COST.kreisel : COST.ampel);
    this.dropKreisel(i);
    // the free starter street only gives back what was paid to upgrade it
    this.refund(k >= 0 ? this.roadValue(i) - COST.road : this.roadValue(i));
    if (k >= 0) S.freeRoads.splice(k, 1);
    if (S.ter[i] === TER.WATER) st.bridges = Math.max(0, st.bridges - 1);
    if (S.road[i] === ROAD.MAIN) st.mainRoads = Math.max(0, st.mainRoads - 1);
  }

  /** Price of building (or upgrading to) road `type` on tile i; 0 if nothing to do, -1 if impossible. */
  roadPrice(i: number, type: number): number {
    const S = this.s;
    if (S.road[i]) return type === ROAD.MAIN && S.road[i] === ROAD.LOCAL ? COST.main - COST.road : 0;
    if (this.bld[i] >= 0 || S.ter[i] === TER.ROCK) return -1;
    if (S.ter[i] === TER.WATER) return this.unlocked('bridge') ? COST.bridge + (type === ROAD.MAIN ? COST.main - COST.road : 0) : -1;
    return (type === ROAD.MAIN ? COST.main : COST.road) + (S.ter[i] === TER.TREE ? COST.clearTree : 0);
  }

  placeRoad(i: number, type: number = ROAD.LOCAL): boolean {
    const S = this.s;
    if (S.road[i]) {
      if (type === ROAD.MAIN && S.road[i] === ROAD.LOCAL) {
        if (!this.pay(COST.main - COST.road)) return false;
        S.road[i] = ROAD.MAIN;
        S.stats.mainRoads++;
        this.emit({ type: 'sfx', name: 'place' });
        this.changed(i);
      }
      return true;
    }
    if (this.bld[i] >= 0 || S.ter[i] === TER.ROCK) return false;
    if (S.ter[i] === TER.WATER && !this.unlocked('bridge')) {
      this.toast('toast.bridgeLocked', { n: UNLOCK.bridge });
      return false;
    }
    const price = this.roadPrice(i, type);
    if (price < 0 || !this.pay(price)) return false;
    if (S.ter[i] === TER.TREE) {
      S.ter[i] = TER.GRASS;
      this.emit({ type: 'puff', x: (i % S.cols) * T + T / 2, y: Math.floor(i / S.cols) * T + T / 2, color: '#7cb85a' });
    }
    S.road[i] = type;
    if (S.ter[i] === TER.WATER) S.stats.bridges++;
    if (type === ROAD.MAIN) S.stats.mainRoads++;
    this.emit({ type: 'sfx', name: 'place' });
    this.changed(i);
    return true;
  }

  /** Connect two adjacent road tiles. */
  link(a: number, b: number): boolean {
    if (!this.s.road[a] || !this.s.road[b]) return false;
    const d = this.dirTo(a, b);
    if ((this.s.conn[a] >> d) & 1) return false;
    this.s.conn[a] |= 1 << d;
    this.s.conn[b] |= 1 << OPP(d);
    this.changed(a);
    this.emit({ type: 'invalidate', tiles: [b] });
    return true;
  }

  private roadValue(i: number): number {
    const S = this.s;
    return (S.ter[i] === TER.WATER ? COST.bridge : COST.road) + (S.road[i] === ROAD.MAIN ? COST.main - COST.road : 0);
  }

  removeRoad(i: number): void {
    const S = this.s;
    if (!S.road[i]) return;
    const touched = [i];
    for (let d = 0; d < 4; d++) {
      if ((S.conn[i] >> d) & 1) {
        const j = this.nb(i, d);
        S.conn[j] &= ~(1 << OPP(d));
        touched.push(j);
      }
    }
    S.conn[i] = 0;
    this.refundRoad(i);
    S.kind[i] = 0;
    S.road[i] = 0;
    this.changed(i);
    this.emit({ type: 'invalidate', tiles: touched });
  }

  erase(i: number): boolean {
    const S = this.s;
    if (this.bld[i] >= 0) {
      const b = S.b[this.bld[i]];
      if (b.t === 'house') this.toast('toast.houseStays', { name: b.n });
      else if (b.t === 'gate') this.toast('toast.gateStays');
      else this.toast('toast.shopStays', { shop: b.t });
      return false;
    }
    if (S.kind[i]) {
      this.refund(S.kind[i] === KIND.ROUNDABOUT ? COST.kreisel : COST.ampel);
      this.dropKreisel(i);
      S.kind[i] = 0;
      this.emit({ type: 'sfx', name: 'erase' });
      this.changed(i);
      return true;
    }
    if (S.road[i]) {
      this.removeRoad(i);
      this.emit({ type: 'sfx', name: 'erase' });
      return true;
    }
    if (S.ter[i] === TER.TREE) {
      // clearing a tree costs the same as when a road is built on it
      if (!this.pay(COST.clearTree)) return false;
      S.ter[i] = TER.GRASS;
      this.emit({ type: 'puff', x: (i % S.cols) * T + T / 2, y: Math.floor(i / S.cols) * T + T / 2, color: '#7cb85a' });
      // the eraser is free otherwise, so say what this cost (phones show no tool prices)
      if (!S.sandbox) this.emit({ type: 'toast', key: 'toast.treeFee', params: { n: COST.clearTree }, ms: 1800 });
      this.changed(i);
      return true;
    }
    return false;
  }

  plant(i: number): boolean {
    const S = this.s;
    if (S.ter[i] !== TER.GRASS || S.road[i] || this.bld[i] >= 0) return false;
    if (!this.pay(COST.tree)) return false;
    S.ter[i] = TER.TREE;
    S.stats.trees++;
    this.emit({ type: 'sfx', name: 'tree' });
    this.changed(i);
    return true;
  }

  toggleKreisel(i: number): boolean {
    const S = this.s;
    if (!S.road[i]) { this.toast('toast.kreiselRoad'); return false; }
    if (S.kind[i] === KIND.ROUNDABOUT) {
      this.dropKreisel(i);
      S.kind[i] = 0;
      this.refund(COST.kreisel);
      this.emit({ type: 'sfx', name: 'erase' });
      this.changed(i);
      return true;
    }
    if (this.deg(i) < 3) { this.toast('toast.needs3'); return false; }
    const back = S.kind[i] === KIND.LIGHT ? COST.ampel : 0;
    if (!S.sandbox && S.money + back < COST.kreisel) { this.toast('toast.money'); this.emit({ type: 'sfx', name: 'error' }); return false; }
    this.refund(back);
    this.pay(COST.kreisel);
    S.kind[i] = KIND.ROUNDABOUT;
    S.stats.roundabouts++;
    this.emit({ type: 'sfx', name: 'kreisel' });
    this.changed(i);
    return true;
  }

  /** Places a traffic light. Returns 'exists' if there already is one (the UI then opens its controls). */
  placeLight(i: number): 'ok' | 'exists' | 'fail' {
    const S = this.s;
    if (S.kind[i] === KIND.LIGHT) return 'exists';
    if (!S.road[i] || this.deg(i) < 3) { this.toast('toast.needs3'); return 'fail'; }
    const back = S.kind[i] === KIND.ROUNDABOUT ? COST.kreisel : 0;
    if (!S.sandbox && S.money + back < COST.ampel) { this.toast('toast.money'); this.emit({ type: 'sfx', name: 'error' }); return 'fail'; }
    this.refund(back);
    this.dropKreisel(i);
    this.pay(COST.ampel);
    S.kind[i] = KIND.LIGHT;
    S.lightA[i] = LIGHT_DEFAULT;
    S.lightB[i] = LIGHT_DEFAULT;
    this.emit({ type: 'sfx', name: 'place' });
    this.changed(i);
    return 'ok';
  }

  setLightTime(i: number, axis: 0 | 1, delta: number): void {
    const arr = axis === 0 ? this.s.lightA : this.s.lightB;
    const v = Math.max(LIGHT_MIN, Math.min(LIGHT_MAX, (arr[i] || LIGHT_DEFAULT) + delta));
    if (v === arr[i]) return;
    arr[i] = v;
    this.s.stats.lightTweaks++;
    this.editN++;
  }

  pushUndo(): void {
    const S = this.s;
    const { trees, bridges, mainRoads, roundabouts, lightTweaks } = S.stats;
    this.undoStack.push({
      ter: S.ter.slice(), road: S.road.slice(), conn: S.conn.slice(), kind: S.kind.slice(),
      lightA: S.lightA.slice(), lightB: S.lightB.slice(), money: S.money, earned: S.earned,
      counters: { trees, bridges, mainRoads, roundabouts, lightTweaks }, freeRoads: S.freeRoads.slice(),
    });
    if (this.undoStack.length > 50) this.undoStack.shift();
  }
  dropUndo(): void { this.undoStack.pop(); }
  canUndo(): boolean { return this.undoStack.length > 0; }

  undo(): boolean {
    const u = this.undoStack.pop();
    if (!u) { this.toast('toast.nothingUndo'); return false; }
    const S = this.s, curTer = S.ter, curRoad = S.road, curConn = S.conn, curKind = S.kind;
    S.ter = u.ter; S.road = u.road; S.conn = u.conn; S.kind = u.kind; S.lightA = u.lightA; S.lightB = u.lightB;
    S.money = u.money + (S.earned - u.earned);
    // badge counters go back too, so building and undoing earns nothing
    Object.assign(S.stats, u.counters);
    S.freeRoads = u.freeRoads;
    for (let i = 0; i < S.road.length; i++) {
      if (this.bld[i] < 0) continue;
      // a building appeared here since the snapshot: it stays, and so does its ground
      if (S.road[i]) {
        this.refundRoad(i);
        for (let d = 0; d < 4; d++) if ((S.conn[i] >> d) & 1) S.conn[this.nb(i, d)] &= ~(1 << OPP(d));
        S.road[i] = 0;
        S.conn[i] = 0;
      }
      S.ter[i] = curTer[i];
    }
    for (let i = 0; i < S.road.length; i++) if (!S.road[i]) S.kind[i] = 0;
    for (let i = 0; i < S.road.length; i++) for (let d = 0; d < 4; d++) {
      if ((S.conn[i] >> d) & 1) {
        const j = this.nb(i, d);
        if (j < 0 || !S.road[j] || !S.road[i]) S.conn[i] &= ~(1 << d);
      }
    }
    // name the tiles that changed, so the map redraws them at once
    const diff: number[] = [];
    for (let i = 0; i < S.road.length; i++) {
      if (S.ter[i] !== curTer[i] || S.road[i] !== curRoad[i] || S.conn[i] !== curConn[i] || S.kind[i] !== curKind[i]) diff.push(i);
    }
    this.emit({ type: 'sfx', name: 'erase' });
    this.changed(diff);
    return true;
  }

  // ---------------------------------------------------------------- vehicles & economy
  spawnVehicle(kind: VehicleKind, home: Building, dest: Building, serv: ServiceType | null, p: Plan): Vehicle {
    const def = VEHICLES[kind];
    const c: Vehicle = {
      id: ++this.carId, kind, vlen: def.len, vspd: def.speed, home, dest, serv, st: 'pend', ph: 'out',
      route: p.route, sein: p.sein, fout: p.fout, tile: -1, ri: 0, ein: p.sein, eout: 0, path: PN[0], len: 0,
      s: 0, v: 0, lim: 0, reqT: -1, pendT: 0, grant: -1, gein: -1, geout: -1, claim: -1, cein: -1, ceout: -1, ghost: 0, stuck: 0, detourT: -99, red: false,
      hold: false, tt: 0, ideal: (p.route.length * T) / VMAX + 1, t: 0, paid: false,
      color: kind === 'truck' ? '#f4f1e8' : home.c, x: home.x * T + T / 2, y: home.y * T + T / 2, ang: 0, dead: false,
    };
    if (kind === 'car') { home.car = c; home.want = null; }
    this.cars.push(c);
    return c;
  }

  planBetween(from: Building, to: Building): Plan | null { return plan(this, from, to); }

  replanOut(c: Vehicle): Plan | null {
    if (c.kind === 'truck') return plan(this, c.home, c.dest);
    if (!c.serv) return null;
    const p: TripPlan | null = planTrip(this, c.home, c.serv);
    if (p) c.dest = p.dest;
    return p;
  }

  arrive(c: Vehicle): void {
    unOcc(this, c);
    c.tile = -1;
    if (c.ph === 'out') {
      c.st = 'park';
      const d = c.dest;
      if (c.kind === 'truck') {
        d.stock = Math.min(STOCK_MAX, d.stock + DELIVERY_AMOUNT);
        d.deliveries++;
        c.t = 3;
      } else {
        d.vis++;
        d.visits++;
        c.paid = d.stock > 0 || this.s.sandbox;
        if (d.stock > 0 && !this.s.sandbox) d.stock--;
        c.t = 1.8 + this.rand() * 2.4;
      }
    } else this.finish(c);
  }

  startBack(c: Vehicle): void {
    const p = plan(this, c.dest, c.home);
    if (!p) { this.poof(c, c.dest); return; }
    if (c.kind === 'car') c.dest.vis = Math.max(0, c.dest.vis - 1);
    Object.assign(c, {
      st: 'pend', ph: 'back', route: p.route, sein: p.sein, fout: p.fout, reqT: -1, pendT: 0, grant: -1, claim: -1,
      ideal: c.ideal + (p.route.length * T) / VMAX,
    });
  }

  private finish(c: Vehicle): void {
    const S = this.s, b = c.home;
    c.dead = true;
    if (c.kind === 'truck') {
      b.trucks = Math.max(0, b.trucks - 1);
      b.visits++;
      S.stats.deliveries++;
      S.stats.today.deliveries++;
      const pay = S.sandbox ? 0 : 6;
      S.money += pay;
      S.earned += pay;
      this.emit({ type: 'coin', x: b.x * T + T / 2, y: b.y * T + 2, pay });
      this.emit({ type: 'sfx', name: 'delivery' });
      return;
    }
    b.car = null;
    // jammed roads make people stay home a little more often
    b.wt = (5 + this.rand() * 12) * (S.mood < 60 ? 1 + (60 - S.mood) / 30 : 1);
    S.trips++;
    b.visits++;
    b.log.unshift({ to: c.dest.t, secs: Math.round(c.tt), day: this.dayN() });
    if (b.log.length > 6) b.log.length = 6;
    const r = c.tt / Math.max(4, c.ideal * 1.15);
    this.tripStat.n++;
    this.tripStat.r += r;
    let sat = r < 1.4 ? 1 : r > 4 ? 0 : 1 - (r - 1.4) / 2.6;
    if (this.treesNear(b) >= 2) sat = Math.min(1, sat + 0.15);
    S.mood += (sat * 100 - S.mood) * 0.07;
    const pay = S.sandbox || !c.paid ? 0 : Math.round(3 + (4 * S.mood) / 100);
    S.money += pay;
    S.earned += pay;
    S.stats.today.trips++;
    S.stats.today.time += c.tt;
    const h = this.hour();
    if (h >= 21 || h < 6) S.stats.nightTrips++;
    this.emit({ type: 'heart', x: b.x * T + T / 2, y: b.y * T + 2, pay });
    this.emit({ type: 'sfx', name: 'trip' });
    // a few levels at most per trip, so a broken save cannot stall the game
    for (let n = 0; n < 3 && S.level < MAX_LEVEL && S.trips >= tripsForLevel(S.level + 1); n++) this.levelUp();
  }

  /** A vehicle that never found a gap at the door: the trip is postponed (or the van heads back). */
  giveUp(c: Vehicle): void {
    if (c.ph === 'back') { c.pendT = 0; c.reqT = -1; return; } // keep waiting at the shop; it is off the road
    c.dead = true;
    const b = c.home;
    if (c.kind === 'truck') { b.trucks = Math.max(0, b.trucks - 1); return; }
    b.car = null;
    b.want = null;
    b.wt = 12 + this.rand() * 10;
    if (this.s.mood > 30) this.s.mood -= 0.5;
  }

  poof(c: Vehicle, at: Building): void {
    unOcc(this, c);
    const x = c.st === 'drive' ? c.x : at.x * T + T / 2, y = c.st === 'drive' ? c.y : at.y * T + T / 2;
    this.emit({ type: 'puff', x, y, color: '#ffffff' });
    const b = c.home;
    if (c.st === 'park' && c.kind === 'car') c.dest.vis = Math.max(0, c.dest.vis - 1);
    if (c.kind === 'truck') b.trucks = Math.max(0, b.trucks - 1);
    else {
      if (c.st === 'pend' && c.ph === 'out') { b.want = c.serv; b.tryT = 1.5; }
      b.car = null;
      b.wt = 4 + this.rand() * 6;
    }
    c.dead = true;
  }

  private pickWant(): ServiceType | null {
    const h = this.hour(), se = this.season();
    const av = [...new Set(this.s.b.filter((b) => isShop(b.t)).map((b) => b.t as ServiceType))];
    let tot = 0;
    const w = av.map((t) => {
      let v = 0.3;
      for (const [a, b, x] of SERVICES[t].hours) if (h >= a && h < b) v = x;
      if (t === 'badi') v *= se === 1 ? 1.6 : se === 3 ? 0.15 : 0.7;
      tot += v;
      return v;
    });
    let r = this.rand() * tot;
    for (let k = 0; k < av.length; k++) { r -= w[k]; if (r <= 0) return av[k]; }
    return av[0] ?? null;
  }

  private levelUp(): void {
    const S = this.s;
    S.level++;
    let t: ServiceType | undefined = LEVELS[S.level]?.add;
    if (!t) {
      // later levels: another branch of the service the town relies on most
      const counts = SERVICE_TYPES.map((k) => [k, S.b.filter((b) => b.t === k).length] as const).filter(([, n]) => n > 0);
      counts.sort((a, b) => a[1] - b[1]);
      t = counts.length ? counts[Math.floor(this.rand() * Math.min(3, counts.length))][0] : 'bakery';
    }
    const b = this.placeBuilding(t);
    if (!S.sandbox) { S.money += LEVEL_BONUS; S.earned += LEVEL_BONUS; }
    if (b) for (let k = 0; k < 8; k++) this.emit({ type: 'heart', x: b.x * T + T / 2 + (this.rand() - 0.5) * 30, y: b.y * T + T / 2 + (this.rand() - 0.5) * 20, pay: 0 });
    this.netDirty = true;
    const across = b ? !this.regionA()[this.I(b.x, b.y)] : false;
    this.emit({ type: 'level', level: S.level, added: b ? t : null, across });
    this.emit({ type: 'sfx', name: 'level' });
  }

  economy(dt: number): void {
    const S = this.s;
    this.secAcc += dt;
    if (this.secAcc >= 1) { this.secAcc -= 1; this.everySecond(); }
    this.hAcc += dt;
    if (this.hAcc < 0.25) return;
    const d = this.hAcc;
    this.hAcc = 0;
    const h = this.hour(), night = h < 6 || h >= 22;
    for (const b of S.b) {
      if (b.t === 'gate') { this.dispatchTrucks(b, d, night); continue; }
      if (b.t !== 'house' || b.car) continue;
      if (!b.want) {
        b.wt -= d;
        if (b.wt <= 0) {
          if (night) { b.wt = 8 + this.rand() * 10; continue; }
          b.want = this.pickWant();
          b.waitUn = 0;
          b.tryT = 0;
          if (!b.want) b.wt = 5;
        }
        continue;
      }
      b.tryT -= d;
      if (b.tryT <= 0) {
        b.tryT = 1;
        const p = planTrip(this, b, b.want);
        if (p) { this.spawnVehicle('car', b, p.dest, b.want, p); continue; }
      }
      b.waitUn += d;
      if (b.waitUn > 25 && S.mood > 30) S.mood -= d * 0.06;
      if (b.waitUn > 90) { b.want = null; b.wt = 20; if (S.mood > 30) S.mood -= 1; }
    }
    S.hT -= d;
    if (S.hT <= 0) {
      S.hT = Math.max(8, 22 - S.level * 2.2);
      const nh = S.b.filter((b) => b.t === 'house').length;
      if (nh < houseCap(S.size, S.level) && (S.mood >= MOOD_GROWTH || S.sandbox)) {
        const b = this.placeBuilding('house');
        if (b) {
          b.wt = 2 + this.rand() * 4;
          this.netDirty = true;
          this.emit({ type: 'puff', x: b.x * T + T / 2, y: b.y * T + T / 2, color: b.c });
        }
      }
    }
  }

  private dispatchTrucks(g: Building, d: number, night: boolean): void {
    if (g.door < 0 || night) return;
    g.dispatchT -= d;
    if (g.dispatchT > 0) return;
    const shops = this.s.b.filter((b) => isShop(b.t) && b.door >= 0);
    // fleet busy: try again soon instead of skipping a whole round
    if (shops.length && g.trucks >= 1 + Math.ceil(shops.length / 3)) { g.dispatchT = 0.5; return; }
    g.dispatchT = Math.max(5, 24 - shops.length * 1.5);
    // vans already on their way count as stock, so two vans don't chase the same shop
    const inb = new Map<number, number>();
    for (const c of this.cars) {
      if (!c.dead && c.kind === 'truck' && c.ph === 'out' && c.st !== 'park') inb.set(c.dest.id, (inb.get(c.dest.id) ?? 0) + 1);
    }
    const proj = (b: Building) => b.stock + (inb.get(b.id) ?? 0) * DELIVERY_AMOUNT;
    // emptiest first; on a tie the shop that waited longest for a van (new branches too)
    const cand = shops.filter((b) => proj(b) <= STOCK_MAX - DELIVERY_AMOUNT / 2).sort((a, b) => proj(a) - proj(b) || a.vanT - b.vanT);
    if (!cand.length) return;
    const route = planFrom(this, g);
    for (const shop of cand) {
      const p = route(shop);
      if (p) {
        this.spawnVehicle('truck', g, shop, null, p);
        g.trucks++;
        shop.vanT = this.s.time;
        return;
      }
    }
  }

  private everySecond(): void {
    const S = this.s, N = S.cols * S.rows;
    for (let i = 0; i < N; i++) {
      this.heat[i] = this.heat[i] * 0.93 + this.heatAcc[i] * 0.07;
      this.heatAcc[i] = 0;
    }
    const day = this.dayN();
    if (day !== this.lastDay) {
      const td = S.stats.today;
      const st: DayStat = { day: this.lastDay, trips: td.trips, time: td.time, deliveries: td.deliveries, mood: Math.round(S.mood) };
      S.stats.days.push(st);
      if (S.stats.days.length > 30) S.stats.days.shift();
      S.stats.today = { day, trips: 0, time: 0, deliveries: 0 };
      this.lastDay = day;
      this.emit({ type: 'day', day });
    }
    const se = this.season();
    if (se !== this.lastSeason) {
      this.lastSeason = se;
      this.emit({ type: 'season', season: se });
      this.emit({ type: 'invalidate', tiles: null });
    }
    for (const id of checkAchievements(this)) {
      this.emit({ type: 'achievement', id });
      this.emit({ type: 'sfx', name: 'achievement' });
    }
  }

  /** Today's running totals (for the statistics view). */
  todayStats(): DayStat {
    const td: TodayStat = this.s.stats.today;
    return { day: this.dayN(), trips: td.trips, time: td.time, deliveries: td.deliveries, mood: Math.round(this.s.mood) };
  }

  // ---------------------------------------------------------------- loop
  tick(dt: number): void { step(this, dt); }
  flush(): void { if (this.netDirty) netChanged(this); }

  /** Road network part per road tile (-1 without road): tiles with the same number are linked. */
  roadParts(): Int32Array {
    const S = this.s, part = new Int32Array(S.cols * S.rows).fill(-1), q: number[] = [];
    let n = 0;
    for (let i = 0; i < part.length; i++) {
      if (!S.road[i] || part[i] >= 0) continue;
      part[i] = n;
      q.push(i);
      while (q.length) {
        const u = q.pop()!;
        for (let d = 0; d < 4; d++) {
          if (!((S.conn[u] >> d) & 1)) continue;
          const v = this.nb(u, d);
          if (v >= 0 && part[v] < 0) { part[v] = n; q.push(v); }
        }
      }
      n++;
    }
    return part;
  }

  /** Waits that cannot be satisfied right now, for hints. */
  status() {
    const hs = this.houses(), shops = this.shops(), gate = this.gate(), part = this.roadParts();
    // the town network: every part of the road net that a family can drive onto
    const town = new Set<number>();
    for (const h of hs) if (h.door >= 0) town.add(part[this.doorT(h)]);
    const linked = (b: Building) => b.door >= 0 && (!town.size || town.has(part[this.doorT(b)]));
    const gatePart = gate && gate.door >= 0 ? part[this.doorT(gate)] : -1;
    return {
      houses: hs.length,
      noDoor: hs.filter((b) => b.door < 0).length,
      // houses without a road are already counted in noDoor
      lost: hs.filter((b) => b.door >= 0 && b.want && !b.car && b.waitUn > 4).length,
      /** Shops whose driveway does not reach the town network (or that have none). */
      shopsNoDoor: shops.filter((b) => !linked(b)),
      /** Shops families can reach but delivery vans from the (connected) entrance cannot. */
      shopsNoTruck: gatePart < 0 ? [] : shops.filter((b) => linked(b) && part[this.doorT(b)] !== gatePart),
      gate,
      emptyShops: shops.filter((b) => b.door >= 0 && b.stock === 0).length,
    };
  }
}

export interface NewGameOptions {
  seed?: number;
  mapType: MapType;
  size: MapSize;
  sandbox: boolean;
  town?: string;
  portrait: boolean;
}

export function createGame(o: NewGameOptions): Game {
  // seeds are kept within the generator's range so the same number always recreates the same map
  const seed = o.seed && o.seed > 0 ? (Math.floor(o.seed) % 2147483646) || 1 : Math.floor(Math.random() * 1e9) + 1;
  const r = rng(seed);
  const m = generateMap(seed, o.mapType, o.size, o.portrait);
  const N = m.cols * m.rows;
  const state: GameState = {
    v: SAVE_VERSION, cols: m.cols, rows: m.rows, seed, town: o.town?.trim().slice(0, 28) || pick(TOWN_NAMES, r),
    mapType: o.mapType, size: o.size, start: m.start, ter: m.ter,
    road: new Uint8Array(N), conn: new Uint8Array(N), kind: new Uint8Array(N),
    lightA: new Uint8Array(N), lightB: new Uint8Array(N), b: [],
    money: o.sandbox ? 0 : START_MONEY, earned: 0, trips: 0, level: 1, mood: 72, time: (DAY * 1.5) / 24,
    sandbox: o.sandbox, hT: 14, stats: emptyStats(), achievements: {}, tutorial: o.sandbox ? -1 : 0, freeRoads: [],
  };
  const g = new Game(state, rng(seed * 31 + 5));
  if (m.gate) g.addBuilding(m.gate[0], m.gate[1], 'gate');
  const bk = g.placeBuilding('bakery');
  if (bk) {
    const ry = bk.y + 1 < state.rows - 1 ? bk.y + 1 : bk.y - 1;
    let prev = -1;
    for (let x = bk.x - 3; x <= bk.x + 3; x++) {
      if (!g.inb(x, ry)) continue;
      const i = g.I(x, ry);
      if (state.ter[i] === TER.WATER || state.ter[i] === TER.ROCK || g.bld[i] >= 0) { prev = -1; continue; }
      state.road[i] = ROAD.LOCAL;
      state.ter[i] = TER.GRASS;
      state.freeRoads.push(i);
      if (prev >= 0) {
        const d = g.dirTo(prev, i);
        state.conn[prev] |= 1 << d;
        state.conn[i] |= 1 << OPP(d);
      }
      prev = i;
    }
  }
  g.placeBuilding('house');
  g.placeBuilding('house');
  g.placeBuilding('house', true);
  for (const b of state.b) b.wt = 0.4 + g.rand() * 2.5;
  g.updateDoors();
  return g;
}
