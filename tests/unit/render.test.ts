import { afterEach, describe, expect, it, vi } from 'vitest';
import { DAY, QUARTER_COLORS, QUARTER_SHAPES, T } from '../../src/core/constants';
import { createGame, type Game } from '../../src/core/game';
import { Camera } from '../../src/render/camera';
import { BUDGET_MS, K_MAX, MAX_PX, SETTLE_MS, StaticLayer, chunkLevel, chunkScale } from '../../src/render/chunks';
import { ASPHALT, ASPHALT_YEAR, BAR_BG, CREAM, FOG, FOG_DARK, FOG_DARK_WINTER, FOG_WINTER, HOOK, PLANK, SHUTTER, SWISS_RED, fogColor, mix } from '../../src/render/palette';
import { BOARD_FAR, DARK_VEIL, DARK_VEIL_WINTER, Renderer } from '../../src/render/renderer';
import { barFill, fogDrift, fogTiles, marchStones, quarterStyle, slipLayout, stakePoles } from '../../src/render/sprites';
import { lay } from './helpers';

/** One recorded canvas call with the drawing state it used. */
interface Call { fn: string; args: unknown[]; fill: unknown; stroke: unknown; op: unknown; width: unknown; alpha: unknown }

/** A 2D context that accepts every call and records them. */
function fakeCtx(log: Call[] | null = null): CanvasRenderingContext2D {
  const st: Record<string | symbol, unknown> = { globalCompositeOperation: 'source-over', lineWidth: 1 };
  return new Proxy(st, {
    get(t, p) {
      if (p in t) return t[p];
      if (p === 'measureText') return () => ({ width: 10 });
      if (p === 'createLinearGradient' || p === 'createRadialGradient' || p === 'createPattern') return () => ({ addColorStop() {} });
      return (...args: unknown[]) => { log?.push({ fn: String(p), args, fill: t.fillStyle, stroke: t.strokeStyle, op: t.globalCompositeOperation, width: t.lineWidth, alpha: t.globalAlpha }); };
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

  function renderer(g: Game, W = 1000, H = 600) {
    vi.stubGlobal('document', { createElement: () => fakeCanvas() });
    const log: Call[] = [];
    const cv = fakeCanvas(log), cam = new Camera();
    cam.setViewport(W, H);
    cam.setWorld(g.s.cols * T, g.s.rows * T);
    const r = new Renderer(cv, g, cam);
    r.resize(W, H, 1);
    return { r, cv, log, cam };
  }

  /** A Dorfjahr with fog around the start, a full board at the bakery (in a Ruhetag) and a Baugespann next to it. */
  function yearGame(): Game {
    const g = createGame({ seed: 3, mapType: 'river', size: 'S', portrait: false, mode: 'year' }), S = g.s;
    const bk = S.b.find((b) => b.q >= 0 && b.slots > 0)!;
    S.yr!.bounds = [Math.max(0, bk.x - 6), Math.max(0, bk.y - 4), Math.min(S.cols - 1, bk.x + 6), Math.min(S.rows - 1, bk.y + 4)];
    Object.assign(bk, { pins: 6, claims: 2, pat: 0.9, calm: S.time + 100 });
    S.yr!.stake = { x: bk.x + (bk.x + 3 < S.cols ? 3 : -3), y: bk.y, t: 'cafe', q: 1, at: S.time + 50 };
    return g;
  }

  /** Spies on the renderer's year layers. */
  const yearLayers = (r: Renderer) => {
    const o = r as unknown as Record<'drawYear' | 'drawFog', () => void>;
    return [vi.spyOn(o, 'drawYear'), vi.spyOn(o, 'drawFog')];
  };

  it('draws the year layers only in the Dorfjahr', () => {
    const cozy = renderer(createGame({ seed: 3, mapType: 'river', size: 'S', portrait: false }));
    const plain = yearLayers(cozy.r);
    cozy.r.frame(1, 0.016);
    for (const spy of plain) expect(spy).not.toHaveBeenCalled();
    const year = renderer(yearGame());
    const layers = yearLayers(year.r);
    year.r.frame(1, 0.016);
    for (const spy of layers) expect(spy).toHaveBeenCalledTimes(1);
    expect(year.log.some((c) => c.fill === PLANK)).toBe(true);
  });

  it('holds the year layers still with reduced motion: no Geduld pulse, no swaying Baugespann, no drifting fog', () => {
    const { r, log } = renderer(yearGame());
    for (let k = 0; k < 50 && r.frame(0, 0.016); k++);
    // gradients and canvases are new objects each frame: compare what kind they are
    const plain = (v: unknown) => (typeof v === 'object' && v ? 'object' : v);
    const look = (t: number) => {
      log.length = 0;
      r.frame(t, 0.016);
      return log.map((c) => ({ ...c, fill: plain(c.fill), stroke: plain(c.stroke), args: c.args.map(plain) }));
    };
    expect(look(1.1)).not.toEqual(look(1.37));
    r.opts.reducedMotion = true;
    expect(look(1.1)).toEqual(look(1.37));
  });

  it('far out shows only the Geduld bar and the open slips at each destination, and nothing at a served, calm one', () => {
    const g = yearGame(), near = renderer(g), far = renderer(g, 300, 200);
    for (const b of g.s.b) b.calm = 0;
    expect(far.cam.s).toBeLessThan(0.45);
    expect(near.cam.s).toBeGreaterThan(BOARD_FAR);
    for (const { r } of [near, far]) r.frame(1, 0.016);
    const texts = (log: Call[]) => log.filter((c) => c.fn === 'fillText').map((c) => c.args[0]);
    expect(far.log.some((c) => c.fill === PLANK)).toBe(false);
    // six slips, two of them with someone on the way: four open, two of them over the four hooks
    expect(texts(far.log)).toEqual(['4']);
    expect(far.log.some((c) => c.fill === SWISS_RED)).toBe(true);
    expect(near.log.some((c) => c.fill === PLANK)).toBe(true);
    // a traveller on the way to every slip, even past the hooks: no sign, nothing red
    const bk = g.s.b.find((b) => b.q >= 0 && b.slots > 0)!;
    Object.assign(bk, { pins: 8, claims: 8, pat: 0 });
    far.log.length = 0;
    far.r.frame(1.1, 0.016);
    expect(texts(far.log)).toEqual([]);
    expect(far.log.some((c) => c.fill === SWISS_RED)).toBe(false);
    // open slips that still fit on the hooks: a calm cream sign
    Object.assign(bk, { pins: 3, claims: 1 });
    far.log.length = 0;
    far.r.frame(1.2, 0.016);
    expect(texts(far.log)).toEqual(['2']);
    expect(far.log.some((c) => c.fill === SWISS_RED)).toBe(false);
    expect(far.log.some((c) => c.fn === 'arc' && c.fill === CREAM)).toBe(true);
    for (const b of g.s.b) if (b.q >= 0) Object.assign(b, { pins: 0, pat: 0, calm: 0 });
    far.log.length = 0;
    far.r.frame(1.3, 0.016);
    expect(texts(far.log)).toEqual([]);
  });

  it('raises no alarm at a board whose slips over the hooks all have someone on the way', () => {
    const g = yearGame(), bk = g.s.b.find((b) => b.q >= 0 && b.slots > 0)!;
    for (const b of g.s.b) b.calm = 0;
    g.s.yr!.stake = null;
    Object.assign(bk, { pins: 8, slots: 4, claims: 8, pat: 0 });
    const { log, texts } = boardAt(g, 1.27), qc = quarterStyle(bk.q).color;
    // a quiet tag in the quarter colour with how many hang over the hooks, and nothing red
    expect(texts).toContain('+4');
    expect(log.some((c) => c.fill === SWISS_RED)).toBe(false);
    const tag = log.findIndex((c) => c.fn === 'fillText' && c.args[0] === '+4');
    expect(log.slice(0, tag).reverse().find((c) => c.fn === 'fill')?.fill).toBe(qc);
    // one of them without a traveller: a red tag counting just that one
    bk.claims = 7;
    const one = boardAt(g, 1.27);
    expect(one.texts).toContain('+1');
    expect(one.log.some((c) => c.fn === 'fill' && c.fill === SWISS_RED)).toBe(true);
    expect(boardAt(g, 0.5).texts).toEqual(['1']);
  });

  /** One frame of a year village at zoom s, centred on its first destination; the board's calls. */
  function boardAt(g: Game, s: number) {
    const { r, log, cam } = renderer(g), bk = g.s.b.find((b) => b.q >= 0 && b.slots > 0)!;
    cam.s = s;
    cam.ox = cam.W / 2 - (bk.x * T + T / 2) * s;
    cam.oy = cam.H / 2 - (bk.y * T + T / 2) * s;
    r.frame(1, 0.016);
    const wood = log.filter((c) => (c.fill === PLANK || c.fill === HOOK || c.fill === SHUTTER) && ['moveTo', 'arcTo', 'arc', 'fillRect'].includes(c.fn));
    return { bk, log, wood, texts: log.filter((c) => c.fn === 'fillText').map((c) => String(c.args[0])) };
  }

  it('turns the boards into count badges just below BOARD_FAR, and never enlarges them', () => {
    const g = yearGame();
    for (const b of g.s.b) b.calm = 0;
    for (const s of [BOARD_FAR + 0.01, 1.27, 2.5]) {
      const { wood, texts, log } = boardAt(g, s);
      expect(wood.length, `s=${s}`).toBeGreaterThan(0);
      // drawn at its own size: nothing is scaled up as the view zooms out
      expect(log.some((c) => c.fn === 'scale')).toBe(false);
      // the board has a red tag with how many slips are over, and no count badge
      expect(texts).toContain('+2');
      expect(texts).not.toContain('6');
    }
    const { wood, texts } = boardAt(g, BOARD_FAR - 0.01);
    expect(wood).toEqual([]);
    // the open slips: six on the board, two of them with someone on the way
    expect(texts).toContain('4');
  });

  it('keeps the far count sign and its Geduld bar on the place\'s own tile, off the street at its door', () => {
    const g = yearGame();
    for (const b of g.s.b) b.calm = 0;
    // the sign (a disc in cream or red) and the bar (its track) in world units, at a zoom far out
    const parts = (s: number) => {
      const { bk, log } = boardAt(g, s);
      const disc = log.filter((c) => c.fn === 'arc' && (c.fill === CREAM || c.fill === SWISS_RED)).map((c) => c.args.slice(0, 3) as number[]);
      const bar = log.filter((c) => (c.fn === 'moveTo' || c.fn === 'arcTo') && c.fill === BAR_BG).flatMap((c) => c.fn === 'arcTo' ? [c.args.slice(0, 2), c.args.slice(2, 4)] : [c.args.slice(0, 2)]) as number[][];
      expect(disc.length, `s=${s}`).toBeGreaterThan(0);
      expect(bar.length, `s=${s}`).toBeGreaterThan(0);
      return { bk, disc, bar };
    };
    // a tile of 18 screen px or more holds both: the disc and the whole bar lie inside it, the bar under the disc
    for (const s of [0.6, 0.75, BOARD_FAR - 0.01]) {
      const { bk, disc, bar } = parts(s), [x0, y0] = [bk.x * T, bk.y * T];
      for (const [cx, cy, r] of disc) {
        expect(cx - r, `s=${s}`).toBeGreaterThanOrEqual(x0 - 1e-6);
        expect(cx + r).toBeLessThanOrEqual(x0 + T + 1e-6);
        expect(cy - r, `s=${s}`).toBeGreaterThanOrEqual(y0 - 1e-6);
        for (const [, y] of bar) expect(y).toBeGreaterThan(cy + r);
      }
      for (const [x, y] of bar) {
        expect(x, `s=${s}`).toBeGreaterThanOrEqual(x0 - 1e-6);
        expect(x).toBeLessThanOrEqual(x0 + T + 1e-6);
        expect(y, `s=${s}`).toBeGreaterThanOrEqual(y0 - 1e-6);
        expect(y).toBeLessThanOrEqual(y0 + T + 1e-6);
      }
    }
    // a smaller tile: the two shrink to their least and stay centred on it, reaching past it evenly by a few screen px at most
    const s = 0.3, { bk, disc, bar } = parts(s), [x0, y0] = [bk.x * T, bk.y * T];
    const ys = [...disc.map(([, cy, r]) => cy - r), ...bar.map(([, y]) => y)], xs = [...disc.flatMap(([cx, , r]) => [cx - r, cx + r]), ...bar.map(([x]) => x)];
    const [top, bottom, left, right] = [Math.min(...ys), Math.max(...ys), Math.min(...xs), Math.max(...xs)];
    expect((top + bottom) / 2).toBeCloseTo(y0 + T / 2, 3);
    expect((left + right) / 2).toBeCloseTo(x0 + T / 2, 3);
    expect((y0 - top) * s).toBeLessThanOrEqual(4.5);
    expect((left - x0) * -s).toBeLessThanOrEqual(4.5);
  });

  it('keeps the board on its own tile at every zoom, and draws an empty one fully opaque', () => {
    const g = yearGame();
    for (const s of [BOARD_FAR + 0.01, 1.27, 4]) {
      const { bk, wood } = boardAt(g, s);
      const pts = wood.flatMap((c) => c.fn === 'arcTo' ? [c.args.slice(0, 2), c.args.slice(2, 4)] : [c.args.slice(0, 2)]) as number[][];
      expect(pts.length).toBeGreaterThan(4);
      for (const [x, y] of pts) {
        expect(x, `x at s=${s}`).toBeGreaterThanOrEqual(bk.x * T);
        expect(x).toBeLessThanOrEqual(bk.x * T + T);
        expect(y, `y at s=${s}`).toBeGreaterThanOrEqual(bk.y * T);
        expect(y).toBeLessThanOrEqual(bk.y * T + T);
      }
    }
    // a calm, empty board: still there with its hooks, never see-through
    for (const b of g.s.b) if (b.q >= 0) Object.assign(b, { pins: 0, claims: 0, pat: 0, calm: 0 });
    const idle = boardAt(g, 1.27);
    expect(idle.wood.length).toBeGreaterThan(4);
    for (const c of idle.log) if (c.fill === PLANK || c.fill === HOOK) expect(c.alpha ?? 1).toBe(1);
    expect(idle.wood.filter((c) => c.fn === 'arc' && c.fill === HOOK)).toHaveLength(idle.bk.slots);
  });

  it('hangs folded slips as opaque tabs in the quarter colour, and gives each waiting slip a quarter band', () => {
    const g = yearGame();
    for (const b of g.s.b) b.calm = 0;
    // no Baugespann, whose cream string would count as a tick
    g.s.yr!.stake = null;
    const { bk, log } = boardAt(g, 1.27), qc = quarterStyle(bk.q).color;
    expect([bk.pins, bk.claims, bk.slots]).toEqual([6, 2, 4]);
    // two folded tabs: filled shapes in the quarter colour, never see-through, each with a cream tick
    const tabs = log.filter((c) => c.fn === 'fill' && c.fill === qc);
    expect(tabs.length).toBeGreaterThanOrEqual(2);
    for (const c of tabs) expect(c.alpha ?? 1).toBe(1);
    expect(log.filter((c) => c.fn === 'stroke' && c.stroke === CREAM && c.width !== 0.8)).toHaveLength(2);
    // two waiting slips: cream paper with a band in the quarter colour, a third of the slip and more
    const bands = log.filter((c) => c.fn === 'fillRect' && c.fill === qc);
    expect(bands).toHaveLength(2);
    for (const c of bands) expect(c.args[3] as number).toBeGreaterThan(0.3 * 0.27 * T - 0.4);
  });

  it('shows a Ruhetag as a shutter down over the board, at every zoom', () => {
    const g = yearGame(), bk = g.s.b.find((b) => b.q >= 0 && b.slots > 0)!;
    expect(bk.calm).toBeGreaterThan(g.s.time);
    const near = boardAt(g, 1.27);
    expect(near.wood.some((c) => c.fill === SHUTTER)).toBe(true);
    // no slips and no hooks show through the shutter
    expect(near.wood.filter((c) => c.fn === 'arc' && c.fill === HOOK).length).toBeLessThan(bk.slots);
    // far out the sign turns shutter brown with a moon, and stays so while slips are over: Geduld rests too
    const rest = boardAt(g, 0.5);
    expect(rest.log.some((c) => c.fn === 'arc' && c.fill === SHUTTER)).toBe(true);
    expect(rest.log.some((c) => c.fill === SWISS_RED)).toBe(false);
    expect(rest.texts).toEqual([]);
    bk.pins = 2;
    expect(boardAt(g, 0.5).log.some((c) => c.fn === 'arc' && c.fill === SHUTTER)).toBe(true);
    bk.calm = 0;
    expect(boardAt(g, 1.27).wood.some((c) => c.fill === SHUTTER)).toBe(false);
  });

  it('fades the land into the fog inside the edge of the world where the bounds reach it', () => {
    const feathers = (top: number) => {
      const g = yearGame(), S = g.s;
      S.yr!.bounds = [0, top, 10, S.rows - 1];
      const { r, log } = renderer(g);
      r.frame(1, 0.016);
      // a quarter tile wide band along each edge of the world inside the bounds
      return log.filter((c) => c.fn === 'fillRect' && typeof c.fill === 'object' && (c.args[2] === T / 4 || c.args[3] === T / 4)).map((c) => c.args.map(Number));
    };
    const g = yearGame(), H = g.s.rows * T;
    const at = feathers(0);
    expect(at.some((a) => a[0] === 0 && a[2] === T / 4)).toBe(true);
    expect(at.some((a) => a[1] === 0 && a[3] === T / 4)).toBe(true);
    expect(at.some((a) => a[1] === H - T / 4 && a[3] === T / 4)).toBe(true);
    // a side inside the world fades over the land beyond it, as before
    expect(feathers(2).some((a) => a[1] === 0 && a[3] === T / 4)).toBe(false);
  });

  it('keeps the seasonal specks over the land of the Dorfjahr, not in the Nebelmeer', () => {
    const g = yearGame(), S = g.s, { r, log } = renderer(g);
    // autumn leaves everywhere, most of them in the fog
    g.s.time += 6 * DAY;
    expect(g.season()).toBe(2);
    const [x0, y0, x1, y1] = S.yr!.bounds;
    r.frame(1, 0.016);
    log.length = 0;
    r.frame(1.016, 0.016);
    const leaves = log.filter((c) => c.fn === 'ellipse' && ['#e68a2e', '#d4552f', '#c99a3a'].includes(String(c.fill))).map((c) => c.args as number[]);
    expect(leaves.length).toBeGreaterThan(0);
    for (const [x, y] of leaves) {
      expect(x).toBeGreaterThanOrEqual(x0 * T);
      expect(x).toBeLessThanOrEqual((x1 + 1) * T);
      expect(y).toBeGreaterThanOrEqual(y0 * T);
      expect(y).toBeLessThanOrEqual((y1 + 1) * T);
    }
  });

  it('keeps the Nebelmeer dark in the dark colour scheme, so it does not glare around the dark panels', () => {
    const fills = (dark: boolean, winter: boolean) => {
      const g = yearGame();
      if (winter) g.s.time += 9 * DAY;
      const { r, log } = renderer(g);
      r.opts.dark = dark;
      r.frame(1, 0.016);
      const veil = log.filter((c) => c.fn === 'fillRect' && (c.fill === DARK_VEIL || c.fill === DARK_VEIL_WINTER));
      return { first: log.find((c) => c.fn === 'fillRect')?.fill, season: g.season(), veil: veil.map((c) => c.fill), at: veil[0]?.args, b: g.s.yr!.bounds };
    };
    const light = fills(false, false);
    expect(light.first).toBe(FOG);
    // the land keeps its daylight in the light scheme, and is veiled a little in the dark one
    expect(light.veil).toEqual([]);
    const d = fills(true, false);
    expect(d.first).toBe(FOG_DARK);
    expect(d.veil).toEqual([DARK_VEIL]);
    // over the whole land inside the bounds
    const [x, y, w0, h0] = d.at as number[];
    expect(x).toBeLessThanOrEqual(d.b[0] * T);
    expect(y).toBeLessThanOrEqual(d.b[1] * T);
    expect(x + w0).toBeGreaterThanOrEqual((d.b[2] + 1) * T);
    expect(y + h0).toBeGreaterThanOrEqual((d.b[3] + 1) * T);
    const w = fills(true, true);
    expect(w.season).toBe(3);
    expect(w.first).toBe(FOG_DARK_WINTER);
    expect(w.veil).toEqual([DARK_VEIL_WINTER]);
    expect(fogColor(3, false)).toBe(FOG_WINTER);
  });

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

describe('year mode drawing helpers', () => {
  it('gives each quarter its colour and emblem', () => {
    QUARTER_COLORS.forEach((c, k) => expect(quarterStyle(k)).toEqual({ color: c, shape: QUARTER_SHAPES[k] }));
  });

  it('lays out the slip board: hooks, slips (claimed ones folded) and how many are over', () => {
    const L = slipLayout({ slots: 4, pins: 6, claims: 2 });
    expect(L.hooks).toHaveLength(4);
    expect(L.slips.map((s) => s.folded)).toEqual([true, true, false, false]);
    expect(L.slips.map(({ x, y }) => ({ x, y }))).toEqual(L.hooks);
    expect(L.over).toBe(2);
    // four slips nobody is on the way to, two of them over the hooks: those wear out Geduld faster
    expect([L.open, L.alarm]).toEqual([4, 2]);
    // a traveller on the way to every slip: two over the hooks, but no alarm
    const served = slipLayout({ slots: 4, pins: 6, claims: 6 });
    expect([served.over, served.open, served.alarm]).toEqual([2, 0, 0]);
    expect(slipLayout({ slots: 4, pins: 8, claims: 8 }).alarm).toBe(0);
    expect(slipLayout({ slots: 4, pins: 5, claims: 6 }).open).toBe(0);
    expect(slipLayout({ slots: 4, pins: 7, claims: 5 }).alarm).toBe(2);
    // one row of full-length slips: a board 0.9 T wide, centred on the building
    expect(new Set(L.hooks.map((h) => h.y)).size).toBe(1);
    expect(L.h).toBeCloseTo(0.27 * T);
    expect(L.plank.w).toBeCloseTo(0.9 * T);
    expect(L.plank.x + L.plank.w / 2).toBeCloseTo(T / 2);
    // more claims than pins fold every slip; nothing is over below the slots
    const few = slipLayout({ slots: 4, pins: 1, claims: 3 });
    expect(few.slips).toEqual([{ ...few.hooks[0], folded: true }]);
    expect(few.over).toBe(0);
  });

  it('keeps the whole board on the front of its own building, clear of the tiles around', () => {
    for (const slots of [2, 4, 6, 8]) {
      const L = slipLayout({ slots, pins: slots + 4, claims: 1 }), p = L.plank;
      const inTile = (x: number, y: number) => x >= 0 && x <= T && y >= 0 && y <= T;
      expect(inTile(p.x, p.y) && inTile(p.x + p.w, p.y + p.h), `plank, ${slots} slots`).toBe(true);
      // under the awning and the sign: the board takes the lower half of the building
      expect(p.y).toBeGreaterThan(0.4 * T);
      const inPlank = (x: number, y: number) => x >= p.x && x <= p.x + p.w && y >= p.y && y <= p.y + p.h;
      expect(inPlank(L.bar.x, L.bar.y) && inPlank(L.bar.x + L.bar.w, L.bar.y + L.bar.h), 'bar').toBe(true);
      for (const s of L.slips) {
        expect(inPlank(s.x - 0.095 * T, s.y) && inPlank(s.x + 0.095 * T, s.y + L.h), `slip, ${slots} slots`).toBe(true);
        // slips hang clear of the Geduld bar
        expect(s.y + L.h).toBeLessThan(L.bar.y);
      }
      // the seal and the red tag of the overflow stay on the tile too
      expect(inTile(L.seal.x - L.seal.r, L.seal.y - L.seal.r) && inTile(L.seal.x + L.seal.r, L.seal.y + L.seal.r)).toBe(true);
      expect(L.seal.x - L.seal.r).toBeGreaterThan(L.bar.x + L.bar.w);
      expect(inTile(L.tag.x - 5, L.tag.y - 4) && inTile(L.tag.x + 5, L.tag.y + 4)).toBe(true);
    }
    // more than four slots: two rows of short slips, so none hides another
    const six = slipLayout({ slots: 6, pins: 6, claims: 0 });
    expect(new Set(six.hooks.map((h) => h.y)).size).toBe(2);
    expect(six.h).toBeLessThan(0.27 * T / 2);
    const row = six.hooks.filter((h) => h.y === six.hooks[0].y).map((h) => h.x);
    for (let k = 1; k < row.length; k++) expect(row[k] - row[k - 1]).toBeGreaterThan(0.19 * T);
    expect(six.hooks[3].y).toBeGreaterThanOrEqual(six.hooks[0].y + six.h);
  });

  it('fills the Geduld bar in the quarter colour, turning Swiss red from 60 %', () => {
    const qc = QUARTER_COLORS[1];
    expect(barFill(0.3, qc)).toEqual({ w: 0.9 * T * 0.3, color: qc });
    expect(barFill(0.5, qc, 20)).toEqual({ w: 10, color: qc });
    expect(barFill(0.6, qc).color).toBe(qc);
    expect(barFill(0.8, qc).color).toBe(mix(qc, SWISS_RED, (0.8 - 0.6) / 0.4));
    expect(barFill(1, qc)).toEqual({ w: 0.9 * T, color: SWISS_RED });
  });

  it('puts exactly the tiles outside the bounds under the fog', () => {
    const g = createGame({ seed: 7, mapType: 'lake', size: 'S', portrait: false, mode: 'year' }), S = g.s;
    S.yr!.bounds = [3, 2, 12, 9];
    const fog = fogTiles(S);
    for (let y = 0; y < S.rows; y++) for (let x = 0; x < S.cols; x++) {
      expect(fog[y * S.cols + x], `${x},${y}`).toBe(x < 3 || x > 12 || y < 2 || y > 9 ? 1 : 0);
    }
    const cozy = createGame({ seed: 7, mapType: 'lake', size: 'S', portrait: false });
    expect(fogTiles(cozy.s).every((v) => v === 0)).toBe(true);
  });

  it('lets the fog drift slowly, and not at all with reduced motion', () => {
    expect(fogDrift(3.7, true)).toBe(0);
    expect(fogDrift(3.7, false)).toBeCloseTo(7.4);
    expect(fogDrift(70, false)).toBeCloseTo(140 - 4 * T);
  });

  it('sets a Marchstein on every 3rd tile along the edge', () => {
    const st = marchStones([2, 1, 9, 6]);
    expect(st).toHaveLength(8);
    for (let k = 1; k < st.length; k++) expect(Math.abs(st[k].x - st[k - 1].x) + Math.abs(st[k].y - st[k - 1].y)).toBe(3);
    for (const m of st) expect(m.x === 2 || m.x === 9 || m.y === 1 || m.y === 6).toBe(true);
    // never on a street, the rails or a lake: neither on the edge tile nor just across the bounds
    const road = new Set(['2,1', '9,4', '9,0', '10,3']);
    const plain = marchStones([2, 1, 9, 6], (x, y) => !road.has(`${x},${y}`));
    expect(plain.map((m) => `${m.x},${m.y}`)).toEqual(st.filter((m) => !['2,1', '9,4', '9,3'].includes(`${m.x},${m.y}`)).map((m) => `${m.x},${m.y}`));
    expect(plain.length).toBeLessThan(st.length);
  });

  it('stands the Baugespann poles on their tile', () => {
    const poles = stakePoles(3, 4);
    expect(poles).toHaveLength(4);
    for (const p of poles) {
      expect(p.h).toBe(14);
      expect(p.x).toBeGreaterThan(3 * T);
      expect(p.x).toBeLessThan(4 * T);
      expect(p.y - p.h).toBeGreaterThanOrEqual(4 * T);
      expect(p.y).toBeLessThan(5 * T);
    }
  });

  it('paints year roads in the darker asphalt and homes with a cream gable; the classic game keeps its look', () => {
    const fills = (mode: 'cozy' | 'year') => {
      const g = createGame({ seed: 3, mapType: 'river', size: 'S', portrait: false, mode }), log: Call[] = [];
      const cam = new Camera();
      cam.setViewport(1000, 600);
      cam.setWorld(g.s.cols * T, g.s.rows * T);
      const layer = new StaticLayer(g, () => fakeCanvas(log));
      while (layer.draw(fakeCtx(), cam, 1));
      return new Set(log.map((c) => c.fill));
    };
    const cozy = fills('cozy'), year = fills('year');
    expect(cozy.has(ASPHALT)).toBe(true);
    expect(cozy.has(ASPHALT_YEAR)).toBe(false);
    expect(year.has(ASPHALT_YEAR)).toBe(true);
    expect(year.has(ASPHALT)).toBe(false);
    expect(year.has(CREAM)).toBe(true);
    expect(cozy.has(CREAM)).toBe(false);
  });
});
