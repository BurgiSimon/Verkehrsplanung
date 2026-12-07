import { describe, expect, it } from 'vitest';
import { ROAD } from '../../src/core/constants';
import { createGame } from '../../src/core/game';
import { deserialize, serialize } from '../../src/core/save';
import { applySettings, type Settings } from '../../src/settings';
import {
  BADGES_KEY, OWNER_KEY, RECORDS_KEY, TabLock, canStore, cleanBadges, mergeBadges, read, readBadges, readRecords, storeBadges, storeRecord, tryWrite,
  worthKeeping, write,
  type Store,
} from '../../src/storage';

/** In-memory localStorage that can be made full or blocked. */
class MemStore implements Store {
  m = new Map<string, string>();
  full = false;
  blocked = false;
  getItem(k: string): string | null { return this.m.get(k) ?? null; }
  setItem(k: string, v: string): void {
    if (this.blocked) throw Object.assign(new Error('blocked'), { name: 'SecurityError' });
    if (this.full) throw Object.assign(new Error('full'), { name: 'QuotaExceededError' });
    this.m.set(k, String(v));
  }
  removeItem(k: string): void { this.m.delete(k); }
}

const storageEvent = (key: string, newValue: string | null) => Object.assign(new Event('storage'), { key, newValue });
const tick = (ms = 30) => new Promise((r) => setTimeout(r, ms));

describe('storage helpers', () => {
  it('report failed writes instead of hiding them', () => {
    const s = new MemStore();
    expect(canStore(s)).toBe(true);
    expect(write('a', '1', s)).toBe(true);
    s.full = true;
    expect(canStore(s)).toBe(false);
    expect(write('a', '2', s)).toBe(false);
    expect(read('a', s)).toBe('1');
    expect(canStore(null)).toBe(false);
    expect(write('a', '1', null)).toBe(false);
    expect(read('a', null)).toBeNull();
  });

  it('tell a full storage from a blocked one', () => {
    const s = new MemStore();
    expect(tryWrite('a', '1', s)).toBe('ok');
    s.full = true;
    expect(tryWrite('a', '1', s)).toBe('full');
    s.full = false;
    s.blocked = true;
    expect(tryWrite('a', '1', s)).toBe('blocked');
    expect(tryWrite('a', '1', null)).toBe('blocked');
  });
});

describe('badges across villages', () => {
  it('keeps only known badges with sane days', () => {
    expect(cleanBadges({ firstTrip: 3, nope: 1, kreisel: 'x', bridge: -1, trips100: 2.6 })).toEqual({ firstTrip: 3, trips100: 3 });
    expect(cleanBadges(null)).toEqual({});
    expect(cleanBadges(['firstTrip'])).toEqual({});
  });

  it('merges without dropping or moving earlier days', () => {
    const a = { firstTrip: 2 };
    expect(mergeBadges(a, { firstTrip: 9, kreisel: 5 })).toBe(true);
    expect(a).toEqual({ firstTrip: 2, kreisel: 5 });
    expect(mergeBadges(a, { kreisel: 1 })).toBe(false);
  });

  it('stores the union and survives a broken entry', () => {
    const s = new MemStore();
    expect(readBadges(s)).toEqual({});
    storeBadges({ firstTrip: 1 }, s);
    storeBadges({ kreisel: 4 }, s);
    expect(readBadges(s)).toEqual({ firstTrip: 1, kreisel: 4 });
    s.setItem(BADGES_KEY, '{oops');
    expect(readBadges(s)).toEqual({});
    s.full = true;
    expect(storeBadges({ bridge: 1 }, s)).toBe(false);
  });

  it('a new village starts empty, so badges must come from the profile', () => {
    const g = createGame({ seed: 3, mapType: 'river', size: 'S', sandbox: false, portrait: false });
    expect(g.s.achievements).toEqual({});
    const s = new MemStore();
    storeBadges({ firstTrip: 1, level5: 7 }, s);
    mergeBadges(g.s.achievements, readBadges(s));
    // the merged badges survive the village's own save
    expect(deserialize(JSON.parse(JSON.stringify(serialize(g.s)))).achievements).toEqual({ firstTrip: 1, level5: 7 });
  });
});

describe('one tab saves', () => {
  it('the newest tab takes over and the older one stops', () => {
    const s = new MemStore(), ev = new EventTarget();
    let lostA = 0;
    const a = new TabLock(() => lostA++, { store: s, events: ev, channel: false });
    const b = new TabLock(() => undefined, { store: s, events: new EventTarget(), channel: false });
    a.claim();
    expect(a.check()).toBe(true);
    b.claim();
    expect(s.getItem(OWNER_KEY)).toBe(b.id);
    ev.dispatchEvent(storageEvent(OWNER_KEY, b.id));
    expect(a.lost).toBe(true);
    expect(lostA).toBe(1);
    expect(a.check()).toBe(false);
    ev.dispatchEvent(storageEvent(OWNER_KEY, b.id));
    expect(lostA).toBe(1);
    expect(b.check()).toBe(true);
  });

  it('notices a takeover before saving even without an event', () => {
    const s = new MemStore();
    let lost = 0;
    const a = new TabLock(() => lost++, { store: s, events: null, channel: false });
    const b = new TabLock(() => undefined, { store: s, events: null, channel: false });
    a.claim();
    b.claim();
    expect(a.check()).toBe(false);
    expect(lost).toBe(1);
  });

  it('ignores other keys and does not lock itself out when storage is full', () => {
    const s = new MemStore(), ev = new EventTarget();
    const a = new TabLock(() => undefined, { store: s, events: ev, channel: false });
    const b = new TabLock(() => undefined, { store: s, events: null, channel: false });
    a.claim();
    ev.dispatchEvent(storageEvent('kreiselglueck:save:v2', '{}'));
    expect(a.lost).toBe(false);
    s.full = true;
    b.claim();
    expect(s.getItem(OWNER_KEY)).toBeNull();
    expect(b.check()).toBe(true);
    // without storage there is nothing to own, and nothing stops the tab
    const c = new TabLock(() => undefined, { store: null, events: null, channel: false });
    c.claim();
    expect(c.check()).toBe(true);
  });

  it('tabs that start together: only the one whose claim was stored last keeps saving', () => {
    const s = new MemStore(), evA = new EventTarget(), evB = new EventTarget();
    const a = new TabLock(() => undefined, { store: s, events: evA, channel: false });
    const b = new TabLock(() => undefined, { store: s, events: evB, channel: false });
    // B hears A's claim before it has claimed itself: B claims next anyway, so it stays
    a.claim();
    evB.dispatchEvent(storageEvent(OWNER_KEY, a.id));
    expect(b.lost).toBe(false);
    b.claim();
    evA.dispatchEvent(storageEvent(OWNER_KEY, b.id));
    expect(a.lost).toBe(true);
    // a late echo of A's claim does not make B step back as well
    evB.dispatchEvent(storageEvent(OWNER_KEY, a.id));
    expect(b.lost).toBe(false);
    expect(b.check()).toBe(true);
    expect(a.check()).toBe(false);
  });

  it('claims that cross each other leave exactly one tab saving', () => {
    const s = new MemStore(), evA = new EventTarget(), evB = new EventTarget();
    const a = new TabLock(() => undefined, { store: s, events: evA, channel: false });
    const b = new TabLock(() => undefined, { store: s, events: evB, channel: false });
    a.claim();
    b.claim();
    // both events arrive after both claims
    evB.dispatchEvent(storageEvent(OWNER_KEY, a.id));
    evA.dispatchEvent(storageEvent(OWNER_KEY, b.id));
    expect([a.lost, b.lost]).toEqual([true, false]);
  });

  it('a newer tab that cannot write the owner still takes over', () => {
    const s = new MemStore(), ev = new EventTarget();
    const a = new TabLock(() => undefined, { store: s, events: ev, channel: false });
    const b = new TabLock(() => undefined, { store: s, events: null, channel: false });
    a.claim();
    s.full = true;
    b.claim();
    ev.dispatchEvent(storageEvent(OWNER_KEY, null));
    expect(a.lost).toBe(true);
    expect(b.check()).toBe(true);
  });

  it('hears other tabs over a BroadcastChannel', async () => {
    if (typeof BroadcastChannel !== 'function') return;
    const s = new MemStore();
    let lost = 0;
    const a = new TabLock(() => lost++, { store: s, events: null });
    const b = new TabLock(() => undefined, { store: s, events: null });
    try {
      a.claim();
      // B claims before A's message arrives; the stored owner (B) decides
      b.claim();
      await tick();
      expect(lost).toBe(1);
      expect(b.lost).toBe(false);
    } finally {
      a.close();
      b.close();
    }
  });
});

describe('previous village', () => {
  const fresh = (sandbox: boolean, seed = 11) => createGame({ seed, mapType: 'river', size: 'S', sandbox, portrait: false });

  it('a village that was only looked at is not worth keeping', () => {
    for (const sandbox of [false, true]) {
      const g = fresh(sandbox);
      // watching: a few trips and hearts, no level yet
      for (let k = 0; k < 25 * 60; k++) g.tick(1 / 25);
      expect(g.s.level).toBe(1);
      expect(worthKeeping(g.s)).toBe(false);
      // also after a save and reload
      expect(worthKeeping(deserialize(JSON.parse(JSON.stringify(serialize(g.s)))))).toBe(false);
    }
    const p = createGame({ seed: 4, mapType: 'alps', size: 'M', sandbox: false, portrait: true });
    expect(worthKeeping(p.s)).toBe(false);
  });

  it('a level, money spent or anything built is', () => {
    const lvl = fresh(false);
    lvl.s.level = 2;
    expect(worthKeeping(lvl.s)).toBe(true);
    const spent = fresh(false);
    spent.s.money -= 10;
    expect(worthKeeping(spent.s)).toBe(true);
    const tree = fresh(true);
    tree.s.stats.trees = 1;
    expect(worthKeeping(tree.s)).toBe(true);
    // a plain road in free building (no money involved), also after a reload
    const road = fresh(true);
    const i = road.s.road.findIndex((x, k) => x === 0 && road.s.ter[k] === road.s.ter[road.s.road.findIndex((y) => y > 0)]);
    road.s.road[i] = ROAD.LOCAL;
    expect(worthKeeping(road.s)).toBe(true);
    expect(worthKeeping(deserialize(JSON.parse(JSON.stringify(serialize(road.s)))))).toBe(true);
  });

  it('a Dorfjahr is once it has a heart or a vote', () => {
    const year = () => createGame({ mode: 'year', seed: 11, mapType: 'river', size: 'S', portrait: false, hard: true });
    const g = year();
    expect(worthKeeping(g.s)).toBe(false);
    expect(worthKeeping(deserialize(JSON.parse(JSON.stringify(serialize(g.s)))))).toBe(false);
    g.s.trips = 1;
    expect(worthKeeping(g.s)).toBe(true);
    const voted = year();
    voted.s.yr!.votes = 1;
    expect(worthKeeping(voted.s)).toBe(true);
  });
});

describe('best years', () => {
  it('keep the best hearts per map', () => {
    const s = new MemStore();
    expect(readRecords(s)).toEqual({});
    storeRecord('river-S', 120, s);
    storeRecord('river-S', 90, s);
    expect(readRecords(s)).toEqual({ 'river-S': 120 });
    storeRecord('alps-M', 40, s);
    storeRecord('river-S', 150, s);
    expect(readRecords(s)).toEqual({ 'river-S': 150, 'alps-M': 40 });
    expect(JSON.parse(s.getItem(RECORDS_KEY)!)).toEqual({ 'river-S': 150, 'alps-M': 40 });
  });

  it('ignore unknown maps and bad numbers, and survive broken or blocked storage', () => {
    const s = new MemStore();
    s.setItem(RECORDS_KEY, JSON.stringify({ 'river-S': 12.7, 'moon-S': 5, 'lake-M': -1, 'lake-L': 'x', 'alps-S': Number.MAX_VALUE }));
    expect(readRecords(s)).toEqual({ 'river-S': 12, 'alps-S': 1e9 });
    storeRecord('moon-S', 3, s);
    expect(readRecords(s)['moon-S']).toBeUndefined();
    s.setItem(RECORDS_KEY, '{oops');
    expect(readRecords(s)).toEqual({});
    s.blocked = true;
    expect(() => storeRecord('lake-S', 7, s)).not.toThrow();
    expect(() => storeRecord('lake-S', 7, null)).not.toThrow();
    expect(readRecords(null)).toEqual({});
  });
});

describe('settings', () => {
  it('take valid fields from a host snapshot', () => {
    const base: Settings = { lang: 'de', music: 0.6, sfx: 0.8, muted: false, reducedMotion: false, grid: false, nightFast: true };
    applySettings(base, { lang: 'en', music: 7, sfx: Number.NaN, muted: true, grid: 'yes' });
    expect(base).toEqual({ lang: 'en', music: 1, sfx: 0.8, muted: true, reducedMotion: false, grid: false, nightFast: true });
    expect(applySettings(base, null)).toBe(base);
  });
});
