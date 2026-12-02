import {
  LIGHT_DEFAULT, LIGHT_MAX, LIGHT_MIN, MAP_SIZES, MAX_HOUSES, SERVICES, SERVICE_TYPES, STOCK_MAX, STOCK_START, TER, tripsForLevel,
  type BuildingType, type MapSize, type MapType,
} from './constants';
import { MAX_LEVEL, SAVE_VERSION, emptyStats, makeBuilding } from './game';
import type { GameState, Stats } from './types';

export const SAVE_KEY = 'kreiselglueck:save:v2';
export const LEGACY_KEY = 'kreiselglueck-v1';
export const BACKUP_KEY = 'kreiselglueck:save:backup';
const EXPORT_PREFIX = 'KG2.';

const BUILDING_TYPES: BuildingType[] = ['house', 'gate', ...SERVICE_TYPES];
const MAP_TYPES: MapType[] = ['river', 'lake', 'alps'];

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

export function serialize(s: GameState): Record<string, unknown> {
  return {
    v: SAVE_VERSION, cols: s.cols, rows: s.rows, seed: s.seed, town: s.town, mapType: s.mapType, size: s.size,
    start: s.start, ter: toB64(s.ter), road: toB64(s.road), conn: toB64(s.conn), kind: toB64(s.kind),
    lightA: toB64(s.lightA), lightB: toB64(s.lightB),
    b: s.b.map((b) => ({ x: b.x, y: b.y, t: b.t, c: b.c, n: b.n, door: b.door, stock: b.stock, visits: b.visits, deliveries: b.deliveries, log: b.log })),
    money: s.money, earned: s.earned, trips: s.trips, level: s.level, mood: s.mood, time: s.time, sandbox: s.sandbox,
    hT: s.hT, stats: s.stats, achievements: s.achievements, tutorial: s.tutorial, freeRoads: s.freeRoads,
  };
}

function readStats(o: unknown): Stats {
  const e = emptyStats();
  if (!o || typeof o !== 'object') return e;
  const r = o as Record<string, unknown>;
  for (const k of ['deliveries', 'trees', 'bridges', 'lightTweaks', 'roundabouts', 'mainRoads', 'nightTrips', 'ghosts'] as const) {
    e[k] = num(r[k], 0, 1e9, 0);
  }
  if (Array.isArray(r.days)) {
    e.days = r.days.slice(-30).filter((d) => d && typeof d === 'object').map((d) => {
      const x = d as Record<string, unknown>;
      return { day: num(x.day, 0, 1e6, 0), trips: num(x.trips, 0, 1e6, 0), time: num(x.time, 0, 1e9, 0), deliveries: num(x.deliveries, 0, 1e6, 0), mood: num(x.mood, 0, 100, 50) };
    });
  }
  // today's running totals (optional; older saves have none)
  if (r.today && typeof r.today === 'object') {
    const x = r.today as Record<string, unknown>;
    e.today = { day: num(x.day, 0, 1e7, 0) | 0, trips: num(x.trips, 0, 1e6, 0) | 0, time: num(x.time, 0, 1e9, 0), deliveries: num(x.deliveries, 0, 1e6, 0) | 0 };
  }
  return e;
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
  if (!legacy && o.v !== SAVE_VERSION) throw new SaveError('version');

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
  for (let i = 0; i < N; i++) {
    if (ter[i] > 3) ter[i] = 0;
    if (road[i] > 2) road[i] = 1;
    conn[i] &= 15;
    if (!road[i]) { conn[i] = 0; kind[i] = 0; }
    if (kind[i] > 2) kind[i] = 0;
    if (kind[i] === 2) {
      lightA[i] = num(lightA[i], LIGHT_MIN, LIGHT_MAX, LIGHT_DEFAULT);
      lightB[i] = num(lightB[i], LIGHT_MIN, LIGHT_MAX, LIGHT_DEFAULT);
    }
  }
  // connections must be symmetric and stay on the map
  for (let i = 0; i < N; i++) {
    const x = i % cols, y = (i / cols) | 0;
    for (let d = 0; d < 4; d++) {
      if (!((conn[i] >> d) & 1)) continue;
      const nx = x + [0, 1, 0, -1][d], ny = y + [-1, 0, 1, 0][d];
      const j = ny * cols + nx;
      if (nx < 0 || ny < 0 || nx >= cols || ny >= rows || !road[j] || !((conn[j] >> ((d + 2) & 3)) & 1)) conn[i] &= ~(1 << d);
    }
  }

  // a level never runs ahead of the hearts, and the hearts never ahead of the level:
  // otherwise the first trip would trigger thousands of level-ups at once
  const level = num(o.level, 1, MAX_LEVEL, 1) | 0;
  const tripsIn = num(o.trips, 0, 1e9, 0) | 0;
  const trips = level >= MAX_LEVEL ? tripsIn : Math.min(tripsIn, tripsForLevel(level + 1) - 1);

  if (!Array.isArray(o.b)) throw new SaveError('buildings');
  const seen = new Set<number>();
  const b = [];
  // the game itself never makes more: one entrance, MAX_HOUSES homes, about one shop per level
  const cap = { house: MAX_HOUSES.L, gate: 1, shop: level + 3 };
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
    const fallback = t === 'house' ? '#d9503f' : t === 'gate' ? '#2f6fb5' : SERVICES[t].color;
    const nb = makeBuilding(b.length, x, y, t, color(r.c, fallback), str(r.n, 24));
    nb.door = num(r.door, -1, 3, -1) | 0;
    nb.stock = legacy ? (t === 'house' || t === 'gate' ? 0 : STOCK_START) : num(r.stock, 0, STOCK_MAX, 0);
    nb.visits = num(r.visits, 0, 1e9, 0);
    nb.deliveries = num(r.deliveries, 0, 1e9, 0);
    if (Array.isArray(r.log)) {
      nb.log = r.log.slice(0, 6).filter((l) => l && typeof l === 'object').map((l) => {
        const z = l as Record<string, unknown>;
        return { to: (BUILDING_TYPES.includes(z.to as BuildingType) ? z.to : 'bakery') as BuildingType, secs: num(z.secs, 0, 1e5, 0), day: num(z.day, 0, 1e6, 0) };
      });
    }
    b.push(nb);
  }
  // removing roads under buildings may leave half connections
  for (let i = 0; i < N; i++) {
    const x = i % cols, y = (i / cols) | 0;
    for (let d = 0; d < 4; d++) {
      if (!((conn[i] >> d) & 1)) continue;
      const nx = x + [0, 1, 0, -1][d], ny = y + [-1, 0, 1, 0][d];
      if (!road[ny * cols + nx]) conn[i] &= ~(1 << d);
    }
  }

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
    sandbox: o.sandbox === true, hT: num(o.hT, 0, 100, 10), stats: readStats(o.stats), achievements,
    tutorial: legacy ? -1 : num(o.tutorial, -1, 50, -1) | 0, freeRoads,
  };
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
