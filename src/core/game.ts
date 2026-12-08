import { checkAchievements } from './achievements';
import {
  BuildingType, COST, DAY, DELIVERY_AMOUNT, DX, DY, FAMILY_NAMES, HOUR, HOUSE_COLORS, KIND, LEVELS, LEVEL_BONUS,
  LIGHT_DEFAULT, LIGHT_MAX, LIGHT_MIN, MOOD_GROWTH, OPP, QUARTER_COLORS, ROAD, SEASON_DAYS, SERVICES, SERVICE_TYPES, START_MONEY, STOP, T, TER,
  TOWN_NAMES, UNLOCK, UPGRADE_COST, VEHICLES, VMAX, WORK, YEAR, houseCap, tripsForLevel,
  type MapSize, type MapType, type Mode, type Purpose, type ServiceType, type Tool, type VehicleKind,
} from './constants';
import {
  capOf, emptyModes, emptyStats, isDest, isOpen, isShop, jobsOf, makeBuilding, sellsGoods, stockMax,
} from './buildings';
import { PN } from './geometry';
import { generateMap } from './mapgen';
import { checkMission } from './missions';
import { admitQueue, arriveByTrain, dropPax, enterDest, leaveDest, startTrip, stationNear, stepPax } from './people';
import { stepEvents, dayQuests, checkQuests } from './quests';
import { hash, pick, rng } from './rng';
import { plan, planFrom, type Plan } from './routing';
import { railNetChanged, regioRuns, stepRail } from './rail';
import { netChanged, step, unOcc, type Hold } from './traffic';
import { removeStopFromLines, syncLines } from './transit';
import type { Building, DayStat, GameEvent, GameMode, GameState, Inv, InvKey, Line, Pax, Stats, TodayStat, Train, Vehicle } from './types';
import { clampLines, initInventory, needRail, needRoad, usedInv } from './werkhof';
import { closeDay, createYearState, initBounds, resolveVote, yearLevelUp, yearOver, yearSecond, yearStatus, type YearStatus } from './year';

export { capOf, emptyStats, isDest, isOpen, isShop, jobsOf, makeBuilding, sellsGoods, stockMax };

export const SAVE_VERSION = 4;
/** Highest level; saves are clamped to it as well. */
export const MAX_LEVEL = 999;

/** Badge counters that undo rolls back together with the map. */
type BuildCounters = Pick<Stats, 'trees' | 'bridges' | 'mainRoads' | 'roundabouts' | 'lightTweaks' | 'parks' | 'tunnels' | 'stations'>;

interface UndoSnap {
  ter: Uint8Array; road: Uint8Array; conn: Uint8Array; kind: Uint8Array;
  lightA: Uint8Array; lightB: Uint8Array; rail: Uint8Array; rconn: Uint8Array; stop: Uint8Array;
  lines: Line[]; money: number; earned: number; other: number;
  counters: BuildCounters; freeRoads: number[];
}

/** An external commuter due today: when, where to, and whether by train. */
interface ExtTrip { h: number; b: Building; train: boolean }

export type Listener = (e: GameEvent) => void;

const ROAD_AXIS = (m: number): number => (m & 10 ? (m & 5 ? -1 : 1) : m & 5 ? 0 : 2);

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
  /** People on foot or on buses and trains. */
  pax: Pax[] = [];
  trains: Train[] = [];
  /** People waiting at each stop tile. */
  waiting = new Map<number, Pax[]>();
  /** Level crossings with the barriers down. */
  xing = new Set<number>();
  /** Barrier position per crossing tile, 0 open – 1 closed (for drawing). */
  barrier = new Map<number, number>();
  /** Road tiles closed for roadworks. */
  closed = new Set<number>();
  occ = new Map<number, Vehicle[]>();
  gr = new Map<number, Vehicle[]>();
  /** Vehicles holding a claim on each tile (see Vehicle.claim). */
  cl = new Map<number, Vehicle[]>();
  /** Movements reserved by long-waiting vehicles at each junction during the last step (fairness). */
  blk = new Map<number, Hold[]>();
  /** Walking distances from each stop (cached until the network changes). */
  walkCache = new Map<string, Int16Array>();
  /** Incremented whenever roads, tracks or stops change. */
  netV = 0;
  netDirty = false;
  /** Incremented on every player edit; used to detect no-op gestures. */
  editN = 0;
  readonly rand: () => number;
  tripStat = { n: 0, r: 0 };
  /** Snow slows everyone down. */
  snow = false;
  /** A festival boosts this service. */
  festival: ServiceType | null = null;
  vid = 0;
  /** Spent outside map edits (buses, extensions): undo must not give it back. */
  otherSpent = 0;
  /** Countdown to the next regional train and its direction. */
  regioT = 4;
  regioN = 0;
  /** Visitors arriving by road. */
  visT = 20;
  extPlan: ExtTrip[] = [];
  /** Year mode: the order (destination id) that travellers set off now will fill, -1 for none. */
  pinTag = -1;
  /** Year mode: impatience never rises (end-to-end tests). */
  noPatience = false;
  /**
   * Year mode: impatience cannot rise before this sim time. Travellers are not saved, so a village
   * that is loaded first sends its families out again for the slips they were on the way to.
   */
  settle = 0;
  /** Land part per tile (4-neighbour, not water or rock), -1 on water and rock. Derived. */
  land: Int32Array = new Int32Array(0);
  /** Werkhof pieces in use, and the edit and lines they were counted for. */
  private usedCache: { key: string; inv: Inv } | null = null;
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
    this.land = this.landParts();
    this.s.b.forEach((b, k) => { b.id = k; this.bld[this.I(b.x, b.y)] = k; });
    this.cars = [];
    this.pax = [];
    this.trains = [];
    this.waiting.clear();
    this.xing.clear();
    this.barrier.clear();
    this.occ.clear();
    this.gr.clear();
    this.cl.clear();
    this.blk.clear();
    this.walkCache.clear();
    for (const b of this.s.b) { b.vis = 0; b.queue = []; b.out = 0; b.carsOut = 0; b.leis = 0; b.car = null; b.staff = 0; b.claims = 0; }
    this.settle = this.s.time + YEAR.pat.settle;
    this.applyEvents();
    this.updateDoors();
    this.lastDay = this.dayN();
    this.lastSeason = this.season();
    this.restoreToday();
    // older saves can hold homes without a household
    for (const b of this.s.b) if (b.t === 'house' && b.pop <= 0) this.household(b);
    this.assignJobs();
    this.newDay(true);
    syncLines(this);
  }

  /** Keeps the saved running totals of today, or starts a fresh day. */
  private restoreToday(): void {
    const S = this.s, day = this.dayN(), td = S.stats.today, last = S.stats.days[S.stats.days.length - 1];
    if (td.day === day) return;
    // saved in the second after midnight: the day change still has to record that day
    if (td.day === day - 1 && td.day >= 1 && (!last || last.day < td.day)) { this.lastDay = td.day; return; }
    S.stats.today = { day, trips: 0, time: 0, deliveries: 0, modes: emptyModes(), visitors: 0 };
  }

  /** Parts of the land connected without crossing water or rock (ids per tile, -1 on water and rock). */
  private landParts(): Int32Array {
    const S = this.s, part = new Int32Array(S.cols * S.rows).fill(-1), q: number[] = [];
    const land = (i: number) => S.ter[i] !== TER.WATER && S.ter[i] !== TER.ROCK;
    let n = 0;
    for (let i = 0; i < part.length; i++) {
      if (!land(i) || part[i] >= 0) continue;
      part[i] = n;
      q.push(i);
      while (q.length) {
        const u = q.pop()!;
        for (let d = 0; d < 4; d++) {
          const v = this.nb(u, d);
          if (v >= 0 && part[v] < 0 && land(v)) { part[v] = n; q.push(v); }
        }
      }
      n++;
    }
    return part;
  }

  /** The Dorfjahr is played. */
  get year(): boolean { return this.s.mode === 'year'; }

  /** All income goes through here: the Dorfjahr has no money. */
  earn(n: number): void {
    if (this.s.mode === 'year') return;
    this.s.money += n;
    this.s.earned += n;
  }

  // ---------------------------------------------------------------- Werkhof (Dorfjahr)
  /** Werkhof pieces the map and the lines use now. */
  used(): Inv {
    const key = `${this.editN}|${this.s.lines.map((l) => `${l.id}:${l.n}:${l.mode}`).join(',')}`;
    if (this.usedCache?.key !== key) this.usedCache = { key, inv: usedInv(this) };
    return this.usedCache.inv;
  }

  /** Pieces of kind k left in the Werkhof (unlimited outside the Dorfjahr). */
  free(k: InvKey): number {
    return this.s.yr ? this.s.yr.inv[k] - this.used()[k] : Infinity;
  }

  /** May n pieces of kind k be built? If not, says that the Werkhof has run out. Outside the Dorfjahr always. */
  take(k: InvKey, n = 1): boolean {
    if (!this.year || this.free(k) >= n) return true;
    this.lack(k);
    return false;
  }

  private lack(k: InvKey): void {
    this.toast('toast.werkhof.' + k);
    this.emit({ type: 'sfx', name: 'error' });
  }

  /** May the village build on tile i? In the Dorfjahr only inside the bounds; the fog hides the rest. */
  inBounds(i: number): boolean {
    const yr = this.s.yr;
    if (!yr) return true;
    const x = i % this.s.cols, y = Math.floor(i / this.s.cols), [x0, y0, x1, y1] = yr.bounds;
    return x >= x0 && x <= x1 && y >= y0 && y <= y1;
  }

  /** Inside the bounds; otherwise says that the fog is in the way. */
  private fogFree(i: number): boolean {
    if (this.inBounds(i)) return true;
    this.toast('toast.fog');
    return false;
  }

  /** The Baugespann stands on tile i: a place opens there tomorrow. */
  isStake(i: number): boolean {
    const st = this.s.yr?.stake;
    return !!st && this.I(st.x, st.y) === i;
  }

  /** Streets, tracks and parks stay off the Baugespann; says so. */
  private staked(i: number): boolean {
    if (!this.isStake(i)) return false;
    this.toast('toast.stakeTile');
    return true;
  }

  /** Answers the open Gemeindeversammlung with slip a or b; false if none is open. */
  vote(pick: 'a' | 'b'): boolean {
    if (!this.s.yr?.vote) return false;
    resolveVote(this, pick, false);
    return true;
  }

  /**
   * Plays on after the end of the Dorfjahr; `soft` also lifts the Herausforderung. A year that
   * ended early goes on to its last day and ends there as usual.
   */
  continueYear(soft: boolean): void {
    const yr = this.s.yr;
    if (!yr) return;
    if (soft) yr.hard = false;
    if (yr.early) { yr.ended = false; yr.early = false; }
    else yr.cont = true;
  }

  /** Day, hearts, pieces and what comes next in the Dorfjahr. */
  yearStatus(): YearStatus { return yearStatus(this); }

  // ---------------------------------------------------------------- events
  on(fn: Listener): () => void {
    this.listeners.push(fn);
    return () => { this.listeners = this.listeners.filter((f) => f !== fn); };
  }
  emit(e: GameEvent): void { for (const fn of this.listeners) fn(e); }
  toast(key: string, params?: Record<string, string | number>): void { this.emit({ type: 'toast', key, params }); }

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
  /** Rail connections of a tile (a portal's way off the map counts). */
  tdeg(i: number): number { let m = this.s.rconn[i], n = 0; while (m) { n += m & 1; m >>= 1; } return n; }
  /** A roundabout or traffic light controls the tile. */
  ctl(i: number): boolean { const k = this.s.kind[i]; return k === KIND.ROUNDABOUT || k === KIND.LIGHT; }
  needAdm(i: number): boolean { return this.ctl(i) || this.deg(i) >= 3; }
  mustStop(i: number): boolean { return !this.ctl(i) && this.rdeg(i) >= 3; }
  /** A level crossing (road over rails at grade). */
  isXing(i: number): boolean { return this.s.road[i] > 0 && this.s.rail[i] > 0 && this.s.kind[i] !== KIND.UNDER; }

  hour(): number { return (6 + (this.s.time / DAY) * 24) % 24; }
  dayN(): number {
    const d = Math.floor(((this.s.time / DAY) * 24 + 6) / 24) + 1, yr = this.s.yr;
    // a finished Dorfjahr stays in its last day until it plays on
    return yr?.ended && !yr.cont ? Math.min(d, YEAR.days) : d;
  }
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
  /** Can the tool (or bridges and tunnels) be used? In the Dorfjahr once the Werkhof has had such pieces. */
  unlocked(t: Tool | 'bridge' | 'tunnel'): boolean {
    const yr = this.s.yr;
    if (!yr) return this.s.sandbox || this.s.level >= UNLOCK[t];
    switch (t) {
      case 'road': case 'tree': case 'erase': return true;
      case 'stop': return yr.inv.bus > 0;
      // one tool draws bus and train lines
      case 'line': return yr.inv.bus > 0 || yr.inv.train > 0;
      default: return yr.inv[t] > 0;
    }
  }

  // ---------------------------------------------------------------- buildings
  freeT(i: number): boolean {
    const S = this.s;
    return (S.ter[i] === TER.GRASS || S.ter[i] === TER.TREE) && !S.road[i] && !S.rail[i] && this.bld[i] < 0;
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
  works(): Building[] { return this.s.b.filter((b) => b.t === 'work'); }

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
    const h = t === 'house', S = this.s;
    const nWork = S.b.filter((b) => b.t === 'work').length;
    const b = makeBuilding(S.b.length, x, y, t,
      h ? pick(HOUSE_COLORS, this.rand) : t === 'gate' ? '#2f6fb5' : t === 'work' ? ['#7a8796', '#a3734c', '#5f7f9c', '#8c6d9e'][nWork % 4] : SERVICES[t].color,
      h ? pick(FAMILY_NAMES, this.rand) : t === 'work' ? `work.${nWork % 6}` : '');
    if (h) this.household(b);
    const i = this.I(x, y);
    if (S.ter[i] === TER.TREE) S.ter[i] = TER.GRASS;
    S.b.push(b);
    this.bld[i] = b.id;
    this.emit({ type: 'invalidate', tiles: [i] });
    if (h || t === 'work') this.assignJobs();
    return b;
  }

  /** Residents, cars and workers of a new family (from the map seed, so the random sequence of the village is unchanged). */
  private household(b: Building): void {
    const hh = (k: number) => hash(b.id * 7919 + (this.s.seed % 100003), k + 31);
    b.pop = 1 + Math.floor(hh(1) * 4);
    const r = hh(2);
    b.cars = b.pop === 1 ? (r < 0.8 ? 1 : 0) : b.pop >= 4 ? (r < 0.45 ? 2 : r < 0.95 ? 1 : 0) : r < 0.2 ? 2 : r < 0.92 ? 1 : 0;
    const workers = b.pop === 1 ? (hh(3) < 0.7 ? 1 : 0) : b.pop >= 4 ? 2 : 1;
    b.jobs = new Array(workers).fill(-1);
    b.hap = 70;
  }

  /**
   * Fills open jobs: local workplaces first (nearest one with room), the rest work outside the village
   * once there is a first workplace (and with it commuting at all).
   */
  assignJobs(): void {
    const S = this.s, works = S.b.filter((b) => b.t === 'work');
    const taken = new Map<number, number>();
    for (const h of S.b) {
      if (h.t !== 'house') continue;
      for (let k = 0; k < h.jobs.length; k++) {
        const j = h.jobs[k];
        if (j >= 0 && (S.b[j]?.t !== 'work' || (taken.get(j) ?? 0) >= jobsOf(S.b[j]))) h.jobs[k] = -1;
        else if (j >= 0) taken.set(j, (taken.get(j) ?? 0) + 1);
      }
    }
    if (!works.length) return;
    for (const h of S.b) {
      if (h.t !== 'house') continue;
      for (let k = 0; k < h.jobs.length; k++) {
        if (h.jobs[k] >= 0) continue;
        let best: Building | null = null, bd = Infinity;
        for (const w of works) {
          if ((taken.get(w.id) ?? 0) >= jobsOf(w)) continue;
          const d = Math.abs(w.x - h.x) + Math.abs(w.y - h.y);
          if (d < bd) { bd = d; best = w; }
        }
        // a job outside stays outside until a local one is free
        if (best && (h.jobs[k] === -1 || bd < 6)) { h.jobs[k] = best.id; taken.set(best.id, (taken.get(best.id) ?? 0) + 1); } else h.jobs[k] = -2;
      }
    }
  }

  /** Workers of the village employed at workplace w. */
  localStaff(w: Building): number {
    let n = 0;
    for (const h of this.s.b) if (h.t === 'house') for (const j of h.jobs) if (j === w.id) n++;
    return n;
  }

  /**
   * Tiles from which a road could still link up with the town entrance: a flood fill through roads
   * and buildable land (water too once bridges are unlocked). Tile `block` counts as built on.
   */
  reachMask(block = -1, seeds = this.reachSeeds()): Uint8Array {
    const S = this.s, m = new Uint8Array(S.cols * S.rows), bridges = this.unlocked('bridge'), q: number[] = [];
    const pass = (i: number) => i !== block && this.bld[i] < 0 && !S.rail[i]
      && (S.road[i] > 0 || S.ter[i] === TER.GRASS || S.ter[i] === TER.TREE || (bridges && S.ter[i] === TER.WATER));
    const add = (i: number) => { if (i >= 0 && !m[i] && pass(i)) { m[i] = 1; q.push(i); } };
    for (const i of seeds) add(i);
    while (q.length) {
      const u = q.pop()!;
      for (let d = 0; d < 4; d++) {
        const v = this.nb(u, d);
        // tracks can only be crossed straight over, where a level crossing could go
        if (v >= 0 && S.rail[v]) {
          if (v === block || !this.crossable(v, d)) continue;
          if (!m[v]) m[v] = 2;
          add(this.nb(v, d));
        } else add(v);
      }
    }
    return m;
  }

  /** Could a road cross the tracks on tile v heading in direction d? */
  crossable(v: number, d: number): boolean {
    const S = this.s, a = ROAD_AXIS(S.rconn[v]);
    return S.ter[v] === TER.GRASS && !S.stop[v] && !S.portals.includes(v) && a >= 0 && a !== (d & 1) && this.bld[v] < 0
      && (!S.road[v] || ROAD_AXIS(S.conn[v]) === 2 || ROAD_AXIS(S.conn[v]) === (d & 1));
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

  /** Does tile i have a neighbour in mask m (one a driveway could go to, not a track)? */
  private touches(i: number, m: Uint8Array): boolean {
    for (let d = 0; d < 4; d++) { const j = this.nb(i, d); if (j >= 0 && m[j] === 1) return true; }
    return false;
  }

  /** Could a road still reach building b (for the gate: its entry tile)? */
  private reachable(b: Building, m: Uint8Array): boolean {
    const i = this.I(b.x, b.y);
    if (b.t !== 'gate') return this.touches(i, m);
    const e = this.nb(i, this.gateDir(b));
    return e >= 0 && m[e] === 1;
  }

  placeBuilding(t: BuildingType, away = false): Building | null {
    const S = this.s, A = this.regionA(), gate = this.gate(), seeds = this.reachSeeds(), reach = this.reachMask(-1, seeds);
    const gateIn = gate ? this.nb(this.I(gate.x, gate.y), this.gateDir(gate)) : -1;
    const dests = S.b.filter((b) => isDest(b.t)), same = S.b.filter((b) => b.t === t);
    const [sx, sy] = S.start;
    const bridges = this.unlocked('bridge');
    const cands: [number, number][] = [];
    for (let y = 1; y < S.rows - 1; y++) for (let x = 1; x < S.cols - 1; x++) {
      const i = this.I(x, y);
      if (!this.freeT(i) || i === gateIn) continue;
      let acc = 0, adjB = 0, adjR = 0, adjW = 0, adjM = 0, adjRail = 0;
      for (let d = 0; d < 4; d++) {
        const j = this.nb(i, d);
        if (S.road[j]) { acc++; adjR++; if (S.road[j] === ROAD.MAIN) adjM++; } else if (this.freeT(j)) acc++;
        if (this.bld[j] >= 0) adjB++;
        if (S.ter[j] === TER.WATER) adjW++;
        if (S.rail[j]) adjRail++;
      }
      if (acc < 2 || adjB > 1) continue;
      let near = 99;
      for (const b of S.b) if (b.t !== 'gate') near = Math.min(near, Math.max(Math.abs(b.x - x), Math.abs(b.y - y)));
      const dc = Math.hypot(x - sx, y - sy), inA = A[i];
      let sc: number;
      if (t === 'house') {
        if (near > 2 && S.b.some((b) => b.t !== 'gate')) continue;
        sc = (away ? (adjR ? -30 : 0) + (near === 2 ? 3 : 0) : adjR * 3) - dc * 0.12 + (inA || bridges ? 0 : -60) - adjW - adjRail * 2;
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
          : t === 'work' ? -Math.abs(dc - far * 0.8) * 0.5 + adjM * 3 + adjRail * 2 + (inA || bridges ? 0 : -30)
          : t === 'school' ? -Math.abs(dc - 5) * 0.7 + (inA ? 0 : -20)
          : t === 'doctor' ? -Math.abs(dc - 6) * 0.5 + Math.min(dd, 6) * 0.4 + (inA || bridges ? 0 : -30)
          : t === 'market' ? -Math.abs(dc - 7) * 0.5 + adjM * 4 + (inA || bridges ? 0 : -30)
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
      // no driveways onto level crossings
      const ok = (k: number) => {
        const x = b.x + DX[k], y = b.y + DY[k];
        if (!this.inb(x, y)) return false;
        const j = this.I(x, y);
        return this.s.road[j] > 0 && (!this.s.rail[j] || b.t === 'gate');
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
    return this.s.stop[i] ? 0.5 : 0;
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
      if (inner < 0 || this.bld[inner] >= 0 || S.ter[inner] === TER.WATER || S.ter[inner] === TER.ROCK || S.rail[inner]) continue;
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

  /** Parks within two tiles of a building. */
  parksNear(b: Building): number {
    let n = 0;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const x = b.x + dx, y = b.y + dy;
      if (this.inb(x, y) && this.s.ter[this.I(x, y)] === TER.PARK) n++;
    }
    return n;
  }

  /** Neighbouring tiles with noise: main roads and railway tracks. */
  noiseNear(b: Building): number {
    let n = 0;
    for (let d = 0; d < 4; d++) {
      const j = this.nb(this.I(b.x, b.y), d);
      if (j < 0) continue;
      if (this.s.road[j] === ROAD.MAIN) n++;
      if (this.s.rail[j]) n += this.s.rmain[j] ? 1.5 : 1;
    }
    return n;
  }

  /** Happiness a home gets from its surroundings: green around it helps, noise hurts. */
  envBonus(b: Building): number {
    return Math.min(2, this.treesNear(b)) * 4 + Math.min(1, this.parksNear(b)) * 12 - this.noiseNear(b) * 5;
  }

  // ---------------------------------------------------------------- editing
  private changed(i: number | number[] | null): void {
    this.editN++;
    this.netDirty = true;
    this.emit({ type: 'invalidate', tiles: i === null || Array.isArray(i) ? i : [i] });
  }
  /** Building costs money: only in the classic game (the sandbox has plenty, the Dorfjahr none). */
  private get cash(): boolean { return this.s.mode === 'cozy'; }
  canPay(c: number): boolean { return !this.cash || this.s.money >= c; }
  pay(c: number): boolean {
    if (!this.cash) return true;
    if (this.s.money < c) {
      this.toast('toast.money');
      this.emit({ type: 'sfx', name: 'error' });
      return false;
    }
    this.s.money -= c;
    if (this.s.mission) this.s.mission.spent += c;
    return true;
  }
  /** Pays for something that undo does not take back (vehicles, extensions). */
  payOther(c: number): boolean {
    if (!this.cash) return true;
    if (!this.pay(c)) return false;
    this.otherSpent += c;
    return true;
  }
  refund(c: number): void { if (this.cash) this.s.money += c; }

  /** A refunded roundabout no longer counts for badges. */
  private dropKreisel(i: number): void {
    if (this.s.kind[i] === KIND.ROUNDABOUT) this.s.stats.roundabouts = Math.max(0, this.s.stats.roundabouts - 1);
  }

  private kindPrice(k: number): number {
    return k === KIND.ROUNDABOUT ? COST.kreisel : k === KIND.LIGHT ? COST.ampel : k === KIND.UNDER ? COST.under : 0;
  }

  /** Refunds the road on tile i (and its junction), as if it had never been built. */
  private refundRoad(i: number): void {
    const S = this.s, st = S.stats, k = S.freeRoads.indexOf(i);
    if (S.kind[i]) this.refund(this.kindPrice(S.kind[i]));
    this.dropKreisel(i);
    if (S.stop[i] === STOP.BUS) this.refund(COST.stop);
    // the free starter street only gives back what was paid to upgrade it
    this.refund(k >= 0 ? this.roadValue(i) - COST.road : this.roadValue(i));
    if (k >= 0) S.freeRoads.splice(k, 1);
    if (S.ter[i] === TER.WATER) st.bridges = Math.max(0, st.bridges - 1);
    if (S.ter[i] === TER.ROCK) st.tunnels = Math.max(0, st.tunnels - 1);
    if (S.road[i] === ROAD.MAIN) st.mainRoads = Math.max(0, st.mainRoads - 1);
  }

  /** Can a road cross the rails on tile i (straight track, no station)? */
  private railCrossable(i: number): boolean {
    const S = this.s;
    return S.rail[i] > 0 && !S.stop[i] && !S.portals.includes(i) && S.ter[i] === TER.GRASS && ROAD_AXIS(S.rconn[i]) >= 0;
  }

  /** Price of building (or upgrading to) road `type` on tile i; 0 if nothing to do, -1 if impossible. */
  roadPrice(i: number, type: number): number {
    const S = this.s;
    if (S.road[i]) return type === ROAD.MAIN && S.road[i] === ROAD.LOCAL ? COST.main - COST.road : 0;
    if (this.bld[i] >= 0 || S.ter[i] === TER.PARK) return -1;
    const up = type === ROAD.MAIN ? COST.main - COST.road : 0;
    if (S.rail[i]) return this.railCrossable(i) ? COST.road + up : -1;
    if (S.ter[i] === TER.WATER) return this.unlocked('bridge') ? COST.bridge + up : -1;
    if (S.ter[i] === TER.ROCK) return this.unlocked('tunnel') ? COST.tunnel + up : -1;
    return COST.road + up + (S.ter[i] === TER.TREE ? COST.clearTree : 0);
  }

  placeRoad(i: number, type: number = ROAD.LOCAL): boolean {
    const S = this.s;
    if (!this.fogFree(i) || this.staked(i)) return false;
    if (S.road[i]) {
      if (type === ROAD.MAIN && S.road[i] === ROAD.LOCAL) {
        const k = needRoad(this, i, type);
        if ((k && !this.take(k)) || !this.pay(COST.main - COST.road)) return false;
        S.road[i] = ROAD.MAIN;
        S.stats.mainRoads++;
        this.emit({ type: 'sfx', name: 'place' });
        this.changed(i);
      }
      return true;
    }
    if (this.bld[i] >= 0 || S.ter[i] === TER.PARK) return false;
    if (!this.year && S.ter[i] === TER.ROCK && !this.unlocked('tunnel')) {
      this.toast('toast.tunnelLocked', { n: UNLOCK.tunnel });
      return false;
    }
    if (!this.year && S.ter[i] === TER.WATER && !S.rail[i] && !this.unlocked('bridge')) {
      this.toast('toast.bridgeLocked', { n: UNLOCK.bridge });
      return false;
    }
    if (S.rail[i] && !this.railCrossable(i)) { this.toast('toast.crossing'); return false; }
    if (!this.take(needRoad(this, i, type)!)) return false;
    const price = this.roadPrice(i, type);
    if (price < 0 || !this.pay(price)) return false;
    if (S.ter[i] === TER.TREE) {
      S.ter[i] = TER.GRASS;
      this.emit({ type: 'puff', x: (i % S.cols) * T + T / 2, y: Math.floor(i / S.cols) * T + T / 2, color: '#7cb85a' });
    }
    S.road[i] = type;
    if (S.ter[i] === TER.WATER) S.stats.bridges++;
    if (S.ter[i] === TER.ROCK) S.stats.tunnels++;
    if (type === ROAD.MAIN) S.stats.mainRoads++;
    this.emit({ type: 'sfx', name: 'place' });
    this.changed(i);
    return true;
  }

  /** May tile i get road connections m? (Level crossings run straight across the tracks, stops sit on straight streets.) */
  private roadShapeOK(i: number, m: number): boolean {
    const S = this.s;
    if (S.rail[i]) {
      const ra = ROAD_AXIS(S.rconn[i]), a = ROAD_AXIS(m);
      if (a < 0 || (ra < 2 && a === ra)) return false;
    }
    if (S.stop[i] === STOP.BUS && ROAD_AXIS(m) < 0) return false;
    return true;
  }

  /** Connect two adjacent road tiles. */
  link(a: number, b: number): boolean {
    const S = this.s;
    if (!S.road[a] || !S.road[b]) return false;
    const d = this.dirTo(a, b);
    if ((S.conn[a] >> d) & 1) return false;
    if (!this.roadShapeOK(a, S.conn[a] | (1 << d)) || !this.roadShapeOK(b, S.conn[b] | (1 << OPP(d)))) {
      this.toast(S.rail[a] || S.rail[b] ? 'toast.crossing' : 'toast.stopStraight');
      return false;
    }
    S.conn[a] |= 1 << d;
    S.conn[b] |= 1 << OPP(d);
    this.changed(a);
    this.emit({ type: 'invalidate', tiles: [b] });
    return true;
  }

  private roadValue(i: number): number {
    const S = this.s;
    const base = S.rail[i] ? COST.road : S.ter[i] === TER.WATER ? COST.bridge : S.ter[i] === TER.ROCK ? COST.tunnel : COST.road;
    return base + (S.road[i] === ROAD.MAIN ? COST.main - COST.road : 0);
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
    if (S.stop[i] === STOP.BUS) { S.stop[i] = 0; removeStopFromLines(this, i); }
    S.kind[i] = 0;
    S.road[i] = 0;
    this.changed(i);
    this.emit({ type: 'invalidate', tiles: touched });
  }

  // ---- railway
  /** Price of a track on tile i; 0 if there is one, -1 if impossible. */
  railPrice(i: number): number {
    const S = this.s;
    if (S.rail[i]) return 0;
    if (this.bld[i] >= 0 || S.ter[i] === TER.PARK) return -1;
    if (S.road[i]) {
      // a level crossing: only across a straight street without junction, stop or driveway
      return S.ter[i] === TER.GRASS && ROAD_AXIS(S.conn[i]) >= 0 && !S.kind[i] && !S.stop[i] && !this.drive[i] ? COST.rail : -1;
    }
    if (S.ter[i] === TER.WATER) return this.unlocked('bridge') ? COST.railBridge : -1;
    if (S.ter[i] === TER.ROCK) return this.unlocked('tunnel') ? COST.railTunnel : -1;
    return COST.rail + (S.ter[i] === TER.TREE ? COST.clearTree : 0);
  }

  placeRail(i: number): boolean {
    const S = this.s;
    if (!this.fogFree(i) || this.staked(i)) return false;
    if (S.rail[i]) return true;
    if (this.year) { if (!this.take(needRail(this, i)!)) return false; }
    else if (S.ter[i] === TER.ROCK && !this.unlocked('tunnel')) { this.toast('toast.tunnelLocked', { n: UNLOCK.tunnel }); return false; }
    else if (S.ter[i] === TER.WATER && !this.unlocked('bridge')) { this.toast('toast.bridgeLocked', { n: UNLOCK.bridge }); return false; }
    const price = this.railPrice(i);
    if (price < 0) { if (S.road[i]) this.toast('toast.crossing'); return false; }
    if (!this.pay(price)) return false;
    if (S.ter[i] === TER.TREE) {
      S.ter[i] = TER.GRASS;
      this.emit({ type: 'puff', x: (i % S.cols) * T + T / 2, y: Math.floor(i / S.cols) * T + T / 2, color: '#7cb85a' });
    }
    S.rail[i] = 1;
    this.emit({ type: 'sfx', name: 'place' });
    this.changed(i);
    return true;
  }

  private railShapeOK(i: number, m: number): boolean {
    const S = this.s;
    if (S.road[i]) {
      const a = ROAD_AXIS(m), ra = ROAD_AXIS(S.conn[i]);
      if (a < 0 || (ra < 2 && a === ra)) return false;
    }
    if (S.stop[i] === STOP.STATION && ROAD_AXIS(m) < 0) return false;
    return true;
  }

  /** Connect two adjacent track tiles. */
  linkRail(a: number, b: number): boolean {
    const S = this.s;
    if (!S.rail[a] || !S.rail[b]) return false;
    const d = this.dirTo(a, b);
    if ((S.rconn[a] >> d) & 1) return false;
    if (!this.railShapeOK(a, S.rconn[a] | (1 << d)) || !this.railShapeOK(b, S.rconn[b] | (1 << OPP(d)))) {
      this.toast(S.road[a] || S.road[b] ? 'toast.crossing' : 'toast.stationStraight');
      return false;
    }
    S.rconn[a] |= 1 << d;
    S.rconn[b] |= 1 << OPP(d);
    this.changed(a);
    this.emit({ type: 'invalidate', tiles: [b] });
    return true;
  }

  private railValue(i: number): number {
    const S = this.s;
    return S.road[i] ? COST.rail : S.ter[i] === TER.WATER ? COST.railBridge : S.ter[i] === TER.ROCK ? COST.railTunnel : COST.rail;
  }

  removeRail(i: number): boolean {
    const S = this.s;
    if (!S.rail[i]) return false;
    if (S.rmain[i]) { this.toast('toast.mainline'); return false; }
    const touched = [i];
    for (let d = 0; d < 4; d++) {
      if ((S.rconn[i] >> d) & 1) {
        const j = this.nb(i, d);
        if (j >= 0) { S.rconn[j] &= ~(1 << OPP(d)); touched.push(j); }
      }
    }
    if (S.stop[i] === STOP.STATION) { this.refund(COST.station); S.stop[i] = 0; S.stats.stations = Math.max(0, S.stats.stations - 1); removeStopFromLines(this, i); }
    if (S.kind[i] === KIND.UNDER) { this.refund(COST.under); S.kind[i] = 0; }
    this.refund(this.railValue(i));
    S.rconn[i] = 0;
    S.rail[i] = 0;
    this.changed(i);
    this.emit({ type: 'invalidate', tiles: touched });
    return true;
  }

  // ---- stops, stations, parks, underpasses
  /** Why a bus stop cannot go on tile i (an i18n key), or '' if it can. */
  stopProblem(i: number): string {
    const S = this.s;
    if (!S.road[i]) return 'toast.stopRoad';
    if (S.rail[i] || this.ctl(i) || ROAD_AXIS(S.conn[i]) < 0 || this.rdeg(i) !== 2) return 'toast.stopStraight';
    return '';
  }
  stationProblem(i: number): string {
    const S = this.s;
    if (!S.rail[i]) return 'toast.stationRail';
    if (S.road[i] || S.portals.includes(i) || ROAD_AXIS(S.rconn[i]) < 0 || this.tdeg(i) !== 2) return 'toast.stationStraight';
    if (S.ter[i] !== TER.GRASS) return 'toast.stationGround';
    return '';
  }

  /** Places (or, on an existing one, keeps) a bus stop or a station. */
  placeStop(i: number, kind: 1 | 2): 'ok' | 'exists' | 'fail' {
    const S = this.s;
    if (S.stop[i] === kind) return 'exists';
    if (!this.fogFree(i)) return 'fail';
    const why = kind === STOP.BUS ? this.stopProblem(i) : this.stationProblem(i);
    if (why) { this.toast(why); this.emit({ type: 'sfx', name: 'error' }); return 'fail'; }
    // bus stops are free once the village has a bus; stations are Werkhof pieces
    if (this.year && kind === STOP.BUS && !this.unlocked('stop')) { this.lack('bus'); return 'fail'; }
    if (kind === STOP.STATION && !this.take('station')) return 'fail';
    if (!this.pay(kind === STOP.BUS ? COST.stop : COST.station)) return 'fail';
    S.stop[i] = kind;
    if (kind === STOP.STATION) S.stats.stations++;
    this.emit({ type: 'sfx', name: 'place' });
    this.changed(i);
    return 'ok';
  }

  removeStop(i: number): boolean {
    const S = this.s, k = S.stop[i];
    if (!k) return false;
    this.refund(k === STOP.BUS ? COST.stop : COST.station);
    if (k === STOP.STATION) S.stats.stations = Math.max(0, S.stats.stations - 1);
    S.stop[i] = 0;
    removeStopFromLines(this, i);
    this.emit({ type: 'sfx', name: 'erase' });
    this.changed(i);
    return true;
  }

  plantPark(i: number): boolean {
    const S = this.s;
    if (!this.fogFree(i) || this.staked(i)) return false;
    if ((S.ter[i] !== TER.GRASS && S.ter[i] !== TER.TREE) || S.road[i] || S.rail[i] || this.bld[i] >= 0) return false;
    if (!this.take('park') || !this.pay(COST.park)) return false;
    S.ter[i] = TER.PARK;
    S.stats.parks++;
    this.emit({ type: 'sfx', name: 'tree' });
    this.changed(i);
    return true;
  }

  /** Builds a road bridge over the railway on a level crossing (or removes it again). */
  toggleUnder(i: number): boolean {
    const S = this.s;
    if (!S.road[i] || !S.rail[i]) return false;
    if (S.kind[i] === KIND.UNDER) {
      S.kind[i] = 0;
      this.refund(COST.under);
      this.emit({ type: 'sfx', name: 'erase' });
      this.changed(i);
      return true;
    }
    if (!this.take('bridge') || !this.pay(COST.under)) return false;
    S.kind[i] = KIND.UNDER;
    this.emit({ type: 'sfx', name: 'place' });
    this.changed(i);
    return true;
  }

  erase(i: number): boolean {
    const S = this.s;
    if (this.bld[i] >= 0) {
      const b = S.b[this.bld[i]];
      if (b.t === 'house') this.toast('toast.houseStays', { name: b.n });
      else if (b.t === 'gate') this.toast('toast.gateStays');
      else if (b.t === 'work') this.toast('toast.workStays');
      else this.toast('toast.shopStays', { shop: b.t });
      return false;
    }
    if (S.stop[i]) return this.removeStop(i);
    if (S.kind[i]) {
      this.refund(this.kindPrice(S.kind[i]));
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
    if (S.rail[i]) {
      const ok = this.removeRail(i);
      if (ok) this.emit({ type: 'sfx', name: 'erase' });
      return ok;
    }
    if (S.ter[i] === TER.PARK) {
      S.ter[i] = TER.GRASS;
      S.stats.parks = Math.max(0, S.stats.parks - 1);
      this.emit({ type: 'sfx', name: 'erase' });
      this.changed(i);
      return true;
    }
    if (S.ter[i] === TER.TREE) {
      // clearing a tree costs the same as when a road is built on it
      if (!this.pay(COST.clearTree)) return false;
      S.ter[i] = TER.GRASS;
      this.emit({ type: 'puff', x: (i % S.cols) * T + T / 2, y: Math.floor(i / S.cols) * T + T / 2, color: '#7cb85a' });
      // the eraser is free otherwise, so say what this cost (phones show no tool prices)
      if (this.cash) this.emit({ type: 'toast', key: 'toast.treeFee', params: { n: COST.clearTree }, ms: 1800 });
      this.changed(i);
      return true;
    }
    return false;
  }

  plant(i: number): boolean {
    const S = this.s;
    if (!this.fogFree(i)) return false;
    if (S.ter[i] !== TER.GRASS || S.road[i] || S.rail[i] || this.bld[i] >= 0) return false;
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
    if (this.deg(i) < 3 || S.rail[i]) { this.toast('toast.needs3'); return false; }
    const back = S.kind[i] === KIND.LIGHT ? COST.ampel : 0;
    if (!this.take('kreisel')) return false;
    if (this.cash && S.money + back < COST.kreisel) { this.toast('toast.money'); this.emit({ type: 'sfx', name: 'error' }); return false; }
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
    if (!S.road[i] || this.deg(i) < 3 || S.rail[i]) { this.toast('toast.needs3'); return 'fail'; }
    const back = S.kind[i] === KIND.ROUNDABOUT ? COST.kreisel : 0;
    if (!this.take('ampel')) return 'fail';
    if (this.cash && S.money + back < COST.ampel) { this.toast('toast.money'); this.emit({ type: 'sfx', name: 'error' }); return 'fail'; }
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

  /**
   * Extends a shop or workplace by one level. In the Dorfjahr a destination of a quarter takes an
   * Ausbau piece and gets more hooks for orders (never more orders).
   */
  upgrade(b: Building): boolean {
    if (b.lvl >= 2 || (this.year ? b.q < 0 || b.t === 'house' : !isDest(b.t))) return false;
    if (this.year ? !this.take('ausbau') : !this.payOther(UPGRADE_COST[b.lvl + 1])) return false;
    b.lvl++;
    if (this.year) b.slots = Math.min(YEAR.slots.max, b.slots + YEAR.slots.ausbau);
    if (b.t === 'work') this.assignJobs();
    this.emit({ type: 'sfx', name: 'level' });
    this.emit({ type: 'invalidate', tiles: [this.I(b.x, b.y)] });
    for (let k = 0; k < 5; k++) this.emit({ type: 'puff', x: b.x * T + T / 2, y: b.y * T + T / 2, color: '#fff3c4' });
    this.editN++;
    return true;
  }

  pushUndo(): void {
    const S = this.s;
    const { trees, bridges, mainRoads, roundabouts, lightTweaks, parks, tunnels, stations } = S.stats;
    this.undoStack.push({
      ter: S.ter.slice(), road: S.road.slice(), conn: S.conn.slice(), kind: S.kind.slice(),
      lightA: S.lightA.slice(), lightB: S.lightB.slice(), rail: S.rail.slice(), rconn: S.rconn.slice(), stop: S.stop.slice(),
      lines: S.lines.map((l) => ({ ...l, stops: l.stops.slice() })), money: S.money, earned: S.earned, other: this.otherSpent,
      counters: { trees, bridges, mainRoads, roundabouts, lightTweaks, parks, tunnels, stations }, freeRoads: S.freeRoads.slice(),
    });
    if (this.undoStack.length > 50) this.undoStack.shift();
  }
  dropUndo(): void { this.undoStack.pop(); }
  canUndo(): boolean { return this.undoStack.length > 0; }

  undo(): boolean {
    const u = this.undoStack.pop();
    if (!u) { this.toast('toast.nothingUndo'); return false; }
    // lines that exist now (in the Dorfjahr, those undo brings back may have to give up vehicles)
    const lineIds = new Set(this.s.lines.map((l) => l.id));
    const S = this.s, curTer = S.ter, curRoad = S.road, curConn = S.conn, curKind = S.kind, curRail = S.rail, curRconn = S.rconn, curStop = S.stop;
    S.ter = u.ter; S.road = u.road; S.conn = u.conn; S.kind = u.kind; S.lightA = u.lightA; S.lightB = u.lightB;
    S.rail = u.rail; S.rconn = u.rconn; S.stop = u.stop;
    // the railway's own tracks never change
    for (let i = 0; i < S.rail.length; i++) if (curRail[i] && S.rmain[i]) { S.rail[i] = 1; S.rconn[i] |= curRconn[i]; }
    // lines keep their vehicles; only the stops come back
    const nOf = new Map(S.lines.map((l) => [l.id, l.n]));
    S.lines = u.lines.map((l) => ({ ...l, n: nOf.get(l.id) ?? l.n }));
    S.money = u.money + (S.earned - u.earned) - (this.otherSpent - u.other);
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
      if (S.rail[i] && !S.rmain[i]) {
        this.refund(this.railValue(i));
        for (let d = 0; d < 4; d++) { const j = this.nb(i, d); if (j >= 0 && (S.rconn[i] >> d) & 1) S.rconn[j] &= ~(1 << OPP(d)); }
        S.rail[i] = 0;
        S.rconn[i] = 0;
      }
      S.stop[i] = 0;
      S.ter[i] = curTer[i];
    }
    for (let i = 0; i < S.road.length; i++) {
      if (!S.road[i]) S.kind[i] = S.kind[i] === KIND.UNDER && S.rail[i] ? 0 : S.road[i] ? S.kind[i] : 0;
      if (S.stop[i] === STOP.BUS && !S.road[i]) S.stop[i] = 0;
      if (S.stop[i] === STOP.STATION && !S.rail[i]) S.stop[i] = 0;
    }
    for (let i = 0; i < S.road.length; i++) for (let d = 0; d < 4; d++) {
      const j = this.nb(i, d);
      if ((S.conn[i] >> d) & 1 && (j < 0 || !S.road[j] || !S.road[i])) S.conn[i] &= ~(1 << d);
      // a portal's way off the map stays
      if ((S.rconn[i] >> d) & 1 && (j < 0 ? !S.portals.includes(i) : !S.rail[j] || !S.rail[i])) S.rconn[i] &= ~(1 << d);
    }
    for (const l of S.lines) l.stops = l.stops.filter((t) => S.stop[t] === (l.mode === 'bus' ? STOP.BUS : STOP.STATION));
    S.lines = S.lines.filter((l) => l.stops.length >= 2);
    if (this.year) clampLines(this, lineIds);
    // name the tiles that changed, so the map redraws them at once
    const diff: number[] = [];
    for (let i = 0; i < S.road.length; i++) {
      if (S.ter[i] !== curTer[i] || S.road[i] !== curRoad[i] || S.conn[i] !== curConn[i] || S.kind[i] !== curKind[i]
        || S.rail[i] !== curRail[i] || S.rconn[i] !== curRconn[i] || S.stop[i] !== curStop[i]) diff.push(i);
    }
    this.emit({ type: 'sfx', name: 'erase' });
    this.changed(diff);
    return true;
  }

  // ---------------------------------------------------------------- vehicles & economy
  spawnVehicle(kind: VehicleKind, home: Building, dest: Building, serv: Purpose | null, p: Plan, ext: 0 | 1 | 2 = 0, wk = -1): Vehicle {
    const def = VEHICLES[kind];
    const c: Vehicle = {
      id: ++this.vid, kind, vlen: def.len, vspd: def.speed, home, dest, serv, ext, st: 'pend', ph: 'out',
      route: p.route, sein: p.sein, fout: p.fout, tile: -1, ri: 0, ein: p.sein, eout: 0, path: PN[0], len: 0,
      s: 0, v: 0, lim: 0, reqT: -1, pendT: 0, grant: -1, gein: -1, geout: -1, claim: -1, cein: -1, ceout: -1, ghost: 0, stuck: 0, detourT: -99, red: false,
      hold: false, tt: 0, ideal: (p.route.length * T) / VMAX + 1, t: 0, paid: false, qd: false, in: false, wk,
      color: kind === 'truck' ? '#f4f1e8' : ext ? pick(HOUSE_COLORS, this.rand) : home.c, style: Math.floor(hash(this.vid, 5) * 4), brake: false,
      x: home.x * T + T / 2, y: home.y * T + T / 2, ang: 0, dead: false, pin: kind === 'car' ? this.pinTag : -1,
      line: -1, ci: 0, dwell: 0, stopS: -1, pax: [],
    };
    if (kind === 'car' && !ext) {
      home.carsOut++;
      home.out++;
      if (!home.car) home.car = c;
      if (wk < 0) home.leis++;
    }
    this.cars.push(c);
    return c;
  }

  planBetween(from: Building, to: Building): Plan | null { return plan(this, from, to); }

  /** Re-plans a car that has not left yet; families may switch to another shop of the same kind (not with an order to fill). */
  replanOut(c: Vehicle): Plan | null {
    if (c.kind === 'truck' || c.ext || c.serv === 'work' || !c.serv || c.pin >= 0) return plan(this, c.home, c.dest);
    let best: Plan | null = null, bc = Infinity;
    const route = planFrom(this, c.home);
    for (const b of this.s.b) {
      if (b.t !== c.serv) continue;
      const p = route(b);
      if (p && p.route.length < bc) { bc = p.route.length; best = p; c.dest = b; }
    }
    return best;
  }

  arrive(c: Vehicle): void {
    unOcc(this, c);
    c.tile = -1;
    if (c.ph === 'out') {
      c.st = 'park';
      const d = c.dest;
      if (c.kind === 'truck') {
        d.stock = Math.min(stockMax(d), d.stock + DELIVERY_AMOUNT);
        d.deliveries++;
        c.t = 3;
        return;
      }
      // a job outside the village: the car leaves town until the evening
      if (d.t === 'gate') { c.t = this.workStay(c.home, c.wk); return; }
      enterDest(this, c);
    } else this.finish(c);
  }

  /** Seconds a commuter stays at work: until the time of heading home. */
  workStay(home: Building, wk: number): number {
    const c = home.commute[wk], h = this.hour();
    const ret = c ? c.ret : WORK.end[0] + this.rand() * (WORK.end[1] - WORK.end[0]);
    return Math.max(6, (ret - h) * HOUR);
  }

  startBack(c: Vehicle): void {
    if (c.kind !== 'truck') leaveDest(this, c);
    const p = plan(this, c.dest, c.home);
    if (!p) { this.poof(c, c.dest); return; }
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
      this.earn(pay);
      // the Dorfjahr has no money, so no coin either
      if (!this.year) this.emit({ type: 'coin', x: b.x * T + T / 2, y: b.y * T + 2, pay });
      this.emit({ type: 'sfx', name: 'delivery' });
      return;
    }
    if (c.ext) { this.finishExternal(c.ext, c.tt, c.ideal, c.paid, c.dest); return; }
    this.carHome(c);
    this.completeTrip(b, c.dest.t, c.tt, c.ideal, 'car', c.paid, c.wk, 0);
  }

  /** The car is back in the garage. */
  private carHome(c: Vehicle): void {
    const b = c.home;
    b.carsOut = Math.max(0, b.carsOut - 1);
    b.out = Math.max(0, b.out - 1);
    if (b.car === c) b.car = this.cars.find((o) => o !== c && !o.dead && o.home === b && o.kind === 'car' && !o.ext) ?? null;
  }

  /** A visitor or commuter from outside has left the village again. */
  finishExternal(ext: 1 | 2, tt: number, ideal: number, paid: boolean, at: Building): void {
    const S = this.s;
    const r = tt / Math.max(4, ideal * 1.15), sat = r < 1.4 ? 1 : r > 4 ? 0 : 1 - (r - 1.4) / 2.6;
    // guests count, but less than the families
    S.mood += (sat * 100 - S.mood) * 0.02;
    if (ext === 2) {
      S.stats.visitors++;
      S.stats.today.visitors++;
      const pay = !this.cash || !paid ? 0 : 6;
      this.earn(pay);
      if (pay) this.emit({ type: 'coin', x: at.x * T + T / 2, y: at.y * T + 2, pay });
    }
  }

  /**
   * A family member is back home: hearts, francs, mood and the trip log. In the Dorfjahr hearts come
   * from filled orders only (see fulfilPin), so a trip home just counts for mood and the log.
   */
  completeTrip(b: Building, to: BuildingType, tt: number, ideal: number, mode: Mode, paid: boolean, wk: number, fare: number): void {
    const S = this.s, year = this.year;
    if (wk >= 0) {
      if (b.commute[wk]) b.commute[wk].st = 2;
      S.stats.commutes++;
    } else {
      b.leis = Math.max(0, b.leis - 1);
      // jammed roads make people stay home a little more often
      b.wt = (5 + this.rand() * 12) * (S.mood < 60 ? 1 + (60 - S.mood) / 30 : 1);
    }
    if (!year) S.trips++;
    b.visits++;
    b.log.unshift({ to, secs: Math.round(tt), day: this.dayN(), m: mode });
    if (b.log.length > 6) b.log.length = 6;
    const r = tt / Math.max(4, ideal * 1.15);
    this.tripStat.n++;
    this.tripStat.r += r;
    let sat = r < 1.4 ? 1 : r > 4 ? 0 : 1 - (r - 1.4) / 2.6;
    if (this.treesNear(b) >= 2 || this.parksNear(b) > 0) sat = Math.min(1, sat + 0.15);
    S.mood += (sat * 100 - S.mood) * 0.07;
    b.hap = Math.max(0, Math.min(100, b.hap + (sat * 100 + this.envBonus(b) - b.hap) * 0.25));
    const pay = S.sandbox || !paid ? 0 : Math.round(3 + (4 * S.mood) / 100) + fare;
    this.earn(pay);
    if (!year) S.stats.today.trips++;
    S.stats.today.time += tt;
    S.stats.today.modes[mode]++;
    if (mode === 'walk') S.stats.walks++;
    const h = this.hour();
    if (h >= 21 || h < 6) S.stats.nightTrips++;
    if (year) return;
    this.emit({ type: 'heart', x: b.x * T + T / 2, y: b.y * T + 2, pay });
    this.emit({ type: 'sfx', name: 'trip' });
    // a few levels at most per trip, so a broken save cannot stall the game
    for (let n = 0; n < 3 && S.level < MAX_LEVEL && S.trips >= tripsForLevel(S.level + 1); n++) this.levelUp();
  }

  /** A trip that did not happen: someone gave up (no gap at the door, a long queue). */
  tripFailed(b: Building, wk: number): void {
    if (wk >= 0) { if (b.commute[wk]) b.commute[wk].st = 2; } else {
      b.leis = Math.max(0, b.leis - 1);
      b.want = null;
      b.wt = 12 + this.rand() * 10;
    }
    b.hap = Math.max(0, b.hap - 4);
    if (this.s.mood > 30) this.s.mood -= 0.5;
  }

  /** A vehicle that never found a gap at the door: the trip is postponed (or the van heads back). */
  giveUp(c: Vehicle): void {
    if (c.ph === 'back' || c.kind === 'bus') { c.pendT = 0; c.reqT = -1; return; } // keep waiting: it is off the road
    c.dead = true;
    const b = c.home;
    if (c.kind === 'truck') { b.trucks = Math.max(0, b.trucks - 1); return; }
    if (c.ext) return;
    this.carHome(c);
    this.tripFailed(b, c.wk);
  }

  poof(c: Vehicle, at: Building): void {
    unOcc(this, c);
    const x = c.st === 'drive' ? c.x : at.x * T + T / 2, y = c.st === 'drive' ? c.y : at.y * T + T / 2;
    this.emit({ type: 'puff', x, y, color: '#ffffff' });
    const b = c.home;
    if (c.kind !== 'truck') leaveDest(this, c);
    if (c.kind === 'bus') { for (const p of c.pax) dropPax(this, p, c.tile >= 0 ? c.tile : c.route[0]); c.pax = []; }
    else if (c.kind === 'truck') b.trucks = Math.max(0, b.trucks - 1);
    else if (!c.ext) {
      // the family tries again soon (in the Dorfjahr the order goes back to the dispatcher instead)
      if (c.st === 'pend' && c.ph === 'out' && c.wk < 0 && !this.year) { b.want = c.serv; b.tryT = 1.5; }
      if (c.wk >= 0 && c.ph === 'out' && c.st === 'pend' && b.commute[c.wk]) b.commute[c.wk].st = 0;
      this.carHome(c);
      if (c.wk < 0) b.leis = Math.max(0, b.leis - 1);
      b.wt = 4 + this.rand() * 6;
    }
    c.dead = true;
  }

  /** What a family would like to do now: a service that is open, weighted by the time of day. */
  pickWant(): ServiceType | null {
    const h = this.hour(), se = this.season();
    const av = [...new Set(this.s.b.filter((b) => isShop(b.t)).map((b) => b.t as ServiceType))].filter((t) => isOpen(t, h));
    let tot = 0;
    const w = av.map((t) => {
      let v = 0.3;
      for (const [a, b, x] of SERVICES[t].hours) if (h >= a && h < b) v = x;
      if (t === 'badi') v *= se === 1 ? 1.6 : se === 3 ? 0.15 : 0.7;
      if (t === 'school' && se === 1 && this.dayN() % 7 === 0) v *= 0.2;
      if (t === this.festival) v *= 3;
      tot += v;
      return v;
    });
    let r = this.rand() * tot;
    for (let k = 0; k < av.length; k++) { r -= w[k]; if (r <= 0) return av[k]; }
    return av[0] ?? null;
  }

  levelUp(): void {
    // the Dorfjahr levels with the calendar
    if (this.year) { yearLevelUp(this); return; }
    const S = this.s;
    S.level++;
    const def = LEVELS[S.level];
    let t: ServiceType | undefined = def?.add;
    let work = !!def?.work;
    if (!def) {
      // later levels: a workplace every third level, else another branch of the service the town relies on most
      work = S.level % 3 === 0;
      if (!work) {
        const counts = SERVICE_TYPES.map((k) => [k, S.b.filter((b) => b.t === k).length] as const).filter(([, n]) => n > 0);
        counts.sort((a, b) => a[1] - b[1]);
        t = counts.length ? counts[Math.floor(this.rand() * Math.min(3, counts.length))][0] : 'bakery';
      }
    }
    const b = t ? this.placeBuilding(t) : null;
    const w = work ? this.placeBuilding('work') : null;
    if (!S.sandbox) this.earn(LEVEL_BONUS);
    for (const nb of [b, w]) {
      if (nb) for (let k = 0; k < 8; k++) this.emit({ type: 'heart', x: nb.x * T + T / 2 + (this.rand() - 0.5) * 30, y: nb.y * T + T / 2 + (this.rand() - 0.5) * 20, pay: 0 });
    }
    this.netDirty = true;
    const A = this.regionA(), first = b ?? w;
    const across = first ? !A[this.I(first.x, first.y)] : false;
    this.emit({ type: 'level', level: S.level, added: b ? (t ?? null) : w ? 'work' : null, across, work: !!w });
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
    const h = this.hour(), night = h < 6 || h >= 22, year = this.year;
    for (const b of S.b) {
      if (b.t === 'gate') { this.dispatchTrucks(b, d, night); continue; }
      if (b.t !== 'house') { if (b.queue.length) admitQueue(this, b); continue; }
      // in the Dorfjahr families only set off to fill orders (see dispatch)
      if (!year) this.houseTick(b, d, h, night);
    }
    // no guests, commuters or classic growth in the Dorfjahr
    if (year) return;
    this.outsideTick(d, h, night);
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

  /** Commutes and wishes of one family. */
  private houseTick(b: Building, d: number, h: number, night: boolean): void {
    const S = this.s;
    for (let k = 0; k < b.commute.length; k++) {
      const c = b.commute[k];
      if (c.st !== 0 || h < c.dep) continue;
      // too late now: they work from home today
      if (h >= WORK.latest || night) { c.st = 2; continue; }
      if (b.jobs[k] === -1 || b.out >= b.pop) continue;
      const r = startTrip(this, b, 'work', k);
      if (r === 'ok') c.st = 1;
      else if (r === 'none') c.dep = h + 0.3; // try again a little later
    }
    if (b.leis >= (b.pop >= 5 ? 2 : 1) || b.out >= b.pop) return;
    if (!b.want) {
      b.wt -= d;
      if (b.wt <= 0) {
        if (night) { b.wt = 8 + this.rand() * 10; return; }
        b.want = this.pickWant();
        b.waitUn = 0;
        b.tryT = 0;
        if (!b.want) b.wt = 5;
      }
      return;
    }
    b.tryT -= d;
    if (b.tryT <= 0) {
      b.tryT = 1;
      const r = startTrip(this, b, b.want);
      if (r === 'ok') { b.want = null; return; }
      if (r === 'busy') { b.want = null; b.wt = 6 + this.rand() * 8; return; }
    }
    b.waitUn += d;
    if (b.waitUn > 25 && S.mood > 30) S.mood -= d * 0.06;
    if (b.waitUn > 90) { b.want = null; b.wt = 20; b.hap = Math.max(0, b.hap - 5); if (S.mood > 30) S.mood -= 1; }
  }

  /** Commuters and visitors from outside, by road. */
  private outsideTick(d: number, h: number, night: boolean): void {
    const S = this.s, gate = this.gate();
    while (this.extPlan.length && this.extPlan[0].h <= h) {
      const e = this.extPlan.shift()!;
      if (e.train && arriveByTrain(this, e.b, 1, 'work')) continue;
      if (!gate || gate.door < 0 || e.b.door < 0) continue;
      const p = plan(this, gate, e.b);
      if (p) this.spawnVehicle('car', gate, e.b, 'work', p, 1);
    }
    if (night || !gate || gate.door < 0 || S.level < 2) return;
    this.visT -= d;
    if (this.visT > 0) return;
    const se = this.season();
    this.visT = (34 - Math.min(14, S.mood / 7)) * (se === 1 ? 0.6 : se === 3 ? 1.6 : 1) * (this.festival ? 0.4 : 1);
    const spots = S.b.filter((b) => isShop(b.t) && SERVICES[b.t].tourist && b.door >= 0 && isOpen(b.t, h));
    if (!spots.length) return;
    const fest = spots.filter((b) => b.t === this.festival);
    const dest = fest.length && this.rand() < 0.6 ? pick(fest, this.rand) : pick(spots, this.rand);
    const p = plan(this, gate, dest);
    if (p) this.spawnVehicle('car', gate, dest, dest.t as ServiceType, p, 2);
  }

  private dispatchTrucks(g: Building, d: number, night: boolean): void {
    if (g.door < 0 || night) return;
    g.dispatchT -= d;
    if (g.dispatchT > 0) return;
    const shops = this.s.b.filter((b) => sellsGoods(b.t) && b.door >= 0);
    // fleet busy: try again soon instead of skipping a whole round
    if (shops.length && g.trucks >= 2 + Math.ceil(shops.length / 2)) { g.dispatchT = 0.5; return; }
    g.dispatchT = Math.max(4, 22 - shops.length * 1.5);
    // vans already on their way count as stock, so two vans don't chase the same shop
    const inb = new Map<number, number>();
    for (const c of this.cars) {
      if (!c.dead && c.kind === 'truck' && c.ph === 'out' && c.st !== 'park') inb.set(c.dest.id, (inb.get(c.dest.id) ?? 0) + 1);
    }
    const proj = (b: Building) => b.stock + (inb.get(b.id) ?? 0) * DELIVERY_AMOUNT;
    // emptiest first; on a tie the shop that waited longest for a van (new branches too)
    const cand = shops.filter((b) => proj(b) <= stockMax(b) - DELIVERY_AMOUNT / 2).sort((a, b) => proj(a) - proj(b) || a.vanT - b.vanT);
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

  /**
   * A new day: commute times for every worker, and the commuters from outside who fill
   * the remaining jobs. `resume`: loading mid-day, so whoever is past their time stays home.
   */
  newDay(resume = false): void {
    const S = this.s, h = this.hour(), r = this.rand;
    const works = S.b.filter((b) => b.t === 'work');
    for (const b of S.b) {
      if (b.t === 'work') { b.noPark = 0; b.staff = 0; }
      if (b.t !== 'house') continue;
      b.commute = b.jobs.map(() => {
        const dep = WORK.start[0] + r() * (WORK.start[1] - WORK.start[0]);
        const ret = WORK.end[0] + r() * (WORK.end[1] - WORK.end[0]);
        return { dep, ret, st: (resume && h > dep && h < 23.9 && h >= 6) || !works.length ? 2 : 0 } as const;
      }).map((c) => ({ ...c }));
    }
    this.extPlan = [];
    const regio = regioRuns(this);
    for (const w of works) {
      const n = Math.max(0, jobsOf(w) - this.localStaff(w));
      const byTrain = regio && stationNear(this, w) >= 0;
      for (let k = 0; k < n; k++) {
        const dep = WORK.start[0] + r() * (WORK.start[1] - WORK.start[0]);
        if (resume && dep < h) continue;
        this.extPlan.push({ h: dep, b: w, train: byTrain && r() < 0.5 });
      }
    }
    this.extPlan.sort((a, b) => a.h - b.h);
  }

  private everySecond(): void {
    const S = this.s, N = S.cols * S.rows;
    for (let i = 0; i < N; i++) {
      this.heat[i] = this.heat[i] * 0.93 + this.heatAcc[i] * 0.07;
      this.heatAcc[i] = 0;
    }
    if (this.year && yearOver(this)) return;
    const day = this.dayN();
    if (day !== this.lastDay) {
      const td = S.stats.today;
      const st: DayStat = { day: this.lastDay, trips: td.trips, time: td.time, deliveries: td.deliveries, mood: Math.round(S.mood), modes: { ...td.modes }, visitors: td.visitors };
      S.stats.days.push(st);
      if (S.stats.days.length > 30) S.stats.days.shift();
      S.stats.today = { day, trips: 0, time: 0, deliveries: 0, modes: emptyModes(), visitors: 0 };
      this.lastDay = day;
      if (this.year) closeDay(this, day);
      this.dailyCosts();
      this.newDay();
      this.growHouses();
      dayQuests(this, st);
      this.emit({ type: 'day', day });
    }
    const se = this.season();
    if (se !== this.lastSeason) {
      this.lastSeason = se;
      this.emit({ type: 'season', season: se });
      this.emit({ type: 'invalidate', tiles: null });
    }
    stepEvents(this);
    checkQuests(this);
    checkMission(this);
    this.awardBadges();
    if (this.year) yearSecond(this);
  }

  /** Gives the badges reached by now. */
  awardBadges(): void {
    for (const id of checkAchievements(this)) {
      this.emit({ type: 'achievement', id });
      this.emit({ type: 'sfx', name: 'achievement' });
    }
  }

  /** Buses and trains cost something every day (not in the sandbox or the Dorfjahr). */
  private dailyCosts(): void {
    const S = this.s;
    if (!this.cash) return;
    let cost = 0;
    for (const l of S.lines) cost += l.n * (l.mode === 'bus' ? 12 : 30);
    if (!cost) return;
    S.money -= cost;
    this.emit({ type: 'toast', key: 'toast.upkeep', params: { n: cost }, ms: 2600 });
  }

  /** Happy families extend their homes: more residents, sometimes another worker or car. */
  private growHouses(): void {
    const S = this.s;
    if (S.level < 3) return;
    for (const b of S.b) {
      if (b.t !== 'house' || b.lvl >= 2) continue;
      b.grow = b.hap >= 75 ? b.grow + 1 : 0;
      if (b.grow < 2 || this.rand() > 0.5) continue;
      b.grow = 0;
      b.lvl++;
      b.pop += 1;
      if (b.jobs.length < 3) b.jobs.push(-1);
      if (this.rand() < 0.4) b.cars++;
      this.assignJobs();
      this.emit({ type: 'invalidate', tiles: [this.I(b.x, b.y)] });
      this.emit({ type: 'toast', key: 'toast.grow', params: { name: b.n } });
      for (let k = 0; k < 5; k++) this.emit({ type: 'puff', x: b.x * T + T / 2, y: b.y * T + T / 2, color: b.c });
    }
  }

  /** Roadworks and snow from the active events. */
  applyEvents(): void {
    const S = this.s, before = [...this.closed];
    this.closed.clear();
    this.snow = false;
    this.festival = null;
    for (const e of S.events) {
      if (e.k === 'roadwork' && S.road[e.at]) this.closed.add(e.at);
      if (e.k === 'snow') this.snow = true;
      if (e.k === 'festival') { const b = S.b[e.at]; if (b && isShop(b.t)) this.festival = b.t; }
    }
    const changed = before.filter((i) => !this.closed.has(i)).concat([...this.closed].filter((i) => !before.includes(i)));
    if (changed.length) { this.netDirty = true; this.emit({ type: 'invalidate', tiles: changed }); }
  }

  /** Today's running totals (for the statistics view). */
  todayStats(): DayStat {
    const td: TodayStat = this.s.stats.today;
    return { day: this.dayN(), trips: td.trips, time: td.time, deliveries: td.deliveries, mood: Math.round(this.s.mood), modes: { ...td.modes }, visitors: td.visitors };
  }

  // ---------------------------------------------------------------- loop
  tick(dt: number): void {
    // a finished Dorfjahr stands still until the player plays on
    const yr = this.s.yr;
    if (yr && yr.ended && !yr.cont) return;
    step(this, dt);
    stepRail(this, dt);
    stepPax(this, dt);
    this.economy(dt);
  }
  flush(): void {
    if (!this.netDirty) return;
    this.netV++;
    this.walkCache.clear();
    netChanged(this);
    railNetChanged(this);
    syncLines(this);
  }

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
    const works = this.works();
    return {
      houses: hs.length,
      noDoor: hs.filter((b) => b.door < 0).length,
      // houses without a road are already counted in noDoor
      lost: hs.filter((b) => b.door >= 0 && b.want && b.waitUn > 4).length,
      /** Shops whose driveway does not reach the town network (or that have none). */
      shopsNoDoor: shops.filter((b) => !linked(b)),
      /** Shops families can reach but delivery vans from the (connected) entrance cannot. */
      shopsNoTruck: gatePart < 0 ? [] : shops.filter((b) => sellsGoods(b.t) && linked(b) && part[this.doorT(b)] !== gatePart),
      gate,
      emptyShops: shops.filter((b) => b.door >= 0 && sellsGoods(b.t) && b.stock === 0).length,
      worksNoDoor: works.filter((b) => !linked(b)),
      /** Workplaces where commuters found no parking today. */
      noPark: works.filter((b) => b.noPark > 0),
      /** Shops with a queue right now. */
      queues: shops.filter((b) => b.queue.length >= 3),
      population: hs.reduce((a, b) => a + b.pop, 0),
    };
  }
}

export interface NewGameOptions {
  seed?: number;
  mapType: MapType;
  size: MapSize;
  /** Without `mode`: sandbox (true) or the classic game (false). */
  sandbox?: boolean;
  town?: string;
  portrait: boolean;
  /** false: a map without the regional railway (tests of road traffic alone). */
  rail?: boolean;
  mode?: GameMode;
  /** Year mode: Herausforderung, the first Ruhetag ends the year. */
  hard?: boolean;
}

export function createGame(o: NewGameOptions): Game {
  // seeds are kept within the generator's range so the same number always recreates the same map
  const seed = o.seed && o.seed > 0 ? (Math.floor(o.seed) % 2147483646) || 1 : Math.floor(Math.random() * 1e9) + 1;
  const r = rng(seed);
  const m = generateMap(seed, o.mapType, o.size, o.portrait);
  const N = m.cols * m.rows;
  const mode: GameMode = o.mode ?? (o.sandbox ? 'sandbox' : 'cozy'), sandbox = mode === 'sandbox';
  if (o.rail === false) { m.rail.fill(0); m.rconn.fill(0); m.portals = []; }
  const state: GameState = {
    v: SAVE_VERSION, cols: m.cols, rows: m.rows, seed, town: o.town?.trim().slice(0, 28) || pick(TOWN_NAMES, r),
    mapType: o.mapType, size: o.size, start: m.start, ter: m.ter,
    road: new Uint8Array(N), conn: new Uint8Array(N), kind: new Uint8Array(N),
    lightA: new Uint8Array(N), lightB: new Uint8Array(N),
    rail: m.rail, rconn: m.rconn, rmain: m.rail.slice(), stop: new Uint8Array(N), portals: m.portals, lines: [],
    b: [], money: mode === 'cozy' ? START_MONEY : 0, earned: 0, trips: 0, level: 1, mood: 72, time: (DAY * 1.5) / 24,
    mode, sandbox, yr: mode === 'year' ? createYearState(!!o.hard) : null,
    hT: 14, stats: emptyStats(), achievements: {}, tutorial: sandbox ? -1 : 0, freeRoads: [],
    mission: null, quests: [], questN: 0, events: [],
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
      if (state.ter[i] === TER.WATER || state.ter[i] === TER.ROCK || g.bld[i] >= 0 || state.rail[i]) { prev = -1; continue; }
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
  if (state.yr) {
    // the start village is the first quarter: its homes order from the bakery
    for (const h of g.houses()) { h.q = 0; h.c = QUARTER_COLORS[0]; }
    if (bk) {
      Object.assign(bk, { q: 0, slots: YEAR.slots.base, born: state.time, acc: YEAR.pin.firstAcc });
      state.yr.quarters.push({ k: 0, ax: bk.x, ay: bk.y, born: 1 });
    }
    initBounds(g);
    initInventory(g);
  }
  return g;
}
