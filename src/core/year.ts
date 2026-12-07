/**
 * The Dorfjahr (year mode): its state, calendar and demand. Destinations collect orders (pins) on
 * a slip board; homes of the same quarter send someone to fill them, and every filled order is a
 * heart. A board that stays full wears out the place's patience (Geduld) until it takes a Ruhetag.
 * All randomness of the year comes from `yhash`, so the random sequence of the classic game is never
 * touched.
 */
import { isOpen, isShop } from './buildings';
import { DAY, HOUR, INV_KEYS, SERVICES, T, YEAR } from './constants';
import type { Game } from './game';
import { startTripTo } from './people';
import { hash } from './rng';
import type { Building, ChronDay, Inv, Pax, Vehicle, YearState } from './types';

/** A new game starts at 07:30; Geduld cannot rise until the grace period after that is over. */
const GRACE_END = (DAY * 1.5) / 24 + YEAR.grace;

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

// ---------------------------------------------------------------- orders, Geduld and dispatch

/** A destination of the year village: a service of a quarter. */
const isYearDest = (b: Building): boolean => b.t !== 'house' && b.q >= 0;

/** One sim second of the Dorfjahr: claims are recounted, open destinations collect orders and patience, then families set off. */
export function yearSecond(g: Game): void {
  const S = g.s, h = g.hour();
  countClaims(g);
  for (const D of S.b) {
    if (!isYearDest(D) || !isOpen(D.t, h)) continue;
    // after a Ruhetag the place takes no new orders for a while
    if (S.time >= D.calm) {
      D.acc += pinRate(g, D);
      while (D.acc >= 1) {
        D.acc -= 1;
        if (D.pins < D.slots + YEAR.pin.overCap) {
          D.pins++;
          g.emit({ type: 'pin', b: D.id });
        }
      }
    }
    patience(g, D);
    // a Herausforderung that has just ended stops here; a year played on keeps going
    if (S.yr!.ended && !S.yr!.cont) return;
  }
  dispatch(g);
}

/** Orders per sim second at an open destination: more in its busy hours, and more as it gets established. */
export function pinRate(g: Game, D: Building): number {
  const h = g.hour(), P = YEAR.pin;
  let w = P.offPeak;
  if (isShop(D.t)) for (const [a, b, x] of SERVICES[D.t].hours) if (h >= a && h < b) w = x / P.peakDiv;
  return P.base * w * Math.min(P.rampMax, 1 + (P.ramp * (g.s.time - D.born)) / DAY);
}

/** Travellers on their way to fill an order, per destination. */
export function countClaims(g: Game): void {
  const S = g.s;
  for (const b of S.b) b.claims = 0;
  const claim = (w: Vehicle | Pax) => {
    if (w.pin >= 0 && w.ph === 'out' && !w.dead && S.b[w.pin]) S.b[w.pin].claims++;
  };
  for (const c of g.cars) claim(c);
  for (const p of g.pax) claim(p);
}

/**
 * Geduld of an open destination: it rises while the board is full (faster with overflow) and falls
 * again as orders are filled. A full bar is a Ruhetag. It cannot rise in the first minute, during the
 * first coach step, during a Ruhetag or in end-to-end tests that switch it off.
 */
export function patience(g: Game, D: Building): void {
  const S = g.s, P = YEAR.pat;
  const noRise = g.noPatience || S.time < GRACE_END || S.tutorial === 0 || S.time < D.calm;
  if (D.pins >= D.slots) { if (!noRise) D.pat += P.rise + P.over * (D.pins - D.slots); }
  else D.pat = Math.max(0, D.pat - (D.pins === D.slots - 1 ? P.slow : P.fall));
  if (D.pat >= 1) ruhetag(g, D);
}

/** The place has had enough: orders above the slots are lost, Geduld drops to half and it rests for a while. */
export function ruhetag(g: Game, D: Building): void {
  const S = g.s, yr = S.yr!, lost = Math.max(0, D.pins - D.slots);
  D.pins -= lost;
  D.pat = YEAR.pat.after;
  D.calm = S.time + YEAR.calmHours * HOUR;
  D.rests++;
  yr.rests++;
  yr.lost += lost;
  yr.today.rests++;
  if (yr.today.restAt.length < 10) yr.today.restAt.push(D.id);
  g.emit({ type: 'rest', b: D.id, lost });
  g.emit({ type: 'sfx', name: 'rest' });
  if (yr.hard) endYear(g, true);
}

/** The year is over (early: the Herausforderung ended with the first Ruhetag). */
export function endYear(g: Game, early: boolean): void {
  const yr = g.s.yr!;
  if (yr.ended) return;
  yr.ended = true;
  yr.early = early;
  g.emit({ type: 'yearEnd', early });
}

/**
 * Sends families to the open orders: destinations with the most unclaimed orders first, each served
 * by the nearest homes of its own quarter, at most a couple of trips per destination and second.
 */
export function dispatch(g: Game): void {
  const S = g.s, h = g.hour(), P = YEAR.pin;
  const open = (D: Building) => D.pins - D.claims;
  const dests = S.b.filter((D) => isYearDest(D) && D.door >= 0 && open(D) > 0 && isOpen(D.t, h));
  if (!dests.length) return;
  dests.sort((a, b) => open(b) - open(a) || a.id - b.id);
  // someone is at home, and the family has not just tried (half a second of slack, because the sim
  // seconds are sums of ticks and may fall a hair short of the retry time)
  const ready = (b: Building) => b.door >= 0 && b.out < b.pop && S.time >= b.tryT - 0.5;
  const homes = S.b.filter((b) => b.t === 'house' && b.q >= 0 && ready(b));
  for (const D of dests) {
    const near = homes.filter((b) => b.q === D.q);
    if (!near.length) continue;
    const dist = (b: Building) => Math.abs(b.x - D.x) + Math.abs(b.y - D.y);
    near.sort((a, b) => dist(a) - dist(b) || a.id - b.id);
    const want = Math.min(open(D), P.perSecond);
    let sent = 0, tries = 0;
    for (const b of near) {
      if (sent >= want || tries >= P.tries) break;
      // a home may already have sent someone to another destination this second
      if (!ready(b)) continue;
      tries++;
      const r = startTripTo(g, b, D);
      if (r === 'ok') { sent++; D.claims++; }
      b.tryT = S.time + YEAR.retry[r];
    }
  }
}

/** A traveller with an order arrived: the slip comes off the board and the village gains a heart (none if the order is gone). */
export function fulfilPin(g: Game, d: Building, w: Vehicle | Pax): void {
  const S = g.s;
  w.pin = -2;
  if (d.pins <= 0) return;
  d.pins--;
  S.trips++;
  S.stats.today.trips++;
  S.yr!.today.hearts++;
  g.emit({ type: 'heart', x: d.x * T + T / 2, y: d.y * T + 2, pay: 0 });
  g.emit({ type: 'sfx', name: 'trip' });
}
