import type { BuildingType, MapSize, MapType, ServiceType, VehicleKind } from './constants';
import type { LanePath } from './geometry';

export interface TripLog {
  /** Destination building type. */
  to: BuildingType;
  /** Door-to-door seconds for the round trip (excluding the stay). */
  secs: number;
  day: number;
}

export interface Building {
  id: number;
  x: number;
  y: number;
  t: BuildingType;
  /** Roof colour (houses) or brand colour (shops). */
  c: string;
  /** Family name for houses, empty otherwise. */
  n: string;
  /** Direction from the building to its road tile, or -1. */
  door: number;
  /** Shops: goods in stock. */
  stock: number;
  /** Houses: completed trips. Shops: visits. Gate: deliveries dispatched. */
  visits: number;
  /** Shops: deliveries received. */
  deliveries: number;
  log: TripLog[];
  // ---- runtime only (not persisted) ----
  want: ServiceType | null;
  wt: number;
  waitUn: number;
  tryT: number;
  car: Vehicle | null;
  vis: number;
  trucks: number;
  dispatchT: number;
  /** Shops: sim time when the last van was sent here (fair dispatch). */
  vanT: number;
}

export interface DayStat {
  day: number;
  trips: number;
  /** Sum of trip durations, for the average. */
  time: number;
  deliveries: number;
  mood: number;
}

/** Running totals of the current day (saved, so a reload does not lose them). */
export interface TodayStat {
  day: number;
  trips: number;
  time: number;
  deliveries: number;
}

export interface Stats {
  days: DayStat[];
  today: TodayStat;
  deliveries: number;
  trees: number;
  bridges: number;
  lightTweaks: number;
  roundabouts: number;
  mainRoads: number;
  nightTrips: number;
  ghosts: number;
}

export interface GameState {
  v: number;
  cols: number;
  rows: number;
  seed: number;
  town: string;
  mapType: MapType;
  size: MapSize;
  start: [number, number];
  ter: Uint8Array;
  road: Uint8Array;
  conn: Uint8Array;
  kind: Uint8Array;
  /** Traffic light green seconds for the north–south and east–west axes. */
  lightA: Uint8Array;
  lightB: Uint8Array;
  b: Building[];
  money: number;
  earned: number;
  trips: number;
  level: number;
  mood: number;
  time: number;
  sandbox: boolean;
  /** Countdown to the next house. */
  hT: number;
  stats: Stats;
  achievements: Record<string, number>;
  /** Tutorial step, or -1 when done/skipped. */
  tutorial: number;
  /** Starter street tiles the town got for free: removing them gives no refund. */
  freeRoads: number[];
}

export type VehicleState = 'pend' | 'drive' | 'park';

export interface Vehicle {
  id: number;
  kind: VehicleKind;
  vlen: number;
  vspd: number;
  home: Building;
  dest: Building;
  serv: ServiceType | null;
  st: VehicleState;
  ph: 'out' | 'back';
  route: number[];
  /** Entry edge on route[0] (from the building side). */
  sein: number;
  /** Exit edge on the last route tile (into the target building). */
  fout: number;
  tile: number;
  ri: number;
  ein: number;
  eout: number;
  path: LanePath;
  len: number;
  s: number;
  v: number;
  lim: number;
  reqT: number;
  pendT: number;
  grant: number;
  gein: number;
  geout: number;
  /** Tile right after a granted junction that is reserved together with it, or -1 (and the movement there). */
  claim: number;
  cein: number;
  ceout: number;
  ghost: number;
  stuck: number;
  /** Time of the last detour, to avoid flip-flopping. */
  detourT: number;
  red: boolean;
  hold: boolean;
  /** Seconds spent driving or waiting to leave (trip time). */
  tt: number;
  /** Free-flow estimate for the trip, used for satisfaction. */
  ideal: number;
  /** Park timer. */
  t: number;
  paid: boolean;
  color: string;
  x: number;
  y: number;
  ang: number;
  dead: boolean;
}

export type SfxName = 'place' | 'erase' | 'tree' | 'trip' | 'kreisel' | 'level' | 'honk' | 'achievement' | 'delivery' | 'error' | 'click';

export type GameEvent =
  | { type: 'toast'; key: string; params?: Record<string, string | number>; ms?: number }
  | { type: 'sfx'; name: SfxName }
  | { type: 'heart'; x: number; y: number; pay: number }
  | { type: 'coin'; x: number; y: number; pay: number }
  | { type: 'puff'; x: number; y: number; color: string }
  | { type: 'invalidate'; tiles: number[] | null }
  | { type: 'level'; level: number; added: ServiceType | null; across?: boolean }
  | { type: 'achievement'; id: string }
  | { type: 'season'; season: number }
  | { type: 'day'; day: number };
