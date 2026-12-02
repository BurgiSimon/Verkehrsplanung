import { DX, DY, LANE, OPP, T, TAU } from './constants';

export type Pt = [number, number];

export interface LanePath {
  pts: Pt[];
  cum: number[];
  len: number;
  turn: boolean;
  /** Roundabout paths only: arc length where the ring starts and ends. */
  r0?: number;
  r1?: number;
}

/** Edge midpoints in tile-local coordinates, indexed by direction. */
export const MID: readonly Pt[] = [[T / 2, 0], [T, T / 2], [T / 2, T], [0, T / 2]];
/** Ring angle of each edge (screen coordinates, y down). */
export const TH = [-Math.PI / 2, 0, Math.PI / 2, Math.PI];
/** Angle between an edge axis and the merge/diverge point on the ring. */
export const DEL = 0.6;
/** Ring radius of a roundabout lane. */
export const RR = T * 0.3;

/** Lane point on edge `e` for a vehicle heading in direction `h`. */
export const edgePt = (e: number, h: number): Pt => [MID[e][0] - DY[h] * LANE, MID[e][1] + DX[h] * LANE];

function mkPath(pts: Pt[], turn: boolean): LanePath {
  const cum = [0];
  for (let k = 1; k < pts.length; k++) {
    cum.push(cum[k - 1] + Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]));
  }
  return { pts, cum, len: cum[cum.length - 1], turn };
}

function quad(a: Pt, c: Pt, b: Pt, n: number): Pt[] {
  const o: Pt[] = [];
  for (let k = 0; k <= n; k++) {
    const t = k / n, u = 1 - t;
    o.push([u * u * a[0] + 2 * u * t * c[0] + t * t * b[0], u * u * a[1] + 2 * u * t * c[1] + t * t * b[1]]);
  }
  return o;
}

function cubic(a: Pt, b: Pt, c: Pt, d: Pt, n: number): Pt[] {
  const o: Pt[] = [];
  for (let k = 0; k <= n; k++) {
    const t = k / n, u = 1 - t;
    o.push([
      u * u * u * a[0] + 3 * u * u * t * b[0] + 3 * u * t * t * c[0] + t * t * t * d[0],
      u * u * u * a[1] + 3 * u * u * t * b[1] + 3 * u * t * t * c[1] + t * t * t * d[1],
    ]);
  }
  return o;
}

/** Position [x, y, heading] at arc length `s` along a path. */
export function posAt(p: LanePath, s: number): [number, number, number] {
  const c = p.cum, P = p.pts;
  let k = 1;
  while (k < c.length - 1 && c[k] < s) k++;
  const a = P[k - 1], b = P[k], seg = c[k] - c[k - 1] || 1;
  const t = Math.max(0, Math.min(1, (s - c[k - 1]) / seg));
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, Math.atan2(b[1] - a[1], b[0] - a[0])];
}

/** Plain tile paths, indexed entry*4 + exit. */
export const PN: LanePath[] = [];
/** Roundabout tile paths, indexed entry*4 + exit. */
export const PR: LanePath[] = [];

for (let ei = 0; ei < 4; ei++) {
  for (let eo = 0; eo < 4; eo++) {
    const hi = OPP(ei), a = edgePt(ei, hi), b = edgePt(eo, eo);
    let pts: Pt[];
    if (hi === eo) pts = [a, b];
    else if (ei === eo) {
      const k = T * 0.62;
      pts = cubic(a, [a[0] + DX[hi] * k, a[1] + DY[hi] * k], [b[0] + DX[hi] * k, b[1] + DY[hi] * k], b, 14);
    } else pts = quad(a, DX[hi] === 0 ? [a[0], b[1]] : [b[0], a[1]], b, 10);
    PN[ei * 4 + eo] = mkPath(pts, hi !== eo);

    const ti = TH[ei] - DEL, to = TH[eo] + DEL;
    let d = (((ti - to) % TAU) + TAU) % TAU;
    if (d < 0.3) d += TAU;
    const rp: Pt[] = [a], n = Math.max(4, Math.ceil(d / 0.22));
    for (let k = 0; k <= n; k++) {
      const th = ti - (d * k) / n;
      rp.push([T / 2 + Math.cos(th) * RR, T / 2 + Math.sin(th) * RR]);
    }
    rp.push(b);
    const pr = mkPath(rp, true);
    pr.r0 = pr.cum[1];
    pr.r1 = pr.cum[pr.cum.length - 2];
    PR[ei * 4 + eo] = pr;
  }
}

/**
 * Position-aware conflict table for plain intersections.
 * CONFS[m][n] is the last arc length on movement m that comes close to movement n,
 * or -1 if the two never conflict. Same-exit movements conflict along the whole path.
 */
export const CONFS: number[][] = [];
/**
 * Movements through the same entry share one lane at first and then part ways.
 * SHARED[m][n] is the last arc length on movement m that is still close to movement n
 * (same entry only, -1 otherwise): a vehicle on m whose rear is past it no longer holds up one on n.
 */
export const SHARED: number[][] = [];
{
  const N = 24;
  const SM = PN.map((p) => {
    const o: [number, number, number][] = [];
    for (let k = 0; k <= N; k++) {
      const q = posAt(p, (p.len * k) / N);
      o.push([q[0], q[1], (p.len * k) / N]);
    }
    return o;
  });
  const closeUntil = (m: number, n: number): number => {
    let v = -1;
    for (const p of SM[m]) {
      for (const q of SM[n]) {
        if (p[2] > v && Math.hypot(p[0] - q[0], p[1] - q[1]) < T * 0.22) v = p[2];
      }
    }
    return v;
  };
  for (let m = 0; m < 16; m++) {
    CONFS[m] = [];
    SHARED[m] = [];
    for (let n = 0; n < 16; n++) {
      const sameEntry = m >> 2 === n >> 2;
      CONFS[m][n] = sameEntry ? -1 : (m & 3) === (n & 3) ? PN[m].len : closeUntil(m, n);
      SHARED[m][n] = sameEntry ? closeUntil(m, n) : -1;
    }
  }
}
