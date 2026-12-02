// Builds dist/sw.js from scripts/sw-template.js. Pure functions (no Node APIs), so the
// unit tests can use them too; vite.config.ts does the file reading and writing.

/** Files of a build that the service worker caches at install (paths relative to dist/). */
export function precacheFiles(files: readonly string[]): string[] {
  return files
    .filter((f) => {
      // .woff is only a fallback for browsers without woff2, and those have no service worker
      if (f.startsWith('assets/')) return !/\.(woff|map)$/.test(f);
      // the share picture is not needed to play
      if (f.startsWith('icons/')) return f !== 'icons/og.png';
      return f === 'manifest.webmanifest';
    })
    .sort();
}

/** Short content hash over named files: changes whenever any name or content changes. */
export async function buildId(entries: ReadonlyArray<readonly [string, string | Uint8Array]>): Promise<string> {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  for (const [name, data] of [...entries].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))) {
    parts.push(enc.encode(`${name}\n${typeof data === 'string' ? data.length : data.byteLength}\n`));
    parts.push(typeof data === 'string' ? enc.encode(data) : data);
  }
  const all = new Uint8Array(parts.reduce((n, p) => n + p.byteLength, 0));
  let at = 0;
  for (const p of parts) { all.set(p, at); at += p.byteLength; }
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', all));
  return Array.from(digest.subarray(0, 6), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Fills the build id and the file list into the worker template. */
export function renderServiceWorker(template: string, build: string, files: readonly string[]): string {
  const build0 = "'__KG_BUILD__'", files0 = '/*__KG_FILES__*/ []';
  if (!template.includes(build0) || !template.includes(files0)) throw new Error('sw template: placeholders missing');
  return template.replace(build0, () => JSON.stringify(build)).replace(files0, () => JSON.stringify(files));
}
