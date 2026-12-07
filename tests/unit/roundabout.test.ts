import { expect, it } from 'vitest';
import { KIND } from '../../src/core/constants';
import type { Game } from '../../src/core/game';
import type { Vehicle } from '../../src/core/types';
import { autoConnect, convertCrossings, grid, sandbox } from './helpers';

/**
 * Pairs of vehicles on the same roundabout tile whose centres come closer than `d` (cars are 10 × 6:
 * closer than 3, one is drawn over the other), sampled every frame for `secs` seconds.
 */
function clashes(g: Game, secs: number, d: number): { pairs: number; first: string } {
  const seen = new Set<string>();
  let first = '';
  const desc = (c: Vehicle) => `${c.kind} ${c.id} e${c.ein}>${c.eout} s${c.s.toFixed(1)} v${c.v.toFixed(1)}`;
  for (let k = 0; k < secs * 30; k++) {
    g.tick(1 / 30);
    if (k % 30 === 29) g.flush();
    for (const [n, list] of g.occ) {
      if (g.s.kind[n] !== KIND.ROUNDABOUT) continue;
      for (const a of list) for (const b of list) {
        if (a.id >= b.id || a.st !== 'drive' || b.st !== 'drive' || a.ghost > 0 || b.ghost > 0) continue;
        if (Math.hypot(a.x - b.x, a.y - b.y) >= d) continue;
        if (!seen.size) first = `t=${g.s.time.toFixed(1)} ${desc(a)} | ${desc(b)}`;
        seen.add(`${a.id}-${b.id}`);
      }
    }
  }
  return { pairs: seen.size, first };
}

it('cars from different entries never drive through each other on a busy roundabout', () => {
  for (const seed of [7, 9]) {
    // a street grid that grows into a busy village, then roundabouts on every four-way crossing
    // no railway here: barriers that close now and then are a test of their own
    const g = sandbox(seed, 'river', 'M', false);
    grid(g, g.s.cols - 2);
    g.s.level = 20;
    g.flush();
    for (let sec = 0; sec < 600; sec++) {
      for (let k = 0; k < 30; k++) g.tick(1 / 30);
      if (sec % 5 === 0) autoConnect(g);
      g.flush();
    }
    expect(convertCrossings(g, KIND.ROUNDABOUT)).toBeGreaterThan(10);
    g.flush();
    const trips = g.s.trips;
    // entering cars used to stop half inside the ring, and cars from two entries to stack on a shared exit
    const r = clashes(g, 300, 3);
    // (one bakery for the whole grid: families skip it while it is packed)
    expect(g.s.trips - trips, `seed ${seed}`).toBeGreaterThan(40);
    expect(r.pairs, `seed ${seed}: ${r.first}`).toBe(0);
  }
}, 120_000);
