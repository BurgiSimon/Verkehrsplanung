import { expect, test, type Page } from '@playwright/test';

/** Phones and tablets: layout from 320 px up, the inspector sheet, touch gestures and hints. */
test.use({ locale: 'de-CH' });

async function start(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('/#e2e');
  await expect(page.locator('dialog[open] h2')).toHaveText('Kreiselglück');
  await page.getByRole('button', { name: 'Los geht’s' }).click();
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  return errors;
}

/** Page position of a tile centre and the element a finger would hit there. */
async function tilePoint(page: Page, i: number): Promise<{ x: number; y: number; hit: string }> {
  return page.evaluate((i) => {
    const app = (window as any).__kg, cv = document.getElementById('cv')!.getBoundingClientRect(), C = app.g.s.cols;
    const [sx, sy] = app.cam.toScreen((i % C) * 32 + 16, Math.floor(i / C) * 32 + 16);
    const x = cv.left + sx, y = cv.top + sy, el = document.elementFromPoint(x, y);
    return { x, y, hit: el?.id ?? '' };
  }, i);
}

/** Builds a four-way junction on open grass, as far down (or right) on the map as possible. */
async function buildJunction(page: Page, toward: 'bottom' | 'right'): Promise<number> {
  return page.evaluate((toward) => {
    const g = (window as any).__kg.g, S = g.s, C = S.cols;
    const ok = (i: number) => i >= 0 && i < S.road.length && g.bld[i] < 0 && S.ter[i] === 0 && !S.road[i];
    let best = -1, score = -1;
    for (let i = 0; i < S.road.length; i++) {
      const x = i % C, y = Math.floor(i / C);
      if (x < 1 || x > C - 2 || y < 1 || y > S.rows - 2 || ![i, i - 1, i + 1, i - C, i + C].every(ok)) continue;
      const s = toward === 'bottom' ? y : x;
      if (s > score) { score = s; best = i; }
    }
    g.placeRoad(best);
    for (const j of [best - 1, best + 1, best - C, best + C]) { g.placeRoad(j); g.link(best, j); }
    g.toggleKreisel(best);
    g.flush();
    return best;
  }, toward);
}

/** Lots of money and level 4, no tutorial and closed goals: a free map to play on. */
async function freePlay(page: Page): Promise<void> {
  await page.evaluate(() => {
    const app = (window as any).__kg, S = app.g.s;
    S.money = 5000; S.level = 4; S.tutorial = -1;
    (document.getElementById('goals') as HTMLDetailsElement).open = false;
  });
  await expect(page.locator('#tutorial')).toBeHidden();
}

test('header and tool tray fit on phones from 320 px wide', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'phone layouts');
  const errors = await start(page);
  for (const [width, height] of [[320, 568], [360, 640], [390, 844], [568, 320], [640, 360], [844, 390]]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => { (window as any).__kg.g.s.money = 12500; });
    await page.waitForTimeout(400);
    const bad = await page.evaluate(() => {
      const out: string[] = [];
      for (const e of document.querySelectorAll<HTMLElement>('.chip, .ctrl .ib, .tool, h1')) {
        const r = e.getBoundingClientRect();
        if (!r.width) continue;
        // inside the window and inside every scrolling or clipping parent
        let lo = 0, hi = innerWidth;
        for (let p = e.parentElement; p; p = p.parentElement) {
          if (getComputedStyle(p).overflowX === 'visible') continue;
          const pr = p.getBoundingClientRect();
          lo = Math.max(lo, pr.left); hi = Math.min(hi, pr.right);
        }
        if (r.left < lo - 0.5 || r.right > hi + 0.5) out.push(`${e.id || e.className} cut`);
        const touch = e.matches('.tool, .ctrl .ib') && (r.width < 44 || r.height < 44);
        if (touch) out.push(`${e.id || e.className} ${Math.round(r.width)}x${Math.round(r.height)}`);
      }
      for (const id of ['b-undo', 'c-level']) if (!document.getElementById(id)!.getBoundingClientRect().width) out.push(`${id} hidden`);
      if (document.documentElement.scrollWidth > innerWidth) out.push('page scrolls sideways');
      return out;
    });
    expect(bad, `${width}x${height}`).toEqual([]);
  }
  expect(errors).toEqual([]);
});

test('on phones the tutorial folds into a pill while the inspector is open', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'phone layout');
  const errors = await start(page);
  await expect(page.locator('#tutorial p')).toBeVisible();
  await page.evaluate(() => { const a = (window as any).__kg; a.inspect({ kind: 'building', id: a.g.s.b.findIndex((b: any) => b.t === 'house') }); });
  await expect(page.locator('#inspector')).toBeVisible();
  await expect(page.locator('#tutorial p')).toBeHidden();
  const pill = page.locator('.tut-pill');
  await expect(pill).toHaveText('Einführung 1/6');
  // nothing lies on top of the inspector
  const covered = await page.evaluate(() => {
    const el = document.getElementById('inspector')!, r = el.getBoundingClientRect(), out: number[] = [];
    for (let y = r.top + 4; y < r.bottom - 4; y += 12) if (!el.contains(document.elementFromPoint(r.left + r.width / 2, y))) out.push(Math.round(y));
    return out;
  });
  expect(covered).toEqual([]);
  await pill.tap();
  await expect(page.locator('#tutorial p')).toBeVisible();
  await page.locator('.tut-min').tap();
  await expect(page.locator('#tutorial p')).toBeHidden();
  await page.locator('#inspector .x').tap();
  await expect(page.locator('#tutorial p')).toBeVisible();
  await expect(pill).toBeHidden();
  expect(errors).toEqual([]);
});

test('a tap on the map with the inspector open only closes it', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'touch');
  const errors = await start(page);
  await freePlay(page);
  await page.evaluate(() => { const a = (window as any).__kg; a.inspect({ kind: 'building', id: a.g.s.b.findIndex((b: any) => b.t === 'house') }); });
  await expect(page.locator('#inspector')).toBeVisible();
  const grass = await page.evaluate(() => {
    const app = (window as any).__kg, g = app.g, S = g.s, C = S.cols, cv = document.getElementById('cv')!.getBoundingClientRect();
    for (let i = 0; i < S.road.length; i++) {
      if (S.ter[i] !== 0 || S.road[i] || g.bld[i] >= 0) continue;
      const [x, y] = app.cam.toScreen((i % C) * 32 + 16, Math.floor(i / C) * 32 + 16);
      if (document.elementFromPoint(cv.left + x, cv.top + y)?.id === 'cv') return i;
    }
    return -1;
  });
  expect(grass).toBeGreaterThanOrEqual(0);
  const before = await page.evaluate(() => { const g = (window as any).__kg.g; return [g.editN, g.s.money]; });
  const p = await tilePoint(page, grass);
  await page.touchscreen.tap(p.x, p.y);
  await expect(page.locator('#inspector')).toBeHidden();
  expect(await page.evaluate(() => { const g = (window as any).__kg.g; return [g.editN, g.s.money]; })).toEqual(before);
  // with the inspector closed the same tap builds, and says what it cost
  await page.touchscreen.tap(p.x, p.y);
  await expect.poll(() => page.evaluate((i) => (window as any).__kg.g.s.road[i], grass)).toBeGreaterThan(0);
  await expect(page.locator('#toast')).toHaveText('− CHF 10');
  expect(errors).toEqual([]);
});

test('a selected junction is moved out from under the inspector', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'phone layout');
  const errors = await start(page);
  await freePlay(page);
  for (const [size, toward] of [[{ width: 390, height: 844 }, 'bottom'], [{ width: 844, height: 390 }, 'right']] as const) {
    await page.setViewportSize(size);
    // wait until the game has seen the new size
    await expect.poll(() => page.evaluate(() => (window as any).__kg.cam.W === document.getElementById('stage')!.clientWidth)).toBe(true);
    await page.evaluate(() => (window as any).__kg.cam.fit());
    const j = await buildJunction(page, toward);
    const p = await tilePoint(page, j);
    expect(p.hit).toBe('cv');
    await page.touchscreen.tap(p.x, p.y);
    await expect(page.locator('#inspector h2')).toHaveText('Kreisel');
    // the camera glides until the junction is clear of the panel
    await expect.poll(async () => (await tilePoint(page, j)).hit).toBe('cv');
    const box = (await page.locator('#inspector').boundingBox())!;
    const q = await tilePoint(page, j);
    if (toward === 'bottom') expect(q.y).toBeLessThan(box.y - 16);
    else expect(q.x).toBeLessThan(box.x - 16);
    await page.locator('#inspector .x').tap();
  }
  expect(errors).toEqual([]);
});

test('cars can be tapped on touch screens', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'touch');
  const errors = await start(page);
  await freePlay(page);
  // connect every home to the road network, then let the village run until a car is on the road
  await page.evaluate(() => {
    const app = (window as any).__kg, g = app.g, S = g.s, C = S.cols;
    const nbs = (i: number) => [i - C, i + 1, i + C, i - 1].filter((j) => j >= 0 && j < S.road.length && Math.abs((j % C) - (i % C)) <= 1);
    const ok = (i: number) => g.bld[i] < 0 && S.ter[i] !== 1 && S.ter[i] !== 3;
    for (const house of g.houses().filter((b: any) => b.door < 0)) {
      const prev = new Map<number, number>(), q: number[] = [];
      for (const s of nbs(house.y * C + house.x).filter(ok)) { prev.set(s, -1); q.push(s); }
      let end = -1;
      for (let h = 0; h < q.length && end < 0; h++) {
        const u = q[h];
        if (S.road[u]) end = u;
        else for (const v of nbs(u)) if (ok(v) && !prev.has(v)) { prev.set(v, u); q.push(v); }
      }
      let last = -1;
      for (let u = end; u >= 0; u = prev.get(u)!) { g.placeRoad(u); if (last >= 0) g.link(last, u); last = u; }
    }
    app.setPaused(true);
  });
  const car = await page.evaluate(() => {
    const app = (window as any).__kg, g = app.g, cv = document.getElementById('cv')!.getBoundingClientRect();
    for (let k = 0; k < 3000; k++) {
      g.tick(1 / 25);
      for (const c of g.cars) {
        if (c.dead || c.st !== 'drive' || c.kind === 'truck') continue;
        // a car on a plain road tile (not on a driveway or junction)
        const i = Math.floor(c.y / 32) * g.s.cols + Math.floor(c.x / 32);
        if (!g.s.road[i] || g.s.kind[i] !== 0 || g.bld[i] >= 0) continue;
        const [x, y] = app.cam.toScreen(c.x, c.y);
        if (document.elementFromPoint(cv.left + x, cv.top + y)?.id === 'cv') return { x: cv.left + x, y: cv.top + y, name: c.home.n };
      }
    }
    return null;
  });
  expect(car).not.toBeNull();
  const before = await page.evaluate(() => (window as any).__kg.g.editN);
  await page.touchscreen.tap(car!.x, car!.y);
  await expect(page.locator('#inspector h2')).toHaveText(`Auto der Familie ${car!.name}`);
  expect(await page.evaluate(() => (window as any).__kg.g.editN)).toBe(before);
  expect(errors).toEqual([]);
});

test('a pinch with one finger on the tutorial zooms the map and builds nothing', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'touch');
  const errors = await start(page);
  const cdp = await page.context().newCDPSession(page);
  const send = (type: string, pts: { x: number; y: number }[]) =>
    cdp.send('Input.dispatchTouchEvent', { type: type as 'touchStart', touchPoints: pts.map((p, id) => ({ ...p, id })) });
  await expect(page.locator('#tutorial')).toBeVisible();
  const top = (await page.locator('#tutorial').boundingBox())!.y;
  const map = { x: 200, y: top - 70 }, panel = { x: 200, y: top + 30 };
  for (const first of ['map', 'panel']) {
    await page.evaluate(() => (window as any).__kg.cam.fit());
    // a road the first finger may have started is taken back when the second finger lands
    const state = () => page.evaluate(() => { const a = (window as any).__kg; return { s: a.cam.s, roads: a.g.s.road.join(''), money: a.g.s.money }; });
    const before = await state();
    const [a, b] = first === 'map' ? [map, panel] : [panel, map];
    await send('touchStart', [a]);
    await send('touchStart', [a, b]);
    for (let k = 1; k <= 10; k++) {
      const d = (first === 'map' ? -1 : 1) * k * 8;
      await send('touchMove', [{ x: a.x, y: a.y + d }, { x: b.x, y: b.y - d }]);
    }
    await send('touchEnd', []);
    const after = await state();
    expect(after.s, first).toBeGreaterThan(before.s * 1.5);
    expect(after.roads, first).toBe(before.roads);
    expect(after.money, first).toBe(before.money);
  }
  expect(errors).toEqual([]);
});

test('pinching the header, tool tray or a dialog does not zoom the page', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'touch');
  await page.goto('/#e2e');
  await expect(page.locator('dialog[open] h2')).toHaveText('Kreiselglück');
  const cdp = await page.context().newCDPSession(page);
  const spread = async (sel: string) => {
    const r = (await page.locator(sel).boundingBox())!, x = r.x + r.width / 2, y = r.y + Math.min(r.height / 2, 30);
    const pts = (k: number) => [{ x: x - 10 - k * 12, y, id: 0 }, { x: x + 10 + k * 12, y, id: 1 }];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pts(0) });
    for (let k = 1; k <= 12; k++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pts(k) });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    return page.evaluate(() => visualViewport!.scale);
  };
  expect(await spread('dialog[open]')).toBe(1);
  await page.getByRole('button', { name: 'Los geht’s' }).click();
  expect(await spread('nav#tools')).toBe(1);
  expect(await spread('header.top')).toBe(1);
});

test('touch screens show prices, touch hints and no keyboard shortcuts', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'touch');
  const errors = await start(page);
  await expect(page.locator('.tool[data-tool=road] small .sh')).toBeVisible();
  await expect(page.locator('.tool[data-tool=road] small .sh')).toHaveText('CHF 10');
  await expect(page.locator('.tool[data-tool=kreisel] small .sh')).toBeVisible();
  await expect(page.locator('.tool[data-tool=kreisel] small .sh')).toHaveText('Stufe 2');
  await expect(page.locator('#b-undo small')).toHaveText('');
  await page.locator('#b-menu').tap();
  await page.getByRole('button', { name: 'Anleitung' }).tap();
  const help = page.locator('dialog[open] .help');
  await expect(help).toContainText('zwei Fingern');
  await expect(help).not.toContainText('Rechtsklick');
  await expect(help).not.toContainText('Tasten');
  await page.locator('dialog[open] [data-a=back]').tap();
  await page.getByRole('button', { name: 'Spielstand' }).tap();
  // iOS zooms into text fields under 16 px
  expect(await page.locator('#sv-in').evaluate((e) => getComputedStyle(e).fontSize)).toBe('16px');
  expect(errors).toEqual([]);
});

test('statistics tiles keep words whole and badges show progress on their own line', async ({ page }) => {
  const errors = await start(page);
  await page.evaluate(() => { const S = (window as any).__kg.g.s; S.mood = 72; S.trips = 37; });
  await page.locator('#b-menu').click();
  await page.locator('dialog[open] [data-a=stats]').click();
  const tiles = page.locator('dialog[open] .kpi');
  await expect(tiles.nth(1).locator('b')).toHaveText('–');
  await expect(tiles.nth(3).locator('b')).toHaveText(/^\d+\u00a0%$/);
  // every label fits on one line
  const tall = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('dialog[open] .kpi span')]
    .filter((s) => s.getBoundingClientRect().height > parseFloat(getComputedStyle(s).fontSize) * 1.8).map((s) => s.textContent));
  expect(tall).toEqual([]);
  await page.locator('dialog[open] [data-a=back]').click();
  await page.locator('dialog[open] [data-a=ach]').click();
  const prog = page.locator('dialog[open] .badge .prog');
  await expect(prog.first()).toHaveText('37 von 100');
  await expect(page.locator('dialog[open] .badge').filter({ hasText: 'Stufe 10' }).locator('.prog')).toHaveText('Aktuell: Stufe 1');
  const wrapped = await prog.evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().height > 20).length);
  expect(wrapped).toBe(0);
  expect(errors).toEqual([]);
});

test('a long village name is shortened in the header but readable in full', async ({ page }) => {
  await start(page);
  await page.locator('#b-menu').click();
  await page.getByRole('button', { name: 'Neues Dorf' }).click();
  await page.locator('#nv-name').fill('Oberstammheim-Unterstammheim');
  await page.getByRole('button', { name: 'Dorf gründen' }).click();
  await expect(page.locator('#town')).toHaveAttribute('title', 'Oberstammheim-Unterstammheim');
  await page.locator('#b-menu').click();
  await expect(page.locator('dialog[open] .lead')).toContainText('Oberstammheim-Unterstammheim');
});
