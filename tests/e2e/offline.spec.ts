import { expect, test } from '@playwright/test';

test('works offline after the first visit', async ({ page, context, browserName }) => {
  test.skip(browserName !== 'chromium', 'service worker check in Chromium only');
  await page.goto('/');
  await expect(page.locator('dialog[open]')).toHaveCount(1);
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.reload();
  await expect(page.locator('dialog[open]')).toHaveCount(1);
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('h1')).toHaveText('Kreiselglück');
  await expect(page.locator('dialog[open]')).toHaveCount(1);
  await context.setOffline(false);
});
