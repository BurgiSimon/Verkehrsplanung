import { describe, expect, it } from 'vitest';
import type { BuildingType } from '../../src/core/constants';
import type { ChronDay, GameState, InvKey } from '../../src/core/types';
import { chronicleHighlights, spread } from '../../src/ui/chronicle';

const PICKS: InvKey[] = ['kreisel', 'main', 'park', 'bus', 'ausbau', 'train', 'road', 'ampel', 'bridge', 'main', 'road'];

/** A finished year: quarters 1–4 open on days 2, 4, 6 and 8 (staked the evening before), a pick every day from day 2. */
function year(rests: Record<number, number[]> = {}, level = 12): GameState {
  // place 0 is the start bakery; places 1–4 open their quarters, 5 is a later place of quarter 0
  const b: { t: BuildingType; q: number }[] = [
    { t: 'bakery', q: 0 }, { t: 'cafe', q: 1 }, { t: 'post', q: 2 }, { t: 'lib', q: 3 }, { t: 'doctor', q: 4 }, { t: 'farm', q: 0 },
  ];
  const opens: Record<number, number> = { 2: 1, 3: 5, 4: 2, 6: 3, 8: 4 };
  const chron: ChronDay[] = Array.from({ length: Math.min(level, 12) }, (_, k) => {
    const day = k + 1;
    return {
      day, hearts: 5, rests: rests[day]?.length ?? 0, restAt: rests[day] ?? [], dest: opens[day] !== undefined ? [opens[day]] : [],
      q: [1, 3, 5, 7].indexOf(day) + 1 || -1, pick: day > 1 ? PICKS[day - 2] : '', jam: 0,
    };
  });
  const quarters = [1, 2, 4, 6, 8].map((born, k) => ({ k, ax: 0, ay: 0, born }));
  return { level, b, yr: { chron, quarters } } as unknown as GameState;
}

describe('chronicle highlights', () => {
  it('spreads a few entries over a list, always with the last and from two on with the first', () => {
    const l = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
    expect(spread(l, 0)).toEqual([]);
    expect(spread(l, 1)).toEqual([11]);
    expect(spread(l, 2)).toEqual([1, 11]);
    expect(spread(l, 4)).toEqual([1, 4, 8, 11]);
    expect(spread(l, 10)).toHaveLength(10);
    expect(new Set(spread(l, 10)).size).toBe(10);
    expect(spread(l, 20)).toEqual(l);
  });

  it('tells a year without Ruhetage in full when it fits, a quarter on the day it opened', () => {
    const h = chronicleHighlights(year(), 99);
    // the start quarter is no news; a quarter counts on its opening day, as the Jahresband shows it
    expect(h.filter((x) => x.k === 'quarter').map((x) => x.d)).toEqual([2, 4, 6, 8]);
    // only a quarter's first place is told, the farm of the start quarter is not
    expect(h.filter((x) => x.k === 'dest').map((x) => x.d)).toEqual([2, 4, 6, 8]);
    expect(h.filter((x) => x.k === 'pick')).toHaveLength(11);
    // within a day: the 06:00 meeting, the new quarter, its place
    expect(h.filter((x) => x.d === 2).map((x) => x.k)).toEqual(['pick', 'quarter', 'dest']);
  });

  it('gives one line per place and day, after the opening of the same day', () => {
    const h = chronicleHighlights(year({ 2: [1, 1, 1, 0], 3: [1] }), 99);
    expect(h.filter((x) => x.d === 2).map((x) => (x.k === 'rest' ? `rest ${x.t}` : x.k))).toEqual(['pick', 'quarter', 'dest', 'rest cafe', 'rest bakery']);
    expect(h.filter((x) => x.k === 'rest')).toHaveLength(3);
  });

  it('keeps every quarter and shares the rest of the room over the year, with the latest pick', () => {
    const rests: Record<number, number[]> = {};
    for (let d = 2; d <= 12; d++) rests[d] = [0, 1];
    const h = chronicleHighlights(year(rests), 12);
    expect(h).toHaveLength(12);
    expect(h.filter((x) => x.k === 'quarter' || x.k === 'dest')).toHaveLength(8);
    const picks = h.filter((x) => x.k === 'pick'), rest = h.filter((x) => x.k === 'rest');
    expect([picks.length, rest.length]).toEqual([2, 2]);
    expect(picks.at(-1)!.d).toBe(12);
    // not only the first days: the told Ruhetage reach into winter
    expect(rest.at(-1)!.d).toBeGreaterThanOrEqual(10);
    expect(h.map((x) => x.d)).toEqual([...h.map((x) => x.d)].sort((a, b) => a - b));
  });

  it('gives the room to the picks when there was no Ruhetag, and leaves out a quarter that has not opened', () => {
    const h = chronicleHighlights(year({}, 5), 12);
    expect(h.filter((x) => x.k === 'quarter').map((x) => x.d)).toEqual([2, 4]);
    expect(h.filter((x) => x.k === 'pick').map((x) => x.d)).toEqual([2, 3, 4, 5]);
    const full = chronicleHighlights(year(), 12);
    expect(full.filter((x) => x.k === 'pick').map((x) => x.d)).toEqual([2, 5, 9, 12]);
  });
});
