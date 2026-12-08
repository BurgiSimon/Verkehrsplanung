import { YEAR, type BuildingType } from '../core/constants';
import type { GameState, InvKey } from '../core/types';

/** One line of the Dorfjahr chronicle: what happened on day `d`. */
export type Highlight =
  | { d: number; k: 'pick'; item: InvKey }
  | { d: number; k: 'quarter'; q: number }
  | { d: number; k: 'dest'; t: BuildingType; q: number }
  | { d: number; k: 'rest'; t: BuildingType };

/** Order within a day: the 06:00 meeting, then the new quarter and its place, then the Ruhetage. */
const RANK: Record<Highlight['k'], number> = { pick: 0, quarter: 1, dest: 2, rest: 3 };

/** `n` entries spread evenly over `list`, always with its last one (and its first, from two on). */
export function spread<T>(list: readonly T[], n: number): T[] {
  if (n >= list.length) return [...list];
  if (n <= 1) return n === 1 ? [list[list.length - 1]] : [];
  return Array.from({ length: n }, (_, k) => list[Math.round((k * (list.length - 1)) / (n - 1))]);
}

/**
 * The days worth telling at the end of a Dorfjahr, at most `max`, in the order they happened.
 * Every quarter founded during the year is told with its first place; the room left goes to the
 * Ruhetage (one line per place and day) and the meeting's picks, shared out over the year and
 * always with the latest pick.
 */
export function chronicleHighlights(S: GameState, max: number): Highlight[] {
  const yr = S.yr!, days = yr.chron.filter((c) => c.day <= YEAR.days), all: Highlight[] = [];
  // a quarter counts on the day it opens (its Baugespann went up the evening before)
  const born = new Map(yr.quarters.filter((q) => q.born > 1 && q.born <= Math.min(S.level, YEAR.days)).map((q) => [q.k, q.born]));
  for (const [q, d] of born) all.push({ d, k: 'quarter', q });
  for (const c of days) {
    if (c.pick) all.push({ d: c.day, k: 'pick', item: c.pick });
    for (const id of c.dest) {
      const D = S.b[id];
      if (D && born.get(D.q) === c.day) all.push({ d: c.day, k: 'dest', t: D.t, q: D.q });
    }
    for (const id of new Set(c.restAt)) if (S.b[id]) all.push({ d: c.day, k: 'rest', t: S.b[id].t });
  }
  all.sort((a, b) => a.d - b.d || RANK[a.k] - RANK[b.k]);
  const of = (...k: Highlight['k'][]) => all.filter((h) => k.includes(h.k));
  const fixed = spread(of('quarter', 'dest'), max), rests = of('rest'), picks = of('pick');
  const room = max - fixed.length, restN = Math.min(rests.length, Math.max(Math.ceil(room / 2), room - picks.length));
  const told = new Set([...fixed, ...spread(rests, restN), ...spread(picks, room - restN)]);
  return all.filter((h) => told.has(h));
}
