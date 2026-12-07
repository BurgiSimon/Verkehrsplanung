/**
 * The Werkhof (depot) of the Dorfjahr: the village builds with pieces instead of money. The stock
 * `yr.inv` counts every piece ever granted and only grows; what is in use is read off the map and
 * the lines, so building, erasing and undo never need to book anything.
 */
import { KIND, ROAD, STOP, TER, YEAR } from './constants';
import type { Game } from './game';
import type { Inv, InvKey, Line } from './types';
import { emptyInv } from './year';

/** The Werkhof piece a vehicle of a line of this mode is. */
export const fleetKey = (mode: Line['mode']): InvKey => (mode === 'bus' ? 'bus' : 'train');

/** Pieces the map and the lines hold now (the regional railway's own tracks never count). */
export function usedInv(g: Game): Inv {
  const S = g.s, u = emptyInv();
  for (let i = 0; i < S.ter.length; i++) {
    const ter = S.ter[i], wet = ter === TER.WATER, rock = ter === TER.ROCK, track = S.rail[i] > 0 && !S.rmain[i];
    if (S.road[i] === ROAD.LOCAL && !wet && !rock) u.road++;
    if (S.road[i] === ROAD.MAIN && !wet && !rock) u.main++;
    if (S.road[i] || track) { if (wet) u.bridge++; else if (rock) u.tunnel++; }
    if (track && !wet && !rock) u.rail++;
    if (S.kind[i] === KIND.UNDER) u.bridge++;
    else if (S.kind[i] === KIND.ROUNDABOUT) u.kreisel++;
    else if (S.kind[i] === KIND.LIGHT) u.ampel++;
    if (ter === TER.PARK) u.park++;
    if (S.stop[i] === STOP.STATION) u.station++;
  }
  for (const l of S.lines) u[fleetKey(l.mode)] += l.n;
  for (const b of S.b) if (b.t !== 'house' && b.q >= 0) u.ausbau += b.lvl;
  return u;
}

/**
 * The piece that building road `type` on tile i uses up, or null if it takes none. Upgrading a
 * street to a main road takes a main road piece; on a bridge or in a tunnel that piece covers it.
 */
export function needRoad(g: Game, i: number, type: number): InvKey | null {
  const S = g.s, ter = S.ter[i], dry = ter !== TER.WATER && ter !== TER.ROCK;
  if (S.road[i]) return type === ROAD.MAIN && S.road[i] === ROAD.LOCAL && dry ? 'main' : null;
  return ter === TER.WATER ? 'bridge' : ter === TER.ROCK ? 'tunnel' : type === ROAD.MAIN ? 'main' : 'road';
}

/** The piece a new track on tile i uses up, or null if there is one already. */
export function needRail(g: Game, i: number): InvKey | null {
  const ter = g.s.ter[i];
  return g.s.rail[i] ? null : ter === TER.WATER ? 'bridge' : ter === TER.ROCK ? 'tunnel' : 'rail';
}

/** Adds n pieces of kind k to the Werkhof and tells everyone why. */
export function grant(g: Game, k: InvKey, n: number, why: 'base' | 'vote' | 'cross'): void {
  g.s.yr!.inv[k] += n;
  g.emit({ type: 'grant', item: k, n, why });
}

/** The Werkhof of a new Dorfjahr: what the start village already uses plus the start pieces of the map size. */
export function initInventory(g: Game): void {
  const inv = usedInv(g);
  inv.road += YEAR.start.road[g.s.size];
  inv.park += YEAR.start.park;
  g.s.yr!.inv = inv;
}

/**
 * After an undo, takes vehicles off lines until buses and trains fit the stock again: first off the
 * lines undo brought back (ids not in `before`), then off the others, last line first. A line may
 * end up with none.
 */
export function clampLines(g: Game, before: Set<number>): void {
  const S = g.s, inv = S.yr?.inv;
  if (!inv) return;
  for (const mode of ['bus', 'rail'] as const) {
    const back = S.lines.filter((l) => l.mode === mode).reverse();
    let over = back.reduce((n, l) => n + l.n, 0) - inv[fleetKey(mode)];
    for (const l of [...back.filter((l) => !before.has(l.id)), ...back.filter((l) => before.has(l.id))]) {
      if (over <= 0) break;
      const d = Math.min(l.n, over);
      l.n -= d;
      over -= d;
    }
  }
}
