import { expect, test, type Page } from '@playwright/test';
import { advance, startGame } from './helpers';

test.use({ locale: 'de-CH' });

const YEAR = '&mode=year&seed=4711&map=river&size=S&tut=0&votes=0&geduld=0';

/** Starts the Dorfjahr of the fixed test village; returns the console errors it logs. */
async function startYear(page: Page, params = YEAR): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await startGame(page, params);
  await expect.poll(() => page.evaluate(() => (window as any).__kg.cam.gliding())).toBe(false);
  return errors;
}

/** The free road pieces the dock shows on the road tool. */
const roadCount = (page: Page) => page.locator('.tool[data-tool=road] .cnt');

/** Screen points of `n` free grass tiles in a row, inside or outside the bounds, where the map is not under a chip, the dock or a panel. */
async function freeRow(page: Page, n: number, inside: boolean): Promise<[number, number][]> {
  return page.evaluate(({ n, inside }) => {
    const app = (window as any).__kg, g = app.g, S = g.s, C = S.cols, el = document.getElementById('cv')!, cv = el.getBoundingClientRect();
    const at = (k: number): [number, number] => {
      const [x, y] = app.cam.toScreen((k % C) * 32 + 16, Math.floor(k / C) * 32 + 16);
      return [cv.left + x, cv.top + y];
    };
    const hit = (k: number) => {
      const [x, y] = at(k);
      return x > 0 && y > 0 && x < innerWidth && y < innerHeight && document.elementFromPoint(x, y) === el;
    };
    const free = (k: number) => S.ter[k] === 0 && !S.road[k] && !S.rail[k] && g.bld[k] < 0 && !g.isStake(k);
    for (let i = 0; i < S.road.length; i++) {
      const tiles = Array.from({ length: n }, (_, k) => i + k);
      if ((i % C) + n - 1 >= C || !tiles.every((k) => free(k) && g.inBounds(k) === inside && hit(k))) continue;
      return tiles.map(at);
    }
    return [];
  }, { n, inside });
}

/** Every visible dock tile in view and at least 44 px, its name on the tile, and the Werkhof tag in the window above the tiles. */
function dockProblems(): string[] {
  const out: string[] = [];
  const tiles = [...document.querySelectorAll<HTMLElement>('#tools .tool')].filter((e) => e.getBoundingClientRect().width > 0);
  for (const e of tiles) {
    const r = e.getBoundingClientRect(), id = e.dataset.tool || e.id;
    // inside the window and inside every scrolling or clipping parent
    let lo = 0, hi = innerWidth;
    for (let p = e.parentElement; p; p = p.parentElement) {
      if (getComputedStyle(p).overflowX === 'visible') continue;
      const pr = p.getBoundingClientRect();
      lo = Math.max(lo, pr.left); hi = Math.min(hi, pr.right);
    }
    if (r.left < lo - 0.5 || r.right > hi + 0.5) out.push(`${id} cut`);
    if (r.width < 44 || r.height < 44) out.push(`${id} ${Math.round(r.width)}x${Math.round(r.height)}`);
    // the name that shows stays on the tile (the group button's longer name may touch the edges of the smallest phones)
    if (e.id === 'b-grp') continue;
    for (const s of e.querySelectorAll<HTMLElement>(':scope > span:not(.cnt)')) {
      if (getComputedStyle(s).display === 'none') continue;
      const range = document.createRange();
      range.selectNodeContents(s);
      const t = range.getBoundingClientRect();
      if (t.width && (t.left < r.left - 0.5 || t.right > r.right + 0.5)) out.push(`${id} «${s.textContent}» spills`);
    }
  }
  const tag = document.getElementById('d-tag')!.getBoundingClientRect();
  if (!tag.width || tag.left < 0 || tag.right > innerWidth || tag.top < 0) out.push('tag out of view');
  if (tiles.some((e) => e.getBoundingClientRect().top < tag.bottom - 0.5)) out.push('tag on the tiles');
  return out;
}

test('a Dorfjahr starts with its own HUD: date, hearts and the Werkhof dock', async ({ page }) => {
  const errors = await startYear(page);
  await expect(page.locator('#c-year')).toBeVisible();
  await expect(page.locator('#t-date')).toHaveText('Tag 1 · Frühling');
  await expect(page.locator('#t-hearts')).toHaveText('0');
  for (const id of ['#c-money', '#c-mood', '#c-level']) await expect(page.locator(id)).toBeHidden();
  await expect(page.locator('#yr-band i')).toHaveCount(12);
  await expect(page.locator('#yr-band i.now')).toHaveCount(1);
  await expect(page.locator('#d-label')).toHaveText('Werkhof');
  expect(Number(await roadCount(page).textContent())).toBeGreaterThan(0);
  // no roundabouts in the Werkhof yet: the tool stays off the dock
  await expect(page.locator('.tool[data-tool=kreisel]')).toBeHidden();
  expect(errors).toEqual([]);
});

test('a road drawn over three tiles takes three pieces from the Werkhof', async ({ page, isMobile }) => {
  test.skip(isMobile, 'mouse drag');
  const errors = await startYear(page);
  const pts = await freeRow(page, 3, true);
  expect(pts).toHaveLength(3);
  const before = Number(await roadCount(page).textContent());
  await page.mouse.move(pts[0][0], pts[0][1]);
  await page.mouse.down();
  for (const p of pts) await page.mouse.move(p[0], p[1], { steps: 3 });
  await page.mouse.up();
  await expect(roadCount(page)).toHaveText(String(before - 3));
  await expect(page.locator('.tool[data-tool=road]')).toHaveAttribute('aria-label', `Strasse: ${before - 3} im Werkhof`);
  expect(errors).toEqual([]);
});

test('the map does not grow away under a road being drawn', async ({ page, isMobile }) => {
  test.skip(isMobile, 'mouse drag');
  const errors = await startYear(page);
  await page.evaluate(() => (window as any).__kg.setPaused(true));
  const pts = await freeRow(page, 2, true);
  expect(pts).toHaveLength(2);
  const used = () => page.evaluate(() => (window as any).__kg.g.used().road as number);
  const before = await used();
  await page.mouse.move(pts[0][0], pts[0][1]);
  await page.mouse.down();
  await page.mouse.move(pts[1][0], pts[1][1], { steps: 4 });
  expect(await used()).toBe(before + 2);
  // the evening the Baugespann goes up, the bounds grow while the button is still held
  const grown = await page.evaluate(() => {
    const app = (window as any).__kg, g = app.g, b0 = [...g.s.yr.bounds];
    while (g.s.time < 95) g.tick(1 / 30);
    g.flush();
    return { grew: g.s.yr.bounds.some((v: number, k: number) => v !== b0[k]), s: app.cam.s as number };
  });
  expect(grown.grew).toBe(true);
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => (window as any).__kg.cam.s)).toBe(grown.s);
  // the pointer moves on a little: still the same tile, no road is stretched to another one
  await page.mouse.move(pts[1][0] + 1, pts[1][1] + 1);
  expect(await used()).toBe(before + 2);
  await page.mouse.up();
  // once the button is up, the view takes in the grown village
  await expect.poll(() => page.evaluate(() => (window as any).__kg.cam.s)).toBeLessThan(grown.s);
  expect(errors).toEqual([]);
});

test('families brought to the street fill orders, and the hearts chip counts them', async ({ page }) => {
  const errors = await startYear(page);
  await expect(page.locator('#t-hearts')).toHaveText('0');
  // a street from every house without one to the nearest street
  await page.evaluate(() => {
    const g = (window as any).__kg.g, S = g.s, C = S.cols;
    const nbs = (i: number) => [i - C, i + 1, i + C, i - 1].filter((j) => j >= 0 && j < S.road.length && Math.abs((j % C) - (i % C)) <= 1);
    const ok = (i: number) => g.bld[i] < 0 && S.ter[i] === 0 && g.inBounds(i) && !g.isStake(i);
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
    g.flush();
  });
  await advance(page, 40);
  await expect.poll(async () => Number(await page.locator('#t-hearts').textContent())).toBeGreaterThan(0);
  await expect(page.locator('#c-hearts')).toHaveAttribute('aria-label', /^\d+ Herze?n?: erfüllte Bestellungen$/);
  expect(errors).toEqual([]);
});

test('the fog outside the bounds cannot be built on', async ({ page, isMobile }) => {
  const errors = await startYear(page);
  // zoomed in, the map can be pushed aside far enough to show the fog beyond the bounds
  await page.evaluate(() => { const c = (window as any).__kg.cam; c.zoomAt(c.W / 2, c.H / 2, 1.6); c.pan(300, 300); });
  const [p] = await freeRow(page, 1, false);
  expect(p).toBeDefined();
  if (isMobile) await page.touchscreen.tap(p[0], p[1]);
  else await page.mouse.click(p[0], p[1]);
  await expect(page.locator('#toast .toast').filter({ hasText: 'Im Nebel kann noch nicht gebaut werden.' })).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('after the first town meeting the dock and the goals panel show what was granted', async ({ page }) => {
  const errors = await startYear(page);
  const before = await page.evaluate(() => ({ ...(window as any).__kg.g.s.yr.inv }));
  // without a ballot dialog the meeting decides by itself two hours after 06:00 on day 2
  await advance(page, 180);
  const after = await page.evaluate(() => {
    const g = (window as any).__kg.g;
    return { inv: { ...g.s.yr.inv }, votes: g.s.yr.votes, free: { road: g.free('road'), bridge: g.free('bridge') } };
  });
  expect(after.votes).toBe(1);
  const grown = Object.keys(after.inv).filter((k) => after.inv[k] > before[k]);
  expect(grown.length).toBeGreaterThan(0);
  await expect(roadCount(page)).toHaveText(String(after.free.road));
  if (after.inv.bridge > 0) await expect(page.locator('#d-bridge b')).toHaveText(String(after.free.bridge));
  const goals = page.locator('#goals');
  if (!(await goals.evaluate((d) => (d as HTMLDetailsElement).open))) await page.locator('#g-sum').click();
  const label: Record<string, string> = { road: 'Strassenstücke', bridge: 'Brückenteile', park: 'Parks', main: 'Hauptstrassenstücke', kreisel: 'Kreisel', ampel: 'Ampeln', bus: 'Busse' };
  for (const k of grown.filter((k) => label[k])) {
    const free = await page.evaluate((k) => (window as any).__kg.g.free(k), k);
    await expect(page.locator('#g-body')).toContainText(`${label[k]}: ${free} von ${after.inv[k]} frei`);
  }
  await expect(page.locator('#g-body')).toContainText('Nächste Gemeindeversammlung: Tag 3, 06:00');
  expect(errors).toEqual([]);
});

test('the Werkhof pill counts the places nobody can reach, in wood, and not while the coach explains the first street', async ({ page }) => {
  const errors = await startYear(page, YEAR.replace('tut=0', 'tut=1'));
  const sum = page.locator('#g-sum');
  await expect(page.locator('#tutorial')).toBeVisible();
  // day 1: one home has no street yet, but the coach is just asking for it
  expect(await page.evaluate(() => (window as any).__kg.g.status().noDoor)).toBe(1);
  await expect(sum).toHaveAttribute('data-warn', '');
  await expect(sum).toHaveAccessibleName('Werkhof');
  await expect(sum).not.toHaveAttribute('title');
  await page.locator('#tutorial [data-t=skip]').click();
  await expect(page.locator('#tutorial')).toBeHidden();
  await expect(sum).toHaveAttribute('data-warn', '1');
  await expect(sum).toHaveAccessibleName('Werkhof, ein Ort ohne Anschluss');
  // the mouse gets it in words too, and the count wears a little house: places, not Werkhof stock
  await expect(sum).toHaveAttribute('title', 'Werkhof, ein Ort ohne Anschluss');
  expect(await sum.evaluate((e) => getComputedStyle(e, '::before').backgroundImage)).toContain('data:image/svg+xml');
  // places, not hint lines: two homes without a street are one line in the panel and a 2 on the pill
  const n = await page.evaluate(() => {
    const app = (window as any).__kg, g = app.g, h = g.s.b.find((b: any) => b.t === 'house' && b.door >= 0);
    app.setPaused(true);
    h.door = -1;
    const st = g.status();
    return st.shopsNoDoor.length + st.worksNoDoor.length + st.noDoor + st.lost;
  });
  expect(n).toBe(2);
  await expect(sum).toHaveAttribute('data-warn', '2');
  await expect(sum).toHaveAccessibleName('Werkhof, 2 Orte ohne Anschluss');
  // red stays for overflowing boards and Geduld: the count is wooden
  const bg = await sum.evaluate((e) => getComputedStyle(e, '::before').backgroundColor);
  expect(bg).toBe('rgb(138, 90, 60)');
  // on narrow phones the pill keeps its count and its chevron (the cue that it opens) beside the controls,
  // and every control stays 44 px wide to tap
  const vp = page.viewportSize()!;
  for (const width of [320, 360, 390, 412]) {
    await page.setViewportSize({ width, height: 800 });
    await expect.poll(() => page.evaluate(() => {
      const s = document.getElementById('g-sum')!, ctrl = document.querySelector('header .ctrl')!.getBoundingClientRect();
      return s.scrollWidth <= s.clientWidth && document.getElementById('goals')!.getBoundingClientRect().right <= ctrl.left;
    }), `${width} px`).toBe(true);
    const narrow = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.ctrl .ib')].filter((b) => b.offsetWidth && b.offsetWidth < 44).length);
    expect(narrow, `${width} px`).toBe(0);
  }
  await page.setViewportSize(vp);
  // a Gemütlich village founded next does not inherit the count
  await page.locator('#b-menu').click();
  await page.locator('[data-a=new]').click();
  await page.locator('.cards.modes label.card').nth(1).click();
  await expect(page.locator('input[name=mode][value=cozy]')).toBeChecked();
  await page.getByRole('button', { name: 'Dorf gründen' }).click();
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await expect(page.locator('#c-money')).toBeVisible();
  await expect(sum).toHaveAttribute('data-warn', '');
  await expect(sum).toHaveAccessibleName(/^Stufe 1/);
  await expect(sum).not.toHaveAttribute('title');
  expect(errors).toEqual([]);
});

/**
 * The first coach step on a portrait phone: the home without a street ends above the coach card and
 * below the header, the tiles stay big enough to draw on, and the map keeps the size it has after the coach.
 */
async function coachStep(page: Page, size: { width: number; height: number }) {
  await page.setViewportSize(size);
  const errors = await startYear(page, YEAR.replace('tut=0', 'tut=1'));
  await expect(page.locator('#tutorial')).toBeVisible();
  await expect.poll(() => page.evaluate(() => (window as any).__kg.cam.gliding())).toBe(false);
  const r = await page.evaluate(() => {
    const app = (window as any).__kg, cv = document.getElementById('cv')!.getBoundingClientRect();
    const top = document.getElementById('tutorial')!.getBoundingClientRect().top, head = document.querySelector('header.top .stats')!.getBoundingClientRect().bottom;
    const h = app.g.s.b.find((b: any) => b.t === 'house' && b.door < 0);
    const [x, y0] = app.cam.toScreen(h.x * 32, h.y * 32), [, y1] = app.cam.toScreen(h.x * 32 + 32, h.y * 32 + 32);
    return { top: Math.round(top), head: Math.round(head), y0: Math.round(cv.top + y0), y1: Math.round(cv.top + y1), x: Math.round(cv.left + x), tile: app.cam.s * 32 };
  });
  const msg = JSON.stringify({ size, ...r });
  expect(r.y1, msg).toBeLessThanOrEqual(r.top);
  expect(r.y0, msg).toBeGreaterThanOrEqual(r.head);
  expect(r.tile, msg).toBeGreaterThanOrEqual(24);
  // after the coach the map has the same size: it does not jump
  await page.locator('#tutorial [data-t=skip]').click();
  await expect(page.locator('#tutorial')).toBeHidden();
  await expect.poll(() => page.evaluate(() => (window as any).__kg.cam.gliding())).toBe(false);
  const after = await page.evaluate(() => (window as any).__kg.cam.s * 32);
  expect(r.tile, msg).toBeGreaterThanOrEqual(after * 0.95);
  expect(errors).toEqual([]);
}

const COACH_SIZES = [{ width: 390, height: 844 }, { width: 360, height: 640 }, { width: 375, height: 667 }, { width: 414, height: 896 }];
for (const size of COACH_SIZES) {
  test(`on a ${size.width} × ${size.height} portrait phone the first coach step keeps the home without a street in view, above the coach card, at full size`, async ({ page, isMobile }) => {
    test.skip(!isMobile, 'portrait phones');
    await coachStep(page, size);
  });
}

// the second coach step talks about the slips on the board and the Geduld bar: on a small phone's
// fitted view (far out, where the boards are count signs otherwise) they are drawn as boards meanwhile
for (const size of [{ width: 360, height: 640 }, { width: 667, height: 375 }]) {
  test(`on a ${size.width} × ${size.height} phone the coach step about the slips shows the boards it talks about`, async ({ page, isMobile }) => {
    test.skip(!isMobile, 'phone sizes');
    await page.setViewportSize(size);
    const errors = await startYear(page, YEAR.replace('tut=0', 'tut=1'));
    await page.evaluate(() => { const app = (window as any).__kg; app.g.s.tutorial = 1; app.tutorial(); });
    await expect(page.locator('#tutorial')).toContainText('Die Zettel am Brett');
    await expect.poll(() => page.evaluate(() => (window as any).__kg.cam.gliding())).toBe(false);
    const view = () => page.evaluate(() => { const app = (window as any).__kg; return { s: app.cam.s, far: app.r.boardFar() }; });
    const r = await view();
    // zoomed out as far as the count signs, yet the boards stay boards...
    expect(r.s, JSON.stringify(r)).toBeLessThan(0.95);
    expect(r.far, JSON.stringify(r)).toBe(0);
    // ...for this step only
    await page.locator('#tutorial [data-t=skip]').click();
    await expect(page.locator('#tutorial')).toBeHidden();
    await expect.poll(() => page.evaluate(() => (window as any).__kg.cam.gliding())).toBe(false);
    const after = await view();
    if (after.s < 0.95) expect(after.far).toBeGreaterThan(0);
    expect(errors).toEqual([]);
  });
}

test('the Nebelmeer follows the colour scheme, so it does not glare around the dark panels', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  const errors = await startYear(page);
  // the canvas corner lies in the fog
  const corner = () => page.evaluate(() => {
    const cv = document.getElementById('cv') as HTMLCanvasElement;
    return Math.max(...cv.getContext('2d')!.getImageData(2, 2, 1, 1).data.slice(0, 3));
  });
  expect(await page.evaluate(() => (window as any).__kg.r.opts.dark)).toBe(true);
  await expect.poll(corner).toBeLessThan(90);
  // and it turns light again with the system setting
  await page.emulateMedia({ colorScheme: 'light' });
  await expect.poll(() => page.evaluate(() => (window as any).__kg.r.opts.dark)).toBe(false);
  await expect.poll(corner).toBeGreaterThan(180);
  expect(errors).toEqual([]);
});

test('the Dorfjahr shows no money anywhere', async ({ page }) => {
  const errors = await startYear(page);
  await advance(page, 200);
  await page.waitForTimeout(400);
  const text = await page.evaluate(() => document.body.innerText);
  expect(text).not.toContain('CHF');
  expect(text).not.toContain('Fr.');
  expect(errors).toEqual([]);
});

test('on a 360 px phone the year chips fit in one row, clear of the dock', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  const errors = await startYear(page);
  await page.waitForTimeout(300);
  const r = await page.evaluate(() => {
    const box = (id: string) => document.getElementById(id)!.getBoundingClientRect();
    const tools = box('tools'), chips = ['c-time', 'c-year', 'c-hearts'].map(box);
    return {
      scroll: document.documentElement.scrollWidth - innerWidth,
      rows: new Set(chips.map((c) => Math.round(c.top))).size,
      overlap: chips.some((c) => c.bottom > tools.top && c.top < tools.bottom && c.right > tools.left && c.left < tools.right),
    };
  });
  expect(r.scroll).toBeLessThanOrEqual(0);
  expect(r.rows).toBe(1);
  expect(r.overlap).toBe(false);
  // a young Werkhof's few tools all fit side by side: no group button hides the park
  await expect(page.locator('.tool[data-tool=park]')).toBeVisible();
  await expect(page.locator('#b-grp')).toBeHidden();
  expect(await page.evaluate(dockProblems)).toEqual([]);
  expect(errors).toEqual([]);
});

test('a well-stocked Werkhof keeps every tool in view, from phones to laptops', async ({ page }) => {
  const errors = await startYear(page);
  await page.evaluate(() => {
    const inv = (window as any).__kg.g.s.yr.inv;
    const add: Record<string, number> = { main: 8, kreisel: 1, ampel: 2, bridge: 3, tunnel: 3, bus: 2, rail: 12, station: 2, train: 1 };
    for (const k of Object.keys(add)) inv[k] += add[k];
  });
  await expect(page.locator('#d-tunnel')).toBeVisible();
  for (const [width, height] of [[320, 568], [360, 640], [390, 844], [667, 375], [601, 900], [768, 1024], [1024, 768], [1280, 800]]) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(300);
    // narrow screens show one group at a time: look at each
    const groups = (await page.locator('#b-grp').isVisible()) ? 3 : 1;
    for (let k = 0; k < groups; k++) {
      if (k) await page.locator('#b-grp').click();
      expect(await page.evaluate(dockProblems), `${width}x${height}, group ${k + 1}`).toEqual([]);
    }
  }
  expect(errors).toEqual([]);
});

test('the year chips fit beside the controls on landscape phones and tablets', async ({ page }) => {
  const errors = await startYear(page);
  await page.evaluate(() => { const S = (window as any).__kg.g.s; S.trips = 123; S.yr.rests = 2; });
  await expect(page.locator('#c-rest')).toBeVisible();
  for (const [width, height] of [[667, 375], [740, 360], [844, 390], [900, 700], [1024, 768]]) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(300);
    const r = await page.evaluate(() => {
      const st = document.querySelector('.stats')!.getBoundingClientRect();
      const cut = ['c-time', 'c-year', 'c-hearts', 'c-rest'].filter((id) => {
        const c = document.getElementById(id)!.getBoundingClientRect();
        return !c.width || c.left < st.left - 0.5 || c.right > st.right + 0.5;
      });
      // the controls keep the top right corner, the chips wrap under them if they must
      const top = document.querySelector('header.top')!.getBoundingClientRect().top;
      return { cut, ctrl: Math.round(document.querySelector('.ctrl')!.getBoundingClientRect().top - top) };
    });
    expect(r, `${width}x${height}`).toEqual({ cut: [], ctrl: 0 });
  }
  expect(errors).toEqual([]);
});

// the classic game opens its goals on wide screens, the Dorfjahr never: neither on a screen this low
for (const [name, params] of [['cozy', ''], ['Dorfjahr', YEAR.replace('tut=0', 'tut=1')]]) {
  test(`on a large landscape phone the ${name} goals stay a summary row, clear of the coach and the toasts`, async ({ page, isMobile }) => {
    test.skip(isMobile, 'viewport sizes');
    await page.setViewportSize({ width: 932, height: 430 });
    const errors = await startYear(page, params);
    await expect(page.locator('#tutorial')).toBeVisible();
    expect(await page.locator('#goals').evaluate((d) => (d as HTMLDetailsElement).open)).toBe(false);
    await page.evaluate(() => (window as any).__kg.toast('Angenommen: Busse ×2 für den Werkhof.', 3000, 'now'));
    const shown = page.locator('#toast .toast.show');
    await expect(shown).toBeVisible();
    await shown.evaluate((e) => Promise.all(e.getAnimations().map((a) => a.finished)));
    const goals = (await page.locator('#goals').boundingBox())!;
    for (const other of [(await page.locator('#tutorial').boundingBox())!, (await shown.boundingBox())!]) {
      const hit = goals.x < other.x + other.width && other.x < goals.x + goals.width && goals.y < other.y + other.height && other.y < goals.y + goals.height;
      expect(hit, `goals over ${JSON.stringify(other)}`).toBe(false);
    }
    expect(errors).toEqual([]);
  });
}

test('on portrait phones and tablets a toast shows below the open Werkhof panel, not under it', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'portrait sizes');
  const errors = await startYear(page);
  for (const size of [{ width: 390, height: 844 }, { width: 360, height: 640 }, { width: 601, height: 900 }]) {
    await page.setViewportSize(size);
    await expect.poll(() => page.evaluate(() => (window as any).__kg.cam.W === document.getElementById('stage')!.clientWidth)).toBe(true);
    await page.evaluate(() => { (document.getElementById('goals') as HTMLDetailsElement).open = true; });
    await expect(page.locator('#g-body')).toBeVisible();
    const msg = `Angenommen: Brückenteile ×3 für den Werkhof (${size.width} px).`;
    await page.evaluate((msg) => (window as any).__kg.toast(msg, 3000, 'now'), msg);
    const shown = page.locator('#toast .toast.show', { hasText: msg });
    await expect(shown).toHaveCount(1);
    await shown.evaluate((e) => Promise.all(e.getAnimations().map((a) => a.finished)));
    const goals = (await page.locator('#goals').boundingBox())!, t = (await shown.boundingBox())!;
    expect(t.y, `${size.width}x${size.height}`).toBeGreaterThanOrEqual(goals.y + goals.height);
    expect(t.y + t.height, `${size.width}x${size.height}`).toBeLessThanOrEqual((await page.locator('#tools').boundingBox())!.y);
    await page.evaluate(() => { (document.getElementById('goals') as HTMLDetailsElement).open = false; });
  }
  expect(errors).toEqual([]);
});

test('a phone shows one floating panel at a time: the Werkhof panel or the inspector, and toasts over neither', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'phone sizes');
  const errors = await startYear(page);
  const goals = page.locator('#goals'), insp = page.locator('#inspector');
  const isOpen = () => goals.evaluate((d) => (d as HTMLDetailsElement).open);
  for (const size of [{ width: 360, height: 640 }, { width: 667, height: 375 }, { width: 932, height: 430 }]) {
    await page.setViewportSize(size);
    await expect.poll(() => page.evaluate(() => (window as any).__kg.cam.W === document.getElementById('stage')!.clientWidth)).toBe(true);
    await page.locator('#g-sum').click();
    await expect.poll(isOpen, `${size.width} px`).toBe(true);
    // a place tapped with the Werkhof panel open: the panel closes, the inspector's title is not under it
    const id = await page.evaluate(() => (window as any).__kg.g.s.b.find((b: any) => b.t !== 'house' && b.q >= 0).id);
    await page.evaluate((id) => (window as any).__kg.inspect({ kind: 'building', id }), id);
    await expect(insp).toBeVisible();
    await expect.poll(isOpen, `${size.width} px`).toBe(false);
    const title = (await insp.locator('h2').boundingBox())!;
    expect(await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest('#inspector') !== null, [title.x + 4, title.y + title.height / 2])).toBe(true);
    // a toast passes by over neither panel's title
    await page.evaluate(() => (window as any).__kg.toast('Angenommen: Busse ×2 für den Werkhof.', 3000, 'now'));
    const shown = page.locator('#toast .toast.show').last();
    await expect(shown).toBeVisible();
    await shown.evaluate((e) => Promise.all(e.getAnimations().map((a) => a.finished)));
    const t = (await shown.boundingBox())!;
    const hit = t.x < title.x + title.width && title.x < t.x + t.width && t.y < title.y + title.height && title.y < t.y + t.height;
    expect(hit, `${size.width} px: toast ${JSON.stringify(t)} over the title ${JSON.stringify(title)}`).toBe(false);
    // and opening the Werkhof panel again closes the inspector
    await page.locator('#g-sum').click();
    await expect.poll(isOpen, `${size.width} px`).toBe(true);
    await expect(insp).toBeHidden();
    await page.locator('#g-sum').click();
    await expect.poll(isOpen).toBe(false);
  }
  expect(errors).toEqual([]);
});

test('on small landscape phones the Werkhof pill sits under the header row, not under its chips', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'phone sizes');
  const errors = await startYear(page);
  for (const size of [{ width: 568, height: 320 }, { width: 640, height: 360 }, { width: 667, height: 375 }]) {
    await page.setViewportSize(size);
    await expect.poll(() => page.evaluate(() => {
      const pill = document.getElementById('goals')!.getBoundingClientRect(), head = document.querySelector('header.top')!.getBoundingClientRect();
      return pill.top >= head.bottom;
    }), `${size.width} × ${size.height}`).toBe(true);
    const sum = (await page.locator('#g-sum').boundingBox())!;
    expect(await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest('#goals') !== null, [sum.x + sum.width / 2, sum.y + sum.height / 2])).toBe(true);
  }
  expect(errors).toEqual([]);
});

test('on desktops and tablets a tall inspector ends above the zoom buttons', async ({ page, isMobile }) => {
  test.skip(isMobile, 'desktop sizes');
  const errors = await startYear(page);
  await page.evaluate(() => {
    const app = (window as any).__kg;
    app.setPaused(true);
    app.inspect({ kind: 'building', id: app.g.s.b.find((b: any) => b.t !== 'house' && b.q >= 0).id });
  });
  await expect(page.locator('#inspector')).toBeVisible();
  // as tall as the line editor with many lines gets
  await page.evaluate(() => { const pad = document.createElement('div'); pad.style.height = '2000px'; document.getElementById('inspector')!.append(pad); });
  for (const size of [{ width: 1024, height: 768 }, { width: 1280, height: 800 }, { width: 1366, height: 768 }, { width: 900, height: 1200 }]) {
    await page.setViewportSize(size);
    await expect.poll(() => page.evaluate(() => {
      const a = document.getElementById('inspector')!.getBoundingClientRect(), b = document.getElementById('zoom')!.getBoundingClientRect();
      return { meet: a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom, tall: a.height > 300 };
    }), `${size.width} × ${size.height}`).toEqual({ meet: false, tall: true });
  }
  expect(errors).toEqual([]);
});

test('a cozy village keeps the classic HUD', async ({ page }) => {
  const errors = await startYear(page, '');
  await expect(page.locator('#t-level')).toHaveText('Stufe 1');
  await expect(page.locator('#c-year')).toBeHidden();
  await expect(page.locator('#c-money')).toBeVisible();
  await expect(page.locator('#d-label')).toBeHidden();
  await expect(page.locator('.tool[data-tool=road] .cnt')).toBeHidden();
  expect(errors).toEqual([]);
});

test.describe('in English', () => {
  test.use({ locale: 'en-GB' });

  for (const size of COACH_SIZES.slice(1, 3)) {
    test(`on a ${size.width} × ${size.height} portrait phone the first coach step keeps the home in view at full size`, async ({ page, isMobile }) => {
      test.skip(!isMobile, 'portrait phones');
      await coachStep(page, size);
    });
  }

  test('the year HUD speaks English', async ({ page }) => {
    const errors = await startYear(page);
    await expect(page.locator('#t-date')).toHaveText('Day 1 · Spring');
    await expect(page.locator('#d-label')).toHaveText('Depot');
    await expect(page.locator('#c-year')).toHaveAttribute('aria-label', 'Village year: day 1 of 12, Spring. New quarter on day 2. Open statistics');
    await expect(page.locator('#g-sum')).toHaveAccessibleName('Depot, one place not connected');
    expect(errors).toEqual([]);
  });
});
