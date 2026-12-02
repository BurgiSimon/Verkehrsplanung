// Renders the PWA icons from public/icons/favicon.svg with the bundled Chromium.
import { chromium } from '@playwright/test';
import { readFileSync } from 'node:fs';

const svg = readFileSync(new URL('../public/icons/favicon.svg', import.meta.url), 'utf8');
const data = `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
const out = (f) => new URL(`../public/icons/${f}`, import.meta.url).pathname;

const exe = process.env.PW_CHROMIUM;
const browser = await chromium.launch(exe ? { executablePath: exe } : {});
const page = await browser.newPage();
async function render(file, size, pad, bg) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<body style="margin:0;background:${bg};display:grid;place-items:center;width:${size}px;height:${size}px">
    <img src="${data}" style="width:${size - pad * 2}px;height:${size - pad * 2}px"></body>`);
  await page.screenshot({ path: out(file), omitBackground: bg === 'transparent' });
}
await render('icon-192.png', 192, 0, 'transparent');
await render('icon-512.png', 512, 0, 'transparent');
await render('apple-touch-icon.png', 180, 0, '#d52b1e');
await render('maskable-512.png', 512, 70, '#d52b1e');
await browser.close();
console.log('icons written');
