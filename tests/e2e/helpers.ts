import { expect, type Page } from '@playwright/test';

/** Opens the game with end-to-end parameters (e.g. '&mode=year&seed=5&tut=0') and starts it from the menu. */
export async function startGame(page: Page, params = ''): Promise<void> {
  await page.goto('/#e2e' + params);
  await expect(page.locator('dialog[open] h2')).toBeVisible();
  await page.locator('dialog[open] [data-a=go]').click();
  await expect(page.locator('dialog[open]')).toHaveCount(0);
}

/** Runs the simulation for `seconds` of game time at once, in the same steps as the game loop. */
export async function advance(page: Page, seconds: number): Promise<void> {
  await page.evaluate((n) => {
    const g = (window as any).__kg.g;
    for (let k = 0; k < n; k++) g.tick(1 / 30);
    g.flush();
  }, Math.round(seconds * 30));
}

/** Screen position of a tile centre, via the e2e hook. */
export async function tileXY(page: Page, i: number): Promise<[number, number]> {
  return page.evaluate((i) => {
    const app = (window as any).__kg;
    const cv = document.getElementById('cv')!.getBoundingClientRect();
    const C = app.g.s.cols;
    const [x, y] = app.cam.toScreen((i % C) * 32 + 16, Math.floor(i / C) * 32 + 16);
    return [cv.left + x, cv.top + y] as [number, number];
  }, i);
}
