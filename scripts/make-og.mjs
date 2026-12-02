// Renders public/icons/og.png (1200×630) from a live game scene.
// Needs `npm run build && npm run preview` running on :4173.
import { chromium } from '@playwright/test';

const exe = process.env.PW_CHROMIUM;
const browser = await chromium.launch(exe ? { executablePath: exe } : {});
const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1, locale: 'de-CH' });
await page.addInitScript(() => { let s = 4242; Math.random = () => (s = (s * 16807) % 2147483647) / 2147483647; });
await page.goto('http://localhost:4173/#e2e');
await page.waitForTimeout(600);
await page.evaluate(() => {
  const app = window.__kg, g = app.g, S = g.s, C = S.cols;
  const lay = (x0, y0, x1, y1) => {
    let prev = -1;
    const dx = Math.sign(x1 - x0), dy = Math.sign(y1 - y0);
    for (let x = x0, y = y0; ; x += dx, y += dy) {
      const i = y * C + x;
      if (g.bld[i] < 0 && S.ter[i] !== 3 && g.placeRoad(i, 1)) { if (prev >= 0) g.link(prev, i); prev = i; } else prev = -1;
      if (x === x1 && y === y1) break;
    }
  };
  S.sandbox = true;
  const [sx, sy] = S.start;
  for (const y of [sy - 3, sy, sy + 3]) lay(2, y, C - 3, y);
  for (const x of [sx - 3, sx, sx + 3, sx + 6]) lay(x, 2, x, S.rows - 3);
  for (let k = 0; k < 4; k++) g.levelUp();
  g.flush();
  for (let i = 0; i < S.road.length; i++) if (S.road[i] && g.rdeg(i) >= 4) { g.toggleKreisel(i); }
  g.flush();
  S.sandbox = false;
  S.tutorial = -1;
  for (let k = 0; k < 30 * 120; k++) g.tick(1 / 30);
  g.flush();
  S.time = 160 * (1 + (10.5 - 6) / 24);
  document.querySelector('dialog').close();
  document.getElementById('goals').open = false;
  app.resize();
  app.cam.fit();
  app.cam.zoomAt(600, 340, 1.25);
  S.mood = 84;
  app.refreshTools();
  app.setPaused(true);
});
await page.waitForTimeout(2600);
await page.evaluate(() => document.getElementById('toast').classList.remove('show'));
await page.waitForTimeout(400);
await page.screenshot({ path: new URL('../public/icons/og.png', import.meta.url).pathname });
await browser.close();
console.log('og.png written');
