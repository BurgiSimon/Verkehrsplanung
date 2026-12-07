import { describe, expect, it } from 'vitest';
import { parseE2E } from '../../src/ui/e2e';

const DEFAULTS = { tut: true, votes: true, geduld: true, hard: false };

describe('end-to-end test parameters', () => {
  it('are only read from an #e2e hash', () => {
    for (const h of ['', '#', '#e2', 'e2e', '#menu&mode=year']) expect(parseE2E(h)).toBeNull();
  });

  it('default to the classic start with tutorial, votes and impatience', () => {
    expect(parseE2E('#e2e')).toEqual(DEFAULTS);
    expect(parseE2E('#e2e&')).toEqual(DEFAULTS);
  });

  it('read every option', () => {
    expect(parseE2E('#e2e&mode=year&seed=4711&map=river&size=S&tut=0&votes=0&geduld=0&hard=1')).toEqual({
      mode: 'year', seed: 4711, map: 'river', size: 'S', tut: false, votes: false, geduld: false, hard: true,
    });
    expect(parseE2E('#e2e&size=L&mode=sandbox&map=alps&tut=1&hard=0')).toEqual({ ...DEFAULTS, mode: 'sandbox', map: 'alps', size: 'L' });
    expect(parseE2E('#e2e&mode=cozy')).toEqual({ ...DEFAULTS, mode: 'cozy' });
  });

  it('ignore garbage', () => {
    expect(parseE2E('#e2e&mode=party&seed=-3&map=moon&size=XL&tut=maybe&votes=&geduld=no&hard=yes&x=1')).toEqual(DEFAULTS);
    for (const seed of ['0', '12abc', '1e5', '1234567890', '4.5']) expect(parseE2E(`#e2e&seed=${seed}`)!.seed).toBeUndefined();
    expect(parseE2E('#e2e&mode=YEAR&size=s')).toEqual(DEFAULTS);
  });
});
