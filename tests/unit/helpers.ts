import { KIND, ROAD, TER } from '../../src/core/constants';
import { createGame, type Game } from '../../src/core/game';
import type { MapSize, MapType } from '../../src/core/constants';

export function sandbox(seed: number, mapType: MapType = 'river', size: MapSize = 'S'): Game {
  return createGame({ seed, mapType, size, sandbox: true, portrait: false });
}

/** Lays a straight road from (x0,y0) to (x1,y1) through buildable tiles. */
export function lay(g: Game, x0: number, y0: number, x1: number, y1: number, bridges = false): void {
  const dx = Math.sign(x1 - x0), dy = Math.sign(y1 - y0);
  let prev = -1;
  for (let x = x0, y = y0; ; x += dx, y += dy) {
    const i = g.I(x, y);
    const ok = g.bld[i] < 0 && g.s.ter[i] !== TER.ROCK && (bridges || g.s.ter[i] !== TER.WATER);
    if (ok && g.placeRoad(i, ROAD.LOCAL)) {
      if (prev >= 0) g.link(prev, i);
      prev = i;
    } else prev = -1;
    if (x === x1 && y === y1) break;
  }
}

/** A street grid every third row/column on the start side of the map. */
export function grid(g: Game, maxX: number): void {
  const [sx, sy] = g.s.start;
  for (let y = 1; y < g.s.rows - 1; y++) if ((y - sy) % 3 === 0) lay(g, 1, y, maxX, y);
  for (let x = 1; x < maxX; x++) if ((x - sx) % 3 === 0) lay(g, x, 1, x, g.s.rows - 2);
}

export function convertCrossings(g: Game, kind: number): number {
  let n = 0;
  for (let i = 0; i < g.s.road.length; i++) {
    if (g.s.road[i] && g.rdeg(i) >= 4) {
      if (kind === KIND.ROUNDABOUT) g.toggleKreisel(i);
      else g.placeLight(i);
      n++;
    }
  }
  return n;
}

export interface RunResult { trips: number; jams: number; houses: number; ratio: number }

export function run(g: Game, seconds: number): RunResult {
  const seen = new Set<string>();
  let jams = 0;
  const trips0 = g.s.trips;
  for (let sec = 0; sec < seconds; sec++) {
    for (let k = 0; k < 30; k++) {
      g.tick(1 / 30);
      for (const c of g.cars) {
        if (c.stuck > 15.9) {
          const key = `${c.id}:${Math.floor(g.s.time / 20)}`;
          if (!seen.has(key)) { seen.add(key); jams++; }
        }
      }
    }
    g.flush();
  }
  return {
    trips: g.s.trips - trips0,
    jams,
    houses: g.houses().length,
    ratio: g.tripStat.n ? g.tripStat.r / g.tripStat.n : 0,
  };
}
