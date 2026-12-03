import { describe, expect, it } from 'vitest';
import manifest from '../../public/manifest.webmanifest?raw';
import { siteBase, withAppId } from '../../scripts/site-meta';

describe('build with a public address (SITE_URL)', () => {
  it('reads SITE_URL as the game folder', () => {
    expect(siteBase(undefined)).toBeNull();
    expect(siteBase('')).toBeNull();
    expect(siteBase('https://example.github.io/Verkehrsplanung')!.href).toBe('https://example.github.io/Verkehrsplanung/');
    expect(siteBase('https://example.github.io/Verkehrsplanung/?x=1#top')!.href).toBe('https://example.github.io/Verkehrsplanung/');
    expect(() => siteBase('ftp://example.github.io/')).toThrow(/http/);
  });

  it('gives the manifest the app id browsers already use, so installed apps stay the same app', () => {
    // the shipped manifest has no id: browsers then use start_url, resolved against the manifest
    const plain = JSON.parse(manifest) as { id?: string; start_url: string; name: string };
    expect(plain.id).toBeUndefined();
    for (const site of ['https://example.github.io/Verkehrsplanung/', 'https://kreisel.example/']) {
      const base = siteBase(site)!;
      const out = JSON.parse(withAppId(manifest, base)) as typeof plain;
      expect(Object.keys(out)[0]).toBe('id');
      expect({ ...out, id: undefined }).toEqual({ ...plain, id: undefined });
      // the spec resolves the id against the origin of start_url
      const startUrl = new URL(out.start_url, new URL('manifest.webmanifest', base));
      expect(new URL(out.id!, startUrl.origin).href).toBe(startUrl.href);
    }
    // an id that was there before is replaced
    expect(JSON.parse(withAppId('{"id":"./","start_url":"./"}', siteBase('https://a.example/game')!))).toEqual({ id: '/game/', start_url: './' });
  });
});
