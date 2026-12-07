/**
 * The Dorfjahr (year mode): its state and calendar. All of its randomness comes from `yhash`,
 * so the random sequence of the classic game is never touched.
 */
import { DAY, INV_KEYS, YEAR } from './constants';
import type { Game } from './game';
import { hash } from './rng';
import type { ChronDay, Inv, YearState } from './types';

/** No pieces of any kind. */
export function emptyInv(): Inv {
  return Object.fromEntries(INV_KEYS.map((k) => [k, 0])) as Inv;
}

/** A chronicle day with nothing in it yet. */
export function emptyChronDay(day: number): ChronDay {
  return { day, hearts: 0, rests: 0, restAt: [], dest: [], q: -1, pick: '', jam: 0 };
}

/** The year state of a new Dorfjahr (createGame fills in the start quarter and the bounds). */
export function createYearState(hard: boolean): YearState {
  return {
    hard, inv: emptyInv(), quarters: [], bounds: [0, 0, 0, 0], vote: null, votes: 0, offered: [], needCross: '', stake: null,
    rests: 0, lost: 0, ended: false, early: false, cont: false, chron: [], today: emptyChronDay(1), hT: YEAR.house.every,
  };
}

/** Stable pseudo-random value in [0,1) of the village for `a` (a level, day or tile) and a channel k. */
export function yhash(g: Game, a: number, k: number): number {
  return hash(((g.s.seed % 65521) * 4099 + a) | 0, k);
}

/** Sim time at which day d begins (midnight; time 0 is 06:00 of day 1). */
export function dayStart(d: number): number {
  return (d - 1) * DAY - DAY / 4;
}
