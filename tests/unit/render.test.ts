import { afterEach, describe, expect, it, vi } from 'vitest';
import { DAY, T } from '../../src/core/constants';
import { createGame, type Game } from '../../src/core/game';
import { Camera } from '../../src/render/camera';
import { BUDGET_MS, K_MAX, MAX_PX, SETTLE_MS, StaticLayer, chunkLevel, chunkScale } from '../../src/render/chunks';
import { Renderer } from '../../src/render/renderer';
import { lay } from './helpers';

/** One recorded canvas call with the drawing state it used. */
interface Call { fn: string; args: unknown[]; fill: unknown; stroke: unknown; op: unknown; width: unknown }

/** A 2D context that accepts every call and records them. */
function fakeCtx(log: Call[] | null = null): CanvasRenderingContext2D {
  const st: Record<string | symbol, unknown> = { globalCompositeOperation: 'source-over', lineWidth: 1 };
  return new Proxy(st, {
    get(t, p) {
      if (p in t) return t[p];
      if (p === 'measureText') return () => ({ width: 10 });
      if (p === 'createLinearGradient' || p === 'createRadialGradient' || p === 'createPattern') return () => ({ addColorStop() {} });
      return (...args: unknown[]) => { log?.push({ fn: String(p), args, fill: t.fillStyle, stroke: t.strokeStyle, op: t.globalCompositeOperation, width: t.lineWidth }); };
    },
    set(t, p, v) { t[p] = v; return true; },
  }) as unknown as CanvasRenderingContext2D;
}

/** A canvas with a fake context; starts at the browser default size like a real one. */
function fakeCanvas(log: Call[] | null = null): HTMLCanvasElement {
  const ctx = fakeCtx(log);
  return { width: 300, height: 150, getContext: () => ctx } as unknown as HTMLCanvasElement;
}

interface Internals { chunks: Map<number, { canvas: HTMLCanvasElement; k: number; x0: number; x1: number; y0: number; y1: number }> }

/** A layer over a sandbox map, with a clock where every chunk drawing costs `cost` ms. */
function setup(size: 'S' | 'M' | 'L' = 'M', W = 1280, H = 720) {
  const g = createGame({ seed: 5, mapType: 'river', size, sandbox: true, portrait: false });
  const cam = new Camera();
  cam.setViewport(W, H);
  cam.setWorld(g.s.cols * T, g.s.rows * T);
  const layer = new StaticLayer(g, () => fakeCanvas());
  const env = { now: 0, cost: 0 };
  layer.clock = () => env.now + layer.stats.renders * env.cost;
  const log: Call[] = [];
  const ctx = fakeCtx(log);
  const frame = (dpr = 2) => { log.length = 0; env.now += 16; return layer.draw(ctx, cam, dpr); };
  const chunks = () => (layer as unknown as Internals).chunks;
  return { g, cam, layer, env, log, frame, chunks };
}

describe('chunk scale', () => {
  it('draws bitmaps at or just above the screen scale and keeps them small', () => {
    for (let kraw = 0.2; kraw < 24; kraw *= 1.07) {
      const k = chunkScale(kraw);
      if (kraw <= K_MAX) {
        expect(k).toBeGreaterThanOrEqual(kraw * 0.98);
        expect(k).toBeLessThanOrEqual(kraw * 1.27);
      } else expect(k).toBe(K_MAX);
      expect((8 >> chunkLevel(k)) * T * k).toBeLessThanOrEqual(MAX_PX + 1e-6);
    }
  });
});

describe('static layer', () => {
  it('fills each bitmap exactly and lays chunks edge to edge on whole device pixels', () => {
    const { frame, log, chunks, cam } = setup('S', 1280, 658);
    cam.zoomAt(600, 300, 1.17);
    frame(1);
    for (const c of chunks().values()) {
      const w = c.x1 - c.x0, h = c.y1 - c.y0;
      expect(c.canvas.width).toBe(Math.ceil(w * c.k - 0.01));
      expect(c.canvas.height).toBe(Math.ceil(h * c.k - 0.01));
    }
    const blits = log.filter((c) => c.fn === 'drawImage').map((c) => c.args.slice(1) as number[]);
    expect(blits.length).toBeGreaterThan(4);
    for (const b of blits) for (const v of b) expect(Number.isInteger(v)).toBe(true);
    // every chunk edge inside the map is shared with a neighbour
    const lefts = new Set(blits.map((b) => `${b[0]},${b[1]}`)), tops = new Set(blits.map((b) => `${b[0]},${b[1]}`));
    const [mx, my] = cam.toScreen(24 * T, 15 * T);
    for (const [x, y, w, h] of blits) {
      if (x + w < Math.round(mx) && x + w < 1280) expect(lefts.has(`${x + w},${y}`)).toBe(true);
      if (y + h < Math.round(my) && y + h < 658) expect(tops.has(`${x},${y + h}`)).toBe(true);
    }
  });

  it('does not redraw chunks when only the viewport size changes', () => {
    const { frame, cam, layer, env } = setup();
    cam.zoomAt(640, 360, 2);
    frame();
    env.now += SETTLE_MS + 1;
    while (frame());
    const n = layer.stats.renders;
    cam.setViewport(1100, 640);
    cam.setViewport(1280, 720);
    for (let k = 0; k < 5; k++) frame();
    expect(layer.stats.renders).toBe(n);
  });

  it('shows the old resolution while zooming, then refreshes a few chunks per frame', () => {
    const { frame, cam, layer, env, log } = setup();
    env.cost = 3;
    frame();
    env.now += SETTLE_MS + 1;
    while (frame());
    const n0 = layer.stats.renders;
    // small zoom steps stay below the "too soft" limit: nothing is redrawn while zooming
    let pending = false;
    for (let k = 0; k < 4; k++) {
      cam.zoomAt(640, 360, 1.1);
      pending = frame();
      expect(log.some((c) => c.fn === 'drawImage')).toBe(true);
    }
    expect(pending).toBe(true);
    expect(layer.stats.renders).toBe(n0);
    // once the zoom rests, chunks are redrawn within the time budget
    env.now += SETTLE_MS + 1;
    let frames = 0, most = 0;
    for (; pending; frames++) {
      const before = layer.stats.renders;
      pending = frame();
      most = Math.max(most, layer.stats.renders - before);
    }
    expect(most).toBeGreaterThan(0);
    expect(most).toBeLessThanOrEqual(Math.floor(BUDGET_MS / env.cost) + 1);
    expect(frames).toBeGreaterThan(2);
    expect(layer.stats.renders).toBeGreaterThan(n0);
  });

  it('learns the real cost: cheap chunks are refreshed several per frame', () => {
    const { frame, cam, layer, env } = setup();
    env.cost = 0.2;
    frame();
    env.now += SETTLE_MS + 1;
    while (frame());
    cam.zoomAt(640, 360, 1.45);
    frame();
    env.now += SETTLE_MS + 1;
    const before = layer.stats.renders;
    frame();
    expect(layer.stats.renders - before).toBeGreaterThan(2);
  });

  it('redraws stretched chunks while zooming when they get too soft', () => {
    const { frame, cam, layer, env } = setup();
    env.cost = 10;
    frame();
    env.now += SETTLE_MS + 1;
    while (frame());
    const n0 = layer.stats.renders;
    cam.zoomAt(640, 360, 2.2);
    frame();
    // more than budget allows is never done in one frame, but something is
    expect(layer.stats.renders - n0).toBe(1);
  });

  it('redraws edited tiles right away, even while zooming', () => {
    const { frame, cam, layer, env, g } = setup();
    env.cost = 50;
    frame();
    cam.zoomAt(640, 360, 1.4);
    frame();
    const n0 = layer.stats.renders;
    const [vx0, vy0, vx1, vy1] = cam.view();
    const x = Math.floor((vx0 + vx1) / 2 / T), y = Math.floor((vy0 + vy1) / 2 / T);
    layer.invalidate([y * g.s.cols + x]);
    frame();
    expect(layer.stats.renders).toBeGreaterThan(n0);
    expect(frame()).toBe(true);
  });

  it('keeps the cache within its pixel budget and keeps the overview', () => {
    const { frame, cam, layer, env, chunks } = setup('L');
    frame();
    const overview = chunks().size;
    cam.zoomAt(640, 360, 100);
    env.now += SETTLE_MS + 1;
    let peak = 0;
    for (let y = 0; y < 6; y++) for (let x = 0; x < 6; x++) {
      cam.ox = -x * 600;
      cam.oy = -y * 600;
      cam.clamp();
      env.now += SETTLE_MS + 1;
      for (let k = 0; k < 400 && frame(); k++);
      peak = Math.max(peak, layer.stats.px);
      expect(layer.stats.px).toBeLessThanOrEqual(layer.stats.budget);
    }
    expect(peak).toBeGreaterThan(layer.stats.budget * 0.5);
    const base = chunkScale(cam.fitS * 2) * 1.001;
    expect([...chunks().values()].filter((c) => c.k <= base).length).toBe(overview);
  });
});

describe('renderer', () => {
  afterEach(() => vi.unstubAllGlobals());

  function renderer(g: Game) {
    vi.stubGlobal('document', { createElement: () => fakeCanvas() });
    const log: Call[] = [];
    const cv = fakeCanvas(log), cam = new Camera();
    cam.setViewport(1000, 600);
    cam.setWorld(g.s.cols * T, g.s.rows * T);
    const r = new Renderer(cv, g, cam);
    r.resize(1000, 600, 1);
    return { r, cv, log, cam };
  }

  function night(): Game {
    const g = createGame({ seed: 3, mapType: 'river', size: 'S', sandbox: true, portrait: false });
    g.s.time = (17 / 24) * DAY; // 23:00
    for (let k = 0; k < 900; k++) g.tick(1 / 30);
    g.s.time = (17 / 24) * DAY;
    return g;
  }

  it('redraws the map in the very next frame after an undo', () => {
    const g = createGame({ seed: 4, mapType: 'river', size: 'M', sandbox: true, portrait: false });
    const { r } = renderer(g);
    g.on((e) => r.onEvent(e));
    r.frame(1, 0.016);
    // a long street across the map, then take it back
    g.pushUndo();
    lay(g, 1, g.s.start[1] + 3, g.s.cols - 2, g.s.start[1] + 3);
    for (let k = 0; k < 20 && r.frame(1, 0.016); k++);
    const before = { ter: g.s.ter.slice(), road: g.s.road.slice(), conn: g.s.conn.slice(), kind: g.s.kind.slice() };
    const named: (number[] | null)[] = [];
    g.on((e) => { if (e.type === 'invalidate') named.push(e.tiles); });
    const n = r.layer.stats.renders;
    expect(g.undo()).toBe(true);
    // the undo names exactly the tiles that changed
    const changed = [...g.s.road.keys()].filter((i) => g.s.ter[i] !== before.ter[i] || g.s.road[i] !== before.road[i] || g.s.conn[i] !== before.conn[i] || g.s.kind[i] !== before.kind[i]);
    expect(changed.length).toBeGreaterThan(10);
    expect(named).toEqual([changed]);
    // and nothing in view is left showing the old street
    expect(r.frame(1, 0.016)).toBe(false);
    expect(r.layer.stats.renders).toBeGreaterThan(n);
  });

  it('only resets the canvas when its size really changes', () => {
    const g = createGame({ seed: 3, mapType: 'river', size: 'S', sandbox: true, portrait: false });
    const { r } = renderer(g);
    expect(r.resize(1000, 600, 1)).toBe(false);
    r.frame(1, 0.016);
    const n = r.layer.stats.renders;
    expect(r.resize(1000, 600, 1)).toBe(false);
    expect(r.resize(1001, 600, 1)).toBe(true);
    r.frame(1.02, 0.016);
    expect(r.layer.stats.renders).toBe(n);
  });

  it('paints the night tint before the headlights and window lights', () => {
    const g = night();
    expect(g.dark()).toBeGreaterThan(0.5);
    const { r, log } = renderer(g);
    r.frame(1, 0.016);
    const tint = log.findIndex((c) => c.fn === 'fillRect' && String(c.fill).startsWith('rgba(20,24,62'));
    const lit = log.map((c, k) => [c, k] as const).filter(([c]) => c.fn === 'drawImage' && c.op === 'lighter').map(([, k]) => k);
    expect(tint).toBeGreaterThan(0);
    expect(lit.length).toBeGreaterThan(0);
    expect(Math.min(...lit)).toBeGreaterThan(tint);
  });

  it('keeps the traffic view colours above the night tint', () => {
    const g = night();
    const { r, log } = renderer(g);
    r.opts.showHeat = true;
    r.frame(1, 0.016);
    const tint = log.findIndex((c) => c.fn === 'fillRect' && String(c.fill).startsWith('rgba(20,24,62'));
    const heat = log.findIndex((c) => c.fn === 'stroke' && c.width === 7);
    expect(tint).toBeGreaterThan(0);
    expect(heat).toBeGreaterThan(tint);
  });

  it('holds still with reduced motion: no pulsing selection, no rising hearts', () => {
    const g = createGame({ seed: 3, mapType: 'river', size: 'S', sandbox: true, portrait: false });
    const { r, log } = renderer(g);
    r.opts.reducedMotion = true;
    r.selection = { kind: 'building', id: g.s.b[0].id };
    r.onEvent({ type: 'heart', x: 100, y: 100, pay: 0 });
    const look = (t: number) => {
      log.length = 0;
      r.frame(t, 0.2);
      const outline = log.filter((c) => c.fn === 'stroke' && c.stroke === '#ffffff' && c.width !== 1).map((c) => c.width);
      const hearts = log.filter((c) => c.fn === 'bezierCurveTo').map((c) => c.args[5]);
      return { outline, hearts };
    };
    const a = look(1), b = look(1.3);
    expect(a.outline.length).toBeGreaterThan(0);
    expect(b.outline).toEqual(a.outline);
    // the heart may still be fading in at first; once shown it stays put
    const c = look(1.5);
    expect(c.hearts.length).toBeGreaterThan(0);
    expect(look(1.7).hearts).toEqual(c.hearts);
  });
});
