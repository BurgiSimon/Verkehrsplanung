import {
  BUS, INV_KEYS, KIND, LIGHT_DEFAULT, LIGHT_MAX, LIGHT_MIN, LINE_COLORS, MAP_SIZES, MAX_HOUSES, SERVICES, SERVICE_TYPES, STOCK_MAX, STOCK_START, STOP, TER,
  TRAIN, WORK, tripsForLevel,
  type BuildingType, type MapSize, type MapType, type Mode, type ServiceType,
} from './constants';
import { MAX_LEVEL, SAVE_VERSION, emptyStats, makeBuilding } from './game';
import { emptyModes, sellsGoods } from './buildings';
import type {
  Building, ChronDay, EventKind, GameEventState, GameMode, GameState, Inv, InvKey, Line, MissionState, ModeCount, Quest, QuestKind,
  Quarter, Stats, VoteItem, VoteState, YearState,
} from './types';
import { emptyChronDay, emptyInv } from './year';

export const SAVE_KEY = 'kreiselglueck:save:v2';
export const LEGACY_KEY = 'kreiselglueck-v1';
export const BACKUP_KEY = 'kreiselglueck:save:backup';
const EXPORT_PREFIX = 'KG2.';

const BUILDING_TYPES: BuildingType[] = ['house', 'gate', 'work', ...SERVICE_TYPES];
const MODES: Mode[] = ['car', 'walk', 'bus', 'train'];
const QUEST_KINDS: QuestKind[] = ['transit', 'walk', 'avg', 'park', 'connect', 'trips', 'visitors', 'noGhost'];
const EVENT_KINDS: EventKind[] = ['roadwork', 'snow', 'festival'];
const MAP_TYPES: MapType[] = ['river', 'lake', 'alps'];
const GAME_MODES: GameMode[] = ['cozy', 'year', 'sandbox'];
/** Brand colour of the post office up to save version 3: too close to Post yellow, so such saves get the new one. */
const OLD_POST = '#e9b81f';

export class SaveError extends Error {}

function toB64(u: Uint8Array): string {
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
}

function fromB64(s: unknown, n: number): Uint8Array {
  if (typeof s !== 'string') throw new SaveError('array');
  const bin = atob(s);
  if (bin.length !== n) throw new SaveError('array length');
  const u = new Uint8Array(n);
  for (let i = 0; i < n; i++) u[i] = bin.charCodeAt(i);
  return u;
}

const num = (v: unknown, lo: number, hi: number, fallback?: number): number => {
  if (typeof v === 'number' && Number.isFinite(v)) return Math.max(lo, Math.min(hi, v));
  if (fallback !== undefined) return fallback;
  throw new SaveError('number');
};
const str = (v: unknown, max: number, fallback = ''): string => (typeof v === 'string' ? v.slice(0, max) : fallback);
const color = (v: unknown, fallback: string): string => (typeof v === 'string' && /^#[0-9a-f]{3,8}$/i.test(v) ? v : fallback);
const int = (v: unknown, lo: number, hi: number, fallback: number): number => Math.round(num(v, lo, hi, fallback));
const isInv = (v: unknown): v is InvKey => INV_KEYS.includes(v as InvKey);
const round3 = (v: number): number => Math.round(v * 1000) / 1000;

export function serialize(s: GameState): Record<string, unknown> {
  const year = s.mode === 'year';
  return {
    v: SAVE_VERSION, cols: s.cols, rows: s.rows, seed: s.seed, town: s.town, mapType: s.mapType, size: s.size,
    start: s.start, ter: toB64(s.ter), road: toB64(s.road), conn: toB64(s.conn), kind: toB64(s.kind),
    lightA: toB64(s.lightA), lightB: toB64(s.lightB),
    rail: toB64(s.rail), rconn: toB64(s.rconn), rmain: toB64(s.rmain), stop: toB64(s.stop), portals: s.portals, lines: s.lines,
    b: s.b.map((b) => ({
      x: b.x, y: b.y, t: b.t, c: b.c, n: b.n, door: b.door, stock: b.stock, visits: b.visits, deliveries: b.deliveries, log: b.log,
      lvl: b.lvl, pop: b.pop, cars: b.cars, hap: Math.round(b.hap), jobs: b.jobs, grow: b.grow,
      ...(year ? { q: b.q, pins: b.pins, acc: round3(b.acc), pat: round3(b.pat), slots: b.slots, born: b.born, calm: b.calm, rests: b.rests } : {}),
    })),
    money: s.money, earned: s.earned, trips: s.trips, level: s.level, mood: s.mood, time: s.time, mode: s.mode, sandbox: s.sandbox,
    yr: s.yr,
    hT: s.hT, stats: s.stats, achievements: s.achievements, tutorial: s.tutorial, freeRoads: s.freeRoads,
    mission: s.mission, quests: s.quests, questN: s.questN, events: s.events,
  };
}

function readStats(o: unknown): Stats {
  const e = emptyStats();
  if (!o || typeof o !== 'object') return e;
  const r = o as Record<string, unknown>;
  for (const k of [
    'deliveries', 'trees', 'bridges', 'lightTweaks', 'roundabouts', 'mainRoads', 'nightTrips', 'ghosts',
    'parks', 'busRides', 'trainRides', 'walks', 'visitors', 'commutes', 'tunnels', 'stations', 'quests',
  ] as const) {
    e[k] = num(r[k], 0, 1e9, 0);
  }
  if (Array.isArray(r.days)) {
    e.days = r.days.slice(-30).filter((d) => d && typeof d === 'object').map((d) => {
      const x = d as Record<string, unknown>;
      const day = { day: num(x.day, 0, 1e6, 0), trips: num(x.trips, 0, 1e6, 0), time: num(x.time, 0, 1e9, 0), deliveries: num(x.deliveries, 0, 1e6, 0), mood: num(x.mood, 0, 100, 50) };
      return x.modes ? { ...day, modes: readModes(x.modes), visitors: num(x.visitors, 0, 1e6, 0) } : day;
    });
  }
  // today's running totals (optional; older saves have none)
  if (r.today && typeof r.today === 'object') {
    const x = r.today as Record<string, unknown>;
    e.today = {
      day: num(x.day, 0, 1e7, 0) | 0, trips: num(x.trips, 0, 1e6, 0) | 0, time: num(x.time, 0, 1e9, 0), deliveries: num(x.deliveries, 0, 1e6, 0) | 0,
      modes: readModes(x.modes), visitors: num(x.visitors, 0, 1e6, 0) | 0,
    };
  }
  return e;
}

function readModes(o: unknown): ModeCount {
  const m = emptyModes();
  if (!o || typeof o !== 'object') return m;
  const r = o as Record<string, unknown>;
  for (const k of MODES) m[k] = num(r[k], 0, 1e6, 0) | 0;
  return m;
}

function sizeFor(cols: number, rows: number): MapSize {
  const big = Math.max(cols, rows);
  return big <= MAP_SIZES.S[0] + 4 ? 'S' : big <= MAP_SIZES.M[0] ? 'M' : 'L';
}

/** Validates any supported save version and returns a fresh game state. Throws SaveError. */
export function deserialize(raw: unknown): GameState {
  if (!raw || typeof raw !== 'object') throw new SaveError('not an object');
  const o = raw as Record<string, unknown>;
  const cols = num(o.cols, 4, 80), rows = num(o.rows, 4, 80);
  if (!Number.isInteger(cols) || !Number.isInteger(rows)) throw new SaveError('grid');
  // never bigger than the largest map the game makes (either orientation)
  if (Math.max(cols, rows) > MAP_SIZES.L[0] || Math.min(cols, rows) > MAP_SIZES.L[1]) throw new SaveError('grid size');
  const N = cols * rows;
  const legacy = o.v === 1;
  /** Version 2: 1.x saves without railways, transit and households. */
  const v2 = o.v === 2;
  if (!legacy && !v2 && o.v !== 3 && o.v !== SAVE_VERSION) throw new SaveError('version');
  // version 4 names the mode; older saves only know sandbox or not
  const mode: GameMode = o.v === SAVE_VERSION && GAME_MODES.includes(o.mode as GameMode) ? (o.mode as GameMode) : o.sandbox === true ? 'sandbox' : 'cozy';
  const year = mode === 'year';
  if (year && (!o.yr || typeof o.yr !== 'object')) throw new SaveError('year');

  const arr = (k: string): Uint8Array => {
    if (legacy) {
      const a = o[k];
      if (!Array.isArray(a) || a.length !== N) throw new SaveError(k);
      return Uint8Array.from(a.map((x) => num(x, 0, 255)));
    }
    return fromB64(o[k], N);
  };
  const ter = arr('ter'), road = arr('road'), conn = arr('conn'), kind = arr('kind');
  let lightA: Uint8Array, lightB: Uint8Array;
  if (legacy) {
    const presets = [[6, 6], [9, 4], [4, 9]];
    const split = Array.isArray(o.split) && o.split.length === N ? o.split : [];
    lightA = new Uint8Array(N);
    lightB = new Uint8Array(N);
    for (let i = 0; i < N; i++) {
      if (kind[i] === 2) {
        const p = presets[num(split[i], 0, 2, 0) | 0] ?? presets[0];
        lightA[i] = p[0];
        lightB[i] = p[1];
      }
    }
  } else {
    lightA = arr('lightA');
    lightB = arr('lightB');
  }
  const modern = !legacy && !v2;
  const rail = modern ? arr('rail') : new Uint8Array(N), rconn = modern ? arr('rconn') : new Uint8Array(N);
  const rmain = modern ? arr('rmain') : new Uint8Array(N), stop = modern ? arr('stop') : new Uint8Array(N);
  const onEdge = (i: number, d: number) => {
    const x = i % cols, y = (i / cols) | 0;
    return (d === 0 && y === 0) || (d === 1 && x === cols - 1) || (d === 2 && y === rows - 1) || (d === 3 && x === 0);
  };
  // the regional railway leaves the map at its portals: border tiles with a track off the map
  const portals = (Array.isArray(o.portals) ? o.portals.slice(0, 2) : [])
    .filter((i): i is number => Number.isInteger(i) && i >= 0 && i < N && rail[i] > 0 && [0, 1, 2, 3].some((d) => onEdge(i, d) && (rconn[i] >> d) & 1));
  for (let i = 0; i < N; i++) {
    if (ter[i] > 4) ter[i] = 0;
    if (road[i] > 2) road[i] = 1;
    conn[i] &= 15;
    if (!road[i]) { conn[i] = 0; kind[i] = 0; }
    if (kind[i] > 3) kind[i] = 0;
    if (rail[i] > 1) rail[i] = 1;
    rconn[i] &= 15;
    if (!rail[i]) { rconn[i] = 0; rmain[i] = 0; }
    if (rmain[i] > 1) rmain[i] = 1;
    if (kind[i] === KIND.UNDER && !rail[i]) kind[i] = 0;
    if (stop[i] > 2 || (stop[i] === STOP.BUS && !road[i]) || (stop[i] === STOP.STATION && (!rail[i] || road[i]))) stop[i] = 0;
    if (ter[i] === TER.PARK && (road[i] || rail[i])) ter[i] = TER.GRASS;
    if (kind[i] === 2) {
      lightA[i] = num(lightA[i], LIGHT_MIN, LIGHT_MAX, LIGHT_DEFAULT);
      lightB[i] = num(lightB[i], LIGHT_MIN, LIGHT_MAX, LIGHT_DEFAULT);
    }
  }
  // connections must be symmetric and stay on the map (tracks may leave it at a portal)
  for (let i = 0; i < N; i++) {
    const x = i % cols, y = (i / cols) | 0;
    for (let d = 0; d < 4; d++) {
      const nx = x + [0, 1, 0, -1][d], ny = y + [-1, 0, 1, 0][d];
      const j = ny * cols + nx, off = nx < 0 || ny < 0 || nx >= cols || ny >= rows;
      if ((conn[i] >> d) & 1 && (off || !road[j] || !((conn[j] >> ((d + 2) & 3)) & 1))) conn[i] &= ~(1 << d);
      if ((rconn[i] >> d) & 1 && (off ? !portals.includes(i) : !rail[j] || !((rconn[j] >> ((d + 2) & 3)) & 1))) rconn[i] &= ~(1 << d);
    }
  }

  // a level never runs ahead of the hearts, and the hearts never ahead of the level:
  // otherwise the first trip would trigger thousands of level-ups at once (in the Dorfjahr
  // the calendar brings the levels and the hearts are the score)
  const level = num(o.level, 1, MAX_LEVEL, 1) | 0;
  const tripsIn = num(o.trips, 0, 1e9, 0) | 0;
  const trips = level >= MAX_LEVEL || year ? tripsIn : Math.min(tripsIn, tripsForLevel(level + 1) - 1);

  if (!Array.isArray(o.b)) throw new SaveError('buildings');
  const seen = new Set<number>();
  const b: Building[] = [];
  // the game itself never makes more: one entrance, MAX_HOUSES homes, about one shop or workplace per level
  const cap = { house: MAX_HOUSES.L, gate: 1, shop: level + (year ? 4 : 2) };
  let nHouse = 0, nGate = 0, nShop = 0;
  for (const q of o.b) {
    if (!q || typeof q !== 'object') continue;
    const r = q as Record<string, unknown>;
    const x = num(r.x, 0, cols - 1), y = num(r.y, 0, rows - 1);
    const t = r.t as BuildingType;
    if (!BUILDING_TYPES.includes(t) || !Number.isInteger(x) || !Number.isInteger(y)) continue;
    const i = y * cols + x;
    if (seen.has(i)) continue;
    if (t === 'house' ? nHouse >= cap.house : t === 'gate' ? nGate >= cap.gate : nShop >= cap.shop) continue;
    if (t === 'house') nHouse++; else if (t === 'gate') nGate++; else nShop++;
    seen.add(i);
    road[i] = 0;
    conn[i] = 0;
    // buildings never stand on tracks (a damaged save): the building wins, unless it is the railway's own
    if (rmain[i]) continue;
    rail[i] = 0;
    rconn[i] = 0;
    stop[i] = 0;
    const fallback = t === 'house' ? '#d9503f' : t === 'gate' ? '#2f6fb5' : t === 'work' ? WORK.color : SERVICES[t].color;
    const c = color(r.c, fallback);
    const nb = makeBuilding(b.length, x, y, t, o.v !== SAVE_VERSION && t === 'post' && c.toLowerCase() === OLD_POST ? SERVICES.post.color : c, str(r.n, 24));
    nb.door = num(r.door, -1, 3, -1) | 0;
    nb.lvl = num(r.lvl, 0, 2, 0) | 0;
    nb.stock = legacy ? (sellsGoods(t) ? STOCK_START : 0) : num(r.stock, 0, STOCK_MAX + 16, 0);
    if (t === 'house') {
      // households of older saves are made up again when the game loads (pop 0)
      nb.pop = num(r.pop, 0, 12, 0) | 0;
      nb.cars = num(r.cars, 0, 3, 0) | 0;
      nb.hap = num(r.hap, 0, 100, 70);
      nb.grow = num(r.grow, 0, 100, 0) | 0;
      nb.jobs = Array.isArray(r.jobs) ? r.jobs.slice(0, 4).map((j) => (Number.isInteger(j) ? Math.max(-2, Math.min(9999, j as number)) : -1)) : [];
    }
    if (year) {
      nb.q = int(r.q, -1, 5, -1);
      nb.pins = int(r.pins, 0, 20, 0);
      nb.acc = num(r.acc, 0, 1, 0);
      nb.pat = num(r.pat, 0, 1, 0);
      nb.slots = int(r.slots, 0, 8, 0);
      nb.born = num(r.born, 0, 1e9, 0);
      nb.calm = num(r.calm, 0, 1e9, 0);
      nb.rests = int(r.rests, 0, 1e6, 0);
    }
    nb.visits = num(r.visits, 0, 1e9, 0);
    nb.deliveries = num(r.deliveries, 0, 1e9, 0);
    if (Array.isArray(r.log)) {
      nb.log = r.log.slice(0, 6).filter((l) => l && typeof l === 'object').map((l) => {
        const z = l as Record<string, unknown>;
        const log = { to: (BUILDING_TYPES.includes(z.to as BuildingType) ? z.to : 'bakery') as BuildingType, secs: num(z.secs, 0, 1e5, 0), day: num(z.day, 0, 1e6, 0) };
        return MODES.includes(z.m as Mode) ? { ...log, m: z.m as Mode } : log;
      });
    }
    b.push(nb);
  }
  // removing roads and tracks under buildings may leave half connections
  for (let i = 0; i < N; i++) {
    const x = i % cols, y = (i / cols) | 0;
    for (let d = 0; d < 4; d++) {
      const nx = x + [0, 1, 0, -1][d], ny = y + [-1, 0, 1, 0][d];
      if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
      if ((conn[i] >> d) & 1 && !road[ny * cols + nx]) conn[i] &= ~(1 << d);
      if ((rconn[i] >> d) & 1 && !rail[ny * cols + nx]) rconn[i] &= ~(1 << d);
    }
  }
  // a job at a building that is no workplace (any more) is no job
  for (const h of b) h.jobs = h.jobs.map((j) => (j >= 0 && b[j]?.t !== 'work' ? -1 : j));
  // undo can leave a line of the Dorfjahr without vehicles when the Werkhof has too few
  const lines = readLines(o.lines, N, stop, year ? 0 : 1);

  const startRaw = Array.isArray(o.start) ? o.start : [0, 0];
  const achievements: Record<string, number> = {};
  if (o.achievements && typeof o.achievements === 'object') {
    for (const [k, v] of Object.entries(o.achievements as Record<string, unknown>).slice(0, 64)) achievements[k.slice(0, 32)] = num(v, 1, 1e6, 1);
  }
  // starter street tiles that give no refund (optional; older saves have none)
  const freeRoads = Array.isArray(o.freeRoads)
    ? [...new Set(o.freeRoads.slice(0, 16))].filter((i): i is number => Number.isInteger(i) && i >= 0 && i < N && road[i] > 0 && ter[i] !== TER.WATER)
    : [];
  return {
    v: SAVE_VERSION, cols, rows, seed: num(o.seed, 1, 2147483646, 1), town: str(o.town, 28, 'Mattenwil') || 'Mattenwil',
    mapType: MAP_TYPES.includes(o.mapType as MapType) ? (o.mapType as MapType) : 'river',
    size: legacy ? sizeFor(cols, rows) : (['S', 'M', 'L'].includes(o.size as string) ? (o.size as MapSize) : sizeFor(cols, rows)),
    start: [num(startRaw[0], 0, cols - 1, 0) | 0, num(startRaw[1], 0, rows - 1, 0) | 0],
    ter, road, conn, kind, lightA, lightB, b,
    money: num(o.money, -1e9, 1e9, 0), earned: num(o.earned, 0, 1e9, 0), trips,
    level, mood: num(o.mood, 0, 100, 70), time: num(o.time, 0, 1e9, 0),
    mode, sandbox: mode === 'sandbox', yr: year ? readYear(o.yr as Record<string, unknown>, cols, rows) : null,
    hT: num(o.hT, 0, 100, 10), stats: readStats(o.stats), achievements,
    tutorial: legacy ? -1 : num(o.tutorial, -1, 50, -1) | 0, freeRoads,
    rail, rconn, rmain, stop, portals, lines,
    mission: readMission(o.mission), quests: readQuests(o.quests, b.length), questN: num(o.questN, 0, 1e6, 0) | 0,
    events: readEvents(o.events, N, b.length),
  };
}

/** Year state of a save, every value checked and clamped to what the game can make. */
function readYear(r: Record<string, unknown>, cols: number, rows: number): YearState {
  const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : null);
  const tileX = (v: unknown) => Number.isInteger(v) && (v as number) >= 0 && (v as number) < cols;
  const tileY = (v: unknown) => Number.isInteger(v) && (v as number) >= 0 && (v as number) < rows;
  const invIn = obj(r.inv) ?? {};
  const inv = emptyInv();
  for (const k of INV_KEYS) inv[k] = int(invIn[k], 0, 9999, 0);

  const quarters: Quarter[] = [];
  for (const q of Array.isArray(r.quarters) ? r.quarters : []) {
    const x = obj(q);
    if (!x || quarters.length >= 6 || !Number.isInteger(x.k) || (x.k as number) < 0 || (x.k as number) > 5) continue;
    if (quarters.some((z) => z.k === x.k) || !tileX(x.ax) || !tileY(x.ay)) continue;
    quarters.push({ k: x.k as number, ax: x.ax as number, ay: x.ay as number, born: int(x.born, 1, MAX_LEVEL, 1) });
  }

  let bounds: YearState['bounds'] = [0, 0, cols - 1, rows - 1];
  if (Array.isArray(r.bounds) && r.bounds.length === 4 && r.bounds.every((v) => typeof v === 'number' && Number.isFinite(v))) {
    const [x0, y0, x1, y1] = r.bounds.map((v, k) => int(v, 0, (k % 2 ? rows : cols) - 1, 0));
    if (x0 <= x1 && y0 <= y1) bounds = [x0, y0, x1, y1];
  }

  const item = (v: unknown): VoteItem | null => {
    const x = obj(v);
    if (!x || !isInv(x.item) || typeof x.n !== 'number' || !Number.isFinite(x.n)) return null;
    const out: VoteItem = { item: x.item, n: int(x.n, 1, 99, 1) };
    const plus = obj(x.plus);
    if (plus) out.plus = Object.fromEntries(Object.entries(plus).filter(([k]) => isInv(k)).map(([k, n]) => [k, int(n, 0, 9999, 0)])) as Partial<Inv>;
    return out;
  };
  const v = obj(r.vote), a = item(v?.a), b = item(v?.b);
  const vote: VoteState | null = v && a && b
    ? { day: int(v.day, 1, 1e6, 1), a, b, base: int(v.base, 0, 9999, 0), at: num(v.at, 0, 1e9, 0) }
    : null;

  const st = obj(r.stake);
  const stake = st && tileX(st.x) && tileY(st.y) && SERVICE_TYPES.includes(st.t as ServiceType) && Number.isInteger(st.q) && (st.q as number) >= 0 && (st.q as number) <= 5
    ? { x: st.x as number, y: st.y as number, t: st.t as ServiceType, q: st.q as number, at: num(st.at, 0, 1e9, 0) }
    : null;

  return {
    hard: r.hard === true, inv, quarters, bounds, vote, votes: int(r.votes, 0, 1e6, 0),
    offered: Array.isArray(r.offered) ? r.offered.filter(isInv) : [],
    needCross: r.needCross === 'bridge' || r.needCross === 'tunnel' ? r.needCross : '',
    stake, rests: int(r.rests, 0, 1e6, 0), lost: int(r.lost, 0, 1e6, 0),
    ended: r.ended === true, early: r.early === true, cont: r.cont === true,
    chron: (Array.isArray(r.chron) ? r.chron.slice(0, 500) : []).map(obj).filter((x) => !!x).map(readChronDay),
    today: readChronDay(obj(r.today) ?? {}),
    hT: num(r.hT, 0, 60, 0),
  };
}

/** A chronicle day with sane numbers. */
function readChronDay(x: Record<string, unknown>): ChronDay {
  const ids = (v: unknown) => (Array.isArray(v) ? v.slice(0, 64).filter((i): i is number => Number.isInteger(i) && i >= 0 && i < 1e6) : []);
  return {
    ...emptyChronDay(int(x.day, 1, 1e6, 1)),
    hearts: int(x.hearts, 0, 1e6, 0), rests: int(x.rests, 0, 1e6, 0), restAt: ids(x.restAt), dest: ids(x.dest),
    q: int(x.q, -1, 5, -1), pick: isInv(x.pick) ? x.pick : '', jam: num(x.jam, 0, 1e6, 0),
  };
}

function readLines(o: unknown, N: number, stop: Uint8Array, minN: number): Line[] {
  if (!Array.isArray(o)) return [];
  const out: Line[] = [], ids = new Set<number>();
  for (const q of o.slice(0, 32)) {
    if (!q || typeof q !== 'object') continue;
    const r = q as Record<string, unknown>;
    const id = num(r.id, 1, 1e6, 0) | 0, mode = r.mode === 'rail' ? 'rail' : r.mode === 'bus' ? 'bus' : null;
    if (!id || !mode || ids.has(id) || !Array.isArray(r.stops)) continue;
    const kind = mode === 'bus' ? STOP.BUS : STOP.STATION;
    const stops = r.stops.slice(0, 40).filter((i): i is number => Number.isInteger(i) && (i as number) >= 0 && (i as number) < N && stop[i as number] === kind);
    if (new Set(stops).size < 2) continue;
    ids.add(id);
    out.push({
      id, mode, stops, loop: r.loop === true && stops.length >= 3, n: num(r.n, minN, mode === 'bus' ? BUS.max : TRAIN.max, 1) | 0,
      color: color(r.color, LINE_COLORS[(id - 1) % LINE_COLORS.length]),
    });
  }
  return out;
}

function readMission(o: unknown): MissionState | null {
  if (!o || typeof o !== 'object') return null;
  const r = o as Record<string, unknown>;
  if (typeof r.id !== 'string') return null;
  const base: Record<string, number> = {};
  if (r.base && typeof r.base === 'object') {
    for (const [k, v] of Object.entries(r.base as Record<string, unknown>).slice(0, 16)) base[k.slice(0, 16)] = num(v, 0, 1e9, 0);
  }
  return {
    id: r.id.slice(0, 24), day0: num(r.day0, 0, 1e6, 1) | 0, done: r.done === true, failed: r.failed === true,
    stars: num(r.stars, 0, 3, 0) | 0, spent: num(r.spent, 0, 1e9, 0), base, t0: num(r.t0, 0, 1e9, 0),
  };
}

function readQuests(o: unknown, nb: number): Quest[] {
  if (!Array.isArray(o)) return [];
  return o.slice(0, 4).filter((q) => q && typeof q === 'object' && QUEST_KINDS.includes((q as Quest).k)).map((q) => {
    const r = q as unknown as Record<string, unknown>;
    return {
      id: num(r.id, 0, 1e6, 0) | 0, k: r.k as QuestKind, target: num(r.target, 1, 1e6, 1), prog: num(r.prog, 0, 1e6, 0),
      reward: num(r.reward, 0, 1000, 0) | 0, until: num(r.until, 0, 1e6, 0) | 0, b: num(r.b, -1, nb - 1, -1) | 0, base: num(r.base, 0, 1e9, 0),
    };
  });
}

function readEvents(o: unknown, N: number, nb: number): GameEventState[] {
  if (!Array.isArray(o)) return [];
  return o.slice(0, 3).filter((e) => e && typeof e === 'object' && EVENT_KINDS.includes((e as GameEventState).k)).map((e) => {
    const r = e as unknown as Record<string, unknown>, k = r.k as EventKind;
    return { k, until: num(r.until, 0, 1e9, 0), at: num(r.at, -1, (k === 'festival' ? nb : N) - 1, -1) | 0 };
  });
}

export function exportString(s: GameState): string {
  const json = JSON.stringify(serialize(s));
  const bytes = new TextEncoder().encode(json);
  return EXPORT_PREFIX + toB64(bytes);
}

export function importString(text: string): GameState {
  const t = text.trim();
  let json: string;
  if (t.startsWith(EXPORT_PREFIX)) {
    const bin = atob(t.slice(EXPORT_PREFIX.length).replace(/\s+/g, ''));
    const u = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    json = new TextDecoder().decode(u);
  } else json = t;
  let raw: unknown;
  try { raw = JSON.parse(json); } catch { throw new SaveError('json'); }
  return deserialize(raw);
}
