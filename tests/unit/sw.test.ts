import { beforeEach, describe, expect, it } from 'vitest';
import template from '../../scripts/sw-template.js?raw';
import { buildId, precacheFiles, renderServiceWorker } from '../../scripts/sw-precache';

// Runs the generated service worker against a fake site, cache storage and network.
const SCOPE = 'https://example.test/kreiselglueck/';
const FILES = ['assets/index-abc.js', 'assets/index-def.css', 'manifest.webmanifest'];
const PAGE = '<!doctype html><script type="module" crossorigin src="./assets/index-abc.js"></script><link rel="stylesheet" crossorigin href="./assets/index-def.css"><h1>Kreiselglück</h1>';

type Store = Map<string, Response>;
type Listener = (e: unknown) => void;
const urlOf = (r: string | { url: string }) => (typeof r === 'string' ? r : r.url);
const html = (body: string, status = 200) => new Response(body, { status, headers: { 'content-type': 'text/html' } });

let site: Map<string, () => Response>;
let offline: boolean;
let fetched: string[];
let stores: Map<string, Store>;

async function fakeFetch(req: string | { url: string }): Promise<Response> {
  const url = urlOf(req);
  fetched.push(url);
  if (offline) throw new TypeError('Failed to fetch');
  // a static server ignores the query
  return site.get(url.replace(/[?#].*$/, ''))?.() ?? html('<h1>404 File not found</h1>', 404);
}

const fakeCaches = {
  async open(name: string) {
    const store: Store = stores.get(name) ?? new Map();
    stores.set(name, store);
    return {
      async addAll(reqs: { url: string }[]) {
        const got = await Promise.all(reqs.map(async (r) => {
          const res = await fakeFetch(r);
          if (!res.ok) throw new TypeError(`addAll: ${res.status}`);
          return [r.url, res] as const;
        }));
        for (const [u, res] of got) store.set(u, res);
      },
      async match(req: string | { url: string }) { return store.get(urlOf(req))?.clone(); },
      async put(req: string | { url: string }, res: Response) { store.set(urlOf(req), res); },
    };
  },
  async keys() { return [...stores.keys()]; },
  async delete(name: string) { return stores.delete(name); },
  async match(req: string | { url: string }, opts?: { cacheName?: string }) {
    for (const name of opts?.cacheName ? [opts.cacheName] : stores.keys()) {
      const hit = stores.get(name)?.get(urlOf(req));
      if (hit) return hit.clone();
    }
    return undefined;
  },
};

function startWorker(build = 'b1', files = FILES) {
  const on: Record<string, Listener> = {};
  const calls = { skipWaiting: 0, claim: 0 };
  const self = {
    location: { href: `${SCOPE}sw.js` },
    registration: { scope: SCOPE },
    addEventListener: (type: string, fn: Listener) => { on[type] = fn; },
    skipWaiting: async () => { calls.skipWaiting++; },
    clients: { claim: async () => { calls.claim++; } },
  };
  new Function('self', 'caches', 'fetch', renderServiceWorker(template, build, files))(self, fakeCaches, fakeFetch);
  const lifecycle = async (type: 'install' | 'activate') => {
    const waits: Promise<unknown>[] = [];
    on[type]({ waitUntil: (p: Promise<unknown>) => waits.push(p) });
    await Promise.all(waits);
  };
  /** Resolves to the worker's answer, or null when it leaves the request to the browser. */
  const request = async (path: string, mode = 'no-cors'): Promise<Response | null> => {
    let answer: Promise<Response> | null = null;
    on.fetch({ request: { url: new URL(path, SCOPE).href, method: 'GET', mode }, respondWith: (p: Promise<Response>) => { answer = p; }, waitUntil: () => undefined });
    return answer ? await answer : null;
  };
  return { calls, lifecycle, request, cache: `kreiselglueck /kreiselglueck/ ${build}` };
}

beforeEach(() => {
  site = new Map([
    [SCOPE, () => html(PAGE)],
    [`${SCOPE}index.html`, () => html(PAGE)],
    [`${SCOPE}assets/index-abc.js`, () => new Response('js')],
    [`${SCOPE}assets/index-def.css`, () => new Response('css')],
    [`${SCOPE}manifest.webmanifest`, () => new Response('{"name":"Kreiselglück"}')],
    [`${SCOPE}icons/og.png`, () => new Response('png', { headers: { 'content-type': 'image/png' } })],
  ]);
  offline = false;
  fetched = [];
  stores = new Map();
});

describe('service worker build', () => {
  it('precaches the game files but not fallbacks or the share picture', () => {
    const dist = ['index.html', 'sw.js', 'manifest.webmanifest', 'assets/index-a.js', 'assets/index-b.css', 'assets/f-700.woff2',
      'assets/f-700.woff', 'assets/index-a.js.map', 'assets/tile.png', 'icons/og.png', 'icons/icon-192.png', 'icons/favicon.svg', 'robots.txt'];
    expect(precacheFiles(dist)).toEqual(['assets/f-700.woff2', 'assets/index-a.js', 'assets/index-b.css', 'assets/tile.png',
      'icons/favicon.svg', 'icons/icon-192.png', 'manifest.webmanifest']);
  });

  it('derives the build id from names and contents', async () => {
    const a = await buildId([['index.html', 'x'], ['assets/a.js', new Uint8Array([1, 2])]]);
    expect(a).toMatch(/^[0-9a-f]{12}$/);
    expect(await buildId([['assets/a.js', new Uint8Array([1, 2])], ['index.html', 'x']])).toBe(a);
    expect(await buildId([['index.html', 'x'], ['assets/a.js', new Uint8Array([1, 3])]])).not.toBe(a);
    expect(await buildId([['index.html', 'x'], ['assets/b.js', new Uint8Array([1, 2])]])).not.toBe(a);
  });

  it('fills in the template and refuses a template without placeholders', () => {
    const sw = renderServiceWorker(template, 'abc123', FILES);
    expect(sw).toContain('const BUILD = "abc123";');
    expect(sw).toContain(`const FILES = ${JSON.stringify(FILES)};`);
    expect(() => renderServiceWorker('self.x = 1;', 'abc123', FILES)).toThrow(/placeholders/);
  });
});

describe('service worker', () => {
  it('caches the whole game at install, then takes over', async () => {
    const w = startWorker();
    await w.lifecycle('install');
    expect([...stores.get(w.cache)!.keys()].sort()).toEqual([SCOPE, ...FILES.map((f) => SCOPE + f)].sort());
    expect(w.calls.skipWaiting).toBe(1);
    await w.lifecycle('activate');
    expect(w.calls.claim).toBe(1);
  });

  it('fails the install when a file is missing or the page belongs to another build', async () => {
    site.delete(`${SCOPE}assets/index-def.css`);
    await expect(startWorker().lifecycle('install')).rejects.toThrow();
    site.set(`${SCOPE}assets/index-def.css`, () => new Response('css'));
    site.set(SCOPE, () => html(PAGE.replace('index-abc.js', 'index-old.js')));
    await expect(startWorker('b2').lifecycle('install')).rejects.toThrow(/does not match/);
  });

  it('removes older builds of this game only', async () => {
    for (const name of ['kreiselglueck /kreiselglueck/ b0', 'kreiselglueck-v1', 'kreiselglueck /other-copy/ b0', 'someone-else']) stores.set(name, new Map());
    const w = startWorker();
    await w.lifecycle('install');
    await w.lifecycle('activate');
    expect([...stores.keys()].sort()).toEqual(['kreiselglueck /kreiselglueck/ b1', 'kreiselglueck /other-copy/ b0', 'someone-else']);
  });

  it('loads the game page from the network first and from the cache when that fails', async () => {
    const w = startWorker();
    await w.lifecycle('install');
    site.set(SCOPE, () => html('<h1>new version</h1>'));
    site.set(`${SCOPE}index.html`, () => html('<h1>new version</h1>'));
    expect(await (await w.request('./', 'navigate'))!.text()).toBe('<h1>new version</h1>');
    expect(await (await w.request('./index.html?from=homescreen', 'navigate'))!.text()).toBe('<h1>new version</h1>');
    site.set(SCOPE, () => html('<h1>502 Bad Gateway</h1>', 502));
    expect(await (await w.request('./', 'navigate'))!.text()).toBe(PAGE);
    offline = true;
    expect(await (await w.request('./', 'navigate'))!.text()).toBe(PAGE);
    expect(await (await w.request('./index.html?from=homescreen', 'navigate'))!.text()).toBe(PAGE);
    // the cached page is still the one of this build
    expect(await stores.get(w.cache)!.get(SCOPE)!.clone().text()).toBe(PAGE);
  });

  it('passes redirects and missing pages through, so a moved site takes players along', async () => {
    const w = startWorker();
    await w.lifecycle('install');
    site.set(SCOPE, () => Response.redirect('https://new.example/kreiselglueck/', 301));
    const moved = (await w.request('./', 'navigate'))!;
    expect([moved.status, moved.headers.get('location')]).toEqual([301, 'https://new.example/kreiselglueck/']);
    // what a browser hands the worker for a redirected page load
    const opaque = { type: 'opaqueredirect', status: 0, ok: false } as Response;
    site.set(SCOPE, () => opaque);
    expect(await w.request('./', 'navigate')).toBe(opaque);
    site.set(SCOPE, () => html('<h1>404 File not found</h1>', 404));
    expect((await w.request('./', 'navigate'))!.status).toBe(404);
    // the cached game is untouched
    expect(await stores.get(w.cache)!.get(SCOPE)!.clone().text()).toBe(PAGE);
  });

  it('leaves other pages alone and never caches them', async () => {
    const w = startWorker();
    await w.lifecycle('install');
    expect(await w.request('./old-link', 'navigate')).toBeNull();
    expect(await w.request('./icons/og.png', 'navigate')).toBeNull();
    expect(await w.request('./icons/og.png')).toBeNull();
    expect(stores.get(w.cache)!.size).toBe(FILES.length + 1);
  });

  it('serves the cached files without the network', async () => {
    const w = startWorker();
    await w.lifecycle('install');
    fetched = [];
    offline = true;
    expect(await (await w.request('./assets/index-abc.js'))!.text()).toBe('js');
    expect(await (await w.request('./manifest.webmanifest?v=2'))!.text()).toBe('{"name":"Kreiselglück"}');
    expect(fetched).toEqual([]);
  });
});
