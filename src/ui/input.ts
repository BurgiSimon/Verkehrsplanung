import { COST, KIND, ROAD, STOP, T, TER, type Tool } from '../core/constants';
import type { Train, Vehicle } from '../core/types';
import { wagonPoses } from '../core/rail';
import type { App } from './app';
import { money, tt } from './i18n';

interface Ptr { x: number; y: number; sx: number; sy: number; type: string }

interface EditDrag {
  tool: Tool; last: number; before: number; money: number; t0: number; moved: boolean; inspectTile: number; car: Vehicle | null; pushed: boolean;
  /** A click on a train inspects it on release. */
  train: Train | null;
  /** Touch tap while the inspector is open: build here only once the finger really drags. */
  deferred: number;
  /** The tile the gesture started on. */
  start: number;
  /** The town could not pay for clearing a tree on the way. */
  short: boolean;
  /** Tracks this gesture laid a street onto: dropped again if no street runs across them. */
  cross: number[];
}

/** Keyboard shortcut of each tool. */
export const TOOL_KEYS: Record<Tool, string> = {
  road: '1', main: '2', kreisel: '3', ampel: '4', tree: '5', erase: '6', park: '7', stop: '8', line: '9', rail: 'r', station: 'b',
};
/** Tools that build on one tile per click (dragging does not repeat them). */
const SINGLE: Tool[] = ['kreisel', 'ampel', 'stop', 'station', 'line'];

const PAN_KEYS: Record<string, [number, number]> = {
  ArrowLeft: [1, 0], ArrowRight: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1],
  a: [1, 0], d: [-1, 0], w: [0, 1], s: [0, -1],
};

/** Pointer, touch and keyboard handling: building with tools, camera gestures, shortcuts. */
export class Input {
  cameraMoved = false;
  private ptrs = new Map<number, Ptr>();
  private mode: 'none' | 'edit' | 'pan' | 'rclick' | 'pinch' = 'none';
  private drag: EditDrag | null = null;
  private pinch: { d: number; cx: number; cy: number } | null = null;
  private keys = new Set<string>();
  private spaceDown = false;
  private spaceUsed = false;
  /** Fingers that went down on a panel over the map (client coordinates), so they can join a pinch. */
  private overlay = new Map<number, { x: number; y: number }>();

  /** True while a finger or mouse button is down on the map. */
  get busy(): boolean { return this.ptrs.size > 0; }

  constructor(private app: App, private cv: HTMLCanvasElement) {
    // once the error screen is up the game is stopped: ignore all input, so no key can open a dialog over it
    const live = <E extends Event>(f: (e: E) => void) => (e: E) => { if (!app.halted) f(e); };
    cv.addEventListener('contextmenu', (e) => e.preventDefault());
    // fingers on a panel over the map can join a pinch (uiB); nothing reacts once the error screen is up (uiA)
    cv.parentElement?.addEventListener('pointerdown', live((e) => this.overlayDown(e)), true);
    addEventListener('pointermove', (e) => { const o = this.overlay.get(e.pointerId); if (o) { o.x = e.clientX; o.y = e.clientY; } }, true);
    addEventListener('pointerup', (e) => this.overlay.delete(e.pointerId), true);
    addEventListener('pointercancel', (e) => this.overlay.delete(e.pointerId), true);
    // iOS Safari: pinching on the header, tools or dialogs must not zoom the whole page
    document.addEventListener('gesturestart', (e) => e.preventDefault());
    cv.addEventListener('pointerdown', live((e) => this.down(e)));
    cv.addEventListener('pointermove', live((e) => this.move(e)));
    cv.addEventListener('pointerup', live((e) => this.up(e)));
    cv.addEventListener('pointercancel', live((e) => this.up(e, true)));
    // the map works with pointer events only: a tap that opens a panel (the phone inspector sheet)
    // must not also send a click to the button that now lies under the finger
    cv.addEventListener('touchend', (e) => { if (e.cancelable) e.preventDefault(); }, { passive: false });
    cv.addEventListener('pointerleave', () => { if (this.mode === 'none') { this.app.r.hover = null; this.app.r.hoverCar = null; this.hideTip(); } });
    cv.addEventListener('wheel', live((e) => this.wheel(e)), { passive: false });
    addEventListener('keydown', live((e) => this.keydown(e)));
    addEventListener('keyup', live((e) => this.keyup(e)));
    addEventListener('blur', () => { this.keys.clear(); this.spaceDown = false; });
  }

  private local(e: PointerEvent | WheelEvent): [number, number] {
    const r = this.cv.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  }

  private tileAt(px: number, py: number): number {
    const g = this.app.g, [wx, wy] = this.app.cam.toWorld(px, py);
    const x = Math.floor(wx / T), y = Math.floor(wy / T);
    return g.inb(x, y) ? g.I(x, y) : -1;
  }

  private carAt(px: number, py: number, radius = 9): Vehicle | null {
    const [wx, wy] = this.app.cam.toWorld(px, py);
    let best: Vehicle | null = null, bd = radius;
    for (const c of this.app.g.cars) {
      if (c.dead || c.st !== 'drive') continue;
      const d = Math.hypot(c.x - wx, c.y - wy);
      if (d < bd) { bd = d; best = c; }
    }
    return best;
  }

  /**
   * A click or tap on the map: is there a car to inspect instead of building? Only where the tool
   * would build nothing anyway, so a car driving by never takes the place of a road, an upgrade,
   * a roundabout or lights.
   */
  private pickCar(x: number, y: number, i: number, tool: Tool, touch: boolean): Vehicle | null {
    const g = this.app.g, S = g.s;
    if (i < 0 || !S.road[i]) return null;
    if (!this.idle(i, tool)) return null;
    // fingers are less exact than a mouse, but junction tiles stay easy to inspect
    const r = touch && S.kind[i] === KIND.PLAIN ? Math.max(9, Math.min(24, 18 / this.app.cam.s)) : 9;
    return this.carAt(x, y, r);
  }

  /** Would the tool build nothing on tile i (so a click there may inspect a vehicle instead)? */
  private idle(i: number, tool: Tool): boolean {
    const g = this.app.g, S = g.s;
    switch (tool) {
      case 'tree': case 'park': case 'line': return true;
      case 'road': case 'main': return g.roadPrice(i, tool === 'main' ? ROAD.MAIN : ROAD.LOCAL) === 0;
      case 'kreisel': case 'ampel': return g.deg(i) < 3;
      case 'rail': return g.railPrice(i) === 0;
      case 'stop': return S.stop[i] === STOP.BUS || !!g.stopProblem(i);
      case 'station': return S.stop[i] === STOP.STATION || !!g.stationProblem(i);
      default: return false;
    }
  }

  /** A train under the pointer, where the tool would build nothing. */
  private pickTrain(x: number, y: number, i: number, tool: Tool, touch: boolean): Train | null {
    const g = this.app.g;
    if (i < 0 || !g.trains.length || !this.idle(i, tool) || tool === 'erase') return null;
    const [wx, wy] = this.app.cam.toWorld(x, y), r = touch ? Math.max(10, 18 / this.app.cam.s) : 10;
    let best: Train | null = null, bd = r;
    for (const tr of g.trains) {
      if (tr.dead) continue;
      for (const [px, py] of wagonPoses(tr)) {
        const d = Math.hypot(px - wx, py - wy);
        if (d < bd) { bd = d; best = tr; }
      }
    }
    return best;
  }

  /** A finger on a panel over the map: remember it, or make it part of a two-finger gesture on the map. */
  private overlayDown(e: PointerEvent): void {
    if (e.target === this.cv || e.pointerType === 'mouse' || this.app.dialogOpen) return;
    if (this.ptrs.size === 0) this.adoptOverlayFinger();
    if (this.ptrs.size > 0) this.down(e);
    else this.overlay.set(e.pointerId, { x: e.clientX, y: e.clientY });
  }

  // ------------------------------------------------------------------ pointer
  private down(e: PointerEvent): void {
    const app = this.app;
    app.audio.unlock();
    if (app.dialogOpen) return;
    app.focusEl(this.cv);
    if (e.pointerType !== 'mouse' && this.ptrs.size === 0) this.adoptOverlayFinger();
    try { this.cv.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    const [x, y] = this.local(e);
    this.ptrs.set(e.pointerId, { x, y, sx: x, sy: y, type: e.pointerType });
    if (this.ptrs.size === 2) {
      // second finger: switch to pinch, revert a fresh accidental edit
      const d = this.drag;
      if (this.mode === 'edit' && d?.pushed) {
        if (app.g.editN === d.before) app.g.dropUndo();
        else if (performance.now() - d.t0 < 350) app.g.undo();
      }
      this.drag = null;
      this.startPinch();
      return;
    }
    if (this.ptrs.size > 2) return;
    if (e.button === 1 || (e.button === 0 && this.spaceDown)) {
      this.mode = 'pan';
      this.spaceUsed = true;
      this.cv.classList.add('pan');
      return;
    }
    if (e.button === 2) { this.mode = 'rclick'; return; }
    if (e.button !== 0) return;
    const i = this.tileAt(x, y), g = app.g, tool = app.tool, touch = e.pointerType !== 'mouse';
    const car = this.pickCar(x, y, i, tool, touch), train = car ? null : this.pickTrain(x, y, i, tool, touch);
    this.mode = 'edit';
    const d: EditDrag = { tool, last: -1, before: g.editN, money: g.s.money, t0: performance.now(), moved: false, inspectTile: -1, car, train, pushed: false, deferred: -1, start: i, short: false, cross: [] };
    this.drag = d;
    if (i < 0) return;
    if (!g.unlocked(tool)) { app.setTool(tool); this.mode = 'none'; this.drag = null; return; }
    const bi = g.bld[i], S = g.s;
    if ((car || train) && tool !== 'erase') return; // a click on a vehicle inspects it on release
    if (bi >= 0 && tool !== 'erase') { d.inspectTile = i; return; }
    if ((tool === 'kreisel' && S.kind[i] === KIND.ROUNDABOUT) || (tool === 'ampel' && S.kind[i] === KIND.LIGHT)) { d.inspectTile = i; return; }
    if ((tool === 'stop' && S.stop[i] === STOP.BUS) || (tool === 'station' && S.stop[i] === STOP.STATION)) { d.inspectTile = i; return; }
    // the line tool only taps stops; a drag moves the map
    if (tool === 'line') return;
    // on touch the inspector is a big sheet: a tap on the map just closes it, only a drag builds
    if (touch && app.inspectorOpen()) { d.deferred = i; return; }
    this.build(d, i);
  }

  /** The first building step of a gesture, on tile i. */
  private build(d: EditDrag, i: number): void {
    const app = this.app, g = app.g, tool = d.tool;
    if (tool === 'line') return;
    if (tool === 'kreisel') { this.ensureUndo(d); g.toggleKreisel(i); }
    else if (tool === 'ampel') {
      this.ensureUndo(d);
      if (g.placeLight(i) === 'ok') app.inspect({ kind: 'tile', i });
    } else if (tool === 'stop' || tool === 'station') {
      this.ensureUndo(d);
      if (g.placeStop(i, tool === 'stop' ? STOP.BUS : STOP.STATION) === 'ok') app.inspect({ kind: 'tile', i });
    } else if (tool === 'rail') {
      this.ensureUndo(d);
      if (g.placeRail(i)) d.last = i;
    } else if (tool === 'road' || tool === 'main') {
      this.ensureUndo(d);
      if (this.placeRoad(d, i)) d.last = i;
    } else {
      this.ensureUndo(d);
      this.apply(d, i);
      d.last = i;
    }
  }

  /** Turns a finger resting on a panel into the first finger of a pinch on the map. */
  private adoptOverlayFinger(): void {
    for (const [id, o] of this.overlay) {
      this.overlay.delete(id);
      try { this.cv.setPointerCapture(id); } catch { continue; }
      const r = this.cv.getBoundingClientRect(), x = o.x - r.left, y = o.y - r.top;
      this.ptrs.set(id, { x, y, sx: x, sy: y, type: 'touch' });
      return;
    }
  }

  /** Saves one undo step per gesture, right before its first change. */
  private ensureUndo(d: EditDrag): void {
    if (d.pushed) return;
    this.app.g.pushUndo();
    d.pushed = true;
  }

  /** Ends a drag in progress (e.g. before an undo), keeping what it built. */
  cancelDrag(): void {
    const d = this.drag;
    if (d?.pushed && this.app.g.editN === d.before) this.app.g.dropUndo();
    this.drag = null;
    if (this.mode === 'edit') this.mode = 'none';
  }

  private apply(d: EditDrag, i: number): void {
    const g = this.app.g, S = g.s;
    if (d.tool === 'erase') {
      const tree = S.ter[i] === TER.TREE && !S.road[i] && g.bld[i] < 0;
      if (!g.erase(i) && tree) d.short = true;
    } else if (d.tool === 'tree') g.plant(i);
    else if (d.tool === 'park') g.plantPark(i);
  }

  private move(e: PointerEvent): void {
    const app = this.app;
    const [x, y] = this.local(e);
    const p = this.ptrs.get(e.pointerId);
    if (p) {
      const dx = x - p.x, dy = y - p.y;
      p.x = x; p.y = y;
      if (this.mode === 'pan') { app.cam.pan(dx, dy); this.cameraMoved = true; }
      else if (this.mode === 'rclick' && Math.hypot(x - p.sx, y - p.sy) > 6) { this.mode = 'pan'; this.cv.classList.add('pan'); }
      else if (this.mode === 'pinch') { this.updatePinch(); return; }
      else if (this.mode === 'edit' && this.drag?.tool === 'line' && !this.drag.car && !this.drag.train) {
        // the line tool builds nothing: dragging pans the map
        if (Math.hypot(x - p.sx, y - p.sy) > 6) this.drag.moved = true;
        if (this.drag.moved) { app.cam.pan(dx, dy); this.cameraMoved = true; app.r.hover = null; return; }
      }
    }
    const i = this.tileAt(x, y);
    const mouse = e.pointerType === 'mouse';
    // the same rule as a click: a car shows only where the tool would build nothing
    const car = mouse && this.mode === 'none' ? this.pickCar(x, y, i, app.tool, false) : null;

    app.r.hoverCar = car;
    app.r.hover = (mouse || this.mode === 'edit') && i >= 0 && !app.dialogOpen ? { tile: i, tool: app.tool, ok: this.valid(i) } : null;
    if (this.mode === 'edit' && this.drag && p) {
      if (Math.hypot(x - p.sx, y - p.sy) > 6) this.drag.moved = true;
      this.dragTo(i);
    }
    if (mouse) this.showTip(e, i, car);
  }

  private dragTo(i: number): void {
    const d = this.drag!, g = this.app.g;
    if (d.deferred >= 0) {
      // a deferred tap became a drag: build where the finger started, then follow it
      if (!d.moved) return;
      const s = d.deferred;
      d.deferred = -1;
      if (!SINGLE.includes(d.tool)) this.build(d, s);
    }
    if (i < 0 || i === d.last || SINGLE.includes(d.tool)) return;
    if (d.inspectTile >= 0 || d.car || d.train) {
      if (!d.moved) return;
      // started on a building or car but kept dragging: build from the start on, so the first
      // step links back to it (nothing is built on a building tile itself)
      d.inspectTile = -1;
      d.car = null;
      d.train = null;
      if (d.start >= 0 && d.start !== i) this.build(d, d.start);
    }
    this.ensureUndo(d);
    if (d.last < 0) {
      if (d.tool === 'road' || d.tool === 'main') { if (this.placeRoad(d, i)) d.last = i; }
      else if (d.tool === 'rail') { if (g.placeRail(i)) d.last = i; }
      else { this.apply(d, i); d.last = i; }
      return;
    }
    let u = d.last, guard = 0;
    while (u !== i && guard++ < 200) {
      const C = g.s.cols, ux = u % C, uy = Math.floor(u / C), dx = (i % C) - ux, dy = Math.floor(i / C) - uy;
      const dir = Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? 1 : 3) : dy > 0 ? 2 : 0;
      const v = g.nb(u, dir);
      if (v < 0) break;
      if (d.tool === 'road' || d.tool === 'main') {
        if (!this.placeRoad(d, v)) break;
        g.link(u, v);
      } else if (d.tool === 'rail') {
        if (!g.placeRail(v)) break;
        g.linkRail(u, v);
      } else this.apply(d, v);
      u = v;
    }
    d.last = u;
  }

  private placeRoad(d: EditDrag, i: number): boolean {
    const S = this.app.g.s, fresh = S.rail[i] > 0 && !S.road[i];
    const ok = this.app.g.placeRoad(i, d.tool === 'main' ? ROAD.MAIN : ROAD.LOCAL);
    if (ok && fresh) d.cross.push(i);
    return ok;
  }

  /** A drag along a track leaves street pieces on it that cross nothing: take them back. */
  private dropStubs(d: EditDrag): void {
    const g = this.app.g;
    let n = 0;
    for (const i of d.cross) if (g.s.road[i] && !g.s.conn[i]) { g.removeRoad(i); n++; }
    if (n) g.toast('toast.crossing');
  }

  private up(e: PointerEvent, cancel = false): void {
    const app = this.app, g = app.g;
    const p = this.ptrs.get(e.pointerId);
    this.ptrs.delete(e.pointerId);
    try { this.cv.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
    if (this.mode === 'pinch') {
      if (this.ptrs.size < 2) { this.mode = this.ptrs.size ? 'pan' : 'none'; this.pinch = null; }
      else this.startPinch();
      return;
    }
    if (this.mode === 'rclick' && p && !cancel) {
      const i = this.tileAt(p.x, p.y);
      if (i >= 0) {
        g.pushUndo();
        const before = g.editN;
        g.erase(i);
        if (g.editN === before) g.dropUndo();
      }
    }
    if (this.mode === 'edit' && this.drag) {
      const d = this.drag;
      const clicked = !d.moved && !cancel;
      if (d.moved) this.dropStubs(d);
      if (clicked && d.car && !d.car.dead) app.inspect({ kind: 'car', car: d.car });
      else if (clicked && d.train && !d.train.dead) app.inspect({ kind: 'train', tr: d.train });
      else if (clicked && d.inspectTile >= 0) {
        const bi = g.bld[d.inspectTile];
        app.inspect(bi >= 0 ? { kind: 'building', id: bi } : { kind: 'tile', i: d.inspectTile });
      } else if (clicked && d.tool === 'line' && d.start >= 0) app.lineTap(d.start); else if (clicked && p) {
        const i = this.tileAt(p.x, p.y);
        const S = g.s, special = i >= 0 && (S.kind[i] !== KIND.PLAIN || S.stop[i] > 0 || (S.road[i] > 0 && S.rail[i] > 0));
        if (special && g.editN === d.before && d.tool !== 'erase') {
          app.inspect({ kind: 'tile', i });
        } else if (app.inspectorOpen() && g.editN === d.before) app.closeInspector();
      }
      if (d.pushed && g.editN === d.before) g.dropUndo();
      // fingers get no price tooltip, so a tap also confirms what it cost
      if ((d.moved || (p && p.type !== 'mouse')) && g.editN !== d.before && !g.s.sandbox) {
        const spent = d.money - g.s.money;
        // the eraser says «tree cleared · − CHF 2» for each tree: after several, the total takes its place
        // (unless the money ran out on the way: that note stays)
        const total = d.tool === 'erase' && spent > COST.clearTree && !d.short;
        if (spent > 0) app.toast(tt('toast.spent', { n: money(spent) }), 1200, total ? 'now' : 'low');
      }
    }
    this.drag = null;
    if (this.ptrs.size === 0) { this.mode = 'none'; this.cv.classList.remove('pan'); }
    this.hideTip();
  }

  private startPinch(): void {
    const [a, b] = [...this.ptrs.values()];
    this.mode = 'pinch';
    this.pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 };
  }

  private updatePinch(): void {
    if (!this.pinch || this.ptrs.size < 2) return;
    const [a, b] = [...this.ptrs.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y), cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
    const cam = this.app.cam;
    cam.pan(cx - this.pinch.cx, cy - this.pinch.cy);
    if (this.pinch.d > 10) cam.zoomAt(cx, cy, d / this.pinch.d);
    this.pinch = { d, cx, cy };
    this.cameraMoved = true;
  }

  private wheel(e: WheelEvent): void {
    e.preventDefault();
    if (this.app.dialogOpen) return;
    const [x, y] = this.local(e);
    if (e.shiftKey && !e.ctrlKey) { this.app.cam.pan(-e.deltaY, 0); this.cameraMoved = true; return; }
    const unit = e.deltaMode === 1 ? 0.05 : e.deltaMode === 2 ? 0.5 : 0.0015;
    this.app.cam.zoomAt(x, y, Math.exp(-e.deltaY * unit * (e.ctrlKey ? 4 : 1)));
    this.cameraMoved = true;
  }

  /**
   * Whether the hovered tile can take the current tool; also false when the town cannot pay for it
   * (in the Dorfjahr: when the Werkhof has no such piece left, the fog hides the tile, or the Baugespann stands there).
   */
  private valid(i: number): boolean {
    const app = this.app, g = app.g, S = g.s, tool = app.tool;
    if (g.year && tool !== 'line' && (!g.inBounds(i) || (g.isStake(i) && (tool === 'road' || tool === 'main' || tool === 'rail' || tool === 'park')))) return false;
    switch (tool) {
      case 'road': return g.roadPrice(i, ROAD.LOCAL) >= 0 && app.affordable(i);
      case 'main': return g.roadPrice(i, ROAD.MAIN) >= 0 && app.affordable(i);
      case 'kreisel': case 'ampel': return S.road[i] > 0 && g.deg(i) >= 3 && app.affordable(i);
      case 'tree': return S.ter[i] === TER.GRASS && !S.road[i] && !S.rail[i] && g.bld[i] < 0 && app.affordable(i);
      case 'park': return (S.ter[i] === TER.GRASS || S.ter[i] === TER.TREE) && !S.road[i] && !S.rail[i] && g.bld[i] < 0 && app.affordable(i);
      case 'rail': return g.railPrice(i) >= 0 && app.affordable(i);
      case 'stop': return S.stop[i] === STOP.BUS || (!g.stopProblem(i) && app.affordable(i));
      case 'station': return S.stop[i] === STOP.STATION || (!g.stationProblem(i) && app.affordable(i));
      case 'line': return S.stop[i] > 0;
      case 'erase': return S.road[i] > 0 || S.stop[i] > 0 || S.ter[i] === TER.PARK || (S.rail[i] > 0 && !S.rmain[i])
        || (S.ter[i] === TER.TREE && g.bld[i] < 0 && app.affordable(i));
    }
    return true;
  }

  private showTip(e: PointerEvent, i: number, car: Vehicle | null): void {
    const tip = document.getElementById('tip')!;
    const spent = this.mode === 'edit' && this.drag && this.drag.moved && !this.app.g.s.sandbox ? this.drag.money - this.app.g.s.money : null;
    const s = this.app.dialogOpen ? '' : this.app.tipFor(i, car, spent);
    if (!s) { tip.style.display = 'none'; return; }
    tip.textContent = s;
    tip.style.display = 'block';
    // beside the pointer, above the tool dock, and not over the zoom buttons
    const r = this.cv.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight;
    const hudB = parseFloat(getComputedStyle(document.getElementById('app')!).getPropertyValue('--hud-b')) || 0;
    let x = Math.max(4, Math.min(e.clientX - r.left + 16, r.width - w - 8)), y = Math.max(4, Math.min(e.clientY - r.top + 18, r.height - hudB - h - 8));
    const z = document.getElementById('zoom')!.getBoundingClientRect();
    if (z.width && x + r.left < z.right && x + r.left + w > z.left && y + r.top < z.bottom && y + r.top + h > z.top) {
      if (e.clientX - w - 12 >= r.left + 4) x = e.clientX - r.left - w - 12;
      else y = Math.max(4, e.clientY - r.top - h - 12);
    }
    tip.style.left = `${x}px`;
    tip.style.top = `${y}px`;
  }

  private hideTip(): void { document.getElementById('tip')!.style.display = 'none'; }

  // ------------------------------------------------------------------ keyboard
  private typing(e: KeyboardEvent): boolean {
    const el = e.target as HTMLElement | null;
    return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);
  }

  /** Space pauses only when nothing else wants it: focus on the page, the map or the stage, not on a control. */
  private mapFocused(): boolean {
    const ae = document.activeElement;
    return !ae || ae === document.body || ae === document.documentElement || ae === this.cv || ae.id === 'stage';
  }

  /** Controls that move with the arrow keys themselves (sliders, radio groups, lists). Plain buttons do not. */
  private arrowsTaken(): boolean {
    const ae = document.activeElement;
    return !!ae && ae !== this.cv && ae.matches('input, select, textarea, [contenteditable]:not([contenteditable=false]), [role=slider], [role=spinbutton], [role=radiogroup], [role=radiogroup] *, [role=listbox], [role=listbox] *, [role=tablist] *, [role=menu] *, [role=grid] *');
  }

  private keydown(e: KeyboardEvent): void {
    const app = this.app;
    if (typeof e.key !== 'string' || this.typing(e)) return;
    // a dialog already acted on this key (Escape closed it, Enter ran its main action): not again for the map
    if (e.defaultPrevented) return;
    if (app.dialogOpen) return; // the dialog handles Escape natively
    const k = e.key;
    if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 'z') { e.preventDefault(); app.undo(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (k === 'Escape') {
      // the default action would cancel the dialog we are about to open
      e.preventDefault();
      if (app.inspectorOpen()) app.closeInspector(); else app.openMenu();
      return;
    }
    if (k === ' ') {
      // on a button, link or summary Space keeps its normal job (activating it)
      if (!this.mapFocused()) return;
      e.preventDefault();
      if (!this.spaceDown) { this.spaceDown = true; this.spaceUsed = false; }
      return;
    }
    const tool = (Object.keys(TOOL_KEYS) as Tool[]).find((q) => TOOL_KEYS[q] === k.toLowerCase());
    if (tool) { app.setTool(tool); return; }
    if (k === 'v' || k === 'V') { app.toggleHeat(); return; }
    if (k === '+' || k === '=') { app.zoomCenter(1.25); return; }
    if (k === '-' || k === '_') { app.zoomCenter(0.8); return; }
    if (k === '0') { app.cam.fit(); return; }
    if (k === 'h' || k === '?') { app.openHelp(); return; }
    const key = k.length === 1 ? k.toLowerCase() : k;
    if (PAN_KEYS[key]) {
      if (k.startsWith('Arrow') && this.arrowsTaken()) return;
      e.preventDefault();
      this.keys.add(key);
    }
  }

  private keyup(e: KeyboardEvent): void {
    if (typeof e.key !== 'string') return;
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    this.keys.delete(key);
    if (e.key === ' ' && this.spaceDown) {
      this.spaceDown = false;
      if (!this.spaceUsed && !this.typing(e) && !this.app.dialogOpen) this.app.setPaused(!this.app.paused);
    }
  }

  /** Continuous keyboard panning. */
  update(dt: number): void {
    if (!this.keys.size || this.app.dialogOpen) return;
    let dx = 0, dy = 0;
    for (const k of this.keys) { const v = PAN_KEYS[k]; if (v) { dx += v[0]; dy += v[1]; } }
    if (dx || dy) { this.app.cam.pan(dx * 520 * dt, dy * 520 * dt); this.cameraMoved = true; }
  }
}
