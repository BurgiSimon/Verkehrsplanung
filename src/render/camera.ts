/** Space kept free along each screen edge, in CSS px. */
export interface Insets { l: number; t: number; r: number; b: number }
/** A panel floating over the map (stage CSS px), or a part of the world (world units). */
export interface Box { x0: number; y0: number; x1: number; y1: number }
/**
 * Panels the fitted map must avoid (`need`) or should avoid when that is cheap (`nice`), and
 * spots on the map (world px) that should not end up under a panel (`focus`); to keep them free,
 * the map may shrink by up to `focusCost` (a share, by default half), and with `lift` it first
 * tries to move up instead, its top under the header but never past the screen top. A `nice`
 * panel may be measured larger than it shows (the tallest step of the coach card, so the fit
 * stays put from step to step): `shown` gives each one as it is now, and only that hides a spot.
 */
export interface Panels { need: Box[]; nice: Box[]; shown?: Box[]; focus?: Box[]; focusCost?: number; lift?: boolean }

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
/** To keep a `focus` spot out from under a panel, the map may shrink by up to this share (unless the panels say otherwise). */
const FOCUS_COST = 0.5;
/** Duration of the glide to a new fit after panels change (s). */
const GLIDE = 0.35;

/** Smallest fit scale; below it the map no longer fits the free space. */
const MIN_FIT = 0.1;

const rawScale = (W: number, H: number, ww: number, wh: number, i: Insets) => Math.min((W - i.l - i.r - PAD_X) / ww, (H - i.t - i.b - PAD_Y) / wh);

/** Fit scale of a world of ww×wh in a W×H stage with the given insets. */
export function fitScale(W: number, H: number, ww: number, wh: number, i: Insets): number {
  return Math.max(MIN_FIT, rawScale(W, H, ww, wh, i));
}

/** The fitted view [s, ox, oy]: the whole world, centred in the space the insets leave free. */
function fitPose(W: number, H: number, ww: number, wh: number, i: Insets): [number, number, number] {
  const s = fitScale(W, H, ww, wh, i);
  return [s, i.l + (W - i.l - i.r - ww * s) / 2, i.t + (H - i.t - i.b - wh * s) / 2];
}

const overlap = (a: Box, b: Box) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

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
/** Fits whose scales differ by less than this share count as the same size. */
const TIE = 0.01;
type Fit = { s: number; ins: Insets };
/**
 * The biggest map; among fits of nearly the same size (within TIE of the biggest), the one that
 * keeps the least of the screen free, so a map is not pushed aside for a gain nobody can see.
 */
function biggest<F extends Fit>(fits: F[]): F | null {
  let top = 0;
  for (const f of fits) top = Math.max(top, f.s);
  let pick: F | null = null;
  for (const f of fits) {
    if (f.s < top * (1 - TIE)) continue;
    if (!pick || size(f.ins) < size(pick.ins) - 1e-9 || (size(f.ins) < size(pick.ins) + 1e-9 && f.s > pick.s)) pick = f;
  }
  return pick;
}

/** Screen box of a world box in the fitted pose [s, ox, oy]. */
const onScreen = (f: Box, [s, ox, oy]: [number, number, number]): Box => ({ x0: ox + f.x0 * s, y0: oy + f.y0 * s, x1: ox + f.x1 * s, y1: oy + f.y1 * s });

/**
 * A fit at scale s with the side insets of `base` and the map moved up from the centre of the free
 * space just so far that no focus spot is under one of the panels `over` (a coach card at the
 * bottom); the top of the map may slide under the header, but no spot may, nor under any `need`
 * panel. Null if there is no such place.
 */
function lifted(W: number, H: number, ww: number, wh: number, base: Insets, s: number, focus: Box[], over: Box[], need: Box[]): Insets | null {
  const mh = wh * s, ox = base.l + (W - base.l - base.r - ww * s) / 2, centred = base.t + (H - base.t - base.b - mh) / 2;
  let oy = centred;
  for (const f of focus) {
    const x0 = ox + f.x0 * s, x1 = ox + f.x1 * s;
    for (const b of over) if (x0 < b.x1 && b.x0 < x1) oy = Math.min(oy, b.y0 - GAP - f.y1 * s);
  }
  // the map top may reach the screen top, not past it (its rows there could not be scrolled to)
  if (oy < PAD_Y / 2 - 1e-6) return null;
  const t = oy - PAD_Y / 2, ins = { ...base, t, b: H - PAD_Y - mh - t };
  if (rawScale(W, H, ww, wh, ins) < s - 1e-6) return null;
  const pose = fitPose(W, H, ww, wh, ins);
  return focus.some((f) => { const at = onScreen(f, pose); return [...over, ...need].some((b) => overlap(at, b)); }) ? null : ins;
}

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
 * only while the map shrinks by at most 10 %, or by at most half when they would otherwise
 * hide a `focus` spot. `reach` lets a zoomed-in map scroll its edges out from under any panel.
 */
export function panelInsets(W: number, H: number, ww: number, wh: number, p: Panels): { fit: Insets; reach: Insets } {
  const keep = p.nice.map(real), need = p.need.filter(real), nice = p.nice.filter((_, k) => keep[k]), focus = p.focus ?? [];
  const shown = p.shown ? p.shown.filter((_, k) => keep[k]) : nice;
  const opts: (Insets | null)[][] = [...need.map((b) => strips(b, W, H)), ...nice.map((b) => [null, ...strips(b, W, H)])];
  type Cand = Fit & { n: number; hides: boolean; fits: boolean };
  const all: Cand[] = [];
  for (const pick of combos(opts)) {
    let ins = NONE, n = 0;
    const open: Box[] = [];
    pick.forEach((st, k) => {
      if (st) { ins = merge(ins, st); if (k >= need.length) n++; } else open.push(shown[k - need.length]);
    });
    // does a nice panel that stays on the map cover a focus spot?
    const pose = fitPose(W, H, ww, wh, ins);
    const hides = focus.some((f) => { const at = onScreen(f, pose); return open.some((b) => overlap(at, b)); });
    all.push({ ins, s: pose[0], n, hides, fits: rawScale(W, H, ww, wh, ins) >= MIN_FIT });
  }
  // the best fit that avoids just the need panels...
  let best = biggest(all.filter((c) => c.n === 0)) ?? all[0];
  // ...or, if that hides a focus spot, the same map a little higher, or the biggest one that does not hide it, unless it is far smaller
  if (best.hides) {
    const cost = p.focusCost ?? FOCUS_COST, low = best.s * (1 - cost);
    let up: Cand | null = null;
    for (let s = best.s; p.lift && s >= low - 1e-9 && !up; s -= best.s * 0.01) {
      const ins = lifted(W, H, ww, wh, best.ins, s, focus, shown.filter(real), need);
      if (ins) up = { ins, s, n: 0, hides: false, fits: true };
    }
    const safe = biggest(all.filter((c) => c.fits && !c.hides && c.s >= low));
    if (up && (!safe || up.s >= safe.s * (1 - TIE))) best = up;
    else if (safe) best = safe;
  }
  // then keep as many nice panels free as stay cheap
  const floor = best.s * (1 - NICE_COST), more = all.filter((c) => c.s >= floor && (!c.hides || best.hides) && c.n > best.n);
  const most = Math.max(-1, ...more.map((c) => c.n));
  best = biggest(more.filter((c) => c.n === most)) ?? best;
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

const sameBox = (a: Box[] = [], b: Box[] = []) => a.length === b.length && a.every((x, k) => x.x0 === b[k].x0 && x.y0 === b[k].y0 && x.x1 === b[k].x1 && x.y1 === b[k].y1);
const samePanels = (a: Panels, b: Panels) => sameBox(a.need, b.need) && sameBox(a.nice, b.nice) && sameBox(a.shown, b.shown) && sameBox(a.focus, b.focus) && a.focusCost === b.focusCost && a.lift === b.lift;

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
  /** Right and bottom areas covered by a panel that comes and goes (the phone inspector); the map may move out from under them. */
  coverR = 0;
  coverB = 0;
  private panels: Panels = NO_PANELS;
  /** The whole world. */
  private fullW = 1;
  private fullH = 1;
  /** The part of the world that is fitted and kept in view: origin and size (the whole world unless setBounds narrows it). */
  private bx = 0;
  private by = 0;
  private ww = 1;
  private wh = 1;
  /** Start pose and progress of a smooth move to the fitted view. */
  private glide: { s: number; ox: number; oy: number; u: number } | null = null;
  /** Target offset of a gentle pan (glideBy, setCover), if one is running. */
  private goal: [number, number] | null = null;

  /**
   * Sets the stage size and the panels over it. With `smooth`, a fitted view glides to its new place.
   * False if nothing changed; otherwise a gentle pan that was running is dropped.
   */
  setViewport(W: number, H: number, panels: Panels = NO_PANELS, smooth = false): boolean {
    W = Math.max(1, W);
    H = Math.max(1, H);
    if (W === this.W && H === this.H && samePanels(panels, this.panels)) return false;
    this.goal = null;
    const first = this.W <= 1, wasZoomed = this.zoomed(), sameSize = W === this.W && H === this.H;
    const cx = (this.W / 2 - this.ox) / this.s, cy = (this.H / 2 - this.oy) / this.s;
    this.W = W;
    this.H = H;
    this.panels = { need: panels.need.slice(), nice: panels.nice.slice(), shown: panels.shown?.slice(), focus: panels.focus?.slice(), focusCost: panels.focusCost, lift: panels.lift };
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
    return true;
  }

  /** Sets the world size and fits all of it (bounds set before are dropped). */
  setWorld(w: number, h: number): void {
    this.fullW = this.ww = w;
    this.fullH = this.wh = h;
    this.bx = this.by = 0;
    this.computeFit();
    this.fit();
  }

  /**
   * Fits and clamps the view to a part of the world (world units) instead of all of it; null
   * restores the whole world. A view at the fit zoom glides to the new fit (`smooth`) or jumps
   * there; a zoomed-in view keeps its zoom and is only kept within the new area.
   */
  setBounds(box: Box | null, smooth: boolean): void {
    const b = box ?? { x0: 0, y0: 0, x1: this.fullW, y1: this.fullH };
    if (b.x0 === this.bx && b.y0 === this.by && b.x1 - b.x0 === this.ww && b.y1 - b.y0 === this.wh) return;
    const zoomed = this.zoomed(), cx = (this.W / 2 - this.ox) / this.s, cy = (this.H / 2 - this.oy) / this.s;
    this.bx = b.x0;
    this.by = b.y0;
    this.ww = Math.max(1, b.x1 - b.x0);
    this.wh = Math.max(1, b.y1 - b.y0);
    this.goal = null;
    this.computeFit();
    if (zoomed) {
      this.s = Math.max(this.minS(), Math.min(this.maxS(), this.s));
      this.ox = this.W / 2 - cx * this.s;
      this.oy = this.H / 2 - cy * this.s;
      this.clamp();
    } else if (smooth) this.glide = { s: this.s, ox: this.ox, oy: this.oy, u: 0 };
    else this.fit();
  }

  private computeFit(): void {
    const p = this.panels, focus = p.focus?.map((f) => ({ x0: f.x0 - this.bx, y0: f.y0 - this.by, x1: f.x1 - this.bx, y1: f.y1 - this.by }));
    const { fit, reach } = panelInsets(this.W, this.H, this.ww, this.wh, { ...p, focus });
    this.inset = fit;
    this.reach = reach;
    this.fitS = fitScale(this.W, this.H, this.ww, this.wh, fit);
  }

  minS(): number { return this.fitS * 0.85; }
  maxS(): number { return Math.max(this.fitS * 4, 2.4); }
  zoomed(): boolean { return !this.glide && this.s > this.fitS * 1.05; }

  fit(): void {
    this.glide = null;
    this.goal = null;
    [this.s, this.ox, this.oy] = this.fitted();
  }

  /** The fitted view [s, ox, oy]: the bounds centred in the free space. */
  private fitted(): [number, number, number] {
    const [s, ox, oy] = fitPose(this.W, this.H, this.ww, this.wh, this.inset);
    return [s, ox - this.bx * s, oy - this.by * s];
  }

  /** Advances a running glide (to a new fit after setViewport, or a gentle pan); call once per frame. */
  step(dt: number): void {
    const gl = this.glide;
    if (gl) {
      gl.u = Math.min(1, gl.u + dt / GLIDE);
      const e = gl.u * gl.u * (3 - 2 * gl.u), [s, ox, oy] = this.fitted();
      this.s = gl.s + (s - gl.s) * e;
      this.ox = gl.ox + (ox - gl.ox) * e;
      this.oy = gl.oy + (oy - gl.oy) * e;
      if (gl.u >= 1) this.glide = null;
      return;
    }
    if (!this.goal) return;
    const k = 1 - Math.exp(-dt * 12), [gx, gy] = this.goal;
    this.ox += (gx - this.ox) * k;
    this.oy += (gy - this.oy) * k;
    if (Math.abs(gx - this.ox) < 0.5 && Math.abs(gy - this.oy) < 0.5) {
      this.ox = gx;
      this.oy = gy;
      this.goal = null;
    }
  }

  gliding(): boolean { return this.glide !== null || this.goal !== null; }

  /** Ends a running glide to a new fit at once (a gentle pan goes on), so what is measured on screen is where it stays. */
  settle(): void {
    if (this.glide) this.fit();
  }

  zoomAt(px: number, py: number, f: number): void {
    this.glide = null;
    this.goal = null;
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
    this.goal = null;
    this.ox += dx;
    this.oy += dy;
    this.clamp();
  }

  /**
   * A map (or the bounds) that fits stays inside the free space; a bigger one may scroll until
   * its edges are a little past the panels, so nothing stays hidden under them.
   */
  clamp(): void {
    [this.ox, this.oy] = this.clamped(this.ox, this.oy);
  }

  private clamped(wx: number, wy: number): [number, number] {
    // work on the screen position of the bounds' top left corner
    const dx = this.bx * this.s, dy = this.by * this.s;
    let ox = wx + dx, oy = wy + dy;
    const mw = this.ww * this.s, mh = this.wh * this.s, m = 60, i = this.inset, r = merge(this.inset, this.reach);
    // a covering panel lets the map slide further, so its far edge can come out from under it
    const cr = this.coverR ? this.coverR + m : 0, cb = this.coverB ? this.coverB + m : 0;
    if (mw <= this.W - i.l - i.r) ox = Math.max(cr ? Math.min(i.l, this.W - cr - mw) : i.l, Math.min(this.W - i.r - mw, ox));
    else ox = Math.max(this.W - Math.max(r.r, this.coverR) - mw - m, Math.min(r.l + m, ox));
    if (mh <= this.H - i.t - i.b) oy = Math.max(cb ? Math.min(i.t, this.H - cb - mh) : i.t, Math.min(this.H - i.b - mh, oy));
    else oy = Math.max(this.H - Math.max(r.b, this.coverB) - mh - m, Math.min(r.t + m, oy));
    return [ox - dx, oy - dy];
  }

  /** Sets the area covered by a panel. When it shrinks, the map glides back into its normal bounds. */
  setCover(right: number, bottom: number): void {
    this.coverR = Math.max(0, right);
    this.coverB = Math.max(0, bottom);
    // a glide to a new fit ends inside the bounds anyway
    if (this.glide) return;
    const x0 = this.goal?.[0] ?? this.ox, y0 = this.goal?.[1] ?? this.oy, [x, y] = this.clamped(x0, y0);
    if (Math.abs(x - x0) <= 0.5 && Math.abs(y - y0) <= 0.5) return;
    // out of bounds now: glide back; a map seen whole goes back to its place in the free space
    const i = this.inset;
    this.goal = this.zoomed() ? [x, y] : this.clamped(
      i.l + (this.W - i.l - i.r - this.ww * this.s) / 2 - this.bx * this.s,
      i.t + (this.H - i.t - i.b - this.wh * this.s) / 2 - this.by * this.s,
    );
  }

  /** Starts a smooth pan by (dx, dy) screen pixels, within the allowed bounds. */
  glideBy(dx: number, dy: number): void {
    // a glide to a new fit is finished at once, so the pan starts from where it ends
    if (this.glide) this.fit();
    const [x, y] = this.clamped(this.ox + dx, this.oy + dy);
    this.goal = Math.abs(x - this.ox) > 0.5 || Math.abs(y - this.oy) > 0.5 ? [x, y] : null;
  }

  toWorld(px: number, py: number): [number, number] { return [(px - this.ox) / this.s, (py - this.oy) / this.s]; }
  toScreen(wx: number, wy: number): [number, number] { return [wx * this.s + this.ox, wy * this.s + this.oy]; }

  /** Visible world rectangle [x0, y0, x1, y1]. */
  view(): [number, number, number, number] {
    return [-this.ox / this.s, -this.oy / this.s, (this.W - this.ox) / this.s, (this.H - this.oy) / this.s];
  }
}
