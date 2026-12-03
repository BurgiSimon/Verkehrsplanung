/**
 * How a toast competes for space:
 * - 'normal': game news (level-up, badge, season). Waits its turn and then shows for its full time.
 * - 'now': direct feedback to something the player just did. Shows at once, next to game news
 *   (where there is room for only one toast, in its place: the news then waits).
 * - 'low': a passing note (the "− CHF" after a drag). Never waits and never pushes others away.
 */
export type ToastPrio = 'normal' | 'now' | 'low';

/** One message in the toast stack. `until` is set once it is on screen. */
export interface Toast {
  id: number;
  msg: string;
  ms: number;
  prio: ToastPrio;
  until: number;
}

/**
 * Decides which toasts are on screen, without touching the DOM.
 * Up to `max` game messages show at once, each for its full time; more wait in line,
 * so a level-up message is never replaced by the badge that follows it.
 */
export class ToastQueue {
  visible: Toast[] = [];
  waiting: Toast[] = [];
  /**
   * Room for one toast only (short landscape phones). Feedback then takes the place of the
   * game news on screen, which steps back to the front of the line and later shows in full.
   */
  single = false;
  private nextId = 1;

  constructor(readonly max = 2, readonly maxWaiting = 6) {}

  push(msg: string, ms: number, now: number, prio: ToastPrio = 'normal'): void {
    const same = this.visible.find((t) => t.msg === msg);
    if (same) { same.until = Math.max(same.until, now + ms); return; }
    if (this.waiting.some((t) => t.msg === msg)) return;
    const item: Toast = { id: this.nextId++, msg, ms, prio, until: 0 };
    if (prio === 'low') {
      if (this.waiting.length || this.visible.some((t) => t.prio !== 'low')) return;
      this.visible = [];
      this.show(item, now);
      return;
    }
    // anything real replaces a passing note at once
    this.visible = this.visible.filter((t) => t.prio !== 'low');
    if (prio === 'now') {
      // newer feedback replaces older feedback; game news stays (with one slot, it waits)
      this.visible = this.visible.filter((t) => t.prio !== 'now');
      this.show(item, now);
      this.fitSingle();
    } else if (this.room()) this.show(item, now);
    else if (this.waiting.length < this.maxWaiting) this.waiting.push(item);
  }

  /** Drops expired toasts and moves waiting ones up. */
  update(now: number): void {
    this.visible = this.visible.filter((t) => t.until > now);
    this.fitSingle();
    while (this.room() && this.waiting.length) this.show(this.waiting.shift()!, now);
  }

  /** Whether game news can show now. Feedback toasts do not take its slots, except with a single slot. */
  private room(): boolean {
    if (this.single) return !this.visible.some((t) => t.prio !== 'low');
    return this.visible.filter((t) => t.prio === 'normal').length < this.max;
  }

  /** With a single slot, keeps one toast (feedback first); news beyond it goes back to the front of the line. */
  private fitSingle(): void {
    if (!this.single || this.visible.length < 2) return;
    const keep = this.visible.find((t) => t.prio === 'now') ?? this.visible[0];
    const back = this.visible.filter((t) => t !== keep && t.prio === 'normal');
    for (const t of back) t.until = 0;
    this.visible = [keep];
    this.waiting.unshift(...back);
  }

  /** When the next toast expires, or null if none is showing. */
  nextChange(): number | null {
    return this.visible.length ? Math.min(...this.visible.map((t) => t.until)) : null;
  }

  private show(t: Toast, now: number): void {
    t.until = now + t.ms;
    this.visible.push(t);
  }
}
