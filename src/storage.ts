/**
 * Browser storage for saves: reads and writes that report failure instead of hiding it,
 * badges kept across villages, and "only one tab saves" ownership.
 */
import { ACHIEVEMENTS } from './core/achievements';
import { START_MONEY } from './core/constants';
import { createGame } from './core/game';
import type { GameState } from './core/types';

/** The village that was replaced last (new village, import), so it can be restored. */
export const PREV_KEY = 'kreiselglueck:save:prev';
/** Badges earned in any village: { id: day }. */
export const BADGES_KEY = 'kreiselglueck:badges';
/** The best Dorfjahr per map type and size: { 'river-S': hearts }. */
export const RECORDS_KEY = 'kreiselglueck:records';
/** Id of the tab that may write the save. */
export const OWNER_KEY = 'kreiselglueck:owner';
const PROBE_KEY = 'kreiselglueck:probe';
const CHANNEL = 'kreiselglueck';

export type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** localStorage, or null when the browser blocks it (sandboxed frame, blocked site data). */
export function getStore(): Store | null {
  try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; }
}

/** True when a small test value can be written and removed again. */
export function canStore(s: Store | null = getStore()): boolean {
  if (!s) return false;
  try { s.setItem(PROBE_KEY, '1'); s.removeItem(PROBE_KEY); return true; } catch { return false; }
}

export function read(key: string, s: Store | null = getStore()): string | null {
  try { return s ? s.getItem(key) : null; } catch { return null; }
}

/** Why a write failed: storage is full, or the browser does not allow it at all. */
export type WriteResult = 'ok' | 'full' | 'blocked';

function isQuotaError(e: unknown): boolean {
  const x = e as { name?: unknown; code?: unknown } | null;
  return !!x && (x.name === 'QuotaExceededError' || x.name === 'NS_ERROR_DOM_QUOTA_REACHED' || x.code === 22 || x.code === 1014);
}

/** Writes a value and says why it failed, if it did. */
export function tryWrite(key: string, value: string, s: Store | null = getStore()): WriteResult {
  if (!s) return 'blocked';
  try { s.setItem(key, value); return 'ok'; } catch (e) { return isQuotaError(e) ? 'full' : 'blocked'; }
}

/** Writes a value. False when storage is full or blocked. */
export function write(key: string, value: string, s: Store | null = getStore()): boolean {
  return tryWrite(key, value, s) === 'ok';
}

export function remove(key: string, s: Store | null = getStore()): void {
  try { s?.removeItem(key); } catch { /* blocked */ }
}

// ------------------------------------------------------------------ badges
export type Badges = Record<string, number>;
const BADGE_IDS = new Set(ACHIEVEMENTS.map((a) => a.id));

/** Keeps known badge ids with a sane day number. */
export function cleanBadges(raw: unknown): Badges {
  const out: Badges = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (BADGE_IDS.has(k) && typeof v === 'number' && Number.isFinite(v) && v > 0) out[k] = Math.min(1e6, Math.round(v)) || 1;
  }
  return out;
}

/** Adds the badges from `from` that `into` lacks. Returns true if `into` changed. */
export function mergeBadges(into: Badges, from: Badges): boolean {
  let changed = false;
  for (const [k, v] of Object.entries(from)) {
    if (!into[k]) { into[k] = v; changed = true; }
  }
  return changed;
}

export function readBadges(s: Store | null = getStore()): Badges {
  const raw = read(BADGES_KEY, s);
  if (!raw) return {};
  try { return cleanBadges(JSON.parse(raw)); } catch { return {}; }
}

/** Merges badges into the stored set (read first, so nothing stored is dropped). */
export function storeBadges(add: Badges, s: Store | null = getStore()): boolean {
  const all = readBadges(s);
  mergeBadges(all, cleanBadges(add));
  return write(BADGES_KEY, JSON.stringify(all), s);
}

// ------------------------------------------------------------------ best years
export type Records = Record<string, number>;
const RECORD_ID = /^(river|lake|alps)-(S|M|L)$/;

/** The stored best years, with known map keys and whole, non-negative heart counts only. */
export function readRecords(s: Store | null = getStore()): Records {
  const out: Records = {};
  try {
    const raw = JSON.parse(read(RECORDS_KEY, s) ?? '{}') as unknown;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      if (RECORD_ID.test(k) && typeof v === 'number' && Number.isFinite(v) && v >= 0) out[k] = Math.min(1e9, Math.floor(v));
    }
  } catch { /* unreadable: no records */ }
  return out;
}

/** Notes a finished year on map `key` ('river-S'); only a better year replaces the best one. */
export function storeRecord(key: string, hearts: number, s: Store | null = getStore()): void {
  const all = readRecords(s);
  if (!RECORD_ID.test(key) || hearts <= (all[key] ?? 0)) return;
  all[key] = Math.floor(hearts);
  write(RECORDS_KEY, JSON.stringify(all), s);
}

// ------------------------------------------------------------------ tab ownership
export function newTabId(): string {
  try { if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID(); } catch { /* insecure context */ }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export interface TabLockOptions {
  store?: Store | null;
  /** Where 'storage' events arrive (the window). */
  events?: EventTarget | null;
  /** Use a BroadcastChannel as a second way to hear about other tabs. */
  channel?: boolean;
}

/**
 * Only one tab writes the village. The newest tab claims it; older tabs hear about that
 * (storage event or BroadcastChannel) or notice it before their next save, and stop saving.
 * Tabs that start together: whichever claim the storage keeps last wins, the other tab steps back.
 */
export class TabLock {
  readonly id = newTabId();
  lost = false;
  private claimed = false;
  private readonly s: Store | null;
  private bc: BroadcastChannel | null = null;

  constructor(private readonly onLost: () => void, o: TabLockOptions = {}) {
    this.s = o.store !== undefined ? o.store : getStore();
    const events = o.events !== undefined ? o.events : typeof window !== 'undefined' ? window : null;
    events?.addEventListener('storage', (e) => {
      if ((e as StorageEvent).key === OWNER_KEY) this.heard();
    });
    if (o.channel !== false && typeof BroadcastChannel === 'function') {
      try {
        this.bc = new BroadcastChannel(CHANNEL);
        this.bc.onmessage = (e: MessageEvent) => {
          const c = (e.data as { claim?: unknown } | null)?.claim;
          if (typeof c === 'string' && c !== this.id) this.heard();
        };
      } catch { this.bc = null; }
    }
  }

  /**
   * Another tab claimed. Before this tab's own claim that does not matter: this tab claims
   * next and is then the newest. After it, the stored owner decides, so a late or
   * crossing message cannot make both tabs step back.
   */
  private heard(): void {
    if (!this.claimed || this.lost) return;
    if (read(OWNER_KEY, this.s) !== this.id) this.lose();
  }

  /** Makes this tab the one that saves; other tabs stop. */
  claim(): void {
    this.claimed = true;
    if (!this.s) return;
    // if even this tiny write fails, clear the old owner so this tab does not lock itself out
    if (!write(OWNER_KEY, this.id, this.s)) remove(OWNER_KEY, this.s);
    try { this.bc?.postMessage({ claim: this.id }); } catch { /* closed */ }
  }

  /** True while this tab may save. Notices a takeover that no event reported. */
  check(): boolean {
    if (this.lost) return false;
    const owner = read(OWNER_KEY, this.s);
    if (owner === null) write(OWNER_KEY, this.id, this.s);
    else if (owner !== this.id) { this.lose(); return false; }
    return true;
  }

  close(): void { this.bc?.close(); this.bc = null; }

  private lose(): void {
    if (this.lost) return;
    this.lost = true;
    this.onLost();
  }
}

// ------------------------------------------------------------------ previous village
const BUILD_STATS = ['roundabouts', 'mainRoads', 'trees', 'bridges', 'lightTweaks'] as const;

/**
 * True when a village holds work worth keeping when something replaces it: a level reached,
 * money spent, a heart or a vote in the Dorfjahr, or anything built or removed. A village that
 * was only looked at is not, so it never pushes a real one out of the "previous village" slot.
 */
export function worthKeeping(S: GameState): boolean {
  if (S.level > 1) return true;
  if (S.mode === 'cozy' && S.money !== START_MONEY + S.earned) return true;
  if (S.yr && (S.trips > 0 || S.yr.votes > 0)) return true;
  if (BUILD_STATS.some((k) => (S.stats?.[k] ?? 0) > 0)) return true;
  // plain roads leave no other trace: compare with the map as it was founded
  try {
    const fresh = createGame({ seed: S.seed, mapType: S.mapType, size: S.size, mode: S.mode, hard: S.yr?.hard, town: S.town, portrait: S.rows > S.cols }).s;
    if (fresh.cols !== S.cols || fresh.rows !== S.rows) return true;
    for (let i = 0; i < S.road.length; i++) if (S.road[i] !== fresh.road[i] || S.conn[i] !== fresh.conn[i]) return true;
    return false;
  } catch {
    return true;
  }
}
