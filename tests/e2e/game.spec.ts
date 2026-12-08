import { expect, test, type Page } from '@playwright/test';
import { advance, startGame, tileXY } from './helpers';

test.use({ locale: 'de-CH' });

async function start(page: Page, hash = '#e2e'): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('/' + hash);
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

test('a road dragged along a track is taken back, a road across it stays', async ({ page, isMobile }) => {
  test.skip(isMobile, 'mouse drag');
  const errors = await start(page);
  await page.getByRole('button', { name: 'Los geht’s' }).click();
  // the tutorial card changes size as it goes: out of the way, so it never covers the tiles
  await page.locator('#tutorial [data-t=skip]').click();
  await expect(page.locator('#tutorial')).toBeHidden();
  // a straight track of its own on free land (the regional line runs elsewhere on every map), with
  // free land above and below: four inner tiles to drag along, and a crossing over the second one
  const run: { along: number[]; across: number[] } | null = await page.evaluate(() => {
    const app = (window as any).__kg, g = app.g, S = g.s, C = S.cols, R = S.rows;
    const cv = document.getElementById('cv')!.getBoundingClientRect();
    const onMap = (i: number) => {
      const [x, y] = app.cam.toScreen((i % C) * 32 + 16, Math.floor(i / C) * 32 + 16);
      return document.elementFromPoint(cv.left + x, cv.top + y)?.id === 'cv';
    };
    const free = (x: number, y: number) => {
      if (x < 1 || y < 1 || x >= C - 1 || y >= R - 1) return false;
      const i = y * C + x;
      // grass or a tree (building clears it)
      return (S.ter[i] === 0 || S.ter[i] === 2) && !S.road[i] && !S.rail[i] && g.bld[i] < 0 && onMap(i);
    };
    S.money = 5000;
    for (let y = 2; y < R - 2; y++) {
      for (let x = 1; x + 5 < C - 1; x++) {
        const row = [0, 1, 2, 3, 4, 5].map((k) => [x + k, y]);
        if (!row.every(([a, b]) => free(a, b) && free(a, b - 1) && free(a, b + 1))) continue;
        const tiles = row.map(([a, b]) => b * C + a);
        for (const i of tiles) if (!g.placeRail(i)) return null;
        for (let k = 1; k < tiles.length; k++) if (!g.linkRail(tiles[k - 1], tiles[k])) return null;
        g.flush();
        const along = tiles.slice(1, 5);
        return { along, across: [along[1] - C, along[1], along[1] + C] };
      }
    }
    return null;
  });
  expect(run).not.toBeNull();
  /** Every tile of a drag must be on the open map, or the mouse lands on a panel instead. */
  const clear = (tiles: number[]) => page.evaluate((t) => {
    const app = (window as any).__kg, C = app.g.s.cols, cv = document.getElementById('cv')!.getBoundingClientRect();
    return t.every((i: number) => {
      const [x, y] = app.cam.toScreen((i % C) * 32 + 16, Math.floor(i / C) * 32 + 16);
      return document.elementFromPoint(cv.left + x, cv.top + y)?.id === 'cv';
    });
  }, tiles);
  const drag = async (tiles: number[]) => {
    const [x0, y0] = await tileXY(page, tiles[0]);
    await page.mouse.move(x0, y0);
    await page.mouse.down();
    for (const i of tiles.slice(1)) {
      const [x, y] = await tileXY(page, i);
      await page.mouse.move(x, y, { steps: 4 });
    }
    await page.mouse.up();
  };
  const money = await page.evaluate(() => (window as any).__kg.g.s.money);
  expect(await clear(run!.along)).toBe(true);
  await drag(run!.along);
  const after = await page.evaluate((along) => {
    const S = (window as any).__kg.g.s;
    return { roads: along.filter((i: number) => S.road[i]).length, money: S.money };
  }, run!.along);
  expect(after).toEqual({ roads: 0, money });
  expect(await clear(run!.across)).toBe(true);
  await drag(run!.across);
  const crossing = await page.evaluate((i) => { const S = (window as any).__kg.g.s; return { road: S.road[i], conn: S.conn[i], rail: S.rail[i] }; }, run!.across[1]);
  expect(crossing.road).toBeGreaterThan(0);
  expect(crossing.rail).toBeGreaterThan(0);
  expect(crossing.conn).toBeGreaterThan(0);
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
  // three ways to play, the current one chosen; the Herausforderung belongs to the Dorfjahr
  await expect(page.locator('.cards.modes label.card')).toHaveText([/^Dorfjahr/, /^Gemütlich/, /^Freies Bauen/]);
  await expect(page.locator('input[name=mode][value=cozy]')).toBeChecked();
  await expect(page.locator('#nv-hard')).toBeDisabled();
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

/** Lots of money, level 4, no tutorial, every home connected and the game paused: cars stand still to be clicked. */
async function busyPaused(page: Page): Promise<void> {
  await page.evaluate(() => {
    const app = (window as any).__kg, g = app.g, S = g.s, C = S.cols;
    S.money = 5000; S.level = 4; S.tutorial = -1;
    (document.getElementById('goals') as HTMLDetailsElement).open = false;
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
    g.flush();
    app.setPaused(true);
  });
  await expect(page.locator('#tutorial')).toBeHidden();
}

/**
 * Lets the paused village run until a car stands alone on a tile that `want` accepts, at a spot the
 * mouse can reach: 'junction', or a local street with the way 'along' it or across it to the 'side'.
 */
async function carWhere(page: Page, want: 'junction' | 'along' | 'side'): Promise<{ x: number; y: number; i: number; d: number }> {
  // the map may still glide back from under a panel that just closed
  await expect.poll(() => page.evaluate(() => (window as any).__kg.cam.gliding())).toBe(false);
  const found = await page.evaluate((want) => {
    const app = (window as any).__kg, g = app.g, S = g.s, C = S.cols, cv = document.getElementById('cv')!;
    const r = cv.getBoundingClientRect();
    const free = (i: number) => i >= 0 && S.ter[i] === 0 && !S.road[i] && !S.rail[i] && g.bld[i] < 0;
    const onMap = (wx: number, wy: number) => {
      const [x, y] = app.cam.toScreen(wx, wy);
      return x > 40 && y > 40 && x < r.width - 40 && y < r.height - 40 && document.elementFromPoint(r.left + x, r.top + y) === cv;
    };
    const centre = (i: number) => i >= 0 && onMap((i % C) * 32 + 16, Math.floor(i / C) * 32 + 16);
    const pick = (i: number): number => {
      if (!S.road[i] || S.kind[i] !== 0 || g.bld[i] >= 0) return -1;
      if (want === 'junction') return g.deg(i) >= 3 ? 0 : -1;
      if (S.road[i] !== 1) return -1;
      for (let d = 0; d < 4; d++) {
        if (want === 'along' && (S.conn[i] >> d) & 1 && centre(g.nb(i, d))) return d;
        if (want === 'side' && !((S.conn[i] >> d) & 1) && free(g.nb(i, d)) && free(g.nb(g.nb(i, d), d)) && centre(g.nb(g.nb(i, d), d))) return d;
      }
      return -1;
    };
    for (let k = 0; k < 4000; k++) {
      g.tick(1 / 25);
      g.flush();
      for (const c of g.cars) {
        if (c.dead || c.st !== 'drive' || c.kind === 'truck' || c.ghost > 0) continue;
        // well inside its tile (cars waiting at a junction stand on the tile edge), and alone there
        const fx = c.x % 32, fy = c.y % 32;
        if (fx < 5 || fx > 27 || fy < 5 || fy > 27) continue;
        const i = Math.floor(c.y / 32) * C + Math.floor(c.x / 32), d = pick(i);
        if (d < 0 || !onMap(c.x, c.y) || g.cars.some((o: any) => o !== c && o.st === 'drive' && Math.hypot(o.x - c.x, o.y - c.y) < 14)) continue;
        const [x, y] = app.cam.toScreen(c.x, c.y);
        return { x: r.left + x, y: r.top + y, i, d };
      }
    }
    return null;
  }, want);
  expect(found, `a car on a ${want} tile`).not.toBeNull();
  return found!;
}

test('a mouse press on a car still builds where the tool has work to do', async ({ page, isMobile }) => {
  test.skip(isMobile, 'mouse');
  const errors = await start(page);
  await page.getByRole('button', { name: 'Los geht’s' }).click();
  await busyPaused(page);
  const S = (k: string, i: number): Promise<number> => page.evaluate(([k, i]) => (window as any).__kg.g.s[k][i], [k, i] as const);
  // a roundabout, then lights, on a junction where a car waits
  await page.keyboard.press('3');
  let car = await carWhere(page, 'junction');
  await page.mouse.click(car.x, car.y);
  expect(await S('kind', car.i)).toBe(1);
  await expect(page.locator('#inspector')).toBeHidden();
  await page.keyboard.press('4');
  car = await carWhere(page, 'junction');
  await page.mouse.click(car.x, car.y);
  expect(await S('kind', car.i)).toBe(2);
  await expect(page.locator('#inspector h2')).toHaveText('Ampel');
  await page.keyboard.press('Escape');
  // a road dragged from a car on the street straight out onto the grass is joined to that street
  await page.keyboard.press('1');
  car = await carWhere(page, 'side');
  const [j, k] = await page.evaluate(([i, d]) => { const g = (window as any).__kg.g; return [g.nb(i, d), g.nb(g.nb(i, d), d)]; }, [car.i, car.d]);
  await page.mouse.move(car.x, car.y);
  await page.mouse.down();
  for (const t of [j, k]) { const [x, y] = await tileXY(page, t); await page.mouse.move(x, y); }
  await page.mouse.up();
  expect([await S('road', j), await S('road', k)]).toEqual([1, 1]);
  expect(((await S('conn', car.i)) >> car.d) & 1).toBe(1);
  await expect(page.locator('#inspector')).toBeHidden();
  // a main road dragged along a street from a car upgrades the first tile as well
  await page.keyboard.press('2');
  car = await carWhere(page, 'along');
  const next = await page.evaluate(([i, d]) => (window as any).__kg.g.nb(i, d), [car.i, car.d]);
  await page.mouse.move(car.x, car.y);
  await page.mouse.down();
  const [nx, ny] = await tileXY(page, next);
  await page.mouse.move(nx, ny);
  await page.mouse.up();
  expect([await S('road', car.i), await S('road', next)]).toEqual([2, 2]);
  // where the tool has nothing to do, a click on a car still shows it
  car = await carWhere(page, 'along');
  await page.keyboard.press('1');
  await page.mouse.click(car.x, car.y);
  await expect(page.locator('#inspector h2')).toHaveText(/^Auto der Familie /);
  expect(errors).toEqual([]);
});

test('toasts inside a dialog leave its last button free', async ({ page, isMobile }) => {
  test.skip(isMobile, 'desktop dialog');
  const errors = await start(page);
  await page.getByRole('button', { name: 'Los geht’s' }).click();
  // a level-up and its badge arrive together, then the player opens the badges
  await page.evaluate(() => {
    const a = (window as any).__kg;
    a.toast('Stufe 2: Kreisel sind freigeschaltet. Baue sie dort, wo sich drei oder mehr Strassen treffen. CHF 150 Zustupf.', 6500);
    a.toast('Abzeichen erhalten: Erste Schritte', 6500);
  });
  await page.locator('#b-menu').click();
  await page.getByRole('button', { name: 'Abzeichen' }).click();
  await expect(page.locator('dialog[open] #toast .toast.show')).toHaveCount(2);
  const covered = async () => {
    await page.evaluate(() => { const d = document.getElementById('dlg')!; d.scrollTop = d.scrollHeight; });
    return page.evaluate(() => {
      const b = document.querySelector('dialog[open] [data-a=back]')!.getBoundingClientRect();
      return [...document.querySelectorAll('#toast .toast.show')].some((t) => { const r = t.getBoundingClientRect(); return r.top < b.bottom && r.bottom > b.top && r.left < b.right && r.right > b.left; });
    });
  };
  expect(await covered()).toBe(false);
  // the room goes away with the toasts
  await expect(page.locator('dialog[open] #toast .toast')).toHaveCount(0, { timeout: 9000 });
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.querySelector('dialog .dlg')!).paddingBottom)).toBe('30px');
  // a dialog that only just reaches the toasts grows a little, and shrinks back without trouble
  await page.setViewportSize({ width: 1024, height: 700 });
  await page.locator('dialog[open] [data-a=back]').click();
  await page.locator('dialog[open] [data-a=stats]').click();
  await page.evaluate(() => { const a = (window as any).__kg; a.toast('Eine Nachricht, die ein bisschen länger ist als sonst.', 1500); a.toast('Noch eine zweite Nachricht.', 1200, 'now'); });
  await expect(page.locator('dialog[open] #toast .toast')).toHaveCount(2);
  await expect(page.locator('dialog[open] #toast .toast')).toHaveCount(0, { timeout: 4000 });
  await expect(page.locator('#fatal')).toBeHidden();
  await expect(page.locator('dialog[open] [data-a=back]')).toBeVisible();
  expect(errors).toEqual([]);
});

test('the inspector does not hide what it shows on a desktop screen', async ({ page, isMobile }) => {
  test.skip(isMobile, 'desktop side panel');
  // a village whose first house is not at the left edge of the map: a zoomed-in map scrolls its
  // left edge only a little past the open goals panel, so a house there never gets as far right as the inspector
  const errors = await start(page, '#e2e&mode=cozy&seed=4711');
  await page.getByRole('button', { name: 'Los geht’s' }).click();
  await page.evaluate(() => { (window as any).__kg.g.s.tutorial = -1; });
  await expect(page.locator('#tutorial')).toBeHidden();
  await page.waitForTimeout(300);
  await expect.poll(() => page.evaluate(() => (window as any).__kg.cam.gliding())).toBe(false);
  // zoom in, then bring a house to the top right, where the inspector opens
  const house = await page.evaluate(() => {
    const cam = (window as any).__kg.cam, b = (window as any).__kg.g.houses()[0];
    cam.zoomAt(cam.W / 2, cam.H / 2, 3);
    const [x, y] = cam.toScreen(b.x * 32 + 16, b.y * 32 + 16);
    cam.pan(cam.W - 150 - x, 110 - y);
    return b.id;
  });
  const at = () => page.evaluate((id) => {
    const app = (window as any).__kg, b = app.g.s.b[id], cv = document.getElementById('cv')!.getBoundingClientRect();
    const [x, y] = app.cam.toScreen(b.x * 32 + 16, b.y * 32 + 16);
    return [cv.left + x, cv.top + y];
  }, house);
  const [x, y] = await at();
  // the pan was not held back by the edge of the map: the house is where the inspector opens
  expect(x).toBeCloseTo(page.viewportSize()!.width - 150, 0);
  expect(y).toBeCloseTo(110, 0);
  await page.mouse.click(x, y);
  await expect(page.locator('#inspector h2')).toHaveText(/^Familie /);
  const panel = (await page.locator('#inspector').boundingBox())!;
  // it was under the panel; the map glides it out from under it
  expect(x).toBeGreaterThan(panel.x);
  expect(y).toBeLessThan(panel.y + panel.height);
  await expect.poll(async () => (await at())[0], { timeout: 3000 }).toBeLessThan(panel.x - 10);
  expect(errors).toEqual([]);
});

test.describe('end-to-end hash parameters', () => {
  test('start a fresh Dorfjahr, even over a saved village', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await startGame(page, '&mode=year&seed=5&map=lake&size=M&tut=0');
    const state = () => page.evaluate(() => {
      const S = (window as any).__kg.g.s;
      return { mode: S.mode, seed: S.seed, map: S.mapType, size: S.size, tutorial: S.tutorial, money: S.money, time: S.time as number };
    });
    const s = await state();
    expect({ ...s, time: 0 }).toEqual({ mode: 'year', seed: 5, map: 'lake', size: 'M', tutorial: -1, money: 0, time: 0 });
    await expect(page.locator('#tutorial')).toBeHidden();
    await advance(page, 3);
    expect((await state()).time).toBeGreaterThan(s.time + 2.9);
    expect(await page.evaluate(() => localStorage.getItem('kreiselglueck:save:v2'))).toContain('"mode":"year"');
    // the saved Dorfjahr does not come back: a mode in the hash always founds a new village
    await page.goto('/?again#e2e&mode=cozy&seed=7');
    await expect(page.locator('dialog[open] h2')).toBeVisible();
    expect(await page.evaluate(() => [(window as any).__kg.g.s.mode, (window as any).__kg.g.s.seed])).toEqual(['cozy', 7]);
    expect(errors).toEqual([]);
  });

  test('a plain #e2e starts the classic game', async ({ page }) => {
    await startGame(page);
    expect(await page.evaluate(() => (window as any).__kg.g.s.mode)).toBe('cozy');
  });
});
