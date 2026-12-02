import { T, TER } from '../core/constants';
import type { Game } from '../core/game';
import { hash } from '../core/rng';
import type { Camera } from './camera';
import { PAL } from './palette';
import { drawGate, drawGround, drawHouse, drawMountain, drawRoads, drawShop, drawTree } from './sprites';

const CH = 8;
const MAX_CHUNKS = 72;

interface Chunk { canvas: HTMLCanvasElement; k: number; dirty: boolean; used: number }

/**
 * Caches the static town (ground, roads, buildings, trees) in 8×8-tile canvases rendered
 * at the current zoom level, so drawing a frame is a handful of image copies.
 */
export class StaticLayer {
  private chunks = new Map<number, Chunk>();
  private frame = 0;

  constructor(private g: Game) {}

  setGame(g: Game): void {
    this.g = g;
    this.chunks.clear();
  }

  invalidate(tiles: number[] | null): void {
    if (!tiles) { for (const c of this.chunks.values()) c.dirty = true; return; }
    const S = this.g.s;
    for (const i of tiles) {
      const x = i % S.cols, y = Math.floor(i / S.cols);
      for (let yy = y - 1; yy <= y + 1; yy++) for (let xx = x - 1; xx <= x + 1; xx++) {
        if (xx < 0 || yy < 0 || xx >= S.cols || yy >= S.rows) continue;
        const c = this.chunks.get(Math.floor(yy / CH) * 1000 + Math.floor(xx / CH));
        if (c) c.dirty = true;
      }
    }
  }

  /** Draws visible chunks in screen space. Re-renders at most `budget` chunks per frame. */
  draw(ctx: CanvasRenderingContext2D, cam: Camera, dpr: number, budget = 6): boolean {
    const S = this.g.s;
    this.frame++;
    const kraw = cam.s * dpr;
    const k = Math.min(4, 2 ** (Math.round(Math.log2(kraw) * 3) / 3));
    const [vx0, vy0, vx1, vy1] = cam.view();
    const cx0 = Math.max(0, Math.floor(vx0 / (CH * T))), cy0 = Math.max(0, Math.floor(vy0 / (CH * T)));
    const cx1 = Math.min(Math.ceil(S.cols / CH) - 1, Math.floor(vx1 / (CH * T)));
    const cy1 = Math.min(Math.ceil(S.rows / CH) - 1, Math.floor(vy1 / (CH * T)));
    let pending = false;
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingEnabled = true;
    for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) {
      const key = cy * 1000 + cx;
      let c = this.chunks.get(key);
      const stale = !c || c.dirty || Math.abs(c.k - k) > 1e-6;
      if (stale) {
        if (budget > 0) { c = this.render(cx, cy, k, c); this.chunks.set(key, c); budget--; }
        else pending = true;
      }
      if (!c) continue;
      c.used = this.frame;
      const [sx, sy] = cam.toScreen(cx * CH * T, cy * CH * T);
      const size = CH * T * cam.s;
      ctx.drawImage(c.canvas, sx, sy, size + 0.5, size + 0.5);
    }
    ctx.restore();
    if (this.chunks.size > MAX_CHUNKS) {
      const old = [...this.chunks.entries()].sort((a, b) => a[1].used - b[1].used);
      for (const [key] of old.slice(0, this.chunks.size - MAX_CHUNKS)) this.chunks.delete(key);
    }
    return pending;
  }

  private render(cx: number, cy: number, k: number, reuse?: Chunk): Chunk {
    const g = this.g, S = g.s, se = g.season(), P = PAL[se];
    const px = Math.max(1, Math.round(CH * T * k));
    const canvas = reuse?.canvas ?? document.createElement('canvas');
    if (canvas.width !== px || canvas.height !== px) { canvas.width = px; canvas.height = px; }
    const ctx = canvas.getContext('2d')!;
    const x0 = cx * CH, y0 = cy * CH, x1 = Math.min(S.cols, x0 + CH), y1 = Math.min(S.rows, y0 + CH);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, px, px);
    ctx.setTransform(k, 0, 0, k, -x0 * T * k, -y0 * T * k);
    ctx.save();
    ctx.beginPath();
    ctx.rect(x0 * T, y0 * T, (x1 - x0) * T, (y1 - y0) * T);
    ctx.clip();
    const range = (ax: number, ay: number, bx: number, by: number) => {
      const out: number[] = [];
      for (let y = Math.max(0, ay); y < Math.min(S.rows, by); y++) for (let x = Math.max(0, ax); x < Math.min(S.cols, bx); x++) out.push(y * S.cols + x);
      return out;
    };
    drawGround(ctx, g, range(x0, y0, x1, y1), se, P);
    drawRoads(ctx, g, range(x0 - 1, y0 - 1, x1 + 1, y1 + 1), se);
    // things that stand up may reach into the row above and sideways
    const stand: [number, () => void][] = [];
    for (const i of range(x0 - 1, y0, x1 + 1, y1 + 2)) {
      const x = i % S.cols, y = Math.floor(i / S.cols);
      if (S.ter[i] === TER.ROCK) stand.push([y * T + 31, () => drawMountain(ctx, i, x * T, y * T)]);
      else if (S.ter[i] === TER.TREE && !S.road[i] && g.bld[i] < 0) {
        if (hash(i, 1) < 0.45) {
          stand.push([y * T + 20, () => drawTree(ctx, i, 0, x * T + 10, y * T + 20, se, P)]);
          stand.push([y * T + 29, () => drawTree(ctx, i, 1, x * T + 22, y * T + 29, se, P)]);
        } else stand.push([y * T + 27, () => drawTree(ctx, i, 0, x * T + 16 + (hash(i, 4) - 0.5) * 6, y * T + 27, se, P)]);
      }
      const bi = g.bld[i];
      if (bi >= 0) {
        const b = S.b[bi];
        stand.push([y * T + 28, () => (b.t === 'house' ? drawHouse(ctx, b, se) : b.t === 'gate' ? drawGate(ctx, g, b, se) : drawShop(ctx, b, se))]);
      }
    }
    stand.sort((a, b) => a[0] - b[0]);
    for (const [, f] of stand) f();
    ctx.restore();
    return { canvas, k, dirty: false, used: this.frame };
  }
}
