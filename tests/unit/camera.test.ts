import { describe, expect, it } from 'vitest';
import { Camera, fitScale, panelInsets, type Box } from '../../src/render/camera';

const box = (x0: number, y0: number, x1: number, y1: number): Box => ({ x0, y0, x1, y1 });
const overlaps = (a: Box, b: Box) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

/** World size of a small portrait map (15×24 tiles) and its landscape twin. */
const PORTRAIT: [number, number] = [15 * 32, 24 * 32];
const LANDSCAPE: [number, number] = [24 * 32, 15 * 32];

function cam(W: number, H: number, world: [number, number], need: Box[] = [], nice: Box[] = []): Camera {
  const c = new Camera();
  c.setViewport(W, H, { need, nice });
  c.setWorld(...world);
  return c;
}

/** Screen rectangle of the tile row 0 strip (where portrait maps keep the town entrance). */
const topRow = (c: Camera, world: [number, number]): Box => {
  const [x0, y0] = c.toScreen(0, 0), [x1, y1] = c.toScreen(world[0], 32);
  return box(x0, y0, x1, y1);
};

describe('camera fit around panels', () => {
  it('keeps the top row free of the goals summary on a portrait phone', () => {
    const goals = box(12, 12, 284, 58);
    const before = cam(390, 498, PORTRAIT);
    expect(overlaps(topRow(before, PORTRAIT), goals)).toBe(true);
    const c = cam(390, 498, PORTRAIT, [goals]);
    expect(overlaps(topRow(c, PORTRAIT), goals)).toBe(false);
    expect(c.inset.t).toBeGreaterThanOrEqual(58);
    // the whole map is still on screen
    const [, y1] = c.toScreen(0, PORTRAIT[1]);
    expect(y1).toBeLessThanOrEqual(498);
    expect(c.fitS).toBeGreaterThan(before.fitS * 0.8);
  });

  it('moves the map beside the goals and the tutorial on a landscape phone', () => {
    const goals = box(8, 8, 280, 54), tut = box(12, 107, 392, 232);
    const c = cam(750, 240, LANDSCAPE, [goals], [tut]);
    expect(c.inset.l).toBeGreaterThanOrEqual(392);
    const [x0] = c.toScreen(0, 0), [x1] = c.toScreen(LANDSCAPE[0], 0);
    expect(x0).toBeGreaterThanOrEqual(392);
    expect(x1).toBeLessThanOrEqual(750);
  });

  it('lets the tutorial overlap when keeping it free would shrink the map a lot', () => {
    const goals = box(12, 12, 284, 58), tut = box(12, 336, 378, 486);
    const { fit, reach } = panelInsets(390, 498, ...PORTRAIT, { need: [goals], nice: [tut] });
    expect(fit.b).toBe(0);
    // but a zoomed-in map may still scroll its bottom edge above the tutorial
    expect(reach.b).toBeGreaterThanOrEqual(498 - 336);
    const with0 = fitScale(390, 498, ...PORTRAIT, fit);
    expect(with0).toBeCloseTo(fitScale(390, 498, ...PORTRAIT, panelInsets(390, 498, ...PORTRAIT, { need: [goals], nice: [] }).fit), 6);
  });

  const worlds: [string, [number, number]][] = [['small', LANDSCAPE], ['large', [40 * 32, 25 * 32]]];
  for (const [name, world] of worlds) {
    it(`keeps the town entrance out from under the tutorial on a short landscape phone (${name} map)`, () => {
      // 568×320 phone: the tutorial covers most of the left half, the entrance sits on the left edge
      const goals = box(9, 9, 279, 53), tut = box(12, 85, 392, 210);
      const gate = box(0, 11 * 32, 32, 12 * 32), start = box(10 * 32, 10 * 32, 13 * 32, 13 * 32);
      const cheap = panelInsets(568, 218, ...world, { need: [goals], nice: [tut] }).fit;
      const c = new Camera();
      c.setViewport(568, 218, { need: [goals], nice: [tut], focus: [gate, start] });
      c.setWorld(...world);
      const at = (b: Box) => { const [x0, y0] = c.toScreen(b.x0, b.y0), [x1, y1] = c.toScreen(b.x1, b.y1); return box(x0, y0, x1, y1); };
      for (const f of [gate, start]) expect(overlaps(at(f), tut)).toBe(false);
      // the whole map stays on screen and clear of the goals, at no less than half the size
      const map = at(box(0, 0, ...world));
      expect(overlaps(map, goals)).toBe(false);
      expect(map.x0).toBeGreaterThanOrEqual(0);
      expect(map.y0).toBeGreaterThanOrEqual(0);
      expect(map.x1).toBeLessThanOrEqual(568);
      expect(map.y1).toBeLessThanOrEqual(218);
      expect(c.fitS).toBeGreaterThanOrEqual(fitScale(568, 218, ...world, cheap) * 0.5);
      expect(c.fitS).toBeLessThan(fitScale(568, 218, ...world, cheap));
    });
  }

  it('only pays for a focus spot that a panel would really hide', () => {
    const goals = box(8, 8, 280, 52), tut = box(12, 86, 392, 212);
    // spots on the right, away from the tutorial: the cheap fit stays
    const right = box(20 * 32, 2 * 32, 21 * 32, 3 * 32);
    const free = panelInsets(568, 220, ...LANDSCAPE, { need: [goals], nice: [tut], focus: [right] }).fit;
    expect(free).toEqual(panelInsets(568, 220, ...LANDSCAPE, { need: [goals], nice: [tut] }).fit);
    // a panel so big that keeping the spot free would more than halve the map is left alone
    const huge = box(0, 60, 540, 220), gate = box(0, 7 * 32, 32, 8 * 32);
    const fit = panelInsets(568, 220, ...LANDSCAPE, { need: [goals], nice: [huge], focus: [gate] }).fit;
    expect(fit).toEqual(panelInsets(568, 220, ...LANDSCAPE, { need: [goals], nice: [] }).fit);
  });

  it('lets the panels allow a larger shrink for the spots a coach card talks about', () => {
    // a small portrait phone: header, dock and a tall coach card over the lower half
    const head = box(0, 0, 360, 100), dock = box(0, 580, 360, 640), card = box(8, 330, 352, 565), home = box(7 * 32, 20 * 32, 8 * 32, 21 * 32);
    const p = { need: [head, dock], nice: [card], focus: [home] };
    const big = fitScale(360, 640, ...PORTRAIT, panelInsets(360, 640, ...PORTRAIT, { need: [head, dock], nice: [] }).fit);
    // by default the map would have to shrink by more than half: it stays big, and the card hides the spot
    expect(fitScale(360, 640, ...PORTRAIT, panelInsets(360, 640, ...PORTRAIT, p).fit)).toBeCloseTo(big, 6);
    const c = new Camera();
    c.setViewport(360, 640, { ...p, focusCost: 0.6 });
    c.setWorld(...PORTRAIT);
    expect(c.fitS).toBeLessThan(big * 0.5);
    expect(c.fitS).toBeGreaterThanOrEqual(big * 0.4);
    expect(c.toScreen(0, home.y1)[1]).toBeLessThanOrEqual(card.y0);
  });

  it('lets the map move up under the header for the coach before it shrinks, and only for the card as it shows', () => {
    // a small portrait phone: header, dock, and a coach card that is measured as tall as its tallest step
    const head = box(0, 0, 360, 100), dock = box(0, 580, 360, 640), tall = box(8, 330, 352, 565), card = box(8, 380, 352, 565);
    const home = box(7 * 32, 20 * 32, 8 * 32, 21 * 32);
    const big = fitScale(360, 640, ...PORTRAIT, panelInsets(360, 640, ...PORTRAIT, { need: [head, dock], nice: [] }).fit);
    const c = new Camera();
    c.setViewport(360, 640, { need: [head, dock], nice: [tall], shown: [card], focus: [home], focusCost: 0.6, lift: true });
    c.setWorld(...PORTRAIT);
    // the home ends above the card, and the map is still nine tenths of its size: it moved up, under the header
    expect(c.toScreen(0, home.y1)[1]).toBeLessThanOrEqual(card.y0);
    expect(c.toScreen(0, home.y0)[1]).toBeGreaterThanOrEqual(head.y1);
    expect(c.fitS).toBeGreaterThan(big * 0.9);
    const [, top] = c.toScreen(0, 0);
    expect(top).toBeLessThan(head.y1);
    expect(top).toBeGreaterThanOrEqual(0);
    // its bottom stays clear of the dock
    expect(c.toScreen(0, PORTRAIT[1])[1]).toBeLessThanOrEqual(dock.y0);
    // a home that the card as shown leaves free costs nothing, even if the tallest step would cover it
    const free = box(7 * 32, 14 * 32, 8 * 32, 15 * 32);
    const fit = panelInsets(360, 640, ...PORTRAIT, { need: [head, dock], nice: [tall], shown: [card], focus: [free], focusCost: 0.6, lift: true }).fit;
    expect(fitScale(360, 640, ...PORTRAIT, fit)).toBeCloseTo(big, 6);
    // without `lift` the same spot is kept free by shrinking the map instead
    const plain = new Camera();
    plain.setViewport(360, 640, { need: [head, dock], nice: [tall], shown: [card], focus: [home], focusCost: 0.6 });
    plain.setWorld(...PORTRAIT);
    expect(plain.fitS).toBeLessThan(c.fitS);
  });

  it('does not push the map aside for a gain nobody can see, nor under the zoom buttons', () => {
    // a 1280×800 desktop with the Werkhof tag on the dock: avoiding the tag on its own by a left strip
    // gives a map 0.04 % bigger than avoiding it with the dock at the bottom; the centred fit wins
    const gsum = box(9, 63, 157, 107), brand = box(8, 8, 243, 54), stats = box(251, 8, 718, 54), ctrl = box(1050, 8, 1272, 54);
    const tools = box(261, 712, 1019, 790), tag = box(275, 686, 386, 712), zoom = box(1228, 535, 1272, 680);
    const world: [number, number] = [928, 640];
    const { fit } = panelInsets(1280, 800, ...world, { need: [gsum, brand, stats, ctrl, tools, tag], nice: [] });
    expect(fit.l).toBeLessThanOrEqual(161);
    expect(fit.b).toBeGreaterThanOrEqual(800 - 686);
    // with the zoom buttons as a panel, the map stays left of them, at the same size
    const c = new Camera();
    c.setViewport(1280, 800, { need: [gsum, brand, stats, ctrl, tools, tag, zoom], nice: [] });
    c.setWorld(...world);
    expect(c.toScreen(world[0], 0)[0]).toBeLessThanOrEqual(zoom.x0);
    expect(c.fitS).toBeCloseTo(fitScale(1280, 800, ...world, fit), 6);
  });

  it('tells whether a new viewport changed anything, and settles a glide to a new fit at once', () => {
    const c = cam(800, 600, LANDSCAPE, [box(0, 0, 200, 40)]);
    expect(c.setViewport(800, 600, { need: [box(0, 0, 200, 40)], nice: [] })).toBe(false);
    expect(c.setViewport(800, 600, { need: [box(0, 0, 200, 80)], nice: [] }, true)).toBe(true);
    expect(c.gliding()).toBe(true);
    c.settle();
    expect(c.gliding()).toBe(false);
    const s = c.s;
    c.fit();
    expect(c.s).toBe(s);
  });

  it('docks beside the open goals panel on a desktop', () => {
    const { fit } = panelInsets(1280, 658, ...LANDSCAPE, { need: [box(12, 12, 284, 247)], nice: [] });
    expect(fit).toEqual({ l: 288, t: 0, r: 0, b: 0 });
  });

  it('ignores panels that are not shown', () => {
    const { fit, reach } = panelInsets(390, 498, ...PORTRAIT, { need: [box(0, 0, 0, 0)], nice: [] });
    expect(fit).toEqual({ l: 0, t: 0, r: 0, b: 0 });
    expect(reach).toEqual(fit);
  });

  it('lets a zoomed-in map scroll its top row out from under the goals summary', () => {
    const goals = box(12, 12, 284, 58), c = cam(390, 498, PORTRAIT, [goals]);
    c.zoomAt(195, 250, 3);
    c.pan(0, 5000);
    expect(c.oy).toBeGreaterThan(58);
    expect(overlaps(topRow(c, PORTRAIT), goals)).toBe(false);
  });

  it('glides to a new fit when only the panels change, and stops when the player moves', () => {
    const c = cam(750, 240, LANDSCAPE, [box(8, 8, 280, 54)]);
    const s0 = c.s, ox0 = c.ox;
    c.setViewport(750, 240, { need: [box(8, 8, 280, 54)], nice: [box(12, 107, 392, 232)] }, true);
    expect(c.s).toBe(s0);
    expect(c.zoomed()).toBe(false);
    c.step(0.1);
    expect(c.ox).toBeGreaterThan(ox0);
    c.step(1);
    const end = { s: c.s, ox: c.ox, oy: c.oy };
    c.fit();
    expect(end).toEqual({ s: c.s, ox: c.ox, oy: c.oy });
    // a pan during a glide wins
    c.setViewport(750, 240, { need: [box(8, 8, 280, 54)], nice: [] }, true);
    c.pan(-30, 0);
    const ox = c.ox;
    c.step(0.5);
    expect(c.ox).toBe(ox);
  });

  it('ignores a repeated viewport with the same size and panels', () => {
    const p = { need: [box(12, 12, 284, 58)], nice: [] };
    const c = cam(390, 498, PORTRAIT, p.need);
    c.zoomAt(195, 250, 1.02);
    c.pan(0, -4);
    const before = { s: c.s, ox: c.ox, oy: c.oy };
    c.setViewport(390, 498, { need: [box(12, 12, 284, 58)], nice: [] });
    expect({ s: c.s, ox: c.ox, oy: c.oy }).toEqual(before);
  });
});

describe('camera bounds (year mode)', () => {
  const W = 1000, H = 600, WORLD: [number, number] = [32 * 32, 20 * 32];
  /** A 14×9 tile area inside the world, and a bigger one around it. */
  const AREA = box(5 * 32, 4 * 32, 19 * 32, 13 * 32), BIGGER = box(3 * 32, 2 * 32, 23 * 32, 16 * 32);
  const pose = (c: Camera) => ({ s: c.s, ox: c.ox, oy: c.oy, fitS: c.fitS });

  it('without bounds behaves exactly as before', () => {
    const plain = cam(W, H, WORLD), c = cam(W, H, WORLD);
    c.setBounds(null, false);
    expect(pose(c)).toEqual(pose(plain));
    c.setBounds(AREA, false);
    expect(pose(c)).not.toEqual(pose(plain));
    c.setBounds(null, false);
    expect(pose(c)).toEqual(pose(plain));
  });

  it('fits the bounds, centred in the space the panels leave free', () => {
    const goals = box(12, 12, 284, 247), whole = cam(W, H, WORLD, [goals]), c = cam(W, H, WORLD, [goals]);
    c.setBounds(AREA, false);
    expect(c.inset.l).toBeGreaterThan(284);
    expect(c.fitS).toBeGreaterThan(whole.fitS);
    const [x0, y0] = c.toScreen(AREA.x0, AREA.y0), [x1, y1] = c.toScreen(AREA.x1, AREA.y1);
    const l = c.inset.l, r = W - c.inset.r, t = c.inset.t, b = H - c.inset.b;
    expect((x0 + x1) / 2).toBeCloseTo((l + r) / 2, 6);
    expect((y0 + y1) / 2).toBeCloseTo((t + b) / 2, 6);
    expect(x0).toBeGreaterThanOrEqual(l);
    expect(x1).toBeLessThanOrEqual(r);
    expect(y0).toBeGreaterThanOrEqual(t);
    expect(y1).toBeLessThanOrEqual(b);
  });

  it('keeps a zoomed-in view within the bounds and a margin', () => {
    const c = cam(W, H, WORLD);
    c.setBounds(AREA, false);
    c.zoomAt(W / 2, H / 2, 3);
    c.pan(5000, 5000);
    const [x0, y0] = c.toScreen(AREA.x0, AREA.y0);
    expect(x0).toBeCloseTo(60, 6);
    expect(y0).toBeCloseTo(60, 6);
    c.pan(-20000, -20000);
    const [x1, y1] = c.toScreen(AREA.x1, AREA.y1);
    expect(x1).toBeCloseTo(W - 60, 6);
    expect(y1).toBeCloseTo(H - 60, 6);
  });

  it('applies new bounds at once without smooth', () => {
    const c = cam(W, H, WORLD);
    c.setBounds(AREA, false);
    expect(c.gliding()).toBe(false);
    const end = pose(c);
    c.step(0.1);
    expect(pose(c)).toEqual(end);
    c.fit();
    expect(pose(c)).toEqual(end);
  });

  it('glides to new bounds and stops when the player moves', () => {
    const c = cam(W, H, WORLD);
    c.setBounds(AREA, false);
    const s0 = c.s;
    c.setBounds(BIGGER, true);
    expect(c.gliding()).toBe(true);
    expect(c.s).toBe(s0);
    c.step(0.1);
    expect(c.s).toBeLessThan(s0);
    c.step(1);
    expect(c.gliding()).toBe(false);
    const end = pose(c);
    c.fit();
    for (const [k, v] of Object.entries(pose(c))) expect(v, k).toBeCloseTo(end[k as keyof typeof end], 9);
    // a pan during a glide wins
    c.setBounds(null, true);
    c.pan(-30, 0);
    const ox = c.ox;
    c.step(0.5);
    expect(c.ox).toBe(ox);
    expect(c.gliding()).toBe(false);
  });

  it('only clamps a zoomed-in view when the bounds grow', () => {
    const c = cam(W, H, WORLD);
    c.setBounds(AREA, false);
    c.zoomAt(W / 2, H / 2, 2);
    const before = pose(c);
    c.setBounds(BIGGER, true);
    expect(c.gliding()).toBe(false);
    expect({ s: c.s, ox: c.ox, oy: c.oy }).toEqual({ s: before.s, ox: before.ox, oy: before.oy });
    expect(c.fitS).toBeLessThan(before.fitS);
  });
});
