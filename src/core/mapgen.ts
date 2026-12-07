import { MAP_SIZES, TER, type MapSize, type MapType } from './constants';
import { rng } from './rng';

export interface GeneratedMap {
  cols: number;
  rows: number;
  ter: Uint8Array;
  start: [number, number];
  /** Town entrance on the map border: x, y and the inward direction. */
  gate: [number, number, number] | null;
  /** The regional railway: track tiles, their connections (portals also point off the map) and the two portals. */
  rail: Uint8Array;
  rconn: Uint8Array;
  portals: number[];
}

/**
 * The regional railway: a straight line from border to border a few rows away from the village
 * centre, on the row that needs the fewest bridges and tunnels. It never touches the town entrance.
 */
function railway(ter: Uint8Array, W: number, H: number, sy: number, gate: [number, number, number] | null, r: () => number) {
  const rail = new Uint8Array(W * H), rconn = new Uint8Array(W * H);
  let best = -1, bc = Infinity;
  for (let y = 2; y <= H - 3; y++) {
    const dy = Math.abs(y - sy);
    if (dy < 3 || dy > 6) continue;
    if (gate && (gate[1] === y || gate[1] + [-1, 0, 1, 0][gate[2]] === y)) continue;
    let c = dy * 0.6 + r() * 2;
    if (gate && Math.abs(gate[1] - y) === 1) c += 6;
    for (let x = 0; x < W; x++) {
      const t = ter[y * W + x];
      c += t === TER.WATER ? 3 : t === TER.ROCK ? 2.5 : t === TER.TREE ? 0.3 : 0;
    }
    if (c < bc) { bc = c; best = y; }
  }
  if (best < 0) return { rail, rconn, portals: [] as number[] };
  for (let x = 0; x < W; x++) {
    const i = best * W + x;
    rail[i] = 1;
    rconn[i] = 2 | 8;
    if (ter[i] === TER.TREE) ter[i] = TER.GRASS;
  }
  return { rail, rconn, portals: [best * W, best * W + W - 1] };
}

function makeNoise(r: () => number, W: number, H: number, cell: number) {
  const gw = Math.ceil(W / cell) + 2, gh = Math.ceil(H / cell) + 2, nz: number[] = [];
  for (let k = 0; k < gw * gh; k++) nz.push(r());
  const sm = (t: number) => t * t * (3 - 2 * t);
  return (x: number, y: number): number => {
    const fx = Math.max(0, x) / cell, fy = Math.max(0, y) / cell, ix = fx | 0, iy = fy | 0;
    const u = sm(fx - ix), v = sm(fy - iy);
    const a = nz[iy * gw + ix], b = nz[iy * gw + ix + 1], c = nz[(iy + 1) * gw + ix], d = nz[(iy + 1) * gw + ix + 1];
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
}

/** Direction mapping when a map is transposed (x and y swapped). */
const TRANSPOSE_DIR = [3, 2, 1, 0];

export function generateMap(seed: number, type: MapType, size: MapSize, portrait: boolean): GeneratedMap {
  const r = rng(seed);
  const [W, H] = MAP_SIZES[size];
  const ter = new Uint8Array(W * H);
  const inb = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H;
  const set = (x: number, y: number, v: number) => { if (inb(x, y)) ter[y * W + x] = v; };
  const noise = makeNoise(r, W, H, 4);
  const sW = W / 24, sH = H / 15;
  const peak = (px: number, py: number, rad: number) => {
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (Math.hypot(x - px, y - py) < rad && ter[y * W + x] === TER.GRASS) ter[y * W + x] = TER.ROCK;
    }
  };
  let sx: number, sy: number;

  if (type === 'river') {
    const lo = Math.round(W * 0.54), hi = Math.round(W * 0.68);
    let rx = Math.round(W * 0.58) + Math.floor(r() * 2);
    const riv: number[] = [];
    for (let y = 0; y < H; y++) {
      if (y > 0 && r() < 0.4) rx += r() < 0.5 ? -1 : 1;
      rx = Math.max(lo, Math.min(hi, rx));
      riv[y] = rx;
      set(rx, y, TER.WATER);
      if (r() < 0.35) set(rx + 1, y, TER.WATER);
    }
    const top = r() < 0.5;
    const ly = top ? 3 + Math.floor(r() * 2) : H - 4 - Math.floor(r() * 2);
    const lx = W - 4 + Math.floor(r() * 2), ra = 2.5 * Math.max(1, sW * 0.9), rb = 2 * Math.max(1, sH * 0.9);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (((x - lx) / ra) ** 2 + ((y - ly) / rb) ** 2 < 1) set(x, y, TER.WATER);
    }
    for (let x = riv[ly]; x <= lx; x++) set(x, ly, TER.WATER);
    const n = Math.round(6 * sW);
    for (let k = 0; k < n; k++) {
      const side = k % 3;
      const px = side === 2 ? (r() < 0.5 ? 0 : W - 1) : Math.floor(r() * W);
      const py = side === 0 ? 0 : side === 1 ? H - 1 : Math.floor(r() * H);
      peak(px, py, 1.1 + r() * 1.2);
    }
    sx = Math.round(W * 0.3) + Math.floor(r() * 3) - 1;
    sy = Math.floor(H / 2) + Math.floor(r() * 3) - 1;
  } else if (type === 'lake') {
    const cx = W * (0.7 + r() * 0.06), cy = H * 0.95, ra = W * 0.36, rb = H * 0.5;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const d = ((x - cx) / ra) ** 2 + ((y - cy) / rb) ** 2 + (noise(x, y) - 0.5) * 0.45;
      if (d < 1) set(x, y, TER.WATER);
    }
    let bx = Math.round(W * 0.56);
    for (let y = 0; y < H; y++) {
      if (ter[y * W + bx] === TER.WATER) break;
      set(bx, y, TER.WATER);
      if (y > 0 && r() < 0.35) bx += r() < 0.5 ? -1 : 1;
    }
    // a small island in the lake
    const ix = Math.round(cx + ra * 0.15), iy = Math.round(H - 3);
    for (let y = iy - 1; y <= iy; y++) for (let x = ix - 1; x <= ix + 1; x++) if (inb(x, y) && r() < 0.85) set(x, y, TER.TREE);
    const n = Math.round(5 * sW);
    for (let k = 0; k < n; k++) peak(Math.floor(r() * W * 0.5), 0, 1.1 + r() * 1.3);
    peak(0, H - 1, 1.5 + r());
    sx = Math.round(W * 0.28) + Math.floor(r() * 3) - 1;
    sy = Math.round(H * 0.4);
  } else {
    for (let x = 0; x < W; x++) {
      const th = 1 + Math.round(noise(x, 0) * 2.4 * Math.max(1, sH * 0.9));
      const bh = 1 + Math.round(noise(x, H - 1) * 2.2 * Math.max(1, sH * 0.9));
      for (let y = 0; y < th; y++) set(x, y, TER.ROCK);
      for (let y = H - bh; y < H; y++) set(x, y, TER.ROCK);
    }
    let ry = Math.round(H * 0.64);
    const lo = Math.round(H * 0.55), hi = Math.round(H * 0.72);
    const ly = ry;
    for (let x = 0; x < W; x++) {
      if (x > 0 && r() < 0.35) ry += r() < 0.5 ? -1 : 1;
      ry = Math.max(lo, Math.min(hi, ry));
      set(x, ry, TER.WATER);
      if (r() < 0.25) set(x, ry + 1, TER.WATER);
    }
    const lx = W - 3, lra = 2.2 * Math.max(1, sW * 0.8);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (((x - lx) / lra) ** 2 + ((y - ly) / 1.8) ** 2 < 1) set(x, y, TER.WATER);
    }
    sx = Math.round(W * 0.26) + Math.floor(r() * 3) - 1;
    sy = Math.round(H * 0.36);
  }

  // keep the starting area open
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const d = Math.hypot(x - sx, y - sy);
    if (d < 3.3 && ter[y * W + x] !== TER.GRASS) ter[y * W + x] = TER.GRASS;
  }
  // forests
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (ter[y * W + x] !== TER.GRASS || Math.hypot(x - sx, y - sy) < 3.4) continue;
    if ((noise(x * 1.1 + 3, y * 1.1 + 2) > 0.62 && r() < 0.8) || r() < 0.03) ter[y * W + x] = TER.TREE;
  }

  // town entrance: a land tile on the border reachable from the start without crossing water
  const reach = new Uint8Array(W * H);
  const q = [sy * W + sx];
  reach[q[0]] = 1;
  while (q.length) {
    const u = q.pop()!, ux = u % W, uy = (u / W) | 0;
    for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) {
      const x = ux + dx, y = uy + dy, v = y * W + x;
      if (inb(x, y) && !reach[v] && ter[v] !== TER.WATER && ter[v] !== TER.ROCK) { reach[v] = 1; q.push(v); }
    }
  }
  let gate: [number, number, number] | null = null;
  const tryEdge = (cands: [number, number, number][]) => {
    cands.sort((a, b) => Math.hypot(a[0] - sx, a[1] - sy) - Math.hypot(b[0] - sx, b[1] - sy));
    for (const [x, y, d] of cands) {
      const ix = x + [0, 1, 0, -1][d], iy = y + [-1, 0, 1, 0][d];
      if (reach[y * W + x] && inb(ix, iy) && reach[iy * W + ix]) return [x, y, d] as [number, number, number];
    }
    return null;
  };
  const left: [number, number, number][] = [], topE: [number, number, number][] = [], bottom: [number, number, number][] = [];
  for (let y = 1; y < H - 1; y++) left.push([0, y, 1]);
  for (let x = 1; x < W - 1; x++) { topE.push([x, 0, 2]); bottom.push([x, H - 1, 0]); }
  gate = tryEdge(left) ?? tryEdge(topE) ?? tryEdge(bottom);
  if (gate) {
    const [gx, gy, gd] = gate;
    ter[gy * W + gx] = TER.GRASS;
    const ix = gx + [0, 1, 0, -1][gd], iy = gy + [-1, 0, 1, 0][gd];
    ter[iy * W + ix] = TER.GRASS;
  }

  const rw = railway(ter, W, H, sy, gate, rng(seed * 3 + 11));
  if (!portrait) return { cols: W, rows: H, ter, start: [sx, sy], gate, ...rw };
  const t2 = new Uint8Array(W * H), r2 = new Uint8Array(W * H), c2 = new Uint8Array(W * H);
  const tm = (m: number) => { let o = 0; for (let d = 0; d < 4; d++) if ((m >> d) & 1) o |= 1 << TRANSPOSE_DIR[d]; return o; };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    t2[x * H + y] = ter[y * W + x];
    r2[x * H + y] = rw.rail[y * W + x];
    c2[x * H + y] = tm(rw.rconn[y * W + x]);
  }
  return {
    cols: H,
    rows: W,
    ter: t2,
    start: [sy, sx],
    gate: gate ? [gate[1], gate[0], TRANSPOSE_DIR[gate[2]]] : null,
    rail: r2,
    rconn: c2,
    portals: rw.portals.map((i) => (i % W) * H + Math.floor(i / W)),
  };
}
