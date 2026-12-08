import {
  SERVICES, SHOP_LEVEL, STOCK_MAX, STOCK_START, WORK,
  type BuildingType, type ServiceType,
} from './constants';
import type { Building, ModeCount, Stats } from './types';

/** Shops and services families drive to (not homes, the entrance or workplaces). */
export const isShop = (t: BuildingType): t is ServiceType => t !== 'house' && t !== 'gate' && t !== 'work';
/** Buildings trips go to: services and workplaces. */
export const isDest = (t: BuildingType): boolean => t === 'work' || isShop(t);
/** Sells goods and therefore needs deliveries. */
export const sellsGoods = (t: BuildingType): boolean => isShop(t) && SERVICES[t].goods;

/** Places at once: customers for a shop, parking spaces for a workplace. */
export function capOf(b: Building): number {
  const l = Math.max(0, Math.min(2, b.lvl | 0));
  if (b.t === 'work') return WORK.parking[l];
  if (isShop(b.t)) return SERVICES[b.t].cap + SHOP_LEVEL.cap[l];
  return 0;
}

/** Most goods a shop can keep. */
export function stockMax(b: Building): number {
  return sellsGoods(b.t) ? STOCK_MAX + SHOP_LEVEL.stock[Math.max(0, Math.min(2, b.lvl | 0))] : 0;
}

/** Jobs at a workplace. */
export function jobsOf(b: Building): number {
  return b.t === 'work' ? WORK.jobs[Math.max(0, Math.min(2, b.lvl | 0))] : 0;
}

/** Is a service open at this hour? */
export function isOpen(t: BuildingType, h: number): boolean {
  if (!isShop(t)) return true;
  const [a, b] = SERVICES[t].open;
  return h >= a && h < b;
}

export const emptyModes = (): ModeCount => ({ car: 0, walk: 0, bus: 0, train: 0 });

export function emptyStats(): Stats {
  return {
    days: [], today: { day: 0, trips: 0, time: 0, deliveries: 0, modes: emptyModes(), visitors: 0 },
    deliveries: 0, trees: 0, bridges: 0, lightTweaks: 0, roundabouts: 0, mainRoads: 0, nightTrips: 0, ghosts: 0,
    parks: 0, busRides: 0, trainRides: 0, walks: 0, visitors: 0, commutes: 0, tunnels: 0, stations: 0, quests: 0,
  };
}

export function makeBuilding(id: number, x: number, y: number, t: BuildingType, c: string, n: string): Building {
  return {
    id, x, y, t, c, n, door: -1, stock: sellsGoods(t) ? STOCK_START : 0, visits: 0, deliveries: 0, log: [],
    lvl: 0, pop: 0, cars: 0, hap: 70, jobs: [], grow: 0,
    want: null, wt: 2, waitUn: 0, tryT: 0, car: null, carsOut: 0, out: 0, leis: 0, commute: [],
    vis: 0, queue: [], trucks: 0, dispatchT: 6, vanT: 0, noPark: 0, staff: 0,
    q: -1, pins: 0, acc: 0, pat: 0, slots: 0, born: 0, calm: 0, rests: 0, claims: 0,
  };
}

/** Workplace names, by index of the workplace in the village. */
export const WORK_NAMES = ['work.0', 'work.1', 'work.2', 'work.3', 'work.4', 'work.5'] as const;
