import type { BuildingType, MapSize, MapType, Mode, Purpose, ServiceType, VehicleKind } from './constants';
import type { LanePath, Pt } from './geometry';

export interface TripLog {
  /** Destination building type. */
  to: BuildingType;
  /** Door-to-door seconds for the round trip (excluding the stay). */
  secs: number;
  day: number;
  /** How the trip was made (optional in older saves). */
  m?: Mode;
}

export type { Mode };

/** cozy: the classic game («Gemütlich»); year: the twelve-day Dorfjahr; sandbox: free building. */
export type GameMode = 'cozy' | 'year' | 'sandbox';
/** Pieces the Werkhof hands out in year mode. */
export type InvKey = 'road' | 'main' | 'bridge' | 'tunnel' | 'kreisel' | 'ampel' | 'park' | 'bus' | 'rail' | 'station' | 'train' | 'ausbau';
export type Inv = Record<InvKey, number>;

/** One worker's commute today. */
export interface Commute {
  /** Hour of leaving home and of heading back. */
  dep: number;
  ret: number;
  /** 0 at home, 1 on the way or at work, 2 done for today (or missed). */
  st: 0 | 1 | 2;
}

/** Someone (a car or a person) waiting at a building for their turn. */
export type Visitor = Vehicle | Pax;

export interface Building {
  id: number;
  x: number;
  y: number;
  t: BuildingType;
  /** Roof colour (houses) or brand colour (shops). */
  c: string;
  /** Family name for houses, workplace name for workplaces, empty otherwise. */
  n: string;
  /** Direction from the building to its road tile, or -1. */
  door: number;
  /** Shops: goods in stock. */
  stock: number;
  /** Houses: completed trips. Shops: visits. Gate: deliveries dispatched. Workplaces: workdays. */
  visits: number;
  /** Shops: deliveries received. */
  deliveries: number;
  log: TripLog[];
  /** Building level: houses grow (0–2), shops and workplaces are extended (0–2). */
  lvl: number;
  /** Houses: residents. */
  pop: number;
  /** Houses: cars the family owns. */
  cars: number;
  /** Houses: happiness 0–100. */
  hap: number;
  /** Houses: one entry per worker: id of the workplace, -2 for a job outside the village, -1 for none. */
  jobs: number[];
  /** Houses: seconds of good mood towards the next extension. */
  grow: number;
  // ---- runtime only (not persisted) ----
  want: Purpose | null;
  wt: number;
  waitUn: number;
  tryT: number;
  /** The family car on the road or parked somewhere (the first one, for the info panel). */
  car: Vehicle | null;
  /** Houses: cars away, members away, leisure trips under way. */
  carsOut: number;
  out: number;
  leis: number;
  commute: Commute[];
  /** Shops and workplaces: customers inside (or cars parked at a workplace). */
  vis: number;
  /** Waiting for a free place. */
  queue: Visitor[];
  trucks: number;
  dispatchT: number;
  /** Shops: sim time when the last van was sent here (fair dispatch). */
  vanT: number;
  /** Workplaces: commuters who found no parking today. */
  noPark: number;
  /** Workers at the workplace right now. */
  staff: number;
  // ---- year mode (persisted in year saves only) ----
  /** Quarter of a house or destination, -1 for none. */
  q: number;
  /** Destinations: open orders (slips) on the board. */
  pins: number;
  /** Destinations: fraction of the next order, 0–1. */
  acc: number;
  /** Destinations: impatience (Geduld), 0–1. */
  pat: number;
  /** Destinations: orders the board holds before impatience rises. */
  slots: number;
  /** Destinations: sim time of opening. */
  born: number;
  /** Destinations: sim time until which the Ruhetag lasts. */
  calm: number;
  /** Destinations: Ruhetage so far. */
  rests: number;
  /** Destinations: orders travellers are on their way to fill (runtime only). */
  claims: number;
}

export type ModeCount = Record<Mode, number>;

export interface DayStat {
  day: number;
  trips: number;
  /** Sum of trip durations, for the average. */
  time: number;
  deliveries: number;
  mood: number;
  /** Trips by mode (optional in older saves). */
  modes?: ModeCount;
  visitors?: number;
}

/** Running totals of the current day (saved, so a reload does not lose them). */
export interface TodayStat {
  day: number;
  trips: number;
  time: number;
  deliveries: number;
  modes: ModeCount;
  visitors: number;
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
  // 2.0
  parks: number;
  busRides: number;
  trainRides: number;
  walks: number;
  visitors: number;
  commutes: number;
  tunnels: number;
  stations: number;
  quests: number;
}

/** A bus or train line: stops in order; without `loop` vehicles turn back at the ends. */
export interface Line {
  id: number;
  mode: 'bus' | 'rail';
  stops: number[];
  loop: boolean;
  /** Vehicles running on the line. */
  n: number;
  color: string;
}

export interface MissionState {
  id: string;
  /** Day the mission started. */
  day0: number;
  done: boolean;
  failed: boolean;
  stars: number;
  /** Money spent so far (for the stars). */
  spent: number;
  /** Counters at the start (goals count from there). */
  base: Record<string, number>;
  /** Sim time at the start. */
  t0: number;
}

export type QuestKind = 'transit' | 'walk' | 'avg' | 'park' | 'connect' | 'trips' | 'visitors' | 'noGhost';

export interface Quest {
  id: number;
  k: QuestKind;
  target: number;
  prog: number;
  reward: number;
  /** Last day to complete it. */
  until: number;
  /** Building it is about (connect, park), or -1. */
  b: number;
  /** Counters at the start, to measure progress. */
  base: number;
}

export type EventKind = 'roadwork' | 'snow' | 'festival';

export interface GameEventState {
  k: EventKind;
  /** Sim time when it ends. */
  until: number;
  /** Roadworks: the closed tile. Festival: the building. */
  at: number;
}

/** A quarter of the year village: its colour index k, its anchor tile and the level it was founded at. */
export interface Quarter { k: number; ax: number; ay: number; born: number }

/** One ballot slip of a vote: `n` pieces of `item`, plus extra pieces for kits. */
export interface VoteItem { item: InvKey; n: number; plus?: Partial<Inv> }

/** The open vote (Gemeindeversammlung) of a day: two slips, the base grant and when it opened. */
export interface VoteState { day: number; a: VoteItem; b: VoteItem; base: number; at: number }

/** One day of the village chronicle. */
export interface ChronDay {
  day: number;
  hearts: number;
  rests: number;
  /** Destinations that had a Ruhetag. */
  restAt: number[];
  /** Destinations opened. */
  dest: number[];
  /** Quarter founded, or -1. */
  q: number;
  /** What the vote gave. */
  pick: InvKey | '';
  /** Peak congestion heat. */
  jam: number;
}

/** Everything the Dorfjahr adds to a game. */
export interface YearState {
  /** Herausforderung: the first Ruhetag ends the year. */
  hard: boolean;
  /** Pieces ever granted (only grows). */
  inv: Inv;
  quarters: Quarter[];
  /** Playable area, inclusive tiles: x0, y0, x1, y1. */
  bounds: [number, number, number, number];
  vote: VoteState | null;
  votes: number;
  /** Items offered in votes so far. */
  offered: InvKey[];
  /** Piece the next vote must offer in slot A. */
  needCross: '' | 'bridge' | 'tunnel';
  /** Baugespann: where the next destination opens. */
  stake: { x: number; y: number; t: ServiceType; q: number; at: number } | null;
  rests: number;
  /** Orders lost to Ruhetage. */
  lost: number;
  ended: boolean;
  /** Ended early (Herausforderung). */
  early: boolean;
  /** Played on after the year. */
  cont: boolean;
  chron: ChronDay[];
  today: ChronDay;
  /** Countdown to the next house. */
  hT: number;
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
  /** Railway: track tiles and their connections (a portal tile also points off the map). */
  rail: Uint8Array;
  rconn: Uint8Array;
  /** Tiles of the regional railway (owned by the railway, cannot be removed). */
  rmain: Uint8Array;
  /** Bus stops and stations (see STOP). */
  stop: Uint8Array;
  /** Where the regional railway leaves the map (border tiles). */
  portals: number[];
  lines: Line[];
  b: Building[];
  money: number;
  earned: number;
  trips: number;
  level: number;
  mood: number;
  time: number;
  mode: GameMode;
  /** Always `mode === 'sandbox'`. */
  sandbox: boolean;
  /** Year mode state, null in the other modes. */
  yr: YearState | null;
  /** Countdown to the next house. */
  hT: number;
  stats: Stats;
  achievements: Record<string, number>;
  /** Tutorial step, or -1 when done/skipped. */
  tutorial: number;
  /** Starter street tiles the town got for free: removing them gives no refund. */
  freeRoads: number[];
  mission: MissionState | null;
  quests: Quest[];
  questN: number;
  events: GameEventState[];
}

export type VehicleState = 'pend' | 'drive' | 'park';

export interface Vehicle {
  id: number;
  kind: VehicleKind;
  vlen: number;
  vspd: number;
  home: Building;
  dest: Building;
  serv: Purpose | null;
  /** 0 a family of the village, 1 a commuter from outside, 2 a visitor. */
  ext: 0 | 1 | 2;
  st: VehicleState;
  ph: 'out' | 'back';
  route: number[];
  /** Entry edge on route[0] (from the building side). */
  sein: number;
  /** Exit edge on the last route tile (into the target building; buses: straight on). */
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
  /** Waiting at the destination for a free place. */
  qd: boolean;
  /** Inside the destination (counts towards its places). */
  in: boolean;
  /** Commuters: index of the worker in the household, else -1. */
  wk: number;
  color: string;
  /** Body style (cars). */
  style: number;
  /** Braking (for the brake lights). */
  brake: boolean;
  x: number;
  y: number;
  ang: number;
  dead: boolean;
  /** Year mode: id of the destination whose order this trip fills, -1 none, -2 filled. */
  pin: number;
  // ---- buses ----
  /** Line id, or -1. */
  line: number;
  /** Index in the line's cycle of the stop it drives to. */
  ci: number;
  /** Dwell timer at a stop. */
  dwell: number;
  /** Where to stop on the last route tile (arc length), or -1. */
  stopS: number;
  pax: Pax[];
}

export type PaxState = 'walk' | 'wait' | 'ride' | 'stay' | 'queue' | 'away' | 'inbound';

/** A leg of a trip on foot or by bus/train. Walking legs go from tile to tile (-1: the building at that end). */
export interface Leg { m: 'walk' | 'ride'; line: number; from: number; to: number }

/** A person on foot or on public transport. */
export interface Pax {
  id: number;
  home: Building;
  dest: Building;
  serv: Purpose;
  ext: 0 | 1 | 2;
  ph: 'out' | 'back';
  st: PaxState;
  mode: Mode;
  legs: Leg[];
  li: number;
  pts: Pt[];
  cum: number[];
  s: number;
  x: number;
  y: number;
  /** Waiting at or riding to these tiles; line id. */
  stop: number;
  to: number;
  line: number;
  veh: Vehicle | Train | null;
  t: number;
  tt: number;
  ideal: number;
  paid: boolean;
  /** Inside the destination (counts towards its places); waiting there for a place. */
  in: boolean;
  qd: boolean;
  /** Commuters: index of the worker in the household, else -1. */
  wk: number;
  /** Fares paid on the way. */
  fare: number;
  dead: boolean;
  color: string;
  /** Year mode: id of the destination whose order this trip fills, -1 none, -2 filled. */
  pin: number;
}

/** A tile a train covers (or has reserved ahead): its movement, and the odometer reading when its head enters. */
export interface Foot { tile: number; mv: number; at: number; len: number }

export interface Train {
  id: number;
  /** Line id, or -1 for the regional railway. */
  line: number;
  /** ir: through train, regio: stops at stations on the regional railway, local: a line of the village. */
  kind: 'ir' | 'regio' | 'local';
  wagons: number;
  len: number;
  route: number[];
  ri: number;
  tile: number;
  ein: number;
  eout: number;
  path: LanePath;
  sein: number;
  fout: number;
  s: number;
  v: number;
  odo: number;
  foot: Foot[];
  /** Recent head positions: x, y, odometer (for drawing the wagons). */
  trail: number[];
  st: 'run' | 'dwell';
  t: number;
  /** Local lines: index in the cycle of the next stop. */
  ci: number;
  /** Station tiles to stop at on this run (regio), in order. */
  halts: number[];
  /** Where to stop on the last route tile, or -1 to run through. */
  stopS: number;
  pax: Pax[];
  cap: number;
  color: string;
  wait: number;
  ghost: number;
  dead: boolean;
  x: number;
  y: number;
  ang: number;
}

export type SfxName = 'place' | 'erase' | 'tree' | 'trip' | 'kreisel' | 'level' | 'honk' | 'achievement' | 'delivery' | 'error' | 'click' | 'horn' | 'bell' | 'bus' | 'quest'
  | 'slip' | 'stamp' | 'rest' | 'quarter' | 'stake';

export type GameEvent =
  | { type: 'toast'; key: string; params?: Record<string, string | number>; ms?: number }
  | { type: 'sfx'; name: SfxName }
  | { type: 'heart'; x: number; y: number; pay: number }
  | { type: 'coin'; x: number; y: number; pay: number }
  | { type: 'puff'; x: number; y: number; color: string }
  | { type: 'invalidate'; tiles: number[] | null }
  | { type: 'level'; level: number; added: BuildingType | null; across?: boolean; work?: boolean }
  | { type: 'achievement'; id: string }
  | { type: 'season'; season: number }
  | { type: 'day'; day: number }
  | { type: 'quest'; q: Quest; done: boolean }
  | { type: 'mission'; done: boolean; stars: number }
  | { type: 'event'; k: string; at: number; start: boolean }
  | { type: 'pin'; b: number }
  | { type: 'rest'; b: number; lost: number }
  | { type: 'stake'; x: number; y: number; t: ServiceType; q: number }
  | { type: 'quarter'; q: number }
  | { type: 'vote'; vote: VoteState }
  | { type: 'voted'; item: InvKey; n: number; auto: boolean }
  | { type: 'grant'; item: InvKey; n: number; why: 'base' | 'vote' | 'cross' }
  | { type: 'bounds' }
  | { type: 'yearEnd'; early: boolean };
