import type { Inv, InvKey } from './types';

/** World units per tile. All geometry is expressed in these units. */
export const T = 32;
export const DX = [0, 1, 0, -1] as const;
export const DY = [-1, 0, 1, 0] as const;
export const TAU = Math.PI * 2;
export const OPP = (d: number): number => (d + 2) & 3;

/** Lateral offset of a lane from the road centre (right-hand traffic). Rail tracks use the same offset. */
export const LANE = T * 0.17;
/** Drawn asphalt width. */
export const RW = T * 0.58;
/** Base vehicle speed in world units per second. */
export const VMAX = 40;
/** Real seconds per in-game day at 1× speed. */
export const DAY = 160;
/** Sim seconds per in-game hour. */
export const HOUR = DAY / 24;
/** Fixed simulation step. */
export const SIM_DT = 1 / 30;
/** Days per season. */
export const SEASON_DAYS = 3;

export const TER = { GRASS: 0, WATER: 1, TREE: 2, ROCK: 3, PARK: 4 } as const;
export const ROAD = { NONE: 0, LOCAL: 1, MAIN: 2 } as const;
/** Junction control of a road tile. UNDER: a road bridge over a railway (no barriers). */
export const KIND = { PLAIN: 0, ROUNDABOUT: 1, LIGHT: 2, UNDER: 3 } as const;
/** Transit stops: bus stops sit on straight streets, stations on straight tracks. */
export const STOP = { NONE: 0, BUS: 1, STATION: 2 } as const;

export type ServiceType = 'bakery' | 'cafe' | 'farm' | 'post' | 'badi' | 'lib' | 'school' | 'doctor' | 'market';
/** work: a workplace (commuters). gate: the town entrance by road. */
export type BuildingType = 'house' | 'gate' | 'work' | ServiceType;
export type MapType = 'river' | 'lake' | 'alps';
export type MapSize = 'S' | 'M' | 'L';
export type Tool = 'road' | 'main' | 'kreisel' | 'ampel' | 'tree' | 'erase' | 'park' | 'stop' | 'line' | 'rail' | 'station';
/** Where a trip goes: a service, or work. */
export type Purpose = ServiceType | 'work';
/** How a trip is made. */
export type Mode = 'car' | 'walk' | 'bus' | 'train';

export const SERVICE_TYPES: ServiceType[] = ['bakery', 'cafe', 'farm', 'post', 'badi', 'lib', 'school', 'doctor', 'market'];

export interface ServiceDef {
  color: string;
  /** [fromHour, toHour, weight] demand windows. */
  hours: [number, number, number][];
  /** Opening hours [from, to). */
  open: [number, number];
  /** Customers served at once; more have to wait. */
  cap: number;
  /** Stay in sim seconds [min, max]. */
  stay: [number, number];
  /** Sells goods (needs deliveries). */
  goods: boolean;
  /** Draws visitors from outside the village. */
  tourist?: boolean;
}

export const SERVICES: Record<ServiceType, ServiceDef> = {
  bakery: { color: '#e0893a', hours: [[6, 10, 3], [16, 18, 1.5]], open: [6, 19], cap: 3, stay: [1.8, 3.6], goods: true },
  cafe: { color: '#a0634a', hours: [[9, 11, 2], [14, 20, 3]], open: [8, 22], cap: 5, stay: [3.5, 7], goods: true, tourist: true },
  farm: { color: '#5c9a45', hours: [[9, 12, 2.5], [16, 19, 2]], open: [8, 19], cap: 3, stay: [2, 4], goods: true, tourist: true },
  post: { color: '#c46a8a', hours: [[8, 12, 2], [13, 17, 2]], open: [8, 18], cap: 3, stay: [1.8, 3.4], goods: true },
  badi: { color: '#2f8fd8', hours: [[11, 19, 3]], open: [9, 20], cap: 10, stay: [7, 13], goods: true, tourist: true },
  lib: { color: '#8459a8', hours: [[13, 21, 2.5]], open: [10, 21], cap: 6, stay: [4, 8], goods: true },
  school: { color: '#d9534f', hours: [[7, 8.3, 4], [11.5, 13, 1.5], [15.5, 17, 2]], open: [7, 17], cap: 6, stay: [1.2, 2], goods: false },
  doctor: { color: '#3fae9a', hours: [[8, 12, 1.6], [14, 18, 1.4]], open: [8, 18], cap: 2, stay: [4, 7], goods: false },
  market: { color: '#e5605a', hours: [[8, 12, 2.5], [16, 20, 3.5]], open: [7, 20], cap: 8, stay: [2.5, 5], goods: true },
};

/** Workplaces: jobs and parking spaces by building level. */
export const WORK = { color: '#7a8796', jobs: [6, 10, 14], parking: [5, 8, 12], start: [6.4, 8.6], end: [16, 18.4], latest: 10.5 } as const;
/** Shops: extra customers and goods per building level. */
export const SHOP_LEVEL = { cap: [0, 2, 4], stock: [0, 8, 16] } as const;
/** Price of the next building level (shops and workplaces). */
export const UPGRADE_COST = [0, 150, 300] as const;
/** Seconds a customer waits in the queue before giving up. */
export const PATIENCE = 22;

export const HOUSE_COLORS = ['#d9503f', '#e6a23c', '#4f86d1', '#7b5ea7', '#38998a', '#cf6a86', '#8d6b4f', '#5d7f3a'];

export const FAMILY_NAMES = [
  'Meier', 'Müller', 'Keller', 'Huber', 'Brunner', 'Frei', 'Graf', 'Baumann', 'Steiner', 'Gerber',
  'Moser', 'Fischer', 'Weber', 'Schmid', 'Bühler', 'Zürcher', 'Bachmann', 'Wyss', 'Roth', 'Suter',
  'Ammann', 'Kälin', 'Lüthi', 'Imhof', 'Gasser', 'Kunz', 'Odermatt', 'Arnold', 'Hofer', 'Iseli',
  'Bosshard', 'Egli', 'Marti', 'Vogel', 'Zbinden', 'Aebi', 'Rüegg', 'Signer', 'Tanner', 'Wenger',
];

export const TOWN_NAMES = [
  'Mattenwil', 'Chäsbach', 'Rüeblikon', 'Sunnebüel', 'Wolkenried', 'Bluemetal', 'Seewinkel',
  'Hasliacher', 'Tannenegg', 'Mostdorf', 'Brunnmatt', 'Hüttwil', 'Gugelberg', 'Linderau',
];

/** What a level brings: a service, a workplace, or both. */
export interface LevelDef { need: number; add?: ServiceType; work?: boolean }
/** Index = level reached. Level 1 is the start. */
export const LEVELS: (LevelDef | null)[] = [
  null,
  { need: 0 },
  { need: 12, add: 'cafe' },
  { need: 32, add: 'farm', work: true },
  { need: 60, add: 'post' },
  { need: 100, add: 'badi' },
  { need: 150, add: 'lib' },
  { need: 210, add: 'school' },
  { need: 280, work: true },
  { need: 360, add: 'doctor' },
  { need: 450, add: 'market' },
];
export const LAST_DEF_LEVEL = LEVELS.length - 1;
export const tripsForLevel = (l: number): number => {
  const def = LEVELS[l];
  return def ? def.need : LEVELS[LAST_DEF_LEVEL]!.need + (l - LAST_DEF_LEVEL) * 100;
};

/** Level at which a tool (or bridges and tunnels) becomes available in cozy mode. */
export const UNLOCK: Record<Tool | 'bridge' | 'tunnel', number> = {
  road: 1, tree: 1, erase: 1, kreisel: 2, park: 2, main: 3, bridge: 3, ampel: 4, stop: 4, line: 4, tunnel: 5, rail: 6, station: 6,
};

export const COST = {
  road: 10, main: 25, tree: 5, kreisel: 80, ampel: 60, bridge: 40, clearTree: 2,
  park: 30, tunnel: 120, stop: 25, bus: 120, rail: 20, railBridge: 60, railTunnel: 150, station: 150, train: 300, under: 150,
};
/** Daily running costs per vehicle, and fares. */
export const UPKEEP = { bus: 12, train: 30 };
export const FARE = { bus: 2, train: 3, visitor: 6 };

export const VEHICLES = {
  car: { len: 10, speed: 1 },
  truck: { len: 15, speed: 0.8 },
  bus: { len: 19, speed: 0.85 },
} as const;
export type VehicleKind = keyof typeof VEHICLES;

/** Bus line capacity and stop dwell (s). */
export const BUS = { cap: 18, dwell: 2.4, perPax: 0.2, max: 6 } as const;
/** Trains: speed (units/s), wagon length, wagons, capacity per wagon. */
export const TRAIN = { speed: 62, accel: 26, decel: 40, wagon: 15, wagons: 3, cap: 30, dwell: 4, max: 4 } as const;
/** Seconds between trains on the regional railway (alternating directions). */
export const REGIO_EVERY = 26;

/** Walking speed (units/s) and how far people walk (tiles along the street). */
export const WALK = { speed: 8, toStop: 5, direct: 3, carless: 7 } as const;

export const MAIN_SPEED = 1.45;
export const STOCK_MAX = 24;
export const STOCK_START = 16;
export const DELIVERY_AMOUNT = 16;
export const START_MONEY = 450;
export const LEVEL_BONUS = 150;
export const MAX_HOUSES: Record<MapSize, number> = { S: 55, M: 95, L: 140 };
/** Below this mood (in %) no new families move in (cozy mode). */
export const MOOD_GROWTH = 40;
/** How many homes the village may have at a level. */
export const houseCap = (size: MapSize, level: number): number => Math.min(MAX_HOUSES[size], 4 + level * 5);

export const MAP_SIZES: Record<MapSize, [number, number]> = { S: [24, 15], M: [32, 20], L: [40, 25] };

export const LIGHT_DEFAULT = 6;
export const LIGHT_MIN = 3;
export const LIGHT_MAX = 15;
export const LIGHT_CLEAR = 2;

/** Line colours, in the order new lines get them. */
export const LINE_COLORS = ['#e2007a', '#0a8f4a', '#f39200', '#2b6cc4', '#8b3fa8', '#c1272d', '#00a3b4', '#6c7a1f'];

// ---------------------------------------------------------------- Dorfjahr (year mode)

/** Werkhof pieces, in the order the dock and the lists show them. */
export const INV_KEYS: readonly InvKey[] = ['road', 'main', 'bridge', 'tunnel', 'kreisel', 'ampel', 'park', 'bus', 'rail', 'station', 'train', 'ausbau'];
/** Quarter colours (k = 0–5): Rüebli, Gletscher, Alpenrose, Matte, Flieder, Bergsee. */
export const QUARTER_COLORS = ['#f39a3b', '#9fe3ff', '#e78ad8', '#c3d96a', '#a98bff', '#33c7b5'] as const;
/** Quarter emblems, so colour is never the only cue. */
export const QUARTER_SHAPES = ['dot', 'wave', 'tri', 'square', 'flower', 'diamond'] as const;

/** Rules of the Dorfjahr (see the design plan for what each number does). */
export const YEAR = {
  days: 12, grace: 60, cross: 3,
  start: { road: { S: 26, M: 30, L: 38 }, park: 1 },
  voteRoad: { S: 5, M: 7, L: 7 },
  pin: { base: 4 / 25, size: { S: 1, M: 1.05, L: 1.02 }, offPeak: 0.35, peakDiv: 2.4, ramp: 0.09, rampMax: 1.6, overCap: 4, perSecond: 2, tries: 6, firstAcc: 0.5 },
  slots: { base: 4, ausbau: 2, max: 8 },
  pat: { rise: 3 / 40, over: 1 / 90, fall: 1 / 20, slow: 1 / 60, after: 0.5, clear: 2, settle: 8 },
  calmHours: 2, retry: { ok: 1, busy: 1, none: 5 },
  house: { every: 8, idle: 3, base: 2, perDay: 0.5, max: 5, first: 3, radius: 6, radiusMax: 9, far: 0.25, farFrom: 5, newQuarter: 4, from: 6, to: 21 },
  dest: { radius: 4, radiusMax: 6, gap: 3 },
  quarter: { levels: [1, 2, 4, 6, 8, 13], sep: { S: 5, M: 6, L: 7 }, sepMin: 3, ring: 5, pad: 4, edge: 2 },
  bounds: { S: [14, 9], M: [16, 10], L: [18, 11], grow: [4, 8, 13], growBy: 2, stakePad: 2 },
  cal: { levelFrom: 9, levelSpan: 5, stakeHour: 20, voteHour: 6, voteAutoHours: 2 },
  stars: { three: 0, two: 3 },
} as const;

/** «Nachts schneller»: the sim runs `mul` times faster from `from` to `to` o'clock, at most `cap` times overall. */
export const NIGHT_FAST = { from: 22, to: 5.5, mul: 3, cap: 6 } as const;

/** What a vote can offer: `n` pieces of `item` from day `from` on, kits with `plus`, some only on maps with water or rock. */
export const VOTE_POOL: { item: InvKey; n: number; from: number; plus?: Partial<Inv>; needs?: 'water' | 'rock' }[] = [
  { item: 'kreisel', n: 1, from: 2 },
  { item: 'main', n: 8, from: 3 },
  { item: 'bridge', n: 3, from: 2, needs: 'water' },
  { item: 'tunnel', n: 3, from: 4, needs: 'rock' },
  { item: 'ampel', n: 2, from: 3 },
  { item: 'park', n: 2, from: 2 },
  { item: 'bus', n: 2, from: 4 },
  { item: 'ausbau', n: 1, from: 5 },
  { item: 'train', n: 1, from: 6, plus: { rail: 12, station: 2 } },
  { item: 'road', n: 14, from: 2 },
];
