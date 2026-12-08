import { describe, expect, it } from 'vitest';
import { HOUR, TER, VOTE_POOL, YEAR, type MapType } from '../../src/core/constants';
import type { Game } from '../../src/core/game';
import type { GameEvent, Inv, VoteState } from '../../src/core/types';
import { openVote, resolveVote, voteAt } from '../../src/core/year';
import { yearGame } from './helpers';

/** Every event of the game from now on, with its sim time. */
function timed(g: Game): { t: number; e: GameEvent }[] {
  const out: { t: number; e: GameEvent }[] = [];
  g.on((e) => out.push({ t: g.s.time, e }));
  return out;
}

/** Plays (nobody builds) until sim time t, or until time stands still at the end of the year. */
function playTo(g: Game, t: number): void {
  for (let last = -1; g.s.time < t && g.s.time !== last;) {
    last = g.s.time;
    for (let k = 0; k < 30; k++) g.tick(1 / 30);
    g.flush();
  }
}

/** The slips of the votes of days 2 to `last`, opened at their time and answered with `pick` at once (no sim in between). */
function offers(g: Game, last = 12, pick: 'a' | 'b' = 'a'): VoteState[] {
  const out: VoteState[] = [];
  for (let d = 2; d <= last; d++) {
    g.s.time = voteAt(d);
    openVote(g);
    out.push(g.s.yr!.vote!);
    resolveVote(g, pick, false);
  }
  return out;
}

const SEEDS = Array.from({ length: 20 }, (_, k) => k * 7919 + 3);
const items = (v: VoteState) => [v.a.item, v.b.item];

describe('Gemeindeversammlung', () => {
  it('meets at 06:00 of every day from day 2 on: eleven votes, each with the road pieces of the map size', () => {
    const g = yearGame(4711), S = g.s, ev = timed(g);
    playTo(g, voteAt(13) - HOUR);
    expect(S.yr!.ended).toBe(true);
    const votes = ev.filter((x) => x.e.type === 'vote');
    expect(votes.map((x) => x.e.type === 'vote' && x.e.vote.day)).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    for (const x of votes) {
      const d = x.e.type === 'vote' ? x.e.vote.day : 0;
      expect(x.t - voteAt(d)).toBeGreaterThanOrEqual(0);
      expect(x.t - voteAt(d)).toBeLessThanOrEqual(1);
      expect(x.e.type === 'vote' && x.e.vote.base).toBe(YEAR.voteRoad.S);
    }
    const base = ev.filter((x) => x.e.type === 'grant' && x.e.why === 'base').map((x) => x.e);
    expect(base).toEqual(Array(11).fill({ type: 'grant', item: 'road', n: YEAR.voteRoad.S, why: 'base' }));
    expect(ev.filter((x) => x.e.type === 'sfx' && x.e.name === 'bell').length).toBe(11);
    expect([S.yr!.votes, S.yr!.vote]).toEqual([11, null]);
  });

  it('always offers two different slips, from the pool of the day and the map', () => {
    const maps: MapType[] = ['river', 'lake', 'alps'];
    for (const [n, seed] of SEEDS.entries()) {
      const g = yearGame(seed, maps[n % 3]), has = (t: number) => g.s.ter.includes(t);
      for (const [k, v] of offers(g).entries()) {
        expect(v.a.item, `seed ${seed} day ${k + 2}`).not.toBe(v.b.item);
        for (const x of [v.a, v.b]) {
          const p = VOTE_POOL.find((q) => q.item === x.item)!;
          expect(k + 2).toBeGreaterThanOrEqual(p.from);
          expect(x.n).toBe(p.n);
          if (p.needs) expect(has(p.needs === 'water' ? TER.WATER : TER.ROCK)).toBe(true);
        }
      }
    }
  });

  it('offers a Kreisel by the third vote at the latest', () => {
    let forced = 0;
    for (const seed of SEEDS) {
      const v = offers(yearGame(seed), 4);
      expect(v.slice(0, 3).flatMap(items), `seed ${seed}`).toContain('kreisel');
      if (!v.slice(0, 2).flatMap(items).includes('kreisel')) {
        forced++;
        expect(v[2].b).toEqual({ item: 'kreisel', n: 1 });
      }
    }
    // the rule had to step in for some villages
    for (let seed = 1; !forced && seed < 300; seed++) {
      const v = offers(yearGame(seed), 4);
      if (v.slice(0, 2).flatMap(items).includes('kreisel')) continue;
      forced++;
      expect(v[2].b).toEqual({ item: 'kreisel', n: 1 });
    }
    expect(forced).toBeGreaterThan(0);
  });

  it('takes slip A by itself after two hours without an answer', () => {
    const g = yearGame(4711), yr = g.s.yr!, ev = timed(g);
    playTo(g, voteAt(2) + 1);
    const v = yr.vote!, inv: Inv = { ...yr.inv };
    expect(v.at - voteAt(2)).toBeLessThanOrEqual(1);
    playTo(g, v.at + YEAR.cal.voteAutoHours * HOUR - 1);
    expect(yr.vote).toBe(v);
    playTo(g, v.at + YEAR.cal.voteAutoHours * HOUR + 1);
    expect(yr.vote).toBe(null);
    expect(ev.filter((x) => x.e.type === 'voted').map((x) => x.e)).toEqual([{ type: 'voted', item: v.a.item, n: v.a.n, auto: true }]);
    expect(yr.inv[v.a.item] - inv[v.a.item]).toBe(v.a.n);
    expect([yr.votes, yr.today.pick]).toEqual([1, v.a.item]);
    expect(ev).toContainEqual({ t: expect.any(Number), e: { type: 'sfx', name: 'stamp' } });
  });

  it('g.vote takes the chosen slip, kits with all their pieces', () => {
    // a village whose ballot offers the railway kit on slip B
    let found = false;
    for (let seed = 1; !found && seed < 400; seed++) {
      const g = yearGame(seed), yr = g.s.yr!;
      for (let d = 2; d <= 12 && !found; d++) {
        g.s.time = voteAt(d);
        openVote(g);
        if (yr.vote!.b.item !== 'train') { resolveVote(g, 'a', false); continue; }
        found = true;
        const inv: Inv = { ...yr.inv }, ev = timed(g), a = yr.vote!.a;
        expect(yr.vote!.b).toEqual({ item: 'train', n: 1, plus: { rail: 12, station: 2 } });
        expect(g.vote('b')).toBe(true);
        expect([yr.inv.train - inv.train, yr.inv.rail - inv.rail, yr.inv.station - inv.station, yr.inv[a.item] - inv[a.item]]).toEqual([1, 12, 2, 0]);
        expect(ev.map((x) => x.e)).toEqual([
          { type: 'grant', item: 'train', n: 1, why: 'vote' }, { type: 'grant', item: 'rail', n: 12, why: 'vote' },
          { type: 'grant', item: 'station', n: 2, why: 'vote' }, { type: 'voted', item: 'train', n: 1, auto: false },
          { type: 'sfx', name: 'stamp' },
        ]);
        expect([yr.vote, yr.votes, yr.today.pick, g.vote('a')]).toEqual([null, d - 1, 'train', false]);
        // the line tool opens with the train
        expect([g.unlocked('line'), g.unlocked('rail'), g.unlocked('station')]).toEqual([true, true, true]);
      }
    }
    expect(found).toBe(true);
  });

  it('slip A brings the bridge or tunnel pieces a stake across asked for, once', () => {
    const g = yearGame(4711), yr = g.s.yr!;
    yr.needCross = 'tunnel';
    const [v, w] = offers(g, 3, 'b');
    expect(v.a).toEqual({ item: 'tunnel', n: YEAR.cross });
    expect(v.b.item).not.toBe('tunnel');
    // the forced slip was offered: the next vote draws as usual again
    expect(yr.needCross).toBe('');
    expect(w).toEqual(offers(yearGame(4711), 3)[1]);
    // slip B is drawn again when it would be the same
    for (const seed of SEEDS) {
      const h = yearGame(seed, 'river');
      for (let d = 2; d <= 12; d++) {
        h.s.yr!.needCross = 'bridge';
        h.s.time = voteAt(d);
        openVote(h);
        expect(h.s.yr!.vote!.a).toEqual({ item: 'bridge', n: YEAR.cross });
        expect(h.s.yr!.vote!.b.item).not.toBe('bridge');
        resolveVote(h, 'a', false);
      }
    }
  });

  it('the same village gets the same slips', () => {
    const a = offers(yearGame(4711)), b = offers(yearGame(4711));
    expect(a).toEqual(b);
    expect(a.map(items)).not.toEqual(offers(yearGame(17)).map(items));
  });
});
