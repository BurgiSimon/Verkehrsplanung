/** Screen-space camera: screen = world * s + offset. */
export class Camera {
  s = 1;
  ox = 0;
  oy = 0;
  W = 1;
  H = 1;
  fitS = 1;
  /** Left area covered by a docked panel, kept free when fitting. */
  insetL = 0;
  /** Right and bottom areas covered by a floating panel; the map may move out from under them. */
  coverR = 0;
  coverB = 0;
  private ww = 1;
  private wh = 1;
  /** Target offset of a gentle camera glide, if one is running. */
  private goal: [number, number] | null = null;

  setViewport(W: number, H: number, insetL: number): void {
    this.goal = null;
    const first = this.W <= 1, wasZoomed = this.zoomed();
    const cx = (this.W / 2 - this.ox) / this.s, cy = (this.H / 2 - this.oy) / this.s;
    this.W = Math.max(1, W);
    this.H = Math.max(1, H);
    this.insetL = insetL;
    this.computeFit();
    if (first || !wasZoomed) this.fit();
    else {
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
    const p = 8, aw = this.W - this.insetL - p;
    this.fitS = Math.max(0.15, Math.min(aw / this.ww, (this.H - p * 2) / this.wh));
  }

  minS(): number { return this.fitS * 0.85; }
  maxS(): number { return Math.max(this.fitS * 4, 2.4); }
  zoomed(): boolean { return this.s > this.fitS * 1.05; }

  fit(): void {
    this.goal = null;
    this.s = this.fitS;
    const aw = this.W - this.insetL - 8;
    this.ox = this.insetL + (aw - this.ww * this.s) / 2;
    this.oy = (this.H - this.wh * this.s) / 2;
  }

  zoomAt(px: number, py: number, f: number): void {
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
    this.goal = null;
    this.ox += dx;
    this.oy += dy;
    this.clamp();
  }

  /** Keep at least part of the map on screen; center it when it is smaller than the view. */
  clamp(): void {
    [this.ox, this.oy] = this.clamped(this.ox, this.oy);
  }

  private clamped(ox: number, oy: number): [number, number] {
    const mw = this.ww * this.s, mh = this.wh * this.s, m = 60;
    // a covering panel lets the map slide further, so its far edge can come out from under it
    const cr = this.coverR ? this.coverR + m : 0, cb = this.coverB ? this.coverB + m : 0;
    if (mw <= this.W - this.insetL) ox = Math.max(Math.min(this.insetL, this.W - cr - mw), Math.min(this.W - mw, ox));
    else ox = Math.max(this.W - mw - m - this.coverR, Math.min(m, ox));
    if (mh <= this.H) oy = Math.max(Math.min(0, this.H - cb - mh), Math.min(this.H - mh, oy));
    else oy = Math.max(this.H - mh - m - this.coverB, Math.min(m, oy));
    return [ox, oy];
  }

  /** Sets the area covered by a panel. When it shrinks, the map glides back into its normal bounds. */
  setCover(right: number, bottom: number): void {
    this.coverR = Math.max(0, right);
    this.coverB = Math.max(0, bottom);
    const x0 = this.goal?.[0] ?? this.ox, y0 = this.goal?.[1] ?? this.oy, [x, y] = this.clamped(x0, y0);
    if (Math.abs(x - x0) <= 0.5 && Math.abs(y - y0) <= 0.5) return;
    // out of bounds now: glide back; a map seen whole goes back to the middle
    const aw = this.W - this.insetL - 8;
    this.goal = this.zoomed() ? [x, y] : this.clamped(this.insetL + (aw - this.ww * this.s) / 2, (this.H - this.wh * this.s) / 2);
  }

  /** Starts a smooth pan by (dx, dy) screen pixels, within the allowed bounds. */
  glideBy(dx: number, dy: number): void {
    const [x, y] = this.clamped(this.ox + dx, this.oy + dy);
    this.goal = Math.abs(x - this.ox) > 0.5 || Math.abs(y - this.oy) > 0.5 ? [x, y] : null;
  }

  gliding(): boolean { return this.goal !== null; }

  /** Advances a running glide; call once per frame. */
  step(dt: number): void {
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

  toWorld(px: number, py: number): [number, number] { return [(px - this.ox) / this.s, (py - this.oy) / this.s]; }
  toScreen(wx: number, wy: number): [number, number] { return [wx * this.s + this.ox, wy * this.s + this.oy]; }

  /** Visible world rectangle [x0, y0, x1, y1]. */
  view(): [number, number, number, number] {
    return [-this.ox / this.s, -this.oy / this.s, (this.W - this.ox) / this.s, (this.H - this.oy) / this.s];
  }
}
