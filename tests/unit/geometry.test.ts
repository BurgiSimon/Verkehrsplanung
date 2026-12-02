import { describe, expect, it } from 'vitest';
import { LANE, T } from '../../src/core/constants';
import { CONFS, PN, PR, posAt } from '../../src/core/geometry';

describe('lane geometry', () => {
  it('straight paths cross one tile', () => {
    expect(PN[2 * 4 + 0].len).toBeCloseTo(T, 5); // enter south, leave north
    expect(PN[3 * 4 + 1].len).toBeCloseTo(T, 5);
  });

  it('keeps right: northbound traffic drives on the east lane', () => {
    const p = posAt(PN[2 * 4 + 0], 5);
    expect(p[0]).toBeCloseTo(T / 2 + LANE, 5);
  });

  it('right turns are shorter than left turns', () => {
    const right = PN[2 * 4 + 1].len; // from south, heading north, turning right to east
    const left = PN[2 * 4 + 3].len;
    expect(right).toBeLessThan(left);
  });

  it('conflict table is symmetric in which movements conflict', () => {
    for (let m = 0; m < 16; m++) for (let n = 0; n < 16; n++) {
      expect(CONFS[m][n] >= 0).toBe(CONFS[n][m] >= 0);
    }
  });

  it('opposite straight movements do not conflict, crossing ones do', () => {
    expect(CONFS[2 * 4 + 0][0 * 4 + 2]).toBe(-1); // S→N vs N→S
    expect(CONFS[2 * 4 + 0][3 * 4 + 1]).toBeGreaterThanOrEqual(0); // S→N vs W→E
  });

  it('roundabout paths circulate and mark ring sections', () => {
    for (const p of PR) {
      expect(p.r0).toBeGreaterThan(0);
      expect(p.r1!).toBeGreaterThan(p.r0!);
      expect(p.r1!).toBeLessThan(p.len);
    }
  });
});
