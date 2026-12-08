import type { MapSize, MapType } from '../core/constants';
import type { GameMode } from '../core/types';

/** Start options for end-to-end tests, from the address hash. */
export interface E2EParams {
  mode?: GameMode;
  seed?: number;
  map?: MapType;
  size?: MapSize;
  /** Show the tutorial. */
  tut: boolean;
  /** Ask in votes (false: the first slip is taken at once). */
  votes: boolean;
  /** Impatience rises at destinations. */
  geduld: boolean;
  /** Herausforderung. */
  hard: boolean;
}

/**
 * Reads `#e2e&mode=year&seed=4711&map=river&size=S&tut=0&votes=0&geduld=0&hard=1`. Every part is
 * optional and invalid values are ignored. Null when the hash does not start with `#e2e`.
 */
export function parseE2E(hash: string): E2EParams | null {
  if (!hash.startsWith('#e2e')) return null;
  const p = new URLSearchParams(hash.slice(4));
  const one = <T extends string>(k: string, ok: readonly T[]): T | undefined => {
    const v = p.get(k) as T | null;
    return v !== null && ok.includes(v) ? v : undefined;
  };
  const flag = (k: string, fallback: boolean) => (p.get(k) === '1' ? true : p.get(k) === '0' ? false : fallback);
  const seed = p.get('seed');
  return {
    mode: one<GameMode>('mode', ['cozy', 'year', 'sandbox']),
    seed: seed && /^\d{1,9}$/.test(seed) && Number(seed) > 0 ? Number(seed) : undefined,
    map: one<MapType>('map', ['river', 'lake', 'alps']),
    size: one<MapSize>('size', ['S', 'M', 'L']),
    tut: flag('tut', true), votes: flag('votes', true), geduld: flag('geduld', true), hard: flag('hard', false),
  };
}
