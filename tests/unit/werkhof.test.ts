import { describe, expect, it } from 'vitest';
import { COST, INV_KEYS, KIND, ROAD, STOP, TER, YEAR, type Tool } from '../../src/core/constants';
import { createGame, type Game } from '../../src/core/game';
import { hash } from '../../src/core/rng';
import { deserialize, serialize } from '../../src/core/save';
import { createLine, deleteLine, setLineVehicles } from '../../src/core/transit';
import type { GameEvent } from '../../src/core/types';
import { grant, needRail, needRoad } from '../../src/core/werkhof';
import { dayStart } from '../../src/core/year';
import { give, lay, noFog, yearGame } from './helpers';

/** Keys of the toasts the game shows from now on. */
function toasts(g: Game): string[] {
  const out: string[] = [];
  g.on((e) => { if (e.type === 'toast') out.push(e.key); });
  return out;
}

/** Top-left corner of a w×h block of buildable land inside the bounds, as close to the start as possible. */
function block(g: Game, w: number, h: number): [number, number] {
  const S = g.s, [sx, sy] = S.start;
  let best: [number, number] | null = null, bd = Infinity;
  for (let y = 1; y + h < S.rows; y++) for (let x = 1; x + w < S.cols; x++) {
    let ok = true;
    for (let dy = 0; dy < h && ok; dy++) for (let dx = 0; dx < w && ok; dx++) {
      const i = g.I(x + dx, y + dy);
      ok = g.freeT(i) && g.inBounds(i);
    }
    const d = Math.abs(x - sx) + Math.abs(y - sy);
    if (ok && d < bd) { bd = d; best = [x, y]; }
  }
  if (!best) throw new Error(`no free ${w}×${h} block`);
  return best;
}

/** First tile that satisfies `ok`. */
function find(g: Game, ok: (i: number) => boolean): number {
  for (let i = 0; i < g.s.ter.length; i++) if (ok(i)) return i;
  throw new Error('no such tile');
}

/** Is tile i a straight piece of the regional railway that a road could cross? */
function crossable(g: Game, i: number): boolean {
  const S = g.s;
  return S.rmain[i] > 0 && S.ter[i] === TER.GRASS && !S.road[i] && !S.stop[i] && !S.portals.includes(i) && (S.rconn[i] === 5 || S.rconn[i] === 10);
}

describe('Werkhof inventory', () => {
  it('starts with what the start village uses plus the start pieces of the map size', () => {
    for (const size of ['S', 'M', 'L'] as const) {
      const g = yearGame(4711, 'river', size), S = g.s, used = g.used();
      expect(used.road).toBe(S.freeRoads.length);
      expect(used.road).toBeGreaterThan(0);
      expect(S.yr!.inv).toEqual({ ...used, road: used.road + YEAR.start.road[size], park: used.park + YEAR.start.park });
      expect(g.free('road')).toBe(YEAR.start.road[size]);
      expect(g.free('park')).toBe(1);
      for (const k of INV_KEYS) if (k !== 'road' && k !== 'park') expect(g.free(k), k).toBe(0);
    }
    expect(YEAR.start.road.S).toBe(26);
  });

  it('counts the pieces on the map: streets, main roads and bridges', () => {
    const g = yearGame(4711), S = g.s;
    noFog(g);
    const [x, y] = block(g, 3, 1), road0 = g.used().road;
    lay(g, x, y, x + 2, y);
    expect(g.used().road).toBe(road0 + 3);
    expect(g.free('road')).toBe(YEAR.start.road.S - 3);
    // an upgrade takes a main road piece and gives the street piece back
    give(g, { main: 1 });
    expect(g.placeRoad(g.I(x, y), ROAD.MAIN)).toBe(true);
    expect([g.used().main, g.used().road, g.free('main')]).toEqual([1, road0 + 2, 0]);
    const w = find(g, (i) => S.ter[i] === TER.WATER && !S.rail[i]);
    give(g, { bridge: 1 });
    expect(g.placeRoad(w)).toBe(true);
    expect([g.used().bridge, g.used().road, g.free('bridge')]).toEqual([1, road0 + 2, 0]);
    // erasing gives everything back at once
    for (const i of [g.I(x, y), g.I(x + 1, y), g.I(x + 2, y), w]) g.erase(i);
    expect([g.free('road'), g.free('main'), g.free('bridge')]).toEqual([YEAR.start.road.S, 1, 1]);
  });

  it('says which piece a road or a track uses up', () => {
    const g = yearGame(4711, 'alps'), S = g.s;
    const land = find(g, (i) => g.freeT(i)), w = find(g, (i) => S.ter[i] === TER.WATER && !S.rail[i]), r = find(g, (i) => S.ter[i] === TER.ROCK && !S.rail[i]);
    expect([needRoad(g, land, ROAD.LOCAL), needRoad(g, land, ROAD.MAIN), needRoad(g, w, ROAD.MAIN), needRoad(g, r, ROAD.LOCAL)])
      .toEqual(['road', 'main', 'bridge', 'tunnel']);
    expect([needRail(g, land), needRail(g, w), needRail(g, r)]).toEqual(['rail', 'bridge', 'tunnel']);
    const street = S.freeRoads[0];
    expect([needRoad(g, street, ROAD.LOCAL), needRoad(g, street, ROAD.MAIN)]).toEqual([null, 'main']);
    expect(needRail(g, find(g, (i) => S.rail[i] > 0))).toBe(null);
  });

  it('refuses a street when the Werkhof is empty, and changes nothing', () => {
    const g = yearGame(4711), S = g.s, keys = toasts(g);
    noFog(g);
    S.yr!.inv.road = g.used().road;
    const [x, y] = block(g, 1, 1), i = g.I(x, y), edits = g.editN;
    const sfx: string[] = [];
    g.on((e) => { if (e.type === 'sfx') sfx.push(e.name); });
    expect(g.placeRoad(i)).toBe(false);
    expect([S.road[i], g.editN, keys, sfx]).toEqual([0, edits, ['toast.werkhof.road'], ['error']]);
    expect(g.take('road')).toBe(false);
    give(g, { road: 1 });
    expect(g.take('road')).toBe(true);
    expect(g.take('road', 2)).toBe(false);
  });

  it('needs bridge pieces on water and tunnel pieces in rock', () => {
    for (const mapType of ['river', 'alps'] as const) {
      const g = yearGame(4711, mapType), S = g.s, keys = toasts(g);
      noFog(g);
      const w = find(g, (i) => S.ter[i] === TER.WATER && !S.rail[i]);
      expect(g.placeRoad(w)).toBe(false);
      expect(g.placeRail(w)).toBe(false);
      expect(keys.splice(0)).toEqual(['toast.werkhof.bridge', 'toast.werkhof.bridge']);
      if (mapType === 'alps') {
        const r = find(g, (i) => S.ter[i] === TER.ROCK && !S.rail[i]);
        expect(g.placeRoad(r)).toBe(false);
        expect(keys.splice(0)).toEqual(['toast.werkhof.tunnel']);
        give(g, { tunnel: 1 });
        expect(g.placeRoad(r)).toBe(true);
        expect(g.used().tunnel).toBe(1);
      }
      expect(S.road[w]).toBe(0);
    }
  });

  it('roundabouts, lights, parks and overpasses need their pieces and give them back', () => {
    const g = yearGame(4711), S = g.s, keys = toasts(g);
    noFog(g);
    const [x, y] = block(g, 3, 2), mid = g.I(x + 1, y);
    lay(g, x, y, x + 2, y);
    lay(g, x + 1, y, x + 1, y + 1);
    expect(g.deg(mid)).toBeGreaterThanOrEqual(3);
    expect(g.toggleKreisel(mid)).toBe(false);
    expect(g.placeLight(mid)).toBe('fail');
    expect(keys.splice(0)).toEqual(['toast.werkhof.kreisel', 'toast.werkhof.ampel']);
    expect(S.kind[mid]).toBe(KIND.PLAIN);
    give(g, { kreisel: 1, ampel: 1 });
    expect(g.placeLight(mid)).toBe('ok');
    expect([g.free('ampel'), g.free('kreisel')]).toEqual([0, 1]);
    // a roundabout instead of the lights: the light goes back to the Werkhof
    expect(g.toggleKreisel(mid)).toBe(true);
    expect([g.free('ampel'), g.free('kreisel')]).toEqual([1, 0]);
    expect(g.erase(mid)).toBe(true);
    expect([S.kind[mid], g.free('kreisel')]).toEqual([KIND.PLAIN, 1]);

    // one park to start with
    const [px, py] = block(g, 2, 1), a = g.I(px, py), b = g.I(px + 1, py);
    expect(g.plantPark(a)).toBe(true);
    expect(g.plantPark(b)).toBe(false);
    expect(keys.splice(0)).toEqual(['toast.werkhof.park']);
    expect(g.erase(a)).toBe(true);
    expect(g.plantPark(b)).toBe(true);
    expect(g.used().park).toBe(1);

    // an overpass over the railway is a bridge piece
    const u = find(g, (i) => crossable(g, i));
    expect(g.placeRoad(u)).toBe(true);
    expect(g.toggleUnder(u)).toBe(false);
    expect(keys.splice(0)).toEqual(['toast.werkhof.bridge']);
    give(g, { bridge: 1 });
    expect(g.toggleUnder(u)).toBe(true);
    expect([S.kind[u], g.free('bridge')]).toEqual([KIND.UNDER, 0]);
    expect(g.toggleUnder(u)).toBe(true);
    expect(g.free('bridge')).toBe(1);
  });

  it('undo never leaves more in use than the Werkhof ever had', () => {
    const g = yearGame(4711), S = g.s;
    noFog(g);
    give(g, { main: 4, kreisel: 1, ampel: 1, park: 1, bus: 3 });
    const [x, y] = block(g, 7, 1);
    lay(g, x, y, x + 6, y);
    expect(g.placeStop(g.I(x + 1, y), STOP.BUS)).toBe('ok');
    expect(g.placeStop(g.I(x + 5, y), STOP.BUS)).toBe('ok');
    // random edits around the start, but the street with the two stops stays, so lines can always be made
    const [sx, sy] = S.start, area: number[] = [];
    for (let ty = sy - 5; ty <= sy + 5; ty++) for (let tx = sx - 6; tx <= sx + 6; tx++) if (g.inb(tx, ty) && ty !== y) area.push(g.I(tx, ty));
    const ops = ['road', 'road', 'road', 'erase', 'main', 'kreisel', 'ampel', 'park', 'stop', 'line', 'line', 'more', 'less', 'drop', 'undo', 'undo'] as const;
    const done: Record<string, number> = {};
    for (let n = 0; n < 200; n++) {
      const op = ops[Math.floor(hash(n, 1) * ops.length)], r = (k: number) => hash(n, k);
      const roads = area.filter((i) => S.road[i] > 0), stops = [...S.stop.keys()].filter((i) => S.stop[i] === STOP.BUS);
      const any = <T>(a: T[], k: number): T | undefined => a[Math.floor(r(k) * a.length)];
      const i = any(area, 2)!, rd = any(roads, 3) ?? i, l = any(S.lines, 4), before = g.editN;
      if (op !== 'undo') g.pushUndo();
      switch (op) {
        case 'road': {
          const len = 1 + Math.floor(r(5) * 4), tx = i % S.cols, ty = Math.floor(i / S.cols);
          if (r(6) < 0.5) lay(g, tx, ty, Math.min(S.cols - 1, tx + len), ty);
          else lay(g, tx, ty, tx, Math.min(S.rows - 1, ty + len));
          break;
        }
        case 'erase': g.erase(rd); break;
        case 'main': g.placeRoad(rd, ROAD.MAIN); break;
        case 'kreisel': g.toggleKreisel(rd); break;
        case 'ampel': g.placeLight(rd); break;
        case 'park': g.plantPark(i); break;
        case 'stop': g.placeStop(rd, STOP.BUS); break;
        case 'line': {
          const a = Math.floor(r(7) * stops.length), b = (a + 1 + Math.floor(r(8) * (stops.length - 1))) % stops.length;
          if (stops.length >= 2) createLine(g, 'bus', [stops[a], stops[b]], false);
          break;
        }
        case 'more': case 'less': if (l) setLineVehicles(g, l, l.n + (op === 'more' ? 1 : -1)); break;
        case 'drop': if (l) deleteLine(g, l); break;
        case 'undo': g.undo(); break;
      }
      if (op !== 'undo' && g.editN === before) g.dropUndo();
      if (g.editN !== before) done[op] = (done[op] ?? 0) + 1;
      g.flush();
      const used = g.used();
      for (const k of INV_KEYS) expect(used[k], `step ${n} (${op}): ${k}`).toBeLessThanOrEqual(S.yr!.inv[k]);
    }
    for (const op of ['road', 'erase', 'main', 'line', 'more', 'undo']) expect(done[op] ?? 0, op).toBeGreaterThan(0);
  });

  it('buses come from the Werkhof, and lines that undo brings back get only what is left', () => {
    const g = yearGame(4711), S = g.s, keys = toasts(g);
    noFog(g);
    const [x, y] = block(g, 7, 1), at = (k: number) => g.I(x + k, y);
    lay(g, x, y, x + 6, y);
    expect(g.placeStop(at(1), STOP.BUS)).toBe('fail');
    expect(keys.splice(0)).toEqual(['toast.werkhof.bus']);
    give(g, { bus: 2 });
    for (const k of [1, 3, 5]) expect(g.placeStop(at(k), STOP.BUS)).toBe('ok');
    g.pushUndo();
    const l1 = createLine(g, 'bus', [at(1), at(3)], false)!;
    g.pushUndo();
    const l2 = createLine(g, 'bus', [at(3), at(5)], false)!;
    expect([l1.n, l2.n, g.free('bus')]).toEqual([1, 1, 0]);
    expect(createLine(g, 'bus', [at(1), at(5)], false)).toBe(null);
    expect(setLineVehicles(g, l2, 2)).toBe(false);
    expect(keys.splice(0)).toEqual(['toast.werkhof.bus', 'toast.werkhof.bus']);
    g.pushUndo();
    deleteLine(g, l1);
    g.pushUndo();
    expect(setLineVehicles(g, l2, 2)).toBe(true);
    expect(setLineVehicles(g, l2, 3)).toBe(false);
    expect(S.lines.map((l) => [l.id, l.n])).toEqual([[l2.id, 2]]);
    g.undo();
    expect(S.lines.map((l) => [l.id, l.n])).toEqual([[l2.id, 2]]);
    // the deleted line comes back, but both buses run on the other one now
    g.undo();
    expect(S.lines.map((l) => [l.id, l.n])).toEqual([[l1.id, 0], [l2.id, 2]]);
    expect(g.used().bus).toBe(2);
    g.flush();
    expect(g.cars.filter((c) => c.kind === 'bus' && !c.dead && c.line === l1.id)).toEqual([]);
    expect(setLineVehicles(g, l1, 1)).toBe(false);
    // and a saved village keeps that line without a bus
    expect(deserialize(JSON.parse(JSON.stringify(serialize(S)))).lines.map((l) => l.n)).toEqual([0, 2]);
  });

  it('has no money: building, erasing, undo and running buses leave it at 0', () => {
    const g = yearGame(4711), S = g.s, keys = toasts(g);
    noFog(g);
    give(g, { bus: 2, park: 1 });
    const [x, y] = block(g, 7, 2), at = (k: number) => g.I(x + k, y);
    g.pushUndo();
    lay(g, x, y, x + 6, y);
    g.plant(g.I(x, y + 1));
    g.plantPark(g.I(x + 1, y + 1));
    g.erase(g.I(x, y + 1));
    g.undo();
    lay(g, x, y, x + 6, y);
    g.placeStop(at(1), STOP.BUS);
    g.placeStop(at(5), STOP.BUS);
    const l = createLine(g, 'bus', [at(1), at(5)], false)!;
    expect(setLineVehicles(g, l, 2)).toBe(true);
    expect([S.money, S.earned, g.otherSpent]).toEqual([0, 0, 0]);
    expect([g.canPay(1e9), g.pay(1e9), g.payOther(1e9)]).toEqual([true, true, true]);
    g.refund(50);
    expect([S.money, S.earned, g.otherSpent]).toEqual([0, 0, 0]);
    // no running costs at midnight
    const days = S.stats.days.length;
    S.time = dayStart(2) - 0.5;
    for (let k = 0; k < 60; k++) g.tick(1 / 30);
    expect(S.stats.days.length).toBe(days + 1);
    expect([S.money, S.earned]).toEqual([0, 0]);
    expect(keys).not.toContain('toast.upkeep');
    expect(keys).not.toContain('toast.money');
    expect(keys).not.toContain('toast.treeFee');
  });

  it('builds nothing in the fog', () => {
    const g = yearGame(4711), S = g.s, keys = toasts(g), [sx, sy] = S.start;
    S.yr!.bounds = [sx - 2, sy - 2, sx + 2, sy + 2];
    expect([g.inBounds(g.I(sx - 2, sy - 2)), g.inBounds(g.I(sx + 2, sy + 2)), g.inBounds(g.I(sx + 3, sy)), g.inBounds(g.I(sx, sy - 3))])
      .toEqual([true, true, false, false]);
    give(g, { rail: 1, station: 1, bus: 1 });
    const out = find(g, (i) => !g.inBounds(i) && g.freeT(i) && S.ter[i] === TER.GRASS), edits = g.editN;
    expect([g.placeRoad(out), g.placeRail(out), g.plantPark(out), g.plant(out), g.placeStop(out, STOP.BUS)]).toEqual([false, false, false, false, 'fail']);
    expect(keys).toEqual(Array(5).fill('toast.fog'));
    expect([S.road[out], S.rail[out], S.ter[out], g.editN]).toEqual([0, 0, TER.GRASS, edits]);
    // the classic game has no fog
    const c = createGame({ seed: 4711, mapType: 'river', size: 'S', sandbox: false, portrait: false });
    expect(c.inBounds(out)).toBe(true);
  });

  it('unlocks tools by what the Werkhof has had, the classic game by level', () => {
    const tools: Tool[] = ['road', 'main', 'kreisel', 'ampel', 'tree', 'erase', 'park', 'stop', 'line', 'rail', 'station'];
    const open = (g: Game) => [...tools, 'bridge', 'tunnel'].filter((t) => g.unlocked(t as Tool));
    const g = yearGame(4711);
    expect(open(g)).toEqual(['road', 'tree', 'erase', 'park']);
    give(g, { main: 1, kreisel: 1, ampel: 1, bus: 1, rail: 1, station: 1, bridge: 1, tunnel: 1 });
    expect(open(g)).toEqual([...tools, 'bridge', 'tunnel']);
    // even with none left: once granted, a tool stays in the dock
    g.s.yr!.inv.park = 0;
    expect(g.unlocked('park')).toBe(false);
    // a train alone is enough for the line tool, but not for bus stops
    const t = yearGame(4711);
    give(t, { train: 1, rail: 12, station: 2 });
    expect(open(t)).toEqual(['road', 'tree', 'erase', 'park', 'line', 'rail', 'station']);
    const c = createGame({ seed: 4711, mapType: 'river', size: 'S', sandbox: false, portrait: false });
    expect(open(c)).toEqual(['road', 'tree', 'erase']);
    c.s.level = 4;
    expect(open(c)).toEqual(['road', 'main', 'kreisel', 'ampel', 'tree', 'erase', 'park', 'stop', 'line', 'bridge']);
    expect(open(createGame({ seed: 4711, mapType: 'river', size: 'S', sandbox: true, portrait: false }))).toHaveLength(13);
  });

  it('a village with a train and no bus can run a train line', () => {
    const g = yearGame(4711), S = g.s, keys = toasts(g);
    noFog(g);
    give(g, { train: 1, rail: 12, station: 2 });
    const [x, y] = block(g, 6, 1), at = (k: number) => g.I(x + k, y);
    for (let k = 0; k < 6; k++) expect(g.placeRail(at(k))).toBe(true);
    for (let k = 0; k < 5; k++) expect(g.linkRail(at(k), at(k + 1))).toBe(true);
    expect([g.placeStop(at(1), STOP.STATION), g.placeStop(at(4), STOP.STATION)]).toEqual(['ok', 'ok']);
    expect(g.unlocked('line')).toBe(true);
    const l = createLine(g, 'rail', [at(1), at(4)], false)!;
    expect([l.n, g.free('train'), g.free('rail'), g.free('station')]).toEqual([1, 0, 6, 0]);
    expect(createLine(g, 'bus', [at(1), at(4)], false)).toBe(null);
    expect(keys).toEqual(['toast.lineStops']);
    expect(S.money).toBe(0);
  });

  it('an Ausbau piece gives a destination more hooks for orders', () => {
    const g = yearGame(4711), S = g.s, keys = toasts(g);
    const bk = S.b.find((b) => b.t === 'bakery')!, rate = bk.acc;
    expect(g.upgrade(bk)).toBe(false);
    expect(keys.splice(0)).toEqual(['toast.werkhof.ausbau']);
    give(g, { ausbau: 1 });
    expect(g.upgrade(bk)).toBe(true);
    expect([bk.lvl, bk.slots, g.used().ausbau, g.free('ausbau')]).toEqual([1, YEAR.slots.base + YEAR.slots.ausbau, 1, 0]);
    expect(g.upgrade(bk)).toBe(false);
    expect(keys.splice(0)).toEqual(['toast.werkhof.ausbau']);
    give(g, { ausbau: 5 });
    expect(g.upgrade(bk)).toBe(true);
    expect([bk.lvl, bk.slots]).toEqual([2, YEAR.slots.max]);
    // at most two levels; homes and the entrance are no destinations of a quarter
    expect([g.upgrade(bk), g.upgrade(g.houses()[0]), g.upgrade(g.gate()!)]).toEqual([false, false, false]);
    expect([bk.acc, S.money, g.otherSpent]).toEqual([rate, 0, 0]);
  });

  it('grants pieces and says why', () => {
    const g = yearGame(4711), events: GameEvent[] = [];
    g.on((e) => { if (e.type === 'grant') events.push(e); });
    const road = g.free('road');
    grant(g, 'road', 10, 'base');
    grant(g, 'bridge', 3, 'cross');
    expect([g.free('road'), g.free('bridge')]).toEqual([road + 10, 3]);
    expect(events).toEqual([{ type: 'grant', item: 'road', n: 10, why: 'base' }, { type: 'grant', item: 'bridge', n: 3, why: 'cross' }]);
  });

  it('the classic game still pays in francs and has no Werkhof', () => {
    const c = createGame({ seed: 4711, mapType: 'river', size: 'S', sandbox: false, portrait: false }), S = c.s, keys = toasts(c);
    const i = find(c, (j) => c.freeT(j) && S.ter[j] === TER.GRASS), money = S.money;
    expect(c.placeRoad(i)).toBe(true);
    expect(money - S.money).toBe(COST.road);
    expect([c.free('road'), c.take('kreisel', 99)]).toEqual([Infinity, true]);
    const w = find(c, (j) => S.ter[j] === TER.WATER && !S.rail[j]);
    expect(c.placeRoad(w)).toBe(false);
    expect(keys).toEqual(['toast.bridgeLocked']);
    // bus stops below the bus level are the UI's business; the core still builds and charges them
    const [x, y] = block(c, 3, 1);
    lay(c, x, y, x + 2, y);
    const before = S.money;
    expect([S.level, c.placeStop(c.I(x + 1, y), STOP.BUS), before - S.money]).toEqual([1, 'ok', COST.stop]);
    expect(keys).toEqual(['toast.bridgeLocked']);
  });
});
