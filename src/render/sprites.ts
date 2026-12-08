import { isShop } from '../core/buildings';
import { KIND, LANE, OPP, QUARTER_SHAPES, ROAD, RW, SERVICES, T, TAU, TER, DX, DY, type BuildingType } from '../core/constants';
import type { Game } from '../core/game';
import { MID, TH } from '../core/geometry';
import { hash } from '../core/rng';
import type { Building, GameState, YearState } from '../core/types';
import {
  ASPHALT, ASPHALT_MAIN, ASPHALT_MAIN_YEAR, ASPHALT_YEAR, BAR_BG, CREAM, HOOK, MARCH, MARCH_LINE, PLANK, POLE, QUARTER,
  SHUTTER, SIGN_BLUE, SWISS_RED, WINDSCREEN, mix, rgba, shade, type SeasonPalette,
} from './palette';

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
    // an envelope in the post office colour, never Post yellow
    g.fillStyle = SERVICES.post.color; rr(g, -5.4, -3.6, 10.8, 7.4, 1); g.fill();
    g.strokeStyle = '#fff6df'; g.lineWidth = 0.9;
    g.beginPath(); g.moveTo(-5, -3.2); g.lineTo(0, 0.8); g.lineTo(5, -3.2); g.stroke();
  } else if (t === 'badi') {
    g.fillStyle = '#f59322'; g.beginPath(); g.arc(2.8, -2.8, 2, 0, TAU); g.fill();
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
  } else if (t === 'school') {
    // a pencil
    g.rotate(-0.75);
    g.fillStyle = '#f39a3b'; g.fillRect(-4.6, -1.7, 7.4, 3.4);
    g.fillStyle = '#ef8fa6'; rr(g, -6.4, -1.7, 2, 3.4, 0.7); g.fill();
    g.fillStyle = '#e8d3b0'; g.beginPath(); g.moveTo(2.8, -1.7); g.lineTo(6, 0); g.lineTo(2.8, 1.7); g.fill();
    g.fillStyle = '#3a3a3a'; g.beginPath(); g.moveTo(5, -0.55); g.lineTo(6, 0); g.lineTo(5, 0.55); g.fill();
    g.fillStyle = 'rgba(0,0,0,.15)'; g.fillRect(-4.6, 0.5, 7.4, 1.2);
  } else if (t === 'doctor') {
    // a rounded cross (teal: not the protected emblem)
    g.fillStyle = '#3fae9a';
    rr(g, -1.9, -5.4, 3.8, 10.8, 1.2); g.fill();
    rr(g, -5.4, -1.9, 10.8, 3.8, 1.2); g.fill();
    g.fillStyle = 'rgba(255,255,255,.35)'; g.fillRect(-1.2, -4.6, 1, 3);
  } else if (t === 'market') {
    // a basket of fruit and vegetables
    g.fillStyle = '#e5484d'; g.beginPath(); g.arc(-2.2, -0.6, 1.9, 0, TAU); g.fill();
    g.fillStyle = '#f39c34'; g.beginPath(); g.arc(1.2, -1.1, 1.8, 0, TAU); g.fill();
    g.fillStyle = '#5aa84a'; g.beginPath(); g.ellipse(3.4, -0.2, 1.4, 2.1, 0.5, 0, TAU); g.fill();
    g.strokeStyle = '#8a5a2b'; g.lineWidth = 1.1;
    g.beginPath(); g.arc(0, 0.2, 4.4, Math.PI * 1.1, Math.PI * 1.9); g.stroke();
    g.fillStyle = '#b07a3c'; g.beginPath(); g.moveTo(-5.6, 0.4); g.lineTo(5.6, 0.4); g.lineTo(4.2, 5.2); g.lineTo(-4.2, 5.2); g.closePath(); g.fill();
    g.strokeStyle = '#7d5326'; g.lineWidth = 0.7;
    g.beginPath(); g.moveTo(-4.9, 2.6); g.lineTo(4.9, 2.6); g.stroke();
  } else if (t === 'work') {
    // a briefcase
    g.fillStyle = '#7a5a3c'; rr(g, -5.6, -2.6, 11.2, 7.6, 1.4); g.fill();
    g.strokeStyle = '#7a5a3c'; g.lineWidth = 1.2; rr(g, -2.2, -4.8, 4.4, 2.8, 0.8); g.stroke();
    g.fillStyle = '#5c4129'; g.fillRect(-5.6, 0.4, 11.2, 1.1);
    g.fillStyle = '#e6c86e'; g.fillRect(-0.9, -0.1, 1.8, 2);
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

/** A pitched roof from x0 to x1 (eaves at yb, ridge at yt); snowy in winter. */
function roof(g: Ctx, x0: number, x1: number, yt: number, yb: number, c: string, se: number): void {
  const k = Math.min(6, (x1 - x0) * 0.22);
  g.fillStyle = c;
  g.beginPath(); g.moveTo(x0, yb); g.lineTo(x0 + k, yt); g.lineTo(x1 - k, yt); g.lineTo(x1, yb); g.closePath(); g.fill();
  g.fillStyle = shade(c, -0.2);
  g.beginPath(); g.moveTo(x0, yb); g.lineTo(x1, yb); g.lineTo(x1 - 1.3, yb - 2.4); g.lineTo(x0 + 1.3, yb - 2.4); g.fill();
  const h = yb - yt;
  if (se === 3) {
    g.fillStyle = '#fbfdff';
    const ys = yt + h * 0.48, n = Math.max(4, Math.round((x1 - x0) / 5));
    g.beginPath(); g.moveTo(x0 + k * 0.52, ys); g.lineTo(x0 + k, yt); g.lineTo(x1 - k, yt); g.lineTo(x1 - k * 0.52, ys);
    for (let q = 0; q <= n; q++) g.lineTo(x1 - k * 0.52 - (q * (x1 - x0 - k * 1.04)) / n, ys + (q % 2 ? 0.8 : -0.8));
    g.fill();
  } else {
    g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 1;
    g.beginPath(); g.moveTo(x0 + k + 0.6, yt + 0.7); g.lineTo(x1 - k - 0.6, yt + 0.7); g.stroke();
    // a hint of tiles
    g.strokeStyle = 'rgba(0,0,0,.07)'; g.lineWidth = 0.6;
    g.beginPath();
    for (let q = 1; q < 3; q++) { const y = yt + (h * q) / 3, d = (k * (y - yt)) / h; g.moveTo(x0 + k - d + 1, y); g.lineTo(x1 - k + d - 1, y); }
    g.stroke();
  }
}

/** Window rectangles of a building ([x, y, w, h] in world units), shared with the night lights. */
export function windowsOf(b: Building): [number, number, number, number][] {
  const x = b.x * T, y = b.y * T;
  if (b.t === 'house') {
    if (b.lvl >= 2) return [[x + 7, y + 11, 4, 4], [x + 14, y + 11, 4, 4], [x + 21, y + 11, 4, 4], [x + 7, y + 19.5, 4, 4], [x + 21, y + 19.5, 4, 4]];
    if (b.lvl === 1) return [[x + 6.5, y + 18.5, 4, 4], [x + 21.5, y + 18.5, 4, 4], [x + 26, y + 20.5, 2.6, 3]];
    return [[x + 8.5, y + 18.5, 4, 4], [x + 20, y + 18.5, 4, 4]];
  }
  if (b.t === 'school') return [[x + 4, y + 15, 3.5, 3.5], [x + 9, y + 15, 3.5, 3.5], [x + 4, y + 21.5, 3.5, 3.5], [x + 16, y + 15, 3.5, 3.5], [x + 16, y + 21.5, 3.5, 3.5]];
  if (b.t === 'doctor') return [[x + 5, y + 15, 5, 3.5], [x + 13.5, y + 15, 5, 3.5], [x + 22, y + 15, 5, 3.5], [x + 5, y + 22, 5, 3.5]];
  if (b.t === 'work') return [[x + 4.5, y + 19, 4, 3.5], [x + 10.5, y + 19, 4, 3.5], [x + 16.5, y + 19, 4, 3.5]];
  if (b.t === 'market') return [[x + 4, y + 22, 7, 4]];
  if (b.t === 'gate') return [];
  return [[x + 5, y + 21, 10, 5.5]];
}

function shadowBox(g: Ctx, x: number, y: number, w: number): void {
  g.fillStyle = 'rgba(30,45,20,.2)'; rr(g, x, y, w, 6, 3); g.fill();
}

function windows(g: Ctx, b: Building, col = '#bfe0f2'): void {
  g.fillStyle = col;
  for (const [x, y, w, h] of windowsOf(b)) g.fillRect(x, y, w, h);
  g.fillStyle = 'rgba(255,255,255,.45)';
  for (const [x, y, w] of windowsOf(b)) g.fillRect(x, y, w, 0.9);
}

export function drawHouse(g: Ctx, b: Building, se: number): void {
  const x = b.x * T, y = b.y * T, c = b.c, wall = se === 3 ? '#f8f5ee' : '#f6ebd6';
  if (b.lvl >= 2) {
    // a two-storey house
    shadowBox(g, x + 5, y + 25, 27);
    g.fillStyle = wall; rr(g, x + 4, y + 6, 24, 22.5, 1.5); g.fill();
    g.fillStyle = 'rgba(60,40,20,.08)'; g.fillRect(x + 4, y + 6, 24, 3); g.fillRect(x + 4, y + 17.3, 24, 0.8);
    windows(g, b);
    g.fillStyle = shade(c, -0.38); rr(g, x + 13.8, y + 20, 4.6, 8.5, 1.2); g.fill();
    // balcony
    g.fillStyle = shade(c, -0.45); g.fillRect(x + 12.6, y + 15.6, 7, 1);
    g.fillStyle = shade(c, -0.3); g.fillRect(x + 21, y - 5, 3.2, 6);
    roof(g, x + 1.5, x + 30.5, y - 4, y + 8, c, se);
    return;
  }
  if (b.lvl === 1) {
    // a bigger house with a side wing
    shadowBox(g, x + 4, y + 25, 28);
    g.fillStyle = shade(c, -0.15); rr(g, x + 24, y + 17, 6, 11.5, 1); g.fill();
    g.fillStyle = wall; rr(g, x + 25, y + 19.5, 4.6, 9, 1); g.fill();
    g.fillStyle = wall; rr(g, x + 3, y + 13, 23, 15.5, 1.5); g.fill();
    g.fillStyle = 'rgba(60,40,20,.08)'; g.fillRect(x + 3, y + 13, 23, 3);
    windows(g, b);
    g.fillStyle = shade(c, -0.38); rr(g, x + 12.4, y + 20.5, 4.6, 8, 1.2); g.fill();
    g.fillStyle = shade(c, -0.3); g.fillRect(x + 19.5, y + 1, 3.5, 6);
    roof(g, x + 0.5, x + 28.5, y + 3, y + 15, c, se);
    // dormer
    g.fillStyle = wall; g.fillRect(x + 11.5, y + 6.5, 6, 4.5);
    g.fillStyle = '#bfe0f2'; g.fillRect(x + 13, y + 7.6, 3, 2.6);
    g.fillStyle = shade(c, -0.1); g.beginPath(); g.moveTo(x + 10.8, y + 7); g.lineTo(x + 14.5, y + 4.6); g.lineTo(x + 18.2, y + 7); g.fill();
    return;
  }
  shadowBox(g, x + 7, y + 25, 24);
  g.fillStyle = wall; rr(g, x + 6, y + 14, 20, 14.5, 1.5); g.fill();
  g.fillStyle = 'rgba(60,40,20,.08)'; g.fillRect(x + 6, y + 14, 20, 3);
  g.fillStyle = shade(c, -0.38); rr(g, x + 14, y + 20.5, 4.6, 8, 1.2); g.fill();
  windows(g, b);
  g.fillStyle = shade(c, -0.3); g.fillRect(x + 20.5, y + 3, 3.5, 6);
  roof(g, x + 3, x + 29, y + 5, y + 16, c, se);
}

/** Little gold stars for the extensions a building got. */
function levelStars(g: Ctx, b: Building): void {
  for (let k = 0; k < b.lvl; k++) {
    const cx = b.x * T + 4.5 + k * 5.5, cy = b.y * T + 28.5;
    g.fillStyle = '#e8a04a'; g.strokeStyle = '#8a6a10'; g.lineWidth = 0.6;
    g.beginPath();
    for (let q = 0; q < 10; q++) {
      const r = q % 2 ? 1.1 : 2.6, a = -Math.PI / 2 + (q * Math.PI) / 5;
      g.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
    }
    g.closePath(); g.fill(); g.stroke();
  }
}

function lot(g: Ctx, b: Building, se: number, col = '#ece2cc'): void {
  const x = b.x * T, y = b.y * T;
  g.fillStyle = se === 3 ? '#f4f1ea' : col; rr(g, x + 0.5, y + 0.5, T - 1, T - 1, 6); g.fill();
  g.strokeStyle = 'rgba(120,100,70,.25)'; g.lineWidth = 1; g.stroke();
}

function sign(g: Ctx, t: BuildingType, x: number, y: number, r: number, c: string): void {
  g.fillStyle = '#ffffff'; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
  g.strokeStyle = c; g.lineWidth = r * 0.26; g.stroke();
  icon(g, t, x, y, r * 0.77);
}

export function drawShop(g: Ctx, b: Building, se: number, c = SERVICES[b.t as keyof typeof SERVICES].color): void {
  const x = b.x * T, y = b.y * T, sw = 28 / 7;
  lot(g, b, se);
  g.fillStyle = 'rgba(30,45,20,.22)'; rr(g, x + 4, y + 26.5, 27, 4.5, 2.5); g.fill();
  g.fillStyle = se === 3 ? '#fbf8f2' : '#f7eedd'; rr(g, x + 2, y + 15, 28, 14, 1.5); g.fill();
  windows(g, b);
  g.fillStyle = shade(c, -0.42); rr(g, x + 19, y + 21, 6.5, 8, 1.2); g.fill();
  g.fillStyle = c; rr(g, x + 1, y + 9, 30, 7, 2); g.fill();
  if (se === 3) { g.fillStyle = '#fbfdff'; rr(g, x + 1, y + 9, 30, 3, 1.5); g.fill(); }
  for (let k = 0; k < 7; k++) {
    g.fillStyle = k % 2 ? '#fffaf0' : shade(c, -0.12);
    g.fillRect(x + 2 + k * sw, y + 16, sw + 0.3, 3);
    g.beginPath(); g.arc(x + 2 + k * sw + sw / 2, y + 18.8, sw / 2, 0, Math.PI); g.fill();
  }
  if (b.lvl >= 1) {
    // flower boxes and a bench out front
    g.fillStyle = '#8a5a3c'; g.fillRect(x + 4.5, y + 27, 9, 1.6);
    for (let k = 0; k < 4; k++) { g.fillStyle = ['#e5484d', '#f39a3b', '#f7b5cb', '#ffffff'][k]; g.beginPath(); g.arc(x + 5.8 + k * 2.2, y + 26.6, 0.9, 0, TAU); g.fill(); }
  }
  sign(g, b.t, x + 16, y + 7.5, 8.6, c);
  levelStars(g, b);
}

export function drawSchool(g: Ctx, b: Building, se: number, c = SERVICES.school.color): void {
  const x = b.x * T, y = b.y * T, wall = se === 3 ? '#fbf8f2' : '#f3e6cf';
  lot(g, b, se, '#e4dcc8');
  // schoolyard with a painted court
  g.fillStyle = se === 3 ? '#e9edf0' : '#b9bcc0'; rr(g, x + 22, y + 13, 9, 17, 1.5); g.fill();
  g.strokeStyle = '#ffffff'; g.lineWidth = 0.6; g.beginPath(); g.arc(x + 26.5, y + 21.5, 2.6, 0, TAU); g.stroke();
  g.beginPath(); g.moveTo(x + 22, y + 21.5); g.lineTo(x + 31, y + 21.5); g.stroke();
  shadowBox(g, x + 3, y + 25, 20);
  g.fillStyle = wall; rr(g, x + 2, y + 11, 19.5, 18, 1.2); g.fill();
  windows(g, b);
  g.fillStyle = shade(c, -0.4); rr(g, x + 9.2, y + 22, 4.4, 7, 1); g.fill();
  roof(g, x + 0.8, x + 22.7, y + 3.5, y + 12.5, c, se);
  // little bell tower
  g.fillStyle = wall; g.fillRect(x + 9.2, y - 1, 4.6, 6);
  g.fillStyle = '#3b3b3b'; g.beginPath(); g.arc(x + 11.5, y + 1.8, 1.2, 0, TAU); g.fill();
  g.fillStyle = shade(c, -0.15); g.beginPath(); g.moveTo(x + 8.4, y - 0.8); g.lineTo(x + 11.5, y - 5.5); g.lineTo(x + 14.6, y - 0.8); g.fill();
  sign(g, 'school', x + 26.5, y + 7, 5.6, c);
  levelStars(g, b);
}

export function drawDoctor(g: Ctx, b: Building, se: number, c = SERVICES.doctor.color): void {
  const x = b.x * T, y = b.y * T;
  lot(g, b, se, '#e3e6df');
  shadowBox(g, x + 4, y + 25, 27);
  g.fillStyle = se === 3 ? '#ffffff' : '#fbfbf8'; rr(g, x + 3, y + 10, 26, 19, 1.5); g.fill();
  g.fillStyle = shade(c, 0.55); g.fillRect(x + 3, y + 20, 26, 1.4);
  windows(g, b);
  // entrance canopy
  g.fillStyle = c; rr(g, x + 17, y + 21.5, 10, 2.2, 0.8); g.fill();
  g.fillStyle = '#9bd3e6'; g.fillRect(x + 19, y + 23.7, 6, 5.3);
  // flat roof
  g.fillStyle = se === 3 ? '#f6f9fb' : '#cfd6dc'; rr(g, x + 2, y + 6, 28, 5, 1.2); g.fill();
  g.fillStyle = 'rgba(0,0,0,.12)'; g.fillRect(x + 5, y + 7.2, 4, 2.4);
  sign(g, 'doctor', x + 16, y + 6.5, 6.6, c);
  levelStars(g, b);
}

export function drawMarket(g: Ctx, b: Building, se: number, c = SERVICES.market.color): void {
  const x = b.x * T, y = b.y * T;
  lot(g, b, se, '#eadfc4');
  shadowBox(g, x + 3, y + 25, 28);
  g.fillStyle = se === 3 ? '#fbf8f2' : '#f2e3c5'; rr(g, x + 2, y + 13, 28, 16, 1.4); g.fill();
  windows(g, b);
  g.fillStyle = shade(c, -0.45); rr(g, x + 13.5, y + 21, 5, 8, 1); g.fill();
  // three stalls with striped awnings
  const cols = [c, '#2f8fd8', '#5c9a45'];
  for (let k = 0; k < 3; k++) {
    const sx = x + 1.5 + k * 9.8;
    for (let q = 0; q < 4; q++) { g.fillStyle = q % 2 ? '#fffaf0' : cols[k]; g.fillRect(sx + q * 2.25, y + 9.5, 2.3, 5); }
    if (se === 3) { g.fillStyle = '#fbfdff'; g.fillRect(sx, y + 9.5, 9, 1.6); }
  }
  // crates of fruit
  for (let k = 0; k < 3; k++) {
    const cx = x + 22 + k * 3.2;
    g.fillStyle = '#b07a3c'; g.fillRect(cx - 1.4, y + 25.5, 2.8, 2.6);
    g.fillStyle = ['#e5484d', '#f39c34', '#5aa84a'][k]; g.beginPath(); g.arc(cx, y + 25.3, 1.2, 0, TAU); g.fill();
  }
  sign(g, 'market', x + 16, y + 6, 6, c);
  levelStars(g, b);
}

export function drawWork(g: Ctx, b: Building, se: number): void {
  const x = b.x * T, y = b.y * T, c = b.c || '#7a8796';
  lot(g, b, se, '#dad6cb');
  shadowBox(g, x + 3, y + 25, 28);
  g.fillStyle = se === 3 ? '#eef1f4' : '#aab4bf'; rr(g, x + 2, y + 12, 28, 17, 1.2); g.fill();
  windows(g, b, '#cfe4f2');
  g.fillStyle = '#5b6672'; rr(g, x + 22.5, y + 19.5, 6, 9.5, 0.8); g.fill();
  g.strokeStyle = 'rgba(255,255,255,.4)'; g.lineWidth = 0.5;
  g.beginPath(); for (let q = 1; q < 4; q++) { g.moveTo(x + 22.5, y + 19.5 + q * 2.3); g.lineTo(x + 28.5, y + 19.5 + q * 2.3); } g.stroke();
  // sawtooth roof with skylights
  for (let k = 0; k < 4; k++) {
    const sx = x + 2 + k * 7;
    g.fillStyle = se === 3 ? '#fbfdff' : shade(c, -0.05);
    g.beginPath(); g.moveTo(sx, y + 13); g.lineTo(sx + 7, y + 13); g.lineTo(sx + 7, y + 6); g.closePath(); g.fill();
    g.fillStyle = '#9fd0ec'; g.beginPath(); g.moveTo(sx, y + 13); g.lineTo(sx + 1.6, y + 13); g.lineTo(sx + 1.6, y + 7.6); g.lineTo(sx, y + 8.4); g.fill();
  }
  // chimney
  g.fillStyle = '#b5523b'; g.fillRect(x + 26.5, y - 2, 3, 11);
  g.fillStyle = '#e8e2d6'; g.fillRect(x + 26.5, y + 0.5, 3, 1.2);
  sign(g, 'work', x + 6.5, y + 5.5, 5, c);
  levelStars(g, b);
}

/** Any building on its tile. In the Dorfjahr homes are chalets and destinations wear their quarter's colour and emblem. */
export function drawBuilding(g: Ctx, game: Game, b: Building, se: number): void {
  const year = game.s.mode === 'year' && b.q >= 0, c = year ? quarterStyle(b.q).color : undefined;
  switch (b.t) {
    case 'house': if (year) drawChalet(g, b, se); else drawHouse(g, b, se); break;
    case 'gate': drawGate(g, game, b, se); break;
    case 'school': drawSchool(g, b, se, c); break;
    case 'doctor': drawDoctor(g, b, se, c); break;
    case 'market': drawMarket(g, b, se, c); break;
    case 'work': drawWork(g, b, se); break;
    default: drawShop(g, b, se, c);
  }
  if (year && isShop(b.t)) badge(g, b.q, b.x * T + SEAL.x, b.y * T + SEAL.y, SEAL.r);
}

/** Town entrance: the cantonal road leaving the map plus a blue place-name sign. */
export function drawGate(g: Ctx, game: Game, b: Building, se: number): void {
  const x = b.x * T, y = b.y * T, d = game.gateDir(b), horiz = d === 1 || d === 3;
  const curb = se === 3 ? '#f7fafc' : '#ebe5d6';
  g.fillStyle = curb;
  if (horiz) g.fillRect(x, y + T / 2 - RW / 2 - 2, T, RW + 4); else g.fillRect(x + T / 2 - RW / 2 - 2, y, RW + 4, T);
  g.fillStyle = game.s.mode === 'year' ? ASPHALT_MAIN_YEAR : ASPHALT_MAIN;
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

export function drawMountain(g: Ctx, i: number, x: number, y: number, scale = 1): void {
  const h = T * (0.85 + hash(i, 3) * 0.5) * scale, w = T * 1.2 * Math.sqrt(scale), px = x + T / 2 + (hash(i, 4) - 0.5) * 6, b = y + T * 0.98;
  g.fillStyle = '#a3abb3'; g.beginPath(); g.moveTo(px - w / 2, b); g.lineTo(px, b - h); g.lineTo(px, b); g.fill();
  g.fillStyle = '#7c858f'; g.beginPath(); g.moveTo(px, b - h); g.lineTo(px + w / 2, b); g.lineTo(px, b); g.fill();
  g.fillStyle = '#fbfdff';
  g.beginPath();
  g.moveTo(px - w * 0.17, b - h * 0.66); g.lineTo(px, b - h); g.lineTo(px + w * 0.17, b - h * 0.66);
  g.lineTo(px + w * 0.08, b - h * 0.6); g.lineTo(px, b - h * 0.68); g.lineTo(px - w * 0.08, b - h * 0.6);
  g.fill();
}

/** Smooth value noise over a coarse lattice (0–1), for soft meadow patches. */
function noise(x: number, y: number, cell: number, seed: number): number {
  const gx = x / cell, gy = y / cell, ix = Math.floor(gx), iy = Math.floor(gy);
  const fx = gx - ix, fy = gy - iy, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const h = (a: number, b: number) => hash((b + 50) * 1031 + a + 50, seed);
  const top = h(ix, iy) + (h(ix + 1, iy) - h(ix, iy)) * sx, bot = h(ix, iy + 1) + (h(ix + 1, iy + 1) - h(ix, iy + 1)) * sx;
  return top + (bot - top) * sy;
}

/** Meadow colour at a point (world units). */
function grassAt(P: SeasonPalette, x: number, y: number): string {
  const n = noise(x / T, y / T, 3.2, 7) * 0.75 + noise(x / T, y / T, 1.1, 9) * 0.25;
  return mix(P.g[0], P.g[1], n) as string;
}

/** Ground, meadow details, parks and water for the given tiles. */
export function drawGround(g: Ctx, game: Game, tiles: number[], se: number, P: SeasonPalette): void {
  const S = game.s, H = T / 2;
  for (const i of tiles) {
    const x = (i % S.cols) * T, y = Math.floor(i / S.cols) * T, t = S.ter[i];
    if (t === TER.WATER) {
      // one flat colour: the light strip along the shore is the cue for depth (a darker fill per tile
      // inside a lake made square blocks and steps)
      g.fillStyle = P.water;
      g.fillRect(x, y, T + 0.6, T + 0.6);
    } else if (t === TER.ROCK) {
      g.fillStyle = P.rock;
      g.fillRect(x, y, T + 0.6, T + 0.6);
    } else if (t === TER.PARK) {
      g.fillStyle = P.park;
      g.fillRect(x, y, T + 0.6, T + 0.6);
    } else {
      // four soft patches per tile
      for (let q = 0; q < 4; q++) {
        const px = x + (q & 1) * H, py = y + (q >> 1) * H;
        g.fillStyle = grassAt(P, px + H / 2, py + H / 2);
        g.fillRect(px, py, H + 0.6, H + 0.6);
      }
    }
  }
  g.lineCap = 'round';
  for (const i of tiles) {
    if (S.ter[i] !== TER.GRASS && S.ter[i] !== TER.TREE) continue;
    if (S.road[i] || S.rail[i] || game.bld[i] >= 0) continue;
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
  for (const i of tiles) if (S.ter[i] === TER.PARK) drawParkGround(g, game, i, se, P);
  for (const i of tiles) {
    if (S.ter[i] !== TER.WATER) continue;
    const x = (i % S.cols) * T, y = Math.floor(i / S.cols) * T;
    const land = [0, 1, 2, 3].map((d) => { const j = game.nb(i, d); return j >= 0 && S.ter[j] !== TER.WATER; });
    // shallow water and the shore along the land
    for (let d = 0; d < 4; d++) {
      if (!land[d]) continue;
      g.fillStyle = 'rgba(255,255,255,.13)';
      if (d === 0) g.fillRect(x, y, T, 6);
      if (d === 1) g.fillRect(x + T - 6, y, 6, T);
      if (d === 2) g.fillRect(x, y + T - 6, T, 6);
      if (d === 3) g.fillRect(x, y, 6, T);
      g.fillStyle = P.shore;
      if (d === 0) g.fillRect(x, y, T, 2.5);
      if (d === 1) g.fillRect(x + T - 2.5, y, 2.5, T);
      if (d === 2) g.fillRect(x, y + T - 2.5, T, 2.5);
      if (d === 3) g.fillRect(x, y, 2.5, T);
    }
    // round off corners where land is on two sides
    const r = 10;
    for (let c = 0; c < 4; c++) {
      const d1 = c, d2 = (c + 1) & 3;
      if (!land[d1] || !land[d2] || S.road[i] || S.rail[i]) continue;
      const kx = c === 0 || c === 1 ? T : 0, ky = c === 1 || c === 2 ? T : 0;
      const ox = x + (kx ? T - r : r), oy = y + (ky ? T - r : r), a0 = TH[d1], a1 = a0 + Math.PI / 2;
      g.fillStyle = S.ter[game.nb(i, d1)] === TER.PARK ? P.park : grassAt(P, x + kx, y + ky);
      g.beginPath();
      g.moveTo(x + kx, y + ky);
      g.lineTo(ox + Math.cos(a0) * r, oy + Math.sin(a0) * r);
      g.arc(ox, oy, r, a0, a1);
      g.closePath();
      g.fill();
      g.strokeStyle = P.shore; g.lineWidth = 2.5;
      g.beginPath(); g.arc(ox, oy, r - 1.2, a0, a1); g.stroke();
    }
    if (se < 2 && !S.road[i] && !S.rail[i] && hash(i, 40) < 0.14) {
      const px = x + 8 + hash(i, 41) * 16, py = y + 8 + hash(i, 42) * 16;
      g.fillStyle = '#5aa457';
      g.beginPath(); g.moveTo(px, py); g.arc(px, py, 2.8, 0.5, TAU - 0.1); g.closePath(); g.fill();
    }
  }
}

/** Park lawn: gravel paths to neighbouring parks and streets, a hedge along the rest, and a feature in the middle. */
function drawParkGround(g: Ctx, game: Game, i: number, se: number, P: SeasonPalette): void {
  const S = game.s, x = (i % S.cols) * T, y = Math.floor(i / S.cols) * T, cx = x + T / 2, cy = y + T / 2;
  let m = 0;
  for (let d = 0; d < 4; d++) {
    const j = game.nb(i, d);
    if (j >= 0 && (S.ter[j] === TER.PARK || S.road[j])) m |= 1 << d;
  }
  // hedge
  g.strokeStyle = se === 3 ? '#d4ddd6' : shade(P.park, -0.25); g.lineWidth = 2.2;
  g.beginPath();
  for (let d = 0; d < 4; d++) {
    if ((m >> d) & 1) continue;
    const j = game.nb(i, d);
    if (j >= 0 && S.ter[j] === TER.WATER) continue;
    if (d === 0) { g.moveTo(x + 1.5, y + 1.5); g.lineTo(x + T - 1.5, y + 1.5); }
    if (d === 1) { g.moveTo(x + T - 1.5, y + 1.5); g.lineTo(x + T - 1.5, y + T - 1.5); }
    if (d === 2) { g.moveTo(x + 1.5, y + T - 1.5); g.lineTo(x + T - 1.5, y + T - 1.5); }
    if (d === 3) { g.moveTo(x + 1.5, y + 1.5); g.lineTo(x + 1.5, y + T - 1.5); }
  }
  g.stroke();
  // paths
  g.strokeStyle = P.path; g.lineWidth = 3.4; g.lineCap = 'round';
  g.beginPath();
  for (let d = 0; d < 4; d++) {
    if (!((m >> d) & 1)) continue;
    g.moveTo(cx + DX[d] * 8, cy + DY[d] * 8); g.lineTo(cx + DX[d] * T / 2, cy + DY[d] * T / 2);
  }
  g.stroke();
  g.beginPath(); g.arc(cx, cy, 8, 0, TAU); g.stroke();
  const v = Math.floor(hash(i, 31) * 4);
  if (v === 0) {
    // pond (frozen in winter)
    g.fillStyle = se === 3 ? '#dceefa' : P.water; g.beginPath(); g.ellipse(cx, cy, 5.6, 4.4, 0.3, 0, TAU); g.fill();
    g.strokeStyle = P.shore; g.lineWidth = 1; g.stroke();
    if (se < 3) { g.fillStyle = '#ffffff'; g.beginPath(); g.ellipse(cx + 1.5, cy - 0.5, 1.4, 0.9, 0, 0, TAU); g.fill(); g.fillStyle = '#f39a3b'; g.fillRect(cx + 2.7, cy - 0.8, 0.9, 0.5); }
  } else if (v === 1) {
    // fountain
    g.fillStyle = '#cfc8bb'; g.beginPath(); g.arc(cx, cy, 5.4, 0, TAU); g.fill();
    g.fillStyle = se === 3 ? '#e7f2f8' : '#6fbbe8'; g.beginPath(); g.arc(cx, cy, 4, 0, TAU); g.fill();
    g.fillStyle = '#cfc8bb'; g.beginPath(); g.arc(cx, cy, 1.3, 0, TAU); g.fill();
    if (se < 3) { g.fillStyle = 'rgba(255,255,255,.85)'; for (let q = 0; q < 5; q++) { g.beginPath(); g.arc(cx + Math.cos(q * 1.26) * 2.4, cy + Math.sin(q * 1.26) * 2.4, 0.5, 0, TAU); g.fill(); } }
  } else if (v === 2) {
    // flower bed
    g.fillStyle = se === 3 ? '#eef2f4' : '#8a6a4a'; g.beginPath(); g.arc(cx, cy, 5.2, 0, TAU); g.fill();
    if (se < 3) for (let q = 0; q < 9; q++) {
      g.fillStyle = (se === 2 ? ['#e68a2e', '#d4552f', '#c99a3a'] : ['#e5484d', '#f39a3b', '#f7b5cb', '#ffffff', '#8b5cf6'])[q % (se === 2 ? 3 : 5)];
      const a = q * 2.4, r = q === 0 ? 0 : 1.6 + (q % 3) * 1.1;
      g.beginPath(); g.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 1.05, 0, TAU); g.fill();
    }
  } else {
    // playground: sand pit and a slide
    g.fillStyle = se === 3 ? '#f2f4f6' : '#ecd9a3'; rr(g, cx - 5, cy - 4.5, 10, 9, 2); g.fill();
    g.fillStyle = '#e5484d'; g.fillRect(cx - 3.8, cy - 3.2, 1.6, 6.4);
    g.fillStyle = '#2f8fd8'; g.fillRect(cx - 2.2, cy - 1, 6, 2);
    g.fillStyle = '#f39a3b'; g.beginPath(); g.arc(cx + 2.4, cy - 2.6, 1, 0, TAU); g.fill();
  }
}

/** Trees and a bench in a park (stand-up objects). */
export function drawParkStand(g: Ctx, i: number, x: number, y: number, se: number, P: SeasonPalette): [number, () => void][] {
  const out: [number, () => void][] = [];
  const corners: [number, number][] = [[x + 6.5, y + 11], [x + 25.5, y + 11], [x + 6.5, y + 29], [x + 25.5, y + 29]];
  const a = Math.floor(hash(i, 33) * 4), b = (a + 1 + Math.floor(hash(i, 34) * 3)) & 3;
  for (const k of [a, b]) {
    const [px, py] = corners[k];
    out.push([py, () => roundTree(g, i * 4 + k, px, py, 12 + hash(i, 35 + k) * 4, se, P)]);
  }
  const bx = x + T / 2 + 9.5, by = y + T / 2 + 1;
  out.push([by + 2, () => {
    g.fillStyle = 'rgba(0,0,0,.15)'; g.fillRect(bx - 0.6, by - 3, 3, 6.6);
    g.fillStyle = '#8a5a3c'; g.fillRect(bx - 1, by - 3.4, 2.6, 6.4);
    g.fillStyle = '#6b4329'; g.fillRect(bx + 1.2, by - 3.4, 0.8, 6.4);
    if (se === 3) { g.fillStyle = '#ffffff'; g.fillRect(bx - 1, by - 3.4, 2.6, 1.2); }
  }]);
  return out;
}

/** A small round deciduous tree (parks). */
function roundTree(g: Ctx, k: number, x: number, y: number, sz: number, se: number, P: SeasonPalette): void {
  g.fillStyle = 'rgba(20,40,10,.18)'; g.beginPath(); g.ellipse(x + 2.5, y, sz * 0.4, sz * 0.15, 0, 0, TAU); g.fill();
  g.fillStyle = '#7a5537'; g.fillRect(x - 1, y - sz * 0.3, 2, sz * 0.3);
  if (se === 3) {
    g.strokeStyle = '#6d4c33'; g.lineWidth = 1.1;
    g.beginPath(); g.moveTo(x, y - sz * 0.3); g.lineTo(x, y - sz * 0.9); g.moveTo(x, y - sz * 0.55); g.lineTo(x - sz * 0.24, y - sz * 0.82); g.moveTo(x, y - sz * 0.62); g.lineTo(x + sz * 0.25, y - sz * 0.88); g.stroke();
    return;
  }
  const r = sz * 0.38, cy = y - sz * 0.62, col = P.leaf[Math.floor(hash(k, 8) * P.leaf.length)];
  g.fillStyle = shade(col, -0.16); g.beginPath(); g.arc(x + r * 0.15, cy + r * 0.12, r, 0, TAU); g.fill();
  g.fillStyle = col; g.beginPath(); g.arc(x - r * 0.08, cy - r * 0.05, r * 0.88, 0, TAU); g.fill();
  g.fillStyle = 'rgba(255,255,255,.2)'; g.beginPath(); g.arc(x - r * 0.36, cy - r * 0.36, r * 0.36, 0, TAU); g.fill();
}

/** A road or railway through rock: a rocky hill over it with a portal where it comes out. */
export function drawTunnel(g: Ctx, game: Game, i: number, x: number, y: number, se: number): void {
  const S = game.s, snow = se === 3;
  g.fillStyle = 'rgba(30,35,40,.25)'; rr(g, x + 1, y + 4, T, T - 2, 10); g.fill();
  g.fillStyle = snow ? '#e8eef2' : '#a3abb3'; rr(g, x - 0.5, y + 1, T + 1, T - 1.5, 10); g.fill();
  g.fillStyle = snow ? '#d3dce2' : '#8b949d'; rr(g, x + T / 2, y + 1, T / 2 + 0.5, T - 1.5, 10); g.fill();
  g.fillStyle = snow ? '#ffffff' : 'rgba(255,255,255,.18)'; g.beginPath(); g.ellipse(x + T / 2 - 3, y + 9, 8, 4, -0.2, 0, TAU); g.fill();
  if (hash(i, 5) < 0.5) drawMountain(g, i, x, y - 6, 0.6);
  for (let d = 0; d < 4; d++) {
    const road = S.road[i] && (S.conn[i] >> d) & 1, rail = S.rail[i] && (S.rconn[i] >> d) & 1;
    if (!road && !rail) continue;
    const j = game.nb(i, d);
    if (j >= 0 && S.ter[j] === TER.ROCK) continue;
    const w = road ? RW + 5 : LANE * 2 + 9, mx = x + MID[d][0], my = y + MID[d][1], horiz = d === 1 || d === 3;
    const depth = 6, ix = d === 1 ? mx - depth : d === 3 ? mx : mx - w / 2, iy = d === 2 ? my - depth : d === 0 ? my : my - w / 2;
    g.fillStyle = '#d6d1c6';
    if (horiz) g.fillRect(ix - 1, iy - 2, depth + 1, w + 4); else g.fillRect(ix - 2, iy - 1, w + 4, depth + 1);
    g.fillStyle = '#1e2228';
    if (horiz) g.fillRect(ix + (d === 1 ? 0 : 1), iy, depth - 1, w); else g.fillRect(ix, iy + (d === 2 ? 0 : 1), w, depth - 1);
  }
}

/** All road layers for the given tiles, in the right order so neighbours blend. */
export function drawRoads(g: Ctx, game: Game, tiles: number[], se: number): void {
  const S = game.s, curb = se === 3 ? '#f7fafc' : '#ebe5d6';
  const [local, main] = S.mode === 'year' ? [ASPHALT_YEAR, ASPHALT_MAIN_YEAR] : [ASPHALT, ASPHALT_MAIN];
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
  for (const i of roads) arms(i, RW, S.road[i] === ROAD.MAIN ? main : local, S.conn[i]);
  // markings
  g.lineWidth = 1.1;
  for (const i of roads) {
    if ((S.kind[i] && S.kind[i] !== KIND.UNDER) || game.drive[i]) continue;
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
    if (!S.kind[i] || S.kind[i] === KIND.UNDER) continue;
    const x = (i % S.cols) * T + T / 2, y = Math.floor(i / S.cols) * T + T / 2, m = game.cm(i);
    if (S.kind[i] === KIND.ROUNDABOUT) {
      g.fillStyle = curb; g.beginPath(); g.arc(x, y, T * 0.5, 0, TAU); g.fill();
      g.fillStyle = S.road[i] === ROAD.MAIN ? main : local; g.beginPath(); g.arc(x, y, T * 0.45, 0, TAU); g.fill();
      g.strokeStyle = 'rgba(250,246,235,.5)'; g.lineWidth = 0.7; g.setLineDash([2.5, 3]);
      g.beginPath(); g.arc(x, y, T * 0.3 + 4.6, 0, TAU); g.stroke(); g.setLineDash([]);
      g.fillStyle = se === 3 ? '#f3f7fa' : '#79b85a'; g.strokeStyle = '#ffffff'; g.lineWidth = 1.2;
      g.beginPath(); g.arc(x, y, T * 0.16, 0, TAU); g.fill(); g.stroke();
      if (se !== 3) {
        for (let q = 0; q < 3; q++) {
          g.fillStyle = ['#e5484d', '#f39a3b', '#ffffff'][q];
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
export const NOSE = { car: 4.5, truck: 7, bus: 9 } as const;

function brakeLights(g: Ctx, rx: number, hw: number, on: boolean): void {
  g.fillStyle = on ? '#ff3b30' : '#9a2a22';
  g.fillRect(rx, -hw + 0.4, 0.9, 1.4);
  g.fillRect(rx, hw - 1.8, 0.9, 1.4);
}

/** A car seen from above; style 0 hatchback, 1 saloon, 2 estate, 3 small round car. */
export function drawCar(g: Ctx, x: number, y: number, a: number, col: string, alpha: number, style = 0, brake = false): void {
  g.save();
  g.translate(x, y);
  g.rotate(a);
  g.globalAlpha = alpha;
  const L = style === 3 ? 8.6 : 10, hl = L / 2, hw = style === 3 ? 2.8 : 3;
  g.fillStyle = 'rgba(0,0,0,.22)'; rr(g, -hl + 0.6, -hw + 0.8, L, hw * 2, 2.2); g.fill();
  g.fillStyle = col; rr(g, -hl, -hw, L, hw * 2, style === 3 ? 2.8 : 2.2); g.fill();
  g.fillStyle = '#253140';
  if (style === 1) { rr(g, -2.6, -2.4, 5.6, 4.8, 1.2); g.fill(); g.fillStyle = col; rr(g, -1.6, -1.9, 3.4, 3.8, 0.8); g.fill(); }
  else if (style === 2) { rr(g, -3.9, -2.4, 7, 4.8, 1.1); g.fill(); g.fillStyle = col; rr(g, -3.2, -1.9, 5, 3.8, 0.7); g.fill(); g.strokeStyle = 'rgba(0,0,0,.25)'; g.lineWidth = 0.4; g.beginPath(); g.moveTo(-3, -1.6); g.lineTo(1.6, -1.6); g.moveTo(-3, 1.6); g.lineTo(1.6, 1.6); g.stroke(); }
  else if (style === 3) { g.beginPath(); g.arc(0.2, 0, 2.3, 0, TAU); g.fill(); g.fillStyle = col; g.beginPath(); g.arc(-0.1, 0, 1.5, 0, TAU); g.fill(); }
  else { rr(g, -2.8, -2.4, 5.4, 4.8, 1.2); g.fill(); g.fillStyle = col; rr(g, -2, -1.9, 3, 3.8, 0.8); g.fill(); }
  g.fillStyle = 'rgba(255,255,255,.3)'; g.fillRect(-hl + 0.6, -hw + 0.4, L - 2, 1);
  brakeLights(g, -hl, hw, brake);
  g.restore();
}

export function drawTruck(g: Ctx, x: number, y: number, a: number, alpha: number, brake = false): void {
  g.save();
  g.translate(x, y);
  g.rotate(a);
  g.globalAlpha = alpha;
  g.fillStyle = 'rgba(0,0,0,.22)'; rr(g, -6.8, -2.6, 15, 7, 1.6); g.fill();
  g.fillStyle = '#f4f1e8'; rr(g, -7.5, -3.4, 10.5, 6.8, 1.2); g.fill();
  g.fillStyle = '#d52b1e'; g.fillRect(-7, -0.6, 9.6, 1.2);
  g.fillStyle = SIGN_BLUE; rr(g, 3.2, -3.1, 4.4, 6.2, 1.4); g.fill();
  g.fillStyle = '#cfe7f7'; g.fillRect(5.6, -2.4, 1.4, 4.8);
  brakeLights(g, -7.5, 3.4, brake);
  g.restore();
}

/** A bus in its line colour: light roof, dark windscreen at the front. */
export function drawBus(g: Ctx, x: number, y: number, a: number, col: string, alpha: number, brake = false, full = 0): void {
  g.save();
  g.translate(x, y);
  g.rotate(a);
  g.globalAlpha = alpha;
  g.fillStyle = 'rgba(0,0,0,.24)'; rr(g, -8.6, -2.8, 19, 7.6, 2); g.fill();
  g.fillStyle = col; rr(g, -9.4, -3.7, 19, 7.4, 2); g.fill();
  g.fillStyle = '#f4f2ec'; rr(g, -8.2, -2.6, 15.4, 5.2, 1.2); g.fill();
  g.fillStyle = '#253140'; rr(g, 7.4, -3.1, 1.6, 6.2, 0.6); g.fill();
  // roof units
  g.fillStyle = 'rgba(0,0,0,.14)'; g.fillRect(-5.5, -1.6, 4, 3.2); g.fillRect(0.5, -1.6, 3, 3.2);
  // how full it is: a little bar on the roof
  if (full > 0) { g.fillStyle = full > 0.85 ? '#e5484d' : '#3ddc6a'; g.fillRect(-8, 2.9, 15 * Math.min(1, full), 0.7); }
  brakeLights(g, -9.4, 3.7, brake);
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

// ---------------------------------------------------------------- Dorfjahr (year mode)

export type QuarterShape = (typeof QUARTER_SHAPES)[number];

/** Colour and emblem of quarter q. */
export function quarterStyle(q: number): { color: string; shape: QuarterShape } {
  const s = QUARTER[Math.max(0, Math.min(QUARTER.length - 1, q))];
  return { color: s.c, shape: s.shape };
}

/** A quarter emblem of radius r in colour c, so colour is never the only cue. */
function drawEmblem(g: Ctx, shape: QuarterShape, x: number, y: number, r: number, c: string): void {
  g.fillStyle = c;
  g.beginPath();
  if (shape === 'dot') g.arc(x, y, r * 0.8, 0, TAU);
  else if (shape === 'wave') {
    // two short sine strokes
    for (const dy of [-0.36, 0.36]) {
      for (let k = 0; k <= 8; k++) {
        const u = k / 8, px = x - r + 2 * r * u, py = y + dy * r + Math.sin(u * TAU) * r * 0.2;
        if (k) g.lineTo(px, py); else g.moveTo(px, py);
      }
    }
    g.strokeStyle = c; g.lineWidth = r * 0.34; g.lineCap = 'round'; g.lineJoin = 'round';
    g.stroke();
    return;
  } else if (shape === 'tri') { g.moveTo(x, y - r); g.lineTo(x + r * 0.95, y + r * 0.7); g.lineTo(x - r * 0.95, y + r * 0.7); g.closePath(); }
  else if (shape === 'square') g.rect(x - r * 0.72, y - r * 0.72, r * 1.44, r * 1.44);
  else if (shape === 'flower') {
    for (let k = 0; k < 5; k++) {
      const a = -Math.PI / 2 + (k * TAU) / 5, px = x + Math.cos(a) * r * 0.56, py = y + Math.sin(a) * r * 0.56;
      g.moveTo(px + r * 0.4, py); g.arc(px, py, r * 0.4, 0, TAU);
    }
  } else { g.moveTo(x, y - r); g.lineTo(x + r * 0.9, y); g.lineTo(x, y + r); g.lineTo(x - r * 0.9, y); g.closePath(); }
  g.fill();
}

/** A cream disc with the quarter emblem, rimmed in the quarter colour. */
function badge(g: Ctx, q: number, x: number, y: number, r: number): void {
  const { color, shape } = quarterStyle(q);
  g.fillStyle = CREAM; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
  g.strokeStyle = shade(color, -0.25); g.lineWidth = 0.8; g.stroke();
  drawEmblem(g, shape, x, y, r * 0.62, shade(color, -0.12));
}

/** Chalet body per house level: wall from x0 to x1 below `top`, gable apex at `apex`, door at `door` (tile units). */
const CHALET = [
  { x0: 6, x1: 26, top: 16, apex: 4.5, door: [14, 20.5, 8] },
  { x0: 3, x1: 25.5, top: 15, apex: 3, door: [12.4, 20.5, 8] },
  { x0: 4, x1: 28, top: 8.5, apex: -4, door: [13.8, 20, 8.5] },
] as const;

/** Year-mode home: a chalet with its roof in the quarter colour and the emblem painted on a cream gable. */
function drawChalet(g: Ctx, b: Building, se: number): void {
  const x = b.x * T, y = b.y * T, L = CHALET[Math.max(0, Math.min(2, b.lvl))], { color: qc, shape } = quarterStyle(b.q);
  const wood = hash(b.id, 5) < 0.5, wall = wood ? '#c99b6d' : '#efe6d4';
  const a = x + L.x0, c = x + L.x1, top = y + L.top, bot = y + 28.5, mid = (a + c) / 2, apex = y + L.apex;
  shadowBox(g, a + 1, y + 25, c - a + 4);
  if (b.lvl === 1) {
    // a side wing under a lean-to roof
    g.fillStyle = wall; rr(g, x + 24.5, y + 19, 5.5, 9.5, 0.8); g.fill();
    g.fillStyle = shade(qc, -0.3); g.beginPath(); g.moveTo(x + 23.5, y + 17); g.lineTo(x + 31, y + 19.2); g.lineTo(x + 31, y + 20.6); g.lineTo(x + 23.5, y + 18.8); g.closePath(); g.fill();
    g.strokeStyle = shade(qc, -0.5); g.lineWidth = 0.6; g.stroke();
  }
  g.fillStyle = wall; rr(g, a, top, c - a, bot - top, 1.2); g.fill();
  if (wood) {
    g.strokeStyle = 'rgba(90,55,25,.2)'; g.lineWidth = 0.5;
    g.beginPath();
    for (let yy = top + 2.6; yy < bot - 0.5; yy += 2.6) { g.moveTo(a + 0.4, yy); g.lineTo(c - 0.4, yy); }
    g.stroke();
  }
  windows(g, b);
  const [dx, dy, dh] = L.door;
  g.fillStyle = shade(qc, -0.45); rr(g, x + dx, y + dy, 4.6, dh, 1.2); g.fill();
  // balconies: under the gable, and between the storeys of a big house
  g.fillStyle = '#7a4e31';
  g.fillRect(a - 1.5, top - 0.3, c - a + 3, 1.4);
  if (b.lvl >= 2) g.fillRect(a - 1, y + 17.2, c - a + 2, 1.1);
  // chimney, cream gable with the emblem, then the roof over it
  g.fillStyle = shade(qc, -0.3); g.fillRect(c - 7, apex + 4, 3, 5);
  g.fillStyle = CREAM;
  g.beginPath(); g.moveTo(a - 1, top); g.lineTo(mid, apex + 1.5); g.lineTo(c + 1, top); g.closePath(); g.fill();
  drawEmblem(g, shape, mid, top - (top - apex) * 0.36, 0.11 * T, qc);
  const sl = (top - apex - 1.5) / (mid - a + 1), ey = apex + sl * (mid - a + 3.5);
  g.lineJoin = 'miter'; g.lineCap = 'butt';
  // a dark eave contour under the roof keeps every quarter colour crisp on every season's ground
  g.strokeStyle = shade(qc, -0.5); g.lineWidth = 5.4;
  g.beginPath(); g.moveTo(a - 3.5, ey); g.lineTo(mid, apex); g.lineTo(c + 3.5, ey); g.stroke();
  g.strokeStyle = shade(qc, -0.15); g.lineWidth = 3.6;
  g.stroke();
  g.strokeStyle = se === 3 ? '#fbfdff' : 'rgba(255,255,255,.35)'; g.lineWidth = se === 3 ? 1.6 : 0.7;
  g.beginPath(); g.moveTo(a - 3.2, ey - 1.3); g.lineTo(mid, apex - 1.3); g.lineTo(c + 3.2, ey - 1.3); g.stroke();
  g.lineJoin = 'round';
}

/** An axis-aligned rectangle (tile-local or world units). */
export interface Rect { x: number; y: number; w: number; h: number }
/** Size of an order slip. */
const SLIP_W = 0.19 * T, SLIP_H = 0.27 * T;
/** The quarter seal in the front corner of a year destination (tile-local), on the building and on its board. */
const SEAL = { x: 27.4, y: 27.4, r: 3.6 } as const;
/** Radius of the count sign far out (screen px), and the least it shrinks to on tiles too small for it. */
const SIGN_R = 6.5, SIGN_R_MIN = 5;

/**
 * Where the slip board of a destination sits, in tile-local units: a notice board on the front of
 * the building, under its awning and sign, so it never reaches into the tiles around (a road, the
 * railway, a neighbour's roof). `slots` hooks on it, in one row of full-length slips up to four, in
 * two rows of short ones above that; a slip on each of the first min(pins, slots) hooks (the first
 * min(claims, pins) folded: someone is on the way); how many slips are over the hooks and where
 * their tag is pinned (the top right corner of the plank); the Geduld bar along the bottom and the
 * quarter seal beside it. Hooks and slips give the top centre of each slip, `h` their length.
 * `open` counts the slips nobody is on the way to; `alarm` those of them over the hooks, which is
 * what wears out Geduld faster (as in patience()): slips over the hooks with a traveller on the way
 * are the player's work done, and raise no alarm.
 */
export function slipLayout(b: Pick<Building, 'slots' | 'pins' | 'claims'>): {
  plank: Rect; bar: Rect; seal: { x: number; y: number; r: number }; tag: { x: number; y: number }; h: number;
  hooks: { x: number; y: number }[]; slips: { x: number; y: number; folded: boolean }[]; over: number; open: number; alarm: number;
} {
  const w = 0.9 * T, h = 0.47 * T, px = (T - w) / 2, py = 0.455 * T, n = Math.max(0, b.slots), on = Math.min(b.pins, n), folded = Math.min(b.claims, b.pins);
  const rows = n > 4 ? 2 : 1, per = Math.ceil(n / rows), sh = rows > 1 ? SLIP_H / 2 - 0.2 : SLIP_H, inner = w - 3.2;
  const hooks = Array.from({ length: n }, (_, k) => {
    const r = Math.floor(k / per), c = k % per;
    return { x: px + 1.6 + (inner * (c + 0.5)) / per, y: py + 1.5 + r * (sh + 0.5) };
  });
  return {
    plank: { x: px, y: py, w, h },
    bar: { x: px + 1.5, y: py + h - 3.9, w: SEAL.x - SEAL.r - px - 2.6, h: 2.6 },
    seal: SEAL,
    tag: { x: px + w - 3.8, y: py + 1.8 },
    h: sh,
    hooks,
    slips: hooks.slice(0, on).map((p, k) => ({ ...p, folded: k < folded })),
    over: Math.max(0, b.pins - n),
    open: Math.max(0, b.pins - b.claims),
    alarm: Math.max(0, b.pins - Math.max(n, b.claims)),
  };
}

/** Geduld bar fill: the full width w at full impatience, in the quarter colour c that turns to Swiss red from 60 % on. */
export function barFill(pat: number, c: string, w = 0.9 * T): { w: number; color: string } {
  const p = Math.max(0, Math.min(1, pat)), u = (p - 0.6) / 0.4;
  return { w: w * p, color: u <= 0 ? c : u >= 1 ? SWISS_RED : mix(c, SWISS_RED, u) };
}

/** Tiles under the Nebelmeer (1): those outside the year bounds; none outside the Dorfjahr. */
export function fogTiles(S: Pick<GameState, 'cols' | 'rows' | 'yr'>): Uint8Array {
  const out = new Uint8Array(S.cols * S.rows);
  if (!S.yr) return out;
  const [x0, y0, x1, y1] = S.yr.bounds;
  for (let y = 0; y < S.rows; y++) for (let x = 0; x < S.cols; x++) if (x < x0 || x > x1 || y < y0 || y > y1) out[y * S.cols + x] = 1;
  return out;
}

/** How far the fog puffs have drifted at time t (world units, repeating every 4 tiles); still with reduced motion. */
export function fogDrift(t: number, reduced: boolean): number {
  return reduced ? 0 : (t * 2) % (T * 4);
}

/** Baugespann poles on tile (x, y): front left, front right, back left, back right (world units, base point and height). */
export function stakePoles(x: number, y: number): { x: number; y: number; h: number }[] {
  return [[5, 27], [27, 27], [8, 18], [24, 18]].map(([px, py]) => ({ x: x * T + px, y: y * T + py, h: 14 }));
}

/**
 * Marchsteine along the inner edge of the bounds (inclusive tiles x0, y0, x1, y1): every 3rd
 * edge tile clockwise from the top left, with the side it marks (0 top, 1 right, 2 bottom, 3 left).
 * With `plain`, only where the edge tile and its neighbour across the bounds are plain ground
 * (no road, railway, water or building), so no stone stands on a street, the rails or a lake.
 */
export function marchStones([x0, y0, x1, y1]: YearState['bounds'], plain?: (x: number, y: number) => boolean): { x: number; y: number; d: number }[] {
  const ring: { x: number; y: number; d: number }[] = [];
  for (let x = x0; x < x1; x++) ring.push({ x, y: y0, d: 0 });
  for (let y = y0; y < y1; y++) ring.push({ x: x1, y, d: 1 });
  for (let x = x1; x > x0; x--) ring.push({ x, y: y1, d: 2 });
  for (let y = y1; y > y0; y--) ring.push({ x: x0, y, d: 3 });
  const AX = [0, 1, 0, -1], AY = [-1, 0, 1, 0];
  return ring.filter((m, k) => k % 3 === 0 && (!plain || (plain(m.x, m.y) && plain(m.x + AX[m.d], m.y + AY[m.d]))));
}

/** A boundary stone straddling the bounds line of edge tile (x, y) on side d. */
export function drawMarchStone(g: Ctx, x: number, y: number, d: number): void {
  const px = d === 1 ? (x + 1) * T : d === 3 ? x * T : x * T + T / 2;
  const py = (d === 2 ? (y + 1) * T : d === 0 ? y * T : y * T + T / 2) + 4;
  rr(g, px - 2, py - 6.5, 4, 6.5, 1.8);
  g.fillStyle = MARCH; g.fill();
  g.strokeStyle = rgba(MARCH_LINE, 0.55); g.lineWidth = 0.6; g.stroke();
}

/**
 * An order slip of length h hanging from its top centre: cream paper with a band in the quarter
 * colour (a third of the slip, edged darker so light colours still read) and the emblem, rimmed the
 * same way. A folded slip (someone is on the way) is turned up to a tab half as long (a short slip
 * keeps its length), all in the quarter colour, with a cream tick.
 */
function slip(g: Ctx, x: number, y: number, qc: string, shape: QuarterShape, folded = false, h = SLIP_H): void {
  const l = x - SLIP_W / 2, dark = shade(qc, -0.45);
  if (folded) {
    const f = h > SLIP_H * 0.6 ? h * 0.5 : h, u = Math.min(1, f / 4.3);
    rr(g, l, y, SLIP_W, f, 0.7);
    g.fillStyle = qc; g.fill();
    g.strokeStyle = dark; g.lineWidth = 0.5; g.stroke();
    g.strokeStyle = CREAM; g.lineWidth = 0.9 * u; g.lineCap = 'round'; g.lineJoin = 'round';
    g.beginPath(); g.moveTo(x - 1.5 * u, y + f * 0.52); g.lineTo(x - 0.4 * u, y + f * 0.78); g.lineTo(x + 1.6 * u, y + f * 0.26); g.stroke();
    return;
  }
  rr(g, l, y, SLIP_W, h, 0.6);
  g.fillStyle = CREAM; g.fill();
  g.strokeStyle = 'rgba(60,40,20,.35)'; g.lineWidth = 0.4; g.stroke();
  const band = h * 0.35, r = Math.min(1.9, (h - band) * 0.36);
  g.fillStyle = qc; g.fillRect(l + 0.35, y + 0.35, SLIP_W - 0.7, band - 0.35);
  g.fillStyle = dark; g.fillRect(l + 0.35, y + band - 0.45, SLIP_W - 0.7, 0.45);
  const ey = y + band + (h - band) * 0.5;
  drawEmblem(g, shape, x, ey, r, dark);
  drawEmblem(g, shape, x, ey, r * 0.82, qc);
}

/** The Geduld bar of a destination with its fill at the given opacity. */
function gedBar(g: Ctx, r: Rect, fill: { w: number; color: string }, alpha: number): void {
  g.fillStyle = BAR_BG; rr(g, r.x, r.y, r.w, r.h, r.h / 2); g.fill();
  g.strokeStyle = 'rgba(60,40,20,.45)'; g.lineWidth = 0.6; g.stroke();
  if (fill.w <= 0) return;
  g.globalAlpha = alpha;
  g.fillStyle = fill.color; rr(g, r.x, r.y, Math.max(r.h, fill.w), r.h, r.h / 2); g.fill();
  g.globalAlpha = 1;
}

/**
 * Per-frame notice board on the front of a year destination (see slipLayout): hooks, slips,
 * overflow, the Geduld bar (pulsing from 75 % unless motion is reduced) and the quarter seal; during
 * a Ruhetag a shutter is down over it. It stays on its own tile at every zoom. Slips over the hooks
 * get a tag with how many: red for those nobody is on the way to, quiet in the quarter colour when a
 * traveller is on the way to each. With `far` > 0 (world units per screen pixel, zoomed far out)
 * only the open slips (a count sign, red when they overflow the hooks; a moon on a Ruhetag) and the
 * Geduld bar show, sized in screen pixels, and nothing at all at a place that is served and calm.
 */
export function drawBoard(g: Ctx, b: Building, now: number, t: number, rm: boolean, far: number): void {
  const x = b.x * T, y = b.y * T, { color: qc, shape } = quarterStyle(b.q), L = slipLayout(b);
  const pulse = b.pat >= 0.75 && !rm ? 0.85 + 0.15 * Math.sin(t * 1.5 * TAU) : 1, rest = now < b.calm;
  if (far) {
    const sign = L.open > 0 || rest;
    if (!sign && b.pat < 0.02) return;
    // sized in screen pixels (far = world units per pixel) so it stays readable, and kept on the place's own
    // tile: the count sign over the building, the Geduld bar under it, the two centred on the tile. Only
    // where the tile is smaller than they are at their least do they reach a little past it, evenly on
    // every side, so they never sit on the street at the door
    const P = T / far, r = Math.min(SIGN_R, Math.max(SIGN_R_MIN, (P - 6) / 2)), bw = Math.max(2 * r, Math.min(18, P - 2));
    const top = (P - (2 * r + 1 + 3.5)) / 2, cx = x + T / 2, cy = y + (top + r) * far;
    const bar = { x: cx - (bw / 2) * far, y: y + (top + 2 * r + 1) * far, w: bw * far, h: 3.5 * far };
    if (b.pat > 0) gedBar(g, bar, barFill(b.pat, qc, bar.w), pulse);
    if (!sign) return;
    // a Ruhetag wins: the place rests and its Geduld does not rise, whatever hangs on the board
    const over = L.alarm > 0 && !rest, u = r / SIGN_R;
    g.fillStyle = rest ? SHUTTER : over ? SWISS_RED : CREAM; g.beginPath(); g.arc(cx, cy, r * far, 0, TAU); g.fill();
    g.strokeStyle = over ? shade(SWISS_RED, -0.3) : shade(qc, -0.2); g.lineWidth = 1.6 * u * far; g.stroke();
    if (rest) {
      // the moon of the Ruhetag card
      g.fillStyle = CREAM; g.beginPath(); g.arc(cx - 0.4 * u * far, cy, 3.4 * u * far, 0, TAU); g.fill();
      g.fillStyle = SHUTTER; g.beginPath(); g.arc(cx + 1.3 * u * far, cy - 1.1 * u * far, 3 * u * far, 0, TAU); g.fill();
      return;
    }
    g.fillStyle = over ? CREAM : '#3d3226'; g.font = `700 ${Math.max(7, 8.5 * u) * far}px Fredoka, Nunito, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(String(L.open), cx, cy + 0.3 * u * far);
    g.textAlign = 'start'; g.textBaseline = 'alphabetic';
    return;
  }
  const p = L.plank, px = x + p.x, py = y + p.y;
  g.fillStyle = 'rgba(40,30,20,.25)'; rr(g, px + 0.6, py + 0.9, p.w, p.h, 2); g.fill();
  g.fillStyle = HOOK; rr(g, px, py, p.w, p.h, 2); g.fill();
  g.fillStyle = PLANK; rr(g, px + 0.8, py + 0.8, p.w - 1.6, p.h - 1.6, 1.4); g.fill();
  if (rest) {
    // Ruhetag: the shutter is down
    g.fillStyle = SHUTTER; rr(g, px + 0.8, py + 0.8, p.w - 1.6, p.h - 1.6, 1.4); g.fill();
    g.strokeStyle = 'rgba(60,40,20,.4)'; g.lineWidth = 0.5;
    g.beginPath();
    for (let yy = py + 2.4; yy < py + p.h - 1; yy += 1.6) { g.moveTo(px + 1.2, yy); g.lineTo(px + p.w - 1.2, yy); }
    g.stroke();
    // and a little card with the moon on it: resting
    const cx = px + p.w / 2, cy = py + p.h * 0.36;
    g.fillStyle = 'rgba(40,30,20,.3)'; rr(g, cx - 3.6, cy - 2.4, 7.6, 5.6, 1); g.fill();
    g.fillStyle = CREAM; rr(g, cx - 3.8, cy - 2.8, 7.6, 5.6, 1); g.fill();
    g.fillStyle = HOOK; g.beginPath(); g.arc(cx, cy, 1.8, 0, TAU); g.fill();
    g.fillStyle = CREAM; g.beginPath(); g.arc(cx + 0.9, cy - 0.6, 1.6, 0, TAU); g.fill();
  } else {
    g.fillStyle = HOOK;
    for (const h of L.hooks) { g.beginPath(); g.arc(x + h.x, y + h.y - 0.3, 0.75, 0, TAU); g.fill(); }
    for (const s of L.slips) slip(g, x + s.x, y + s.y, qc, shape, s.folded, L.h);
    if (L.over) {
      // more slips than hooks, pinned on the top corner of the plank: a red tag with how many of them
      // nobody is on the way to, or a quiet one in the quarter colour when someone is on the way to each
      const n = L.alarm || L.over, red = L.alarm > 0, tw = n > 9 ? 11.4 : 9;
      g.save();
      g.translate(x + L.tag.x, y + L.tag.y);
      g.rotate(0.12);
      g.fillStyle = 'rgba(40,30,20,.3)'; rr(g, -tw / 2 + 0.5, -3.1, tw, 7, 1.8); g.fill();
      rr(g, -tw / 2, -3.5, tw, 7, 1.8);
      g.fillStyle = red ? SWISS_RED : qc; g.fill();
      g.strokeStyle = red ? CREAM : shade(qc, -0.45); g.lineWidth = red ? 0.8 : 0.5; g.stroke();
      g.fillStyle = red ? CREAM : shade(qc, -0.62); g.font = '700 6.4px Fredoka, Nunito, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(`+${n}`, 0, 0.4);
      g.textAlign = 'start'; g.textBaseline = 'alphabetic';
      g.restore();
    }
  }
  gedBar(g, { ...L.bar, x: x + L.bar.x, y: y + L.bar.y }, barFill(b.pat, qc, L.bar.w), pulse);
  badge(g, b.q, x + L.seal.x, y + L.seal.y, L.seal.r);
}

/** Baugespann on the tile where the next destination opens: four poles, the cream string of its outline and a slip with the quarter emblem. */
export function drawStake(g: Ctx, st: { x: number; y: number; q: number }, t: number, rm: boolean): void {
  const P = stakePoles(st.x, st.y), sway = rm ? 0 : Math.sin(t * 1.3), { color: qc, shape } = quarterStyle(st.q);
  const top = P.map((p, k) => ({ x: p.x + sway * (k < 2 ? 1 : 0.7), y: p.y - p.h }));
  const ridge = (a: number, b: number) => ({ x: (top[a].x + top[b].x) / 2, y: top[a].y - 6 });
  const rf = ridge(0, 1), rb = ridge(2, 3);
  g.fillStyle = 'rgba(30,45,20,.2)';
  for (const p of P) { g.beginPath(); g.ellipse(p.x + 0.6, p.y, 1.6, 0.7, 0, 0, TAU); g.fill(); }
  g.strokeStyle = POLE; g.lineWidth = 1.5; g.lineCap = 'round';
  g.beginPath();
  P.forEach((p, k) => { g.moveTo(p.x, p.y); g.lineTo(top[k].x, top[k].y); });
  g.stroke();
  g.strokeStyle = CREAM; g.lineWidth = 0.6;
  g.beginPath();
  g.moveTo(top[0].x, top[0].y); g.lineTo(top[1].x, top[1].y); g.lineTo(top[3].x, top[3].y); g.lineTo(top[2].x, top[2].y); g.closePath();
  g.moveTo(top[0].x, top[0].y); g.lineTo(rf.x, rf.y); g.lineTo(top[1].x, top[1].y);
  g.moveTo(top[2].x, top[2].y); g.lineTo(rb.x, rb.y); g.lineTo(top[3].x, top[3].y);
  g.moveTo(rf.x, rf.y); g.lineTo(rb.x, rb.y);
  g.stroke();
  slip(g, top[1].x * 0.5 + P[1].x * 0.5 + 2.6, (top[1].y + P[1].y) / 2, qc, shape);
}

/** A village car in its quarter colour: the body style of drawCar with a cream outline, a light roof and a dark windscreen at the front. */
export function drawYearCar(g: Ctx, x: number, y: number, a: number, col: string, alpha: number, style = 0, brake = false): void {
  g.save();
  g.translate(x, y);
  g.rotate(a);
  g.globalAlpha = alpha;
  const L = style === 3 ? 8.6 : 10, hl = L / 2, hw = style === 3 ? 2.8 : 3, r = style === 3 ? 2.8 : 2.2;
  g.fillStyle = 'rgba(0,0,0,.22)'; rr(g, -hl + 0.6, -hw + 0.8, L, hw * 2, r); g.fill();
  rr(g, -hl, -hw, L, hw * 2, r);
  g.fillStyle = col; g.fill();
  g.strokeStyle = CREAM; g.lineWidth = 0.8; g.stroke();
  g.fillStyle = 'rgba(255,255,255,.3)';
  if (style === 3) { g.beginPath(); g.arc(-0.6, 0, 1.7, 0, TAU); }
  else rr(g, style === 2 ? -3.9 : -2.8, -1.9, style === 2 ? 5.4 : style === 1 ? 4.6 : 4, 3.8, 0.9);
  g.fill();
  g.fillStyle = WINDSCREEN; rr(g, hl - 0.3 * L, -hw + 0.7, 0.15 * L, hw * 2 - 1.4, 0.5); g.fill();
  brakeLights(g, -hl, hw, brake);
  g.restore();
}

/** A village bus: cream body with side stripes in its line colour, a dark windscreen and the fullness bar. */
export function drawYearBus(g: Ctx, x: number, y: number, a: number, col: string, alpha: number, brake = false, full = 0): void {
  g.save();
  g.translate(x, y);
  g.rotate(a);
  g.globalAlpha = alpha;
  g.fillStyle = 'rgba(0,0,0,.24)'; rr(g, -8.6, -2.8, 19, 7.6, 2); g.fill();
  rr(g, -9.4, -3.7, 19, 7.4, 2);
  g.fillStyle = CREAM; g.fill();
  g.strokeStyle = 'rgba(60,45,30,.35)'; g.lineWidth = 0.5; g.stroke();
  g.fillStyle = col; g.fillRect(-8.6, -3.7, 15.6, 1.5); g.fillRect(-8.6, 2.2, 15.6, 1.5);
  g.fillStyle = WINDSCREEN; rr(g, 7, -2.9, 1.9, 5.8, 0.6); g.fill();
  g.fillStyle = 'rgba(0,0,0,.1)'; g.fillRect(-5.5, -1.4, 4, 2.8); g.fillRect(0.5, -1.4, 3, 2.8);
  if (full > 0) { g.fillStyle = full > 0.85 ? '#e5484d' : '#3ddc6a'; g.fillRect(-8, -0.35, 14 * Math.min(1, full), 0.7); }
  brakeLights(g, -9.4, 3.7, brake);
  g.restore();
}
