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
  private ww = 1;
  private wh = 1;

  setViewport(W: number, H: number, insetL: number): void {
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
    this.s = this.fitS;
    const aw = this.W - this.insetL - 8;
    this.ox = this.insetL + (aw - this.ww * this.s) / 2;
    this.oy = (this.H - this.wh * this.s) / 2;
  }

  zoomAt(px: number, py: number, f: number): void {
    const ns = Math.max(this.minS(), Math.min(this.maxS(), this.s * f));
    const wx = (px - this.ox) / this.s, wy = (py - this.oy) / this.s;
    this.s = ns;
    this.ox = px - wx * ns;
    this.oy = py - wy * ns;
    if (ns <= this.fitS * 1.001) this.fit();
    this.clamp();
  }

  pan(dx: number, dy: number): void {
    this.ox += dx;
    this.oy += dy;
    this.clamp();
  }

  /** Keep at least part of the map on screen; center it when it is smaller than the view. */
  clamp(): void {
    const mw = this.ww * this.s, mh = this.wh * this.s, m = 60;
    if (mw <= this.W - this.insetL) this.ox = Math.max(this.insetL, Math.min(this.W - mw, this.ox));
    else this.ox = Math.max(this.W - mw - m, Math.min(m, this.ox));
    if (mh <= this.H) this.oy = Math.max(0, Math.min(this.H - mh, this.oy));
    else this.oy = Math.max(this.H - mh - m, Math.min(m, this.oy));
  }

  toWorld(px: number, py: number): [number, number] { return [(px - this.ox) / this.s, (py - this.oy) / this.s]; }
  toScreen(wx: number, wy: number): [number, number] { return [wx * this.s + this.ox, wy * this.s + this.oy]; }

  /** Visible world rectangle [x0, y0, x1, y1]. */
  view(): [number, number, number, number] {
    return [-this.ox / this.s, -this.oy / this.s, (this.W - this.ox) / this.s, (this.H - this.oy) / this.s];
  }
}
