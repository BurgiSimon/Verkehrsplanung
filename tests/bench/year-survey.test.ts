/**
 * Dorfjahr survey (not part of `npm test`; run with `npm run survey`).
 * Plays 15 years "like a hurried player" with Geduld on and prints one row per run, plus a line
 * that checks the calibration targets. The player skips the tutorial, takes slip A of every vote
 * and every sim second links each building without a driveway to the nearest street of the
 * village, the one needing the fewest pieces first: the cheapest way over land inside the bounds
 * (water and rock count 4 tiles and are only crossed while bridge or tunnel pieces are free), built
 * from the street towards the building through `placeRoad` / `link`, so the Werkhof decides how
 * far it gets. Apart from skipping the tutorial (as the app's skip button does) it only plays
 * through the game's own calls, never writing the state. Fully deterministic for a given code
 * version. SURVEY_SEEDS=1,2,3, SURVEY_SIZE=M or L and SURVEY_MAPS=river measure other villages;
 * SURVEY_TRACE=1 also prints a line per day and one per Ruhetag. With the default seeds and maps
 * a missed target fails the survey, on every size; other villages only print, unless
 * SURVEY_STRICT=1 (SURVEY_STRICT=0 never fails).
 */
import { expect, it } from 'vitest';
import { ROAD, TER, type MapSize, type MapType } from '../../src/core/constants';
import { createGame, type Game } from '../../src/core/game';
import type { Building } from '../../src/core/types';

const SEEDS = process.env.SURVEY_SEEDS ? process.env.SURVEY_SEEDS.split(',').map(Number) : [4711, 17, 2024, 99, 31337];
const SIZE = (process.env.SURVEY_SIZE || 'S') as MapSize;
const MAPS = (process.env.SURVEY_MAPS ? process.env.SURVEY_MAPS.split(',') : ['river', 'lake', 'alps']) as MapType[];
const TRACE = !!process.env.SURVEY_TRACE;
/** Fail on a missed target: by default only for the villages the targets were set on. */
const STRICT = process.env.SURVEY_STRICT ? process.env.SURVEY_STRICT !== '0' : !process.env.SURVEY_SEEDS && !process.env.SURVEY_MAPS;
/** The year ends at midnight before day 13. */
const END = 1880;

const isDest = (b: Building) => b.t !== 'house' && b.q >= 0;

/** Road tiles linked to the village network: the starter street and everything linked to it. */
function network(g: Game): Uint8Array {
  const S = g.s, net = new Uint8Array(S.ter.length), q = S.freeRoads.filter((i) => S.road[i]);
  for (const i of q) net[i] = 1;
  while (q.length) {
    const u = q.pop()!;
    for (let d = 0; d < 4; d++) {
      const v = g.nb(u, d);
      if (v >= 0 && (S.conn[u] >> d) & 1 && !net[v]) { net[v] = 1; q.push(v); }
    }
  }
  return net;
}

/**
 * The cheapest way from building b to a street of the network, from b's side: tiles inside the
 * bounds, off buildings, parks and the Baugespann; water and rock only while such pieces are free.
 * Ends on the network tile; null if there is none.
 */
function way(g: Game, b: Building, net: Uint8Array): number[] | null {
  const S = g.s, N = S.ter.length, bridges = g.free('bridge') > 0, tunnels = g.free('tunnel') > 0;
  const ok = (i: number) => i >= 0 && g.inBounds(i) && g.bld[i] < 0 && !g.isStake(i) && S.ter[i] !== TER.PARK
    && (S.road[i] > 0 || (S.ter[i] === TER.WATER ? bridges : S.ter[i] === TER.ROCK ? tunnels : true));
  const step = (i: number) => (!S.road[i] && (S.ter[i] === TER.WATER || S.ter[i] === TER.ROCK) ? 4 : 1);
  // tracks are crossed straight over (a level crossing), never followed
  const cross = (v: number, d: number) => g.crossable(v, d) && (!S.road[v] || !!net[v]);
  const cost = new Array<number>(N).fill(Infinity), prev = new Int32Array(N).fill(-1), via = new Int32Array(N).fill(-1);
  const queue: number[][] = [];
  const push = (i: number, c: number, from: number, over = -1) => {
    if (c >= cost[i]) return;
    cost[i] = c;
    prev[i] = from;
    via[i] = over;
    (queue[c] ??= []).push(i);
  };
  const bi = g.I(b.x, b.y);
  for (const d of b.t === 'gate' ? [g.gateDir(b)] : [0, 1, 2, 3]) {
    const s = g.nb(bi, d);
    if (ok(s) && !S.rail[s]) push(s, step(s), -1);
  }
  for (let c = 0; c < queue.length; c++) {
    for (const u of queue[c] ?? []) {
      if (cost[u] !== c) continue;
      if (S.road[u] && net[u] && !S.rail[u]) {
        const path: number[] = [];
        for (let x = u; x >= 0; x = prev[x]) { path.unshift(x); if (via[x] >= 0) path.unshift(via[x]); }
        return path;
      }
      for (let d = 0; d < 4; d++) {
        const v = g.nb(u, d);
        if (!ok(v)) continue;
        if (!S.rail[v]) { push(v, c + step(v), u); continue; }
        const w = g.nb(v, d);
        if (cross(v, d) && ok(w) && !S.rail[w]) push(w, c + 1 + step(w), u, v);
      }
    }
  }
  return null;
}

/** New pieces a way takes. */
const pieces = (g: Game, path: number[]) => path.filter((i) => !g.s.road[i]).length;

/**
 * The hurried player's second: slip A of an open vote, then the cheapest missing driveway first,
 * each built from the network towards the building until the Werkhof runs out.
 */
function hurried(g: Game): void {
  const S = g.s;
  if (S.yr!.vote) g.vote('a');
  const tried = new Set<number>();
  for (;;) {
    const net = network(g);
    let best: number[] | null = null, bb: Building | null = null;
    for (const b of S.b) {
      if (b.door >= 0 || tried.has(b.id) || touchesNet(g, b, net)) continue;
      const p = way(g, b, net);
      if (p && (!best || pieces(g, p) < pieces(g, best))) { best = p; bb = b; }
    }
    if (!best || !bb) break;
    tried.add(bb.id);
    // from the street towards the building, as far as the pieces go
    for (let k = best.length - 2; k >= 0; k--) {
      const i = best[k];
      if (!S.road[i] && !g.placeRoad(i, ROAD.LOCAL)) break;
      g.link(best[k + 1], i);
    }
    g.flush();
  }
}

/** Is building b already beside a network street (its driveway comes with the next flush)? */
function touchesNet(g: Game, b: Building, net: Uint8Array): boolean {
  const bi = g.I(b.x, b.y);
  return (b.t === 'gate' ? [g.gateDir(b)] : [0, 1, 2, 3]).some((d) => {
    const j = g.nb(bi, d);
    return j >= 0 && !!net[j] && (!g.s.rail[j] || b.t === 'gate');
  });
}

interface Row {
  seed: number;
  map: MapType;
  hearts: number;
  rests: number;
  firstRest: number;
  quarters: number;
  dests: number;
  houses: number;
  starve: number;
  /** The fewest free road pieces at the end of any second before day 8. */
  low: number;
  /** Free road pieces when the year ends (at midnight after day 12). */
  spare: number;
  wall: number;
}

function play(seed: number, mapType: MapType): Row {
  const t0 = performance.now();
  const g = createGame({ mode: 'year', seed, mapType, size: SIZE, portrait: false });
  const S = g.s, yr = S.yr!;
  // the player skips the tutorial (as `tut=0` in the e2e hash): Geduld cannot rise during its first step
  S.tutorial = -1;
  let firstRest = 0, run = 0, starve = 0, low = Infinity;
  const day = { n: 1, hearts: 0, rests: 0, zero: 0, pins: 0, maxPins: 0, maxPat: 0 };
  g.on((e) => {
    if (e.type === 'pin') day.pins++;
    if (e.type !== 'rest') return;
    if (!firstRest) firstRest = g.dayN();
    if (!TRACE) return;
    // why a place rests: its board, the travellers on their way and the homes of its quarter
    const D = S.b[e.b], hs = g.houses().filter((h) => h.q === D.q), far = (h: Building) => Math.abs(h.x - D.x) + Math.abs(h.y - D.y);
    console.log(`  rest d${g.dayN()} ${g.hour().toFixed(1)}h ${D.t}${D.q} pins ${D.pins + e.lost} claims ${D.claims} lost ${e.lost}`
      + ` homes ${hs.length} (all out ${hs.filter((h) => h.out >= h.pop).length}, no door ${hs.filter((h) => h.door < 0).length})`
      + ` distances ${hs.map(far).sort((a, b) => a - b).join(',')} cars ${g.cars.length} walkers ${g.pax.length}`);
  });
  const trace = () => {
    if (!TRACE) return;
    const hs = g.houses(), board = S.b.filter(isDest).map((D) => `${D.t}${D.q}:${D.pins}/${D.slots}${D.door < 0 ? 'x' : ''}`).join(' ');
    console.log(`  ${seed} ${mapType} d${day.n} pins ${day.pins} max ${day.maxPins} Geduld ${day.maxPat.toFixed(2)} hearts +${S.trips - day.hearts}`
      + ` Ruhetage +${yr.rests - day.rests} road0 ${day.zero}s free road ${g.free('road')} bridge ${g.free('bridge')} tunnel ${g.free('tunnel')}`
      + ` houses ${hs.length} no door ${hs.filter((h) => h.door < 0).length} | ${board}`);
  };
  for (let guard = 0; !yr.ended && guard < END + 10; guard++) {
    for (let k = 0; k < 30; k++) g.tick(1 / 30);
    hurried(g);
    g.flush();
    if (g.dayN() !== day.n) {
      trace();
      Object.assign(day, { n: g.dayN(), hearts: S.trips, rests: yr.rests, zero: 0, pins: 0, maxPins: 0, maxPat: 0 });
    }
    for (const D of S.b) if (isDest(D)) { day.maxPins = Math.max(day.maxPins, D.pins); day.maxPat = Math.max(day.maxPat, D.pat); }
    if (g.free('road') === 0) day.zero++;
    run = g.dayN() < 8 && g.free('road') === 0 ? run + 1 : 0;
    starve = Math.max(starve, run);
    if (g.dayN() < 8) low = Math.min(low, g.free('road'));
  }
  trace();
  return {
    seed, map: mapType, hearts: S.trips, rests: yr.rests, firstRest, quarters: yr.quarters.length,
    dests: S.b.filter(isDest).length, houses: g.houses().length, starve, low, spare: g.free('road'), wall: (performance.now() - t0) / 1000,
  };
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/**
 * Calibration targets of the hurried player (see the summary line), the same on every size except
 * that M and L may have one more year with more than 6 Ruhetage and the wall time is only checked
 * on S:
 * (a) median Ruhetage 1-4, at least 2 years without one, at most 2 (M, L: 3) with more than 6;
 * (b) no Ruhetag before day 3; (c) 5 quarters and 12 destinations; (d) in 80 % of the years the
 * Werkhof is never out of road pieces for more than a day (160 s) before day 8; (e) < 20 s per run;
 * (f) road is short while the village grows: in the median year the Werkhof comes within 12 road
 * pieces of empty before day 8 (this player only builds driveways, so anyone building more runs
 * out), and the year ends with at most 60 to spare. The summary also counts the years that ran out
 * before day 8.
 */
it('Dorfjahr survey', () => {
  const rows: Row[] = [];
  const pad = (v: unknown, n: number) => String(v).padStart(n);
  console.log(`YEAR SURVEY size ${SIZE}\n  seed   map hearts Ruhetage first quarters dests houses road0<d8 low<d8 spare wall_s`);
  for (const mapType of MAPS) for (const seed of SEEDS) {
    const r = play(seed, mapType);
    rows.push(r);
    console.log(`${pad(r.seed, 6)} ${pad(r.map, 5)} ${pad(r.hearts, 6)} ${pad(r.rests, 8)} ${pad(r.firstRest || '-', 5)} ${pad(r.quarters, 8)}`
      + ` ${pad(r.dests, 5)} ${pad(r.houses, 6)} ${pad(r.starve, 8)} ${pad(r.low, 6)} ${pad(r.spare, 5)} ${pad(r.wall.toFixed(1), 6)}`);
  }
  const rests = rows.map((r) => r.rests), med = median(rests), zero = rests.filter((n) => !n).length, many = rests.filter((n) => n > 6).length;
  const maxMany = SIZE === 'S' ? 2 : 3;
  const a = med >= 1 && med <= 4 && zero >= 2 && many <= maxMany;
  const b = rows.every((r) => !r.firstRest || r.firstRest >= 3);
  const c = rows.every((r) => r.quarters >= 5 && r.dests >= 12);
  const fed = rows.filter((r) => r.starve <= 160).length, d = fed >= Math.ceil(rows.length * 0.8);
  const slowest = Math.max(...rows.map((r) => r.wall)), e = slowest < 20;
  const low = median(rows.map((r) => r.low)), spare = median(rows.map((r) => r.spare)), f = low <= 12 && spare <= 60;
  const ranOut = rows.filter((r) => r.low === 0).length;
  const ok = (x: boolean) => (x ? 'ok' : 'FAIL');
  console.log(`SUMMARY (a) median Ruhetage ${med}, ${zero} runs without, ${many} with more than 6 (at most ${maxMany}): ${ok(a)}`
    + ` | (b) no Ruhetag before day 3: ${ok(b)}`
    + ` | (c) 5 quarters and 12 destinations (fewest ${Math.min(...rows.map((r) => r.quarters))}/${Math.min(...rows.map((r) => r.dests))}): ${ok(c)}`
    + ` | (d) ${fed}/${rows.length} runs never without road pieces > 160 s before day 8: ${ok(d)}`
    + ` | (e) slowest run ${slowest.toFixed(1)} s: ${ok(e)}${SIZE === 'S' ? '' : ' (set for S)'}`
    + ` | (f) median fewest road pieces before day 8 ${low} (${ranOut} runs ran out), median spare at the end ${spare}`
    + ` (${Math.min(...rows.map((r) => r.spare))}-${Math.max(...rows.map((r) => r.spare))}): ${ok(f)}`);
  if (!STRICT) return;
  const targets = SIZE === 'S' ? { a, b, c, d, e, f } : { a, b, c, d, f };
  const missed = Object.entries(targets).filter(([, met]) => !met).map(([k]) => `(${k})`);
  expect(missed, `calibration targets missed on ${SIZE}, see the SUMMARY line`).toEqual([]);
}, 1_800_000);
