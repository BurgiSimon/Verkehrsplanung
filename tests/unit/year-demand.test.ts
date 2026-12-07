import { describe, expect, it } from 'vitest';
import { DAY, HOUR, SERVICES, T, YEAR } from '../../src/core/constants';
import { createGame, type Game } from '../../src/core/game';
import type { Building, GameEvent, Pax, Vehicle } from '../../src/core/types';
import { startTripTo } from '../../src/core/people';
import { countClaims, dayStart, dispatch, fulfilPin, pinRate, yearSecond } from '../../src/core/year';
import { connect, give, noFog, yearGame } from './helpers';

/** Plays n sim seconds. */
function play(g: Game, n: number, each?: () => void): void {
  for (let s = 0; s < n; s++) {
    for (let k = 0; k < 30; k++) { g.tick(1 / 30); each?.(); }
    g.flush();
  }
}

/** Sim time of an hour of a day. */
const at = (day: number, hour: number) => dayStart(day) + hour * HOUR;
const bakery = (g: Game): Building => g.s.b.find((b) => b.t === 'bakery')!;
/** Family members on their way: cars of the village (no vans or buses) and people. */
const travellers = (g: Game): (Vehicle | Pax)[] => [...g.cars.filter((c) => c.kind === 'car'), ...g.pax];

/** Every event of the game from now on. */
function events(g: Game): GameEvent[] {
  const out: GameEvent[] = [];
  g.on((e) => out.push(e));
  return out;
}

/** The start village with every home linked to the bakery. */
function village(seed = 4711): [Game, Building] {
  const g = yearGame(seed), bk = bakery(g);
  noFog(g);
  for (const h of g.houses()) connect(g, h, bk);
  return [g, bk];
}

/** A Dorfjahr whose bakery nobody can reach (the starter street is gone), with Geduld switched on. */
function lonely(hard = false): [Game, Building] {
  const g = createGame({ mode: 'year', hard, seed: 4711, mapType: 'river', size: 'S', portrait: false }), S = g.s, bk = bakery(g);
  for (const i of [...S.freeRoads]) g.erase(i);
  g.flush();
  S.tutorial = -1;
  S.time = at(2, 10);
  Object.assign(bk, { acc: 0, pat: 0 });
  return [g, bk];
}

/** A family of quarter 0 with a car, far from the bakery and linked to it by a street of its own. */
function farHome(g: Game, bk: Building): [Building, number[]] {
  const S = g.s, land = g.land[g.I(bk.x, bk.y)];
  const lone = (x: number, y: number) => {
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!g.inb(x + dx, y + dy) || g.bld[g.I(x + dx, y + dy)] >= 0 || S.road[g.I(x + dx, y + dy)]) return false;
    }
    return true;
  };
  for (let i = 0; i < S.ter.length; i++) {
    const x = i % S.cols, y = Math.floor(i / S.cols), d = Math.abs(x - bk.x) + Math.abs(y - bk.y);
    if (d < 8 || d > 10 || !g.freeT(i) || g.land[i] !== land || !lone(x, y)) continue;
    const h = g.addBuilding(x, y, 'house');
    Object.assign(h, { q: 0, pop: 2, cars: 1 });
    return [h, connect(g, h, bk)];
  }
  throw new Error('no room for a far home');
}

describe('year demand: orders', () => {
  it('orders come at the rate of the hour and the age of the place', () => {
    const g = yearGame(4711), bk = bakery(g), S = g.s;
    // the bakery's busy morning, the day it opens
    expect(g.hour()).toBe(7.5);
    expect(pinRate(g, bk)).toBeCloseTo(YEAR.pin.base * (SERVICES.bakery.hours[0][2] / YEAR.pin.peakDiv), 6);
    S.time = at(1, 12);
    expect(pinRate(g, bk)).toBeCloseTo(YEAR.pin.base * YEAR.pin.offPeak * (1 + (YEAR.pin.ramp * (S.time - bk.born)) / DAY), 6);
    // established places get busier, up to a limit
    S.time = at(12, 12);
    expect(pinRate(g, bk)).toBeCloseTo(YEAR.pin.base * YEAR.pin.offPeak * YEAR.pin.rampMax, 6);
  });

  it('a closed place takes no orders', () => {
    const g = yearGame(4711), bk = bakery(g), ev = events(g);
    g.s.time = at(1, 19.5);
    const acc = bk.acc;
    // 19:30 to 04:30: the bakery is closed all the time
    play(g, 60);
    expect(g.hour()).toBeCloseTo(4.5, 1);
    expect([bk.pins, bk.acc, ev.filter((e) => e.type === 'pin').length]).toEqual([0, acc, 0]);
  });

  it('two villages with the same seed get the same orders at the same time', () => {
    const series = () => {
      const [g, bk] = village();
      const out: number[] = [];
      play(g, 300, () => out.push(bk.pins * 1000 + bk.claims));
      return { out, trips: g.s.trips };
    };
    const a = series(), b = series();
    expect(a.out).toEqual(b.out);
    expect(a.out.some((v) => v >= 1000)).toBe(true);
    expect(a.trips).toBe(b.trips);
  });
});

describe('year demand: dispatch by quarter', () => {
  it('sends families of the right quarter to the orders, never from an unlinked home or another quarter', () => {
    const g = yearGame(4711), S = g.s, bk = bakery(g);
    const [a, b, lone] = g.houses();
    noFog(g);
    connect(g, a, bk);
    connect(g, b, bk);
    expect(lone.door).toBe(-1);
    const sent = new Set<number>();
    // travellers already on their way when a home changes quarter set off for the old one
    let earlier = new Set<Vehicle | Pax>();
    const watch = () => { for (const w of travellers(g)) if (w.pin === bk.id && !earlier.has(w)) sent.add(w.home.id); };
    let first = -1;
    play(g, 30, () => { watch(); if (first < 0 && sent.size) first = S.time; });
    expect(first).toBeGreaterThan(0);
    b.q = 1;
    bk.pins = bk.slots;
    sent.clear();
    earlier = new Set(travellers(g));
    play(g, 60, watch);
    expect([...sent]).toEqual([a.id]);
    // nobody ever set off without an order
    expect(travellers(g).every((w) => w.pin !== -1)).toBe(true);
  });

  it('recounts claims every second and sends someone again once the way is back', () => {
    const g = yearGame(4711), S = g.s, bk = bakery(g);
    noFog(g);
    for (const h of g.houses()) h.q = 1;
    const [home, path] = farHome(g, bk);
    bk.pins = 1;
    let car: Vehicle | undefined;
    for (let k = 0; k < 30 * 40 && !car; k++) {
      g.tick(1 / 30);
      car = g.cars.find((c) => c.kind === 'car' && c.pin === bk.id && c.home === home);
    }
    expect(car).toBeDefined();
    yearSecond(g);
    expect(bk.claims).toBe(1);
    // the street is cut while the car is out: it gives up and the order is free again
    const cut = path[path.length - 3];
    expect(g.erase(cut)).toBe(true);
    g.flush();
    expect(car!.dead).toBe(true);
    play(g, 1);
    expect(bk.claims).toBe(0);
    expect(bk.pins).toBe(1);
    // the street is mended: the order is taken up again
    expect(g.placeRoad(cut)).toBe(true);
    g.link(path[path.length - 4], cut);
    g.link(cut, path[path.length - 2]);
    g.flush();
    let again = false;
    play(g, 15, () => { again ||= travellers(g).some((w) => w.pin === bk.id && w.ph === 'out'); });
    expect(again).toBe(true);
    expect(S.trips).toBe(0);
    // the house of the lost car has no wish left over from the classic game
    expect(home.want).toBe(null);
  });

  it('a home with its car at home but no way to the place waits longer before it tries again', () => {
    const g = yearGame(4711), S = g.s, bk = bakery(g);
    noFog(g);
    const lone = g.houses().find((h) => h.door < 0)!;
    for (const h of g.houses()) h.q = 1;
    // a short street of its own that leads nowhere
    const stub = [0, 1, 2, 3].map((d) => g.nb(g.I(lone.x, lone.y), d)).find((i) => i >= 0 && g.freeT(i))!;
    give(g, { road: 1 });
    expect(g.placeRoad(stub)).toBe(true);
    g.flush();
    Object.assign(lone, { q: 0, cars: 1, carsOut: 0 });
    expect(lone.door).toBeGreaterThanOrEqual(0);
    expect(startTripTo(g, lone, bk)).toBe('none');
    bk.pins = 1;
    dispatch(g);
    expect(lone.tryT).toBe(S.time + YEAR.retry.none);
  });

  it('a retry falls due on its sim second, even when the tick sum is a hair short', () => {
    const [g, bk] = village(), S = g.s;
    bk.pins = 1;
    for (const h of g.houses()) h.tryT = S.time + 1e-9;
    dispatch(g);
    expect(g.houses().filter((h) => h.tryT === S.time + YEAR.retry.ok).length).toBe(1);
    expect(bk.claims).toBe(1);
  });
});

describe('year demand: hearts', () => {
  it('a filled order is one heart; a trip home adds none and earns nothing', () => {
    const [g, bk] = village(), S = g.s, ev = events(g);
    let pins = 0;
    g.on((e) => { if (e.type === 'pin') pins++; });
    // 07:30 to 21:00 of the first day
    play(g, 90);
    const hearts = ev.filter((e) => e.type === 'heart');
    expect(hearts.length).toBeGreaterThan(2);
    expect(hearts.every((e) => e.type === 'heart' && e.pay === 0 && e.x === bk.x * T + T / 2)).toBe(true);
    expect([S.trips, S.stats.today.trips, S.yr!.today.hearts]).toEqual([hearts.length, hearts.length, hearts.length]);
    expect(pins - bk.pins).toBe(hearts.length);
    expect(g.houses().reduce((n, h) => n + h.visits, 0)).toBeGreaterThan(0);
    expect([S.money, S.earned, S.level]).toEqual([0, 0, 1]);
    expect(ev.some((e) => e.type === 'coin')).toBe(false);
  });

  it('fulfilPin takes one slip off the board, or gives no heart when the board is empty', () => {
    const [g, bk] = village(), S = g.s, ev = events(g);
    const w = { pin: bk.id } as Vehicle;
    bk.pins = 2;
    fulfilPin(g, bk, w);
    expect([bk.pins, S.trips, S.stats.today.trips, S.yr!.today.hearts, w.pin]).toEqual([1, 1, 1, 1, -2]);
    expect(ev).toEqual([{ type: 'heart', x: bk.x * T + T / 2, y: bk.y * T + 2, pay: 0 }, { type: 'sfx', name: 'trip' }]);
    bk.pins = 0;
    w.pin = bk.id;
    fulfilPin(g, bk, w);
    expect([bk.pins, S.trips, w.pin, ev.length]).toEqual([0, 1, -2, 2]);
  });
});

describe('year demand: Geduld and Ruhetag', () => {
  it('rises while the board is full and falls as orders are filled', () => {
    const [g, bk] = lonely();
    expect(bk.door).toBe(-1);
    bk.pins = bk.slots + 2;
    yearSecond(g);
    const P = YEAR.pat, up = P.rise + 2 * P.over;
    expect(bk.pat).toBeCloseTo(up, 9);
    yearSecond(g);
    expect(bk.pat).toBeCloseTo(2 * up, 9);
    bk.pins = bk.slots - 1;
    yearSecond(g);
    expect(bk.pat).toBeCloseTo(2 * up - P.slow, 9);
    bk.pins = 0;
    for (let k = Math.ceil((2 * up - P.slow) / P.fall); k > 0; k--) yearSecond(g);
    expect(bk.pat).toBe(0);
  });

  it('a full bar is a Ruhetag: the overflow is lost and the place rests', () => {
    const [g, bk] = lonely(), S = g.s, yr = S.yr!, ev = events(g);
    Object.assign(bk, { pins: bk.slots + 2, pat: 0.99 });
    yearSecond(g);
    expect([bk.pins, bk.pat, bk.calm, bk.rests]).toEqual([bk.slots, YEAR.pat.after, S.time + YEAR.calmHours * HOUR, 1]);
    expect([yr.rests, yr.lost, yr.today.rests, yr.today.restAt, yr.ended]).toEqual([1, 2, 1, [bk.id], false]);
    expect(ev).toContainEqual({ type: 'rest', b: bk.id, lost: 2 });
    expect(ev).toContainEqual({ type: 'sfx', name: 'rest' });
  });

  it('takes no orders for two hours after a Ruhetag, and Geduld holds meanwhile', () => {
    const [g, bk] = lonely(), S = g.s, ev = events(g);
    S.time = at(2, 7);
    // an order is nearly due, but not within the second of the Ruhetag
    Object.assign(bk, { pins: bk.slots + 2, pat: 0.99, acc: 1 - 1.5 * pinRate(g, bk) });
    yearSecond(g);
    const { calm, pat, acc } = bk;
    expect(calm).toBeCloseTo(at(2, 9), 6);
    play(g, 13);
    expect(S.time).toBeLessThan(calm);
    expect([ev.filter((e) => e.type === 'pin').length, bk.pins, bk.acc, bk.pat]).toEqual([0, bk.slots, acc, pat]);
    play(g, 10);
    expect(ev.filter((e) => e.type === 'pin').length).toBeGreaterThan(0);
  });

  it('cannot rise in the first minute, during the first coach step or with patience switched off', () => {
    const [g, bk] = lonely(), S = g.s;
    bk.pins = bk.slots + 2;
    S.time = 10 + YEAR.grace - 2;
    yearSecond(g);
    expect(bk.pat).toBe(0);
    S.time = at(2, 10);
    S.tutorial = 0;
    yearSecond(g);
    expect(bk.pat).toBe(0);
    S.tutorial = -1;
    g.noPatience = true;
    yearSecond(g);
    expect(bk.pat).toBe(0);
    g.noPatience = false;
    yearSecond(g);
    expect(bk.pat).toBeGreaterThan(0);
  });

  it('Herausforderung: the first Ruhetag ends the year, and time stands still', () => {
    const [g, bk] = lonely(true), S = g.s, ev = events(g);
    Object.assign(bk, { pins: bk.slots + 2, pat: 0.99 });
    yearSecond(g);
    expect([S.yr!.ended, S.yr!.early]).toEqual([true, true]);
    expect(ev).toContainEqual({ type: 'yearEnd', early: true });
    const t = S.time;
    play(g, 5);
    expect(S.time).toBe(t);
    // playing on moves time again
    S.yr!.cont = true;
    play(g, 1);
    expect(S.time).toBeGreaterThan(t);
    expect(ev.filter((e) => e.type === 'yearEnd').length).toBe(1);
  });

  it('a year played on past a Herausforderung end keeps every place busy and its orders filled', () => {
    const [g, bk] = village(), S = g.s, yr = S.yr!, ev = events(g);
    const cafe = g.placeBuilding('cafe')!;
    Object.assign(cafe, { q: 0, slots: YEAR.slots.base, born: S.time });
    yr.hard = true;
    S.time = at(1, 10);
    Object.assign(bk, { pins: bk.slots + 2, pat: 1 });
    yearSecond(g);
    expect([yr.ended, yr.early, bk.pins]).toEqual([true, true, bk.slots]);
    // «Gemütlich weiterspielen»
    yr.cont = true;
    yr.hard = false;
    const hearts = S.trips, sent = new Set<Vehicle | Pax>();
    play(g, 40, () => { for (const w of travellers(g)) if (w.pin === bk.id) sent.add(w); });
    expect(sent.size).toBeGreaterThan(0);
    expect(S.trips).toBeGreaterThan(hearts);
    expect(ev.some((e) => e.type === 'pin' && e.b === cafe.id)).toBe(true);
  });
});

describe('year demand: nothing else moves', () => {
  it('a whole day has no trips without an order, no guests, commuters or quests, but vans still deliver', () => {
    const [g, bk] = village(), S = g.s, ev = events(g);
    connect(g, g.gate()!, bk);
    bk.stock = 0;
    // guests would come from the second level on, quests once the coach is done
    S.level = 3;
    S.tutorial = -1;
    let stray = 0, guests = 0, vans = 0;
    play(g, DAY, () => {
      for (const w of travellers(g)) {
        if (w.ext) guests++;
        else if (w.pin === -1) stray++;
      }
      vans = Math.max(vans, g.cars.filter((c) => c.kind === 'truck').length);
    });
    expect([stray, guests, S.stats.visitors, S.stats.commutes]).toEqual([0, 0, 0, 0]);
    expect(S.stats.days.length).toBe(1);
    expect([S.quests, ev.filter((e) => e.type === 'quest')]).toEqual([[], []]);
    expect(S.trips).toBeGreaterThan(0);
    expect(vans).toBeGreaterThan(0);
    expect(S.stats.deliveries).toBeGreaterThan(0);
    expect(bk.stock).toBeGreaterThan(0);
    // no money anywhere: hearts without francs and no coins for the vans
    expect(ev.filter((e) => e.type === 'heart' && e.pay !== 0)).toEqual([]);
    expect(ev.filter((e) => e.type === 'coin')).toEqual([]);
    expect(ev).toContainEqual({ type: 'sfx', name: 'delivery' });
    expect([S.money, S.earned]).toEqual([0, 0]);
  });

  it('counts only travellers still on the way out as claims', () => {
    const [g, bk] = village();
    play(g, 20);
    countClaims(g);
    const out = travellers(g).filter((w) => w.pin === bk.id && w.ph === 'out' && !w.dead).length;
    expect(bk.claims).toBe(out);
    for (const b of g.s.b) if (b !== bk) expect(b.claims).toBe(0);
  });
});
