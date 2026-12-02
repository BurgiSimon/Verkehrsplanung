import { DX, DY, KIND, MAIN_SPEED, OPP, ROAD, type ServiceType } from './constants';
import type { Game } from './game';
import type { Building } from './types';

type HeapItem = [number, number];

function hpush(h: HeapItem[], it: HeapItem): void {
  h.push(it);
  let i = h.length - 1;
  while (i > 0) {
    const p = (i - 1) >> 1;
    if (h[p][0] <= h[i][0]) break;
    [h[p], h[i]] = [h[i], h[p]];
    i = p;
  }
}

function hpop(h: HeapItem[]): HeapItem {
  const top = h[0], last = h.pop()!;
  if (h.length) {
    h[0] = last;
    let i = 0;
    for (;;) {
      const l = 2 * i + 1, r = l + 1;
      let m = i;
      if (l < h.length && h[l][0] < h[m][0]) m = l;
      if (r < h.length && h[r][0] < h[m][0]) m = r;
      if (m === i) break;
      [h[m], h[i]] = [h[i], h[m]];
      i = m;
    }
  }
  return top;
}

/** Cost of driving through tile v: base speed, junction delays, live traffic and remembered congestion. */
export function tileCost(g: Game, v: number): number {
  const k = g.s.kind[v], o = g.occ.get(v);
  let c = g.s.road[v] === ROAD.MAIN ? 1 / MAIN_SPEED : 1;
  c += k === KIND.ROUNDABOUT ? 0.3 : k === KIND.LIGHT ? 0.6 : g.rdeg(v) >= 3 ? 0.8 : g.deg(v) >= 3 ? 0.15 : 0;
  if (o) c += o.length * 0.6;
  c += Math.min(2, g.heat[v] * 0.4);
  return c;
}

export interface Dijkstra { dist: Float64Array; prev: Int32Array }

export function dijkstra(g: Game, src: number): Dijkstra {
  const N = g.s.cols * g.s.rows;
  const dist = new Float64Array(N).fill(Infinity), prev = new Int32Array(N).fill(-1);
  const h: HeapItem[] = [[0, src]];
  dist[src] = 0;
  while (h.length) {
    const [d, u] = hpop(h);
    if (d > dist[u]) continue;
    const m = g.s.conn[u];
    for (let k = 0; k < 4; k++) {
      if (!((m >> k) & 1)) continue;
      const v = u + DX[k] + DY[k] * g.s.cols, w = d + tileCost(g, v);
      if (w < dist[v]) { dist[v] = w; prev[v] = u; hpush(h, [w, v]); }
    }
  }
  return { dist, prev };
}

export function recon(prev: Int32Array, t: number): number[] {
  const p: number[] = [];
  for (let u = t; u >= 0; u = prev[u]) p.push(u);
  return p.reverse();
}

export interface Plan { route: number[]; sein: number; fout: number }

export function plan(g: Game, from: Building, to: Building): Plan | null {
  if (from.door < 0 || to.door < 0) return null;
  const t = g.doorT(to), D = dijkstra(g, g.doorT(from));
  if (!isFinite(D.dist[t])) return null;
  return { route: recon(D.prev, t), sein: OPP(from.door), fout: OPP(to.door) };
}

export interface TripPlan extends Plan { dest: Building }

/** Nearest reachable building of the given service (by travel cost). */
export function planTrip(g: Game, h: Building, serv: ServiceType): TripPlan | null {
  if (h.door < 0) return null;
  const D = dijkstra(g, g.doorT(h));
  let best: Building | null = null, bd = Infinity;
  for (const b of g.s.b) {
    if (b.t !== serv || b.door < 0) continue;
    const d = D.dist[g.doorT(b)];
    if (d < bd) { bd = d; best = b; }
  }
  if (!best) return null;
  return { route: recon(D.prev, g.doorT(best)), dest: best, sein: OPP(h.door), fout: OPP(best.door) };
}
