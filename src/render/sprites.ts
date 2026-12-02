import { KIND, OPP, ROAD, RW, SERVICES, T, TAU, TER, DX, DY, type BuildingType } from '../core/constants';
import type { Game } from '../core/game';
import { MID } from '../core/geometry';
import { hash } from '../core/rng';
import type { Building } from '../core/types';
import { ASPHALT, ASPHALT_MAIN, SIGN_BLUE, shade, type SeasonPalette } from './palette';

type Ctx = CanvasRenderingContext2D;

export function rr(g: Ctx, x: number, y: number, w: number, h: number, r: number): void {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

/** Service pictograms, drawn in a ±7 unit box scaled to radius r. */
export function icon(g: Ctx, t: BuildingType, x: number, y: number, r: number): void {
  g.save();
  g.translate(x, y);
  g.scale(r / 7, r / 7);
  g.lineCap = 'round';
  g.lineJoin = 'round';
  if (t === 'bakery') {
    g.fillStyle = '#d9893a';
    g.beginPath(); g.ellipse(0, 1, 5.6, 3.6, 0, 0, TAU); g.fill();
    g.strokeStyle = '#8a4d1c'; g.lineWidth = 0.95;
    for (const k of [-2.4, 0, 2.4]) { g.beginPath(); g.moveTo(k - 1, 2.3); g.lineTo(k + 1, -0.5); g.stroke(); }
  } else if (t === 'cafe') {
    g.fillStyle = '#8a5a44'; rr(g, -4.2, -1.2, 6.6, 6, 1.6); g.fill();
    g.strokeStyle = '#8a5a44'; g.lineWidth = 1.3;
    g.beginPath(); g.arc(2.8, 1.6, 1.7, -Math.PI / 2, Math.PI / 2); g.stroke();
    g.strokeStyle = '#b9a395'; g.lineWidth = 0.9;
    for (const k of [-2.4, -0.2]) { g.beginPath(); g.moveTo(k, -2.4); g.quadraticCurveTo(k + 1.2, -3.8, k, -5.4); g.stroke(); }
  } else if (t === 'farm') {
    g.fillStyle = '#d8433a';
    g.beginPath(); g.arc(-1.4, 1.2, 3.6, 0, TAU); g.arc(1.4, 1.2, 3.6, 0, TAU); g.fill();
    g.strokeStyle = '#6b4a2a'; g.lineWidth = 1;
    g.beginPath(); g.moveTo(0, -1.6); g.lineTo(0.4, -4); g.stroke();
    g.fillStyle = '#4f9a3c'; g.beginPath(); g.ellipse(2.2, -3.6, 2, 1, -0.5, 0, TAU); g.fill();
  } else if (t === 'post') {
    g.fillStyle = '#f0bf2a'; rr(g, -5.4, -3.6, 10.8, 7.4, 1); g.fill();
    g.strokeStyle = '#6a4e0c'; g.lineWidth = 0.9;
    g.beginPath(); g.moveTo(-5, -3.2); g.lineTo(0, 0.8); g.lineTo(5, -3.2); g.stroke();
  } else if (t === 'badi') {
    g.fillStyle = '#f4c430'; g.beginPath(); g.arc(2.8, -2.8, 2, 0, TAU); g.fill();
    g.strokeStyle = '#2f8fd8'; g.lineWidth = 1.4;
    for (const k of [1, 4]) {
      g.beginPath(); g.moveTo(-5.5, k);
      g.quadraticCurveTo(-3.7, k - 1.8, -1.9, k); g.quadraticCurveTo(-0.1, k + 1.8, 1.8, k); g.quadraticCurveTo(3.6, k - 1.8, 5.5, k);
      g.stroke();
    }
  } else if (t === 'lib') {
    g.fillStyle = '#8459a8';
    g.beginPath(); g.moveTo(0, -2.6); g.lineTo(-5.4, -3.8); g.lineTo(-5.4, 3.4); g.lineTo(0, 4.6); g.lineTo(5.4, 3.4); g.lineTo(5.4, -3.8); g.closePath(); g.fill();
    g.fillStyle = '#fff';
    g.beginPath(); g.moveTo(-0.5, -1.8); g.lineTo(-4.4, -2.7); g.lineTo(-4.4, 2.6); g.lineTo(-0.5, 3.5); g.fill();
    g.beginPath(); g.moveTo(0.5, -1.8); g.lineTo(4.4, -2.7); g.lineTo(4.4, 2.6); g.lineTo(0.5, 3.5); g.fill();
  } else if (t === 'gate') {
    g.fillStyle = '#f4f1e8'; rr(g, -5.6, -3, 7.4, 5.4, 0.8); g.fill();
    g.fillStyle = SIGN_BLUE; rr(g, 1.8, -1.6, 3.6, 4, 0.8); g.fill();
    g.fillStyle = '#333'; g.beginPath(); g.arc(-3.4, 3, 1.3, 0, TAU); g.arc(3.4, 3, 1.3, 0, TAU); g.fill();
  } else {
    g.fillStyle = '#d9503f'; g.beginPath(); g.moveTo(-5, 0); g.lineTo(0, -5); g.lineTo(5, 0); g.fill();
    g.fillStyle = '#f6ebd6'; g.fillRect(-3.6, 0, 7.2, 5);
  }
  g.restore();
}

export function drawHouse(g: Ctx, b: Building, se: number): void {
  const x = b.x * T, y = b.y * T, c = b.c;
  g.fillStyle = 'rgba(30,45,20,.2)'; rr(g, x + 7, y + 25, 24, 6, 3); g.fill();
  g.fillStyle = se === 3 ? '#f8f5ee' : '#f6ebd6'; rr(g, x + 6, y + 14, 20, 14.5, 1.5); g.fill();
  g.fillStyle = 'rgba(60,40,20,.08)'; g.fillRect(x + 6, y + 14, 20, 3);
  g.fillStyle = shade(c, -0.38); rr(g, x + 14, y + 20.5, 4.6, 8, 1.2); g.fill();
  g.fillStyle = '#bfe0f2'; g.fillRect(x + 8.5, y + 18.5, 4, 4); g.fillRect(x + 20, y + 18.5, 4, 4);
  g.fillStyle = shade(c, -0.3); g.fillRect(x + 20.5, y + 3, 3.5, 6);
  g.fillStyle = c;
  g.beginPath(); g.moveTo(x + 3, y + 16); g.lineTo(x + 9, y + 5); g.lineTo(x + 23, y + 5); g.lineTo(x + 29, y + 16); g.closePath(); g.fill();
  g.fillStyle = shade(c, -0.2);
  g.beginPath(); g.moveTo(x + 3, y + 16); g.lineTo(x + 29, y + 16); g.lineTo(x + 27.7, y + 13.6); g.lineTo(x + 4.3, y + 13.6); g.fill();
  if (se === 3) {
    g.fillStyle = '#fbfdff';
    g.beginPath(); g.moveTo(x + 6.3, y + 10); g.lineTo(x + 9, y + 5); g.lineTo(x + 23, y + 5); g.lineTo(x + 25.7, y + 10);
    for (let k = 0; k < 6; k++) g.lineTo(x + 24 - k * 3.3, y + (k % 2 ? 10.8 : 9.2));
    g.fill();
  } else {
    g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 1;
    g.beginPath(); g.moveTo(x + 9.6, y + 5.7); g.lineTo(x + 22.4, y + 5.7); g.stroke();
  }
}

export function drawShop(g: Ctx, b: Building, se: number): void {
  const x = b.x * T, y = b.y * T, c = SERVICES[b.t as keyof typeof SERVICES].color, sw = 28 / 7;
  g.fillStyle = se === 3 ? '#f4f1ea' : '#ece2cc'; rr(g, x + 0.5, y + 0.5, T - 1, T - 1, 6); g.fill();
  g.strokeStyle = 'rgba(120,100,70,.25)'; g.lineWidth = 1; g.stroke();
  g.fillStyle = 'rgba(30,45,20,.22)'; rr(g, x + 4, y + 26.5, 27, 4.5, 2.5); g.fill();
  g.fillStyle = se === 3 ? '#fbf8f2' : '#f7eedd'; rr(g, x + 2, y + 15, 28, 14, 1.5); g.fill();
  g.fillStyle = '#bfe0f2'; rr(g, x + 5, y + 21, 10, 5.5, 1); g.fill();
  g.fillStyle = shade(c, -0.42); rr(g, x + 19, y + 21, 6.5, 8, 1.2); g.fill();
  g.fillStyle = c; rr(g, x + 1, y + 9, 30, 7, 2); g.fill();
  if (se === 3) { g.fillStyle = '#fbfdff'; rr(g, x + 1, y + 9, 30, 3, 1.5); g.fill(); }
  for (let k = 0; k < 7; k++) {
    g.fillStyle = k % 2 ? '#fffaf0' : shade(c, -0.12);
    g.fillRect(x + 2 + k * sw, y + 16, sw + 0.3, 3);
    g.beginPath(); g.arc(x + 2 + k * sw + sw / 2, y + 18.8, sw / 2, 0, Math.PI); g.fill();
  }
  g.fillStyle = '#ffffff'; g.beginPath(); g.arc(x + 16, y + 7.5, 8.6, 0, TAU); g.fill();
  g.strokeStyle = c; g.lineWidth = 2.2; g.stroke();
  icon(g, b.t, x + 16, y + 7.5, 6.6);
}

/** Town entrance: the cantonal road leaving the map plus a blue place-name sign. */
export function drawGate(g: Ctx, game: Game, b: Building, se: number): void {
  const x = b.x * T, y = b.y * T, d = game.gateDir(b), horiz = d === 1 || d === 3;
  const curb = se === 3 ? '#f7fafc' : '#ebe5d6';
  g.fillStyle = curb;
  if (horiz) g.fillRect(x, y + T / 2 - RW / 2 - 2, T, RW + 4); else g.fillRect(x + T / 2 - RW / 2 - 2, y, RW + 4, T);
  g.fillStyle = ASPHALT_MAIN;
  if (horiz) g.fillRect(x, y + T / 2 - RW / 2, T + 0.4, RW); else g.fillRect(x + T / 2 - RW / 2, y, RW, T + 0.4);
  g.strokeStyle = 'rgba(250,246,235,.9)'; g.lineWidth = 1.1; g.setLineDash([4, 4]);
  g.beginPath();
  if (horiz) { g.moveTo(x, y + T / 2); g.lineTo(x + T, y + T / 2); } else { g.moveTo(x + T / 2, y); g.lineTo(x + T / 2, y + T); }
  g.stroke(); g.setLineDash([]);
  // place-name sign on a post, on the right-hand side for incoming traffic
  const sx = horiz ? x + T / 2 : x + (d === 2 ? 3 : T - 3), sy = horiz ? y + (d === 1 ? T - 2 : 3) : y + T / 2;
  g.fillStyle = '#6b6f76'; g.fillRect(sx - 0.6, sy - 9, 1.2, 9);
  const hw = 15;
  g.fillStyle = 'rgba(0,0,0,.18)'; rr(g, sx - hw + 1, sy - 17 + 1, hw * 2, 9, 1.5); g.fill();
  g.fillStyle = SIGN_BLUE; rr(g, sx - hw, sy - 17, hw * 2, 9, 1.5); g.fill();
  g.strokeStyle = '#ffffff'; g.lineWidth = 0.7; rr(g, sx - hw + 0.8, sy - 16.2, hw * 2 - 1.6, 7.4, 1); g.stroke();
  g.fillStyle = '#ffffff';
  g.font = '700 4.8px Nunito, "Segoe UI", sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  let name = game.s.town;
  while (g.measureText(name).width > hw * 2 - 4 && name.length > 3) name = name.slice(0, -2) + '…';
  g.fillText(name, sx, sy - 12.3);
  g.textAlign = 'start'; g.textBaseline = 'alphabetic';
}

export function drawTree(g: Ctx, i: number, k: number, x: number, y: number, se: number, P: SeasonPalette): void {
  const con = hash(i, 2 + k) < 0.55, sz = (k || hash(i, 1) < 0.45 ? 17 : 21) + hash(i, 6 + k) * 5;
  g.fillStyle = 'rgba(20,40,10,.18)'; g.beginPath(); g.ellipse(x + 3, y, sz * 0.42, sz * 0.16, 0, 0, TAU); g.fill();
  g.fillStyle = '#7a5537'; g.fillRect(x - 1.2, y - sz * 0.32, 2.4, sz * 0.32);
  const tri = (by: number, hw: number, ty: number, c1: string, c2: string) => {
    g.fillStyle = c1; g.beginPath(); g.moveTo(x - hw, by); g.lineTo(x, ty); g.lineTo(x, by); g.fill();
    g.fillStyle = c2; g.beginPath(); g.moveTo(x, ty); g.lineTo(x + hw, by); g.lineTo(x, by); g.fill();
  };
  if (con) {
    tri(y - sz * 0.22, sz * 0.42, y - sz * 0.9, '#3a7d55', '#2c6545');
    tri(y - sz * 0.55, sz * 0.32, y - sz * 1.2, '#438a5f', '#336f4d');
    if (se === 3) { tri(y - sz * 0.94, sz * 0.15, y - sz * 1.2, '#ffffff', '#e3ecf3'); tri(y - sz * 0.6, sz * 0.2, y - sz * 0.88, '#ffffff', '#e3ecf3'); }
  } else if (se === 3) {
    g.strokeStyle = '#6d4c33'; g.lineWidth = 1.3; g.lineCap = 'round';
    g.beginPath();
    g.moveTo(x, y - sz * 0.3); g.lineTo(x, y - sz * 0.95);
    g.moveTo(x, y - sz * 0.55); g.lineTo(x - sz * 0.26, y - sz * 0.86);
    g.moveTo(x, y - sz * 0.66); g.lineTo(x + sz * 0.27, y - sz * 0.93);
    g.stroke();
  } else {
    const r = sz * 0.4, cy = y - sz * 0.64, col = P.leaf[Math.floor(hash(i, 8 + k) * P.leaf.length)];
    g.fillStyle = shade(col, -0.16); g.beginPath(); g.arc(x + r * 0.15, cy + r * 0.12, r, 0, TAU); g.fill();
    g.fillStyle = col; g.beginPath(); g.arc(x - r * 0.08, cy - r * 0.05, r * 0.88, 0, TAU); g.fill();
    g.fillStyle = 'rgba(255,255,255,.2)'; g.beginPath(); g.arc(x - r * 0.36, cy - r * 0.36, r * 0.36, 0, TAU); g.fill();
    if (se === 0) {
      g.fillStyle = '#f8c3d4';
      for (let q = 0; q < 4; q++) {
        g.beginPath(); g.arc(x + (hash(i, 50 + q + k) - 0.5) * r * 1.4, cy + (hash(i, 60 + q + k) - 0.5) * r * 1.3, 1.1, 0, TAU); g.fill();
      }
    }
  }
}

export function drawMountain(g: Ctx, i: number, x: number, y: number): void {
  const h = T * (0.85 + hash(i, 3) * 0.5), w = T * 1.2, px = x + T / 2 + (hash(i, 4) - 0.5) * 6, b = y + T * 0.98;
  g.fillStyle = '#a3abb3'; g.beginPath(); g.moveTo(px - w / 2, b); g.lineTo(px, b - h); g.lineTo(px, b); g.fill();
  g.fillStyle = '#7c858f'; g.beginPath(); g.moveTo(px, b - h); g.lineTo(px + w / 2, b); g.lineTo(px, b); g.fill();
  g.fillStyle = '#fbfdff';
  g.beginPath();
  g.moveTo(px - w * 0.17, b - h * 0.66); g.lineTo(px, b - h); g.lineTo(px + w * 0.17, b - h * 0.66);
  g.lineTo(px + w * 0.08, b - h * 0.6); g.lineTo(px, b - h * 0.68); g.lineTo(px - w * 0.08, b - h * 0.6);
  g.fill();
}

/** Ground, meadow details and water for the given tiles. */
export function drawGround(g: Ctx, game: Game, tiles: number[], se: number, P: SeasonPalette): void {
  const S = game.s;
  for (const i of tiles) {
    const x = (i % S.cols) * T, y = Math.floor(i / S.cols) * T;
    g.fillStyle = S.ter[i] === TER.WATER ? P.water : S.ter[i] === TER.ROCK ? P.rock : P.g[hash(i, 99) < 0.5 ? 0 : 1];
    g.fillRect(x, y, T + 0.6, T + 0.6);
  }
  g.lineCap = 'round';
  for (const i of tiles) {
    if (S.ter[i] === TER.WATER || S.ter[i] === TER.ROCK || S.road[i] || game.bld[i] >= 0) continue;
    const x = (i % S.cols) * T, y = Math.floor(i / S.cols) * T;
    g.strokeStyle = P.tuft; g.lineWidth = 1;
    g.beginPath();
    for (let q = 0; q < 3; q++) {
      const px = x + 4 + hash(i, q) * 24, py = y + 6 + hash(i, q + 5) * 22;
      g.moveTo(px - 1.5, py); g.lineTo(px - 0.5, py - 2.5); g.moveTo(px + 1, py); g.lineTo(px + 0.5, py - 3);
    }
    g.stroke();
    for (let q = 0; q < 2; q++) {
      if (hash(i, q + 11) >= 0.35) continue;
      g.fillStyle = P.acc[Math.floor(hash(i, q + 13) * P.acc.length)];
      g.beginPath(); g.arc(x + 4 + hash(i, q + 15) * 24, y + 4 + hash(i, q + 17) * 24, 1.2, 0, TAU); g.fill();
    }
  }
  for (const i of tiles) {
    if (S.ter[i] !== TER.WATER) continue;
    const x = (i % S.cols) * T, y = Math.floor(i / S.cols) * T;
    g.fillStyle = P.shore;
    for (let d = 0; d < 4; d++) {
      const j = game.nb(i, d);
      if (j < 0 || S.ter[j] === TER.WATER) continue;
      if (d === 0) g.fillRect(x, y, T, 2.5);
      if (d === 1) g.fillRect(x + T - 2.5, y, 2.5, T);
      if (d === 2) g.fillRect(x, y + T - 2.5, T, 2.5);
      if (d === 3) g.fillRect(x, y, 2.5, T);
    }
    if (se < 2 && !S.road[i] && hash(i, 40) < 0.14) {
      const px = x + 8 + hash(i, 41) * 16, py = y + 8 + hash(i, 42) * 16;
      g.fillStyle = '#5aa457';
      g.beginPath(); g.moveTo(px, py); g.arc(px, py, 2.8, 0.5, TAU - 0.1); g.closePath(); g.fill();
    }
  }
}

/** All road layers for the given tiles, in the right order so neighbours blend. */
export function drawRoads(g: Ctx, game: Game, tiles: number[], se: number): void {
  const S = game.s, curb = se === 3 ? '#f7fafc' : '#ebe5d6';
  const arms = (i: number, w: number, col: string, m: number) => {
    const x = (i % S.cols) * T + T / 2, y = Math.floor(i / S.cols) * T + T / 2, h = w / 2, L = T / 2 + 0.4;
    g.fillStyle = col;
    g.beginPath(); g.arc(x, y, h, 0, TAU); g.fill();
    if (m & 1) g.fillRect(x - h, y - L, w, L);
    if (m & 2) g.fillRect(x, y - h, L, w);
    if (m & 4) g.fillRect(x - h, y, w, L);
    if (m & 8) g.fillRect(x - L, y - h, L, w);
  };
  const roads = tiles.filter((i) => S.road[i]);
  for (const i of roads) {
    if (S.ter[i] !== TER.WATER) continue;
    g.save(); g.translate(2, 2.5); arms(i, RW + 8, 'rgba(10,40,70,.25)', S.conn[i]); g.restore();
    arms(i, RW + 8, '#7b5b40', S.conn[i]);
    arms(i, RW + 5, '#b38c63', S.conn[i]);
  }
  for (const i of roads) if (S.ter[i] !== TER.WATER) arms(i, RW + 4, curb, S.conn[i]);
  g.fillStyle = se === 3 ? '#e6e2da' : '#cdb994';
  for (const i of roads) {
    const dm = game.drive[i];
    if (!dm) continue;
    const x = (i % S.cols) * T + T / 2, y = Math.floor(i / S.cols) * T + T / 2, w = RW * 0.62, L = T / 2 + 5;
    for (let d = 0; d < 4; d++) {
      if (!((dm >> d) & 1)) continue;
      if (d === 0) g.fillRect(x - w / 2, y - L, w, L);
      if (d === 1) g.fillRect(x, y - w / 2, L, w);
      if (d === 2) g.fillRect(x - w / 2, y, w, L);
      if (d === 3) g.fillRect(x - L, y - w / 2, L, w);
    }
  }
  for (const i of roads) arms(i, RW, S.road[i] === ROAD.MAIN ? ASPHALT_MAIN : ASPHALT, S.conn[i]);
  // markings
  g.lineWidth = 1.1;
  for (const i of roads) {
    if (S.kind[i] || game.drive[i]) continue;
    const m = S.conn[i], x = (i % S.cols) * T, y = Math.floor(i / S.cols) * T;
    if (m !== 5 && m !== 10) continue;
    g.strokeStyle = 'rgba(250,246,235,.85)';
    g.setLineDash([4, 4]);
    g.beginPath();
    if (m === 5) { g.moveTo(x + T / 2, y + 2); g.lineTo(x + T / 2, y + T); } else { g.moveTo(x + 2, y + T / 2); g.lineTo(x + T, y + T / 2); }
    g.stroke();
    g.setLineDash([]);
    if (S.road[i] === ROAD.MAIN) {
      g.strokeStyle = 'rgba(250,246,235,.7)';
      g.lineWidth = 0.8;
      g.beginPath();
      const o = RW / 2 - 1.4;
      if (m === 5) { g.moveTo(x + T / 2 - o, y); g.lineTo(x + T / 2 - o, y + T); g.moveTo(x + T / 2 + o, y); g.lineTo(x + T / 2 + o, y + T); }
      else { g.moveTo(x, y + T / 2 - o); g.lineTo(x + T, y + T / 2 - o); g.moveTo(x, y + T / 2 + o); g.lineTo(x + T, y + T / 2 + o); }
      g.stroke();
      g.lineWidth = 1.1;
    }
  }
  for (const i of roads) {
    if (!S.kind[i]) continue;
    const x = (i % S.cols) * T + T / 2, y = Math.floor(i / S.cols) * T + T / 2, m = game.cm(i);
    if (S.kind[i] === KIND.ROUNDABOUT) {
      g.fillStyle = curb; g.beginPath(); g.arc(x, y, T * 0.5, 0, TAU); g.fill();
      g.fillStyle = S.road[i] === ROAD.MAIN ? ASPHALT_MAIN : ASPHALT; g.beginPath(); g.arc(x, y, T * 0.45, 0, TAU); g.fill();
      g.strokeStyle = 'rgba(250,246,235,.5)'; g.lineWidth = 0.7; g.setLineDash([2.5, 3]);
      g.beginPath(); g.arc(x, y, T * 0.3 + 4.6, 0, TAU); g.stroke(); g.setLineDash([]);
      g.fillStyle = se === 3 ? '#f3f7fa' : '#79b85a'; g.strokeStyle = '#ffffff'; g.lineWidth = 1.2;
      g.beginPath(); g.arc(x, y, T * 0.16, 0, TAU); g.fill(); g.stroke();
      if (se !== 3) {
        for (let q = 0; q < 3; q++) {
          g.fillStyle = ['#e5484d', '#ffd23f', '#ffffff'][q];
          g.beginPath(); g.arc(x + Math.cos(q * 2.1) * 2.2, y + Math.sin(q * 2.1) * 2.2, 1.1, 0, TAU); g.fill();
        }
      }
    } else {
      g.strokeStyle = 'rgba(250,246,235,.9)'; g.lineWidth = 1.4;
      for (let e = 0; e < 4; e++) {
        if (!((m >> e) & 1)) continue;
        const h = OPP(e), bx = x - T / 2 + MID[e][0] + DX[h] * 2, by = y - T / 2 + MID[e][1] + DY[h] * 2;
        g.beginPath();
        g.moveTo(bx - DY[h] * 0.6, by + DX[h] * 0.6);
        g.lineTo(bx - DY[h] * (RW / 2 - 0.5), by + DX[h] * (RW / 2 - 0.5));
        g.stroke();
      }
    }
  }
}

/** Where the headlight beam starts, measured forward from the vehicle centre. */
export const NOSE = { car: 4.5, truck: 7 } as const;

export function drawCar(g: Ctx, x: number, y: number, a: number, col: string, alpha: number): void {
  g.save();
  g.translate(x, y);
  g.rotate(a);
  g.globalAlpha = alpha;
  g.fillStyle = 'rgba(0,0,0,.22)'; rr(g, -4.4, -2.2, 10, 6, 2.2); g.fill();
  g.fillStyle = col; rr(g, -5, -3, 10, 6, 2.2); g.fill();
  g.fillStyle = '#253140'; rr(g, -2.8, -2.4, 5.4, 4.8, 1.2); g.fill();
  g.fillStyle = col; rr(g, -2, -1.9, 3, 3.8, 0.8); g.fill();
  g.fillStyle = 'rgba(255,255,255,.3)'; g.fillRect(-4.4, -2.6, 8, 1);
  g.restore();
}

export function drawTruck(g: Ctx, x: number, y: number, a: number, alpha: number): void {
  g.save();
  g.translate(x, y);
  g.rotate(a);
  g.globalAlpha = alpha;
  g.fillStyle = 'rgba(0,0,0,.22)'; rr(g, -6.8, -2.6, 15, 7, 1.6); g.fill();
  g.fillStyle = '#f4f1e8'; rr(g, -7.5, -3.4, 10.5, 6.8, 1.2); g.fill();
  g.fillStyle = '#d52b1e'; g.fillRect(-7, -0.6, 9.6, 1.2);
  g.fillStyle = SIGN_BLUE; rr(g, 3.2, -3.1, 4.4, 6.2, 1.4); g.fill();
  g.fillStyle = '#cfe7f7'; g.fillRect(5.6, -2.4, 1.4, 4.8);
  g.restore();
}

/** A soft headlight beam, 64×32, pointing right from its left edge; drawn additively at night. */
export function makeBeam(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 32;
  const g = c.getContext('2d')!, lg = g.createLinearGradient(0, 0, 64, 0);
  lg.addColorStop(0, 'rgba(255,236,170,1)');
  lg.addColorStop(1, 'rgba(255,236,170,0)');
  g.fillStyle = lg;
  g.beginPath(); g.moveTo(0, 12); g.lineTo(64, 0); g.lineTo(64, 32); g.lineTo(0, 20); g.closePath(); g.fill();
  return c;
}
