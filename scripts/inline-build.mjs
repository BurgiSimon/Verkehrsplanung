// Builds dist-single/kreiselglueck.html: one self-contained file (script, styles and
// woff2 fonts inlined) for embedding in sandboxed frames or opening from disk.
import { mkdirSync, readFileSync, readdirSync, writeFileSync, copyFileSync } from 'node:fs';
import { join } from 'node:path';

const dist = new URL('../dist/', import.meta.url).pathname;
const out = new URL('../dist-single/', import.meta.url).pathname;
mkdirSync(join(out, 'icons'), { recursive: true });

let html = readFileSync(join(dist, 'index.html'), 'utf8');
const assets = join(dist, 'assets');

html = html.replace(/<script type="module" crossorigin src="\.\/assets\/([^"]+)"><\/script>/, (_, f) => {
  const js = readFileSync(join(assets, f), 'utf8').replace(/<\/script/gi, '<\\/script');
  return `<script type="module">${js}</script>`;
});
html = html.replace(/<link rel="stylesheet" crossorigin href="\.\/assets\/([^"]+)">/, (_, f) => {
  let css = readFileSync(join(assets, f), 'utf8');
  // keep only the woff2 source of each @font-face and inline it
  css = css.replace(/url\(\.?\/?([^)]+?\.woff2)\)\s*format\("woff2"\)\s*,\s*url\([^)]+?\.woff\)\s*format\("woff"\)/g, (m, file) => {
    const name = file.split('/').pop();
    const b64 = readFileSync(join(assets, name)).toString('base64');
    return `url(data:font/woff2;base64,${b64}) format("woff2")`;
  });
  if (/\.woff/.test(css.replace(/data:font\/woff2;base64,[^)]+/g, ''))) throw new Error('font url left in CSS');
  return `<style>${css}</style>`;
});
if (/src="\.\/assets|href="\.\/assets/.test(html)) throw new Error('asset reference left in HTML');
writeFileSync(join(out, 'index.html'), html);
writeFileSync(join(out, 'kreiselglueck.html'), html);
for (const f of readdirSync(join(dist, 'icons'))) copyFileSync(join(dist, 'icons', f), join(out, 'icons', f));
copyFileSync(join(dist, 'manifest.webmanifest'), join(out, 'manifest.webmanifest'));
console.log(`dist-single/index.html ${(html.length / 1024).toFixed(0)} KB`);
