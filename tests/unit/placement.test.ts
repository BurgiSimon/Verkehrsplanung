import { describe, expect, it } from 'vitest';
import { ROAD, TER, type MapType } from '../../src/core/constants';
import { createGame, type Game } from '../../src/core/game';
import type { GameEvent } from '../../src/core/types';
import { autoConnect, grow, lay, sandbox } from './helpers';

const levelUp = (g: Game): void => (g as unknown as { levelUp(): void }).levelUp();

/** Buildings that no road could ever reach any more (for the gate: its entry tile). */
function cutOff(g: Game): string[] {
  const m = g.reachMask(), bad: string[] = [];
  for (const b of g.s.b) {
    const i = g.I(b.x, b.y);
    const ok = b.t === 'gate'
      ? m[g.nb(i, g.gateDir(b))] > 0
      : [0, 1, 2, 3].some((d) => { const j = g.nb(i, d); return j >= 0 && m[j] > 0; });
    if (!ok) bad.push(`${b.t}@${b.x},${b.y} (level ${g.s.level})`);
  }
  return bad;
}

/** Top-left corner (x, y) of free grass spanning x-1..x+5 and y-1..y+3. */
function freeBlock(g: Game): [number, number] {
  const S = g.s;
  const free = (x: number, y: number) => g.inb(x, y) && !S.road[g.I(x, y)] && g.bld[g.I(x, y)] < 0 && (S.ter[g.I(x, y)] === TER.GRASS || S.ter[g.I(x, y)] === TER.TREE);
  for (let y = 2; y < S.rows - 5; y++) for (let x = 2; x < S.cols - 7; x++) {
    let ok = true;
    for (let yy = y - 1; yy <= y + 3 && ok; yy++) for (let xx = x - 1; xx <= x + 5 && ok; xx++) ok = free(xx, yy);
    if (ok) return [x, y];
  }
  throw new Error('no free block');
}

describe('building placement', () => {
  // villages where the old placement put buildings into pockets no road could reach
  const villages: [MapType, number][] = [['river', 3], ['lake', 8], ['alps', 5]];

  it('never puts a building where no road can reach it', () => {
    for (const [mapType, seed] of villages) {
      const g = createGame({ seed, mapType, size: 'S', sandbox: false, portrait: false });
      const bad: string[] = [];
      let n = g.s.b.length;
      grow(g, 2400, () => {
        if (g.s.b.length === n) return;
        n = g.s.b.length;
        bad.push(...cutOff(g));
      });
      expect(bad, `${mapType} ${seed}`).toEqual([]);
      // the hurried player could connect everything
      autoConnect(g);
      g.flush();
      expect(g.s.b.filter((b) => b.door < 0).map((b) => `${b.t}@${b.x},${b.y}`), `${mapType} ${seed}`).toEqual([]);
    }
  }, 60_000);

  it('never walls in the town entrance, even while it is not connected yet', () => {
    for (const [mapType, seed] of [['alps', 5], ['alps', 13], ['river', 3]] as [MapType, number][]) {
      const g = createGame({ seed, mapType, size: 'S', sandbox: false, portrait: false });
      grow(g, 1500, undefined, true);
      const gate = g.gate()!;
      expect(gate.door).toBe(-1);
      expect(cutOff(g), `${mapType} ${seed}`).toEqual([]);
    }
  }, 60_000);

  it('only says "across the water" when the farm shop really is', () => {
    let across = 0, near = 0;
    for (const mapType of ['river', 'lake', 'alps'] as MapType[]) for (let seed = 1; seed <= 8; seed++) {
      const g = createGame({ seed, mapType, size: 'S', sandbox: false, portrait: seed % 2 === 0 });
      const ev: GameEvent[] = [];
      g.on((e) => { if (e.type === 'level') ev.push(e); });
      levelUp(g);
      levelUp(g);
      const e = ev[1];
      if (e.type !== 'level') throw new Error('no level event');
      const farm = g.s.b.find((b) => b.t === 'farm');
      if (!farm) continue;
      expect(e.across).toBe(!g.regionA()[g.I(farm.x, farm.y)]);
      if (e.across) across++; else near++;
    }
    expect(across).toBeGreaterThan(0);
    expect(near + across).toBeGreaterThan(20);
  });
});

describe('driveways', () => {
  it('redraws the street when a driveway moves to the other side', () => {
    const g = sandbox(4242, 'river', 'L');
    const [x, y] = freeBlock(g);
    lay(g, x - 1, y, x + 3, y); // street north of the house
    const h = g.addBuilding(x + 1, y + 1, 'house');
    g.netDirty = true;
    g.flush();
    expect(h.door).toBe(0);
    lay(g, x - 1, y + 2, x + 3, y + 2); // and one to the south
    g.flush();
    expect(h.door).toBe(0);
    const tiles: number[] = [];
    g.on((e) => { if (e.type === 'invalidate' && e.tiles) tiles.push(...e.tiles); });
    g.erase(g.I(x + 1, y));
    g.flush();
    expect(h.door).toBe(2);
    const south = g.I(x + 1, y + 2);
    expect(g.drive[south]).toBeGreaterThan(0);
    expect(tiles).toContain(south);
  });
});

describe('hints in the goals panel', () => {
  it('counts a house without a road once, not also as "finds no way"', () => {
    const g = sandbox(17, 'lake');
    for (let i = 0; i < g.s.road.length; i++) if (g.s.road[i]) g.removeRoad(i);
    g.flush();
    for (let k = 0; k < 30 * 20; k++) g.tick(1 / 30);
    const st = g.status();
    expect(st.noDoor).toBe(st.houses);
    expect(g.houses().some((b) => b.want && b.waitUn > 4)).toBe(true);
    expect(st.lost).toBe(0);
  });

  it('a shop on a stray road piece still needs a road', () => {
    const make = () => {
      const g = createGame({ seed: 4711, mapType: 'river', size: 'S', sandbox: true, portrait: false });
      autoConnect(g, true);
      g.flush();
      levelUp(g);
      g.flush();
      return { g, cafe: g.s.b.find((b) => b.t === 'cafe')! };
    };
    const a = make();
    expect(a.g.status().shopsNoDoor).toEqual([a.cafe]);
    // a single road tile next to the café gives it a driveway that leads nowhere
    const spot = [0, 1, 2, 3].map((d) => a.g.nb(a.g.I(a.cafe.x, a.cafe.y), d)).find((j) => j >= 0 && a.g.freeT(j))!;
    a.g.placeRoad(spot, ROAD.LOCAL);
    a.g.flush();
    expect(a.cafe.door).toBeGreaterThanOrEqual(0);
    expect(a.g.status().shopsNoDoor).toEqual([a.cafe]);
    // a real connection clears the hint
    const b = make();
    autoConnect(b.g, true);
    b.g.flush();
    expect(b.g.status().shopsNoDoor).toEqual([]);
  });

  it('names shops the delivery vans cannot reach', () => {
    const g = createGame({ seed: 4711, mapType: 'river', size: 'S', sandbox: true, portrait: false });
    autoConnect(g, true);
    g.flush();
    const gate = g.gate()!;
    expect(g.status().shopsNoTruck).toEqual([]); // no driveway at the entrance yet: the gate hint covers it
    // a lone road piece at the entrance
    g.placeRoad(g.nb(g.I(gate.x, gate.y), g.gateDir(gate)), ROAD.LOCAL);
    g.flush();
    expect(gate.door).toBeGreaterThanOrEqual(0);
    expect(g.status().shopsNoTruck.map((b) => b.t)).toEqual(['bakery']);
  });
});
