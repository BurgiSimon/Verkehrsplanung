import { expect, test, type Page } from '@playwright/test';

test.use({ locale: 'de-CH' });

/** Screen position of a tile centre, via the e2e hook. */
async function tileXY(page: Page, i: number): Promise<[number, number]> {
  return page.evaluate((i) => {
    const app = (window as any).__kg;
    const cv = document.getElementById('cv')!.getBoundingClientRect();
    const C = app.g.s.cols;
    const [x, y] = app.cam.toScreen((i % C) * 32 + 16, Math.floor(i / C) * 32 + 16);
    return [cv.left + x, cv.top + y] as [number, number];
  }, i);
}

/** Opens the game (a random village unless the hash names one) and closes the start menu. */
async function start(page: Page, hash = '#e2e'): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('/' + hash);
  await expect(page.locator('dialog[open] h2')).toHaveText('Kreiselglück');
  await page.getByRole('button', { name: 'Los geht’s' }).click();
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  return errors;
}

test('a house without a road is one problem in the goals panel, not two', async ({ page }) => {
  const errors = await start(page);
  // take the street away from every house, then let the families wait a while
  await page.evaluate(() => {
    const g = (window as any).__kg.g;
    for (let i = 0; i < g.s.road.length; i++) if (g.s.road[i]) g.removeRoad(i);
    g.flush();
    for (let k = 0; k < 30 * 8; k++) g.tick(1 / 30);
  });
  const body = page.locator('#g-body');
  await expect(body).toContainText('Strasse vor der Tür');
  await expect(body).not.toContainText('keinen Weg');
  expect(errors).toEqual([]);
});

test('today’s trips are still there after a reload', async ({ page }) => {
  await start(page);
  const before = await page.evaluate(() => {
    const app = (window as any).__kg, g = app.g;
    g.s.stats.today.trips += 7;
    g.s.stats.today.time += 70;
    app.save();
    return g.todayStats().trips;
  });
  expect(before).toBeGreaterThanOrEqual(7);
  await page.reload();
  await expect(page.locator('dialog[open] h2')).toHaveText('Kreiselglück');
  const after = await page.evaluate(() => (window as any).__kg.g.todayStats().trips);
  expect(after).toBeGreaterThanOrEqual(before);
});

/** The tree nearest to the middle of the screen that no panel covers. */
async function treeNearMiddle(page: Page): Promise<number> {
  return page.evaluate(() => {
    const app = (window as any).__kg, g = app.g, el = document.getElementById('cv')!, cv = el.getBoundingClientRect();
    let best = -1, bd = Infinity;
    for (let k = 0; k < g.s.ter.length; k++) {
      if (g.s.ter[k] !== 2) continue;
      const [x, y] = app.cam.toScreen((k % g.s.cols) * 32 + 16, Math.floor(k / g.s.cols) * 32 + 16);
      const d = Math.hypot(x - cv.width / 2, y - cv.height / 2);
      if (d < bd && document.elementFromPoint(cv.left + x, cv.top + y) === el) { bd = d; best = k; }
    }
    return best;
  });
}

test('the eraser shows the fee for clearing a tree', async ({ page, isMobile }) => {
  test.skip(isMobile, 'hover tooltip and tool prices are desktop only');
  const errors = await start(page);
  await page.keyboard.press('6');
  // the long form shows here (phones show «CHF 2»; screen readers always get the long form)
  const price = page.locator('.tool[data-tool=erase] small .lg');
  await expect(price).toHaveText('Baum CHF 2');
  await expect(price).toBeVisible();
  const i = await treeNearMiddle(page);
  expect(i).toBeGreaterThanOrEqual(0);
  const [x, y] = await tileXY(page, i);
  await page.mouse.move(x - 3, y - 3);
  await page.mouse.move(x, y, { steps: 3 });
  await expect(page.locator('#tip')).toHaveText('Baum fällen · CHF 2');
  // money minus income: only what was spent changes it
  const spent = () => page.evaluate(() => { const s = (window as any).__kg.g.s; return s.earned - s.money; });
  const before = await spent();
  await page.mouse.click(x, y);
  await expect.poll(() => page.evaluate((i) => (window as any).__kg.g.s.ter[i], i)).toBe(0);
  expect(await spent()).toBe(before + 2);
  await expect(page.locator('#toast')).toHaveText('Baum gefällt · − CHF 2');
  expect(errors).toEqual([]);
});

test('a single tap that clears a tree says what it cost', async ({ page, isMobile }) => {
  const errors = await start(page);
  await page.locator('.tool[data-tool=erase]').click();
  const i = await treeNearMiddle(page);
  expect(i).toBeGreaterThanOrEqual(0);
  const [x, y] = await tileXY(page, i);
  if (isMobile) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
  await expect.poll(() => page.evaluate((i) => (window as any).__kg.g.s.ter[i], i)).toBe(0);
  await expect(page.locator('#toast')).toHaveText('Baum gefällt · − CHF 2');
  expect(errors).toEqual([]);
});

test('the eraser warns before a tree the town cannot pay for', async ({ page, isMobile }) => {
  test.skip(isMobile, 'hover tooltip is desktop only');
  const errors = await start(page);
  await page.keyboard.press('6');
  await page.evaluate(() => { (window as any).__kg.g.s.money = 1; });
  const i = await treeNearMiddle(page);
  const [x, y] = await tileXY(page, i);
  await page.mouse.move(x - 3, y - 3);
  await page.mouse.move(x, y, { steps: 3 });
  await expect(page.locator('#tip')).toHaveText('Baum fällen · CHF 2 · zu wenig Geld');
  expect(await page.evaluate(() => (window as any).__kg.r.hover?.ok)).toBe(false);
  // with the fee in the till it is a valid spot again
  await page.evaluate(() => { (window as any).__kg.g.s.money = 2; });
  await page.mouse.move(x + 1, y + 1);
  await expect(page.locator('#tip')).toHaveText('Baum fällen · CHF 2');
  expect(await page.evaluate(() => (window as any).__kg.r.hover?.ok)).toBe(true);
  expect(errors).toEqual([]);
});

test('clearing several trees in one stroke says what they cost together', async ({ page, isMobile }) => {
  // a village with open grass in view on both screens, so the four trees always find a row
  const errors = await start(page, '#e2e&mode=cozy&seed=4711');
  // four trees in a row on open grass, then let their toasts pass
  const row = await page.evaluate(() => {
    const app = (window as any).__kg, g = app.g, S = g.s, C = S.cols, el = document.getElementById('cv')!, cv = el.getBoundingClientRect();
    S.tutorial = -1;
    (document.getElementById('goals') as HTMLDetailsElement).open = false;
    const hit = (k: number) => {
      const [x, y] = app.cam.toScreen((k % C) * 32 + 16, Math.floor(k / C) * 32 + 16);
      return document.elementFromPoint(cv.left + x, cv.top + y) === el;
    };
    for (let i = 0; i < S.road.length; i++) {
      const tiles = [0, 1, 2, 3].map((k) => i + k);
      if ((i % C) + 3 >= C || !tiles.every((k) => S.ter[k] === 0 && !S.road[k] && !S.rail[k] && g.bld[k] < 0 && hit(k))) continue;
      for (const k of tiles) g.plant(k);
      return tiles;
    }
    return [];
  });
  expect(row).toHaveLength(4);
  await expect(page.locator('#toast .toast')).toHaveCount(0, { timeout: 8000 });
  await page.locator('.tool[data-tool=erase]').click();
  const spent = () => page.evaluate(() => { const s = (window as any).__kg.g.s; return s.earned - s.money; });
  const before = await spent();
  const pts = await Promise.all(row.map((k) => tileXY(page, k)));
  if (isMobile) {
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', [x, y]: number[]) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });
    await touch('touchStart', pts[0]);
    for (const p of pts) await touch('touchMove', p);
    await touch('touchEnd', pts[3]);
  } else {
    await page.mouse.move(pts[0][0], pts[0][1]);
    await page.mouse.down();
    for (const p of pts) await page.mouse.move(p[0], p[1], { steps: 2 });
    await page.mouse.up();
  }
  await expect.poll(() => page.evaluate((row) => row.map((k) => (window as any).__kg.g.s.ter[k]), row)).toEqual([0, 0, 0, 0]);
  expect(await spent()).toBe(before + 8);
  await expect(page.locator('#toast .toast.show')).toHaveText('− CHF 8');
  expect(errors).toEqual([]);
});
