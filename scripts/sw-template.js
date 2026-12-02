/* Kreiselglück service worker. The build (vite.config.ts) fills in BUILD and FILES and
   writes the result to dist/sw.js, so every deployment gets its own cache. */
const BUILD = '__KG_BUILD__';
const FILES = /*__KG_FILES__*/ [];

const SHELL = new URL('./', self.location.href).href; // the game page itself
const SCOPE_PATH = new URL(SHELL).pathname;
const PREFIX = `kreiselglueck ${SCOPE_PATH} `;
const CACHE = PREFIX + BUILD;
const LEGACY = 'kreiselglueck-v1'; // cache of the first, unversioned worker
const PRECACHED = new Set([SHELL, ...FILES.map((f) => new URL(f, SHELL).href)]);

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // Hashed files never change, so the HTTP cache may serve them; the rest is revalidated.
    // Any failed download fails the install, so a half-cached game never takes over.
    await cache.addAll([SHELL, ...FILES].map((f) =>
      new Request(new URL(f, SHELL).href, { cache: f.startsWith('assets/') ? 'default' : 'no-cache' })));
    // The page must belong to this build (a stale CDN copy would not start offline).
    const page = await (await cache.match(SHELL)).text();
    for (const [, file] of page.matchAll(/(?:src|href)="\.\/(assets\/[^"]+)"/g)) {
      if (!FILES.includes(file)) throw new Error(`page does not match build ${BUILD}: ${file}`);
    }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    // Drop older builds of this game. Other caches on the same origin stay untouched.
    for (const key of await caches.keys()) {
      if (key !== CACHE && (key.startsWith(PREFIX) || key === LEGACY)) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  url.search = '';
  url.hash = '';
  if (req.mode === 'navigate') {
    // Only the game page is the app shell. Other pages (old links, images opened in a
    // tab, error pages) go to the network untouched and are never cached.
    if (url.href === SHELL || url.href === SHELL + 'index.html') e.respondWith(page(req));
    return;
  }
  if (PRECACHED.has(url.href)) {
    e.respondWith(caches.match(url.href, { cacheName: CACHE }).then((hit) => hit || fetch(req)));
  }
});

// Network first, so an online start gets the newest version. The server's answer wins,
// also a redirect (the site moved) or a 404 (the game is gone); the cached game is only
// used when offline or on a server error. The cached page is only replaced by installing
// a new build, so it always matches the cached scripts.
async function page(req) {
  let res;
  try {
    res = await fetch(req);
    // a redirect arrives as type 'opaqueredirect' with status 0; the browser follows it
    if (res.type === 'opaqueredirect' || res.status < 500) return res;
  } catch {
    // offline
  }
  return (await caches.match(SHELL, { cacheName: CACHE })) || res || Response.error();
}
