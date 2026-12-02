import { expect, test, type Page } from '@playwright/test';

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

test('the map never flashes black while the window is resized', async ({ page, isMobile }) => {
  test.skip(isMobile, 'desktop window');
  const errors = await start(page);
  // a second observer runs right after the game's own one: read the canvas then
  await page.evaluate(() => {
    const w = window as any, cv = document.getElementById('cv') as HTMLCanvasElement;
    w.__samples = [];
    new ResizeObserver(() => {
      const d = cv.getContext('2d')!.getImageData(Math.floor(cv.width / 2), Math.floor(cv.height / 2), 1, 1).data;
      w.__samples.push([d[0], d[1], d[2]]);
    }).observe(document.getElementById('stage')!);
  });
  for (let k = 0; k < 8; k++) {
    await page.setViewportSize({ width: 1280 - k * 37, height: 800 - k * 23 });
    await page.waitForTimeout(60);
  }
  const samples: number[][] = await page.evaluate(() => (window as any).__samples);
  expect(samples.length).toBeGreaterThan(4);
  for (const s of samples) expect(s[0] + s[1] + s[2]).toBeGreaterThan(30);
  expect(errors).toEqual([]);
});

test('the canvas follows a change of screen resolution', async ({ page, isMobile }) => {
  test.skip(isMobile, 'desktop window');
  await start(page);
  const size = () => page.evaluate(() => { const cv = document.getElementById('cv') as HTMLCanvasElement; return [cv.width, Math.round(cv.getBoundingClientRect().width)]; });
  const [w1, css1] = await size();
  expect(w1).toBe(css1);
  // same window size, sharper screen (like moving the window to a laptop display)
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 2, mobile: false });
  await expect.poll(async () => (await size())[0]).toBe(css1 * 2);
});

for (const [name, width, height] of [['portrait', 390, 844], ['landscape', 750, 340]] as const) {
  test(`town entrance and start street are not hidden under panels (${name})`, async ({ page, isMobile }) => {
    test.skip(!isMobile, 'phone layout');
    await page.setViewportSize({ width, height });
    const errors = await start(page);
    await expect(page.locator('#tutorial')).toBeVisible();
    await page.waitForTimeout(500); // let a glide to the new fit finish
    const r = await page.evaluate(() => {
      const app = (window as any).__kg, g = app.g, cv = document.getElementById('cv')!.getBoundingClientRect();
      const tile = (x: number, y: number) => {
        const [a, b] = app.cam.toScreen(x * 32, y * 32);
        return { x0: cv.left + a, y0: cv.top + b, x1: cv.left + a + 32 * app.cam.s, y1: cv.top + b + 32 * app.cam.s };
      };
      const rect = (id: string) => { const b = document.getElementById(id)!.getBoundingClientRect(); return { x0: b.left, y0: b.top, x1: b.right, y1: b.bottom }; };
      const gate = g.gate();
      return {
        gate: gate ? tile(gate.x, gate.y) : null, start: tile(g.s.start[0], g.s.start[1]),
        stage: { x0: cv.left, y0: cv.top, x1: cv.right, y1: cv.bottom }, panels: [rect('g-sum'), rect('tutorial')],
      };
    });
    type R = { x0: number; y0: number; x1: number; y1: number };
    const overlaps = (a: R, b: R) => a.x0 < b.x1 - 1 && b.x0 < a.x1 - 1 && a.y0 < b.y1 - 1 && b.y0 < a.y1 - 1;
    const inside = (a: R, b: R) => a.x0 >= b.x0 - 1 && a.y0 >= b.y0 - 1 && a.x1 <= b.x1 + 1 && a.y1 <= b.y1 + 1;
    expect(r.gate).not.toBeNull();
    for (const t of [r.gate!, r.start]) {
      expect(inside(t, r.stage)).toBe(true);
      for (const p of r.panels) expect(overlaps(t, p)).toBe(false);
    }
    expect(errors).toEqual([]);
  });
}

test('reduced motion keeps the paused map completely still', async ({ page }) => {
  await start(page);
  await page.locator('#b-menu').click();
  await page.getByRole('button', { name: 'Einstellungen' }).click();
  const sw = page.locator('#st-motion');
  await page.locator('label[for=st-motion]').click();
  await expect(sw).toBeChecked();
  expect(await sw.evaluate((e) => getComputedStyle(e).transitionDuration)).toBe('0s');
  expect(await sw.evaluate((e) => getComputedStyle(e, '::after').transitionDuration)).toBe('0s');
  await page.keyboard.press('Escape');
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await page.evaluate(() => {
    const app = (window as any).__kg;
    app.setPaused(true);
    app.r.selection = { kind: 'building', id: app.g.houses()[0].id };
  });
  await page.waitForTimeout(2000); // fading particles and chunk refreshes finish
  const shot = () => page.evaluate(() => (document.getElementById('cv') as HTMLCanvasElement).toDataURL());
  const a = await shot();
  await page.waitForTimeout(400);
  expect(await shot()).toBe(a);
});
