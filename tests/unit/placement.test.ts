import { describe, expect, it } from 'vitest';
import { MAX_HOUSES, ROAD, TER, type MapSize, type MapType } from '../../src/core/constants';
import { createGame, type Game } from '../../src/core/game';
import type { GameEvent } from '../../src/core/types';
import { autoConnect, grow, lay, sandbox } from './helpers';

const levelUp = (g: Game): void => (g as unknown as { levelUp(): void }).levelUp();

/**
 * Buildings that no road could ever link up with the town entrance any more. Checked on its own
 * (not with the game's reachMask): a flood fill from the entry tile through everything but
 * buildings and rock (water too, as bridges come at level 3).
 */
function cutOff(g: Game): string[] {
  const S = g.s, gate = g.gate()!, seen = new Uint8Array(S.cols * S.rows);
  const open = (i: number) => i >= 0 && g.bld[i] < 0 && S.ter[i] !== TER.ROCK;
  const entry = g.nb(g.I(gate.x, gate.y), g.gateDir(gate));
  if (!open(entry)) return ['gate (entry tile built on)'];
  const q = [entry];
  seen[entry] = 1;
  for (let h = 0; h < q.length; h++) for (let d = 0; d < 4; d++) {
    const v = g.nb(q[h], d);
    if (open(v) && !seen[v]) { seen[v] = 1; q.push(v); }
  }
  const bad: string[] = [];
  for (const b of S.b) {
    if (b.t === 'gate') continue;
    const i = g.I(b.x, b.y);
    if (![0, 1, 2, 3].some((d) => { const j = g.nb(i, d); return j >= 0 && seen[j] > 0; })) bad.push(`${b.t}@${b.x},${b.y} (level ${S.level})`);
  }
  return bad;
}

/** Grows a village by levels and new houses only, without traffic, and connects buildings every other house if `connect`. */
function growFast(g: Game, levels: number, connect: boolean, check: () => void): void {
  for (let lv = 0; lv < levels; lv++) {
    levelUp(g);
    const want = Math.min(MAX_HOUSES[g.s.size], 4 + g.s.level * 5);
    for (let k = 0; k < 8 && g.houses().length < want; k++) {
      g.placeBuilding('house', k % 4 === 3);
      if (connect && k % 2) { g.s.money = 1e6; autoConnect(g); }
      g.flush();
      check();
    }
  }
}

/** Top-left corner (x, y) of free grass spanning x-1..x+5 and y-1..y+3. */
function freeBlock(g: Game): [number, number] {
  const S = g.s;
  const free = (x: number, y: number) => g.inb(x, y) && !S.road[g.I(x, y)] && !S.rail[g.I(x, y)] && g.bld[g.I(x, y)] < 0 && (S.ter[g.I(x, y)] === TER.GRASS || S.ter[g.I(x, y)] === TER.TREE);
  for (let y = 2; y < S.rows - 5; y++) for (let x = 2; x < S.cols - 7; x++) {
    let ok = true;
    for (let yy = y - 1; yy <= y + 3 && ok; yy++) for (let xx = x - 1; xx <= x + 5 && ok; xx++) ok = free(xx, yy);
    if (ok) return [x, y];
  }
  throw new Error('no free block');
}

describe('building placement', () => {
  // villages where the old placement put buildings into pockets no road could reach
  const villages: [MapType, number][] = [['river', 3], ['lake', 8], ['alps', 5], ['alps', 24]];

  /** Grows the village like a hurried player and lists every building that was walled in when placed. */
  const walledIn = (mapType: MapType, seed: number, size: MapSize, seconds: number): string[] => {
    const g = createGame({ seed, mapType, size, sandbox: false, portrait: false });
    const bad: string[] = [];
    let n = g.s.b.length;
    grow(g, seconds, () => {
      if (g.s.b.length === n) return;
      n = g.s.b.length;
      bad.push(...cutOff(g));
    });
    // the hurried player could connect everything
    autoConnect(g);
    g.flush();
    bad.push(...g.s.b.filter((b) => b.door < 0).map((b) => `no road: ${b.t}@${b.x},${b.y}`));
    return bad;
  };

  it('never puts a building where no road can reach it', () => {
    for (const [mapType, seed] of villages) expect(walledIn(mapType, seed, 'S', 2400), `${mapType} ${seed}`).toEqual([]);
  }, 90_000);

  it('never puts a building where no road can reach it, on bigger maps too', () => {
    // a row of houses next to the starter bakery used to close off whole parts of these maps
    for (const [mapType, seed, size] of [['alps', 4, 'M'], ['alps', 24, 'M'], ['alps', 13, 'L']] as [MapType, number, MapSize][]) {
      expect(walledIn(mapType, seed, size, 2400), `${size} ${mapType} ${seed}`).toEqual([]);
    }
  }, 120_000);

  it('keeps every building reachable, with or without roads', () => {
    // no traffic, just levels and houses: fast, and even a player who builds no roads at all
    for (const size of ['S', 'M', 'L'] as MapSize[]) for (const mapType of ['river', 'lake', 'alps'] as MapType[]) {
      for (let seed = 1; seed <= 3; seed++) for (const connect of [false, true]) {
        const g = createGame({ seed, mapType, size, sandbox: false, portrait: seed === 2 });
        const bad: string[] = [];
        growFast(g, 22, connect, () => { if (!bad.length) bad.push(...cutOff(g)); });
        expect(bad, `${size} ${mapType} ${seed} ${connect ? 'with' : 'without'} roads`).toEqual([]);
      }
    }
  }, 90_000);

  it('does not count a pocket next to the starter bakery as reachable', () => {
    const g = createGame({ seed: 4711, mapType: 'river', size: 'S', sandbox: true, portrait: false });
    const bk = g.s.b.find((b) => b.t === 'bakery')!;
    const pocket = g.I(bk.x, bk.y - 1);
    expect(g.freeT(pocket)).toBe(true);
    expect(g.reachMask()[pocket]).toBe(1);
    // three houses close the tile north of the bakery off from the rest of the map
    for (const [x, y] of [[bk.x - 1, bk.y - 1], [bk.x + 1, bk.y - 1], [bk.x, bk.y - 2]]) g.addBuilding(x, y, 'house');
    expect(g.reachMask()[pocket]).toBe(0);
    expect(cutOff(g)).toEqual([]);
  });

  it('keeps growing an old village whose entrance is walled in already', () => {
    const g = createGame({ seed: 4711, mapType: 'river', size: 'S', sandbox: false, portrait: false });
    const gate = g.gate()!, entry = g.nb(g.I(gate.x, gate.y), g.gateDir(gate));
    for (let d = 0; d < 4; d++) {
      const j = g.nb(entry, d);
      if (j >= 0 && g.freeT(j)) g.addBuilding(j % g.s.cols, Math.floor(j / g.s.cols), 'house');
    }
    expect(cutOff(g).length).toBeGreaterThan(0);
    // new houses go next to the village centre instead
    const bk = g.s.b.find((b) => b.t === 'bakery')!, centre = g.reachMask(-1, [g.doorT(bk)]);
    for (let k = 0; k < 5; k++) {
      const h = g.placeBuilding('house');
      expect(h).not.toBeNull();
      expect([0, 1, 2, 3].some((d) => centre[g.nb(g.I(h!.x, h!.y), d)] > 0)).toBe(true);
    }
  });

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
