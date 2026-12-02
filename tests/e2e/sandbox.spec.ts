import { existsSync, readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

/**
 * Checks the single-file build (dist-single/, made by `npm run build:single`): it must run
 * the way an embedding host uses it, inside an iframe sandboxed to scripts only (opaque
 * origin, no storage), under a strict Content-Security-Policy, with the host's hot-reload
 * API driving start-up and snapshots. It also opens straight from disk or a plain web
 * server, and in all cases loads nothing but itself.
 */
const FILE = new URL('../../dist-single/kreiselglueck.html', import.meta.url).pathname;
const CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:";
const HOT = `<script>window.claude={hot:{snapshot:function(f){window.__snap=f},ready:function(cb){setTimeout(function(){cb({})},30)},data:null}};`
  + `document.addEventListener('securitypolicyviolation',function(e){console.error('CSP violation: '+e.violatedDirective+' '+e.blockedURI)});</script>`;

function single(): string {
  expect(existsSync(FILE), 'dist-single is missing: run `npm run build:single` first').toBe(true);
  return readFileSync(FILE, 'utf8');
}

/** Collects page errors, console errors (CSP violations, failed loads) and every request. */
function watch(page: Page): { errors: string[]; requests: string[] } {
  const errors: string[] = [], requests: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  // A frame sandboxed without allow-focus-without-user-activation reports the focus moves of
  // the native <dialog>; the browser just ignores them. Everything else counts.
  page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('focus-without-user-activation')) errors.push(m.text()); });
  page.on('request', (r) => { if (!r.url().startsWith('data:') && !r.url().startsWith('blob:')) requests.push(r.url()); });
  return { errors, requests };
}

test('runs in a sandboxed, CSP-restricted frame with the host API', async ({ page, isMobile }) => {
  test.skip(isMobile, 'desktop only');
  const html = single().replace('<head>', `<head>${HOT}`);
  await page.route('http://embed.test/**', (route) => {
    const url = route.request().url();
    if (url.endsWith('/game.html')) return route.fulfill({ body: html, contentType: 'text/html', headers: { 'Content-Security-Policy': CSP } });
    if (url.endsWith('/')) return route.fulfill({ body: '<iframe id="f" sandbox="allow-scripts" src="game.html" style="width:1100px;height:720px;border:0"></iframe>', contentType: 'text/html' });
    return route.fulfill({ status: 404, body: '' });
  });
  const { errors, requests } = watch(page);
  await page.goto('http://embed.test/');
  const f = page.frameLocator('#f');
  await expect(f.locator('dialog[open] h2')).toHaveText('Kreiselglück');
  await f.locator('[data-a=go]').click();
  await expect(f.locator('dialog[open]')).toHaveCount(0);
  const frame = page.frames().find((x) => x.url().endsWith('/game.html'))!;
  const snap = await frame.evaluate(() => (window as any).__snap());
  expect(snap.v).toBe(2);
  await page.waitForTimeout(500);
  expect(errors).toEqual([]);
  expect(requests).toEqual(['http://embed.test/', 'http://embed.test/game.html']);
});

test('opens from disk and from a plain web server without loading anything else', async ({ page, isMobile }) => {
  test.skip(isMobile, 'desktop only');
  const html = single();
  const head = html.slice(0, html.indexOf('<script'));
  expect(head).not.toMatch(/<link rel="(?:manifest|apple-touch-icon)"|<meta property="og:(?:image|url)"/);
  expect(head).toMatch(/<link rel="icon" href="data:image\/svg\+xml,/);
  const { errors, requests } = watch(page);

  // double-click in a file manager
  await page.goto(`file://${FILE}`);
  await expect(page.locator('dialog[open] h2')).toHaveText('Kreiselglück');
  expect(requests).toEqual([`file://${FILE}`]);

  // a plain web server (secure context): still no service worker, nothing else fetched
  requests.length = 0;
  await page.route('**/single/kreiselglueck.html', (route) => route.fulfill({ body: html, contentType: 'text/html' }));
  await page.goto('/single/kreiselglueck.html');
  await expect(page.locator('dialog[open] h2')).toHaveText('Kreiselglück');
  await page.waitForTimeout(800);
  expect(await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length)).toBe(0);
  expect(requests).toEqual([new URL('/single/kreiselglueck.html', page.url()).href]);
  expect(errors).toEqual([]);
});
