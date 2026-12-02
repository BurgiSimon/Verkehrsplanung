import { DX, DY, KIND, OPP, ROAD, RW, T, TAU, TER, type Tool } from '../core/constants';
import type { Game } from '../core/game';
import { MID, edgePt } from '../core/geometry';
import { hash } from '../core/rng';
import { phase } from '../core/traffic';
import type { GameEvent, Vehicle } from '../core/types';
import type { Camera } from './camera';
import { StaticLayer } from './chunks';
import { PAL } from './palette';
import { NOSE, drawCar, drawTruck, icon, makeBeam, rr } from './sprites';

interface Particle { k: 'h' | 'c' | 'p'; x: number; y: number; t: number; life: number; v: number; dx: number; dy: number; r: number; col: string }
interface Ambient { x: number; y: number; s: number; p: number; r: number }

export interface HoverInfo { tile: number; tool: Tool; ok: boolean }
export type Selection = { kind: 'building'; id: number } | { kind: 'tile'; i: number } | { kind: 'car'; car: Vehicle } | null;

export interface RenderOptions { reducedMotion: boolean; showGrid: boolean; showHeat: boolean }

export class Renderer {
  readonly layer: StaticLayer;
  private ctx: CanvasRenderingContext2D;
  private parts: Particle[] = [];
  private amb: Ambient[] = [];
  private glow: HTMLCanvasElement;
  private beam: HTMLCanvasElement;
  hover: HoverInfo | null = null;
  hoverCar: Vehicle | null = null;
  selection: Selection = null;
  opts: RenderOptions = { reducedMotion: false, showGrid: false, showHeat: false };
  dpr = 1;

  constructor(private canvas: HTMLCanvasElement, private g: Game, private cam: Camera) {
    this.ctx = canvas.getContext('2d', { alpha: false })!;
    this.layer = new StaticLayer(g);
    this.glow = document.createElement('canvas');
    this.glow.width = this.glow.height = 64;
    const gc = this.glow.getContext('2d')!, rg = gc.createRadialGradient(32, 32, 0, 32, 32, 32);
    rg.addColorStop(0, 'rgba(255,196,110,.9)');
    rg.addColorStop(1, 'rgba(255,196,110,0)');
    gc.fillStyle = rg;
    gc.fillRect(0, 0, 64, 64);
    this.beam = makeBeam();
    this.initAmbient();
  }

  setGame(g: Game): void {
    this.g = g;
    this.layer.setGame(g);
    this.parts = [];
    this.selection = null;
    this.hoverCar = null;
    this.initAmbient();
  }

  /**
   * Sizes the backing store. Returns true if it changed, which also clears it: the caller
   * must draw a frame right away, or the canvas shows black until the next one.
   * Cached chunks stay; they follow the scale on their own.
   */
  resize(w: number, h: number, dpr: number): boolean {
    const pw = Math.max(1, Math.round(w * dpr)), ph = Math.max(1, Math.round(h * dpr));
    this.dpr = dpr;
    if (this.canvas.width === pw && this.canvas.height === ph) return false;
    this.canvas.width = pw;
    this.canvas.height = ph;
    return true;
  }

  initAmbient(): void {
    this.amb = [];
    const n = Math.round((this.g.s.cols * this.g.s.rows) / 8);
    for (let k = 0; k < n; k++) {
      this.amb.push({ x: Math.random() * this.g.s.cols * T, y: Math.random() * this.g.s.rows * T, s: Math.random(), p: Math.random() * TAU, r: Math.random() * TAU });
    }
  }

  onEvent(e: GameEvent): void {
    if (e.type === 'invalidate') this.layer.invalidate(e.tiles);
    else if (e.type === 'season') this.initAmbient();
    else if (e.type === 'heart') this.parts.push({ k: 'h', x: e.x, y: e.y, t: e.pay === 0 && Math.random() < 0.9 ? -Math.random() * 0.6 : 0, life: 1.6, v: e.pay, dx: 0, dy: 0, r: 0, col: '' });
    else if (e.type === 'coin') this.parts.push({ k: 'c', x: e.x, y: e.y, t: 0, life: 1.6, v: e.pay, dx: 0, dy: 0, r: 0, col: '' });
    else if (e.type === 'puff') {
      for (let k = 0; k < 7; k++) {
        const a = Math.random() * TAU;
        this.parts.push({ k: 'p', x: e.x, y: e.y, t: 0, life: 0.6 + Math.random() * 0.3, v: 0, dx: Math.cos(a), dy: Math.sin(a), r: 1.5 + Math.random() * 2, col: e.color });
      }
    }
  }

  /** Renders one frame. Returns true while static chunks are still being refreshed. */
  frame(t: number, dt: number): boolean {
    const g = this.g, S = g.s, cam = this.cam, ctx = this.ctx, dpr = this.dpr;
    const se = g.season(), P = PAL[se], dk = g.dark(), du = g.dusk(), rm = this.opts.reducedMotion;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = P.edge;
    ctx.fillRect(0, 0, cam.W, cam.H);
    const pending = this.layer.draw(ctx, cam, dpr);
    ctx.setTransform(cam.s * dpr, 0, 0, cam.s * dpr, cam.ox * dpr, cam.oy * dpr);
    const [vx0, vy0, vx1, vy1] = cam.view();
    const tx0 = Math.max(0, Math.floor(vx0 / T) - 1), ty0 = Math.max(0, Math.floor(vy0 / T) - 1);
    const tx1 = Math.min(S.cols - 1, Math.ceil(vx1 / T) + 1), ty1 = Math.min(S.rows - 1, Math.ceil(vy1 / T) + 1);
    const inView = (x: number, y: number, m = 20) => x > vx0 - m && x < vx1 + m && y > vy0 - m && y < vy1 + m;

    // water shimmer
    if (!rm) {
      ctx.strokeStyle = 'rgba(255,255,255,.5)';
      ctx.lineWidth = 1;
      ctx.lineCap = 'round';
      ctx.beginPath();
      for (let y = ty0; y <= ty1; y++) for (let x = tx0; x <= tx1; x++) {
        const i = y * S.cols + x;
        if (S.ter[i] !== TER.WATER || S.road[i]) continue;
        for (let q = 0; q < 2; q++) {
          const ph = (t * 0.35 + hash(i, 70 + q)) % 1;
          if (ph >= 0.6) continue;
          const px = x * T + 5 + hash(i, 72 + q) * 18 + Math.sin(t + q) * 1.5, py = y * T + 7 + hash(i, 74 + q) * 18;
          ctx.moveTo(px, py);
          ctx.lineTo(px + 4 + ph * 3, py);
        }
      }
      ctx.stroke();
    }

    const heat = this.opts.showHeat;
    if (heat) {
      // traffic view: darken the map for the night first, so the jam colours stay bright
      this.drawNight(dk, du);
      this.drawWindows(dk, inView);
      this.drawHeat(tx0, ty0, tx1, ty1);
    }
    if (this.opts.showGrid) {
      ctx.strokeStyle = 'rgba(255,255,255,.22)';
      ctx.lineWidth = 1 / cam.s;
      ctx.beginPath();
      for (let x = tx0; x <= tx1 + 1; x++) { ctx.moveTo(x * T, ty0 * T); ctx.lineTo(x * T, (ty1 + 1) * T); }
      for (let y = ty0; y <= ty1 + 1; y++) { ctx.moveTo(tx0 * T, y * T); ctx.lineTo((tx1 + 1) * T, y * T); }
      ctx.stroke();
    }

    // vehicles
    for (const c of g.cars) {
      if (c.dead) continue;
      if (c.st === 'drive') {
        if (!inView(c.x, c.y)) continue;
        if (c.kind === 'truck') drawTruck(ctx, c.x, c.y, c.ang, c.ghost > 0 ? 0.5 : 1);
        else drawCar(ctx, c.x, c.y, c.ang, c.color, c.ghost > 0 ? 0.5 : 1);
      } else if (c.st === 'pend') {
        const [x, y, a] = this.pendPose(c);
        if (!inView(x, y)) continue;
        if (c.kind === 'truck') drawTruck(ctx, x, y, a, 1);
        else drawCar(ctx, x, y, a, c.color, 1);
      }
    }

    // night: tint first, then the lights on top so they stay bright
    // (the traffic view has no headlight beams: they would wash out the jam colours)
    if (!heat) {
      this.drawNight(dk, du);
      this.drawWindows(dk, inView);
      this.drawBeams(dk, inView);
    }

    // traffic lights
    for (let y = ty0; y <= ty1; y++) for (let x = tx0; x <= tx1; x++) {
      const i = y * S.cols + x;
      if (S.kind[i] !== KIND.LIGHT) continue;
      const ph = phase(g, i), m = g.cm(i);
      for (let e = 0; e < 4; e++) {
        if (!((m >> e) & 1)) continue;
        const h = OPP(e), o = RW / 2 + 2.8;
        const px = x * T + MID[e][0] + DX[h] * 3.5 - DY[h] * o, py = y * T + MID[e][1] + DY[h] * 3.5 + DX[h] * o;
        ctx.fillStyle = '#2a2f38'; ctx.beginPath(); ctx.arc(px, py, 2.7, 0, TAU); ctx.fill();
        ctx.fillStyle = ph < 0 ? '#ffb020' : ph === (e & 1) ? '#3ddc6a' : '#ff4d3d';
        ctx.beginPath(); ctx.arc(px, py, 1.7, 0, TAU); ctx.fill();
      }
    }

    // seasonal ambience
    if (!rm) {
      const MW = S.cols * T, MH = S.rows * T;
      for (const a of this.amb) {
        if (se === 3) { a.y += dt * (6 + a.s * 7); a.x += Math.sin(t * 0.8 + a.p) * dt * 4; }
        else if (se === 1) { a.x += Math.sin(t * 0.7 + a.p) * dt * 6; a.y += Math.cos(t * 0.6 + a.p * 2) * dt * 6; }
        else { a.y += dt * (5 + a.s * 4); a.x += dt * (7 + a.s * 5); a.r += dt * (1 + a.s); }
        a.x = (a.x + MW) % MW;
        a.y = (a.y + MH) % MH;
        if (!inView(a.x, a.y, 4)) continue;
        if (se === 3) { ctx.globalAlpha = 0.85; ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(a.x, a.y, 0.7 + a.s * 0.9, 0, TAU); ctx.fill(); }
        else if (se === 1) {
          if (dk < 0.15) continue;
          ctx.globalAlpha = dk * 1.6 * (0.5 + 0.5 * Math.sin(t * 3 + a.p));
          ctx.fillStyle = '#fff3a0'; ctx.beginPath(); ctx.arc(a.x, a.y, 1.1, 0, TAU); ctx.fill();
        } else {
          if (a.s > 0.55) continue;
          ctx.globalAlpha = 0.85;
          ctx.fillStyle = se === 0 ? '#f7bfd0' : ['#e68a2e', '#d4552f', '#ebb83c'][Math.floor(a.s * 6) % 3];
          ctx.beginPath(); ctx.ellipse(a.x, a.y, 1.8, 1, a.r, 0, TAU); ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
    }

    // honking: vehicles that have been standing in a jam for a while
    for (const c of g.cars) {
      if (c.dead || c.st !== 'drive' || c.stuck < 8 || c.hold || !inView(c.x, c.y)) continue;
      const x = c.x, y = c.y - 9 + (rm ? 0 : Math.sin(t * 6 + c.id) * 0.6);
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(x, y, 4.6, 0, TAU); ctx.fill();
      ctx.strokeStyle = '#e0a526'; ctx.lineWidth = 1.2; ctx.stroke();
      ctx.fillStyle = '#c0392b';
      ctx.fillRect(x - 0.7, y - 2.8, 1.4, 3.4);
      ctx.beginPath(); ctx.arc(x, y + 2.2, 0.8, 0, TAU); ctx.fill();
    }

    // wishes and shop states
    for (const b of S.b) {
      if (!inView(b.x * T + T / 2, b.y * T, 30)) continue;
      if (b.t === 'house' && b.want && !b.car) {
        const x = b.x * T + T / 2, y = b.y * T - 3 + (rm ? 0 : Math.sin(t * 2 + b.id)), warn = b.waitUn > 25;
        ctx.fillStyle = '#ffffff';
        ctx.beginPath(); ctx.moveTo(x - 2.5, y + 5); ctx.lineTo(x + 2.5, y + 5); ctx.lineTo(x, y + 9); ctx.fill();
        ctx.beginPath(); ctx.arc(x, y, 7.5, 0, TAU); ctx.fill();
        ctx.strokeStyle = warn ? '#d52b1e' : 'rgba(40,50,40,.35)';
        ctx.lineWidth = warn ? 1.6 + (rm ? 0 : Math.sin(t * 5)) : 0.8;
        ctx.stroke();
        icon(ctx, b.want, x, y, 5.2);
      } else if (b.t !== 'house' && b.t !== 'gate' && b.stock === 0 && b.door >= 0) {
        const x = b.x * T + T - 4, y = b.y * T + 4;
        ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(x, y, 5, 0, TAU); ctx.fill();
        ctx.strokeStyle = '#d52b1e'; ctx.lineWidth = 1.2; ctx.stroke();
        ctx.fillStyle = '#a0714a'; ctx.fillRect(x - 2.6, y - 2, 5.2, 4);
        ctx.strokeStyle = '#6b4a2a'; ctx.lineWidth = 0.6; ctx.strokeRect(x - 2.6, y - 2, 5.2, 4);
      }
    }

    // particles; with reduced motion they stay in place and only fade
    for (const p of this.parts) p.t += dt;
    this.parts = this.parts.filter((p) => p.t < p.life);
    for (const p of this.parts) {
      if (p.t < 0) continue;
      const k = p.t / p.life, km = rm ? 0 : k;
      if (p.k === 'p') {
        ctx.globalAlpha = (1 - k) * 0.8;
        ctx.fillStyle = p.col;
        ctx.beginPath(); ctx.arc(p.x + p.dx * km * 9, p.y + p.dy * km * 9, p.r * (1 + km), 0, TAU); ctx.fill();
        continue;
      }
      const y = p.y - (rm ? 8 : k * 16);
      ctx.globalAlpha = 1 - k * k;
      if (p.k === 'h') {
        heart(ctx, p.x, y, 4.2);
        ctx.fillStyle = '#ef4b5f'; ctx.fill();
      } else {
        ctx.beginPath(); ctx.arc(p.x, y, 4, 0, TAU);
        ctx.fillStyle = '#f2c230'; ctx.fill();
      }
      ctx.lineWidth = 1; ctx.strokeStyle = '#ffffff'; ctx.stroke();
      if (p.v > 0 && cam.s > 0.5) {
        ctx.font = '700 8px Fredoka, Nunito, sans-serif';
        ctx.lineWidth = 2.4; ctx.strokeStyle = 'rgba(40,30,20,.65)';
        ctx.strokeText('+' + p.v, p.x + 6, y + 3);
        ctx.fillStyle = '#ffffff';
        ctx.fillText('+' + p.v, p.x + 6, y + 3);
      }
    }
    ctx.globalAlpha = 1;

    this.drawSelection(t, rm);
    return pending;
  }

  /** Where a car waiting to leave its driveway stands: x, y and heading. */
  private pendPose(c: Vehicle): [number, number, number] {
    const S = this.g.s, n = c.route[0], h = OPP(c.sein), e = edgePt(c.sein, h);
    return [(n % S.cols) * T + e[0] - DX[h] * 5, Math.floor(n / S.cols) * T + e[1] - DY[h] * 5, Math.atan2(DY[h], DX[h])];
  }

  /** Darkens the whole screen for the night and tints it at dusk. */
  private drawNight(dk: number, du: number): void {
    if (dk <= 0 && du <= 0) return;
    const ctx = this.ctx, cam = this.cam;
    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    if (dk > 0) { ctx.fillStyle = `rgba(20,24,62,${dk})`; ctx.fillRect(0, 0, cam.W, cam.H); }
    if (du > 0) { ctx.fillStyle = `rgba(255,128,64,${du * 0.12})`; ctx.fillRect(0, 0, cam.W, cam.H); }
    ctx.restore();
  }

  /** Lit windows and their glow. */
  private drawWindows(dk: number, inView: (x: number, y: number, m?: number) => boolean): void {
    if (dk <= 0.12) return;
    const ctx = this.ctx, g = this.g, wa = Math.min(1, (dk - 0.1) * 2.4);
    for (const b of g.s.b) {
      if (b.t === 'gate' || !inView(b.x * T + T / 2, b.y * T + T / 2, 40)) continue;
      if (b.t === 'house' && hash(b.id, g.dayN()) < 0.15) continue;
      const x = b.x * T, y = b.y * T;
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = wa * 0.5;
      ctx.drawImage(this.glow, x - 8, y - 2, 48, 40);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = wa;
      ctx.fillStyle = '#ffd77a';
      if (b.t === 'house') { ctx.fillRect(x + 8.5, y + 18.5, 4, 4); ctx.fillRect(x + 20, y + 18.5, 4, 4); }
      else { rr(ctx, x + 5, y + 21, 10, 5.5, 1); ctx.fill(); }
    }
    ctx.globalAlpha = 1;
  }

  /** Headlight beams, added on top of the night tint. */
  private drawBeams(dk: number, inView: (x: number, y: number, m?: number) => boolean): void {
    const a = Math.min(0.5, (dk - 0.2) * 1.5);
    if (a <= 0) return;
    const ctx = this.ctx, cam = this.cam, k = cam.s * this.dpr;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const c of this.g.cars) {
      if (c.dead || (c.st !== 'drive' && c.st !== 'pend')) continue;
      const [x, y, ang] = c.st === 'drive' ? [c.x, c.y, c.ang] : this.pendPose(c);
      if (!inView(x, y)) continue;
      const cs = Math.cos(ang) * k, sn = Math.sin(ang) * k, truck = c.kind === 'truck';
      ctx.setTransform(cs, sn, -sn, cs, (x * cam.s + cam.ox) * this.dpr, (y * cam.s + cam.oy) * this.dpr);
      ctx.globalAlpha = c.st === 'drive' && c.ghost > 0 ? a * 0.5 : a;
      ctx.drawImage(this.beam, truck ? NOSE.truck : NOSE.car, truck ? -6 : -5.5, 11, truck ? 12 : 11);
    }
    ctx.restore();
  }

  /** Traffic view: every road tile coloured by how jammed it is. */
  private drawHeat(tx0: number, ty0: number, tx1: number, ty1: number): void {
    const ctx = this.ctx, g = this.g, S = g.s;
    ctx.fillStyle = 'rgba(20,30,25,.3)';
    ctx.fillRect(0, 0, S.cols * T, S.rows * T);
    ctx.lineCap = 'round';
    ctx.lineWidth = 7;
    for (let y = ty0; y <= ty1; y++) for (let x = tx0; x <= tx1; x++) {
      const i = y * S.cols + x;
      if (!S.road[i]) continue;
      const h = Math.min(1, g.heat[i] / 1.4), cx = x * T + T / 2, cy = y * T + T / 2;
      ctx.strokeStyle = h < 0.5 ? `rgba(${Math.round(80 + 340 * h)},205,95,.9)` : `rgba(235,${Math.round(205 - (h - 0.5) * 320)},70,.95)`;
      ctx.beginPath();
      const m = S.conn[i];
      let arms = 0;
      for (let d = 0; d < 4; d++) {
        if (!((m >> d) & 1)) continue;
        arms++;
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + DX[d] * T / 2, cy + DY[d] * T / 2);
      }
      if (!arms) { ctx.moveTo(cx - 0.1, cy); ctx.lineTo(cx + 0.1, cy); }
      ctx.stroke();
    }
  }

  /** Selection and hover outlines; the selection pulses unless motion is reduced. */
  private drawSelection(t: number, rm: boolean): void {
    const ctx = this.ctx, S = this.g.s, sel = this.selection;
    const car = this.hoverCar ?? (sel?.kind === 'car' ? sel.car : null);
    if (car && !car.dead && car.st === 'drive') {
      const tg = car.ph === 'out' ? car.dest : car.home;
      ctx.strokeStyle = 'rgba(255,255,255,.9)';
      ctx.lineWidth = 2;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(car.x, car.y);
      for (let k = car.ri + 1; k < car.route.length; k++) {
        const n = car.route[k];
        ctx.lineTo((n % S.cols) * T + T / 2, Math.floor(n / S.cols) * T + T / 2);
      }
      ctx.lineTo(tg.x * T + T / 2, tg.y * T + T / 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.strokeStyle = car.color === '#f4f1e8' ? '#2f6fb5' : car.color;
      ctx.beginPath(); ctx.arc(car.x, car.y, 8, 0, TAU); ctx.stroke();
      ctx.beginPath(); ctx.arc(tg.x * T + T / 2, tg.y * T + T / 2, 15, 0, TAU); ctx.stroke();
    }
    if (sel?.kind === 'building' || sel?.kind === 'tile') {
      const i = sel.kind === 'tile' ? sel.i : (() => { const b = S.b[sel.id]; return b ? b.y * S.cols + b.x : -1; })();
      if (i >= 0) {
        const x = (i % S.cols) * T, y = Math.floor(i / S.cols) * T, pulse = rm ? 1.8 : 1.5 + Math.sin(t * 4) * 0.6;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = pulse;
        rr(ctx, x + 0.5, y + 0.5, T - 1, T - 1, 7);
        ctx.stroke();
        ctx.strokeStyle = '#d52b1e';
        ctx.lineWidth = 1;
        rr(ctx, x - 1.5, y - 1.5, T + 3, T + 3, 8);
        ctx.stroke();
      }
    }
    const h = this.hover;
    if (h && h.tile >= 0) {
      const x = (h.tile % S.cols) * T, y = Math.floor(h.tile / S.cols) * T;
      ctx.strokeStyle = h.ok ? 'rgba(255,255,255,.95)' : 'rgba(213,43,30,.95)';
      ctx.lineWidth = 1.6;
      rr(ctx, x + 1.5, y + 1.5, T - 3, T - 3, 5);
      ctx.stroke();
      if (h.tool === 'main' && S.road[h.tile] === ROAD.LOCAL) {
        ctx.fillStyle = 'rgba(255,255,255,.18)';
        ctx.fill();
      }
    }
  }
}

function heart(g: CanvasRenderingContext2D, x: number, y: number, s: number): void {
  g.beginPath();
  g.moveTo(x, y + s * 0.9);
  g.bezierCurveTo(x - s * 1.6, y - s * 0.2, x - s * 0.8, y - s * 1.4, x, y - s * 0.5);
  g.bezierCurveTo(x + s * 0.8, y - s * 1.4, x + s * 1.6, y - s * 0.2, x, y + s * 0.9);
  g.closePath();
}
