/**
 * How a toast competes for space:
 * - 'normal': game news (level-up, badge, season). Waits its turn and then shows for its full time.
 * - 'now': direct feedback to something the player just did. Shows at once, next to game news.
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
      // newer feedback replaces older feedback; game news stays
      this.visible = this.visible.filter((t) => t.prio !== 'now');
      this.show(item, now);
    } else if (this.news() < this.max) this.show(item, now);
    else if (this.waiting.length < this.maxWaiting) this.waiting.push(item);
  }

  /** Drops expired toasts and moves waiting ones up. */
  update(now: number): void {
    this.visible = this.visible.filter((t) => t.until > now);
    while (this.news() < this.max && this.waiting.length) this.show(this.waiting.shift()!, now);
  }

  /** Game news on screen (feedback toasts do not take its slots). */
  private news(): number {
    return this.visible.filter((t) => t.prio === 'normal').length;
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
