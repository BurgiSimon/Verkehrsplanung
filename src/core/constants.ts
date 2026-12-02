/** World units per tile. All geometry is expressed in these units. */
export const T = 32;
export const DX = [0, 1, 0, -1] as const;
export const DY = [-1, 0, 1, 0] as const;
export const TAU = Math.PI * 2;
export const OPP = (d: number): number => (d + 2) & 3;

/** Lateral offset of a lane from the road centre (right-hand traffic). */
export const LANE = T * 0.17;
/** Drawn asphalt width. */
export const RW = T * 0.58;
/** Base vehicle speed in world units per second. */
export const VMAX = 40;
/** Real seconds per in-game day at 1× speed. */
export const DAY = 160;
/** Fixed simulation step. */
export const SIM_DT = 1 / 30;
/** Days per season. */
export const SEASON_DAYS = 3;

export const TER = { GRASS: 0, WATER: 1, TREE: 2, ROCK: 3 } as const;
export const ROAD = { NONE: 0, LOCAL: 1, MAIN: 2 } as const;
export const KIND = { PLAIN: 0, ROUNDABOUT: 1, LIGHT: 2 } as const;

export type ServiceType = 'bakery' | 'cafe' | 'farm' | 'post' | 'badi' | 'lib';
export type BuildingType = 'house' | 'gate' | ServiceType;
export type MapType = 'river' | 'lake' | 'alps';
export type MapSize = 'S' | 'M' | 'L';
export type Tool = 'road' | 'main' | 'kreisel' | 'ampel' | 'tree' | 'erase';

export const SERVICE_TYPES: ServiceType[] = ['bakery', 'cafe', 'farm', 'post', 'badi', 'lib'];

export interface ServiceDef {
  color: string;
  /** [fromHour, toHour, weight] demand windows. */
  hours: [number, number, number][];
}

export const SERVICES: Record<ServiceType, ServiceDef> = {
  bakery: { color: '#e0893a', hours: [[6, 10, 3], [16, 18, 1.5]] },
  cafe: { color: '#a0634a', hours: [[9, 11, 2], [14, 20, 3]] },
  farm: { color: '#5c9a45', hours: [[9, 12, 2.5], [16, 19, 2]] },
  post: { color: '#e9b81f', hours: [[8, 12, 2], [13, 17, 2]] },
  badi: { color: '#2f8fd8', hours: [[11, 19, 3]] },
  lib: { color: '#8459a8', hours: [[13, 21, 2.5]] },
};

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

export interface LevelDef { need: number; add?: ServiceType }
/** Index = level reached. Level 1 is the start. */
export const LEVELS: (LevelDef | null)[] = [
  null,
  { need: 0 },
  { need: 12, add: 'cafe' },
  { need: 32, add: 'farm' },
  { need: 60, add: 'post' },
  { need: 100, add: 'badi' },
  { need: 150, add: 'lib' },
];
export const tripsForLevel = (l: number): number => {
  const def = LEVELS[l];
  return def ? def.need : 150 + (l - 6) * 70;
};

/** Level at which a tool (or bridges) becomes available in cozy mode. */
export const UNLOCK: Record<Tool | 'bridge', number> = {
  road: 1, tree: 1, erase: 1, kreisel: 2, main: 3, bridge: 3, ampel: 4,
};

export const COST = { road: 10, main: 25, tree: 5, kreisel: 80, ampel: 60, bridge: 40, clearTree: 2 };

export const VEHICLES = {
  car: { len: 10, speed: 1 },
  truck: { len: 15, speed: 0.8 },
} as const;
export type VehicleKind = keyof typeof VEHICLES;

export const MAIN_SPEED = 1.45;
export const STOCK_MAX = 24;
export const STOCK_START = 16;
export const DELIVERY_AMOUNT = 12;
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
