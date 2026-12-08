import { expect, test, type Page } from '@playwright/test';
import { startGame } from './helpers';

test.use({ locale: 'de-CH' });

async function start(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('/#e2e');
  await expect(page.locator('dialog[open] h2')).toHaveText('Kreiselglück');
  return errors;
}

/** Closes the start menu and puts focus on the map. */
async function play(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Los geht’s' }).click();
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => document.activeElement?.id)).toBe('cv');
}

const active = (page: Page) => page.evaluate(() => { const a = document.activeElement as HTMLElement; return a.id || a.dataset.a || a.tagName; });

test('the start menu takes no focus, and the first key starts the sound', async ({ page, isMobile }) => {
  test.skip(isMobile, 'keyboard');
  const errors = await start(page);
  expect(await active(page)).toBe('BODY');
  // the page behind the start menu is inert, like behind a modal
  expect(await page.evaluate(() => (document.getElementById('app') as HTMLElement).inert)).toBe(true);
  expect(await page.evaluate(() => (window as any).__kg.audio.ac)).toBeNull();
  await page.keyboard.press('Escape');
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  expect(await page.evaluate(() => (document.getElementById('app') as HTMLElement).inert)).toBe(false);
  await page.keyboard.press('v');
  await expect.poll(() => page.evaluate(() => (window as any).__kg.audio.ac?.state ?? 'none')).toBe('running');
  expect(errors).toEqual([]);
});

test('a key pressed right as the start menu closes already reaches the map', async ({ page, isMobile }) => {
  test.skip(isMobile, 'keyboard');
  const errors = await start(page);
  // the dialog's close event comes a little after close(), later still while the first frames are drawn
  const tool = await page.evaluate(() => {
    const go = [...document.querySelectorAll<HTMLButtonElement>('dialog[open] button')].find((b) => b.textContent!.includes('Los geht’s'))!;
    go.click();
    dispatchEvent(new KeyboardEvent('keydown', { key: '6', bubbles: true }));
    return (window as any).__kg.tool;
  });
  expect(tool).toBe('erase');
  // Escape right away opens the menu again
  await page.keyboard.press('Escape');
  await expect(page.locator('dialog[open] h2')).toHaveText('Kreiselglück');
  expect(errors).toEqual([]);
});

test('Enter at start-up runs the start menu’s main action', async ({ page, isMobile }) => {
  test.skip(isMobile, 'keyboard');
  await start(page);
  await page.keyboard.press('Enter');
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await expect.poll(() => active(page)).toBe('cv');
  await expect.poll(() => page.evaluate(() => (window as any).__kg.audio.ac?.state ?? 'none')).toBe('running');
});

test('Space activates the focused button and pauses only on the map', async ({ page, isMobile }) => {
  test.skip(isMobile, 'keyboard');
  const errors = await start(page);
  await play(page);
  const paused = () => page.evaluate(() => (window as any).__kg.paused);
  await page.locator('#b-heat').focus();
  await page.keyboard.press(' ');
  await expect(page.locator('#b-heat')).toHaveAttribute('aria-pressed', 'true');
  expect(await paused()).toBe(false);
  const open = await page.locator('#goals').evaluate((d: HTMLDetailsElement) => d.open);
  await page.locator('#g-sum').focus();
  await page.keyboard.press(' ');
  expect(await page.locator('#goals').evaluate((d: HTMLDetailsElement) => d.open)).toBe(!open);
  await expect(page.locator('#c-level')).toHaveAttribute('aria-expanded', String(!open));
  expect(await paused()).toBe(false);
  await page.locator('#cv').focus();
  await page.keyboard.press(' ');
  expect(await paused()).toBe(true);
  // the pause toggle keeps its name; aria-pressed carries the state, the tooltip says what a click does
  await expect(page.locator('#b-pause')).toHaveAttribute('aria-label', 'Pause');
  await expect(page.locator('#b-pause')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#b-pause')).toHaveAttribute('title', 'Weiter (Leertaste)');
  await page.keyboard.press(' ');
  await expect(page.locator('#b-pause')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#b-pause')).toHaveAttribute('title', 'Pause (Leertaste)');
  expect(errors).toEqual([]);
});

test('arrow keys still pan after clicking a toolbar button', async ({ page, isMobile }) => {
  test.skip(isMobile, 'keyboard');
  await start(page);
  await play(page);
  await page.evaluate(() => { const a = (window as any).__kg; a.cam.zoomAt(a.cam.W / 2, a.cam.H / 2, 3); });
  await page.locator('.tool[data-tool=tree]').click();
  const ox = await page.evaluate(() => (window as any).__kg.cam.ox);
  await page.keyboard.down('ArrowRight');
  await page.waitForTimeout(350);
  await page.keyboard.up('ArrowRight');
  expect(await page.evaluate(() => (window as any).__kg.cam.ox)).not.toBe(ox);
});

test('dialog pages start at the top, take focus and give it back on close', async ({ page, isMobile }) => {
  test.skip(isMobile, 'keyboard');
  const errors = await start(page);
  await play(page);
  await page.locator('#b-menu').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('dialog[open] h2')).toHaveText('Kreiselglück');
  expect(await active(page)).toBe('go');
  await page.evaluate(() => { const d = document.getElementById('dlg')!; d.style.maxHeight = '300px'; d.scrollTop = 200; });
  await page.getByRole('button', { name: 'Anleitung' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('dialog[open] h2')).toHaveText('Anleitung');
  expect(await page.evaluate(() => document.getElementById('dlg')!.scrollTop)).toBe(0);
  expect(await active(page)).toBe('dlg-title');
  // the title and × stay in view while the page scrolls
  await page.evaluate(() => { const d = document.getElementById('dlg')!; d.scrollTop = d.scrollHeight; });
  const box = await page.locator('dialog[open] .x').boundingBox();
  const dlg = await page.locator('#dlg').boundingBox();
  expect(box!.y).toBeGreaterThanOrEqual(dlg!.y);
  await page.keyboard.press('Escape');
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await expect.poll(() => active(page)).toBe('b-menu');
  expect(errors).toEqual([]);
});

test('Tab never leaves a field hidden under the sticky dialog header', async ({ page, isMobile }) => {
  test.skip(isMobile, 'keyboard');
  await page.setViewportSize({ width: 1024, height: 500 });
  await start(page);
  await page.getByRole('button', { name: 'Neues Dorf' }).click();
  await expect(page.locator('dialog[open] h2')).toHaveText('Neues Dorf gründen');
  for (let k = 0; k < 20; k++) await page.keyboard.press('Tab');
  // walk back up: each focused field must sit below the header
  for (let k = 0; k < 12; k++) {
    await page.keyboard.press('Shift+Tab');
    const gap = await page.evaluate(() => {
      const a = document.activeElement as HTMLElement, d = document.getElementById('dlg')!, h = d.querySelector('.dh')!;
      if (a === d || !d.contains(a) || h.contains(a)) return 0;
      const el = a.matches('input[type=radio]') ? a.nextElementSibling! : a;
      return el.getBoundingClientRect().top - h.getBoundingClientRect().bottom;
    });
    expect(gap).toBeGreaterThanOrEqual(0);
  }
});

test('a backdrop click closes info pages but never pages with typed input', async ({ page, isMobile }) => {
  test.skip(isMobile, 'mouse');
  await start(page);
  await page.getByRole('button', { name: 'Neues Dorf' }).click();
  await page.locator('#nv-name').fill('Backdropwil');
  await page.mouse.click(8, 400);
  await expect(page.locator('dialog[open] h2')).toHaveText('Neues Dorf gründen');
  await expect(page.locator('#nv-name')).toHaveValue('Backdropwil');
  await page.locator('dialog[open] [data-a=back]').click();
  // a text selection that ends outside the box is not a backdrop click
  const lead = await page.locator('dialog .lead').boundingBox();
  await page.mouse.move(lead!.x + 20, lead!.y + 8);
  await page.mouse.down();
  await page.mouse.move(8, 400, { steps: 4 });
  await page.mouse.up();
  await expect(page.locator('dialog[open] h2')).toHaveText('Kreiselglück');
  await page.mouse.click(8, 400);
  await expect(page.locator('dialog[open]')).toHaveCount(0);
});

test('toasts queue up and show above an open dialog', async ({ page }) => {
  const errors = await start(page);
  await play(page);
  await page.evaluate(() => { const g = (window as any).__kg.g; g.levelUp(); g.levelUp(); g.levelUp(); g.levelUp(); });
  await expect(page.locator('#toast .toast').first()).toContainText('Stufe 2');
  await expect(page.locator('#toast .toast')).toHaveCount(2);
  await page.evaluate(() => (window as any).__kg.toast('Probe', 3000));
  await page.locator('#b-menu').click();
  await expect(page.locator('dialog[open] #toast')).toHaveCount(1);
  const hit = await page.evaluate(() => {
    const box = document.getElementById('toast')!, el = box.querySelector('.toast.show') as HTMLElement, r = el.getBoundingClientRect();
    box.style.pointerEvents = 'auto'; // toasts ignore the pointer; allow hit testing just for this check
    const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    box.style.pointerEvents = '';
    return el.contains(top);
  });
  expect(hit).toBe(true);
  // inside a dialog the toasts sit at the bottom, clear of the title and ×
  const [toastTop, xBottom] = await page.evaluate(() => [
    document.querySelector('#toast .toast.show')!.getBoundingClientRect().top,
    document.querySelector('dialog[open] .x')!.getBoundingClientRect().bottom,
  ]);
  expect(toastTop).toBeGreaterThan(xBottom);
  // feedback to a click shows at once, even while game news is still queued
  await page.getByRole('button', { name: 'Spielstand' }).click();
  await page.locator('dialog[open] [data-a=copy]').click();
  await expect(page.locator('dialog[open] #toast')).toContainText(/Spielstand kopiert|Kopieren ging nicht/);
  await page.keyboard.press('Escape');
  await expect(page.locator('#stage > #toast')).toHaveCount(1);
  expect(errors).toEqual([]);
});

/** The error screen is open, on top, and its button has focus. */
async function expectFatalOnTop(page: Page): Promise<void> {
  await expect(page.locator('#fatal')).toBeVisible();
  await expect(page.locator('#dlg')).not.toHaveAttribute('open', '');
  const btn = page.getByRole('button', { name: 'Neu laden' });
  await expect(btn).toBeFocused();
  const hit = await btn.evaluate((b) => { const r = b.getBoundingClientRect(); return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === b; });
  expect(hit).toBe(true);
}

test('the error screen appears above an open menu and focuses its button', async ({ page }) => {
  await start(page);
  await page.evaluate(() => { setTimeout(() => { throw new Error('Testfehler'); }); });
  await expectFatalOnTop(page);
  await page.keyboard.press('Escape');
  await expectFatalOnTop(page);
});

test('no key closes the error screen or opens a dialog over it', async ({ page }) => {
  await start(page);
  await play(page);
  await page.evaluate(() => { setTimeout(() => { throw new Error('Testfehler'); }); });
  await expectFatalOnTop(page);
  // the browser stops honouring preventDefault() on a repeated Escape; the screen must stay anyway
  for (const k of ['Escape', 'Escape', 'Escape', 'h', '?', '6']) await page.keyboard.press(k);
  await expectFatalOnTop(page);
  expect(await page.evaluate(() => (window as any).__kg.tool)).toBe('road');
});

test('HUD and inspector expose their values without chatter', async ({ page }) => {
  await start(page);
  await play(page);
  const clock = await page.locator('#t-clock').textContent();
  await expect(page.locator('#c-time')).toHaveAttribute('aria-label', new RegExp(`^${clock} Uhr, Tag 1, Frühling`));
  await expect(page.locator('#c-level')).toHaveAttribute('aria-label', /^Stufe 1: 0 von 12 Fahrten/);
  await expect(page.locator('#c-mood')).toHaveAttribute('aria-label', /^Stimmung im Dorf: \d+ %$/);
  await expect(page.locator('#c-money')).toContainText('Gemeindekasse');
  await expect(page.locator('#b-speed')).toHaveAttribute('aria-label', 'Tempo 1×');
  await expect(page.locator('#inspector')).not.toHaveAttribute('aria-live', /.*/);
  // a traffic light: direction-specific stepper names, a limit state, and one announcement
  const i = await page.evaluate(() => {
    const a = (window as any).__kg, S = a.g.s, i = S.road.findIndex((r: number) => r > 0);
    a.setPaused(true);
    S.kind[i] = 2; S.lightA[i] = 14; S.lightB[i] = 3;
    a.inspect({ kind: 'tile', i });
    return i;
  });
  await expect(page.locator('#toast .sr')).toHaveText(/^Ampel\./);
  const more = page.getByRole('button', { name: 'Grün Nord–Süd: länger' });
  await expect(page.getByRole('button', { name: 'Grün Ost–West: kürzer' })).toHaveAttribute('aria-disabled', 'true');
  await expect(more).toHaveAttribute('aria-disabled', 'false');
  await more.click();
  await expect(more).toHaveAttribute('aria-disabled', 'true');
  await expect(more).toBeFocused();
  expect(await page.evaluate((i) => (window as any).__kg.g.s.lightA[i], i)).toBe(15);
});

test('every chip of the year HUD has a name, and the dock says what the Werkhof holds', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await startGame(page, '&mode=year&seed=4711&map=river&size=S&tut=0&votes=0&geduld=0');
  // the chip also says what comes next, as the panel with it may be closed
  await expect(page.locator('#c-year')).toHaveAttribute('aria-label', 'Dorfjahr: Tag 1 von 12, Frühling. Neues Quartier an Tag 2. Statistik öffnen');
  // the Werkhof summary says in words how many places nobody can reach yet (its count badge is not read out)
  await expect(page.locator('#g-sum')).toHaveAccessibleName('Werkhof, ein Ort ohne Anschluss');
  await expect(page.locator('#c-hearts')).toHaveAttribute('aria-label', '0 Herzen: erfüllte Bestellungen');
  const chips = page.locator('.stats .chip:visible');
  expect(await chips.count()).toBeGreaterThanOrEqual(3);
  for (const chip of await chips.all()) await expect(chip).toHaveAccessibleName(/\S/);
  await expect(page.locator('.tool[data-tool=road]')).toHaveAccessibleName(/^Strasse: \d+ im Werkhof$/);
  // the count badge is only visual: the name already carries it
  await expect(page.locator('.tool[data-tool=road] .cnt')).toHaveAttribute('aria-hidden', 'true');
  expect(errors).toEqual([]);
});

test('the hover preview shows when the town cannot pay', async ({ page, isMobile }) => {
  test.skip(isMobile, 'mouse hover');
  await start(page);
  await play(page);
  const [x, y] = await page.evaluate(() => {
    const a = (window as any).__kg, S = a.g.s, C = S.cols;
    S.money = 4;
    const cv = document.getElementById('cv')!.getBoundingClientRect();
    for (let i = 0; i < S.road.length; i++) {
      if (S.ter[i] !== 0 || S.road[i] || S.rail[i] || a.g.bld[i] >= 0) continue;
      const [sx, sy] = a.cam.toScreen((i % C) * 32 + 16, Math.floor(i / C) * 32 + 16);
      if (sx > 300 && sy > 200 && sx < cv.width - 100 && sy < cv.height - 220) return [cv.left + sx, cv.top + sy];
    }
    return [0, 0];
  });
  await page.mouse.move(x, y);
  await page.mouse.move(x + 1, y + 1);
  await expect(page.locator('#tip')).toContainText('zu wenig Geld');
  expect(await page.evaluate(() => (window as any).__kg.r.hover?.ok)).toBe(false);
  await expect(page.locator('.tool[data-tool=road]')).toHaveClass(/poor/);
});

test('settings and save pages describe their state', async ({ page }) => {
  await start(page);
  await page.getByRole('button', { name: 'Einstellungen' }).click();
  await expect(page.getByRole('radiogroup', { name: 'Sprache' })).toBeVisible();
  await expect(page.locator('#st-music')).toHaveAttribute('aria-valuetext', '60\u00a0%');
  await expect(page.locator('#st-mute')).toBeHidden();
  await page.locator('dialog[open] [data-a=back]').click();
  await page.getByRole('button', { name: 'Spielstand' }).click();
  await page.locator('#sv-in').fill('kaputt');
  await page.getByRole('button', { name: 'Laden' }).click();
  await expect(page.locator('#sv-err')).toHaveAttribute('role', 'alert');
  await expect(page.locator('#sv-err')).toHaveText('Das ist kein gültiger Spielstand.');
  await expect(page.locator('#sv-in')).toHaveAttribute('aria-invalid', 'true');
  await page.locator('#sv-in').fill('');
  await expect(page.locator('#sv-err')).toBeHidden();
  await expect(page.locator('#sv-in')).not.toHaveAttribute('aria-invalid', /.*/);
});

test('muted sound is explained in the settings and a slider turns it back on', async ({ page, isMobile }) => {
  test.skip(isMobile, 'keyboard');
  await start(page);
  await play(page);
  await page.locator('#b-sound').click();
  await expect(page.locator('#b-sound')).toHaveAttribute('aria-label', 'Ton einschalten');
  await page.locator('#b-menu').click();
  await page.getByRole('button', { name: 'Einstellungen' }).click();
  await expect(page.locator('#st-mute')).toBeVisible();
  await page.locator('#st-sfx').focus();
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('#st-mute')).toBeHidden();
  await expect(page.locator('#st-sfx')).toHaveAttribute('aria-valuetext', '75\u00a0%');
  expect(await page.evaluate(() => (window as any).__kg.settings.muted)).toBe(false);
});

test('toolbar text meets AA contrast, also on locked and selected tools', async ({ page }) => {
  await start(page);
  await play(page);
  const worst = await page.evaluate(() => {
    const rgba = (c: string) => (c.match(/[\d.]+/g) ?? []).map(Number);
    const lum = ([r, g, b]: number[]) => {
      const f = (v: number) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    let min = 99, what = '';
    for (const el of document.querySelectorAll<HTMLElement>('#tools .tool:not(:disabled) > span, #tools .tool:not(:disabled) small')) {
      if (!el.offsetParent || !el.textContent!.trim()) continue;
      let alpha = 1, bg: number[] | null = null;
      for (let n: HTMLElement | null = el; n; n = n.parentElement) {
        const cs = getComputedStyle(n);
        alpha *= Number(cs.opacity);
        const b = rgba(cs.backgroundColor);
        if (!bg && (b[3] ?? 1) > 0.9) bg = b;
      }
      const fg = rgba(getComputedStyle(el).color), a = alpha * (fg[3] ?? 1), back = bg ?? [255, 255, 255];
      const mix = [0, 1, 2].map((k) => fg[k] * a + back[k] * (1 - a));
      const [l1, l2] = [lum(mix), lum(back)].sort((p, q) => q - p);
      const ratio = (l1 + 0.05) / (l2 + 0.05);
      if (ratio < min) { min = ratio; what = el.textContent!; }
    }
    return { min, what };
  });
  expect(worst.min, worst.what).toBeGreaterThanOrEqual(4.5);
});

test('an unreadable save is reported in the start menu, not in a hidden toast', async ({ page }) => {
  await page.addInitScript(() => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('kreiselglueck:save:v2', '{"v":2,"kaputt":true}');
  });
  await start(page);
  await expect(page.locator('dialog[open] .warnbox')).toContainText('liess sich nicht laden');
  // read out as the menu appears (the start-up menu takes no focus); the button is not part of the alert
  const alert = page.locator('dialog[open] .warnbox [role=alert]');
  await expect(alert).toContainText('liess sich nicht laden');
  await expect(alert.locator('button')).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('kreiselglueck:save:backup'))).toContain('kaputt');
});
