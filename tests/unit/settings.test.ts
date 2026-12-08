import { afterEach, describe, expect, it, vi } from 'vitest';
import { applySettings, loadSettings } from '../../src/settings';

afterEach(() => { vi.unstubAllGlobals(); });

describe('night speed setting', () => {
  it('is on by default', () => {
    expect(loadSettings().nightFast).toBe(true);
  });

  it('takes only a boolean, from storage and from a host snapshot', () => {
    const base = loadSettings();
    applySettings(base, { nightFast: 'no' });
    expect(base.nightFast).toBe(true);
    applySettings(base, { nightFast: false });
    expect(base.nightFast).toBe(false);
    vi.stubGlobal('localStorage', { getItem: () => JSON.stringify({ nightFast: false }) });
    expect(loadSettings().nightFast).toBe(false);
    vi.stubGlobal('localStorage', { getItem: () => JSON.stringify({ nightFast: 0 }) });
    expect(loadSettings().nightFast).toBe(true);
    expect(loadSettings({ settings: { nightFast: false } }).nightFast).toBe(false);
  });
});
