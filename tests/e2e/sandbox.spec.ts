import { readFileSync, existsSync } from 'node:fs';
import { expect, test } from '@playwright/test';

/**
 * Runs the single-file build the way an embedding host does: inside an iframe sandboxed to
 * scripts only (opaque origin, no storage), under a strict Content-Security-Policy, with the
 * host's hot-reload API driving start-up and snapshots. Needs `node scripts/inline-build.mjs`.
 */
const FILE = new URL('../../dist-single/index.html', import.meta.url).pathname;
const CSP = "default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; font-src data:; img-src 'self' data: blob:; connect-src 'self'";
const HOT = `<script>window.claude={hot:{snapshot:function(f){window.__snap=f},ready:function(cb){setTimeout(function(){cb({})},30)},data:null}};</script>`;

test('runs in a sandboxed, CSP-restricted frame with the host API', async ({ page, isMobile }) => {
  test.skip(isMobile || !existsSync(FILE), 'desktop only, needs dist-single');
  const html = readFileSync(FILE, 'utf8').replace('<head>', `<head>${HOT}`);
  await page.route('http://embed.test/**', (route) => {
    const url = route.request().url();
    if (url.endsWith('/game.html')) return route.fulfill({ body: html, contentType: 'text/html', headers: { 'Content-Security-Policy': CSP } });
    if (url.endsWith('/')) return route.fulfill({ body: '<iframe id="f" sandbox="allow-scripts" src="game.html" style="width:1100px;height:720px;border:0"></iframe>', contentType: 'text/html' });
    return route.fulfill({ status: 404, body: '' });
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('focus-without-user-activation') && !m.text().includes('404')) errors.push(m.text()); });
  await page.goto('http://embed.test/');
  const f = page.frameLocator('#f');
  await expect(f.locator('dialog[open] h2')).toHaveText('Kreiselglück');
  await f.locator('[data-a=go]').click();
  await expect(f.locator('dialog[open]')).toHaveCount(0);
  const frame = page.frames().find((x) => x.url().endsWith('/game.html'))!;
  const snap = await frame.evaluate(() => (window as any).__snap());
  expect(snap.v).toBe(2);
  expect(errors).toEqual([]);
});
