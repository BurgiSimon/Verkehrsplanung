import { describe, expect, it } from 'vitest';
import { KIND } from '../../src/core/constants';
import { Game, createGame } from '../../src/core/game';
import { SaveError, deserialize, exportString, importString, serialize } from '../../src/core/save';
import { grid, run, sandbox } from './helpers';

describe('save files', () => {
  it('round-trips a played game', () => {
    const g = sandbox(21);
    grid(g, 12);
    g.flush();
    for (let i = 0; i < g.s.road.length; i++) if (g.s.road[i] && g.rdeg(i) >= 4) { g.placeLight(i); g.setLightTime(i, 0, 3); break; }
    run(g, 120);
    const json = JSON.parse(JSON.stringify(serialize(g.s)));
    const s2 = deserialize(json);
    expect(Array.from(s2.road)).toEqual(Array.from(g.s.road));
    expect(Array.from(s2.conn)).toEqual(Array.from(g.s.conn));
    expect(Array.from(s2.lightA)).toEqual(Array.from(g.s.lightA));
    expect(s2.b.map((b) => [b.x, b.y, b.t, b.stock])).toEqual(g.s.b.map((b) => [b.x, b.y, b.t, b.stock]));
    expect(s2.trips).toBe(g.s.trips);
    const g2 = new Game(s2);
    run(g2, 30);
  });

  it('export strings survive copy and paste', () => {
    const g = createGame({ seed: 5, mapType: 'alps', size: 'M', sandbox: false, portrait: true, town: 'Zürichsee-Dörfli' });
    const s2 = importString(`  ${exportString(g.s)}\n`);
    expect(s2.town).toBe('Zürichsee-Dörfli');
    expect(s2.cols).toBe(g.s.cols);
  });

  it('rejects garbage', () => {
    expect(() => importString('hello')).toThrow(SaveError);
    expect(() => deserialize({ v: 2, cols: 10, rows: 10, ter: 'AAAA' })).toThrow(SaveError);
    expect(() => deserialize(null)).toThrow(SaveError);
  });

  it('migrates a prototype (v1) save and adds an entrance', () => {
    const cols = 24, rows = 15, N = cols * rows;
    const road = new Array(N).fill(0), conn = new Array(N).fill(0), kind = new Array(N).fill(0), split = new Array(N).fill(0);
    for (let x = 3; x <= 8; x++) { road[7 * cols + x] = 1; conn[7 * cols + x] = (x > 3 ? 8 : 0) | (x < 8 ? 2 : 0); }
    kind[7 * cols + 5] = 2;
    split[7 * cols + 5] = 1;
    const v1 = {
      v: 1, cols, rows, seed: 9, town: 'Altdorf', start: [5, 7], ter: new Array(N).fill(0), road, conn, kind, split,
      b: [{ x: 5, y: 6, t: 'bakery', c: '#e0893a', n: '', door: 2 }, { x: 4, y: 8, t: 'house', c: '#d9503f', n: 'Frei', door: 0 }],
      money: 321, earned: 50, trips: 14, level: 2, mood: 66, time: 500, sandbox: false, hT: 5,
    };
    const s = deserialize(v1);
    expect(s.v).toBe(2);
    expect(s.money).toBe(321);
    expect(s.kind[7 * cols + 5]).toBe(KIND.LIGHT);
    expect(s.lightA[7 * cols + 5]).toBe(9);
    const g = new Game(s);
    g.addGateIfMissing();
    expect(g.gate()).toBeDefined();
    expect(g.s.b.find((b) => b.t === 'bakery')!.door).toBe(2);
  });
});

describe('review regressions', () => {
  it('a huge seed still recreates the same map after saving', () => {
    const g = createGame({ seed: 9999999999, mapType: 'river', size: 'S', sandbox: false, portrait: false });
    const again = createGame({ seed: deserialize(JSON.parse(JSON.stringify(serialize(g.s)))).seed, mapType: 'river', size: 'S', sandbox: false, portrait: false });
    expect(Array.from(again.s.ter)).toEqual(Array.from(g.s.ter));
  });

  it('link refuses tiles without road', () => {
    const g = sandbox(31);
    const i = g.s.road.findIndex((r, k) => !r && g.bld[k] < 0 && g.s.ter[k] === 0 && !g.s.road[k + 1] && g.bld[k + 1] < 0 && g.s.ter[k + 1] === 0);
    g.placeRoad(i);
    expect(g.link(i, i + 1)).toBe(false);
    expect(g.s.conn[i]).toBe(0);
  });

  it('undo keeps money consistent when a house was built on an erased road', () => {
    const g = createGame({ seed: 12, mapType: 'river', size: 'S', sandbox: false, portrait: false });
    const i = g.s.road.findIndex((r) => r > 0);
    g.pushUndo();
    g.erase(i);
    const afterErase = g.s.money;
    g.addBuilding(i % g.s.cols, Math.floor(i / g.s.cols), 'house');
    g.undo();
    expect(g.s.road[i]).toBe(0);
    expect(g.s.money).toBe(afterErase);
    expect(g.s.ter[i]).toBe(0);
  });
});
