import { writeFileSync } from 'node:fs';
import { afterAll, describe, expect, it } from 'vitest';
import type { MapType } from '../../src/core/constants';
import { createGame, type Game } from '../../src/core/game';
import { hashString } from '../../src/core/rng';
import fixture from './fixtures/classic-golden.json?raw';
import { grow } from './helpers';

// The classic game («Gemütlich») must stay exactly as in 2.0. These digests were recorded on the
// unmodified 2.0 code; never re-record them to make a change pass. `UPDATE_GOLDEN=1` writes them.
const SEEDS = [11, 4242, 90001];
const MAPS: MapType[] = ['river', 'lake', 'alps'];
const SECONDS = 900;
const FIXTURE = new URL('./fixtures/classic-golden.json', import.meta.url);
const UPDATE = import.meta.env.UPDATE_GOLDEN === '1';

const round = (v: number, digits: number) => Math.round(v * 10 ** digits) / 10 ** digits;

function digest(g: Game) {
  const S = g.s, st = S.stats;
  return {
    time: round(S.time, 3), trips: S.trips, level: S.level, money: S.money, earned: S.earned,
    mood: round(S.mood, 2), houses: g.houses().length,
    b: S.b.map((b) => [b.t, b.x, b.y, b.lvl, b.pop, b.cars, b.visits, b.stock]),
    map: hashString(S.road.join('') + '|' + S.conn.join(',') + '|' + S.kind.join('')),
    cars: g.cars.length, pax: g.pax.length,
    stats: { bridges: st.bridges, mainRoads: st.mainRoads, roundabouts: st.roundabouts, walks: st.walks, deliveries: st.deliveries },
  };
}

const golden: Record<string, ReturnType<typeof digest>> = UPDATE ? {} : JSON.parse(fixture);
const recorded: Record<string, ReturnType<typeof digest>> = {};

describe('classic game stays byte-identical to 2.0', () => {
  for (const mapType of MAPS) for (const seed of SEEDS) {
    const key = `${mapType}-${seed}`;
    it(`${key}: ${SECONDS} s of play`, () => {
      const g = createGame({ seed, mapType, size: 'S', sandbox: false, portrait: false });
      grow(g, SECONDS);
      const d = digest(g);
      if (UPDATE) recorded[key] = d;
      else expect(d).toEqual(golden[key]);
    }, 60_000);
  }

  // one line per run keeps the fixture small and readable
  afterAll(() => {
    if (UPDATE) writeFileSync(FIXTURE, `{\n${Object.entries(recorded).map(([k, d]) => `${JSON.stringify(k)}: ${JSON.stringify(d)}`).join(',\n')}\n}\n`);
  });
});
