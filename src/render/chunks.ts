import { STOP, T, TER } from '../core/constants';
import type { Game } from '../core/game';
import { hash } from '../core/rng';
import type { Camera } from './camera';
import { PAL } from './palette';
import { drawRailOver, drawRails, drawStationStand, drawStopStand } from './railway';
import { drawBuilding, drawGround, drawMountain, drawParkStand, drawRoads, drawTree, drawTunnel } from './sprites';

/** Tiles per chunk edge at level 0; every deeper level halves it. */
const CH0 = 8;
const LEVELS = 4;
/** Longest chunk bitmap edge in px; deeper zoom switches to smaller chunks instead. */
export const MAX_PX = 512;
/** Highest bitmap scale (device px per world px). */
export const K_MAX = 16;
/** Zoom-only refreshes wait until the zoom has rested this long (ms). */
export const SETTLE_MS = 160;
/** Time per frame for refreshing chunks (ms); at least one chunk always gets done. */
export const BUDGET_MS = 4;
/** Most bitmap pixels drawn per frame for refreshes, whatever the time estimate says. */
const MAX_FRAME_PX = 4 * MAX_PX * MAX_PX;
/** While zooming, a chunk is redrawn only once it is stretched more than this. */
const SOFT = 1.5;
/** When settled, chunks within this range of the screen scale are kept as they are. */
const KEEP_LO = 0.97, KEEP_HI = 1.6;
const KEY_LV = 1_000_000;

/** Bitmap scale for a screen scale: the next 1/3 octave at or above it, so chunks are not stretched. */
export function chunkScale(kraw: number): number {
  const q = Math.ceil(Math.log2(Math.max(1e-3, kraw)) * 3 - 0.05) / 3;
  return Math.min(K_MAX, 2 ** q);
}

/** Chunk level for a bitmap scale: 0 = 8×8 tiles, 1 = 4×4, 2 = 2×2, 3 = single tiles. */
export function chunkLevel(k: number): number {
  let lv = 0;
  while (lv < LEVELS - 1 && (CH0 >> lv) * T * k > MAX_PX + 1e-6) lv++;
  return lv;
}

/** How many bitmap pixels the cache may hold for a view of wd×hd device px. */
export function pixelBudget(wd: number, hd: number): number {
  const need = (wd + 2 * MAX_PX) * (hd + 2 * MAX_PX);
  return Math.max(8e6, Math.min(32e6, 2 * need), 1.25 * need);
}

/** 0: up to date; STALE: old content that may still be shown; URGENT: must be redrawn before showing. */
const STALE = 1, URGENT = 2;

interface Chunk {
  canvas: HTMLCanvasElement;
  /** Bitmap scale it was drawn at. */
  k: number;
  lv: number;
  /** World rectangle (px). */
  x0: number; y0: number; x1: number; y1: number;
  dirty: number;
  used: number;
}

/** What to show for one chunk slot this frame. */
interface Slot { cx: number; cy: number; src: Chunk[] | null; fresh: boolean; k: number; urgent: boolean }

/**
 * Caches the static town (ground, roads, buildings, trees) in chunk bitmaps drawn at the
 * current zoom, so a frame is a handful of image copies. While the zoom changes, chunks
 * of the old resolution are shown scaled and new ones are drawn a few at a time.
 */
export class StaticLayer {
  /** Counters for tests and tuning. */
  readonly stats = { renders: 0, px: 0, budget: 0 };
  /** Clock in ms; replaceable for tests. */
  clock: () => number = () => performance.now();
  private chunks = new Map<number, Chunk>();
  private frame = 0;
  private lastK = NaN;
  private zoomT = -Infinity;
  /**
   * Learned main-thread cost of a chunk, in ms per bitmap pixel. Browsers often paint a
   * canvas lazily, when it is first copied to the screen, so this is measured over the whole
   * draw: it rises at once after a slow frame and comes down slowly.
   */
  private msPerPx = 4e-6;
  /** Learned cost of a frame without chunk drawing (ms). */
  private baseMs = 0;

  constructor(private g: Game, private makeCanvas: () => HTMLCanvasElement = () => document.createElement('canvas')) {}

  setGame(g: Game): void {
    this.g = g;
    for (const c of this.chunks.values()) this.drop(c);
    this.chunks.clear();
  }

  /** Marks chunks as outdated: all of them (shown stale until redrawn) or those around the given tiles (redrawn at once). */
  invalidate(tiles: number[] | null): void {
    if (!tiles) { for (const c of this.chunks.values()) c.dirty = Math.max(c.dirty, STALE); return; }
    const S = this.g.s;
    for (const i of tiles) {
      const x = i % S.cols, y = Math.floor(i / S.cols);
      for (let lv = 0; lv < LEVELS; lv++) {
        const ch = CH0 >> lv;
        for (let cy = Math.floor(Math.max(0, y - 1) / ch); cy <= Math.floor(Math.min(S.rows - 1, y + 1) / ch); cy++) {
          for (let cx = Math.floor(Math.max(0, x - 1) / ch); cx <= Math.floor(Math.min(S.cols - 1, x + 1) / ch); cx++) {
            const c = this.chunks.get(lv * KEY_LV + cy * 1000 + cx);
            if (c) c.dirty = URGENT;
          }
        }
      }
    }
  }

  /** Draws the visible chunks in screen space. Returns true while some are still being refreshed. */
  draw(ctx: CanvasRenderingContext2D, cam: Camera, dpr: number): boolean {
    const S = this.g.s, t0 = this.clock();
    this.frame++;
    const kraw = cam.s * dpr;
    if (kraw !== this.lastK) { this.lastK = kraw; this.zoomT = t0; }
    const zooming = t0 - this.zoomT < SETTLE_MS;
    const k = chunkScale(kraw), lv = chunkLevel(k), ch = CH0 >> lv, cw = ch * T;
    const [vx0, vy0, vx1, vy1] = cam.view();
    const cx0 = Math.max(0, Math.floor(vx0 / cw)), cy0 = Math.max(0, Math.floor(vy0 / cw));
    const cx1 = Math.min(Math.ceil(S.cols / ch) - 1, Math.floor(vx1 / cw));
    const cy1 = Math.min(Math.ceil(S.rows / ch) - 1, Math.floor(vy1 / cw));

    // decide what each slot shows and what needs drawing
    const slots: Slot[] = [], queue: Slot[] = [];
    for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) {
      const slot = this.cover(lv, cx, cy, kraw);
      slots.push(slot);
      if (slot.fresh) continue;
      if (!slot.src || slot.urgent) slot.urgent = true;
      else if (!zooming || slot.k < kraw / SOFT) queue.push(slot);
    }
    let done = 0, px = 0;
    for (const slot of slots) if (slot.urgent) { px += this.fill(slot, lv, k); done++; }
    // softest first, then nearest to the middle of the view
    const mx = (vx0 + vx1) / 2 / cw - 0.5, my = (vy0 + vy1) / 2 / cw - 0.5;
    queue.sort((a, b) => a.k / kraw - b.k / kraw || Math.hypot(a.cx - mx, a.cy - my) - Math.hypot(b.cx - mx, b.cy - my));
    for (const slot of queue) {
      const next = this.slotPx(slot, lv, k);
      if (done > 0 && ((px + next) * this.msPerPx > BUDGET_MS || px + next > MAX_FRAME_PX)) break;
      px += this.fill(slot, lv, k);
      done++;
    }
    const pending = slots.some((s) => !s.fresh);

    // Copy whole bitmaps to the screen, snapped to device pixels so neighbours meet without
    // seams. Stand-ins go first (coarsest first), limited to the slots that need them.
    const back = new Set<Chunk>(), front = new Set<Chunk>();
    for (const slot of slots) for (const c of slot.src ?? []) (slot.fresh ? front : back).add(c);
    for (const c of front) back.delete(c);
    const X = (wx: number) => Math.round((wx * cam.s + cam.ox) * dpr), Y = (wy: number) => Math.round((wy * cam.s + cam.oy) * dpr);
    const blit = (c: Chunk) => {
      c.used = this.frame;
      const dx0 = X(c.x0), dy0 = Y(c.y0), dx1 = X(c.x1), dy1 = Y(c.y1);
      if (dx1 > dx0 && dy1 > dy0) ctx.drawImage(c.canvas, dx0, dy0, dx1 - dx0, dy1 - dy0);
    };
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingEnabled = true;
    if (back.size) {
      ctx.save();
      ctx.beginPath();
      const MW = S.cols * T, MH = S.rows * T;
      for (const slot of slots) {
        if (slot.fresh || !slot.src) continue;
        const x0 = X(slot.cx * cw), y0 = Y(slot.cy * cw);
        ctx.rect(x0, y0, X(Math.min(MW, (slot.cx + 1) * cw)) - x0, Y(Math.min(MH, (slot.cy + 1) * cw)) - y0);
      }
      ctx.clip();
      [...back].sort((a, b) => a.k - b.k).forEach(blit);
      ctx.restore();
    }
    front.forEach(blit);
    ctx.restore();
    this.evict(cam, dpr);
    const spent = this.clock() - t0;
    if (px > 0) {
      const per = Math.max(0, spent - this.baseMs) / px;
      this.msPerPx = per > this.msPerPx ? per : this.msPerPx + (per - this.msPerPx) * 0.1;
    } else this.baseMs += (spent - this.baseMs) * 0.1;
    return pending;
  }

  /** Finds the best cached bitmaps for a slot: the slot's own chunk, a bigger one around it, or smaller ones inside it. */
  private cover(lv: number, cx: number, cy: number, kraw: number): Slot {
    const own = this.chunks.get(lv * KEY_LV + cy * 1000 + cx);
    const want = Math.min(kraw, K_MAX) * KEEP_LO, ok = (q: number) => q >= want && q <= kraw * KEEP_HI;
    const slot: Slot = { cx, cy, src: null, fresh: false, k: 0, urgent: own?.dirty === URGENT };
    if (own && own.dirty === 0 && ok(own.k)) { slot.src = [own]; slot.fresh = true; slot.k = own.k; return slot; }
    // candidate sources with the scale they offer
    const cands: [Chunk[], number][] = [];
    if (own && own.dirty < URGENT) cands.push([[own], own.k]);
    for (let d = 1; d <= lv; d++) {
      const c = this.chunks.get((lv - d) * KEY_LV + (cy >> d) * 1000 + (cx >> d));
      if (c && c.dirty < URGENT) cands.push([[c], c.k]);
    }
    const S = this.g.s;
    for (let d = 1; d <= 2 && lv + d < LEVELS; d++) {
      const n = 2 ** d, ch = CH0 / n / 2 ** lv, group: Chunk[] = [];
      let q = Infinity;
      for (let y = cy * n; y < (cy + 1) * n && y * ch < S.rows; y++) for (let x = cx * n; x < (cx + 1) * n && x * ch < S.cols; x++) {
        const c = this.chunks.get((lv + d) * KEY_LV + y * 1000 + x);
        if (!c || c.dirty === URGENT) { q = -1; break; }
        group.push(c);
        q = Math.min(q, c.k);
      }
      if (q > 0 && group.length) cands.push([group, q]);
    }
    let best = Infinity;
    for (const [group, q] of cands) {
      // an up-to-date bitmap at a good scale is as good as a new one
      if (ok(q) && group.every((c) => c.dirty === 0)) { slot.src = group; slot.fresh = true; slot.k = q; return slot; }
      // otherwise prefer the least stretched, then the least shrunk
      const score = q < kraw ? Math.log2(kraw / q) * 1.5 : Math.log2(q / kraw);
      if (score < best) { best = score; slot.src = group; slot.k = q; }
    }
    return slot;
  }

  /** Bitmap pixels of a slot's chunk at scale k. */
  private slotPx(slot: Slot, lv: number, k: number): number {
    const S = this.g.s, ch = CH0 >> lv;
    return Math.ceil(Math.min(ch, S.cols - slot.cx * ch) * T * k) * Math.ceil(Math.min(ch, S.rows - slot.cy * ch) * T * k);
  }

  /** Draws a slot's own chunk at scale k and makes it the slot's source. Returns its pixel count. */
  private fill(slot: Slot, lv: number, k: number): number {
    const key = lv * KEY_LV + slot.cy * 1000 + slot.cx;
    const c = this.render(slot.cx, slot.cy, lv, k, this.chunks.get(key));
    this.chunks.set(key, c);
    slot.src = [c];
    slot.fresh = true;
    slot.k = k;
    return c.canvas.width * c.canvas.height;
  }

  /** Frees the oldest unused bitmaps once the cache holds more pixels than the budget; the overview of the whole map goes last. */
  private evict(cam: Camera, dpr: number): void {
    const budget = pixelBudget(cam.W * dpr, cam.H * dpr);
    this.stats.budget = budget;
    if (this.stats.px <= budget) return;
    const base = chunkScale(cam.fitS * dpr) * 1.001;
    const old = [...this.chunks.entries()].filter(([, c]) => c.used < this.frame)
      .sort((a, b) => Number(a[1].k <= base) - Number(b[1].k <= base) || a[1].used - b[1].used);
    for (const [key, c] of old) {
      if (this.stats.px <= budget) break;
      this.chunks.delete(key);
      this.drop(c);
    }
  }

  private drop(c: Chunk): void {
    this.stats.px -= c.canvas.width * c.canvas.height;
    // shrinking the bitmap frees its memory right away (Safari keeps it otherwise)
    c.canvas.width = c.canvas.height = 0;
  }

  private render(cx: number, cy: number, lv: number, k: number, reuse?: Chunk): Chunk {
    const g = this.g, S = g.s, se = g.season(), P = PAL[se], ch = CH0 >> lv;
    const x0 = cx * ch, y0 = cy * ch, x1 = Math.min(S.cols, x0 + ch), y1 = Math.min(S.rows, y0 + ch);
    // whole pixels that the content fills exactly, so no half-transparent last column remains
    const w = (x1 - x0) * T, h = (y1 - y0) * T;
    const pw = Math.max(1, Math.ceil(w * k - 0.01)), ph = Math.max(1, Math.ceil(h * k - 0.01));
    const sx = pw / w, sy = ph / h;
    const canvas = reuse?.canvas ?? this.makeCanvas();
    this.stats.px += pw * ph - (reuse ? canvas.width * canvas.height : 0);
    if (canvas.width !== pw || canvas.height !== ph) { canvas.width = pw; canvas.height = ph; }
    this.stats.renders++;
    const ctx = canvas.getContext('2d')!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, pw, ph);
    ctx.setTransform(sx, 0, 0, sy, -x0 * T * sx, -y0 * T * sy);
    ctx.save();
    ctx.beginPath();
    ctx.rect(x0 * T, y0 * T, w, h);
    ctx.clip();
    const range = (ax: number, ay: number, bx: number, by: number) => {
      const out: number[] = [];
      for (let y = Math.max(0, ay); y < Math.min(S.rows, by); y++) for (let x = Math.max(0, ax); x < Math.min(S.cols, bx); x++) out.push(y * S.cols + x);
      return out;
    };
    drawGround(ctx, g, range(x0, y0, x1, y1), se, P);
    const around = range(x0 - 1, y0 - 1, x1 + 1, y1 + 1);
    drawRails(ctx, g, around, se, P);
    drawRoads(ctx, g, around, se);
    drawRailOver(ctx, g, around, se);
    // things that stand up may reach into the row above and sideways
    const stand: [number, () => void][] = [];
    for (const i of range(x0 - 1, y0, x1 + 1, y1 + 2)) {
      const x = i % S.cols, y = Math.floor(i / S.cols);
      if (S.ter[i] === TER.ROCK) {
        if (S.road[i] || S.rail[i]) stand.push([y * T + 31, () => drawTunnel(ctx, g, i, x * T, y * T, se)]);
        else stand.push([y * T + 31, () => drawMountain(ctx, i, x * T, y * T)]);
      } else if (S.ter[i] === TER.TREE && !S.road[i] && !S.rail[i] && g.bld[i] < 0) {
        if (hash(i, 1) < 0.45) {
          stand.push([y * T + 20, () => drawTree(ctx, i, 0, x * T + 10, y * T + 20, se, P)]);
          stand.push([y * T + 29, () => drawTree(ctx, i, 1, x * T + 22, y * T + 29, se, P)]);
        } else stand.push([y * T + 27, () => drawTree(ctx, i, 0, x * T + 16 + (hash(i, 4) - 0.5) * 6, y * T + 27, se, P)]);
      } else if (S.ter[i] === TER.PARK) stand.push(...drawParkStand(ctx, i, x * T, y * T, se, P));
      if (S.stop[i] === STOP.STATION) stand.push([y * T + 30, () => drawStationStand(ctx, g, i, x * T, y * T, se)]);
      else if (S.stop[i] === STOP.BUS) stand.push([y * T + 31, () => drawStopStand(ctx, g, i, x * T, y * T, se)]);
      const bi = g.bld[i];
      if (bi >= 0) {
        const b = S.b[bi];
        stand.push([y * T + 28, () => drawBuilding(ctx, g, b, se)]);
      }
    }
    stand.sort((a, b) => a[0] - b[0]);
    for (const [, f] of stand) f();
    ctx.restore();
    return { canvas, k, lv, x0: x0 * T, y0: y0 * T, x1: x1 * T, y1: y1 * T, dirty: 0, used: this.frame };
  }
}
