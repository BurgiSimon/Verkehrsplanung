import { defineConfig } from '@playwright/test';

// Tests run against the production build: `npm run e2e` builds dist/ and dist-single/ first.
const NEEDS_BUILD = "if(!require('fs').existsSync('dist/index.html')){console.error('dist/ is missing: run npm run build:single first (npm run e2e does this)');process.exit(1)}";

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  forbidOnly: !!process.env.CI,
  use: {
    baseURL: 'http://localhost:4173',
    trace: 'off',
    // the full Chromium in headless mode: the stripped-down headless shell (Playwright's default)
    // has no web app manifest support, so it cannot report the installed app's identity
    channel: process.env.PW_CHROMIUM ? undefined : 'chromium',
    launchOptions: process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {},
  },
  webServer: {
    command: `node -e "${NEEDS_BUILD}" && npm run preview`,
    url: 'http://localhost:4173',
    reuseExistingServer: true,
    timeout: 60_000,
  },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1280, height: 800 } } },
    { name: 'phone', use: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } },
  ],
});
