import { QUARTER_COLORS, QUARTER_SHAPES } from '../core/constants';

const sv = (body: string, vb = 26) => `<svg viewBox="0 0 ${vb} ${vb}" aria-hidden="true" focusable="false">${body}</svg>`;
const st = 'stroke="currentColor" fill="none" stroke-linecap="round" stroke-linejoin="round"';

export const ICON = {
  road: sv(`<path d="M8.5 2 5 24M17.5 2 21 24" ${st} stroke-width="2.2"/><path d="M13 4v3M13 11.5v3M13 19v3" ${st} stroke-width="2"/>`),
  main: sv(`<path d="M7 2 3 24M19 2l4 22" ${st} stroke-width="2.4"/><path d="M10.4 3 9 23M15.6 3 17 23" ${st} stroke-width="1.2" stroke-dasharray="2.5 2.5"/>`),
  kreisel: sv(`<circle cx="13" cy="13" r="7" ${st} stroke-width="2.4"/><circle cx="13" cy="13" r="2.4" fill="currentColor"/><path d="M13 1.5v4.5M13 20v4.5M1.5 13H6M20 13h4.5" ${st} stroke-width="2.2"/>`),
  ampel: sv(`<rect x="8" y="1.5" width="10" height="20" rx="3.5" ${st} stroke-width="2"/><circle cx="13" cy="6.5" r="2" fill="#ff5a4a"/><circle cx="13" cy="11.5" r="2" fill="#ff8f1f"/><circle cx="13" cy="16.5" r="2" fill="#3ddc6a"/><path d="M13 21.5v3" ${st} stroke-width="2"/>`),
  tree: sv(`<path d="M13 2 6.5 12.5h3.6L5 20h16l-5.1-7.5h3.6z" fill="currentColor"/><path d="M13 20v4.5" ${st} stroke-width="2.2"/>`),
  erase: sv(`<path d="M4 17.5 14.5 7l6 6-7.5 7.5H7z" ${st} stroke-width="2.1"/><path d="M9.5 12l6 6M12 20.5h10" ${st} stroke-width="2.1"/>`),
  park: sv(`<circle cx="9" cy="9" r="5.5" fill="currentColor"/><path d="M9 14.5v4" ${st} stroke-width="2"/><path d="M14.5 21.5h9M16 21.5v-4.5h6v4.5" ${st} stroke-width="2"/><path d="M2 24h22" ${st} stroke-width="1.6"/>`),
  stop: sv(`<circle cx="13" cy="8.5" r="6.5" ${st} stroke-width="2.2"/><path d="M10.6 5.6v5.8M15.4 5.6v5.8M10.6 8.5h4.8" ${st} stroke-width="1.8"/><path d="M13 15v9.5" ${st} stroke-width="2.2"/>`),
  line: sv(`<path d="M4 20c4-1 4-12 9-12s5 9 9 8" ${st} stroke-width="2.2" stroke-dasharray="0.1 4.2"/><circle cx="4" cy="20" r="3" fill="currentColor"/><circle cx="13" cy="8" r="3" fill="currentColor"/><circle cx="22" cy="16" r="3" fill="currentColor"/>`),
  rail: sv(`<path d="M8.5 2 7 24M17.5 2 19 24" ${st} stroke-width="2"/><path d="M5.5 5.5h15M5.2 10.5h15.6M4.9 15.5h16.2M4.6 20.5h16.8" ${st} stroke-width="1.6"/>`),
  station: sv(`<path d="M3 11l10-7 10 7" ${st} stroke-width="2.2"/><rect x="5.5" y="11" width="15" height="7" rx="1.5" ${st} stroke-width="2"/><path d="M2 22h22M5 25h16" ${st} stroke-width="1.8"/>`),
  grpRoads: sv(`<path d="M8.5 2 5 24M17.5 2 21 24" ${st} stroke-width="2.2"/><circle cx="13" cy="13" r="3.2" ${st} stroke-width="1.8"/>`),
  grpGreen: sv(`<path d="M13 2 6.5 12.5h3.6L5 20h16l-5.1-7.5h3.6z" fill="currentColor"/><path d="M13 20v4.5" ${st} stroke-width="2.2"/>`),
  grpTransit: sv(`<rect x="5" y="3" width="16" height="16" rx="3.5" ${st} stroke-width="2"/><path d="M5 11.5h16" ${st} stroke-width="1.8"/><circle cx="9" cy="15.2" r="1.3" fill="currentColor"/><circle cx="17" cy="15.2" r="1.3" fill="currentColor"/><path d="M8 19l-2.5 4.5M18 19l2.5 4.5" ${st} stroke-width="2"/>`),
  car: sv(`<path d="M5 15l2-5.5h12L21 15v5H5z" ${st} stroke-width="2"/><circle cx="8.5" cy="20" r="2" fill="currentColor"/><circle cx="17.5" cy="20" r="2" fill="currentColor"/>`),
  walk: sv(`<circle cx="14" cy="4.5" r="2.4" fill="currentColor"/><path d="M13 9l-3 6 4 3-1 6M13 9l4 4 3 1M10 15l-3 3" ${st} stroke-width="2.2"/>`),
  bus: sv(`<rect x="4" y="3" width="18" height="17" rx="3.5" ${st} stroke-width="2"/><path d="M4 12h18" ${st} stroke-width="1.8"/><circle cx="8.5" cy="16" r="1.4" fill="currentColor"/><circle cx="17.5" cy="16" r="1.4" fill="currentColor"/><path d="M7 20v3M19 20v3" ${st} stroke-width="2"/>`),
  train: sv(`<rect x="5.5" y="2.5" width="15" height="17" rx="4.5" ${st} stroke-width="2"/><path d="M5.5 11h15" ${st} stroke-width="1.8"/><circle cx="9.5" cy="15.2" r="1.3" fill="currentColor"/><circle cx="16.5" cy="15.2" r="1.3" fill="currentColor"/><path d="M9 19.5l-3 4.5M17 19.5l3 4.5" ${st} stroke-width="2"/>`),
  flag: sv(`<path d="M6 24V3" ${st} stroke-width="2.2"/><path d="M6 4h13l-3 4.5 3 4.5H6" fill="currentColor"/>`),
  star: sv('<path d="M13 2.5l3.2 6.6 7.2 1-5.2 5 1.3 7.2L13 18.9l-6.5 3.4 1.3-7.2-5.2-5 7.2-1z" fill="currentColor"/>'),
  undo: sv(`<path d="M9 6.5H4V1.5" ${st} stroke-width="2.1"/><path d="M4.6 6.5A9.5 9.5 0 1 1 6 19.5" ${st} stroke-width="2.1"/>`),
  pause: sv('<rect x="6.5" y="5" width="4" height="14" rx="1.2" fill="currentColor"/><rect x="13.5" y="5" width="4" height="14" rx="1.2" fill="currentColor"/>', 24),
  play: sv('<path d="M8 5.5v13l11-6.5z" fill="currentColor"/>', 24),
  soundOn: sv(`<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor"/><path d="M15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.8 7.8 0 0 1 0 11" ${st} stroke-width="2"/>`, 24),
  soundOff: sv(`<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor"/><path d="M16 9.5l5 5M21 9.5l-5 5" ${st} stroke-width="2"/>`, 24),
  menu: sv(`<path d="M5 7h14M5 12h14M5 17h14" ${st} stroke-width="2.2"/>`, 24),
  heat: sv(`<path d="M3 17h5l3-8 3 11 3-6h4" ${st} stroke-width="2.2"/>`, 24),
  zoomIn: sv(`<path d="M12 6v12M6 12h12" ${st} stroke-width="2.4"/>`, 24),
  zoomOut: sv(`<path d="M6 12h12" ${st} stroke-width="2.4"/>`, 24),
  fit: sv(`<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" ${st} stroke-width="2.2"/>`, 24),
  close: sv(`<path d="M6 6l12 12M18 6 6 18" ${st} stroke-width="2.2"/>`, 24),
  sun: sv('<circle cx="12" cy="12" r="4.6" fill="#f59322"/><g stroke="#f59322" stroke-width="2" stroke-linecap="round"><path d="M12 2.5v2.4M12 19.1v2.4M2.5 12h2.4M19.1 12h2.4M5.3 5.3l1.7 1.7M17 17l1.7 1.7M5.3 18.7 7 17M17 7l1.7-1.7"/></g>', 24),
  moon: sv('<path d="M15.5 3.5a8.6 8.6 0 1 0 5 13.6 7 7 0 0 1-5-13.6z" fill="#8d9fe0"/>', 24),
  /** A plain ochre coin with an embossed ring and «Fr» (no cross: it must not read as a flag). */
  coin: sv('<circle cx="12" cy="12" r="10" fill="#a8782a"/><circle cx="12" cy="12" r="8.7" fill="#c9963a"/><circle cx="12" cy="12" r="7" fill="none" stroke="#fff6df" stroke-opacity=".5" stroke-width=".9"/><path d="M8.7 15.6V8.4h3.4M8.7 11.9h2.8M13.9 15.6v-4.4m0 1.4c.6-1 1.4-1.5 2.4-1.4" fill="none" stroke="#fff6df" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>', 24),
  heart: sv('<path d="M12 20.5c-6.4-4.2-8.8-7.4-8.8-10.4a4.4 4.4 0 0 1 8.8-1.3 4.4 4.4 0 0 1 8.8 1.3c0 3-2.4 6.2-8.8 10.4z" fill="#ef4b5f"/>', 24),
  /** Ruhetag: a closed wooden shutter. */
  rest: sv('<rect x="4" y="3.5" width="16" height="17" rx="2" fill="#8a5a3c"/><path d="M6.8 8h10.4M6.8 12h10.4M6.8 16h10.4" stroke="#fff6df" stroke-width="1.8" stroke-linecap="round"/>', 24),
  /** A bridge piece of the Werkhof: an arch over water. */
  bridgePiece: sv('<path d="M3 19.5q2.25-1.6 4.5 0t4.5 0 4.5 0 4.5 0" fill="none" stroke="#2f7fc1" stroke-width="1.6" stroke-linecap="round"/><path d="M2 14h20M4.5 14c2-5.5 13-5.5 15 0M9 14v-3M12 14v-4M15 14v-3" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>', 24),
  /** A tunnel piece of the Werkhof: a mountain with a portal. */
  tunnelPiece: sv('<path d="M1.5 20.5 8.5 6l3.5 4.5 3-3.5 7.5 13.5z" fill="#98a68c"/><path d="M7.5 20.5v-3.7a4.5 4.5 0 0 1 9 0v3.7" fill="#2a2f38"/><path d="M1.5 20.5h21" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>', 24),
  /** An Ausbau piece: a shop with a plus. */
  ausbau: sv(`<path d="M4 11.5 12 5l8 6.5" ${st} stroke-width="2"/><path d="M6 11v9h12v-9" ${st} stroke-width="2"/><path d="M12 12.5v5M9.5 15h5" ${st} stroke-width="2"/>`, 24),
  /** A ballot slip with a tick (Gemeindeversammlung). */
  ballot: sv('<path d="M5 3h14v17.5l-2.3-1.4-2.4 1.4-2.3-1.4-2.3 1.4-2.4-1.4L5 20.5z" fill="#fff6df" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M8.4 11.6l2.6 2.6 4.8-5.2" fill="none" stroke="#2f6e22" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>', 24),
};

export function face(f: 'h' | 'n' | 's'): string {
  const mouth = f === 'h' ? '<path d="M7.6 14q4.4 4.2 8.8 0"' : f === 'n' ? '<path d="M8.2 15.4h7.6"' : '<path d="M7.8 16.6q4.2-3.6 8.4 0"';
  return sv(`<circle cx="12" cy="12" r="10" fill="#f6c77a"/><circle cx="8.6" cy="10" r="1.4" fill="#3a2a10"/><circle cx="15.4" cy="10" r="1.4" fill="#3a2a10"/>${mouth} stroke="#3a2a10" stroke-width="1.8" fill="none" stroke-linecap="round"/>`, 24);
}

const BADGE_GLYPH: Record<string, string> = {
  heart: '<path d="M20 29c-6.4-4.2-8.8-7.4-8.8-10.4a4.4 4.4 0 0 1 8.8-1.3 4.4 4.4 0 0 1 8.8 1.3c0 3-2.4 6.2-8.8 10.4z" fill="#fff"/>',
  ring: '<circle cx="20" cy="20" r="7.5" fill="none" stroke="#fff" stroke-width="3"/><circle cx="20" cy="20" r="2.4" fill="#fff"/>',
  bridge: '<path d="M9 25h22M11 25c2-7 16-7 18 0" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round"/><path d="M14 20v5M20 18.5V25M26 20v5" stroke="#fff" stroke-width="2"/>',
  road: '<path d="M16 10l-3 20M24 10l3 20" stroke="#fff" stroke-width="2.6" stroke-linecap="round"/><path d="M20 12v3M20 18v3M20 24v3" stroke="#fff" stroke-width="2" stroke-linecap="round"/>',
  light: '<rect x="15.5" y="9" width="9" height="20" rx="3" fill="#fff"/><circle cx="20" cy="14" r="1.8" fill="#ff5a4a"/><circle cx="20" cy="19" r="1.8" fill="#ff8f1f"/><circle cx="20" cy="24" r="1.8" fill="#3ddc6a"/>',
  truck: '<rect x="9" y="15" width="14" height="9" rx="1.5" fill="#fff"/><path d="M23 18h4l3 3v3h-7z" fill="#fff"/><circle cx="13" cy="26" r="2.2" fill="#fff"/><circle cx="26" cy="26" r="2.2" fill="#fff"/>',
  tree: '<path d="M20 9l-6.5 10.5h3.6L12 27h16l-5.1-7.5h3.6z" fill="#fff"/>',
  moon: '<path d="M23 11a9 9 0 1 0 6 14 7.4 7.4 0 0 1-6-14z" fill="#fff"/>',
  house: '<path d="M10 20l10-9 10 9" fill="none" stroke="#fff" stroke-width="2.6" stroke-linejoin="round"/><rect x="13" y="19" width="14" height="10" fill="#fff"/>',
  face: '<circle cx="16" cy="18" r="1.8" fill="#fff"/><circle cx="24" cy="18" r="1.8" fill="#fff"/><path d="M14 23q6 5.5 12 0" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/>',
  flake: '<path d="M20 10v20M11.3 15l17.4 10M11.3 25l17.4-10" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/>',
  star: '<path d="M20 9.5l3.2 6.6 7.2 1-5.2 5 1.3 7.2L20 25.9l-6.5 3.4 1.3-7.2-5.2-5 7.2-1z" fill="#fff"/>',
  bus: '<rect x="11" y="10" width="18" height="17" rx="3.5" fill="#fff"/><rect x="13.5" y="13" width="13" height="6" rx="1" fill="currentColor" opacity=".35"/><path d="M14 27v3M26 27v3" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/>',
  train: '<rect x="12.5" y="9" width="15" height="18" rx="4.5" fill="#fff"/><path d="M16 27l-3 4M24 27l3 4" stroke="#fff" stroke-width="2.2" stroke-linecap="round"/>',
  park: '<circle cx="17" cy="16" r="6" fill="#fff"/><path d="M17 22v6M22 28h8M23.5 28v-4h5v4" stroke="#fff" stroke-width="2.2" stroke-linecap="round" fill="none"/>',
  walk: '<circle cx="21" cy="11" r="2.6" fill="#fff"/><path d="M20 16l-3 6 4 3-1 6M20 16l4 4 3 1M17 22l-3 3" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" fill="none"/>',
  tunnel: '<path d="M9 29V20a11 11 0 0 1 22 0v9" fill="none" stroke="#fff" stroke-width="2.6"/><path d="M14 29v-8a6 6 0 0 1 12 0v8" fill="#fff"/>',
  flag: '<path d="M14 31V9" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/><path d="M14 10h13l-3 4.5 3 4.5H14" fill="#fff"/>',
  cal: '<path d="M15 10v4M25 10v4" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/><rect x="11" y="12.5" width="18" height="16" rx="2.5" fill="#fff"/><path d="M14.5 19h3M22.5 19h3M14.5 24h3M22.5 24h3" stroke="#000" stroke-opacity=".3" stroke-width="2.2"/>',
  slip: '<path d="M13 10h14v20l-2.3-1.4-2.4 1.4-2.3-1.4-2.3 1.4-2.4-1.4L13 30z" fill="#fff"/><path d="M16.3 20.2l2.6 2.6 4.8-5.2" fill="none" stroke="#000" stroke-opacity=".35" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/>',
  quarters: '<circle cx="20" cy="11.5" r="3.2" fill="#fff"/><circle cx="28.6" cy="17.8" r="3.2" fill="#fff"/><circle cx="25.3" cy="27.8" r="3.2" fill="#fff"/><circle cx="14.7" cy="27.8" r="3.2" fill="#fff"/><circle cx="11.4" cy="17.8" r="3.2" fill="#fff"/>',
  people: '<circle cx="15" cy="15" r="3" fill="#fff"/><circle cx="25" cy="15" r="3" fill="#fff"/><path d="M10 28a5 5 0 0 1 10 0zM20 28a5 5 0 0 1 10 0z" fill="#fff"/>',
};

const BADGE_DEF: Record<string, [string, string]> = {
  firstTrip: ['heart', '#ef4b5f'], trips100: ['heart', '#d5345c'], trips500: ['heart', '#a3214a'],
  kreisel: ['ring', '#d52b1e'], kreisel5: ['ring', '#9b1c13'], bridge: ['bridge', '#a0714a'], main: ['road', '#4a505a'],
  lights: ['light', '#3c4656'], delivery: ['truck', '#2f6fb5'], green: ['tree', '#3f8f4a'], night: ['moon', '#3b3f86'],
  families: ['house', '#d9813f'], happy: ['face', '#e3963a'], seasons: ['flake', '#3f8fc4'], level5: ['star', '#8459a8'], level10: ['star', '#5b3a82'],
  busLine: ['bus', '#e2007a'], station: ['train', '#1d3b6e'], transit100: ['train', '#0a8f4a'], parks5: ['park', '#4f9a3c'],
  walk100: ['walk', '#c76a2a'], tunnel: ['tunnel', '#6b737c'], quests10: ['flag', '#b8860b'], visitors50: ['people', '#2b9bb4'],
  year1: ['cal', '#3f7f9a'], noRest: ['slip', '#8a5a3c'], quarters5: ['quarters', '#7a5cc4'],
};

export function badge(id: string, unlocked: boolean): string {
  const [glyph, col] = BADGE_DEF[id] ?? ['star', '#888'];
  const fill = unlocked ? col : '#b9c2b8';
  return `<svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="18" fill="${fill}"/><circle cx="20" cy="20" r="15.5" fill="none" stroke="#fff" stroke-opacity=".45" stroke-width="1.2"/>${BADGE_GLYPH[glyph]}</svg>`;
}

/** The emblem of quarter q (dot, wave, triangle, square, flower, diamond) in its colour, as a small inline icon. */
export function quarterEmblem(q: number): string {
  const c = QUARTER_COLORS[q], rim = 'stroke="rgba(0,0,0,.4)" stroke-width="1"';
  const body: Record<(typeof QUARTER_SHAPES)[number], string> = {
    dot: `<circle cx="7" cy="7" r="5.4" fill="${c}" ${rim}/>`,
    wave: [3.8, 9.6].map((y) => `<path d="M1.6 ${y}q1.35-2 2.7 0t2.7 0 2.7 0 2.7 0" fill="none" stroke-linecap="round" stroke="rgba(0,0,0,.4)" stroke-width="3.2"/><path d="M1.6 ${y}q1.35-2 2.7 0t2.7 0 2.7 0 2.7 0" fill="none" stroke-linecap="round" stroke="${c}" stroke-width="2"/>`).join(''),
    tri: `<path d="M7 1.4 12.8 11.8H1.2z" fill="${c}" ${rim} stroke-linejoin="round"/>`,
    square: `<rect x="2" y="2" width="10" height="10" rx="1.2" fill="${c}" ${rim}/>`,
    flower: [0, 1, 2, 3, 4].map((k) => {
      const a = -Math.PI / 2 + (k * 2 * Math.PI) / 5;
      return `<circle cx="${(7 + Math.cos(a) * 3.3).toFixed(2)}" cy="${(7 + Math.sin(a) * 3.3).toFixed(2)}" r="2.5" fill="${c}" ${rim}/>`;
    }).join(''),
    diamond: `<path d="M7 .8 12.6 7 7 13.2 1.4 7z" fill="${c}" ${rim} stroke-linejoin="round"/>`,
  };
  return `<svg class="qe" viewBox="0 0 14 14" aria-hidden="true" focusable="false">${body[QUARTER_SHAPES[q]]}</svg>`;
}
