/**
 * Gridlock survey (not part of `npm test`; run with `npm run survey`).
 * Grows 15 villages "like a hurried player" (connect every new building to the nearest road)
 * for 40 game minutes and reports how often the gridlock safety net fired, plus throughput.
 * Fully deterministic for a given code version. SURVEY_SEEDS=1,2,3, SURVEY_SIZE=M and
 * SURVEY_SECONDS=1200 measure other villages.
 */
import { it } from 'vitest';
import { OPP, ROAD, TER, type MapType } from '../../src/core/constants';
import { createGame, type Game } from '../../src/core/game';
import * as TR from '../../src/core/traffic';

const SECONDS = Number(process.env.SURVEY_SECONDS || 2400);
const SEEDS = process.env.SURVEY_SEEDS ? process.env.SURVEY_SEEDS.split(',').map(Number) : [4711, 17, 2024, 99, 31337];
const SIZE = (process.env.SURVEY_SIZE || 'S') as 'S' | 'M' | 'L';
const MAPS: MapType[] = ['river', 'lake', 'alps'];

function autoConnect(g: Game): void {
  const S = g.s;
  for (const b of S.b) {
    if (b.door >= 0) continue;
    const bridges = g.unlocked('bridge');
    const ok = (i: number) => g.bld[i] < 0 && S.ter[i] !== TER.ROCK && (bridges || S.ter[i] !== TER.WATER);
    const nbs = (i: number) => [0, 1, 2, 3].map((d) => g.nb(i, d)).filter((j) => j >= 0);
    const bi = g.I(b.x, b.y);
    const starts = b.t === 'gate' ? [g.nb(bi, g.gateDir(b))] : nbs(bi);
    const prev = new Map<number, number>(), q: number[] = [];
    for (const s of starts) if (s >= 0 && ok(s)) { prev.set(s, -1); q.push(s); }
    let end = -1;
    for (let h = 0; h < q.length && end < 0; h++) {
      const u = q[h];
      if (S.road[u] && S.conn[u]) { end = u; break; }
      for (const v of nbs(u)) if (ok(v) && !prev.has(v)) { prev.set(v, u); q.push(v); }
    }
    if (end < 0) continue;
    const path: number[] = [];
    for (let u = end; u >= 0; u = prev.get(u)!) path.push(u);
    let cost = 0;
    for (const i of path) if (!S.road[i]) cost += S.ter[i] === TER.WATER ? 40 : 12;
    if (!S.sandbox && S.money < cost + 20) continue;
    for (let k = 0; k < path.length; k++) { g.placeRoad(path[k], ROAD.LOCAL); if (k) g.link(path[k - 1], path[k]); }
  }
}

it('gridlock survey', () => {
  const rows: Record<string, unknown>[] = [];
  const reasons: Record<string, number> = {};
  let ghosts = 0, trips = 0, minLevel = 99, moodSum = 0;
  for (const mapType of MAPS) for (const seed of SEEDS) {
    const g = createGame({ seed, mapType, size: SIZE, sandbox: false, portrait: false });
    for (let sec = 0; sec < SECONDS; sec++) {
      for (let k = 0; k < 30; k++) {
        for (const c of g.cars) {
          if (c.dead || c.ghost > 0 || c.st !== 'drive' || c.stuck < TR.STUCK_LIMIT - 0.04 || c.ri >= c.route.length - 1) continue;
          const n = c.route[c.ri + 1], ne = OPP(c.eout), no = TR.eoutAt(g, c, c.ri + 1), r = TR.entryRule(g, n, ne, no);
          const why = r === 2 ? (c.grant === n ? 'granted' : TR.admit(g, c, n, ne, no, []) ? TR.admitReason : 'lookahead') : c.s > c.len - 7 ? 'atEnd' : 'leader';
          const key = `${c.kind}:${['free', 'through', 'grant'][r]}:${why}:next(k${g.s.kind[n]},r${g.rdeg(n)},d${g.deg(n)})`;
          reasons[key] = (reasons[key] || 0) + 1;
        }
        g.tick(1 / 30);
      }
      if (sec % 5 === 0) autoConnect(g);
      g.flush();
    }
    ghosts += g.s.stats.ghosts;
    trips += g.s.trips;
    minLevel = Math.min(minLevel, g.s.level);
    moodSum += g.s.mood;
    rows.push({ map: mapType, seed, ghosts: g.s.stats.ghosts, trips: g.s.trips, level: g.s.level, houses: g.houses().length, mood: Math.round(g.s.mood), emptyShops: g.status().emptyShops });
  }
  const summary = { ghosts, trips, minLevel, avgMood: Math.round(moodSum / rows.length), seconds: SECONDS, rows, topReasons: Object.entries(reasons).sort((a, b) => b[1] - a[1]).slice(0, 10) };
  console.log('SURVEY ' + JSON.stringify(summary));
}, 1_800_000);
