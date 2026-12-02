// Builds dist-single/kreiselglueck.html: one self-contained file (script, styles, woff2 fonts
// and favicon inlined) for embedding in sandboxed frames or opening from disk. It loads
// nothing from anywhere, and without a manifest link the app registers no service worker.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dist = new URL('../dist/', import.meta.url).pathname;
const out = new URL('../dist-single/', import.meta.url).pathname;
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

let html = readFileSync(join(dist, 'index.html'), 'utf8');
const assets = join(dist, 'assets');

/** Replaces exactly one match of `re`; fails the build when the page changed shape. */
function replaceOne(re, by) {
  const n = html.match(new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g'))?.length ?? 0;
  if (n !== 1) throw new Error(`expected one match of ${re}, found ${n}`);
  html = html.replace(re, by);
}

// favicon as data URI; drop what only makes sense for the hosted app (install, share)
const svg = readFileSync(join(dist, 'icons', 'favicon.svg'), 'utf8').trim();
replaceOne(/<link rel="icon"[^>]*>/, () => `<link rel="icon" href="data:image/svg+xml,${encodeURIComponent(svg)}" type="image/svg+xml">`);
replaceOne(/<link rel="apple-touch-icon"[^>]*>\n?/, '');
replaceOne(/<link rel="manifest"[^>]*>\n?/, '');
html = html.replace(/<link rel="canonical"[^>]*>\n?/g, '');
html = html.replace(/<meta property="og:(?:image|url)(?::[a-z]+)?"[^>]*>\n?/g, '');

replaceOne(/<script type="module" crossorigin src="\.\/assets\/([^"]+)"><\/script>/, (_, f) => {
  const js = readFileSync(join(assets, f), 'utf8').replace(/<\/script/gi, '<\\/script');
  return `<script type="module">${js}</script>`;
});
replaceOne(/<link rel="stylesheet" crossorigin href="\.\/assets\/([^"]+)">/, (_, f) => {
  let css = readFileSync(join(assets, f), 'utf8');
  // keep only the woff2 source of each @font-face and inline it
  css = css.replace(/url\(\.?\/?([^)]+?\.woff2)\)\s*format\("woff2"\)\s*,\s*url\([^)]+?\.woff\)\s*format\("woff"\)/g, (m, file) => {
    const name = file.split('/').pop();
    const b64 = readFileSync(join(assets, name)).toString('base64');
    return `url(data:font/woff2;base64,${b64}) format("woff2")`;
  });
  if (/url\((?!["']?(?:data:|#))/.test(css)) throw new Error('external url() left in CSS');
  return `<style>${css.replace(/<\/style/gi, '<\\/style')}</style>`;
});

// Nothing in the markup may point to another file (the inlined code itself is skipped).
const markup = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '').replace(/<style\b[^>]*>[\s\S]*?<\/style>/g, '');
const external = [...markup.matchAll(/<(?:link|script|img|source|iframe|audio|video|embed|object)\b[^>]*\b(?:href|src|data)="(?!data:)[^"]*"[^>]*>/g)].map((m) => m[0]);
external.push(...[...markup.matchAll(/<meta\b[^>]*\bcontent="(?:\.?\/|https?:)[^"]*"[^>]*>/g)].map((m) => m[0]));
if (external.length) throw new Error(`external reference left in HTML:\n${external.join('\n')}`);

writeFileSync(join(out, 'index.html'), html);
writeFileSync(join(out, 'kreiselglueck.html'), html);
console.log(`dist-single/kreiselglueck.html ${(html.length / 1024).toFixed(0)} KB`);
