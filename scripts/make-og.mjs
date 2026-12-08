// Renders public/icons/og.png (1200×630) from a live Dorfjahr scene.
// Needs `npm run build && npm run preview` running on :4173 (another port: OG_PORT=4178).
import { chromium } from '@playwright/test';

const port = process.env.OG_PORT || '4173';
// the village: a fresh Dorfjahr without the coach, played by a tidy player up to an autumn afternoon
const SCENE = '#e2e&mode=year&seed=55&map=alps&size=S&tut=0';
const UNTIL = { day: 8, hour: 15.5 };

const exe = process.env.PW_CHROMIUM;
const browser = await chromium.launch(exe ? { executablePath: exe } : {});
const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1, locale: 'de-CH' });
await page.addInitScript(() => { let s = 4242; Math.random = () => (s = (s * 16807) % 2147483647) / 2147483647; });
await page.goto(`http://localhost:${port}/${SCENE}`);
// the start menu stays open while the year is played: it holds back the town meetings' dialogs
await page.locator('dialog#dlg[open] [data-a=go]').waitFor();
await page.evaluate(async () => { await document.fonts.ready; });
await page.evaluate(({ day, hour }) => {
  const g = window.__kg.g, S = g.s, N = S.ter.length;
  const WATER = 1, ROCK = 3, PARK = 4, GRASS = 0, DAY = 160;
  // what the player likes best on a ballot slip: the first of these wins
  const TASTE = ['kreisel', 'park', 'ampel', 'bridge', 'tunnel', 'road', 'main', 'ausbau', 'bus', 'train'];
  const piece = (i) => (S.ter[i] === WATER ? 'bridge' : S.ter[i] === ROCK ? 'tunnel' : 'road');
  // the cheapest way from building b to a linked street: water and rock count four tiles, tracks are crossed straight over
  const way = (b) => {
    const ok = (i) => i >= 0 && g.inBounds(i) && g.bld[i] < 0 && !g.isStake(i) && S.ter[i] !== PARK && !S.stop[i];
    const step = (i) => (!S.road[i] && (S.ter[i] === WATER || S.ter[i] === ROCK) ? 4 : 1);
    const railOK = (v, d) => S.ter[v] === GRASS && !S.stop[v] && !S.portals.includes(v)
      && !(S.rconn[v] & (d & 1 ? 10 : 5)) && (!S.road[v] || !(S.conn[v] & (d & 1 ? 5 : 10)));
    const cost = new Array(N).fill(Infinity), prev = new Int32Array(N).fill(-1), via = new Int32Array(N).fill(-1), queue = [];
    const push = (i, c, from, over = -1) => {
      if (c >= cost[i]) return;
      cost[i] = c; prev[i] = from; via[i] = over;
      (queue[c] ??= []).push(i);
    };
    const bi = g.I(b.x, b.y);
    for (const d of b.t === 'gate' ? [g.gateDir(b)] : [0, 1, 2, 3]) {
      const s = g.nb(bi, d);
      if (ok(s) && !S.rail[s]) push(s, step(s), -1);
    }
    for (let c = 0; c < queue.length; c++) {
      for (const u of queue[c] ?? []) {
        if (cost[u] !== c) continue;
        if (S.road[u] && S.conn[u] && !S.rail[u]) {
          const path = [];
          for (let x = u; x >= 0; x = prev[x]) { path.unshift(x); if (via[x] >= 0) path.unshift(via[x]); }
          return path;
        }
        for (let d = 0; d < 4; d++) {
          const v = g.nb(u, d);
          if (!ok(v)) continue;
          if (!S.rail[v]) { push(v, c + step(v), u); continue; }
          const w = g.nb(v, d);
          if (railOK(v, d) && ok(w) && !S.rail[w]) push(w, c + 1 + step(w), u, v);
        }
      }
    }
    return null;
  };
  // every house and place without a street gets one, as far as the Werkhof's pieces reach
  const connect = () => {
    let built = false;
    for (const b of S.b) {
      if (b.door >= 0) continue;
      const path = way(b);
      if (!path) continue;
      const need = {};
      for (const i of path) if (!S.road[i]) need[piece(i)] = (need[piece(i)] ?? 0) + 1;
      if (Object.entries(need).some(([k, n]) => g.free(k) < n)) continue;
      for (let k = 0; k < path.length; k++) {
        if (!S.road[path[k]]) { g.placeRoad(path[k]); built = true; }
        if (k) g.link(path[k - 1], path[k]);
      }
    }
    if (built) g.flush();
  };
  // Kreisel and Ampeln at the busiest junctions, parks on grass between houses
  const furnish = () => {
    const junctions = () => [...S.road.keys()].filter((i) => S.road[i] && !S.rail[i] && !S.kind[i] && !S.stop[i] && g.deg(i) >= 3)
      .sort((a, b) => g.deg(b) - g.deg(a) || g.heat[b] - g.heat[a] || a - b);
    for (const i of junctions()) { if (g.free('kreisel') < 1) break; g.toggleKreisel(i); }
    for (const i of junctions()) { if (g.free('ampel') < 1) break; g.placeLight(i); }
    for (let i = 0; i < N && g.free('park') > 0; i++) {
      if (S.ter[i] !== GRASS || S.road[i] || S.rail[i] || g.bld[i] >= 0 || !g.inBounds(i) || g.isStake(i)) continue;
      const x = i % S.cols, y = Math.floor(i / S.cols);
      let homes = 0, street = false;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (x + dx < 0 || y + dy < 0 || x + dx >= S.cols || y + dy >= S.rows) continue;
        const j = g.I(x + dx, y + dy);
        if (g.bld[j] >= 0 && S.b[g.bld[j]].t === 'house') homes++;
        if (S.road[j] && Math.abs(dx) + Math.abs(dy) === 1) street = true;
      }
      if (homes >= 2 && !street) g.plantPark(i);
    }
    g.flush();
  };
  const end = (day - 1) * DAY - DAY / 4 + (hour * DAY) / 24;
  for (let n = 1; S.time < end; n++) {
    for (let k = 0; k < 30; k++) g.tick(1 / 30);
    const v = S.yr.vote;
    if (v) g.vote(TASTE.indexOf(v.b.item) < TASTE.indexOf(v.a.item) ? 'b' : 'a');
    if (n % 6 === 0) connect();
    if (n % 10 === 0) furnish();
  }
  g.flush();
}, UNTIL);
await page.locator('dialog#dlg[open] [data-a=go]').click();
await page.waitForFunction(() => !document.querySelector('dialog#dlg[open]') && !window.__kg.cam.gliding());
// closer than the fitted view (the wide picture would leave fog at both sides), on the middle of the village's places
await page.evaluate(() => {
  const app = window.__kg, ds = app.g.s.b.filter((b) => b.t !== 'house' && b.q >= 0);
  const x = ds.reduce((a, b) => a + b.x, 0) / ds.length, y = ds.reduce((a, b) => a + b.y, 0) / ds.length;
  let [sx, sy] = app.cam.toScreen(x * 32 + 16, y * 32 + 16);
  app.cam.zoomAt(sx, sy, 1.75);
  [sx, sy] = app.cam.toScreen(x * 32 + 16, y * 32 + 16);
  app.cam.pan(app.cam.W / 2 - sx, app.cam.H / 2 - sy);
});
await page.waitForTimeout(1600);
// no news over the picture (a new quarter, a badge)
await page.addStyleTag({ content: '#toast { display: none !important; }' });
await page.waitForTimeout(300);
await page.screenshot({ path: new URL('../public/icons/og.png', import.meta.url).pathname });
await browser.close();
console.log('og.png written');
