import { readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join } from 'node:path';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';

/**
 * Service worker checks against a small static server owned by each test: it serves dist/
 * under /kreiselglueck/ like GitHub Pages, with real 404s and `Cache-Control: no-cache`,
 * and can fake the next deployment. Needs `npm run build`.
 */
const DIST = new URL('../../dist/', import.meta.url).pathname;
const BASE = '/kreiselglueck/';
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.woff': 'font/woff',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json',
};

interface Host {
  url: string;
  files: Map<string, string | Buffer>;
  /** When set, every request is redirected (301) to the same path on this origin, like a site that moved. */
  movedTo?: string;
  close: () => Promise<void>;
}

async function host(): Promise<Host> {
  const files = new Map<string, string | Buffer>(); // overrides, by path below BASE
  // server.close() waits until every connection has ended but ends only idle keep-alive ones itself.
  // Chromium can keep a connection it opened but never sent a request on (opened for a reload that the
  // service worker answers offline, or a spare from a burst of requests) for about a minute, longer
  // than the test timeout. A test is done with its server when it closes it, so end them all.
  const me: Host = {
    url: '', files,
    close: () => new Promise((ok) => { server.close(() => ok()); server.closeAllConnections(); }),
  };
  const server = createServer((req, res) => {
    if (me.movedTo) {
      res.writeHead(301, { Location: new URL(req.url ?? '/', me.movedTo).href, 'Cache-Control': 'no-cache' });
      res.end();
      return;
    }
    const path = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
    let rel = path.startsWith(BASE) ? path.slice(BASE.length) : null;
    if (rel === '') rel = 'index.html';
    let body: string | Buffer | undefined = rel === null || rel.includes('..') ? undefined : files.get(rel);
    if (rel !== null && body === undefined && !rel.includes('..')) {
      try { if (statSync(join(DIST, rel)).isFile()) body = readFileSync(join(DIST, rel)); } catch { /* not found */ }
    }
    if (body === undefined) {
      res.writeHead(404, { 'Content-Type': 'text/html', 'Cache-Control': 'no-cache' });
      res.end('<!doctype html><title>404</title><h1>404 File not found</h1>');
      return;
    }
    res.writeHead(200, { 'Content-Type': TYPES[extname(rel!)] ?? 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(body);
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const { port } = server.address() as AddressInfo;
  me.url = `http://localhost:${port}${BASE}`;
  return me;
}

/** First visit: waits until the service worker controls the page (its cache is complete then). */
async function firstVisit(page: Page, url: string): Promise<void> {
  await page.goto(url);
  await expect(page.locator('dialog[open]')).toHaveCount(1);
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 20_000 });
}

/** Goes offline with an empty HTTP cache, so only the service worker can serve the game. */
async function goOffline(page: Page, context: BrowserContext): Promise<void> {
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.clearBrowserCache');
  await cdp.detach();
  await context.setOffline(true);
}

async function expectGameStarts(page: Page): Promise<void> {
  await expect(page.locator('h1')).toHaveText('Kreiselglück');
  await expect(page.locator('dialog[open] h2')).toHaveText('Kreiselglück');
  // styles and fonts came from the cache too
  expect(await page.evaluate(async () => {
    await document.fonts.ready;
    return [getComputedStyle(document.body).backgroundColor !== 'rgba(0, 0, 0, 0)', document.fonts.check('700 20px Fredoka')];
  })).toEqual([true, true]);
  await page.locator('dialog[open] [data-a=go]').click();
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  // a first visit starts a Dorfjahr; its start street is linked, so the first hearts may come at once
  await expect(page.locator('#c-year')).toBeVisible();
  await expect(page.locator('#t-hearts')).toHaveText(/^\d+$/);
}

const cacheNames = (page: Page) => page.evaluate(() => caches.keys());

let site: Host;
test.use({ locale: 'de-CH' });
test.beforeEach(async ({ browserName }) => {
  test.skip(browserName !== 'chromium', 'service worker checks in Chromium only');
  site = await host();
});
test.afterEach(async ({ context }) => {
  await context.setOffline(false);
  await site?.close();
});

test('no offline note appears behind the error screen', async ({ page }) => {
  await firstVisit(page, site.url);
  // the note waits for a free moment (no dialog, no other toast); an error screen is not one
  await page.evaluate(() => { setTimeout(() => { throw new Error('Testfehler'); }); });
  await expect(page.locator('#fatal')).toBeVisible();
  await page.waitForTimeout(4000);
  await expect(page.locator('#toast .toast')).toHaveCount(0);
});

test('works offline right after the first visit and says so', async ({ page, context }) => {
  await firstVisit(page, site.url);
  await page.getByRole('button', { name: 'Los geht’s' }).click();
  await expect(page.locator('#toast')).toHaveText('Kreiselglück funktioniert jetzt auch offline.', { timeout: 10_000 });

  await goOffline(page, context);
  const failed: string[] = [];
  page.on('requestfailed', (r) => failed.push(r.url()));
  await page.reload();
  await expectGameStarts(page);
  expect(failed).toEqual([]);
});

test('other pages never replace the cached game', async ({ page, context, isMobile }) => {
  test.skip(isMobile, 'service worker logic, desktop is enough');
  await firstVisit(page, site.url);
  // an old link that ends on a 404 page, and a picture opened in the tab
  await page.goto(`${site.url}old-link`);
  await expect(page.locator('h1')).toHaveText('404 File not found');
  const png = await page.goto(`${site.url}icons/og.png`);
  expect(png?.headers()['content-type']).toBe('image/png');

  await goOffline(page, context);
  await page.goto(site.url);
  await expectGameStarts(page);
});

test('the installed app keeps the identity of earlier versions', async ({ page, context, isMobile }) => {
  test.skip(isMobile, 'manifest check, desktop is enough');
  await firstVisit(page, site.url);
  // without a manifest id the browser uses start_url, the game's folder (as in 1.0)
  const cdp = await context.newCDPSession(page);
  const { appId } = await cdp.send('Page.getAppId');
  expect(appId).toBe(new URL('./', page.url()).href);
});

test('a moved site takes players along', async ({ page, isMobile }) => {
  test.skip(isMobile, 'service worker logic, desktop is enough');
  const next = await host();
  try {
    await firstVisit(page, site.url);
    // e.g. a custom domain for the Pages site: every old address answers with a redirect
    site.movedTo = next.url;
    await page.goto(`${site.url}?from=homescreen`);
    await expect(page).toHaveURL(`${next.url}?from=homescreen`);
    await expect(page.locator('dialog[open] h2')).toHaveText('Kreiselglück');
  } finally {
    await next.close();
  }
});

test('a new deployment takes over and clears old caches', async ({ page, context, isMobile }) => {
  test.skip(isMobile, 'service worker logic, desktop is enough');
  test.setTimeout(120_000);
  // the menu stays open (game paused): a busy page can delay the browser's update check a lot
  await firstVisit(page, site.url);
  const [before] = await cacheNames(page);
  expect(before).toMatch(/^kreiselglueck \/kreiselglueck\/ [0-9a-f]{12}$/);
  // a cache of the first worker version, and one of another app on the same origin
  await page.evaluate(async () => {
    await (await caches.open('kreiselglueck-v1')).put('./old.txt', new Response('old'));
    await (await caches.open('other-app')).put('./keep.txt', new Response('keep'));
  });

  // Fake the next deployment: the script got a new name and the worker a new build id.
  // This tab still runs the old script.
  const sw = readFileSync(join(DIST, 'sw.js'), 'utf8');
  const script = /assets\/index-[\w-]+\.js/.exec(sw)![0];
  const next = 'assets/index-nextbuild.js';
  site.files.set(next, readFileSync(join(DIST, script)));
  site.files.set('index.html', readFileSync(join(DIST, 'index.html'), 'utf8').replace(script, next));
  site.files.set('sw.js', sw.replace(/const BUILD = "[^"]+"/, 'const BUILD = "nextbuild000"').replace(script, next));
  // Ask for the update check. registration.update() can take a minute under automation;
  // register() with a changed option checks right away.
  await page.evaluate(() => { void navigator.serviceWorker.register('./sw.js', { updateViaCache: 'imports' }); });
  await expect.poll(async () => (await cacheNames(page)).sort(), { timeout: 30_000 })
    .toEqual(['kreiselglueck /kreiselglueck/ nextbuild000', 'other-app']);

  // the player is told once the menu is closed (after the "works offline" note)
  await page.getByRole('button', { name: 'Los geht’s' }).click();
  await expect(page.locator('#toast')).toHaveText(/^Eine neue Version von Kreiselglück ist bereit/, { timeout: 15_000 });

  // the next start runs the new version, also offline
  await goOffline(page, context);
  await page.reload();
  await expectGameStarts(page);
  expect(await page.evaluate(() => [...document.scripts].map((s) => s.src).join())).toContain(next);
});
