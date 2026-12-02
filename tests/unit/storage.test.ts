import { describe, expect, it } from 'vitest';
import { createGame } from '../../src/core/game';
import { deserialize, serialize } from '../../src/core/save';
import { applySettings, type Settings } from '../../src/settings';
import {
  BADGES_KEY, OWNER_KEY, TabLock, canStore, cleanBadges, mergeBadges, read, readBadges, storeBadges, write, type Store,
} from '../../src/storage';

/** In-memory localStorage that can be made full. */
class MemStore implements Store {
  m = new Map<string, string>();
  full = false;
  getItem(k: string): string | null { return this.m.get(k) ?? null; }
  setItem(k: string, v: string): void {
    if (this.full) throw new Error('QuotaExceededError');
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

  it('hears other tabs over a BroadcastChannel', async () => {
    if (typeof BroadcastChannel !== 'function') return;
    const s1 = new MemStore(), s2 = new MemStore();
    let lost = 0;
    const a = new TabLock(() => lost++, { store: s1, events: null });
    const b = new TabLock(() => undefined, { store: s2, events: null });
    try {
      a.claim();
      await tick();
      expect(b.lost).toBe(true);
      b.lost = false;
      b.claim();
      await tick();
      expect(lost).toBe(1);
    } finally {
      a.close();
      b.close();
    }
  });
});

describe('settings', () => {
  it('take valid fields from a host snapshot', () => {
    const base: Settings = { lang: 'de', music: 0.6, sfx: 0.8, muted: false, reducedMotion: false, grid: false };
    applySettings(base, { lang: 'en', music: 7, sfx: Number.NaN, muted: true, grid: 'yes' });
    expect(base).toEqual({ lang: 'en', music: 1, sfx: 0.8, muted: true, reducedMotion: false, grid: false });
    expect(applySettings(base, null)).toBe(base);
  });
});
