import { expect, test, type Page } from '@playwright/test';

/** Phones and tablets: layout from 320 px up, the inspector sheet, touch gestures and hints. */
test.use({ locale: 'de-CH' });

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

/** Page position of a tile centre and the element a finger would hit there. */
async function tilePoint(page: Page, i: number): Promise<{ x: number; y: number; hit: string }> {
  return page.evaluate((i) => {
    const app = (window as any).__kg, cv = document.getElementById('cv')!.getBoundingClientRect(), C = app.g.s.cols;
    const [sx, sy] = app.cam.toScreen((i % C) * 32 + 16, Math.floor(i / C) * 32 + 16);
    const x = cv.left + sx, y = cv.top + sy, el = document.elementFromPoint(x, y);
    return { x, y, hit: el?.id ?? '' };
  }, i);
}

/** Builds a four-way junction on open grass, as far down (or right, or near the middle) on the map as possible. */
async function buildJunction(page: Page, toward: 'bottom' | 'right' | 'center', kreisel = true): Promise<number> {
  return page.evaluate(([toward, kreisel]) => {
    const g = (window as any).__kg.g, S = g.s, C = S.cols;
    const ok = (i: number) => i >= 0 && i < S.road.length && g.bld[i] < 0 && S.ter[i] === 0 && !S.road[i] && !S.rail[i];
    let best = -1, score = -Infinity;
    for (let i = 0; i < S.road.length; i++) {
      const x = i % C, y = Math.floor(i / C);
      if (x < 1 || x > C - 2 || y < 1 || y > S.rows - 2 || ![i, i - 1, i + 1, i - C, i + C].every(ok)) continue;
      const s = toward === 'bottom' ? y : toward === 'right' ? x : -Math.hypot(x - C / 2, y - S.rows / 2);
      if (s > score) { score = s; best = i; }
    }
    g.placeRoad(best);
    for (const j of [best - 1, best + 1, best - C, best + C]) { g.placeRoad(j); g.link(best, j); }
    if (kreisel) g.toggleKreisel(best);
    g.flush();
    return best;
  }, [toward, kreisel] as const);
}

/** The lines the tutorial's step count is broken into. */
function stepLines(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const node = document.querySelector('#tutorial .tb > span')!.firstChild!, txt = node.textContent!, range = document.createRange();
    const lines: string[] = [];
    let top = NaN;
    for (let k = 0; k < txt.length; k++) {
      range.setStart(node, k);
      range.setEnd(node, k + 1);
      const r = range.getBoundingClientRect();
      if (!r.height) continue;
      if (!(Math.abs(r.top - top) <= 2)) { lines.push(''); top = r.top; }
      lines[lines.length - 1] += txt[k];
    }
    return lines.map((l) => l.trim());
  });
}

/** Lines that hold nothing but a number ("Schritt / 3 / von 6"). */
const loneNumbers = (lines: string[]) => lines.filter((l) => /^\d+$/.test(l));

/** Whether two boxes overlap. */
const overlap = (a: { x: number; y: number; width: number; height: number }, b: { x: number; y: number; width: number; height: number }) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** Lots of money and level 4, no tutorial and closed goals: a free map to play on. */
async function freePlay(page: Page): Promise<void> {
  await page.evaluate(() => {
    const app = (window as any).__kg, S = app.g.s;
    S.money = 5000; S.level = 4; S.tutorial = -1;
    (document.getElementById('goals') as HTMLDetailsElement).open = false;
  });
  await expect(page.locator('#tutorial')).toBeHidden();
}

test('header and tool tray fit from 320 px phones to laptops', async ({ page }) => {
  const errors = await start(page);
  const cdp = await page.context().newCDPSession(page);
  // notches in landscape (left and right), where the browser lets us fake them
  const notch = (n: number) => cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 0, bottom: 0, left: n, right: n } }).then(() => true, () => false);
  const sizes = [[320, 568, 0], [360, 640, 0], [390, 844, 0], [568, 320, 0], [640, 360, 0], [812, 375, 44], [844, 390, 0], [601, 900, 0], [640, 900, 0], [700, 1000, 0], [768, 1024, 0], [1024, 768, 0], [1280, 800, 0]];
  for (const money of [12500, 123456]) for (const [width, height, inset] of sizes) {
    if (!(await notch(inset)) && inset) continue;
    await page.setViewportSize({ width, height });
    await page.evaluate((m) => { const S = (window as any).__kg.g.s; S.money = m; S.level = 10; }, money);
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
      // the price under each tool: the text that shows (not the long form kept for screen readers) stays in its slot
      for (const s of document.querySelectorAll<HTMLElement>('.tool small > span')) {
        const cs = getComputedStyle(s);
        if (cs.display === 'none' || cs.position === 'absolute') continue;
        const range = document.createRange();
        range.selectNodeContents(s);
        const t = range.getBoundingClientRect(), tool = s.closest<HTMLElement>('.tool')!, slot = tool.getBoundingClientRect();
        if (t.width && (t.left < slot.left - 0.5 || t.right > slot.right + 0.5)) out.push(`${tool.dataset.tool} price «${s.textContent}» spills`);
      }
      for (const id of ['b-undo', 'c-level']) if (!document.getElementById(id)!.getBoundingClientRect().width) out.push(`${id} hidden`);
      if (document.documentElement.scrollWidth > innerWidth) out.push('page scrolls sideways');
      return out;
    });
    expect(bad, `${width}x${height}, notch ${inset}, CHF ${money}`).toEqual([]);
    // where the logo gives way, it stays the page heading for screen readers
    await expect(page.getByRole('heading', { level: 1, name: 'Kreiselglück' })).toHaveCount(1);
  }
  await notch(0);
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
  // 320 px: the opened tutorial keeps whole buttons and no lone step number
  await page.setViewportSize({ width: 320, height: 568 });
  for (const step of [0, 2]) {
    await page.evaluate((step) => {
      const a = (window as any).__kg;
      a.g.s.tutorial = step;
      a.inspect({ kind: 'building', id: a.g.s.b.findIndex((b: any) => b.t === 'house') });
    }, step);
    await pill.tap();
    await expect(page.locator('#tutorial p')).toBeVisible();
    const bad = await page.evaluate(() => {
      const out: string[] = [], tut = document.getElementById('tutorial')!.getBoundingClientRect();
      for (const b of document.querySelectorAll<HTMLElement>('#tutorial .tb button')) {
        const r = b.getBoundingClientRect(), name = b.dataset.t ?? '';
        if (r.width < 44 || r.height < 44) out.push(`${name} ${Math.round(r.width)}x${Math.round(r.height)}`);
        if (b.scrollWidth > b.clientWidth + 1) out.push(`${name} text cut`);
        if (r.left < tut.left || r.right > tut.right) out.push(`${name} outside`);
      }
      return out;
    });
    expect(bad, `step ${step}`).toEqual([]);
    expect(loneNumbers(await stepLines(page)), `step ${step}`).toEqual([]);
    // the opened tutorial lies over the sheet: fold it, then close the inspector
    await page.locator('.tut-min').tap();
    await page.locator('#inspector .x').tap();
    await expect(page.locator('#inspector')).toBeHidden();
  }
  expect(errors).toEqual([]);
});

test('in landscape the inspected place stays clear of the side panel when the dock changes under it', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'phone layout');
  const errors = await start(page);
  await freePlay(page);
  await page.setViewportSize({ width: 667, height: 375 });
  await expect.poll(() => page.evaluate(() => (window as any).__kg.cam.W === document.getElementById('stage')!.clientWidth)).toBe(true);
  await page.evaluate(() => (window as any).__kg.cam.fit());
  // a junction with traffic lights on the far right, where the side panel will open
  const i = await buildJunction(page, 'right', false);
  expect(await page.evaluate((i) => { const g = (window as any).__kg.g, r = g.placeLight(i); g.flush(); return r; }, i)).toBe('ok');
  expect(await page.evaluate((i) => { const a = (window as any).__kg; return a.cam.toScreen((i % a.g.s.cols) * 32, 0)[0] / a.cam.W; }, i)).toBeGreaterThan(0.6);
  const clear = () => page.evaluate((i) => {
    const a = (window as any).__kg, [x] = a.cam.toScreen((i % a.g.s.cols) * 32 + 32, 0);
    return x + document.getElementById('cv')!.getBoundingClientRect().left <= document.getElementById('inspector')!.getBoundingClientRect().left;
  }, i);
  await page.evaluate((i) => (window as any).__kg.inspect({ kind: 'tile', i }), i);
  await expect(page.locator('#inspector')).toBeVisible();
  await expect.poll(() => page.evaluate(() => (window as any).__kg.cam.gliding())).toBe(false);
  expect(await clear()).toBe(true);
  // the dock changes size (another tool group): the map re-fits, and the place is kept clear again
  const fitS = await page.evaluate(() => (window as any).__kg.cam.fitS);
  await page.evaluate(() => { document.getElementById('tools')!.style.minHeight = '72px'; });
  await expect.poll(() => page.evaluate(() => (window as any).__kg.cam.fitS)).not.toBe(fitS);
  await expect.poll(() => page.evaluate(() => (window as any).__kg.cam.gliding())).toBe(false);
  expect(await clear()).toBe(true);
  expect(errors).toEqual([]);
});

test('in landscape the toast stays clear of the inspector side panel', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'phone layout');
  const errors = await start(page);
  await freePlay(page);
  for (const size of [{ width: 750, height: 342 }, { width: 568, height: 320 }]) {
    // the toast stack lets a passing «− CHF» note give way to news, so let the last round's news go first
    await expect(page.locator('#toast .toast')).toHaveCount(0, { timeout: 8000 });
    await page.setViewportSize(size);
    await expect.poll(() => page.evaluate(() => (window as any).__kg.cam.W === document.getElementById('stage')!.clientWidth)).toBe(true);
    await page.evaluate(() => (window as any).__kg.cam.fit());
    const j = await buildJunction(page, 'center', false);
    await page.locator('.tool[data-tool=ampel]').tap();
    const p = await tilePoint(page, j);
    expect(p.hit).toBe('cv');
    // placing a light opens the inspector and confirms the price
    await page.touchscreen.tap(p.x, p.y);
    await expect(page.locator('#inspector h2')).toHaveText('Ampel');
    const shown = page.locator('#toast .toast.show');
    await expect(shown).toHaveText('− CHF 60');
    // measure once it has slid into place
    const settled = () => shown.evaluate((e) => Promise.all(e.getAnimations().map((a) => a.finished)).then(() => true));
    await settled();
    const toast = (await shown.boundingBox())!;
    expect(overlap(toast, (await page.locator('#inspector').boundingBox())!)).toBe(false);
    expect(overlap(toast, (await page.locator('#goals').boundingBox())!)).toBe(false);
    // sized to its text, not stretched across the map
    expect(toast.width).toBeLessThan(200);
    await page.locator('#inspector .x').tap();
    // without the panel the toast sits right of the goals summary
    await page.evaluate(() => (window as any).__kg.toast('Neue Stufe! Jetzt gibt es Kreisel.'));
    await expect(shown).toHaveText('Neue Stufe! Jetzt gibt es Kreisel.');
    await settled();
    expect(overlap((await shown.boundingBox())!, (await page.locator('#goals').boundingBox())!)).toBe(false);
  }
  expect(errors).toEqual([]);
});

test('short landscape phones show one toast at a time, clear of the tutorial and its pill', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'phone layout');
  const errors = await start(page);
  await page.setViewportSize({ width: 568, height: 320 });
  await expect.poll(() => page.evaluate(() => (window as any).__kg.cam.W === document.getElementById('stage')!.clientWidth)).toBe(true);
  await expect(page.locator('#tutorial p')).toBeVisible();
  const shown = page.locator('#toast .toast.show');
  /** The one toast on screen, once it has slid into place, overlaps none of these. */
  const clearOf = async (sels: string[]) => {
    await expect(shown).toHaveCount(1);
    await shown.evaluate((e) => Promise.all(e.getAnimations().map((a) => a.finished)));
    const t = (await shown.boundingBox())!;
    for (const sel of sels) expect(overlap(t, (await page.locator(sel).boundingBox())!), `toast «${await shown.textContent()}» over ${sel}`).toBe(false);
  };
  await page.evaluate(() => { const a = (window as any).__kg; a.toast('Familie Huber ist eingezogen.', 6000); a.toast('Die Bäckerei hat wieder Brot.', 6000); });
  await expect(shown).toHaveText('Familie Huber ist eingezogen.');
  await clearOf(['#tutorial', '#goals']);
  // with the inspector open the tutorial folds into its pill; feedback takes the one slot, the news waits
  await page.evaluate(() => { const a = (window as any).__kg; a.inspect({ kind: 'building', id: a.g.s.b.findIndex((b: any) => b.t === 'house') }); });
  await expect(page.locator('.tut-pill')).toBeVisible();
  await page.evaluate(() => (window as any).__kg.toast('Die Gemeindekasse reicht nicht.', 2500, 'now'));
  await expect(shown).toHaveText('Die Gemeindekasse reicht nicht.');
  await clearOf(['.tut-pill', '#inspector', '#goals']);
  // then the news comes back, one after the other
  await expect(shown).toHaveText('Familie Huber ist eingezogen.', { timeout: 6000 });
  await clearOf(['.tut-pill', '#inspector', '#goals']);
  await expect(shown).toHaveText('Die Bäckerei hat wieder Brot.', { timeout: 10_000 });
  expect(errors).toEqual([]);
});

test('turning the phone with the inspector open in the tutorial fits the map like a fresh start', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'phone layout');
  const errors = await start(page);
  await expect(page.locator('#tutorial p')).toBeVisible();
  const pose = () => page.evaluate(() => { const c = (window as any).__kg.cam; return { s: c.s, ox: c.ox, oy: c.oy }; });
  /** Resizes and waits until the camera has taken the new size and stopped gliding. */
  const resize = async (size: { width: number; height: number }) => {
    await page.setViewportSize(size);
    await expect.poll(() => page.evaluate(() => (window as any).__kg.cam.W === document.getElementById('stage')!.clientWidth)).toBe(true);
    await page.waitForTimeout(300);
    await expect.poll(() => page.evaluate(() => (window as any).__kg.cam.gliding())).toBe(false);
  };
  const portrait = { width: 390, height: 844 }, landscape = { width: 844, height: 390 };
  for (const [from, to] of [[portrait, landscape], [landscape, portrait]]) {
    // the fit at the new size without an inspector
    await resize(to);
    const fresh = await pose();
    await resize(from);
    await page.evaluate(() => { const a = (window as any).__kg; a.inspect({ kind: 'building', id: a.g.s.b.findIndex((b: any) => b.t === 'house') }); });
    await expect(page.locator('.tut-pill')).toBeVisible();
    await resize(to);
    // the same view as a fresh start; only where that would leave the house under the panel, the map
    // moves it out from under it (at the same zoom)
    await expect.poll(async () => {
      const p = await pose();
      if (Math.abs(p.s - fresh.s) > 1e-3) return 'other zoom';
      return page.evaluate(([fresh, p]) => {
        const app = (window as any).__kg, b = app.g.s.b.find((x: any) => x.t === 'house'), el = document.getElementById('cv')!, cv = el.getBoundingClientRect();
        const hit = (q: { s: number; ox: number; oy: number }) => document.elementFromPoint(cv.left + (b.x * 32 + 16) * q.s + q.ox, cv.top + (b.y * 32 + 16) * q.s + q.oy) === el;
        if (hit(fresh)) return Math.abs(p.ox - fresh.ox) < 1 && Math.abs(p.oy - fresh.oy) < 1 ? 'ok' : 'moved for nothing';
        return hit(p) ? 'ok' : 'house hidden';
      }, [fresh, p] as const);
    }, { message: `${from.width}x${from.height} → ${to.width}x${to.height}` }).toBe('ok');
    await page.locator('#inspector .x').tap();
    await expect(page.locator('#inspector')).toBeHidden();
  }
  expect(errors).toEqual([]);
});

test('on tablets and half-width windows toasts stay clear of the goals panel and the inspector', async ({ page, isMobile }) => {
  test.skip(isMobile, 'tablet sizes');
  const errors = await start(page);
  const shown = page.locator('#toast .toast.show');
  for (const size of [{ width: 640, height: 900 }, { width: 768, height: 1024 }, { width: 1024, height: 768 }]) {
    await page.setViewportSize(size);
    await expect.poll(() => page.evaluate(() => (window as any).__kg.cam.W === document.getElementById('stage')!.clientWidth)).toBe(true);
    // the goals panel docks on wide screens; elsewhere only its summary row stays on the map
    await page.evaluate((open) => { (document.getElementById('goals') as HTMLDetailsElement).open = open; }, size.width >= 900);
    for (const insp of [false, true]) {
      await page.evaluate((insp) => {
        const a = (window as any).__kg;
        if (insp) a.inspect({ kind: 'building', id: a.g.s.b.findIndex((b: any) => b.t === 'house') }); else a.closeInspector();
      }, insp);
      for (const msg of ['Kreiselglück funktioniert jetzt auch offline.', 'Stufe 2! Neu im Dorf: Café. Die Gemeinde schenkt dir CHF 300.']) {
        await page.evaluate((msg) => (window as any).__kg.toast(msg, 3000, 'now'), msg);
        await expect(shown).toHaveText(msg);
        await shown.evaluate((e) => Promise.all(e.getAnimations().map((a) => a.finished)));
        const t = (await shown.boundingBox())!, where = `${size.width}x${size.height}${insp ? ', inspector open' : ''}: «${msg}»`;
        expect(overlap(t, (await page.locator('#goals').boundingBox())!), `${where} over the goals`).toBe(false);
        if (insp) expect(overlap(t, (await page.locator('#inspector').boundingBox())!), `${where} over the inspector`).toBe(false);
      }
    }
  }
  expect(errors).toEqual([]);
});

test('inspector: long descriptions use the full width and the light steppers line up', async ({ page, isMobile }) => {
  const errors = await start(page);
  await freePlay(page);
  // the town entrance: icon and title on one row, the description below at full width
  await page.evaluate(() => { const a = (window as any).__kg; a.inspect({ kind: 'building', id: a.g.s.b.findIndex((b: any) => b.t === 'gate') }); });
  await expect(page.locator('#inspector h2')).toHaveText('Ortseingang');
  const desc = (await page.locator('#inspector .desc').boundingBox())!, ico = (await page.locator('#inspector canvas.ico').boundingBox())!;
  expect(desc.y).toBeGreaterThanOrEqual(ico.y + ico.height);
  expect(desc.width).toBeGreaterThan((await page.locator('#inspector').boundingBox())!.width - 40);
  const j = await buildJunction(page, 'center', false);
  await page.evaluate((j) => { const a = (window as any).__kg; a.g.placeLight(j); a.g.flush(); a.inspect({ kind: 'tile', i: j }); }, j);
  await expect(page.locator('#inspector h2')).toHaveText('Ampel');
  const rows = () => page.locator('#inspector .row2.st').evaluateAll((els) => els.map((r) => {
    const l = r.children[0].getBoundingClientRect(), s = r.children[1].getBoundingClientRect();
    return { beside: Math.abs((l.top + l.bottom) / 2 - (s.top + s.bottom) / 2) < 4, below: s.top >= l.bottom - 1, x: Math.round(s.left) };
  }));
  // desktop panel and phone bottom sheet: label and stepper side by side, steppers in one column
  if (isMobile) await page.setViewportSize({ width: 390, height: 844 });
  let r = await rows();
  expect(r.map((x) => x.beside)).toEqual([true, true]);
  expect(r[0].x).toBe(r[1].x);
  if (isMobile) {
    // the narrow side panel of a small landscape phone puts the label above its stepper
    await page.setViewportSize({ width: 568, height: 320 });
    await expect.poll(async () => (await rows()).map((x) => x.below)).toEqual([true, true]);
    r = await rows();
    expect(r[0].x).toBe(r[1].x);
  }
  expect(errors).toEqual([]);
});

test('the backup section in the save dialog keeps its open/close triangle', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('kreiselglueck:save:backup', '{"broken":true}'));
  const errors = await start(page);
  await page.locator('#b-menu').click();
  await page.getByRole('button', { name: 'Spielstand' }).click();
  const sum = page.locator('dialog[open] details summary');
  await expect(sum).toHaveText('Gesicherter alter Spielstand');
  // a list item draws the triangle; padding makes it a 44 px target
  expect(await sum.evaluate((e) => getComputedStyle(e).display)).toBe('list-item');
  expect((await sum.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await sum.click();
  await expect(page.locator('dialog[open] details textarea')).toBeVisible();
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
      if (S.ter[i] !== 0 || S.road[i] || S.rail[i] || g.bld[i] >= 0) continue;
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
  await expect(page.locator('#toast .toast.show')).toHaveText('− CHF 10');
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
    // with the panel-aware fit the junction may already sit beside the panel (lower down): wait for the glide to end
    await expect.poll(() => page.evaluate(() => (window as any).__kg.cam.gliding())).toBe(false);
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
  // a fixed village: in some random ones no car drives on a plain road tile in view
  const errors = await start(page, '#e2e&mode=cozy&seed=11');
  await freePlay(page);
  // connect every home to the road network, then let the village run until a car is on the road
  await page.evaluate(() => {
    const app = (window as any).__kg, g = app.g, S = g.s, C = S.cols;
    const nbs = (i: number) => [i - C, i + 1, i + C, i - 1].filter((j) => j >= 0 && j < S.road.length && Math.abs((j % C) - (i % C)) <= 1);
    const ok = (i: number) => g.bld[i] < 0 && S.ter[i] !== 1 && S.ter[i] !== 3 && !S.rail[i];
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
  // the eraser shows just the tree price; screen readers hear what it is for
  await expect(page.locator('.tool[data-tool=erase] small .sh')).toBeVisible();
  await expect(page.locator('.tool[data-tool=erase] small .sh')).toHaveText('CHF 2');
  await expect(page.locator('.tool[data-tool=erase]')).toHaveAccessibleDescription(/^Baum CHF 2\b/);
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

test('a pinch on the dimmed area around the start menu does not zoom the page', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'touch');
  await page.setViewportSize({ width: 412, height: 839 });
  await page.goto('/#e2e');
  await expect(page.locator('dialog[open] h2')).toHaveText('Kreiselglück');
  // a spot on the scrim, below the dialog (or above it)
  const at = await page.evaluate(() => {
    const d = document.querySelector('dialog[open]')!.getBoundingClientRect();
    const y = innerHeight - d.bottom > d.top ? (d.bottom + innerHeight) / 2 : d.top / 2;
    return { x: innerWidth / 2, y, hit: document.elementFromPoint(innerWidth / 2, y)?.id };
  });
  expect(at.hit).toBe('scrim');
  const cdp = await page.context().newCDPSession(page);
  const fingers = (k: number) => [{ x: at.x - 40 - k, y: at.y, id: 0 }, { x: at.x + 40 + k, y: at.y, id: 1 }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: fingers(0) });
  for (let k = 1; k <= 10; k++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: fingers(k * 3) });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => visualViewport!.scale)).toBe(1);
});

test('turning the phone with the inspector open keeps the selection in view', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'phone layout');
  await page.setViewportSize({ width: 320, height: 568 });
  const errors = await start(page);
  // the map makes room for the tutorial once the start menu is gone
  await expect(page.locator('#tutorial p')).toBeVisible();
  await page.waitForTimeout(300);
  await expect.poll(() => page.evaluate(() => (window as any).__kg.cam.gliding())).toBe(false);
  // a house the finger can reach (any house if the panels cover them all)
  const id = await page.evaluate(() => {
    const app = (window as any).__kg, el = document.getElementById('cv')!, cv = el.getBoundingClientRect(), all = app.g.houses();
    const b = all.find((h: any) => {
      const [x, y] = app.cam.toScreen(h.x * 32 + 16, h.y * 32 + 16);
      return document.elementFromPoint(cv.left + x, cv.top + y) === el;
    }) ?? all[0];
    return b.id;
  });
  const house = () => page.evaluate((id) => {
    const app = (window as any).__kg, b = app.g.s.b[id], cv = document.getElementById('cv')!.getBoundingClientRect();
    const [x, y] = app.cam.toScreen(b.x * 32 + 16, b.y * 32 + 16);
    return { x: cv.left + x, y: cv.top + y, hit: document.elementFromPoint(cv.left + x, cv.top + y)?.id ?? '' };
  }, id);
  const p = await house();
  if (p.hit === 'cv') await page.touchscreen.tap(p.x, p.y);
  else await page.evaluate((id) => (window as any).__kg.inspect({ kind: 'building', id }), id);
  await expect(page.locator('#inspector h2')).toHaveText(/^Familie /);
  for (const size of [{ width: 568, height: 320 }, { width: 320, height: 568 }, { width: 750, height: 342 }]) {
    await page.setViewportSize(size);
    await expect.poll(async () => (await house()).hit, { message: `${size.width}x${size.height}`, timeout: 3000 }).toBe('cv');
  }
  expect(errors).toEqual([]);
});

test('at 320 px the tutorial step count never leaves its number alone on a line', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'phone layout');
  await page.setViewportSize({ width: 320, height: 568 });
  const errors = await start(page);
  for (const step of [0, 1, 2, 3, 4, 5]) {
    await page.evaluate((step) => { (window as any).__kg.g.s.tutorial = step; }, step);
    await expect(page.locator('#tutorial .tb > span')).toHaveText(new RegExp(`^Schritt\\s${step + 1}\\svon\\s6$`));
    expect(loneNumbers(await stepLines(page)), `step ${step + 1}`).toEqual([]);
  }
  expect(errors).toEqual([]);
});

test('on short landscape phones the start menu shows its main button', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'phone layout');
  // a first visit, then a returning player
  for (const [size, label] of [[{ width: 568, height: 320 }, 'Los geht’s'], [{ width: 750, height: 342 }, 'Weiterspielen']] as const) {
    await page.setViewportSize(size);
    if (label === 'Los geht’s') await page.goto('/#e2e');
    else await page.reload();
    await expect(page.locator('dialog[open] h2')).toHaveText('Kreiselglück');
    const go = page.getByRole('button', { name: label });
    const seen = await go.evaluate((b) => {
      const r = b.getBoundingClientRect(), d = b.closest('dialog')!.getBoundingClientRect();
      return { shown: Math.min(r.bottom, d.bottom) - Math.max(r.top, d.top), h: r.height, top: document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === b };
    });
    expect(seen.shown, `${size.width}x${size.height}`).toBeGreaterThanOrEqual(seen.h - 0.5);
    expect(seen.top, `${size.width}x${size.height}`).toBe(true);
    await go.tap();
    await expect(page.locator('dialog[open]')).toHaveCount(0);
  }
});

test('on phones a toast does not cover a panel the player just opened', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'phone layout');
  /** Text lines of an element whose middle lies under something else. */
  const hidden = (sel: string) => page.evaluate((sel) => {
    const box = document.querySelector(sel)!, out: string[] = [], toasts = document.getElementById('toast')!;
    toasts.style.pointerEvents = 'auto'; // toasts ignore the pointer; allow hit testing just for this check
    for (const el of box.querySelectorAll<HTMLElement>('p, li, .meter')) {
      const r = el.getBoundingClientRect();
      if (!r.height) continue;
      const top = document.elementFromPoint(r.left + Math.min(r.width / 2, 60), r.top + r.height / 2);
      if (!box.contains(top)) out.push(el.textContent || el.className);
    }
    toasts.style.pointerEvents = '';
    return out;
  }, sel);
  // portrait: the goals list, opened while a level-up toast shows
  await page.setViewportSize({ width: 320, height: 568 });
  const errors = await start(page);
  await page.locator('#g-sum').tap();
  await expect(page.locator('#g-body')).toBeVisible();
  await page.evaluate(() => (window as any).__kg.toast('Stufe 2: Kreisel sind freigeschaltet. CHF 150 Zustupf.', 6500));
  await expect(page.locator('#toast .toast.show')).toHaveCount(1);
  expect(await hidden('#goals')).toEqual([]);
  // landscape: the tutorial opened over the inspector
  await page.locator('#g-sum').tap();
  await page.setViewportSize({ width: 750, height: 342 });
  await page.evaluate(() => { const a = (window as any).__kg; a.inspect({ kind: 'building', id: a.g.s.b.findIndex((b: any) => b.t === 'house') }); });
  await page.locator('.tut-pill').tap();
  await expect(page.locator('#tutorial p')).toBeVisible();
  // (room for one toast on short screens: this one shows at once)
  await page.evaluate(() => (window as any).__kg.toast('Stufe 3: Hauptstrassen sind freigeschaltet. CHF 150 Zustupf.', 6500, 'now'));
  await expect(page.locator('#toast .toast.show')).toContainText('Stufe 3');
  expect(await hidden('#tutorial')).toEqual([]);
  expect(errors).toEqual([]);
});
