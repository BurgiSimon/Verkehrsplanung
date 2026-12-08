import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import { buildId, precacheFiles, renderServiceWorker } from './scripts/sw-precache.ts';
import { siteBase, withAppId } from './scripts/site-meta.ts';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };
// The public address (SITE_URL, set by the Pages deploy), e.g. https://example.github.io/game/
const site = siteBase(process.env.SITE_URL || undefined);

/**
 * Last build steps in dist/: with a known address the manifest gets a fixed app id, then
 * sw.js is written with the list of this build's files and a cache name from their content.
 */
function finishDist(base: URL | null): Plugin {
  let outDir = '';
  return {
    name: 'kreiselglueck:dist',
    apply: 'build',
    configResolved(config) { outDir = resolve(config.root, config.build.outDir); },
    // after writing, so the copied public/ files (manifest, icons) are there too
    async writeBundle() {
      // first, since the manifest is part of the cache name
      const manifest = join(outDir, 'manifest.webmanifest');
      if (base) writeFileSync(manifest, withAppId(readFileSync(manifest, 'utf8'), base));
      const all = (readdirSync(outDir, { recursive: true, withFileTypes: true }))
        .filter((d) => d.isFile())
        .map((d) => relative(outDir, join(d.parentPath, d.name)).split(sep).join('/'));
      const files = precacheFiles(all);
      const template = readFileSync(new URL('./scripts/sw-template.js', import.meta.url), 'utf8');
      const read = (f: string) => readFileSync(join(outDir, f));
      const build = await buildId([['index.html', read('index.html')], ['sw-template.js', template], ...files.map((f) => [f, read(f)] as const)]);
      writeFileSync(join(outDir, 'sw.js'), renderServiceWorker(template, build, files));
    },
  };
}

/** With a known public address, share links get absolute URLs. */
function siteMeta(base: URL | null): Plugin {
  return {
    name: 'kreiselglueck:site-meta',
    transformIndexHtml(html) {
      if (!base) return html;
      const og = '<meta property="og:image" content="./icons/og.png">';
      if (!html.includes(og)) throw new Error('index.html: og:image tag not found');
      const abs = (p: string) => new URL(p, base).href;
      return html.replace(og, [
        `<link rel="canonical" href="${abs('./')}">`,
        `<meta property="og:url" content="${abs('./')}">`,
        `<meta property="og:image" content="${abs('icons/og.png')}">`,
      ].join('\n'));
    },
  };
}

export default defineConfig({
  base: './',
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  plugins: [siteMeta(site), finishDist(site)],
  build: {
    target: 'es2022',
    assetsInlineLimit: 0,
    sourcemap: false,
    chunkSizeWarningLimit: 600,
  },
  test: {
    include: ['tests/unit/**/*.test.ts'],
    environment: 'node',
    // CI runners play the simulation about twice as slowly as a laptop: a test that needs 3 s here
    // must not time out there. The slowest tests still set their own, longer limits.
    testTimeout: 20_000,
  },
});
