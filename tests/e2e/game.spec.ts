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

async function start(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('/#e2e');
  await expect(page.locator('dialog[open] h2')).toHaveText('Kreiselglück');
  return errors;
}

test('boots, starts and shows the tutorial', async ({ page }) => {
  const errors = await start(page);
  await page.getByRole('button', { name: 'Los geht’s' }).click();
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await expect(page.locator('#tutorial')).toBeVisible();
  await expect(page.locator('#t-level')).toHaveText('Stufe 1');
  expect(errors).toEqual([]);
});

test('dragging a road connects the waiting family', async ({ page, isMobile }) => {
  test.skip(isMobile, 'mouse drag');
  const errors = await start(page);
  await page.getByRole('button', { name: 'Los geht’s' }).click();
  const path: number[] = await page.evaluate(() => {
    const g = (window as any).__kg.g, S = g.s, C = S.cols;
    const house = g.houses().find((b: any) => b.door < 0);
    const nbs = (i: number) => [i - C, i + 1, i + C, i - 1].filter((j) => j >= 0 && j < S.road.length && Math.abs((j % C) - (i % C)) <= 1);
    const ok = (i: number) => g.bld[i] < 0 && S.ter[i] !== 1 && S.ter[i] !== 3;
    const prev = new Map<number, number>(), q: number[] = [];
    for (const s of nbs(house.y * C + house.x).filter(ok)) { prev.set(s, -1); q.push(s); }
    let end = -1;
    for (let h = 0; h < q.length; h++) {
      const u = q[h];
      if (S.road[u]) { end = u; break; }
      for (const v of nbs(u)) if (ok(v) && !prev.has(v)) { prev.set(v, u); q.push(v); }
    }
    const out: number[] = [];
    for (let u = end; u >= 0; u = prev.get(u)!) out.push(u);
    return out.reverse();
  });
  expect(path.length).toBeGreaterThan(1);
  const [x0, y0] = await tileXY(page, path[0]);
  await page.mouse.move(x0, y0);
  await page.mouse.down();
  for (const i of path) {
    const [x, y] = await tileXY(page, i);
    await page.mouse.move(x, y, { steps: 4 });
  }
  await page.mouse.up();
  await expect.poll(() => page.evaluate(() => (window as any).__kg.g.houses().every((b: any) => b.door >= 0))).toBe(true);
  await expect(page.locator('#tutorial')).toContainText('Herz');
  expect(errors).toEqual([]);
});

test('settings switch the language and persist', async ({ page }) => {
  await start(page);
  await page.getByRole('button', { name: 'Einstellungen' }).click();
  await page.locator('label.card', { hasText: 'English' }).click();
  await expect(page.locator('dialog[open] h2')).toHaveText('Settings');
  await page.reload();
  await expect(page.getByRole('button', { name: 'Settings' })).toBeVisible();
});

test('a save can be exported and imported again', async ({ page }) => {
  await start(page);
  await page.getByRole('button', { name: 'Spielstand' }).click();
  const code = await page.locator('#sv-out').inputValue();
  expect(code.startsWith('KG2.')).toBe(true);
  const town = await page.evaluate(() => (window as any).__kg.g.s.town);
  await page.locator('#sv-in').fill('kaputt');
  await page.getByRole('button', { name: 'Laden' }).click();
  await expect(page.locator('#sv-err')).toBeVisible();
  await page.locator('#sv-in').fill(code);
  await page.getByRole('button', { name: 'Laden' }).click();
  await expect(page.locator('#toast')).toContainText(town);
});

test('new village dialog creates the chosen landscape', async ({ page }) => {
  await start(page);
  await page.getByRole('button', { name: 'Neues Dorf' }).click();
  await page.locator('#nv-name').fill('Testwil');
  await page.locator('label.card', { hasText: 'Bergtal' }).click();
  await page.locator('label.card', { hasText: 'Freies Bauen' }).click();
  await page.getByRole('button', { name: 'Dorf gründen' }).click();
  await expect(page.locator('#town')).toHaveText('Testwil');
  const s = await page.evaluate(() => { const s = (window as any).__kg.g.s; return { map: s.mapType, sandbox: s.sandbox }; });
  expect(s).toEqual({ map: 'alps', sandbox: true });
  await expect(page.locator('#t-money')).toHaveText('unbegrenzt');
});

test('layout never scrolls sideways', async ({ page }) => {
  await start(page);
  await page.getByRole('button', { name: 'Los geht’s' }).click();
  const w = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
  expect(w[0]).toBeLessThanOrEqual(w[1]);
});

test('camera gestures, right-click erase and undo', async ({ page, isMobile }) => {
  test.skip(isMobile, 'mouse gestures');
  const errors = await start(page);
  await page.getByRole('button', { name: 'Los geht’s' }).click();
  const cam = () => page.evaluate(() => { const a = (window as any).__kg; return { s: a.cam.s, ox: a.cam.ox, roads: a.g.s.road.reduce((x: number, y: number) => x + y, 0) }; });
  const fit = await cam();
  await page.mouse.move(640, 400);
  await page.mouse.wheel(0, -500);
  const zoomed = await cam();
  expect(zoomed.s).toBeGreaterThan(fit.s);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(560, 360, { steps: 5 });
  await page.mouse.up({ button: 'right' });
  const panned = await cam();
  expect(panned.ox).not.toBe(zoomed.ox);
  expect(panned.roads).toBe(fit.roads);
  await page.keyboard.press('0');
  const end = await page.evaluate(() => (window as any).__kg.g.s.road.findIndex((r: number, k: number) => r && (window as any).__kg.g.rdeg(k) === 1));
  const [x, y] = await tileXY(page, end);
  await page.mouse.click(x, y, { button: 'right' });
  expect((await cam()).roads).toBe(fit.roads - 1);
  await page.keyboard.press('Control+z');
  expect((await cam()).roads).toBe(fit.roads);
  expect(errors).toEqual([]);
});

test('Escape opens the menu, Enter founds a village', async ({ page, isMobile }) => {
  test.skip(isMobile, 'keyboard');
  const errors = await start(page);
  await page.getByRole('button', { name: 'Los geht’s' }).click();
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await page.locator('#cv').focus();
  await page.keyboard.press('Escape');
  await expect(page.locator('dialog[open] h2')).toHaveText('Kreiselglück');
  // a fresh village without hearts yet (the open menu stops the clock); with progress Enter only asks first
  await page.evaluate(() => { (window as any).__kg.hasProgress = false; });
  await page.getByRole('button', { name: 'Neues Dorf' }).click();
  await page.locator('#nv-name').fill('Enterwil');
  await page.locator('#nv-name').press('Enter');
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await expect(page.locator('#town')).toHaveText('Enterwil');
  expect(errors).toEqual([]);
});

test('switching language refreshes the funds label', async ({ page }) => {
  await start(page);
  await page.getByRole('button', { name: 'Neues Dorf' }).click();
  await page.locator('label.card', { hasText: 'Freies Bauen' }).click();
  await page.getByRole('button', { name: 'Dorf gründen' }).click();
  await expect(page.locator('#t-money')).toHaveText('unbegrenzt');
  await page.locator('#b-menu').click();
  await page.getByRole('button', { name: 'Einstellungen' }).click();
  await page.locator('label.card', { hasText: 'English' }).click();
  await expect(page.locator('#t-money')).toHaveText('unlimited');
});
