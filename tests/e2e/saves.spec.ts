import { existsSync, readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

test.use({ locale: 'de-CH' });

const SAVE = 'kreiselglueck:save:v2';
const TAB_TITLE = 'Dieses Dorf ist in einem anderen Tab offen';
const kg = (p: Page) => p.evaluate(() => {
  const s = (window as any).__kg.g.s;
  return { town: s.town as string, trips: s.trips as number, money: s.money as number };
});

async function open(page: Page): Promise<void> {
  await page.goto('/#e2e');
  await expect(page.locator('dialog[open] h2')).toHaveText('Kreiselglück');
}

/** Town in the "previous village" slot. */
const prevTown = (p: Page) => p.evaluate(() => {
  const raw = localStorage.getItem('kreiselglueck:save:prev');
  return raw ? (JSON.parse(raw).town as string) : null;
});

/** Makes localStorage refuse writes while window.__full or sessionStorage 'kg-full' is set. */
const fillableStorage = () => {
  const orig = Storage.prototype.setItem;
  Storage.prototype.setItem = function (this: Storage, k: string, v: string) {
    if (this === window.localStorage && ((window as any).__full || sessionStorage.getItem('kg-full'))) throw new DOMException('full', 'QuotaExceededError');
    return orig.call(this, k, v);
  };
};

test('a second tab takes over; the first one stops saving until the player continues there', async ({ context }) => {
  const a = await context.newPage();
  await open(a);
  await a.getByRole('button', { name: 'Los geht’s' }).click();
  const b = await context.newPage();
  await open(b);
  await expect(a.locator('dialog[open] h2')).toHaveText(TAB_TITLE);
  expect(await a.evaluate(() => (window as any).__kg.paused)).toBe(true);
  // B plays on and saves; A never writes again
  await b.evaluate(() => { const k = (window as any).__kg; k.g.s.money = 77777; k.save(); });
  expect(await a.evaluate(() => (window as any).__kg.save())).toBe(false);
  const stored = () => b.evaluate((key) => JSON.parse(localStorage.getItem(key)!).money, SAVE);
  expect(await stored()).toBe(77777);
  // the notice cannot be dismissed
  await expect(a.locator('dialog[open] .x')).toHaveCount(0);
  await a.keyboard.press('Escape');
  await a.mouse.click(5, 5);
  await expect(a.locator('dialog[open] h2')).toHaveText(TAB_TITLE);
  expect(await stored()).toBe(77777);
  // continuing in A loads B's newest save, and now B steps back
  await a.getByRole('button', { name: 'Hier weiterspielen' }).click();
  await expect(a.locator('dialog[open] h2')).toHaveText('Kreiselglück');
  expect((await kg(a)).money).toBe(77777);
  await expect(b.locator('dialog[open] h2')).toHaveText(TAB_TITLE);
  expect(await b.evaluate(() => (window as any).__kg.save())).toBe(false);
});

test('two tabs that open together: exactly one keeps saving', async ({ context }) => {
  const state = (p: Page) => p.evaluate(() => {
    const k = (window as any).__kg;
    return { lost: k.lock.lost as boolean, owner: localStorage.getItem('kreiselglueck:owner') === k.lock.id };
  });
  for (let run = 0; run < 3; run++) {
    const [a, b] = await Promise.all([context.newPage(), context.newPage()]);
    await Promise.all([a.goto('/#e2e'), b.goto('/#e2e')]);
    await Promise.all([a.locator('dialog[open] h2').waitFor(), b.locator('dialog[open] h2').waitFor()]);
    await expect.poll(async () => [(await state(a)).lost, (await state(b)).lost].filter(Boolean).length).toBe(1);
    // late messages do not make the other tab step back too
    await a.waitForTimeout(500);
    const sa = await state(a), sb = await state(b);
    expect(sa.lost !== sb.lost).toBe(true);
    const [keep, stale, ks] = sa.lost ? [b, a, sb] : [a, b, sa];
    expect(ks.owner).toBe(true);
    await expect(stale.locator('dialog[open] h2')).toHaveText(TAB_TITLE);
    await expect(keep.locator('dialog[open] h2')).toHaveText('Kreiselglück');
    expect(await keep.evaluate(() => (window as any).__kg.save())).toBe(true);
    await a.close();
    await b.close();
  }
});

test('a new village over progress asks first, and the old one can be brought back', async ({ page }) => {
  await open(page);
  // some money spent: the village holds work (level 3 fits 42 trips, which a reload keeps)
  const old = await page.evaluate(() => { const k = (window as any).__kg; k.g.s.level = 3; k.g.s.trips = 42; k.g.s.money -= 50; k.save(); return k.g.s.town as string; });
  await page.getByRole('button', { name: 'Neues Dorf', exact: true }).click();
  await expect(page.locator('dialog[open] .warnbox').first()).toContainText(`Dein aktuelles Dorf ${old} wird dabei ersetzt`);
  await page.locator('#nv-name').fill('Neuwil');
  // Enter in the name field only asks
  await page.locator('#nv-name').press('Enter');
  await expect(page.locator('#nv-confirm')).toBeVisible();
  await expect(page.locator('#nv-confirm')).toContainText(`«${old}» wirklich ersetzen? Stufe 3 · 42 Fahrten`);
  await page.keyboard.press('Enter');
  await expect(page.locator('#town')).toHaveText(old);
  await page.getByRole('button', { name: 'Abbrechen' }).click();
  await expect(page.locator('#nv-confirm')).toBeHidden();
  await page.getByRole('button', { name: 'Dorf gründen', exact: true }).click();
  await page.getByRole('button', { name: 'Ja, neues Dorf gründen' }).click();
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await expect(page.locator('#town')).toHaveText('Neuwil');
  // the old village waits in the save dialog, also after a reload
  await page.reload();
  await expect(page.locator('dialog[open] h2')).toHaveText('Kreiselglück');
  await page.getByRole('button', { name: 'Spielstand', exact: true }).click();
  await expect(page.locator('dialog[open]')).toContainText(`${old} · Stufe 3 · 42 Fahrten`);
  await page.evaluate(() => { (window as any).__kg.g.s.money -= 10; });
  await page.getByRole('button', { name: `«${old}» zurückholen` }).click();
  await expect(page.locator('#town')).toHaveText(old);
  expect((await kg(page)).trips).toBeGreaterThanOrEqual(42);
  // restoring swaps: Neuwil (with some work) now waits in the slot
  await page.locator('#b-menu').click();
  await page.getByRole('button', { name: 'Spielstand', exact: true }).click();
  await expect(page.getByRole('button', { name: '«Neuwil» zurückholen' })).toBeVisible();
});

test('a village that was only looked at never pushes a real one out of the slot', async ({ page }) => {
  await open(page);
  await page.evaluate(() => { const k = (window as any).__kg; k.g.s.town = 'Alpha'; k.g.s.level = 8; k.g.s.trips = 300; k.save(); });
  await page.getByRole('button', { name: 'Neues Dorf', exact: true }).click();
  await page.locator('#nv-name').fill('Beta');
  await page.getByRole('button', { name: 'Dorf gründen', exact: true }).click();
  await page.getByRole('button', { name: 'Ja, neues Dorf gründen' }).click();
  await expect(page.locator('#town')).toHaveText('Beta');
  expect(await prevTown(page)).toBe('Alpha');
  // after a reload, Beta (only looked at) is replaced without asking, and Alpha stays
  await page.reload();
  await expect(page.locator('dialog[open] h2')).toHaveText('Kreiselglück');
  await page.getByRole('button', { name: 'Neues Dorf', exact: true }).click();
  await expect(page.locator('dialog[open] .warnbox')).toHaveCount(0);
  await page.locator('#nv-name').fill('Gamma');
  await page.getByRole('button', { name: 'Dorf gründen', exact: true }).click();
  await expect(page.locator('#town')).toHaveText('Gamma');
  expect(await prevTown(page)).toBe('Alpha');
  // once Gamma holds work, the question names the village that would drop out of the slot
  await page.evaluate(() => { (window as any).__kg.g.s.money -= 40; });
  await page.locator('#b-menu').click();
  await page.getByRole('button', { name: 'Neues Dorf', exact: true }).click();
  await page.getByRole('button', { name: 'Dorf gründen', exact: true }).click();
  await expect(page.locator('#nv-confirm')).toContainText('Unter «Vorheriges Dorf» wartet noch «Alpha» (Stufe 8 · 300 Fahrten). Es wird dabei überschrieben.');
  // the confirmation sits fully in view, with the dialog's padding below it
  const gap = await page.evaluate(() => document.querySelector('dialog')!.getBoundingClientRect().bottom - document.getElementById('nv-confirm')!.getBoundingClientRect().bottom);
  expect(gap).toBeGreaterThanOrEqual(12);
  await page.getByRole('button', { name: 'Abbrechen' }).click();
  await page.locator('dialog[open] [data-a=back]').click();
  await page.getByRole('button', { name: 'Spielstand', exact: true }).click();
  await page.locator('#sv-in').fill(await page.locator('#sv-out').inputValue());
  await page.getByRole('button', { name: 'Laden', exact: true }).click();
  await expect(page.locator('#sv-confirm')).toContainText('wartet noch «Alpha»');
});

test('importing over progress asks first and keeps the replaced village', async ({ page }) => {
  await open(page);
  const town = (await kg(page)).town;
  await page.getByRole('button', { name: 'Spielstand', exact: true }).click();
  const code = await page.locator('#sv-out').inputValue();
  await page.evaluate(() => { const k = (window as any).__kg; k.g.s.stats.trees = 2; k.g.s.town = 'Altwil'; });
  await page.locator('#sv-in').fill(code);
  await page.getByRole('button', { name: 'Laden', exact: true }).click();
  await expect(page.locator('#sv-confirm')).toContainText(`«Altwil» durch «${town}» ersetzen?`);
  await expect(page.locator('#sv-btns')).toBeHidden();
  expect((await kg(page)).town).toBe('Altwil');
  await page.getByRole('button', { name: 'Abbrechen' }).click();
  await expect(page.locator('#sv-confirm')).toBeHidden();
  await page.getByRole('button', { name: 'Laden', exact: true }).click();
  await page.getByRole('button', { name: 'Ja, laden' }).click();
  await expect(page.locator('#toast')).toContainText(town);
  expect((await kg(page)).town).toBe(town);
  await page.locator('#b-menu').click();
  await page.getByRole('button', { name: 'Spielstand', exact: true }).click();
  await expect(page.getByRole('button', { name: '«Altwil» zurückholen' })).toBeVisible();
});

test('badges stay with the player across villages', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Los geht’s' }).click();
  await page.evaluate(() => { const k = (window as any).__kg; k.g.s.trips = Math.max(1, k.g.s.trips); k.g.s.money -= 20; });
  const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem('kreiselglueck:badges') || '{}'));
  await expect.poll(async () => (await stored()).firstTrip > 0).toBe(true);
  // a new village keeps them
  await page.locator('#b-menu').click();
  await page.getByRole('button', { name: 'Neues Dorf', exact: true }).click();
  await page.getByRole('button', { name: 'Dorf gründen', exact: true }).click();
  await page.getByRole('button', { name: 'Ja, neues Dorf gründen' }).click();
  await page.locator('#b-menu').click();
  await page.getByRole('button', { name: 'Abzeichen' }).click();
  await expect(page.locator('.badge:not(.off)', { hasText: 'Erste Fahrt' })).toBeVisible();
  // badges in older saves move into the profile at start-up
  await page.evaluate(() => { (window as any).__kg.save = () => false; });
  await page.evaluate((key) => {
    localStorage.removeItem('kreiselglueck:badges');
    const s = JSON.parse(localStorage.getItem(key)!);
    s.achievements = { kreisel: 3 };
    localStorage.setItem(key, JSON.stringify(s));
  }, SAVE);
  await page.reload();
  await expect(page.locator('dialog[open] h2')).toHaveText('Kreiselglück');
  expect(Object.keys(await stored())).toEqual(['kreisel']);
  // free building earns none, but shows the ones the player has (the untouched village is replaced without asking)
  await page.getByRole('button', { name: 'Neues Dorf', exact: true }).click();
  await page.locator('label.card', { hasText: 'Freies Bauen' }).click();
  await page.getByRole('button', { name: 'Dorf gründen', exact: true }).click();
  await page.locator('#b-menu').click();
  await page.getByRole('button', { name: 'Abzeichen' }).click();
  await expect(page.locator('dialog[open]')).toContainText('Deine bisherigen bleiben dir: 1 von 24');
  await expect(page.locator('.badge:not(.off)', { hasText: 'Kreiselglück' })).toBeVisible();
  // the badges of the Dorfjahr are only listed in a Dorfjahr
  await expect(page.locator('.badge')).toHaveCount(24);
  await page.getByRole('button', { name: 'Zurück' }).click();
  await page.getByRole('button', { name: 'Neues Dorf', exact: true }).click();
  await page.locator('label.card', { hasText: 'Dorfjahr' }).click();
  await page.getByRole('button', { name: 'Dorf gründen', exact: true }).click();
  await page.locator('#b-menu').click();
  await page.getByRole('button', { name: 'Abzeichen' }).click();
  await expect(page.locator('dialog[open]')).toContainText(/\d+ von 27 erreicht/);
  await expect(page.locator('.badge')).toHaveCount(27);
});

test('when storage fills up, the player is told once and can still back up', async ({ page }) => {
  await page.addInitScript(fillableStorage);
  await open(page);
  await page.getByRole('button', { name: 'Los geht’s' }).click();
  await page.evaluate(() => { (window as any).__full = true; });
  expect(await page.evaluate(() => (window as any).__kg.save())).toBe(false);
  await expect(page.locator('dialog[open] h2')).toHaveText('Speichern klappt gerade nicht');
  await page.getByRole('button', { name: 'Weiterspielen' }).click();
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).__kg.save())).toBe(false);
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  // the menu keeps saying it, without promising a saved village
  await page.locator('#b-menu').click();
  await expect(page.locator('dialog[open] .warnbox')).toContainText('konnte zuletzt nicht gespeichert werden');
  await expect(page.locator('dialog[open]')).not.toContainText('in diesem Browser gespeichert');
  await page.getByRole('button', { name: 'Zum Spielstand' }).click();
  await expect(page.locator('dialog[open] p.warnbox')).toContainText('gerade nicht gespeichert');
  // an error screen offers the save instead of claiming it is safe
  await page.evaluate(() => { setTimeout(() => { throw new Error('test crash'); }, 0); });
  await expect(page.locator('#fatal')).toContainText('nicht gespeichert werden');
  expect(await page.locator('#fatal textarea').inputValue()).toMatch(/^KG2\./);
  // and room again: saving resumes
  await page.evaluate(() => { (window as any).__full = false; });
  expect(await page.evaluate(() => (window as any).__kg.save())).toBe(true);
});

test('blocked storage: the start menu says so and copying reports failure honestly', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('blocked', 'SecurityError'); } });
    // a frame where copying is not allowed at all
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: () => Promise.reject(new DOMException('no', 'NotAllowedError')) } });
    document.execCommand = () => false;
  });
  await open(page);
  await expect(page.locator('dialog[open] .warnbox')).toContainText('lässt hier kein Speichern zu');
  await expect(page.locator('dialog[open]')).not.toContainText('in diesem Browser gespeichert');
  await page.getByRole('button', { name: 'Zum Spielstand' }).click();
  await page.getByRole('button', { name: 'Kopieren' }).click();
  await expect(page.locator('#sv-copy')).toHaveText('Kopieren ging nicht. Markiere den Text und kopiere ihn selbst.');
  // the text stays selected for copying by hand
  const sel = await page.evaluate(() => { const o = document.getElementById('sv-out') as HTMLTextAreaElement; return o.selectionEnd - o.selectionStart === o.value.length && document.activeElement === o; });
  expect(sel).toBe(true);
});

test('an unreadable save with no room for a backup is kept until the player lets it go', async ({ page }) => {
  await page.addInitScript(fillableStorage);
  await open(page);
  const broken = '{"v":2,"cols":24,"rows":';
  await page.evaluate((key) => { localStorage.setItem(key, '{"v":2,"cols":24,"rows":'); sessionStorage.setItem('kg-full', '1'); }, SAVE);
  await page.reload();
  await expect(page.locator('dialog[open] .warnbox')).toContainText('für eine Sicherung ist kein Platz');
  expect(await page.evaluate(() => (window as any).__kg.save())).toBe(false);
  const raw = () => page.evaluate((key) => localStorage.getItem(key), SAVE);
  expect(await raw()).toBe(broken);
  await page.getByRole('button', { name: 'Zum Spielstand' }).click();
  await expect(page.locator('dialog[open] details[open] summary')).toHaveText('Alter Spielstand (noch nicht gesichert)');
  expect(await page.locator('#sv-bak').inputValue()).toBe(broken);
  // room again, and the player lets it go: the village is saved from now on
  await page.evaluate(() => sessionStorage.removeItem('kg-full'));
  await page.getByRole('button', { name: 'Verwerfen und wieder speichern' }).click();
  await expect(page.locator('#sv-note')).toHaveText('Dein Dorf wird wieder gespeichert.');
  expect(JSON.parse((await raw())!).town).toBe((await kg(page)).town);
  // Enter on the note does not try to load an empty import
  await page.keyboard.press('Enter');
  await expect(page.locator('#sv-err')).toBeHidden();
});

test('storage that is already full on the first visit is called full', async ({ page }) => {
  await page.addInitScript(fillableStorage);
  await page.addInitScript(() => { (window as any).__full = true; });
  await open(page);
  await expect(page.locator('dialog[open] .warnbox')).toContainText('Der Speicher deines Browsers ist voll');
  await expect(page.locator('dialog[open]')).not.toContainText('lässt hier kein Speichern zu');
});

test('the error screen keeps its reload button reachable on a phone held sideways', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('blocked', 'SecurityError'); } });
  });
  const crash = async () => {
    await page.goto('about:blank');
    await open(page);
    await page.locator('dialog[open] [data-a=go]').click();
    await page.evaluate(() => { setTimeout(() => { throw new Error('test crash'); }, 0); });
    // saving does not work here, so the screen also holds the save code
    await expect(page.locator('#fatal textarea')).toBeVisible();
  };
  for (const size of [{ width: 844, height: 390 }, { width: 568, height: 320 }]) {
    await page.setViewportSize(size);
    await crash();
    await expect(page.locator('#fatal button')).toBeInViewport({ ratio: 1 });
  }
  // with even less room the screen scrolls, so the button can still be reached
  await page.setViewportSize({ width: 568, height: 230 });
  await page.locator('#fatal button').click();
  await expect(page.locator('#fatal')).toBeHidden();
  await expect(page.locator('dialog[open] h2')).toHaveText('Kreiselglück');
});

test('an unreadable save is backed up as soon as there is room', async ({ page }) => {
  await page.addInitScript(fillableStorage);
  await open(page);
  await page.evaluate((key) => { localStorage.setItem(key, '{"broken'); sessionStorage.setItem('kg-full', '1'); }, SAVE);
  await page.reload();
  await expect(page.locator('dialog[open] .warnbox')).toContainText('für eine Sicherung ist kein Platz');
  await page.evaluate(() => sessionStorage.removeItem('kg-full'));
  expect(await page.evaluate(() => (window as any).__kg.save())).toBe(true);
  expect(await page.evaluate(() => localStorage.getItem('kreiselglueck:save:backup'))).toBe('{"broken');
});

test('autosave follows real time even at a few frames per second', async ({ page, isMobile }) => {
  test.skip(isMobile, 'timing check on desktop only');
  test.setTimeout(40_000);
  await page.addInitScript(() => {
    (window as any).__saves = 0;
    const orig = Storage.prototype.setItem;
    Storage.prototype.setItem = function (this: Storage, k: string, v: string) {
      if (k === 'kreiselglueck:save:v2') (window as any).__saves++;
      return orig.call(this, k, v);
    };
    // about 3 frames per second
    window.requestAnimationFrame = (cb) => window.setTimeout(() => cb(performance.now()), 330);
  });
  await open(page);
  await page.getByRole('button', { name: 'Los geht’s' }).click();
  const start = await page.evaluate(() => (window as any).__saves);
  await page.waitForTimeout(11_500);
  expect(await page.evaluate(() => (window as any).__saves)).toBeGreaterThan(start);
});

const FILE = new URL('../../dist-single/kreiselglueck.html', import.meta.url).pathname;
const CSP = "default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; font-src data:; img-src 'self' data: blob:; connect-src 'self'";

/** Runs the single-file build in a frame sandboxed to scripts only (no storage). */
async function embed(page: Page, head: string) {
  const html = readFileSync(FILE, 'utf8').replace('<head>', `<head>${head}`);
  await page.route('http://embed.test/**', (route) => {
    const url = route.request().url();
    if (url.endsWith('/game.html')) return route.fulfill({ body: html, contentType: 'text/html', headers: { 'Content-Security-Policy': CSP } });
    if (url.endsWith('/')) return route.fulfill({ body: '<iframe id="f" sandbox="allow-scripts" src="game.html" style="width:1100px;height:720px;border:0"></iframe>', contentType: 'text/html' });
    return route.fulfill({ status: 404, body: '' });
  });
  await page.goto('http://embed.test/');
  return page.frameLocator('#f');
}

test('embeds: the host keeps the settings; without a host the menu says nothing is saved', async ({ page, isMobile }) => {
  test.skip(isMobile || !existsSync(FILE), 'desktop only, needs dist-single');
  const hot = `<script>window.claude={hot:{snapshot:function(f){window.__snap=f},ready:function(cb){setTimeout(function(){cb({settings:{lang:'en',muted:true}})},30)},data:null}};</script>`;
  let f = await embed(page, hot);
  await expect(f.locator('dialog[open] h2')).toHaveText('Kreiselglück');
  await expect(f.getByRole('button', { name: 'Let’s go' })).toBeVisible();
  await expect(f.locator('#b-sound')).toHaveAttribute('title', 'Unmute');
  await expect(f.locator('dialog[open] .warnbox')).toHaveCount(0);
  const frame = page.frames().find((x) => x.url().endsWith('/game.html'))!;
  const snap = await frame.evaluate(() => (window as any).__snap());
  expect(snap.v).toBe(4);
  expect(snap.settings).toMatchObject({ lang: 'en', muted: true });

  await page.unroute('http://embed.test/**');
  f = await embed(page, '');
  await expect(f.locator('dialog[open] .warnbox')).toContainText('lässt hier kein Speichern zu');
  await expect(f.locator('dialog[open]')).not.toContainText('in diesem Browser gespeichert');
});
