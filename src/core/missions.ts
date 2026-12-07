/**
 * Missions: hand-made challenges on a fixed map with goals, a time limit and up to three stars.
 */
import { DAY, KIND, tripsForLevel, type MapSize, type MapType } from './constants';
import type { Game } from './game';
import type { MissionState } from './types';

export type GoalKind =
  | 'trips' | 'kreisel' | 'bridges' | 'commutes' | 'mood' | 'busRides' | 'trainRides' | 'stations' | 'visitors' | 'pop' | 'share' | 'level' | 'under';

export interface Goal { k: GoalKind; n: number }

export interface MissionDef {
  id: string;
  map: MapType;
  size: MapSize;
  seed: number;
  /** Level the village starts at. */
  level: number;
  money: number;
  /** Days to reach every goal. */
  days: number;
  /** Spending at most this earns the third star. */
  budget: number;
  goals: Goal[];
}

export const MISSIONS: MissionDef[] = [
  { id: 'kreisel', map: 'river', size: 'S', seed: 1201, level: 2, money: 500, days: 4, budget: 450, goals: [{ k: 'trips', n: 45 }, { k: 'kreisel', n: 2 }] },
  { id: 'river', map: 'river', size: 'M', seed: 2207, level: 3, money: 650, days: 6, budget: 700, goals: [{ k: 'trips', n: 90 }, { k: 'bridges', n: 3 }] },
  { id: 'rush', map: 'river', size: 'M', seed: 3301, level: 3, money: 700, days: 5, budget: 600, goals: [{ k: 'commutes', n: 30 }, { k: 'mood', n: 70 }] },
  { id: 'bus', map: 'lake', size: 'M', seed: 4409, level: 4, money: 900, days: 6, budget: 800, goals: [{ k: 'busRides', n: 40 }, { k: 'trips', n: 120 }] },
  { id: 'station', map: 'alps', size: 'M', seed: 5521, level: 6, money: 1100, days: 6, budget: 900, goals: [{ k: 'stations', n: 1 }, { k: 'trainRides', n: 25 }] },
  { id: 'lake', map: 'lake', size: 'M', seed: 6607, level: 5, money: 900, days: 6, budget: 800, goals: [{ k: 'visitors', n: 40 }, { k: 'mood', n: 65 }] },
  { id: 'barrier', map: 'river', size: 'M', seed: 7717, level: 6, money: 1200, days: 6, budget: 900, goals: [{ k: 'under', n: 1 }, { k: 'trips', n: 140 }] },
  { id: 'big', map: 'river', size: 'L', seed: 8803, level: 1, money: 600, days: 14, budget: 1500, goals: [{ k: 'pop', n: 120 }, { k: 'level', n: 8 }] },
  { id: 'carfree', map: 'lake', size: 'M', seed: 9901, level: 6, money: 1400, days: 8, budget: 1200, goals: [{ k: 'share', n: 35 }, { k: 'trips', n: 150 }] },
];

const countKind = (g: Game, k: number): number => {
  let n = 0;
  for (let i = 0; i < g.s.kind.length; i++) if (g.s.kind[i] === k) n++;
  return n;
};

/** Counters a goal measures from the start of the mission. */
const BASE: GoalKind[] = ['trips', 'commutes', 'busRides', 'trainRides', 'visitors'];

function raw(g: Game, k: GoalKind): number {
  const S = g.s, st = S.stats;
  switch (k) {
    case 'trips': return S.trips;
    case 'kreisel': return countKind(g, KIND.ROUNDABOUT);
    case 'under': return countKind(g, KIND.UNDER);
    case 'bridges': return st.bridges;
    case 'commutes': return st.commutes;
    case 'mood': return Math.round(S.mood);
    case 'busRides': return st.busRides;
    case 'trainRides': return st.trainRides;
    case 'stations': return st.stations;
    case 'visitors': return st.visitors;
    case 'pop': return S.b.reduce((a, b) => a + (b.t === 'house' ? b.pop : 0), 0);
    case 'level': return S.level;
    case 'share': {
      // share of trips without a car, today or (early in the day) yesterday
      const td = S.stats.today, last = S.stats.days[S.stats.days.length - 1];
      const m = td.trips >= 20 ? td.modes : last?.modes && last.trips >= 20 ? last.modes : null;
      if (!m) return 0;
      const all = m.car + m.walk + m.bus + m.train;
      return all ? Math.round(((all - m.car) * 100) / all) : 0;
    }
  }
}

/** Progress towards a goal (same unit as the goal). */
export function goalValue(g: Game, goal: Goal): number {
  const m = g.s.mission, v = raw(g, goal.k);
  return BASE.includes(goal.k) && m ? Math.max(0, v - (m.base[goal.k] ?? 0)) : v;
}

export const missionDef = (id: string): MissionDef | undefined => MISSIONS.find((m) => m.id === id);

/** Turns a fresh game into the start of a mission. */
export function setupMission(g: Game, def: MissionDef): void {
  const S = g.s;
  for (let l = 2; l <= def.level; l++) g.levelUp();
  S.trips = tripsForLevel(def.level);
  S.money = def.money;
  S.earned = 0;
  S.tutorial = -1;
  S.quests = [];
  const base: Record<string, number> = {};
  for (const k of BASE) base[k] = raw(g, k);
  S.mission = { id: def.id, day0: g.dayN(), done: false, failed: false, stars: 0, spent: 0, base, t0: S.time };
}

/** Checks the goals of the running mission (once a second). */
export function checkMission(g: Game): void {
  const m: MissionState | null = g.s.mission;
  if (!m || m.done || m.failed) return;
  const def = missionDef(m.id);
  if (!def) return;
  const elapsed = (g.s.time - m.t0) / DAY;
  if (def.goals.every((x) => goalValue(g, x) >= x.n)) {
    m.done = true;
    m.stars = 1 + (elapsed <= def.days * 0.6 ? 1 : 0) + (m.spent <= def.budget ? 1 : 0);
    g.emit({ type: 'mission', done: true, stars: m.stars });
    g.emit({ type: 'sfx', name: 'achievement' });
  } else if (elapsed > def.days) {
    m.failed = true;
    g.emit({ type: 'mission', done: false, stars: 0 });
  }
}

/** Days still to go in the running mission. */
export function missionDaysLeft(g: Game): number {
  const m = g.s.mission, def = m ? missionDef(m.id) : undefined;
  if (!m || !def) return 0;
  return Math.max(0, def.days - (g.s.time - m.t0) / DAY);
}
