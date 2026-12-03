// Build helpers for a known public address (SITE_URL). Pure functions, so the unit tests
// can use them too; vite.config.ts does the file reading and writing.

/** The game's public address from SITE_URL, always ending in '/', or null when not set. */
export function siteBase(site: string | undefined): URL | null {
  if (!site) return null;
  const base = new URL(site.endsWith('/') ? site : `${site}/`);
  if (!/^https?:$/.test(base.protocol)) throw new Error(`SITE_URL must be an http(s) URL: ${site}`);
  base.search = '';
  base.hash = '';
  return base;
}

/**
 * Gives the manifest a fixed app id: the game's path, e.g. "/Verkehrsplanung/". Browsers
 * resolve the id against the origin, not the manifest's folder, so it has to be the full
 * path. It is the same id browsers derive from start_url "./" when there is none, so
 * installed apps stay the same app, also if start_url changes one day.
 */
export function withAppId(manifest: string, base: URL): string {
  const m = JSON.parse(manifest) as Record<string, unknown>;
  delete m.id;
  return `${JSON.stringify({ id: base.pathname, ...m }, null, 2)}\n`;
}
