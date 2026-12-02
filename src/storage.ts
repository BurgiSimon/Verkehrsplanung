/**
 * Browser storage for saves: reads and writes that report failure instead of hiding it,
 * badges kept across villages, and "only one tab saves" ownership.
 */
import { ACHIEVEMENTS } from './core/achievements';

/** The village that was replaced last (new village, import), so it can be restored. */
export const PREV_KEY = 'kreiselglueck:save:prev';
/** Badges earned in any village: { id: day }. */
export const BADGES_KEY = 'kreiselglueck:badges';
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

/** Writes a value. False when storage is full or blocked. */
export function write(key: string, value: string, s: Store | null = getStore()): boolean {
  if (!s) return false;
  try { s.setItem(key, value); return true; } catch { return false; }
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
 */
export class TabLock {
  readonly id = newTabId();
  lost = false;
  private readonly s: Store | null;
  private bc: BroadcastChannel | null = null;

  constructor(private readonly onLost: () => void, o: TabLockOptions = {}) {
    this.s = o.store !== undefined ? o.store : getStore();
    const events = o.events !== undefined ? o.events : typeof window !== 'undefined' ? window : null;
    events?.addEventListener('storage', (e) => {
      const se = e as StorageEvent;
      if (se.key === OWNER_KEY && se.newValue !== this.id) this.lose();
    });
    if (o.channel !== false && typeof BroadcastChannel === 'function') {
      try {
        this.bc = new BroadcastChannel(CHANNEL);
        this.bc.onmessage = (e: MessageEvent) => {
          const c = (e.data as { claim?: unknown } | null)?.claim;
          if (typeof c === 'string' && c !== this.id) this.lose();
        };
      } catch { this.bc = null; }
    }
  }

  /** Makes this tab the one that saves; other tabs stop. */
  claim(): void {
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
