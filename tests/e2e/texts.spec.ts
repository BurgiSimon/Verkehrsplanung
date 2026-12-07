import { expect, test, type Page } from '@playwright/test';

/** Texts in both languages: plurals, lists, sandbox wording, accessible names, inspector lines. */

async function start(page: Page, lang: 'de' | 'en' = 'de'): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.addInitScript((l) => localStorage.setItem('kreiselglueck:settings', JSON.stringify({ lang: l })), lang);
  await page.goto('/#e2e');
  await expect(page.locator('dialog[open] h2')).toHaveText('Kreiselglück');
  await page.locator('[data-a=go]').click();
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  return errors;
}

/** Re-renders the goals panel now instead of waiting for the next HUD tick. */
const goalsText = (page: Page) => page.evaluate(() => { const a = (window as any).__kg; a.goals(); return document.getElementById('g-body')!.textContent!; });

async function newSandbox(page: Page, label: string, go: string): Promise<void> {
  await page.locator('#b-menu').click();
  await page.locator('[data-a=new]').click();
  await page.locator('label.card', { hasText: label }).click();
  await page.getByRole('button', { name: go }).click();
  await expect(page.locator('dialog[open]')).toHaveCount(0);
}

test.describe('German', () => {
  test.use({ locale: 'de-CH' });

  test('goals panel uses singular and plural forms and lists shops with articles', async ({ page }) => {
    const errors = await start(page);
    await page.evaluate(() => { (window as any).__kg.g.s.trips = 1; });
    let txt = await goalsText(page);
    expect(txt).toContain('Insgesamt 1 Herz ·');
    expect(txt).toMatch(/· \d+ Personen im Dorf/);
    await page.evaluate(() => {
      const g = (window as any).__kg.g, real = g.status.bind(g);
      g.status = () => ({ ...real(), shopsNoDoor: [{ t: 'bakery' }, { t: 'bakery' }, { t: 'cafe' }] });
    });
    txt = await goalsText(page);
    expect(txt).toContain('2 Bäckereien und das Café brauchen noch eine Strasse.');
    await page.evaluate(() => {
      const g = (window as any).__kg.g, real = Object.getPrototypeOf(g).status.bind(g);
      g.status = () => ({ ...real(), shopsNoDoor: [{ t: 'farm' }] });
    });
    expect(await goalsText(page)).toContain('Der Hofladen braucht noch eine Strasse.');
    expect(errors).toEqual([]);
  });

  test('the mood warning matches the 40 % growth limit', async ({ page }) => {
    await start(page);
    await page.evaluate(() => { (window as any).__kg.g.s.mood = 42; });
    expect(await goalsText(page)).not.toContain('Stimmung ist gedrückt');
    await page.evaluate(() => { (window as any).__kg.g.s.mood = 39; });
    expect(await goalsText(page)).toContain('darum zieht gerade niemand zu');
  });

  test('locked tools, undo label and shop toasts read naturally', async ({ page }) => {
    await start(page);
    await page.locator('.tool[data-tool=ampel]').click();
    await expect(page.locator('#toast')).toHaveText('Ampeln gibt es ab Stufe 4.');
    await expect(page.locator('#b-undo')).toHaveAccessibleName('Rückgängig');
    await expect(page.locator('#tools')).toHaveAttribute('aria-label', 'Werkzeuge');
    await page.evaluate(() => {
      const g = (window as any).__kg.g, b = g.shops().find((x: any) => x.t === 'bakery');
      g.erase(b.y * g.s.cols + b.x);
    });
    await expect(page.locator('#toast')).toHaveText('Die Bäckerei bleibt stehen.');
  });

  test('sandbox never talks about unlocks and shows free prices', async ({ page }) => {
    await start(page);
    await newSandbox(page, 'Freies Bauen', 'Dorf gründen');
    const txt = await goalsText(page);
    expect(txt).toContain('Nächste Stufe: ein Café.');
    expect(txt).not.toContain('Stufe: Kreisel');
    const tip = await page.evaluate(() => {
      const a = (window as any).__kg, S = a.g.s;
      const i = S.ter.findIndex((v: number, k: number) => v === 0 && !S.road[k] && !S.rail[k] && a.g.bld[k] < 0);
      a.tool = 'road';
      return a.tipFor(i, null, null);
    });
    expect(tip).toBe('Strasse · gratis');
    await page.evaluate(() => { const g = (window as any).__kg.g; g.s.trips = 12; g.levelUp(); });
    await expect(page.locator('#toast')).toHaveText('Stufe 2! Neu im Dorf: Café.');
  });

  test('car inspector shows the parked state without a frozen timer', async ({ page }) => {
    await start(page);
    const ok = await page.evaluate(() => {
      const a = (window as any).__kg, g = a.g, h = g.houses()[0], shop = g.shops()[0];
      // a stand-in car parked at the shop, enough for the inspector texts
      const car = { id: 999, kind: 'car', home: h, dest: shop, st: 'park', ph: 'out', tt: 11, dead: false };
      a.inspect({ kind: 'car', car });
      return document.getElementById('inspector')!.textContent;
    });
    expect(ok).toContain('Auto der Familie');
    expect(ok).toContain('In der Bäckerei');
    expect(ok).not.toContain('Unterwegs seit');
    expect(ok).not.toMatch(/Familie \S+ · /);
  });

  test('names with entities stay as typed in toasts and labels', async ({ page }) => {
    await start(page);
    await page.locator('#b-menu').click();
    await page.locator('[data-a=new]').click();
    await page.locator('#nv-name').fill('A &lt;3 & B');
    await page.getByRole('button', { name: 'Dorf gründen' }).click();
    await expect(page.locator('#town')).toHaveText('A &lt;3 & B');
    await expect(page.locator('#cv')).toHaveAttribute('aria-label', /^Karte von A &lt;3 & B\./);
  });
});

test.describe('English', () => {
  test.use({ locale: 'en-GB' });

  test('tool buttons use full names as accessible names', async ({ page, isMobile }) => {
    await start(page, 'en');
    const btn = page.locator('.tool[data-tool=kreisel]');
    await expect(btn).toHaveAccessibleName('Roundabout');
    await expect(btn).toHaveAccessibleDescription(/^from level 2 Put a roundabout on a junction/);
    if (isMobile) await expect(btn.locator('span.s')).toHaveText('Round');
    await btn.click();
    await expect(page.locator('#toast')).toHaveText('Roundabouts unlock at level 2.');
    await expect(page.locator('#b-undo')).toHaveAccessibleName('Undo');
  });

  test('plural forms and village wording', async ({ page }) => {
    await start(page, 'en');
    await page.evaluate(() => { const g = (window as any).__kg.g; g.s.trips = 1; g.gate().visits = 1; });
    expect(await goalsText(page)).toContain('1 heart in total ·');
    const tip = await page.evaluate(() => { const a = (window as any).__kg, gt = a.g.gate(); return a.tipFor(gt.y * a.g.s.cols + gt.x, null, null); });
    expect(tip).toBe('Village entrance · 1 delivery');
  });

  test('sandbox mode is called Sandbox and the level toast only names the new shop', async ({ page }) => {
    await start(page, 'en');
    await newSandbox(page, 'Sandbox', 'Found village');
    expect(await goalsText(page)).toContain('Next level: a café.');
    await page.evaluate(() => { const g = (window as any).__kg.g; g.s.trips = 12; g.levelUp(); });
    await expect(page.locator('#toast')).toHaveText('Level 2! New in the village: Café.');
  });
});

test.describe('language detection', () => {
  test.use({ locale: 'gsw-CH' });

  test('Swiss German browsers get German', async ({ page }) => {
    await page.goto('/#e2e');
    await expect(page.locator('html')).toHaveAttribute('lang', 'de');
    await expect(page.getByRole('button', { name: 'Einstellungen' })).toBeVisible();
  });
});
