/**
 * The Dorfjahr (year mode): its state, calendar and demand. Destinations collect orders (pins) on
 * a slip board; homes of the same quarter send someone to fill them, and every filled order is a
 * heart. A full board with slips nobody is on the way to wears out the place's patience (Geduld)
 * until it takes a Ruhetag.
 * All randomness of the year comes from `yhash`, so the random sequence of the classic game is never
 * touched.
 */
import { isOpen, isShop } from './buildings';
import {
  DAY, HOUR, INV_KEYS, MAX_HOUSES, QUARTER_COLORS, SEASON_DAYS, SERVICES, SERVICE_TYPES, T, TER, VOTE_POOL, YEAR, type ServiceType,
} from './constants';
import type { Game } from './game';
import { startTripTo } from './people';
import { hash } from './rng';
import type { Building, ChronDay, GameState, Inv, InvKey, Pax, Vehicle, VoteItem, YearState } from './types';
import { grant } from './werkhof';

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

/** The day sim time t falls on (as `Game.dayN`). */
export const dayOf = (t: number): number => Math.floor((t - dayStart(1)) / DAY) + 1;

const cheb = (ax: number, ay: number, bx: number, by: number): number => Math.max(Math.abs(ax - bx), Math.abs(ay - by));

/** A destination of the year village: a service of a quarter. */
const isYearDest = (b: Building): boolean => b.t !== 'house' && b.q >= 0;

// ---------------------------------------------------------------- calendar

/** When level L arrives: on day L, at a time of the village between 09:00 and 14:00. */
export function levelAt(g: Game, L: number): number {
  const C = YEAR.cal;
  return dayStart(L) + (C.levelFrom + C.levelSpan * yhash(g, L, 21)) * HOUR;
}

/** When the Baugespann of level L goes up: at 20:00 the evening before. */
export function stakeAt(L: number): number {
  return dayStart(L - 1) + YEAR.cal.stakeHour * HOUR;
}

/** When the Gemeindeversammlung of day d (from day 2 on) opens: at 06:00. */
export function voteAt(d: number): number {
  return dayStart(d) + YEAR.cal.voteHour * HOUR;
}

/**
 * What the year has planned for this second, in order: a Baugespann, the new level, a vote that
 * opens or is decided by default. A few steps at once catch up after loading. Then a new home may
 * move in.
 */
export function calendar(g: Game): void {
  for (let n = 0; n < 3; n++) if (!calendarStep(g)) break;
  houseSpawnTick(g);
}

/** Takes the first step of the calendar that is due; false if none is. */
function calendarStep(g: Game): boolean {
  const S = g.s, yr = S.yr!, L = S.level + 1;
  // the last evening of the year puts up no poles: what comes after it waits until the village plays on
  if (!yr.stake && S.time >= stakeAt(L) && (L <= YEAR.days || yr.cont) && placeStake(g, L)) return true;
  if (S.time >= levelAt(g, L)) { g.levelUp(); return true; }
  if (!yr.vote && S.time >= voteAt(yr.votes + 2)) { openVote(g); return true; }
  if (yr.vote && S.time >= yr.vote.at + YEAR.cal.voteAutoHours * HOUR) { resolveVote(g, 'a', true); return true; }
  return false;
}

/**
 * Midnight after the last day: the year ends before the next day begins, so the village stays in
 * its last day until it plays on. True if it just ended.
 */
export function yearOver(g: Game): boolean {
  const yr = g.s.yr!;
  if (yr.ended || g.s.time < dayStart(YEAR.days + 1)) return false;
  endYear(g, false);
  return true;
}

// ---------------------------------------------------------------- bounds

/** Widens the bounds to cover a box (clamped to the map); true if they grew. */
function growBounds(g: Game, x0: number, y0: number, x1: number, y1: number): boolean {
  const S = g.s, yr = S.yr!, b = yr.bounds;
  const nb: YearState['bounds'] = [
    Math.max(0, Math.min(b[0], x0)), Math.max(0, Math.min(b[1], y0)),
    Math.min(S.cols - 1, Math.max(b[2], x1)), Math.min(S.rows - 1, Math.max(b[3], y1)),
  ];
  if (nb.every((v, k) => v === b[k])) return false;
  yr.bounds = nb;
  return true;
}

/**
 * The first bounds of a Dorfjahr: a box of the map size's measure around the first destination,
 * widened to the town entrance, the start buildings and the starter street.
 */
export function initBounds(g: Game): void {
  const S = g.s, yr = S.yr!, [a, b] = YEAR.bounds[S.size], [w, h] = S.rows > S.cols ? [b, a] : [a, b];
  const first = S.b.find(isYearDest), [cx, cy] = first ? [first.x, first.y] : S.start;
  const x0 = Math.max(0, Math.min(S.cols - w, cx - (w >> 1))), y0 = Math.max(0, Math.min(S.rows - h, cy - (h >> 1)));
  yr.bounds = [x0, y0, Math.min(S.cols - 1, x0 + w - 1), Math.min(S.rows - 1, y0 + h - 1)];
  for (const o of S.b) growBounds(g, o.x - 1, o.y - 1, o.x + 1, o.y + 1);
  for (const i of S.freeRoads) growBounds(g, i % S.cols, Math.floor(i / S.cols), i % S.cols, Math.floor(i / S.cols));
}

// ---------------------------------------------------------------- quarters, destinations and Baugespann

/** Could a driveway leave tile i: is a side (other than `skip`) grass, trees or a street without tracks, inside the bounds if `fog`? */
function hasDoor(g: Game, i: number, fog: boolean, skip = -1): boolean {
  const S = g.s;
  for (let d = 0; d < 4; d++) {
    const j = g.nb(i, d);
    if (j < 0 || j === skip || g.isStake(j) || (fog && !g.inBounds(j))) continue;
    if (g.freeT(j) || (S.road[j] && !S.rail[j])) return true;
  }
  return false;
}

/** Tiles of the places (buildings other than homes and the entrance) and of the Baugespann. */
function sites(g: Game): [number, number][] {
  const st = g.s.yr!.stake, out = g.s.b.filter((b) => b.t !== 'house' && b.t !== 'gate').map((b): [number, number] => [b.x, b.y]);
  if (st) out.push([st.x, st.y]);
  return out;
}

/** Does tile i touch a building other than a home, or the Baugespann, on one of its four sides? */
function touchesSite(g: Game, i: number): boolean {
  for (let d = 0; d < 4; d++) {
    const j = g.nb(i, d);
    if (j >= 0 && (g.isStake(j) || (g.bld[j] >= 0 && g.s.b[g.bld[j]].t !== 'house'))) return true;
  }
  return false;
}

/** The tile a family gets to from u heading in direction d: the next one, or the one beyond tracks it can cross straight over; -1 if that is not `open`. */
function step(g: Game, open: (i: number) => boolean, u: number, d: number): number {
  const v = g.nb(u, d), w = v >= 0 && g.s.rail[v] && g.crossable(v, d) ? g.nb(v, d) : v;
  return w >= 0 && open(w) ? w : -1;
}

/**
 * Parts of the land families can cross on foot or by car without a bridge or tunnel (ids per tile,
 * -1 elsewhere): land without tracks, a building or the Baugespann, side by side or across tracks
 * where a level crossing could go. Buildings can cut off land the terrain joins.
 */
function reachParts(g: Game): Int32Array {
  const S = g.s, st = S.yr!.stake, si = st ? g.I(st.x, st.y) : -1, part = new Int32Array(S.ter.length).fill(-1), q: number[] = [];
  const open = (i: number) => g.land[i] >= 0 && !S.rail[i] && g.bld[i] < 0 && i !== si;
  let n = 0;
  for (let i = 0; i < part.length; i++) {
    if (part[i] >= 0 || !open(i)) continue;
    part[i] = n;
    q.push(i);
    while (q.length) {
      const u = q.pop()!;
      for (let d = 0; d < 4; d++) {
        const v = step(g, open, u, d);
        if (v >= 0 && part[v] < 0) { part[v] = n; q.push(v); }
      }
    }
    n++;
  }
  return part;
}

/** The parts beside the places of quarter q (by its anchor while it has none): where its homes and next places may go. */
function quarterParts(g: Game, reach: Int32Array, q: number): Set<number> {
  const S = g.s, out = new Set<number>(), Q = S.yr!.quarters.find((x) => x.k === q);
  const add = (i: number) => {
    for (const j of [i, g.nb(i, 0), g.nb(i, 1), g.nb(i, 2), g.nb(i, 3)]) if (j >= 0 && reach[j] >= 0) out.add(reach[j]);
  };
  for (const D of S.b) if (isYearDest(D) && D.q === q) add(g.I(D.x, D.y));
  if (!out.size && Q) add(g.I(Q.ax, Q.ay));
  return out;
}

/** Would a building on tile i cut its part in two (land beside it no longer reaching the rest)? */
function cuts(g: Game, reach: Int32Array, i: number): boolean {
  const open = (j: number) => j !== i && reach[j] >= 0;
  const near = [0, 1, 2, 3].map((d) => step(g, open, i, d)).filter((j) => j >= 0);
  if (near.length < 2) return false;
  const seen = new Set([near[0]]), q = [near[0]];
  let left = near.length - 1;
  for (let k = 0; k < q.length; k++) {
    for (let d = 0; d < 4; d++) {
      const v = step(g, open, q[k], d);
      if (v < 0 || seen.has(v)) continue;
      if (near.includes(v) && --left === 0) return false;
      seen.add(v);
      q.push(v);
    }
  }
  return true;
}

/** Tiles near a new anchor i, on its part, where a home could stand beside the place without cutting the land. */
function homeRoom(g: Game, reach: Int32Array, i: number): number {
  const S = g.s, x = i % S.cols, y = Math.floor(i / S.cols), r = YEAR.quarter.pad;
  let n = 0;
  for (let v = Math.max(1, y - r); v <= Math.min(S.rows - 2, y + r); v++) {
    for (let u = Math.max(1, x - r); u <= Math.min(S.cols - 2, x + r); u++) {
      const j = g.I(u, v);
      if (reach[j] !== reach[i] || Math.abs(u - x) + Math.abs(v - y) < 2 || !g.freeT(j) || touchesSite(g, j)) continue;
      if (hasDoor(g, j, false, i) && !cuts(g, reach, j)) n++;
    }
  }
  return n;
}

/**
 * Where quarter k is founded: free land just beyond the fog (anywhere once the bounds cover the
 * map) with room for the homes of a place and not cutting the land in two, apart from the other
 * quarters and places, at a distance from the start that grows with k. The spacing is relaxed step
 * by step, then land inside the bounds may do, and only then any free land; -1 if there is none.
 */
export function pickAnchor(g: Game, k: number): number {
  const S = g.s, yr = S.yr!, Q = YEAR.quarter, E = Q.edge, [x0, y0, x1, y1] = yr.bounds, [sx, sy] = S.start;
  const covered = x0 <= E && y0 <= E && x1 >= S.cols - 1 - E && y1 >= S.rows - 1 - E;
  const marks = [...yr.quarters.map((q): [number, number] => [q.ax, q.ay]), ...sites(g)], reach = reachParts(g);
  const best = (lo: number, hi: number, sep: number, strict: boolean): number => {
    let bi = -1, bs = Infinity;
    for (let y = E; y <= S.rows - 1 - E; y++) for (let x = E; x <= S.cols - 1 - E; x++) {
      const i = g.I(x, y), out = Math.max(x0 - x, x - x1, y0 - y, y - y1, 0);
      if (out < lo || out > hi || g.land[i] < 0 || !g.freeT(i) || g.isStake(i) || !hasDoor(g, i, false) || wallsIn(g, i)) continue;
      if (marks.some(([mx, my]) => cheb(x, y, mx, my) < sep)) continue;
      // later quarters lie further out: the first one about 5 tiles from the start, then 3 more each
      const sc = Math.abs(cheb(x, y, sx, sy) - (5 + 3 * k)) + 3 * yhash(g, i, 25 + k);
      if (sc < bs && (!strict || (!cuts(g, reach, i) && homeRoom(g, reach, i) >= YEAR.house.max))) { bs = sc; bi = i; }
    }
    return bi;
  };
  for (const strict of [true, false]) {
    for (const lo of covered ? [0] : [1, 0]) {
      for (let s = Q.sep[S.size]; s >= Q.sepMin; s--) {
        const i = best(lo, Q.ring, s, strict);
        if (i >= 0) return i;
      }
    }
    const i = best(0, 0, 0, strict);
    if (i >= 0) return i;
  }
  return -1;
}

/**
 * A tile for a new place of quarter q at level L: near the quarter's anchor, on land that reaches
 * its places with no water, rock or building in the way, with room for a driveway that walls in no
 * home, apart from the other places and not wall to wall with one; -1 if there is none. Only if
 * not `strict` may it cut that land in two and stand a tile closer to other places.
 */
export function pickDestTile(g: Game, q: number, L: number, strict = true): number {
  const S = g.s, Q = S.yr!.quarters.find((x) => x.k === q);
  if (!Q) return -1;
  const reach = reachParts(g), parts = quarterParts(g, reach, q), D = YEAR.dest, marks = sites(g);
  // as a last resort anywhere on that land
  for (const r of [D.radius, D.radiusMax, Math.max(S.cols, S.rows)]) {
    let bi = -1, bs = Infinity;
    for (let y = Math.max(1, Q.ay - r); y <= Math.min(S.rows - 2, Q.ay + r); y++) {
      for (let x = Math.max(1, Q.ax - r); x <= Math.min(S.cols - 2, Q.ax + r); x++) {
        const i = g.I(x, y);
        if (!parts.has(reach[i]) || !g.freeT(i) || !hasDoor(g, i, false) || touchesSite(g, i) || wallsIn(g, i)) continue;
        if (marks.some(([mx, my]) => cheb(x, y, mx, my) < (strict ? D.gap : D.gap - 1))) continue;
        const sc = cheb(x, y, Q.ax, Q.ay) + 2 * yhash(g, i, 27 + L);
        if (sc < bs && !(strict && cuts(g, reach, i))) { bs = sc; bi = i; }
      }
    }
    if (bi >= 0) return bi;
  }
  return -1;
}

/** Quarters in the order they get the next place: the fewest places first, then the most homes per place, then the oldest. */
function leanQuarters(g: Game): number[] {
  const S = g.s, count = (k: number, home: boolean) => S.b.filter((b) => b.q === k && (home ? b.t === 'house' : isYearDest(b))).length;
  const qs = S.yr!.quarters.map(({ k }) => {
    const d = count(k, false);
    return { k, d, r: d ? count(k, true) / d : Infinity };
  });
  return qs.sort((a, b) => a.d - b.d || b.r - a.r || a.k - b.k).map((q) => q.k);
}

/** What opens at level L: the services in their fixed order up to level 9, then one the village has fewest of. */
function destType(g: Game, L: number): ServiceType {
  if (L <= SERVICE_TYPES.length) return SERVICE_TYPES[L - 1];
  const count = (t: ServiceType) => g.s.b.filter((b) => b.t === t && b.q >= 0).length;
  const low = Math.min(...SERVICE_TYPES.map(count)), few = SERVICE_TYPES.filter((t) => count(t) === low);
  return few[Math.floor(yhash(g, L, 23) * few.length)];
}

/**
 * Puts up the Baugespann of level L: on the anchor of a new quarter, or by the quarter with the
 * fewest places that has room. The first place on land the start cannot reach over land brings
 * bridge or tunnel pieces at once, and the next vote must offer more of them. False if there is no
 * room anywhere.
 */
export function placeStake(g: Game, L: number): boolean {
  const S = g.s, yr = S.yr!, Q = YEAR.quarter, P = YEAR.bounds.stakePad;
  const fresh = (Q.levels as readonly number[]).includes(L) && yr.quarters.length < QUARTER_COLORS.length && !(L > YEAR.days && S.size === 'S');
  let q = yr.quarters.length, i = fresh ? pickAnchor(g, q) : -1;
  if (!fresh) {
    // a quarter whose land is full leaves the place to the next one; cutting land in two is the last resort
    const order = leanQuarters(g);
    for (const strict of [true, false]) {
      for (const k of order) {
        i = pickDestTile(g, k, L, strict);
        if (i >= 0) { q = k; break; }
      }
      if (i >= 0) break;
    }
  }
  if (i < 0) return false;
  const x = i % S.cols, y = Math.floor(i / S.cols), t = destType(g, L);
  let grew = false;
  if (fresh) {
    yr.quarters.push({ k: q, ax: x, ay: y, born: L });
    grew = growBounds(g, x - Q.pad, y - Q.pad, x + Q.pad, y + Q.pad);
    yr.today.q = q;
  }
  yr.stake = { x, y, t, q, at: levelAt(g, L) };
  grew = growBounds(g, x - P, y - P, x + P, y + P) || grew;
  g.emit({ type: 'stake', x, y, t, q });
  if (grew) g.emit({ type: 'bounds' });
  g.emit({ type: 'sfx', name: 'stake' });
  g.emit({ type: 'invalidate', tiles: [i] });
  const part = g.land[i];
  if (part !== g.land[g.I(S.start[0], S.start[1])] && !S.b.some((b) => isYearDest(b) && g.land[g.I(b.x, b.y)] === part)) {
    // the kind of the shorter way to the start's land, and enough pieces for it
    const bridges = crossNeed(g, i, TER.WATER), tunnels = crossNeed(g, i, TER.ROCK), need = Math.min(bridges, tunnels);
    const kind = need === Infinity ? (g.regionA()[i] ? 'tunnel' : 'bridge') : bridges <= tunnels ? 'bridge' : 'tunnel';
    grant(g, kind, need === Infinity ? YEAR.cross : Math.max(YEAR.cross, need), 'cross');
    yr.needCross = kind;
  }
  return true;
}

/**
 * Bridge (over water) or tunnel (through rock) pieces a street from tile i to the start's land
 * needs at least, the other kind of ground blocking the way; Infinity if there is no such way.
 */
function crossNeed(g: Game, i: number, over: number): number {
  const S = g.s, home = g.land[g.I(S.start[0], S.start[1])], cost = new Array<number>(S.ter.length).fill(Infinity), q: number[][] = [[i]];
  cost[i] = 0;
  for (let c = 0; c < q.length; c++) {
    // a 0-1 search: land and streets are free, each tile of `over` is a piece
    for (const u of q[c] ?? []) {
      if (cost[u] !== c) continue;
      if (g.land[u] === home) return c;
      for (let d = 0; d < 4; d++) {
        const v = g.nb(u, d);
        if (v < 0 || g.bld[v] >= 0) continue;
        const w = S.road[v] || g.land[v] >= 0 ? 0 : S.ter[v] === over ? 1 : Infinity;
        if (c + w < cost[v]) { cost[v] = c + w; (q[c + w] ??= []).push(v); }
      }
    }
  }
  return Infinity;
}

/**
 * The new level of the Dorfjahr (one a day): the place under the Baugespann opens, a new quarter
 * gets its first homes at once, and at some levels the fog draws back all round.
 */
export function yearLevelUp(g: Game): void {
  const S = g.s, yr = S.yr!, L = ++S.level, P = YEAR.bounds.stakePad;
  // a level due before its poles went up (catching up)
  if (!yr.stake) placeStake(g, L);
  const st = yr.stake;
  yr.stake = null;
  let added: ServiceType | null = null, grew = false, founded = false;
  if (st) {
    // something may have come to stand under the poles meanwhile (an undo): the place goes elsewhere
    const at = g.I(st.x, st.y);
    let i = g.freeT(at) ? at : pickDestTile(g, st.q, L);
    if (i < 0) i = pickDestTile(g, st.q, L, false);
    if (i !== at) g.emit({ type: 'invalidate', tiles: [at] });
    if (i >= 0) {
      const D = g.addBuilding(i % S.cols, Math.floor(i / S.cols), st.t);
      Object.assign(D, { q: st.q, slots: YEAR.slots.base, born: S.time, acc: YEAR.pin.firstAcc });
      yr.today.dest.push(D.id);
      added = st.t;
      grew = growBounds(g, D.x - P, D.y - P, D.x + P, D.y + P);
      founded = yr.quarters.some((q) => q.k === st.q && q.born === L);
      if (founded) {
        for (let n = 0; n < YEAR.house.newQuarter; n++) placeYearHouse(g, st.q);
        g.emit({ type: 'quarter', q: st.q });
      }
    }
  }
  if ((YEAR.bounds.grow as readonly number[]).includes(L)) {
    const [x0, y0, x1, y1] = yr.bounds, by = YEAR.bounds.growBy;
    grew = growBounds(g, x0 - by, y0 - by, x1 + by, y1 + by) || grew;
  }
  if (grew) g.emit({ type: 'bounds' });
  g.netDirty = true;
  g.emit({ type: 'level', level: L, added, across: false, work: false });
  g.emit({ type: 'sfx', name: founded ? 'quarter' : 'level' });
}

// ---------------------------------------------------------------- homes

/** Homes quarter q should have by now: two per place, and one more for every second day the place has been open, up to five. */
export function houseTarget(g: Game, q: number): number {
  const S = g.s, H = YEAR.house;
  let n = 0;
  for (const D of S.b) if (isYearDest(D) && D.q === q) n += Math.min(H.max, H.base + Math.floor(((S.time - D.born) / DAY) * H.perDay));
  return n;
}

/** Every daytime second counts down to the next home, which goes to the quarter furthest behind its target. */
export function houseSpawnTick(g: Game): void {
  const S = g.s, yr = S.yr!, H = YEAR.house, h = g.hour();
  if (h < H.from || h >= H.to) return;
  yr.hT -= 1;
  if (yr.hT > 0) return;
  yr.hT = H.idle;
  if (g.houses().length >= MAX_HOUSES[S.size]) return;
  const homes = (k: number) => S.b.filter((b) => b.t === 'house' && b.q === k).length;
  const behind = yr.quarters.map(({ k }) => ({ k, d: houseTarget(g, k) - homes(k) })).filter((x) => x.d > 0);
  behind.sort((a, b) => b.d - a.d || a.k - b.k);
  // a quarter without room waits; the next one behind gets the home
  for (const { k } of behind) if (placeYearHouse(g, k)) { yr.hT = H.every; return; }
}

/** Would a building on tile i take the last free side of a neighbouring building that has no street yet? */
function wallsIn(g: Game, i: number): boolean {
  for (let d = 0; d < 4; d++) {
    const j = g.nb(i, d), b = j >= 0 && g.bld[j] >= 0 ? g.s.b[g.bld[j]] : null;
    if (b && b.door < 0 && !hasDoor(g, j, true, i)) return true;
  }
  return false;
}

/** The best tile for a home on the `parts` around (tx, ty): close by, a little scattered, with room for a driveway, not cutting the land in two. */
function homeTile(g: Game, reach: Int32Array, parts: Set<number>, tx: number, ty: number, n: number): number {
  const S = g.s, H = YEAR.house;
  for (const r of [H.radius, H.radiusMax]) {
    let bi = -1, bs = Infinity;
    for (let y = Math.max(1, ty - r); y <= Math.min(S.rows - 2, ty + r); y++) {
      for (let x = Math.max(1, tx - r); x <= Math.min(S.cols - 2, tx + r); x++) {
        const i = g.I(x, y);
        if (!g.inBounds(i) || !g.freeT(i) || !parts.has(reach[i])) continue;
        if (touchesSite(g, i) || !hasDoor(g, i, true) || wallsIn(g, i)) continue;
        const sc = cheb(x, y, tx, ty) + 1.5 * yhash(g, i, 33 + n);
        if (sc < bs && !cuts(g, reach, i)) { bs = sc; bi = i; }
      }
    }
    if (bi >= 0) return bi;
  }
  return -1;
}

/**
 * A new home of quarter q, by the quarter's place with the fewest of its homes around (from day 5
 * now and then by another quarter's anchor, which makes traffic across the village). Only inside
 * the bounds, on land that reaches a place of its quarter with no water, rock or building in the
 * way, so its orders can always be reached.
 */
export function placeYearHouse(g: Game, q: number): Building | null {
  const S = g.s, yr = S.yr!, H = YEAR.house, n = g.houses().length;
  const dests = S.b.filter((b) => isYearDest(b) && b.q === q);
  if (!dests.length) return null;
  const reach = reachParts(g), parts = quarterParts(g, reach, q);
  const around = (D: Building) => S.b.filter((b) => b.t === 'house' && b.q === q && cheb(b.x, b.y, D.x, D.y) <= H.radius).length;
  const own = dests.reduce((a, b) => (around(b) < around(a) ? b : a));
  const others = yr.quarters.filter((x) => x.k !== q);
  const far = g.dayN() >= H.farFrom && others.length && yhash(g, n, 31) < H.far ? others[Math.floor(yhash(g, n, 32) * others.length)] : null;
  let i = far ? homeTile(g, reach, parts, far.ax, far.ay, n) : -1;
  if (i < 0) i = homeTile(g, reach, parts, own.x, own.y, n);
  if (i < 0) return null;
  const b = g.addBuilding(i % S.cols, Math.floor(i / S.cols), 'house');
  Object.assign(b, { q, c: QUARTER_COLORS[q], cars: Math.max(1, b.cars), tryT: S.time + 2 });
  g.netDirty = true;
  g.emit({ type: 'invalidate', tiles: [i] });
  g.emit({ type: 'puff', x: b.x * T + T / 2, y: b.y * T + T / 2, color: b.c });
  return b;
}

// ---------------------------------------------------------------- Gemeindeversammlung

/** A slip for an item of the vote pool. */
const slip = (p: (typeof VOTE_POOL)[number]): VoteItem => (p.plus ? { item: p.item, n: p.n, plus: { ...p.plus } } : { item: p.item, n: p.n });

/**
 * The Gemeindeversammlung of the day: road pieces for the village, and two different slips to choose
 * from. Slip A must be the bridge or tunnel pieces a stake across the water asked for, and the third
 * vote offers a Kreisel if none was offered yet.
 */
export function openVote(g: Game): void {
  const S = g.s, yr = S.yr!, day = g.dayN(), base = YEAR.voteRoad[S.size];
  grant(g, 'road', base, 'base');
  const pool = VOTE_POOL.filter((p) => day >= p.from && (!p.needs || S.ter.includes(p.needs === 'water' ? TER.WATER : TER.ROCK)));
  const draw = (item: InvKey | '', k: number) => {
    const rest = pool.filter((p) => p.item !== item);
    return slip(rest[Math.floor(yhash(g, day, k) * rest.length)]);
  };
  let a = draw('', 11), b = draw(a.item, 12);
  if (yr.needCross) {
    a = { item: yr.needCross, n: YEAR.cross };
    if (b.item === a.item) b = draw(a.item, 13);
  }
  if (!yr.offered.includes('kreisel') && yr.votes === 2 && a.item !== 'kreisel') b = slip(VOTE_POOL.find((p) => p.item === 'kreisel')!);
  yr.vote = { day, a, b, base, at: S.time };
  for (const it of [a.item, b.item]) if (!yr.offered.includes(it)) yr.offered.push(it);
  g.emit({ type: 'vote', vote: yr.vote });
  g.emit({ type: 'sfx', name: 'bell' });
}

/** The village has chosen (or after two hours without an answer took slip A): the pieces go to the Werkhof. */
export function resolveVote(g: Game, pick: 'a' | 'b', auto: boolean): void {
  const yr = g.s.yr!, v = yr.vote;
  if (!v) return;
  const it = v[pick];
  grant(g, it.item, it.n, 'vote');
  for (const k of INV_KEYS) {
    const extra = it.plus?.[k];
    if (extra) grant(g, k, extra, 'vote');
  }
  if (yr.needCross && v.a.item === yr.needCross) yr.needCross = '';
  yr.today.pick = it.item;
  yr.votes++;
  yr.vote = null;
  g.emit({ type: 'voted', item: it.item, n: it.n, auto });
  g.emit({ type: 'sfx', name: 'stamp' });
}

// ---------------------------------------------------------------- chronicle and status

/** Writes today into the chronicle, over an entry of the same day (an early end wrote that one). */
function recordDay(yr: YearState): void {
  const n = yr.chron.length;
  if (n && yr.chron[n - 1].day === yr.today.day) yr.chron[n - 1] = yr.today;
  else yr.chron.push(yr.today);
}

/** Midnight: the day goes into the chronicle and day `day` begins. */
export function closeDay(g: Game, day: number): void {
  const yr = g.s.yr!;
  recordDay(yr);
  yr.today = emptyChronDay(day);
}

/** Stars of a year: three without a Ruhetag, two with a few, else one; none for a Herausforderung ended early. */
export function yearStars(S: GameState): number {
  const yr = S.yr!, St = YEAR.stars;
  return yr.early ? 0 : yr.rests <= St.three ? 3 : yr.rests <= St.two ? 2 : 1;
}

/** One day of the Jahresband. */
export interface BandCell {
  day: number;
  season: number;
  done: boolean;
  now: boolean;
  /** How much of the day has passed, 0–1. */
  p: number;
  /** The (next) Gemeindeversammlung is on this day. */
  vote: boolean;
  /** The place under the Baugespann opens on this day. */
  stake: boolean;
  /** Quarter founded on this day, or -1. */
  quarter: number;
}

/** Where the Dorfjahr stands, for the HUD. */
export interface YearStatus {
  day: number;
  dayInYear: number;
  yearN: number;
  season: number;
  hearts: number;
  rests: number;
  hard: boolean;
  free: Inv;
  inv: Inv;
  nextVoteDay: number;
  nextStake: { day: number; t: ServiceType; q: number } | null;
  nextQuarterDay: number | null;
  band: BandCell[];
}

/** The state of the Dorfjahr: its day, hearts and pieces, what comes next, and the 12 days of the current year. */
export function yearStatus(g: Game): YearStatus {
  const S = g.s, yr = S.yr!, day = g.dayN(), N = YEAR.days, first = Math.floor((day - 1) / N) * N;
  const free = emptyInv();
  for (const k of INV_KEYS) free[k] = g.free(k);
  const nextVoteDay = yr.votes + 2 + (yr.vote ? 1 : 0), voteDay = yr.vote?.day ?? nextVoteDay;
  const st = yr.stake, stakeDay = st ? dayOf(st.at) : -1;
  // a quarter whose poles are up already, else the next level that founds one
  const pending = yr.quarters.find((q) => q.born > S.level);
  const nextQuarterDay = pending?.born ?? (yr.quarters.length < QUARTER_COLORS.length
    ? YEAR.quarter.levels.find((L) => L > S.level && !(L > N && S.size === 'S')) ?? null : null);
  const band = Array.from({ length: N }, (_, k): BandCell => {
    const d = first + k + 1;
    return {
      day: d, season: Math.floor((d - 1) / SEASON_DAYS) % 4, done: d < day, now: d === day,
      p: d < day ? 1 : d > day ? 0 : Math.min(1, (S.time - dayStart(d)) / DAY),
      vote: d === voteDay, stake: d === stakeDay,
      quarter: yr.quarters.find((q) => q.born === d)?.k ?? (d === nextQuarterDay ? yr.quarters.length : -1),
    };
  });
  return {
    day, dayInYear: ((day - 1) % N) + 1, yearN: Math.floor((day - 1) / N) + 1, season: g.season(), hearts: S.trips,
    rests: yr.rests, hard: yr.hard, free, inv: { ...yr.inv }, nextVoteDay, nextQuarterDay, band,
    nextStake: st ? { day: stakeDay, t: st.t, q: st.q } : null,
  };
}

// ---------------------------------------------------------------- orders, Geduld and dispatch

/**
 * One sim second of the Dorfjahr: the calendar moves on, claims are recounted, open destinations
 * collect orders, families set off, and only then does Geduld look at the boards, so a new slip
 * that someone sets off for at once never counts as waiting.
 */
export function yearSecond(g: Game): void {
  const S = g.s, yr = S.yr!, h = g.hour();
  calendar(g);
  if (yr.ended && !yr.cont) return;
  // the worst jam of the day, for the chronicle
  let jam = 0;
  for (const v of g.heat) if (v > jam) jam = v;
  yr.today.jam = Math.max(yr.today.jam, Math.round(jam * 10) / 10);
  countClaims(g);
  const open: Building[] = [];
  for (const D of S.b) {
    if (!isYearDest(D)) continue;
    if (!isOpen(D.t, h)) { patienceClosed(D); continue; }
    open.push(D);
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
  }
  dispatch(g);
  for (const D of open) {
    patience(g, D);
    // a Herausforderung that has just ended stops here; a year played on keeps going
    if (yr.ended && !yr.cont) return;
  }
}

/**
 * Orders per sim second at an open destination: more in its busy hours, and more as it gets
 * established. Each map size has its own factor, so that small, medium and large villages are about
 * as demanding (on larger maps the quarters lie further apart and trips take longer).
 */
export function pinRate(g: Game, D: Building): number {
  const h = g.hour(), P = YEAR.pin;
  let w = P.offPeak;
  if (isShop(D.t)) for (const [a, b, x] of SERVICES[D.t].hours) if (h >= a && h < b) w = x / P.peakDiv;
  return P.base * P.size[g.s.size] * w * Math.min(P.rampMax, 1 + (P.ramp * (g.s.time - D.born)) / DAY);
}

/**
 * Travellers on their way to fill an order, per destination. Someone who has arrived and waits in
 * the queue still counts: the slip comes off the board when they are served.
 */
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
 * Geduld of an open destination, looked at once the families of the second have set off. It rises
 * only while the board is full and at least one slip still has nobody on the way to it (the slip
 * shows unfolded: the place has no driveway, or no family of its quarter could set off), faster for
 * each slip above the slots that nobody is on the way to (the travellers take the oldest slips;
 * slips with a family on the way are the player's work done, so they neither count as overflow nor
 * wear out patience). While the board is full and every slip has a traveller on the way, Geduld
 * holds. With a free slot it falls again (slowly with just one). A full bar is a Ruhetag. It cannot
 * rise in the first minute, during the first coach step, during a Ruhetag, in the first seconds
 * after a village is loaded (its travellers set off again first) or in end-to-end tests that switch
 * it off.
 */
export function patience(g: Game, D: Building): void {
  const S = g.s, P = YEAR.pat;
  const noRise = g.noPatience || S.time < GRACE_END || S.time < g.settle || S.tutorial === 0 || S.time < D.calm;
  if (D.pins < D.slots) D.pat = Math.max(0, D.pat - (D.pins === D.slots - 1 ? P.slow : P.fall));
  else if (D.pins > D.claims && !noRise) D.pat += P.rise + P.over * (D.pins - Math.max(D.slots, D.claims));
  if (D.pat >= 1) ruhetag(g, D);
}

/** A closed destination takes no orders, and its Geduld drains at the normal rate, so it opens again rested. */
export function patienceClosed(D: Building): void {
  D.pat = Math.max(0, D.pat - YEAR.pat.fall);
}

/**
 * The place has had enough: it takes slips nobody is on the way to off its board until `pat.clear`
 * slots are free again, and all of them are lost. Slips a traveller is already on the way to stay,
 * so every family underway still fills one and earns its heart, and the claims never outnumber the
 * slips (as dispatch also ensures). Geduld drops to half and no new orders come for a while.
 */
export function ruhetag(g: Game, D: Building): void {
  const S = g.s, yr = S.yr!;
  countClaims(g);
  const keep = Math.min(D.pins, Math.max(0, D.slots - YEAR.pat.clear, D.claims)), lost = D.pins - keep;
  D.pins = keep;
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

/**
 * The year is over (early: the Herausforderung ended with the first Ruhetag). A day the year ends
 * in goes into the chronicle as it stands; the badges of the year are given at once, as time stops.
 */
export function endYear(g: Game, early: boolean): void {
  const yr = g.s.yr!;
  if (yr.ended) return;
  yr.ended = true;
  yr.early = early;
  if (yr.today.day <= YEAR.days) recordDay(yr);
  g.emit({ type: 'yearEnd', early });
  g.awardBadges();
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
