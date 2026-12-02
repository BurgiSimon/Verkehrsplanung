import { describe, expect, it } from 'vitest';
import { MAX_HOUSES, MOOD_GROWTH, houseCap } from '../../src/core/constants';
import { createGame } from '../../src/core/game';

/** Runs the economy until the next move-in check and returns how many homes were added. */
function moveIns(mood: number, sandbox = false): number {
  const g = createGame({ seed: 7, mapType: 'river', size: 'S', sandbox, portrait: false });
  const before = g.houses().length;
  g.s.mood = mood;
  g.s.hT = 0;
  g.economy(0.3);
  return g.houses().length - before;
}

describe('new families and mood', () => {
  it('stops move-ins just below the growth threshold (the warning uses the same value)', () => {
    expect(moveIns(MOOD_GROWTH - 1)).toBe(0);
    expect(moveIns(MOOD_GROWTH)).toBe(1);
    expect(moveIns(MOOD_GROWTH + 4)).toBe(1);
  });

  it('ignores the mood in sandbox mode', () => {
    expect(moveIns(MOOD_GROWTH - 10, true)).toBe(1);
  });

  it('limits homes per level and per map size', () => {
    expect(houseCap('S', 1)).toBe(9);
    expect(houseCap('S', 30)).toBe(MAX_HOUSES.S);
    const g = createGame({ seed: 7, mapType: 'river', size: 'S', sandbox: false, portrait: false });
    while (g.houses().length < houseCap('S', 1)) g.placeBuilding('house');
    g.s.mood = 90;
    g.s.hT = 0;
    const n = g.houses().length;
    g.economy(0.3);
    expect(g.houses().length).toBe(n);
  });
});
