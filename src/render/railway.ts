/**
 * Drawing of the railway, level crossings, stations and bus stops (static layer) and of
 * trains, barriers and people on foot (frame by frame).
 */
import { DX, DY, KIND, LANE, OPP, RW, STOP, T, TAU, TER } from '../core/constants';
import type { Game } from '../core/game';
import { PN, posAt, type LanePath, type Pt } from '../core/geometry';
import { hash } from '../core/rng';
import type { Pax, Train } from '../core/types';
import { CREAM, shade, type SeasonPalette } from './palette';
import { rr } from './sprites';

type Ctx = CanvasRenderingContext2D;

/** Half the distance between the two rails of a track. */
const GAUGE = 1.75;
/** Width of the ballast bed of a (double-track) tile. */
export const BED = LANE * 2 + 9;
const STEEL = '#59606a';

const tileXY = (game: Game, i: number): [number, number] => [(i % game.s.cols) * T, Math.floor(i / game.s.cols) * T];

/** The tracks of a tile: every movement between two of its arms (both directions, so two tracks side by side). */
function tracks(m: number): number[] {
  const out: number[] = [];
  for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) if (a !== b && (m >> a) & 1 && (m >> b) & 1) out.push(a * 4 + b);
  return out;
}

function offsetPts(pts: readonly Pt[], d: number): Pt[] {
  return pts.map((p, k) => {
    const a = pts[Math.max(0, k - 1)], b = pts[Math.min(pts.length - 1, k + 1)];
    const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1;
    return [p[0] - (dy / l) * d, p[1] + (dx / l) * d];
  });
}

function line(g: Ctx, pts: readonly Pt[], x: number, y: number): void {
  g.moveTo(x + pts[0][0], y + pts[0][1]);
  for (let k = 1; k < pts.length; k++) g.lineTo(x + pts[k][0], y + pts[k][1]);
}

/** Arms of a mask from the tile centre (like the road layers). */
function arms(g: Ctx, x: number, y: number, w: number, col: string, m: number): void {
  const cx = x + T / 2, cy = y + T / 2, h = w / 2, L = T / 2 + 0.4;
  g.fillStyle = col;
  g.beginPath(); g.arc(cx, cy, h, 0, TAU); g.fill();
  if (m & 1) g.fillRect(cx - h, cy - L, w, L);
  if (m & 2) g.fillRect(cx, cy - h, L, w);
  if (m & 4) g.fillRect(cx - h, cy, w, L);
  if (m & 8) g.fillRect(cx - L, cy - h, L, w);
}

function rails(g: Ctx, paths: LanePath[], x: number, y: number, col = STEEL, w = 0.95): void {
  g.strokeStyle = col; g.lineWidth = w; g.lineCap = 'butt';
  g.beginPath();
  for (const p of paths) { line(g, offsetPts(p.pts, GAUGE), x, y); line(g, offsetPts(p.pts, -GAUGE), x, y); }
  g.stroke();
}

/** Bridges, ballast, sleepers and rails for the given tiles (before the roads). */
export function drawRails(g: Ctx, game: Game, tiles: number[], se: number, P: SeasonPalette): void {
  const S = game.s, list = tiles.filter((i) => S.rail[i]);
  if (!list.length) return;
  for (const i of list) {
    if (S.ter[i] !== TER.WATER) continue;
    const [x, y] = tileXY(game, i);
    g.save(); g.translate(2, 2.5); arms(g, x, y, BED + 4, 'rgba(10,40,70,.25)', S.rconn[i]); g.restore();
    arms(g, x, y, BED + 4, '#6d5a4a', S.rconn[i]);
    // piers
    g.fillStyle = '#8f8a82';
    if (S.rconn[i] === 10) g.fillRect(x + T / 2 - 1.5, y + T / 2 - BED / 2 - 3, 3, BED + 6);
    else if (S.rconn[i] === 5) g.fillRect(x + T / 2 - BED / 2 - 3, y + T / 2 - 1.5, BED + 6, 3);
  }
  for (const i of list) { const [x, y] = tileXY(game, i); arms(g, x, y, BED + 1.6, shade(P.ballast, -0.22), S.rconn[i]); }
  for (const i of list) { const [x, y] = tileXY(game, i); arms(g, x, y, BED, P.ballast, S.rconn[i]); }
  // sleepers
  g.strokeStyle = se === 3 ? '#8d7f70' : '#7a5f46'; g.lineWidth = 1.5; g.lineCap = 'butt';
  g.beginPath();
  for (const i of list) {
    const [x, y] = tileXY(game, i), m = S.rconn[i];
    if (game.tdeg(i) === 1) {
      // end of the line: short stubs and a buffer stop
      const d = [0, 1, 2, 3].find((k) => (m >> k) & 1) ?? 0;
      for (const o of [-LANE, LANE]) for (let s = 1.6; s < T / 2 + 2; s += 3.2) {
        const px = x + T / 2 + DX[d] * s - DY[d] * o, py = y + T / 2 + DY[d] * s + DX[d] * o;
        g.moveTo(px - DY[d] * 3.2, py + DX[d] * 3.2); g.lineTo(px + DY[d] * 3.2, py - DX[d] * 3.2);
      }
      continue;
    }
    for (const mv of tracks(m)) {
      const p = PN[mv];
      for (let s = 1.6; s < p.len; s += 3.2) {
        const [px, py, a] = posAt(p, s), nx = -Math.sin(a) * 3.2, ny = Math.cos(a) * 3.2;
        g.moveTo(x + px - nx, y + py - ny); g.lineTo(x + px + nx, y + py + ny);
      }
    }
  }
  g.stroke();
  for (const i of list) {
    const [x, y] = tileXY(game, i), m = S.rconn[i];
    if (game.tdeg(i) === 1) {
      const d = [0, 1, 2, 3].find((k) => (m >> k) & 1) ?? 0, ps: LanePath[] = [];
      for (const o of [-LANE, LANE]) {
        const a: Pt = [T / 2 - DY[d] * o, T / 2 + DX[d] * o], b: Pt = [a[0] + DX[d] * (T / 2 + 0.4), a[1] + DY[d] * (T / 2 + 0.4)];
        ps.push({ pts: [a, b], cum: [0, T / 2], len: T / 2, turn: false });
      }
      rails(g, ps, x, y);
      // buffer stop
      g.fillStyle = '#d52b1e';
      g.fillRect(x + T / 2 - (DY[d] ? LANE + 3.5 : 1.2), y + T / 2 - (DX[d] ? LANE + 3.5 : 1.2), DY[d] ? 2 * LANE + 7 : 2.4, DX[d] ? 2 * LANE + 7 : 2.4);
      continue;
    }
    rails(g, tracks(m).map((mv) => PN[mv]), x, y);
  }
  // the shadow a road bridge casts on the tracks below
  for (const i of list) {
    if (!S.road[i] || S.kind[i] !== KIND.UNDER) continue;
    const [x, y] = tileXY(game, i);
    g.save(); g.translate(2.5, 3); arms(g, x, y, RW + 8, 'rgba(20,25,30,.3)', S.conn[i]); g.restore();
  }
}

/** On top of the roads: rails across level crossings, bridge parapets, stop markings, catenary masts and platforms. */
export function drawRailOver(g: Ctx, game: Game, tiles: number[], se: number): void {
  const S = game.s;
  for (const i of tiles) {
    const [x, y] = tileXY(game, i);
    if (S.rail[i] && S.road[i]) {
      if (S.kind[i] === KIND.UNDER) {
        // a road bridge over the tracks: parapets along both sides
        const horiz = (S.conn[i] & 10) !== 0, o = RW / 2 + 2.2;
        g.strokeStyle = se === 3 ? '#f3f6f8' : '#d8d3c8'; g.lineWidth = 2;
        g.beginPath();
        if (horiz) { g.moveTo(x, y + T / 2 - o); g.lineTo(x + T, y + T / 2 - o); g.moveTo(x, y + T / 2 + o); g.lineTo(x + T, y + T / 2 + o); }
        else { g.moveTo(x + T / 2 - o, y); g.lineTo(x + T / 2 - o, y + T); g.moveTo(x + T / 2 + o, y); g.lineTo(x + T / 2 + o, y + T); }
        g.stroke();
        g.strokeStyle = 'rgba(0,0,0,.2)'; g.lineWidth = 0.6; g.stroke();
      } else {
        // level crossing: rubber panels and the rails over the asphalt, white X marks before it
        const ps = tracks(S.rconn[i]).map((mv) => PN[mv]);
        g.strokeStyle = 'rgba(40,40,40,.35)'; g.lineWidth = GAUGE * 2 + 2.6; g.lineCap = 'butt';
        g.beginPath(); for (const p of ps) line(g, p.pts, x, y); g.stroke();
        rails(g, ps, x, y, '#9aa1a9', 0.9);
        g.strokeStyle = 'rgba(250,246,235,.9)'; g.lineWidth = 1.2;
        for (let e = 0; e < 4; e++) {
          if (!((S.conn[i] >> e) & 1)) continue;
          const h = OPP(e), d = LANE + 6.5, bx = x + T / 2 + DX[e] * d, by = y + T / 2 + DY[e] * d;
          // stop line across the incoming lane
          g.beginPath();
          g.moveTo(bx - DY[h] * 0.6, by + DX[h] * 0.6);
          g.lineTo(bx - DY[h] * (RW / 2 - 0.6), by + DX[h] * (RW / 2 - 0.6));
          g.stroke();
        }
      }
    }
    if (S.stop[i] === STOP.STATION) drawPlatforms(g, game, i, x, y, se);
    if (S.stop[i] === STOP.BUS) drawStopMarks(g, game, i, x, y);
    // catenary masts on straight track, every other tile
    if (S.rail[i] && !S.road[i] && S.ter[i] !== TER.ROCK && (S.rconn[i] === 5 || S.rconn[i] === 10) && ((i % S.cols) + Math.floor(i / S.cols)) % 2 === 0 && S.stop[i] !== STOP.STATION) {
      const horiz = S.rconn[i] === 10, side = hash(i, 21) < 0.5 ? -1 : 1, o = BED / 2 + 1.6;
      const px = horiz ? x + T / 2 : x + T / 2 + side * o, py = horiz ? y + T / 2 + side * o : y + T / 2;
      g.strokeStyle = 'rgba(60,64,70,.8)'; g.lineWidth = 0.7;
      g.beginPath(); g.moveTo(px, py);
      if (horiz) g.lineTo(px, y + T / 2 - side * (LANE + 1)); else g.lineTo(x + T / 2 - side * (LANE + 1), py);
      g.stroke();
      g.fillStyle = '#5d646d'; g.fillRect(px - 1.1, py - 1.1, 2.2, 2.2);
    }
  }
}

/** Platforms on both sides of a station's tracks. */
function drawPlatforms(g: Ctx, game: Game, i: number, x: number, y: number, se: number): void {
  const horiz = (game.s.rconn[i] & 10) !== 0, a = LANE + 4.4, col = se === 3 ? '#eef1f3' : '#d9d4ca';
  const rect = (u0: number, v0: number, u1: number, v1: number) => (horiz ? g.fillRect(x + u0, y + v0, u1 - u0, v1 - v0) : g.fillRect(x + v0, y + u0, v1 - v0, u1 - u0));
  g.fillStyle = 'rgba(0,0,0,.18)';
  rect(0, T / 2 + a - 0.6, T, T / 2 + a + 0.6);
  rect(0, T / 2 - a - 0.6, T, T / 2 - a + 0.6);
  g.fillStyle = col;
  rect(0, T / 2 + a, T, T);
  rect(0, 0, T, T / 2 - a);
  g.fillStyle = '#f4f1e8';
  rect(0, T / 2 + a + 1, T, T / 2 + a + 1.6);
  rect(0, T / 2 - a - 1.6, T, T / 2 - a - 1);
}

/** Cream zig-zag bays where the buses stop. */
function drawStopMarks(g: Ctx, game: Game, i: number, x: number, y: number): void {
  const horiz = (game.s.conn[i] & 10) !== 0, o = RW / 2 - 1.2;
  g.strokeStyle = '#fff1b0'; g.lineWidth = 0.9; g.lineJoin = 'miter';
  g.beginPath();
  for (const side of [-1, 1]) {
    for (let k = 0; k <= 10; k++) {
      const u = 4 + k * 2.4, v = T / 2 + side * (o - (k % 2 ? 1.6 : 0));
      if (horiz) (k ? g.lineTo(x + u, y + v) : g.moveTo(x + u, y + v)); else (k ? g.lineTo(x + v, y + u) : g.moveTo(x + v, y + u));
    }
  }
  g.stroke();
}

/** Platform roofs and the name sign of a station (stand-up object). */
export function drawStationStand(g: Ctx, game: Game, i: number, x: number, y: number, se: number): void {
  const horiz = (game.s.rconn[i] & 10) !== 0, a = LANE + 5.4;
  const box = (u0: number, v0: number, u1: number, v1: number) => (horiz ? rr(g, x + u0, y + v0, u1 - u0, v1 - v0, 1) : rr(g, x + v0, y + u0, v1 - v0, u1 - u0, 1));
  for (const [v0, v1] of [[T / 2 + a, T - 0.5], [0.5, T / 2 - a]]) {
    g.fillStyle = 'rgba(0,0,0,.2)'; box(4.5, v0 + 1.5, 28.5, v1 + 1.5); g.fill();
    g.fillStyle = se === 3 ? '#fbfdff' : '#56656f'; box(3.5, v0, 28.5, v1); g.fill();
    g.fillStyle = se === 3 ? '#e3eaef' : '#6b7a85'; box(3.5, v0, 28.5, v0 + (v1 - v0) * 0.45); g.fill();
  }
  // name sign
  const sx = horiz ? x + T / 2 : x + T - 3.5, sy = horiz ? y + T - 4.5 : y + T / 2;
  g.fillStyle = '#1d3b6e'; rr(g, sx - 9, sy - 2.4, 18, 4.8, 0.8); g.fill();
  g.strokeStyle = '#ffffff'; g.lineWidth = 0.4; rr(g, sx - 8.4, sy - 1.8, 16.8, 3.6, 0.5); g.stroke();
  g.fillStyle = '#ffffff';
  g.font = '700 3px Nunito, "Segoe UI", sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  let name = game.s.town;
  while (g.measureText(name).width > 15.5 && name.length > 3) name = name.slice(0, -2) + '…';
  g.fillText(name, sx, sy + 0.2);
  g.textAlign = 'start'; g.textBaseline = 'alphabetic';
}

/** Shelters on both sides of a bus stop (stand-up object). */
export function drawStopStand(g: Ctx, game: Game, i: number, x: number, y: number, se: number): void {
  const horiz = (game.s.conn[i] & 10) !== 0, o = RW / 2 + 2.6;
  // right-hand traffic: eastbound/southbound buses stop on the south/west side
  for (const [side, u] of [[1, 18], [-1, 4]] as const) {
    const v = T / 2 + side * o + (side > 0 ? 0 : -4);
    const bx = horiz ? x + u : x + v, by = horiz ? y + v : y + (side > 0 ? 4 : 18);
    const w = horiz ? 10 : 4, h = horiz ? 4 : 10;
    g.fillStyle = 'rgba(0,0,0,.18)'; rr(g, bx + 0.8, by + 1, w, h, 0.8); g.fill();
    g.fillStyle = 'rgba(190,225,240,.85)'; rr(g, bx, by, w, h, 0.8); g.fill();
    g.fillStyle = se === 3 ? '#ffffff' : '#3e4a52'; rr(g, bx - 0.3, by - 0.3, w + 0.6, (horiz ? h : h) * 0.5, 0.8); g.fill();
    // stop sign: cream disc with a green H
    const px = horiz ? bx + (side > 0 ? w + 2.5 : -2.5) : bx + w / 2, py = horiz ? by + h / 2 : by + (side > 0 ? -2.5 : h + 2.5);
    g.fillStyle = '#7a7f86'; g.fillRect(px - 0.35, py, 0.7, 3);
    g.fillStyle = '#fff6df'; g.beginPath(); g.arc(px, py, 2, 0, TAU); g.fill();
    g.strokeStyle = '#1f7a4a'; g.lineWidth = 0.6;
    g.beginPath(); g.moveTo(px - 0.8, py - 1.1); g.lineTo(px - 0.8, py + 1.1); g.moveTo(px + 0.8, py - 1.1); g.lineTo(px + 0.8, py + 1.1); g.moveTo(px - 0.8, py); g.lineTo(px + 0.8, py); g.stroke();
  }
}

// ---------------------------------------------------------------- frame by frame

/** A train: locomotive and wagons along its trail; dimmed inside tunnels. */
export function drawTrain(g: Ctx, game: Game, tr: Train, poses: [number, number, number][], night: number): void {
  const S = game.s;
  poses.forEach(([x, y, a], k) => {
    const L = k === 0 ? 19 : 14, hl = L / 2, hw = 3.5;
    const tx = Math.floor(x / T), ty = Math.floor(y / T);
    const inside = tx >= 0 && ty >= 0 && tx < S.cols && ty < S.rows && S.ter[ty * S.cols + tx] === TER.ROCK && !S.road[ty * S.cols + tx];
    g.save();
    g.translate(x, y);
    g.rotate(a);
    g.globalAlpha = (tr.ghost > 0 ? 0.5 : 1) * (inside ? 0.22 : 1);
    g.fillStyle = 'rgba(0,0,0,.24)'; rr(g, -hl + 0.8, -hw + 1, L, hw * 2, 2); g.fill();
    g.fillStyle = tr.color; rr(g, -hl, -hw, L, hw * 2, k === 0 ? 2.6 : 1.4); g.fill();
    // light roof with roof equipment
    g.fillStyle = tr.kind === 'ir' ? '#f0f2f4' : '#e6e8ea'; rr(g, -hl + 1.4, -hw + 1.1, L - 2.8, hw * 2 - 2.2, 1); g.fill();
    g.fillStyle = 'rgba(0,0,0,.13)';
    if (k === 0) {
      g.fillRect(-hl + 4, -1.2, 5, 2.4);
      // pantograph
      g.strokeStyle = '#3d434a'; g.lineWidth = 0.5;
      g.beginPath(); g.moveTo(-1.5, -1.6); g.lineTo(1.5, 1.6); g.moveTo(-1.5, 1.6); g.lineTo(1.5, -1.6); g.stroke();
      g.fillStyle = '#253140'; rr(g, hl - 2.2, -hw + 0.6, 1.8, hw * 2 - 1.2, 0.6); g.fill();
    } else {
      g.fillRect(-2.5, -1.2, 5, 2.4);
      // the coupling between wagons
      g.fillStyle = '#3d434a'; g.fillRect(hl - 0.2, -1, 1, 2);
    }
    if (night > 0.15) {
      // lit windows along both sides
      g.fillStyle = `rgba(255,215,122,${Math.min(1, night * 1.4)})`;
      for (let q = -hl + 2.5; q < hl - 2.5; q += 3) { g.fillRect(q, -hw - 0.1, 1.8, 0.7); g.fillRect(q, hw - 0.6, 1.8, 0.7); }
    }
    g.restore();
  });
}

/** Half barriers at a level crossing (v: 0 open – 1 closed) and their blinking lights. */
export function drawBarrier(g: Ctx, game: Game, i: number, v: number, t: number, rm: boolean): void {
  const S = game.s, [x0, y0] = tileXY(game, i), cx = x0 + T / 2, cy = y0 + T / 2;
  for (let e = 0; e < 4; e++) {
    if (!((S.conn[i] >> e) & 1)) continue;
    const h = OPP(e), rx = -DY[h], ry = DX[h], d = LANE + 6.5;
    const px = cx + DX[e] * d + rx * (RW / 2 + 2.2), py = cy + DY[e] * d + ry * (RW / 2 + 2.2);
    const L = (RW / 2 + 2) * v + 1.2;
    g.strokeStyle = '#ffffff'; g.lineWidth = 1.5; g.lineCap = 'butt';
    g.beginPath(); g.moveTo(px, py); g.lineTo(px - rx * L, py - ry * L); g.stroke();
    g.strokeStyle = '#d52b1e'; g.setLineDash([1.6, 1.6]);
    g.beginPath(); g.moveTo(px, py); g.lineTo(px - rx * L, py - ry * L); g.stroke();
    g.setLineDash([]);
    g.fillStyle = '#3a3f47'; g.beginPath(); g.arc(px, py, 1.5, 0, TAU); g.fill();
    if (v > 0.02 || game.xing.has(i)) {
      const on = rm ? true : Math.floor(t * 3 + e) % 2 === 0;
      g.fillStyle = on ? '#ff3b30' : '#5a1d1a';
      g.beginPath(); g.arc(px + DX[e] * 1.8, py + DY[e] * 1.8, 1, 0, TAU); g.fill();
    }
  }
}

/** Someone on foot: tiny at a distance, with head and body up close. */
export function drawPerson(g: Ctx, p: Pax, t: number, detail: boolean, rm: boolean): void {
  if (!detail) {
    g.fillStyle = p.color;
    g.beginPath(); g.arc(p.x, p.y, 1.4, 0, TAU); g.fill();
    return;
  }
  const bob = rm || p.st !== 'walk' ? 0 : Math.abs(Math.sin(t * 9 + p.id)) * 0.5;
  g.fillStyle = 'rgba(0,0,0,.2)'; g.beginPath(); g.ellipse(p.x + 0.6, p.y + 1.2, 1.5, 0.7, 0, 0, TAU); g.fill();
  g.fillStyle = p.color; g.beginPath(); g.ellipse(p.x, p.y - 0.4 - bob, 1.25, 1.55, 0, 0, TAU); g.fill();
  g.fillStyle = '#f1c9a5'; g.beginPath(); g.arc(p.x, p.y - 2.3 - bob, 0.95, 0, TAU); g.fill();
  if (p.ext) { g.fillStyle = '#5b4636'; g.fillRect(p.x + 1, p.y - 0.4 - bob, 1.2, 1.5); }
}

/**
 * A villager on foot in the Dorfjahr, in the quarter colour: up close a little pawn (head over a
 * rounded body, rimmed in cream) so it reads as a person and not a pebble on the road; at a
 * distance a small, softer dot.
 */
export function drawYearPerson(g: Ctx, p: Pax, qc: string, t: number, detail: boolean, rm: boolean): void {
  if (!detail) {
    g.globalAlpha = 0.8; g.fillStyle = qc;
    g.beginPath(); g.arc(p.x, p.y - 0.4, 1.3, 0, TAU); g.fill();
    g.globalAlpha = 1;
    return;
  }
  const bob = rm || p.st !== 'walk' ? 0 : Math.abs(Math.sin(t * 9 + p.id)) * 0.4, y = p.y - bob;
  g.fillStyle = 'rgba(0,0,0,.18)'; g.beginPath(); g.ellipse(p.x + 0.5, p.y + 1.2, 1.5, 0.6, 0, 0, TAU); g.fill();
  g.fillStyle = qc; g.strokeStyle = CREAM; g.lineWidth = 0.6;
  g.beginPath(); g.ellipse(p.x, y - 0.3, 1.3, 1.6, 0, 0, TAU); g.fill(); g.stroke();
  g.beginPath(); g.arc(p.x, y - 2.6, 1, 0, TAU); g.fill(); g.stroke();
}

/** Roadworks: boards across the closed street and a few cones. */
export function drawRoadworks(g: Ctx, game: Game, i: number): void {
  const S = game.s, [x, y] = tileXY(game, i), cx = x + T / 2, cy = y + T / 2;
  for (let d = 0; d < 4; d++) {
    if (!((S.conn[i] >> d) & 1)) continue;
    const bx = cx + DX[d] * 11, by = cy + DY[d] * 11, w = RW / 2;
    g.strokeStyle = '#ffffff'; g.lineWidth = 2.2; g.lineCap = 'butt';
    g.beginPath(); g.moveTo(bx - DY[d] * w, by - DX[d] * w); g.lineTo(bx + DY[d] * w, by + DX[d] * w); g.stroke();
    g.strokeStyle = '#e8552d'; g.setLineDash([2, 2]); g.stroke(); g.setLineDash([]);
  }
  for (let q = 0; q < 3; q++) {
    const px = cx + (q - 1) * 4, py = cy + (q === 1 ? -2 : 2);
    g.fillStyle = '#f07c2b'; g.beginPath(); g.moveTo(px - 1.6, py + 1.2); g.lineTo(px, py - 2.2); g.lineTo(px + 1.6, py + 1.2); g.fill();
    g.fillStyle = '#ffffff'; g.fillRect(px - 0.8, py - 0.6, 1.6, 0.6);
  }
  // a small digger
  g.fillStyle = '#f39a3b'; rr(g, cx - 3, cy + 4, 6, 4, 0.8); g.fill();
  g.strokeStyle = '#3d434a'; g.lineWidth = 0.8; g.beginPath(); g.moveTo(cx + 2, cy + 5); g.lineTo(cx + 5.5, cy + 2.5); g.stroke();
}

/** Flags over a building that holds a festival. */
export function drawFestival(g: Ctx, x: number, y: number, t: number, rm: boolean): void {
  const cols = ['#e5484d', '#f39a3b', '#2f8fd8', '#5aa84a', '#f7b5cb'];
  g.strokeStyle = 'rgba(80,60,40,.7)'; g.lineWidth = 0.5;
  g.beginPath(); g.moveTo(x + 1, y - 1); g.quadraticCurveTo(x + T / 2, y + 5, x + T - 1, y - 1); g.stroke();
  for (let q = 0; q < 6; q++) {
    const u = (q + 0.5) / 6, px = x + 1 + u * (T - 2), py = y - 1 + 4 * u * (1 - u) * 6 * 0.5 + 0.6;
    g.fillStyle = cols[q % cols.length];
    g.beginPath(); g.moveTo(px - 1.3, py); g.lineTo(px + 1.3, py); g.lineTo(px, py + 2.6); g.fill();
  }
  for (let q = 0; q < 2; q++) {
    const bx = x + 4 + q * 24, by = y - 6 - (rm ? 0 : Math.sin(t * 2 + q) * 1.2);
    g.strokeStyle = 'rgba(80,60,40,.5)'; g.beginPath(); g.moveTo(bx, by + 2.5); g.lineTo(bx, by + 8); g.stroke();
    g.fillStyle = cols[(q * 2) % cols.length]; g.beginPath(); g.ellipse(bx, by, 2, 2.5, 0, 0, TAU); g.fill();
  }
}

