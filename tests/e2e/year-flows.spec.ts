import { expect, test, type Page } from '@playwright/test';
import { advance, startGame } from './helpers';

test.use({ locale: 'de-CH' });

const YEAR = '&mode=year&seed=4711&map=river&size=S&tut=0';

/** Starts a test village (the fixed Dorfjahr with YEAR); returns the console errors it logs. */
async function start(page: Page, params: string): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await startGame(page, params);
  return errors;
}

/** Runs the simulation up to sim time `t`. */
async function advanceTo(page: Page, t: number): Promise<void> {
  const now = await page.evaluate(() => (window as any).__kg.g.s.time as number);
  await advance(page, t - now);
}

/** Takes every street away and runs the sim (after the grace period) until the first Ruhetag, at most `max` s. */
async function forceRest(page: Page, max = 200): Promise<number> {
  return page.evaluate((max) => {
    const g = (window as any).__kg.g, S = g.s;
    for (let i = 0; i < S.road.length; i++) if (S.road[i]) g.removeRoad(i);
    g.flush();
    for (let k = 0; k < max * 30 && !S.yr.rests; k++) g.tick(1 / 30);
    g.flush();
    return S.yr.rests as number;
  }, max);
}

/** The town meeting of day 2 (it opens at 160 s). */
async function openMeeting(page: Page): Promise<void> {
  await advanceTo(page, 165);
  await expect(page.locator('dialog[open] .ballot')).toHaveCount(2);
}

test('the new-village page offers three ways to play; the Herausforderung only with the Dorfjahr', async ({ page }) => {
  const errors = await start(page, '');
  await page.locator('#b-menu').click();
  await page.locator('[data-a=new]').click();
  const modes = page.locator('.cards.modes label.card'), hard = page.locator('#nv-hard');
  await expect(modes).toHaveText([/^Dorfjahr/, /^Gemütlich/, /^Freies Bauen/]);
  await expect(page.locator('input[name=mode][value=cozy]')).toBeChecked();
  await expect(hard).toBeDisabled();
  await modes.first().click();
  await expect(hard).toBeEnabled();
  await expect(hard).not.toBeChecked();
  await hard.check();
  await modes.last().click();
  await expect(hard).toBeDisabled();
  await expect(hard).not.toBeChecked();
  await modes.first().click();
  await page.getByRole('button', { name: 'Dorf gründen' }).click();
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await expect(page.locator('#c-year')).toBeVisible();
  expect(await page.evaluate(() => { const s = (window as any).__kg.g.s; return [s.mode, s.yr.hard]; })).toEqual(['year', false]);
  expect(errors).toEqual([]);
});

test('the town meeting: the chosen ballot is stamped and its pieces go to the Werkhof', async ({ page }) => {
  const errors = await start(page, YEAR + '&votes=1&geduld=0');
  await openMeeting(page);
  const dlg = page.locator('dialog[open]'), a = dlg.locator('.ballot[data-v=a]');
  await expect(dlg.locator('h2')).toHaveText('Gemeindeversammlung');
  await expect(dlg.locator('.dh .x')).toHaveCount(0);
  await expect(a).toBeFocused();
  await expect(a).toHaveAccessibleName(/^Stimmzettel A /);
  await page.keyboard.press('Tab');
  await expect(dlg.locator('.ballot[data-v=b]')).toBeFocused();
  // the meeting must decide: Escape does not close it
  await page.keyboard.press('Escape');
  await expect(dlg).toHaveCount(1);
  const item = await page.evaluate(() => (window as any).__kg.g.s.yr.vote.a.item as string);
  await a.click();
  await expect(a.locator('.stamp')).toBeVisible();
  await expect(a.locator('.stamp')).toHaveText('ANGENOMMEN');
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await expect(page.locator('#toast')).toContainText('Angenommen:');
  expect(await page.evaluate(() => { const yr = (window as any).__kg.g.s.yr; return [yr.votes, yr.vote, yr.today.pick]; })).toEqual([1, null, item]);
  expect(errors).toEqual([]);
});

test('a destination nobody reaches takes a Ruhetag', async ({ page }) => {
  const errors = await start(page, YEAR + '&votes=0&geduld=1');
  await advanceTo(page, 72);
  expect(await forceRest(page)).toBe(1);
  await expect(page.locator('#toast')).toContainText(/Ruhetag (in der|im|auf der|auf dem) /, { timeout: 30_000 });
  await expect(page.locator('#c-rest')).toBeVisible();
  await expect(page.locator('#t-rest')).toHaveText('1');
  expect(errors).toEqual([]);
});

test('the Dorfchronik closes the year, and the village plays on', async ({ page }) => {
  const errors = await start(page, YEAR + '&votes=0&geduld=0');
  await page.evaluate(() => { (window as any).__kg.g.s.time = 1875; });
  await advance(page, 10);
  const dlg = page.locator('dialog[open]');
  await expect(dlg.locator('h2')).toHaveText(/^Dorfchronik /);
  const hero = dlg.locator('.chero');
  await expect(hero).toContainText(/\d+ Herz/);
  await expect(dlg.locator('.cseasons li')).toHaveCount(4);
  // the year's badges are part of the page, not toasts over its buttons; no earlier year to beat yet
  await expect(hero).toContainText('Abzeichen: Ein ganzes Dorfjahr');
  await expect(hero).not.toContainText('Bisher bestes Jahr');
  await expect(page.locator('#toast')).not.toContainText('Ein ganzes Dorfjahr');
  // the page looks the same when it comes back (here after a look at a new village)
  const first = await hero.innerText();
  await dlg.getByRole('button', { name: 'Neues Dorfjahr' }).click();
  await expect(page.locator('input[name=mode][value=year]')).toBeChecked();
  await page.getByRole('button', { name: 'Zurück' }).click();
  await page.locator('dialog[open] [data-a=go]').click();
  await expect(dlg.locator('h2')).toHaveText(/^Dorfchronik /);
  expect(await hero.innerText()).toBe(first);
  await page.keyboard.press('Escape');
  await expect(dlg).toHaveCount(1);
  await expect(dlg.getByRole('button', { name: 'Weiterspielen' })).toBeFocused();
  await dlg.getByRole('button', { name: 'Weiterspielen' }).click();
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  const t0 = await page.evaluate(() => (window as any).__kg.g.s.time as number);
  await advance(page, 5);
  expect(await page.evaluate(() => (window as any).__kg.g.s.time as number)).toBeGreaterThan(t0 + 4);
  expect(errors).toEqual([]);
});

test('the first coach step waits until every home has its street', async ({ page }) => {
  const errors = await start(page, '&mode=year&seed=4711&map=river&size=S&tut=1&votes=0&geduld=0');
  const tut = page.locator('#tutorial');
  await expect(tut).toContainText('Zieh eine Strasse');
  // homes on the starter street fill an order on their own, before the player has built anything
  expect(await page.evaluate(() => {
    const app = (window as any).__kg, g = app.g, S = g.s;
    for (let k = 0; k < 300 * 30 && S.trips < 1; k++) g.tick(1 / 30);
    g.flush();
    app.tutorial();
    return [S.trips, g.houses().some((b: { door: number }) => b.door < 0), S.tutorial];
  })).toEqual([1, true, 0]);
  await expect(tut).toContainText('Zieh eine Strasse');
  expect(errors).toEqual([]);
});

test('the Herausforderung ends with the first Ruhetag and can go on without it', async ({ page }) => {
  const errors = await start(page, YEAR + '&votes=0&geduld=1&hard=1');
  await advanceTo(page, 72);
  expect(await forceRest(page)).toBe(1);
  const dlg = page.locator('dialog[open]');
  await expect(dlg.locator('h2')).toHaveText(/^Dorfchronik /);
  await expect(dlg).toContainText('Das Dorf braucht eine Pause');
  await dlg.getByRole('button', { name: 'Ohne Herausforderung weiterspielen' }).click();
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  expect(await page.evaluate(() => { const yr = (window as any).__kg.g.s.yr; return [yr.hard, yr.ended]; })).toEqual([false, false]);
  expect(errors).toEqual([]);
});

test('faster nights can be turned off, and that stays', async ({ page }) => {
  await start(page, YEAR + '&votes=0');
  await page.locator('#b-menu').click();
  await page.getByRole('button', { name: 'Einstellungen' }).click();
  const night = page.locator('#st-night');
  await expect(night).toBeChecked();
  await page.locator('label[for=st-night]').click();
  await expect(night).not.toBeChecked();
  await page.reload();
  await expect(page.locator('dialog[open] h2')).toBeVisible();
  await page.getByRole('button', { name: 'Einstellungen' }).click();
  await expect(page.locator('#st-night')).not.toBeChecked();
});

test.describe('English', () => {
  test.use({ locale: 'en-GB' });

  test('the ballots speak English', async ({ page }) => {
    const errors = await start(page, YEAR + '&votes=1&geduld=0');
    await openMeeting(page);
    await expect(page.locator('dialog[open] h2')).toHaveText('Town meeting');
    await expect(page.locator('.ballot[data-v=b] .bk')).toHaveText('Ballot B');
    expect(errors).toEqual([]);
  });
});

test.describe('small phone', () => {
  test.use({ viewport: { width: 360, height: 640 } });

  test('ballots and chronicle fit without scrolling sideways', async ({ page }) => {
    const errors = await start(page, YEAR + '&votes=1&geduld=0');
    const sideways = () => page.evaluate(() => {
      const d = document.querySelector('dialog[open]')!, r = d.getBoundingClientRect();
      const out = [...d.querySelectorAll('.ballot, .chero, .cseasons, .btns')].filter((e) => {
        const b = e.getBoundingClientRect();
        return b.left < r.left - 0.5 || b.right > r.right + 0.5;
      }).map((e) => e.className);
      if (d.scrollWidth > d.clientWidth) out.push('dialog scrolls');
      if (document.documentElement.scrollWidth > innerWidth) out.push('page scrolls');
      return out;
    });
    await openMeeting(page);
    expect(await sideways()).toEqual([]);
    await page.locator('.ballot[data-v=b]').click();
    await expect(page.locator('dialog[open]')).toHaveCount(0);
    await page.evaluate(() => { (window as any).__kg.g.s.time = 1875; });
    await advance(page, 10);
    await expect(page.locator('dialog[open] .chero')).toBeVisible();
    expect(await sideways()).toEqual([]);
    expect(errors).toEqual([]);
  });
});
