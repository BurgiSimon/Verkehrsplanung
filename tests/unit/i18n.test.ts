import { afterEach, describe, expect, it, vi } from 'vitest';
import { ACHIEVEMENTS } from '../../src/core/achievements';
import { INV_KEYS, LAST_DEF_LEVEL, SERVICE_TYPES, UNLOCK, VOTE_POOL, type Tool } from '../../src/core/constants';
import { WORK_NAMES } from '../../src/core/buildings';
import { MISSIONS } from '../../src/core/missions';
import { KEYS_DE, KEYS_EN, cap, detectLang, list, num, pct, setLang, t, tt } from '../../src/ui/i18n';

const TOOLS: Tool[] = ['road', 'main', 'kreisel', 'ampel', 'tree', 'erase', 'park', 'stop', 'line', 'rail', 'station'];
const HELP = ['year', 'goal', 'build', 'junctions', 'driveways', 'goods', 'people', 'transit', 'rail', 'challenges', 'mood', 'camera', 'keys'];
const GOALS = ['trips', 'kreisel', 'bridges', 'commutes', 'mood', 'busRides', 'trainRides', 'stations', 'visitors', 'pop', 'share', 'level', 'under'];
const QUESTS = ['transit', 'walk', 'avg', 'park', 'connect', 'trips', 'visitors', 'noGhost'];
const EVENTS = ['roadwork', 'snow', 'festival'];
const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, k) => String(a + k));

/** Keys built at runtime from a prefix: the part after the prefix must be one of these. */
const DYNAMIC: Record<string, string[]> = {
  'season.': range(0, 3),
  'tool.': [...TOOLS, 'undo'],
  'toast.locked.': TOOLS.filter((k) => UNLOCK[k] > 1),
  'svc.': [...SERVICE_TYPES, 'gate', 'away', 'work'],
  'to.': [...SERVICE_TYPES, 'work', 'gate'],
  'at.': [...SERVICE_TYPES, 'work', 'gate'],
  'the.': SERVICE_TYPES,
  'next.': [...range(2, LAST_DEF_LEVEL), 'n'],
  'next.sb.': range(2, LAST_DEF_LEVEL),
  'toast.level.': [...range(2, LAST_DEF_LEVEL), 'n'],
  'hint.': range(1, 7),
  'grp.': ['roads', 'green', 'transit'],
  'mode.': ['car', 'walk', 'bus', 'train', 'year', 'cozy', 'sandbox'],
  'mission.': MISSIONS.map((m) => m.id),
  'goal.': GOALS,
  'quest.': QUESTS,
  'event.': EVENTS,
  'toast.event.': EVENTS.flatMap((k) => [k + '.on', k + '.off']),
  'work.': WORK_NAMES.map((k) => k.slice(5)),
  'tut.': range(0, 5),
  'map.': ['river', 'lake', 'alps'],
  'size.': ['S', 'M', 'L'],
  'ach.': ACHIEVEMENTS.map((a) => a.id),
  'help.': HELP,
  'toast.werkhof.': [...INV_KEYS],
  'inv.': [...INV_KEYS],
  'q.': range(0, 5),
  'vote.d.': VOTE_POOL.map((p) => p.item),
  'tuty.': range(0, 2),
};

/** All source files as text (Vite inlines them). */
const SOURCES = import.meta.glob<string>('../../src/**/*.ts', { query: '?raw', import: 'default', eager: true });

function sourceLiterals(): Set<string> {
  const out = new Set<string>();
  for (const [p, text] of Object.entries(SOURCES)) {
    // in i18n.ts only the code after the dictionaries counts
    const src = p.endsWith('i18n.ts') ? text.slice(text.indexOf('const DICTS')) : text;
    for (const m of src.matchAll(/(['"`])([A-Za-z0-9_.]+)\1/g)) out.add(m[2]);
  }
  return out;
}

const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

afterEach(() => { setLang('de'); vi.unstubAllGlobals(); });

describe('dictionaries', () => {
  it('German and English have the same keys', () => {
    expect([...KEYS_EN].sort()).toEqual([...KEYS_DE].sort());
  });

  it('both languages use the same placeholders', () => {
    for (const k of KEYS_DE) {
      setLang('de');
      const de = placeholders(t(k));
      setLang('en');
      expect(placeholders(t(k)), k).toEqual(de);
    }
  });

  it('every key is used somewhere', () => {
    const lit = sourceLiterals();
    const unused = KEYS_DE.filter((key) => {
      const base = key.replace(/\.(one|other)$/, '');
      if (lit.has(base)) return false;
      return !Object.entries(DYNAMIC).some(([p, ok]) => base.startsWith(p) && ok.includes(base.slice(p.length).replace(/\.(d|s|tip)$/, '')));
    });
    expect(unused).toEqual([]);
  });

  it('has every key the code asks for', () => {
    const has = new Set(KEYS_DE.map((k) => k.replace(/\.(one|other)$/, '')));
    const missing: string[] = [];
    for (const [p, src] of Object.entries(SOURCES)) {
      // t('key'…), tt('key'…), this.toast('key'…) and ternaries inside them
      for (const m of src.matchAll(/\b(?:tt?|toast)\(([^()]*?)[,)]/g)) {
        for (const k of m[1].matchAll(/'([a-z][A-Za-z0-9_.]*[A-Za-z0-9])'/g)) if (k[1].includes('.') && !has.has(k[1])) missing.push(`${p}: ${k[1]}`);
      }
    }
    expect(Object.keys(SOURCES).length).toBeGreaterThan(10);
    expect(missing).toEqual([]);
  });

  it('has every key that is built at runtime', () => {
    const has = new Set(KEYS_DE);
    for (const s of SERVICE_TYPES) {
      for (const k of [`svc.${s}`, `to.${s}`, `at.${s}`, `the.${s}.one`, `the.${s}.other`]) expect(has.has(k), k).toBe(true);
    }
    for (const k of TOOLS) for (const x of ['', '.s', '.tip']) expect(has.has(`tool.${k}${x}`), k + x).toBe(true);
    for (const k of TOOLS.filter((x) => UNLOCK[x] > 1)) expect(has.has(`toast.locked.${k}`), k).toBe(true);
    for (const a of ACHIEVEMENTS) expect(has.has(`ach.${a.id}`) && has.has(`ach.${a.id}.d`), a.id).toBe(true);
    for (const h of HELP) expect(has.has(`help.${h}`), h).toBe(true);
  });

  it('German texts use Swiss spelling (no ß)', () => {
    setLang('de');
    for (const k of KEYS_DE) expect(t(k), k).not.toContain('ß');
  });
});

describe('plurals and formats', () => {
  it('picks singular or plural forms by count', () => {
    setLang('de');
    expect(t('goals.hearts', { count: 1 })).toBe('Insgesamt 1 Herz');
    expect(t('goals.hearts', { count: 0 })).toBe('Insgesamt 0 Herzen');
    expect(tt('tip.gate', { count: 1 })).toBe('Ortseingang · 1 Lieferung');
    expect(t('warn.noDoor', { count: 1 })).toBe('Ein Haus hat noch keine Strasse vor der Tür.');
    expect(t('warn.noDoor', { count: 3 })).toBe('3 Häuser haben noch keine Strasse vor der Tür.');
    setLang('en');
    expect(t('goals.hearts', { count: 1 })).toBe('1 heart in total');
    expect(t('goals.people', { count: 2 })).toBe('2 people in the village');
    expect(tt('tip.gate', { count: 1 })).toBe('Village entrance · 1 delivery');
  });

  it('formats the count with the local number format', () => {
    setLang('de');
    expect(tt('goals.hearts', { count: 1234 })).toBe(`Insgesamt ${num(1234)} Herzen`);
    expect(num(1234)).toMatch(/^1.234$/);
    expect(num(1234)).not.toBe('1,234');
    setLang('en');
    expect(num(1234)).toBe('1,234');
  });

  it('a plain key still works when a count is given', () => {
    expect(t('hud.level', { n: 2, count: 5 })).toBe('Stufe 2');
  });

  it('builds lists and sentences with the right verb number', () => {
    setLang('de');
    expect(list(['die Bäckerei', 'das Café'])).toBe('die Bäckerei und das Café');
    expect(cap(list(['die Bäckerei', 'das Café', 'die Post']))).toBe('Die Bäckerei, das Café und die Post');
    expect(t('warn.shops', { count: 1, shops: cap(tt('the.bakery', { count: 1 })) })).toBe('Die Bäckerei braucht noch eine Strasse.');
    expect(t('warn.shops', { count: 2, shops: tt('the.bakery', { count: 2 }) })).toBe('2 Bäckereien brauchen noch eine Strasse.');
    setLang('en');
    expect(list(['the bakery', 'the café', 'the post office'])).toBe('the bakery, the café and the post office');
    expect(t('warn.shops', { count: 1, shops: cap(tt('the.cafe', { count: 1 })) })).toBe('The café still needs a road.');
  });

  it('formats percentages per language', () => {
    setLang('de');
    expect(pct(72.4)).toBe('72 %');
    setLang('en');
    expect(pct(72.4)).toBe('72%');
  });

  it('per-tool lock messages read as full sentences', () => {
    setLang('en');
    expect(tt('toast.locked.ampel', { n: 4 })).toBe('Traffic lights unlock at level 4.');
    setLang('de');
    expect(tt('toast.locked.ampel', { n: 4 })).toBe('Ampeln gibt es ab Stufe 4.');
  });
});

describe('escaping', () => {
  it('t escapes parameters, tt decodes them back exactly once', () => {
    expect(t('toast.imported', { town: 'A <b> & "C"' })).toBe('Spielstand geladen: A &lt;b&gt; &amp; &quot;C&quot;.');
    expect(tt('toast.imported', { town: 'A <b> & "C"' })).toBe('Spielstand geladen: A <b> & "C".');
  });

  it('a literal entity in a name survives (&amp; is decoded last)', () => {
    expect(tt('toast.imported', { town: 'Tom &amp; Jerry &lt;3' })).toBe('Spielstand geladen: Tom &amp; Jerry &lt;3.');
    expect(tt('a11y.canvas', { town: "A &#39; B" })).toBe('Karte von A &#39; B. Werkzeuge mit den Tasten 1 bis 9, R und B wählen.');
  });

  it('tt strips markup from texts', () => {
    expect(tt('menu.how1')).not.toMatch(/[<>]/);
  });
});

describe('language detection', () => {
  it('recognises German, Swiss German and English anywhere in the list', () => {
    expect(detectLang(['de-CH'])).toBe('de');
    expect(detectLang(['gsw-CH'])).toBe('de');
    expect(detectLang(['gsw'])).toBe('de');
    expect(detectLang(['fr-CH', 'de-CH'])).toBe('de');
    expect(detectLang(['fr-CH', 'en-US', 'de'])).toBe('en');
    expect(detectLang(['en-GB'])).toBe('en');
    expect(detectLang(['ja-JP', 'it-IT'])).toBe('en');
    expect(detectLang(['DE_ch'])).toBe('de');
  });

  it('reads navigator.languages', () => {
    vi.stubGlobal('navigator', { languages: ['fr-CH', 'gsw-CH'], language: 'fr-CH' });
    expect(detectLang()).toBe('de');
    vi.stubGlobal('navigator', { languages: [], language: 'gsw' });
    expect(detectLang()).toBe('de');
    vi.stubGlobal('navigator', { languages: ['fr-FR'], language: 'fr-FR' });
    expect(detectLang()).toBe('en');
  });
});
