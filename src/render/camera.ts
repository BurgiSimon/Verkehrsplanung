/** Space kept free along each screen edge, in CSS px. */
export interface Insets { l: number; t: number; r: number; b: number }
/** A panel floating over the map, in stage CSS px. */
export interface Box { x0: number; y0: number; x1: number; y1: number }
/** Panels the fitted map must avoid (`need`) or should avoid when that is cheap (`nice`). */
export interface Panels { need: Box[]; nice: Box[] }

const NONE: Insets = { l: 0, t: 0, r: 0, b: 0 };
const NO_PANELS: Panels = { need: [], nice: [] };
/** Padding around the fitted map (total per axis). */
const PAD_X = 8, PAD_Y = 16;
/** Space between a panel and the map. */
const GAP = 4;
/** A box closer than this to a screen edge sits on that edge. */
const HUG = 24;
/** A `nice` panel is kept free only if the map shrinks by at most this share. */
const NICE_COST = 0.1;
/** Duration of the glide to a new fit after panels change (s). */
const GLIDE = 0.35;

/** Fit scale of a world of ww×wh in a W×H stage with the given insets. */
export function fitScale(W: number, H: number, ww: number, wh: number, i: Insets): number {
  return Math.max(0.15, Math.min((W - i.l - i.r - PAD_X) / ww, (H - i.t - i.b - PAD_Y) / wh));
}

/** The four edge strips that would keep a box free: left, top, right, bottom. */
function strips(b: Box, W: number, H: number): Insets[] {
  return [
    { ...NONE, l: b.x1 + GAP },
    { ...NONE, t: b.y1 + GAP },
    { ...NONE, r: W - b.x0 + GAP },
    { ...NONE, b: H - b.y0 + GAP },
  ];
}

const size = (i: Insets) => i.l + i.t + i.r + i.b;
const merge = (a: Insets, b: Insets): Insets => ({ l: Math.max(a.l, b.l), t: Math.max(a.t, b.t), r: Math.max(a.r, b.r), b: Math.max(a.b, b.b) });
const real = (b: Box) => b.x1 - b.x0 > 0 && b.y1 - b.y0 > 0;

/** Every way to pick one entry from each list. */
function* combos<V>(opts: V[][]): Generator<V[]> {
  const pick = opts.map(() => 0);
  for (;;) {
    yield pick.map((v, k) => opts[k][v]);
    let k = 0;
    while (k < opts.length && ++pick[k] >= opts[k].length) pick[k++] = 0;
    if (k >= opts.length) return;
  }
}

/**
 * Decides which screen edges to keep free so the fitted map is not hidden under panels.
 * Every `need` panel is avoided by the edge strip that costs the least zoom; `nice` panels
 * only while the map shrinks by at most 10 %. `reach` lets a zoomed-in map scroll its edges
 * out from under any panel.
 */
export function panelInsets(W: number, H: number, ww: number, wh: number, p: Panels): { fit: Insets; reach: Insets } {
  const need = p.need.filter(real), nice = p.nice.filter(real);
  const opts: (Insets | null)[][] = [...need.map((b) => strips(b, W, H)), ...nice.map((b) => [null, ...strips(b, W, H)])];
  const all: { ins: Insets; s: number; n: number }[] = [];
  for (const pick of combos(opts)) {
    let ins = NONE, n = 0;
    pick.forEach((st, k) => { if (st) { ins = merge(ins, st); if (k >= need.length) n++; } });
    all.push({ ins, s: fitScale(W, H, ww, wh, ins), n });
  }
  // the best fit that avoids just the need panels, then add as many nice ones as stay cheap
  let best = all[0];
  for (const c of all) if (c.n === 0 && c.s > best.s) best = c;
  const floor = best.s * (1 - NICE_COST);
  for (const c of all) if (c.s >= floor && (c.n > best.n || (c.n === best.n && c.s > best.s))) best = c;
  // scrolling room: for each panel, the thinnest strip along an edge it sits on
  let reach = best.ins;
  for (const b of [...need, ...nice]) {
    const hug = [b.x0 <= HUG, b.y0 <= HUG, W - b.x1 <= HUG, H - b.y1 <= HUG], st = strips(b, W, H);
    let thin = -1;
    for (let k = 0; k < 4; k++) if (hug[k] && (thin < 0 || size(st[k]) < size(st[thin]))) thin = k;
    if (thin >= 0) reach = merge(reach, st[thin]);
  }
  return { fit: best.ins, reach };
}

const sameBox = (a: Box[], b: Box[]) => a.length === b.length && a.every((x, k) => x.x0 === b[k].x0 && x.y0 === b[k].y0 && x.x1 === b[k].x1 && x.y1 === b[k].y1);

/** Screen-space camera: screen = world * s + offset. */
export class Camera {
  s = 1;
  ox = 0;
  oy = 0;
  W = 1;
  H = 1;
  fitS = 1;
  /** Edges kept free when fitting, so panels don't cover the map. */
  inset: Insets = NONE;
  /** Extra scrolling room so a zoomed-in map can come out from under panels. */
  reach: Insets = NONE;
  private panels: Panels = NO_PANELS;
  private ww = 1;
  private wh = 1;
  /** Start pose and progress of a smooth move to the fitted view. */
  private glide: { s: number; ox: number; oy: number; u: number } | null = null;

  /** Sets the stage size and the panels over it. With `smooth`, a fitted view glides to its new place. */
  setViewport(W: number, H: number, panels: Panels = NO_PANELS, smooth = false): void {
    W = Math.max(1, W);
    H = Math.max(1, H);
    if (W === this.W && H === this.H && sameBox(panels.need, this.panels.need) && sameBox(panels.nice, this.panels.nice)) return;
    const first = this.W <= 1, wasZoomed = this.zoomed(), sameSize = W === this.W && H === this.H;
    const cx = (this.W / 2 - this.ox) / this.s, cy = (this.H / 2 - this.oy) / this.s;
    this.W = W;
    this.H = H;
    this.panels = { need: panels.need.slice(), nice: panels.nice.slice() };
    this.computeFit();
    if (first || !wasZoomed) {
      if (smooth && sameSize && !first) this.glide = { s: this.s, ox: this.ox, oy: this.oy, u: 0 };
      else this.fit();
    } else {
      this.s = Math.max(this.minS(), Math.min(this.maxS(), this.s));
      this.ox = this.W / 2 - cx * this.s;
      this.oy = this.H / 2 - cy * this.s;
      this.clamp();
    }
  }

  setWorld(w: number, h: number): void {
    this.ww = w;
    this.wh = h;
    this.computeFit();
    this.fit();
  }

  private computeFit(): void {
    const { fit, reach } = panelInsets(this.W, this.H, this.ww, this.wh, this.panels);
    this.inset = fit;
    this.reach = reach;
    this.fitS = fitScale(this.W, this.H, this.ww, this.wh, fit);
  }

  minS(): number { return this.fitS * 0.85; }
  maxS(): number { return Math.max(this.fitS * 4, 2.4); }
  zoomed(): boolean { return !this.glide && this.s > this.fitS * 1.05; }

  /** The fitted view: the whole map, centred in the space the panels leave free. */
  private fitPose(): [number, number, number] {
    const i = this.inset, s = this.fitS;
    const aw = this.W - i.l - i.r, ah = this.H - i.t - i.b;
    return [s, i.l + (aw - this.ww * s) / 2, i.t + (ah - this.wh * s) / 2];
  }

  fit(): void {
    this.glide = null;
    [this.s, this.ox, this.oy] = this.fitPose();
  }

  /** Advances a glide started by setViewport. */
  step(dt: number): void {
    const gl = this.glide;
    if (!gl) return;
    gl.u = Math.min(1, gl.u + dt / GLIDE);
    const e = gl.u * gl.u * (3 - 2 * gl.u), [s, ox, oy] = this.fitPose();
    this.s = gl.s + (s - gl.s) * e;
    this.ox = gl.ox + (ox - gl.ox) * e;
    this.oy = gl.oy + (oy - gl.oy) * e;
    if (gl.u >= 1) this.glide = null;
  }

  zoomAt(px: number, py: number, f: number): void {
    this.glide = null;
    const ns = Math.max(this.minS(), Math.min(this.maxS(), this.s * f));
    const wx = (px - this.ox) / this.s, wy = (py - this.oy) / this.s;
    this.s = ns;
    this.ox = px - wx * ns;
    this.oy = py - wy * ns;
    if (ns <= this.fitS * 1.001) this.fit();
    this.clamp();
  }

  pan(dx: number, dy: number): void {
    this.glide = null;
    this.ox += dx;
    this.oy += dy;
    this.clamp();
  }

  /**
   * A map that fits stays inside the free space; a bigger one may scroll until its edges
   * are a little past the panels, so nothing stays hidden under them.
   */
  clamp(): void {
    const mw = this.ww * this.s, mh = this.wh * this.s, m = 60, i = this.inset, r = merge(this.inset, this.reach);
    if (mw <= this.W - i.l - i.r) this.ox = Math.max(i.l, Math.min(this.W - i.r - mw, this.ox));
    else this.ox = Math.max(this.W - r.r - mw - m, Math.min(r.l + m, this.ox));
    if (mh <= this.H - i.t - i.b) this.oy = Math.max(i.t, Math.min(this.H - i.b - mh, this.oy));
    else this.oy = Math.max(this.H - r.b - mh - m, Math.min(r.t + m, this.oy));
  }

  toWorld(px: number, py: number): [number, number] { return [(px - this.ox) / this.s, (py - this.oy) / this.s]; }
  toScreen(wx: number, wy: number): [number, number] { return [wx * this.s + this.ox, wy * this.s + this.oy]; }

  /** Visible world rectangle [x0, y0, x1, y1]. */
  view(): [number, number, number, number] {
    return [-this.ox / this.s, -this.oy / this.s, (this.W - this.ox) / this.s, (this.H - this.oy) / this.s];
  }
}
