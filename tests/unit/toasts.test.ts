import { describe, expect, it } from 'vitest';
import { ToastQueue } from '../../src/ui/toasts';
import { KEYS_DE, KEYS_EN } from '../../src/ui/i18n';

const shown = (q: ToastQueue) => q.visible.map((t) => t.msg);

describe('toast queue', () => {
  it('keeps a level-up message on screen when a badge follows right after', () => {
    const q = new ToastQueue();
    q.push('Stufe 5', 6500, 0);
    q.push('Abzeichen: Stufe 5', 4500, 300);
    q.update(1000);
    expect(shown(q)).toEqual(['Stufe 5', 'Abzeichen: Stufe 5']);
    q.update(4900);
    expect(shown(q)).toEqual(['Stufe 5']);
    q.update(6499);
    expect(shown(q)).toEqual(['Stufe 5']);
    q.update(6500);
    expect(shown(q)).toEqual([]);
  });

  it('lets further messages wait their turn and shows each for its full time', () => {
    const q = new ToastQueue(2);
    q.push('A', 3000, 0);
    q.push('B', 3000, 0);
    q.push('Winter', 3400, 10);
    expect(shown(q)).toEqual(['A', 'B']);
    expect(q.waiting.map((t) => t.msg)).toEqual(['Winter']);
    expect(q.nextChange()).toBe(3000);
    q.update(3000);
    expect(shown(q)).toEqual(['Winter']);
    q.update(6399);
    expect(shown(q)).toEqual(['Winter']);
    q.update(6400);
    expect(shown(q)).toEqual([]);
    expect(q.nextChange()).toBeNull();
  });

  it('does not repeat a message that is already showing, but keeps it longer', () => {
    const q = new ToastQueue();
    q.push('Die Gemeindekasse reicht nicht.', 3400, 0);
    q.push('Die Gemeindekasse reicht nicht.', 3400, 2000);
    expect(q.visible).toHaveLength(1);
    q.update(4000);
    expect(q.visible).toHaveLength(1);
    q.update(5400);
    expect(q.visible).toHaveLength(0);
  });

  it('drops low-priority notes when busy and replaces them with real messages', () => {
    const q = new ToastQueue();
    q.push('Stufe 2', 6500, 0);
    q.push('− CHF 30', 1200, 100, 'low');
    expect(shown(q)).toEqual(['Stufe 2']);
    const r = new ToastQueue();
    r.push('− CHF 30', 1200, 0, 'low');
    r.push('− CHF 40', 1200, 200, 'low');
    expect(shown(r)).toEqual(['− CHF 40']);
    r.push('Willkommen', 3400, 300);
    expect(shown(r)).toEqual(['Willkommen']);
  });

  it('shows feedback to the player at once, next to game news that keeps its time', () => {
    const q = new ToastQueue(2);
    q.push('Stufe 2', 6500, 0);
    q.push('Stufe 3', 6500, 0);
    q.push('Stufe 4', 6500, 0);
    q.push('Spielstand kopiert.', 3400, 100, 'now');
    expect(shown(q)).toEqual(['Stufe 2', 'Stufe 3', 'Spielstand kopiert.']);
    q.push('Kreisel gibt es ab Stufe 2.', 3400, 200, 'now');
    expect(shown(q)).toEqual(['Stufe 2', 'Stufe 3', 'Kreisel gibt es ab Stufe 2.']);
    q.update(6500);
    expect(shown(q)).toEqual(['Stufe 4']);
  });

  it('does not hold game news back while feedback is showing', () => {
    const q = new ToastQueue(2);
    q.push('Stufe 2', 3000, 0);
    q.push('Stufe 3', 6500, 0);
    q.push('Stufe 4', 6500, 0);
    q.push('Nichts zum Rückgängigmachen.', 3400, 2000, 'now');
    q.update(3000);
    expect(shown(q)).toEqual(['Stufe 3', 'Nichts zum Rückgängigmachen.', 'Stufe 4']);
  });

  it('caps the waiting line', () => {
    const q = new ToastQueue(1, 2);
    for (const m of ['a', 'b', 'c', 'd']) q.push(m, 1000, 0);
    expect(shown(q)).toEqual(['a']);
    expect(q.waiting.map((t) => t.msg)).toEqual(['b', 'c']);
  });
});

describe('texts', () => {
  it('has every key in both languages', () => {
    expect([...KEYS_DE].sort()).toEqual([...KEYS_EN].sort());
  });
});
