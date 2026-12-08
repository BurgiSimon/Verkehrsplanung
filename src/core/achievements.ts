import { KIND, SEASON_DAYS } from './constants';
import type { Game } from './game';

export interface AchievementDef {
  id: string;
  target: number;
  value: (g: Game) => number;
  /** Only the Dorfjahr can earn it, so only year games list it. */
  year?: true;
}

const houses = (g: Game) => g.s.b.filter((b) => b.t === 'house').length;
const countKind = (g: Game, k: number) => {
  let n = 0;
  for (let i = 0; i < g.s.kind.length; i++) if (g.s.kind[i] === k) n++;
  return n;
};

export const ACHIEVEMENTS: AchievementDef[] = [
  { id: 'firstTrip', target: 1, value: (g) => g.s.trips },
  { id: 'trips100', target: 100, value: (g) => g.s.trips },
  { id: 'trips500', target: 500, value: (g) => g.s.trips },
  { id: 'kreisel', target: 1, value: (g) => g.s.stats.roundabouts },
  { id: 'kreisel5', target: 5, value: (g) => countKind(g, KIND.ROUNDABOUT) },
  { id: 'bridge', target: 5, value: (g) => g.s.stats.bridges },
  { id: 'main', target: 20, value: (g) => g.s.stats.mainRoads },
  { id: 'lights', target: 3, value: (g) => g.s.stats.lightTweaks },
  { id: 'delivery', target: 10, value: (g) => g.s.stats.deliveries },
  { id: 'green', target: 25, value: (g) => g.s.stats.trees },
  { id: 'night', target: 10, value: (g) => g.s.stats.nightTrips },
  { id: 'families', target: 30, value: houses },
  { id: 'happy', target: 1, value: (g) => (g.s.mood >= 90 && houses(g) >= 25 ? 1 : 0) },
  // seasons completed: the badge comes after a whole year, when all four have passed
  { id: 'seasons', target: 4, value: (g) => Math.min(4, Math.floor((g.dayN() - 1) / SEASON_DAYS)) },
  { id: 'level5', target: 5, value: (g) => g.s.level },
  { id: 'level10', target: 10, value: (g) => g.s.level },
  { id: 'busLine', target: 1, value: (g) => g.s.lines.filter((l) => l.mode === 'bus').length },
  { id: 'station', target: 1, value: (g) => g.s.stats.stations },
  { id: 'transit100', target: 100, value: (g) => g.s.stats.busRides + g.s.stats.trainRides },
  { id: 'parks5', target: 5, value: (g) => g.s.stats.parks },
  { id: 'walk100', target: 100, value: (g) => g.s.stats.walks },
  { id: 'tunnel', target: 3, value: (g) => g.s.stats.tunnels },
  { id: 'quests10', target: 10, value: (g) => g.s.stats.quests },
  { id: 'visitors50', target: 50, value: (g) => g.s.stats.visitors },
  // the Dorfjahr
  { id: 'year1', target: 1, value: (g) => (g.s.yr?.ended && !g.s.yr.early ? 1 : 0), year: true },
  { id: 'noRest', target: 1, value: (g) => (g.s.yr?.ended && !g.s.yr.early && g.s.yr.rests === 0 ? 1 : 0), year: true },
  { id: 'quarters5', target: 5, value: (g) => g.s.yr?.quarters.length ?? 0, year: true },
];

/** Unlocks newly reached achievements and returns their ids. Disabled in sandbox mode. */
export function checkAchievements(g: Game): string[] {
  if (g.s.sandbox) return [];
  const got: string[] = [];
  for (const a of ACHIEVEMENTS) {
    if (g.s.achievements[a.id]) continue;
    if (a.value(g) >= a.target) {
      g.s.achievements[a.id] = g.dayN();
      got.push(a.id);
    }
  }
  return got;
}
