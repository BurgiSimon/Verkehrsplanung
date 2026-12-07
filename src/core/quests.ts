/**
 * Small daily tasks with a reward (cozy mode) and events that shake up a day: roadworks,
 * snow in winter and village festivals.
 */
import { DAY, KIND, SERVICES, STOP, UNLOCK } from './constants';
import type { Game } from './game';
import { hash } from './rng';
import type { DayStat, Quest, QuestKind } from './types';

/** Most quests open at once. */
const MAX_QUESTS = 2;

const counter = (g: Game, k: QuestKind): number => {
  const st = g.s.stats;
  switch (k) {
    case 'trips': return g.s.trips;
    case 'transit': return st.busRides + st.trainRides;
    case 'walk': return st.walks;
    case 'visitors': return st.visitors;
    case 'park': return st.parks;
    case 'noGhost': return st.ghosts;
    default: return 0;
  }
};

/** Current progress of a quest (in units of its target). */
export function questProgress(g: Game, q: Quest): number {
  switch (q.k) {
    case 'avg': case 'noGhost': return q.prog;
    case 'connect': {
      const b = g.s.b[q.b];
      return b && b.door >= 0 ? 1 : 0;
    }
    case 'park': {
      const b = g.s.b[q.b];
      return b && g.parksNear(b) > 0 ? 1 : 0;
    }
    default: return Math.max(0, counter(g, q.k) - q.base);
  }
}

function offer(g: Game): void {
  const S = g.s, day = g.dayN(), L = S.level, r = g.rand;
  const kinds: QuestKind[] = ['trips', 'avg', 'noGhost'];
  if (L >= UNLOCK.park) kinds.push('park', 'walk');
  if (L >= 2) kinds.push('visitors');
  if (S.lines.length) kinds.push('transit', 'transit');
  const open = new Set(S.quests.map((q) => q.k));
  const free = kinds.filter((k) => !open.has(k));
  if (!free.length) return;
  const k = free[Math.floor(r() * free.length)];
  const q: Quest = { id: ++S.questN, k, target: 1, prog: 0, reward: 80, until: day + 2, b: -1, base: counter(g, k) };
  const houses = S.b.filter((b) => b.t === 'house');
  switch (k) {
    case 'trips': q.target = 20 + L * 6; q.reward = 60 + L * 10; break;
    case 'transit': q.target = 15 + L * 3; q.reward = 120; break;
    case 'walk': q.target = 10 + L * 2; q.reward = 80; break;
    case 'visitors': q.target = 6 + L * 2; q.reward = 100; break;
    case 'avg': {
      // a calm day: the average trip a bit quicker than yesterday
      const last = S.stats.days[S.stats.days.length - 1];
      const avg = last && last.trips ? last.time / last.trips : 30;
      q.target = Math.max(12, Math.round(avg * 0.9));
      q.reward = 110;
      q.until = day + 1;
      break;
    }
    case 'noGhost': q.target = 1; q.reward = 90; q.until = day + 1; break;
    case 'park': {
      const unhappy = houses.filter((b) => g.parksNear(b) === 0).sort((a, b) => a.hap - b.hap);
      if (!unhappy.length) return;
      q.b = unhappy[0].id;
      q.reward = 70;
      break;
    }
    default: break;
  }
  S.quests.push(q);
  g.emit({ type: 'quest', q, done: false });
}

/** A new day: quests that ended yesterday are scored, new ones are offered, events may start. */
export function dayQuests(g: Game, last: DayStat): void {
  const S = g.s;
  if (S.sandbox) return;
  // the Dorfjahr has no quests (their rewards are money)
  if (g.year) { startEvents(g); return; }
  // quests measured over the whole of yesterday
  for (const q of S.quests) {
    if (q.k === 'avg' && last.trips >= 5 && last.time / last.trips <= q.target) q.prog = 1;
    if (q.k === 'noGhost' && S.stats.ghosts === q.base && last.trips >= 5) q.prog = 1;
  }
  checkQuests(g);
  const day = g.dayN();
  for (const q of S.quests.filter((x) => day > x.until)) g.emit({ type: 'quest', q, done: false });
  S.quests = S.quests.filter((q) => day <= q.until);
  if (!S.mission && S.quests.length < MAX_QUESTS && S.tutorial < 0) offer(g);
  startEvents(g);
}

export function checkQuests(g: Game): void {
  const S = g.s;
  if (S.sandbox || !S.quests.length) return;
  for (const q of S.quests.slice()) {
    if (questProgress(g, q) < q.target) continue;
    g.earn(q.reward);
    S.stats.quests++;
    S.quests = S.quests.filter((x) => x !== q);
    g.emit({ type: 'quest', q, done: true });
    g.emit({ type: 'sfx', name: 'quest' });
  }
}

// ---------------------------------------------------------------- events

/** A street tile that can be closed without cutting anything off. */
function roadworkTile(g: Game): number {
  const S = g.s, cands: number[] = [];
  for (let i = 0; i < S.road.length; i++) {
    if (!S.road[i] || S.kind[i] !== KIND.PLAIN || g.rdeg(i) !== 2 || g.drive[i] || S.stop[i] || S.rail[i]) continue;
    if (g.heat[i] < 0.05 && hash(i, g.dayN()) > 0.3) continue;
    cands.push(i);
  }
  cands.sort((a, b) => g.heat[b] - g.heat[a]);
  for (const i of cands.slice(0, 12)) {
    // the two ends must still be linked without this tile
    const ends: number[] = [];
    for (let d = 0; d < 4; d++) if ((S.conn[i] >> d) & 1) ends.push(g.nb(i, d));
    if (ends.length !== 2) continue;
    const seen = new Uint8Array(S.road.length), q = [ends[0]];
    seen[ends[0]] = 1;
    seen[i] = 1;
    let ok = false;
    for (let h = 0; h < q.length && h < 4000; h++) {
      const u = q[h];
      if (u === ends[1]) { ok = true; break; }
      for (let d = 0; d < 4; d++) {
        if (!((S.conn[u] >> d) & 1)) continue;
        const v = g.nb(u, d);
        if (v >= 0 && !seen[v]) { seen[v] = 1; q.push(v); }
      }
    }
    if (ok) return i;
  }
  return -1;
}

function startEvents(g: Game): void {
  const S = g.s, r = g.rand, L = S.level;
  if (S.events.length) return;
  const se = g.season();
  if (g.year) {
    // the Dorfjahr only has snow in winter, decided by the village and the day, not the random sequence
    const k = (S.seed % 100003) + g.dayN();
    if (se === 3 && hash(k, 41) < 0.5) S.events.push({ k: 'snow', until: S.time + DAY * (0.5 + hash(k, 42) * 0.5), at: -1 });
  } else if (se === 3 && r() < 0.5) {
    S.events.push({ k: 'snow', until: S.time + DAY * (0.5 + r() * 0.5), at: -1 });
  } else if (L >= 3 && r() < 0.3) {
    const i = roadworkTile(g);
    if (i >= 0) S.events.push({ k: 'roadwork', until: S.time + DAY * 0.6, at: i });
  } else if (L >= 3 && r() < 0.3) {
    const spots = S.b.filter((b) => b.t !== 'house' && b.t !== 'gate' && b.t !== 'work' && SERVICES[b.t].tourist && b.door >= 0);
    if (spots.length) S.events.push({ k: 'festival', until: S.time + DAY * 0.5, at: spots[Math.floor(r() * spots.length)].id });
  }
  const e = S.events[S.events.length - 1];
  if (e) {
    g.applyEvents();
    g.emit({ type: 'event', k: e.k, at: e.at, start: true });
  }
}

/** Ends events whose time is up. */
export function stepEvents(g: Game): void {
  const S = g.s;
  if (!S.events.length) return;
  const over = S.events.filter((e) => S.time >= e.until || (e.k === 'roadwork' && !S.road[e.at]));
  if (!over.length) return;
  S.events = S.events.filter((e) => !over.includes(e));
  g.applyEvents();
  for (const e of over) g.emit({ type: 'event', k: e.k, at: e.at, start: false });
}

/** Does any line serve a station or bus stop (for quest offers)? */
export const hasStops = (g: Game): boolean => g.s.stop.some((k) => k === STOP.BUS || k === STOP.STATION);
