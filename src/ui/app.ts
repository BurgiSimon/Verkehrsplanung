import { ACHIEVEMENTS } from '../core/achievements';
import {
  BUS, COST, INV_KEYS, KIND, LEVEL_BONUS, LIGHT_DEFAULT, LIGHT_MAX, LIGHT_MIN, LINE_COLORS, MAX_HOUSES, MOOD_GROWTH, NIGHT_FAST, QUARTER_COLORS, ROAD, SEASON_DAYS, SIM_DT, STOP, T,
  TER, TRAIN, UNLOCK, UPGRADE_COST, UPKEEP, LAST_DEF_LEVEL, YEAR, houseCap, tripsForLevel,
  type MapSize, type MapType, type Mode, type Tool,
} from '../core/constants';
import { Game, capOf, createGame, isOpen, isShop, jobsOf, sellsGoods, stockMax } from '../core/game';
import { MISSIONS, goalValue, missionDaysLeft, missionDef, setupMission, type MissionDef } from '../core/missions';
import { bestLine } from '../core/people';
import { questProgress } from '../core/quests';
import { mainStations } from '../core/rail';
import { planTrip } from '../core/routing';
import { BACKUP_KEY, LEGACY_KEY, SAVE_KEY, deserialize, exportString, importString, serialize } from '../core/save';
import { createLine, deleteLine, lineProblem, setLineLoop, setLineVehicles } from '../core/transit';
import type { Building, GameEvent, GameMode, GameState, InvKey, Line, SfxName, Vehicle, VoteState } from '../core/types';
import { fleetKey, needRail, needRoad } from '../core/werkhof';
import { yearStars, type YearStatus } from '../core/year';
import { AudioEngine } from '../audio/audio';
import { Camera, type Box, type Panels } from '../render/camera';
import { Renderer, type Selection } from '../render/renderer';
import { icon as drawIcon, slipLayout } from '../render/sprites';
import { saveSettings, type Settings } from '../settings';
import {
  PREV_KEY, TabLock, canStore, cleanBadges, mergeBadges, read, readBadges, readRecords, remove, storeBadges, storeRecord, tryWrite,
  worthKeeping as villageWorthKeeping, write,
  type Badges,
} from '../storage';
import { chronicleHighlights } from './chronicle';
import { parseE2E } from './e2e';
import { ICON, badge, face, quarterEmblem } from './icons';
import { afterColon, cap, esc, getLang, list, money, num, pct, setLang, t, tt, type Lang } from './i18n';
import { Input, TOOL_KEYS } from './input';
import { ToastQueue, type ToastPrio } from './toasts';

/** Tools in toolbar order; erase comes last, it belongs to every group. */
const TOOLS: Tool[] = ['road', 'main', 'kreisel', 'ampel', 'tree', 'park', 'stop', 'line', 'rail', 'station', 'erase'];
type Group = 'roads' | 'green' | 'transit';
const GROUPS: Group[] = ['roads', 'green', 'transit'];
/** Narrow screens show one group of tools at a time. */
const GROUP_OF: Partial<Record<Tool, Group>> = {
  road: 'roads', main: 'roads', kreisel: 'roads', ampel: 'roads', tree: 'green', park: 'green', stop: 'transit', line: 'transit', rail: 'transit', station: 'transit',
};
const GROUP_ICON: Record<Group, keyof typeof ICON> = { roads: 'grpRoads', green: 'grpGreen', transit: 'grpTransit' };
/** Grouped tools that fit on a narrow dock side by side, with eraser and undo (as many as the biggest group plus its button). */
const FEW_TOOLS = 5;
/** What a tool costs per use, as shown under it. */
const toolCost = (k: Tool): number => (k === 'erase' ? 0 : k === 'line' ? COST.bus : COST[k]);
/** Dorfjahr: the Werkhof piece a tool's tile counts (the line tool counts buses, or trains once there are only those). */
const TOOL_PIECE: Partial<Record<Tool, InvKey>> = { road: 'road', main: 'main', kreisel: 'kreisel', ampel: 'ampel', park: 'park', line: 'bus', rail: 'rail', station: 'station' };
const MISSION_KEY = 'kreiselglueck:missions';
const MODE_ICON: Record<Mode, keyof typeof ICON> = { car: 'car', walk: 'walk', bus: 'bus', train: 'train' };
/** The picture on a ballot slip of the Gemeindeversammlung. */
const PIECE_ICON: Record<InvKey, keyof typeof ICON> = {
  road: 'road', main: 'main', bridge: 'bridgePiece', tunnel: 'tunnelPiece', kreisel: 'kreisel', ampel: 'ampel', park: 'park',
  bus: 'bus', rail: 'rail', station: 'station', train: 'train', ausbau: 'ausbau',
};
/** The ballot stamp lands after this long (at once with reduced motion), and the slip goes to the Werkhof after STAMP_MS, so the stamp is seen. */
const STAMP_HIT_MS = 300;
const STAMP_MS = 600;
/** Sim seconds the last step of the Dorfjahr tutorial stays before it goes by itself. */
const TUT_YEAR_LAST = 15;
/**
 * While the coach of the Dorfjahr shows, the map may shrink by up to this share so that what it
 * talks about (the homes without a street, the destinations) stays clear of its card.
 */
const COACH_FOCUS_COST = 0.6;
/** At most this many highlights in the Dorfchronik. */
const CHRON_LINES = 12;
const $ = <E extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as E;
/** Apple keyboards use ⌘ for undo (Ctrl works too). */
const isMac = (): boolean => typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/.test(navigator.platform || navigator.userAgent);
const undoKey = (): string => tt(isMac() ? 'key.undo.mac' : 'key.undo');
/** Shops for a sentence, with articles: 'die Bäckerei und 2 Cafés' / 'the bakery and 2 cafés'. */
function shopList(shops: Building[]): string {
  const n = new Map<string, number>();
  for (const b of shops) n.set(b.t, (n.get(b.t) ?? 0) + 1);
  return cap(list([...n].map(([k, c]) => tt('the.' + k, { count: c }))));
}
/** Goals panel warnings about places without a door to the street, or families with no way to them. */
function doorWarnings(st: ReturnType<Game['status']>): [string, string][] {
  const li: [string, string][] = [];
  if (st.shopsNoDoor.length) li.push(['warn', t('warn.shops', { count: st.shopsNoDoor.length, shops: shopList(st.shopsNoDoor) })]);
  if (st.worksNoDoor.length) li.push(['warn', t('warn.works', { count: st.worksNoDoor.length })]);
  if (st.noDoor) li.push(['warn', t('warn.noDoor', { count: st.noDoor })]);
  if (st.lost) li.push(['warn', t('warn.lost', { count: st.lost })]);
  return li;
}
/** Phone layouts (same as the CSS): bottom-sheet inspector in portrait, side panel in landscape. */
const PHONE_MQ = '(max-width:600px), (max-height:500px) and (orientation:landscape)';
const phone = () => typeof matchMedia === 'function' && matchMedia(PHONE_MQ).matches;
/** Short landscape phones (same as the CSS): room for one toast at a time, and for the goals summary but not the open panel. */
const lowLand = () => typeof matchMedia === 'function' && matchMedia('(max-height:500px) and (orientation:landscape)').matches;
/** Touch-only devices get touch hints instead of mouse and keyboard hints. */
const touchUI = () => typeof matchMedia === 'function' && matchMedia('(hover:none) and (pointer:coarse)').matches;
/** Texts with a touch variant: no mouse, keys or clicks in them. */
const TOUCH_TEXT: Record<string, string> = {
  'tut.2': 'tut.2.touch', 'hint.4': 'hint.4.touch', 'hint.5': 'hint.5.touch',
  'help.build': 'help.build.touch', 'help.junctions': 'help.junctions.touch', 'help.camera': 'help.camera.touch',
};
/** The touch variant of a text key on touch-only devices, if there is one. */
const hintKey = (k: string): string => (touchUI() && TOUCH_TEXT[k]) || k;
const CHEVRON_UP = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6 15l6-6 6 6" stroke="currentColor" fill="none" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const CHEVRON_DOWN = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6 9l6 6 6-6" stroke="currentColor" fill="none" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';

declare global {
  interface Window {
    claude?: { hot?: { snapshot?: (fn: () => unknown) => void; ready?: (fn: (d: unknown) => void) => void; data?: unknown } };
  }
}

interface DialogOpts {
  /** Smaller title (sub pages). */
  small?: boolean;
  /** Page holds typed input: a click on the backdrop must not close it. */
  keep?: boolean;
  /** Opened by the app itself at start-up: no focus, no showModal(). */
  boot?: boolean;
  /** Cannot be dismissed: no ×, no Escape, no backdrop click (the "open in another tab" notice). */
  fixed?: boolean;
}

let fatalShown = false;
/** Set by the app: whether the village is saved, and its export code for the error screen. */
let fatalHooks: { saved: () => boolean; code: () => string } | null = null;

/** Sandboxed frames refuse focus() without a recent user gesture (and log an error), so check first. */
export function focusAllowed(): boolean {
  if (window.top === window.self) return true;
  const ua = navigator.userActivation;
  return !ua || ua.isActive;
}

function setPageInert(on: boolean): void {
  const app = document.getElementById('app'), scrim = document.getElementById('scrim');
  if (app) app.inert = on;
  if (scrim) scrim.hidden = !on;
}

/**
 * Opens a dialog like a modal but without showModal(), whose focusing steps would move focus.
 * Used at start-up and whenever focus is not allowed. The page behind is made inert instead.
 */
function openNonModal(d: HTMLDialogElement): void {
  d.classList.add('nm');
  d.setAttribute('aria-modal', 'true');
  d.setAttribute('open', '');
  setPageInert(true);
}

function closeNonModal(d: HTMLDialogElement): void {
  if (!d.classList.contains('nm')) return;
  d.classList.remove('nm');
  d.removeAttribute('aria-modal');
  if (!document.querySelector('dialog.nm[open]')) setPageInert(false);
}

const setAttr = (el: Element, name: string, v: string) => { if (el.getAttribute(name) !== v) el.setAttribute(name, v); };

export class App {
  g!: Game;
  readonly cam = new Camera();
  readonly r: Renderer;
  readonly audio = new AudioEngine();
  readonly input: Input;
  tool: Tool = 'road';
  paused = false;
  speed = 1;
  /**
   * A dialog is on screen. Read from the element itself: its close event arrives a little later than close()
   * (much later while a busy frame runs), and keys pressed in between must already reach the map.
   */
  get dialogOpen(): boolean { return this.dlg.open; }
  /** The menu offers "continue" rather than "let's go". */
  hasProgress = false;
  /** Options of an end-to-end test run (`#e2e&…`): answer votes in the dialog, let impatience rise. */
  e2e: { votes: boolean; geduld: boolean } | null = null;
  private unsub: (() => void) | null = null;
  private acc = 0;
  private lastTs = 0;
  private hudT = 0;
  private inspT = 0;
  private toastTimer = 0;
  private srTimer = 0;
  private readonly toastQ = new ToastQueue();
  private readonly toastEls = new Map<number, HTMLElement>();
  private readonly toastBox = $('toast');
  private returnFocus: HTMLElement | null = null;
  private dlgKeep = false;
  /** The open page cannot be dismissed (see DialogOpts.fixed). */
  private dlgFixed = false;
  private tutStep = -1;
  /** Dorfjahr tutorial: sim time its last step goes by itself. */
  private tutUntil = Infinity;
  /** The faster nights are on now (null: not shown yet). */
  private fastNight: boolean | null = null;
  /** A sound the game asks for that the page already played (the ballot stamp). */
  private hush: SfxName | null = null;
  private lastFace = '';
  private lastNight: boolean | null = null;
  private moneyShown = NaN;
  private inspected: Selection = null;
  /** Last measured tutorial panel, kept while the tutorial runs (dialogs hide it for a while): as tall as its tallest step, and as shown. */
  private tutBox: Box | null = null;
  private tutShown: Box | null = null;
  /** Height of the tallest tutorial step, and the layout it was measured for. */
  private tutTall = { key: '', h: 0 };
  /** A change of panels came while a pointer was down; the camera re-fits once it is lifted. */
  private refit = false;
  private dlg = $<HTMLDialogElement>('dlg');
  /** Tracks the sticky header's height, so fields reached with Tab scroll clear of it (scroll-padding-top). */
  private readonly dhObs = new ResizeObserver((es) => {
    for (const e of es) this.dlg.style.setProperty('--dh', `${Math.ceil((e.target as HTMLElement).offsetHeight)}px`);
  });
  private cv = $<HTMLCanvasElement>('cv');
  private stage = $('stage');
  private header = document.querySelector<HTMLElement>('header.top')!;
  /** Last painted state of each Jahresband cell, and of the Werkhof counts on the dock. */
  private bandKeys: string[] = [];
  private dockKey = '';
  // saving
  /** Only one tab saves; this one stops when a newer tab takes over. */
  private readonly lock = new TabLock(() => this.onTabLost());
  private lastSaveTs = 0;
  private booted = false;
  /** The last write to localStorage worked. */
  private storeOk = true;
  /** The last write failed because storage is full (not blocked). */
  private storeFull = false;
  private everSaved = false;
  /** The embedding host keeps snapshots, so the village is safe without localStorage. */
  private hostSaves = false;
  /** The player was told that saving does not work. */
  private saveWarned = false;
  private warnPending = false;
  /** An unreadable old save with no room for a backup: saving waits until it is copied or discarded. */
  private brokenRaw: string | null = null;
  /** An unreadable old save was backed up; the menu says so until the save dialog is opened. */
  private brokenNotice = false;
  /** The replaced village, also kept in memory in case storage could not take it. */
  private prevMem: string | null = null;
  private prevStored = false;
  /** Badges earned in any village. */
  private badges: Badges = {};

  /** True once the error screen is up: the game then takes no more input and opens no dialogs. */
  get halted(): boolean { return fatalShown; }

  constructor(public settings: Settings) {
    setLang(settings.lang);
    this.r = new Renderer(this.cv, this.placeholderGame(), this.cam);
    this.applyMotion();
    this.watchScheme();
    this.input = new Input(this, this.cv);
    this.buildChrome();
    this.initDialog();
    // audio may only start after a user gesture: take the first one of any kind
    const unlock = () => this.audio.unlock();
    for (const ev of ['pointerdown', 'pointerup', 'keydown', 'click', 'touchend']) addEventListener(ev, unlock, { capture: true, passive: true });
    // the stage size and the panels floating over the map (header and dock too) decide the camera fit
    const ro = new ResizeObserver(() => this.resize());
    for (const el of [this.stage, $('goals'), $('tutorial'), this.header, $('tools')]) ro.observe(el);
    new ResizeObserver(() => this.placeInspector()).observe($('inspector'));
    const goals = $<HTMLDetailsElement>('goals');
    goals.addEventListener('toggle', () => {
      // a phone shows one floating panel at a time: the Werkhof (goals) panel and the inspector would cover each other
      if (goals.open && phone() && this.inspected) this.closeInspector();
      this.resize();
      $('c-level').setAttribute('aria-expanded', String(goals.open));
    });
    this.watchDpr();
    addEventListener('pagehide', () => this.save());
    // leaving for another window: save, so that window starts from the newest state
    addEventListener('blur', () => this.save());
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.save(); else this.onVisible(); });
    addEventListener('pageshow', (e) => { if (e.persisted) this.onVisible(); });
    document.fonts?.ready.then(() => this.r.layer.invalidate(null)).catch(() => undefined);
  }

  /** A tiny throwaway game so the renderer has something before the real one loads. */
  private placeholderGame(): Game {
    return createGame({ seed: 1, mapType: 'river', size: 'S', sandbox: true, portrait: false });
  }

  // ------------------------------------------------------------------ lifecycle
  boot(hotData: unknown): void {
    this.hostSaves = typeof window.claude?.hot?.snapshot === 'function';
    // claim first, so an older tab stops saving before this one reads the save
    this.lock.claim();
    this.badges = readBadges();
    // an end-to-end test that names a mode always starts that fresh game
    const e2e = parseE2E(location.hash);
    if (e2e) this.e2e = { votes: e2e.votes, geduld: e2e.geduld };
    let state: GameState | null = null;
    const tryLoad = (raw: unknown) => { try { state = deserialize(raw); } catch { state = null; } };
    if (!e2e?.mode && hotData && typeof hotData === 'object' && 'v' in (hotData as object)) {
      // the host snapshot also carries the settings; the save reader gets the village only
      const game: Record<string, unknown> = { ...(hotData as Record<string, unknown>) };
      delete game.settings;
      tryLoad(game);
    }
    if (!state && !e2e?.mode) {
      let raw: string | null = null;
      try {
        raw = localStorage.getItem(SAVE_KEY) ?? localStorage.getItem(LEGACY_KEY);
        if (raw) tryLoad(JSON.parse(raw));
      } catch { state = null; }
      if (raw && !state) {
        // keep the unreadable save; without room for a backup, saving waits until the player copies it
        if (write(BACKUP_KEY, raw)) this.brokenNotice = true;
        else this.brokenRaw = raw;
      }
    }
    this.resize();
    if (state) {
      const g = new Game(state);
      g.addGateIfMissing();
      this.setGame(g, true);
      // a loaded village is continued
      this.hasProgress = true;
    } else {
      const g = e2e?.mode
        ? createGame({ mode: e2e.mode, hard: e2e.hard, seed: e2e.seed, mapType: e2e.map ?? 'river', size: e2e.size ?? 'S', portrait: this.portrait() })
        // a first visit plays the Dorfjahr; a test run without a mode the classic game
        : createGame({ mode: e2e ? 'cozy' : 'year', mapType: 'river', size: 'S', portrait: this.portrait() });
      if (e2e && !e2e.tut) g.s.tutorial = -1;
      this.setGame(g, false);
      this.hasProgress = false;
    }
    // wide screens start with the goals panel open; the Dorfjahr's dock already shows the Werkhof, so its panel starts closed
    $<HTMLDetailsElement>('goals').open = !this.g.year && this.cam.W >= 900 && this.cam.W > this.cam.H && !lowLand();
    this.resize();
    this.cam.fit();
    // a first save shows right away whether this browser keeps the village; the start menu reports it
    // (also an unreadable old save: a toast would be gone before it is read)
    if (this.brokenRaw === null) this.save();
    else this.storeOk = canStore();
    this.saveWarned = !this.hostSaves && !this.savingWorks();
    this.booted = true;
    fatalHooks = { saved: () => this.savingWorks(), code: () => exportString(this.g.s) };
    this.openMenu(true);
    // embeds without storage: the host keeps the village and the settings
    window.claude?.hot?.snapshot?.(() => ({ ...serialize(this.g.s), settings: { ...this.settings } }));
    requestAnimationFrame((ts) => { this.lastTs = ts; this.lastSaveTs = ts; this.loop(ts); });
  }

  /** A new map stands upright when the room the floating header and dock leave is taller than wide (as 2.0 measured its stage). */
  portrait(): boolean {
    const st = getComputedStyle($('app')), hud = (k: string) => parseFloat(st.getPropertyValue(k)) || 0;
    return this.cam.W < (this.cam.H - hud('--hud-t') - hud('--hud-b')) * 0.9;
  }

  setGame(g: Game, warm: boolean): void {
    this.unsub?.();
    this.g = g;
    g.noPatience = this.e2e?.geduld === false;
    this.r.setGame(g);
    this.r.opts.showGrid = this.settings.grid;
    this.cam.setWorld(g.s.cols * T, g.s.rows * T);
    this.closeInspector();
    this.acc = 0;
    this.moneyShown = NaN;
    // a short silent warm-up so cars are already on their way when the village appears
    for (let k = 0; k < (warm ? 140 : 120); k++) g.tick(1 / 25);
    g.flush();
    this.unsub = g.on((e) => this.onEvent(e));
    $('town').textContent = g.s.town;
    $('town').title = g.s.town;
    this.cv.setAttribute('aria-label', tt('a11y.canvas', { town: g.s.town }));
    if (!this.g.unlocked(this.tool)) this.tool = 'road';
    this.applyMode();
    this.syncBounds();
    this.refreshTools();
    this.hud();
    this.goals();
    this.tutStep = -1;
    this.tutorial();
    this.syncBadges();
    // the tutorial panel may have come or gone with the new game
    this.resize(false);
  }

  private loop(ts: number): void {
    if (fatalShown) return;
    const dt = Math.min(0.1, Math.max(0, (ts - this.lastTs) / 1000));
    this.lastTs = ts;
    try {
      // safety net for DPR changes that no media query reports
      if (this.dpr() !== this.r.dpr || (this.refit && !this.input.busy)) this.resize();
      this.input.update(dt);
      this.cam.step(this.settings.reducedMotion ? 1 : dt);
      const running = !this.paused && !this.dialogOpen;
      // nights may pass three times faster (never more than NIGHT_FAST.cap)
      const h = this.g.hour(), night = this.settings.nightFast && (h >= NIGHT_FAST.from || h < NIGHT_FAST.to);
      if (night !== this.fastNight) this.showNight(night);
      if (running) {
        this.acc += dt * Math.min(NIGHT_FAST.cap, this.speed * (night ? NIGHT_FAST.mul : 1));
        let n = 0;
        // a page the game opens (a town meeting, the chronicle) stops the clock at once
        while (this.acc >= SIM_DT && n < 12 && !this.dialogOpen) { this.g.tick(SIM_DT); this.acc -= SIM_DT; n++; }
        if (n >= 12) this.acc = 0;
      }
      this.g.flush();
      this.r.frame(ts / 1000, dt);
      this.hudT -= dt;
      if (this.hudT <= 0) { this.hudT = 0.25; this.hud(); this.goals(); this.tutorial(); this.yearDue(); }
      this.inspT -= dt;
      if (this.inspT <= 0 && this.inspected) { this.inspT = 0.5; this.renderInspector(); }
      // every 10 s of real time, however slow the frames are
      if (ts - this.lastSaveTs >= 10000) { this.lastSaveTs = ts; this.save(); }
      this.audio.tick(this.g.dark() > 0.3, running);
    } catch (err) {
      showFatal(err);
      return;
    }
    requestAnimationFrame((t2) => this.loop(t2));
  }

  /** Writes the village to localStorage. False when nothing was written. */
  save(): boolean {
    if (!this.g || !this.lock.check()) return false;
    if (this.brokenRaw !== null) {
      // the unreadable old save still sits in the save slot: back it up first, or keep waiting
      if (!write(BACKUP_KEY, this.brokenRaw)) return false;
      this.brokenRaw = null;
      this.brokenNotice = true;
    }
    const r = tryWrite(SAVE_KEY, JSON.stringify(serialize(this.g.s)));
    this.storeFull = r === 'full';
    this.noteSave(r === 'ok');
    return r === 'ok';
  }

  /** The village survives a reload. */
  savingWorks(): boolean {
    return this.hostSaves || (this.storeOk && this.brokenRaw === null);
  }

  /** Tells the player once when saving stops working, and when it works again. */
  private noteSave(ok: boolean): void {
    if (ok) this.everSaved = true;
    this.storeOk = ok;
    // at start-up the menu reports it; with a host, the host keeps the village
    if (!this.booted || this.hostSaves) return;
    if (!ok && !this.saveWarned) {
      this.saveWarned = true;
      this.warnPending = true;
      this.showSaveTrouble();
    } else if (ok && this.saveWarned) {
      this.saveWarned = false;
      this.warnPending = false;
      if (!this.dialogOpen) this.toast(tt('save.resumed'), 4500);
    }
  }

  private onVisible(): void {
    if (!this.g) return;
    this.lock.check();
    if (this.warnPending && !this.dialogOpen) this.showSaveTrouble();
  }

  /** Another tab took over: stop saving and say so. */
  private onTabLost(): void {
    this.setPaused(true);
    this.input.cancelDrag();
    this.closeInspector();
    this.showTabLost();
  }

  private showTabLost(): void {
    this.openDialog(`
      <h2>${t('tab.title')}</h2>
      <p>${t('tab.text')}</p>
      <div class="btns"><button class="btn primary" type="button" data-primary data-a="here">${t('tab.here')}</button></div>`, (root) => {
      // a fresh start loads the newest save and makes this tab the one that saves
      root.querySelector('[data-a=here]')!.addEventListener('click', () => location.reload());
    }, { small: true, fixed: true });
  }

  /** Shown once when saves start failing (for example, storage is full). */
  private showSaveTrouble(): void {
    if (this.storeOk || this.hostSaves) { this.warnPending = false; return; }
    if (this.dialogOpen || document.hidden || this.lock.lost) { this.warnPending = true; return; }
    this.warnPending = false;
    this.openDialog(`
      <h2>${t('save.troubleTitle')}</h2>
      <p>${t('save.troubleText')}</p>
      <div class="btns"><button class="btn primary" type="button" data-primary data-a="export">${t('save.troubleExport')}</button><button class="btn" type="button" data-a="play">${t('menu.continue')}</button></div>`, (root) => {
      root.querySelector('[data-a=export]')!.addEventListener('click', () => this.openSave());
      root.querySelector('[data-a=play]')!.addEventListener('click', () => this.closeDialog());
    }, { small: true });
  }

  /** Merges the badges of the current village with those earned in other villages. */
  private syncBadges(): void {
    const S = this.g.s;
    if (S.sandbox) return;
    const grew = mergeBadges(this.badges, cleanBadges(S.achievements));
    mergeBadges(S.achievements, this.badges);
    if (grew) this.storeBadges();
  }

  private storeBadges(): void {
    if (!this.lock.lost) storeBadges(this.badges);
  }

  /** Canvas resolution: device pixels per CSS pixel, at most 2. */
  private dpr(): number { return Math.min(2, window.devicePixelRatio || 1); }

  /** Re-measures on DPR changes (e.g. moving the window to another screen), where no resize event comes. */
  private watchDpr(): void {
    if (typeof matchMedia !== 'function') return;
    matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`).addEventListener('change', () => { this.resize(); this.watchDpr(); }, { once: true });
  }

  /** Fits canvas and camera to the stage. With `smooth`, a change of panels only glides the view. */
  resize(smooth = true): void {
    // turned to a short landscape screen: the toasts make do with one slot
    if (this.toastQ.single !== lowLand()) this.renderToasts();
    const r = this.stage.getBoundingClientRect();
    this.hudRoom(r);
    const sized = this.r.resize(r.width, r.height, this.dpr());
    // the map must not slide away under a finger or a dragged road: wait until it is lifted
    this.refit = !sized && smooth && !!this.input?.busy;
    if (this.refit) return;
    if (this.g) this.syncBounds();
    const moved = this.cam.setViewport(r.width, r.height, this.panels(r), smooth && !sized && !this.settings.reducedMotion);
    // turned with the inspector open, the panel moved (sheet or side panel); new panels (the dock of
    // the line tool) re-fit the map and end a pan that kept the selection clear: keep it out from under the panel
    if ((sized || moved) && this.inspected) this.revealSelection();
    // a resized canvas is blank: draw now, before the browser shows it
    if (this.g) this.r.frame(performance.now() / 1000, 0);
  }

  /**
   * The room the floating header and tool dock take at the top and the bottom of the stage, the
   * width of the controls, and the bottom of the open goals panel, for the panels and toasts on the
   * map (--hud-t, --hud-b, --ctrl-w, --goals-b in the CSS). Only panels deeper in the page move, so
   * an observer may call this.
   */
  private hudRoom(stage: DOMRect): void {
    const app = $('app'), goals = $<HTMLDetailsElement>('goals'), vars: [string, number][] = [
      ['--hud-t', this.header.getBoundingClientRect().bottom - stage.top],
      ['--hud-b', stage.bottom - this.dockTop()],
      ['--ctrl-w', this.header.querySelector('.ctrl')!.getBoundingClientRect().width],
      ['--goals-b', goals.open ? goals.getBoundingClientRect().bottom - stage.top : 0],
    ];
    for (const [k, v] of vars) if (app.style.getPropertyValue(k) !== `${Math.ceil(v)}px`) app.style.setProperty(k, `${Math.ceil(v)}px`);
  }

  /** Top edge of the tool dock, or of the Werkhof tag that sits on it in the Dorfjahr. */
  private dockTop(): number {
    const tag = $('d-tag'), top = $('tools').getBoundingClientRect().top;
    return tag.hidden ? top : Math.min(top, tag.getBoundingClientRect().top);
  }

  /** Dorfjahr: the camera fits and keeps to the part of the map out of the fog; the classic modes show all of it. */
  private syncBounds(): void {
    const b = this.g.year ? this.g.s.yr?.bounds : undefined;
    this.cam.setBounds(b ? { x0: b[0] * T, y0: b[1] * T, x1: (b[2] + 1) * T, y1: (b[3] + 1) * T } : null, !this.settings.reducedMotion);
  }

  /** Panels floating over the map that the camera fit keeps clear. */
  private panels(stage: DOMRect): Panels {
    const box = (el: HTMLElement): Box => {
      const b = el.getBoundingClientRect();
      return { x0: Math.round(b.left - stage.left), y0: Math.round(b.top - stage.top), x1: Math.round(b.right - stage.left), y1: Math.round(b.bottom - stage.top) };
    };
    const goals = $<HTMLDetailsElement>('goals');
    // wide screens dock the open goals panel; elsewhere only its summary row stays on the map
    const docked = stage.width >= 900 && stage.width > stage.height && goals.open && !lowLand();
    const tut = $('tutorial'), S = this.g?.s;
    const folded = this.stage.classList.contains('insp') && phone();
    if (!S || S.tutorial < 0 || S.sandbox) this.tutBox = this.tutShown = null;
    else if (!tut.hidden) {
      // phones fold the tutorial into a pill while the inspector is open; the fit keeps clear of the
      // unfolded panel, so measure it unfolded (in the same task: nothing is painted in between, and
      // the observers only see the final size). A rotation then fits to this orientation's panel.
      if (folded) this.stage.classList.remove('insp');
      this.tutShown = box(tut);
      this.tutBox = this.tallest(tut, this.tutShown, stage.height);
      if (folded) this.stage.classList.add('insp');
    }
    // the town entrance and the start street should not end up under a panel. While the coach of the
    // Dorfjahr talks, these are instead what it talks about: the homes without a street and the
    // destination of their quarter (its first step asks for that street), then the destinations with
    // their slip boards. For those the map may move up under the header (the entrance too, for a
    // while) and shrink a little, as a small phone's coach card takes much of the screen
    const spot = (x: number, y: number, m: number): Box => ({ x0: (x - m) * T, y0: (y - m) * T, x1: (x + 1 + m) * T, y1: (y + 1 + m) * T });
    const gate = this.g?.gate(), coach = !!S && !!this.g?.year && !!this.tutBox && S.tutorial >= 0;
    let focus: Box[] = [];
    if (coach) {
      const homes = S.tutorial === 0 ? S.b.filter((b) => b.t === 'house' && b.q >= 0 && b.door < 0) : [];
      const qs = new Set(homes.map((b) => b.q));
      focus = [...homes, ...S.b.filter((b) => b.t !== 'house' && b.q >= 0 && (S.tutorial > 0 || qs.has(b.q)))].map((b) => spot(b.x, b.y, 0));
    } else if (S) focus = [spot(S.start[0], S.start[1], 1), ...(gate ? [spot(gate.x, gate.y, 0)] : [])];
    // the header's notes, the zoom buttons, and the dock with the Werkhof tag on it as one panel, so
    // both are kept clear the same way (a hidden tag or zoom measures empty and is left out). The zoom
    // buttons only in the Dorfjahr, where the Nebelmeer fills the room they free: the classic modes
    // keep the 2.0 framing, the map running under them to the screen edge
    const dock = box($('tools')), tag = box($('d-tag')), shelf = tag.x1 > tag.x0 && tag.y1 > tag.y0
      ? { x0: Math.min(dock.x0, tag.x0), y0: Math.min(dock.y0, tag.y0), x1: Math.max(dock.x1, tag.x1), y1: Math.max(dock.y1, tag.y1) } : dock;
    const hud = [...[...this.header.querySelectorAll<HTMLElement>('.brand, .stats, .ctrl')].map(box), shelf, ...(this.g?.year ? [box($('zoom'))] : [])];
    return {
      need: [box(docked ? goals : $('g-sum')), ...hud], nice: this.tutBox ? [this.tutBox] : [], shown: this.tutShown ? [this.tutShown] : [],
      focus, focusCost: coach ? COACH_FOCUS_COST : undefined, lift: coach,
    };
  }

  /**
   * The tutorial panel as tall as its longest step, so the camera fit stays the same from
   * step to step. Measured once per language, town, width and font state.
   */
  private tallest(el: HTMLElement, b: Box, stageH: number): Box {
    const p = el.querySelector('p'), town = this.g.s.town, steps = this.tutSteps();
    const key = `${getLang()}|${town}|${steps.key}|${b.x1 - b.x0}|${document.fonts?.status ?? ''}`;
    if (p && key !== this.tutTall.key) {
      // try every step's text, with a «Next» button in the bar as some steps have one
      const keep = p.innerHTML, bar = el.querySelector('.tb div');
      let next: HTMLElement | null = null;
      if (bar && !el.querySelector('[data-t=next]')) {
        next = document.createElement('button');
        next.className = 'btn primary';
        next.textContent = tt(steps.next);
        bar.append(next);
      }
      let h = 0;
      for (let k = 0; k < steps.done.length; k++) {
        p.innerHTML = t(hintKey(steps.key + k), { town });
        h = Math.max(h, el.getBoundingClientRect().height);
      }
      p.innerHTML = keep;
      next?.remove();
      this.tutTall = { key, h: Math.round(h) };
    }
    const h = Math.max(this.tutTall.h, b.y1 - b.y0);
    // grow away from the screen edge the panel sits on
    return b.y0 > stageH - b.y1 ? { ...b, y0: b.y1 - h } : { ...b, y1: b.y0 + h };
  }

  /** The Nebelmeer follows the page's colour scheme (data-theme, else the system setting), also when it changes. */
  private watchScheme(): void {
    const mq = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null;
    const apply = () => {
      const th = document.documentElement.dataset.theme;
      this.r.opts.dark = th === 'dark' || (th !== 'light' && !!mq?.matches);
    };
    apply();
    mq?.addEventListener?.('change', apply);
  }

  applyMotion(): void {
    document.documentElement.classList.toggle('reduce-motion', this.settings.reducedMotion);
    if (this.r) this.r.opts.reducedMotion = this.settings.reducedMotion;
  }

  // ------------------------------------------------------------------ events
  private onEvent(e: GameEvent): void {
    this.r.onEvent(e);
    switch (e.type) {
      case 'toast': {
        const p = { ...(e.params ?? {}) };
        if (typeof p.shop === 'string') p.shop = cap(tt('the.' + p.shop, { count: 1 }));
        // these answer something the player just tried (no money, a house in the way, ...)
        this.toast(tt(e.key, p), e.ms, 'now');
        break;
      }
      case 'sfx': if (e.name !== this.hush) this.audio.sfx(e.name); break;
      case 'season': this.toast(tt('toast.season', { season: tt('season.' + e.season), town: this.g.s.town })); break;
      case 'level': {
        // a new day of the Dorfjahr is no level and brings no francs: only the new place is news
        if (this.g.year) {
          if (e.added) this.toast(tt('toast.opened', { shop: cap(tt('the.' + e.added, { count: 1 })) }), 5000);
        } else {
          // sandbox has everything unlocked already, so it only announces the new shop;
          // the farm shop is not always across the water
          const sb = this.g.s.sandbox;
          const lvKey = e.level === 3 && e.across === false ? 'toast.level.3near' : 'toast.level.' + e.level;
          const base = e.level <= LAST_DEF_LEVEL && !sb ? tt(lvKey)
            : e.added === 'work' ? tt('toast.levelWork', { n: e.level })
              : e.added ? tt('toast.level.n', { n: e.level, shop: tt('svc.' + e.added) }) : tt('toast.levelPlain', { n: e.level });
          this.toast(sb ? base : `${base} ${tt('toast.bonus', { n: money(LEVEL_BONUS) })}`, 6500);
        }
        this.hasProgress = true;
        this.refreshTools();
        this.save();
        break;
      }
      case 'achievement':
        // the badges of the year's end are listed in the Dorfchronik rather than laid over its buttons
        if (!(this.chronicleDue() && ACHIEVEMENTS.some((a) => a.id === e.id && a.year))) this.toast(tt('toast.achievement', { name: tt('ach.' + e.id) }), 4500);
        if (!this.badges[e.id]) { this.badges[e.id] = this.g.s.achievements[e.id] || 1; this.storeBadges(); }
        break;
      // a Dorfjahr heart (a filled order) carries no francs but is progress all the same
      case 'heart': if (e.pay !== 0 || this.g.year) this.hasProgress = true; break;
      case 'quest': {
        const q = e.q, house = q.b >= 0 ? this.g.s.b[q.b] : undefined;
        const what = tt('quest.' + q.k, { n: num(q.target), name: house?.n ?? '' });
        const fresh = !e.done && this.g.s.quests.includes(q);
        this.toast(tt(e.done ? 'toast.questDone' : fresh ? 'toast.questNew' : 'toast.questGone', { what, n: money(q.reward) }), e.done || fresh ? 5500 : 3500);
        break;
      }
      case 'mission': this.missionEnd(e.done, e.stars); break;
      // the Dorfjahr: orders, the Baugespann, quarters, Ruhetage, the Werkhof and the town meeting
      case 'pin': this.audio.sfx('slip'); break;
      case 'stake': this.toast(tt('toast.stake', { shop: tt('the.' + e.t, { count: 1 }), quarter: tt('q.' + e.q) }), 5500); break;
      case 'quarter': this.toast(tt('toast.quarter', { quarter: tt('q.' + e.q) }), 6500); break;
      case 'rest': {
        const at = tt('at.' + this.g.s.b[e.b].t);
        this.toast(e.lost > 0 ? tt('toast.rest', { at, count: e.lost }) : tt('toast.rest0', { at }), 6000);
        break;
      }
      case 'grant': if (e.why === 'cross') this.toast(tt('toast.cross', { n: num(e.n), piece: tt('inv.' + e.item) }), 6000); break;
      // a slip the village took without asking (the meeting waited too long): a ballot still open goes away
      case 'voted':
        if (!e.auto) break;
        if (this.dlg.querySelector('.ballots')) this.closeDialog();
        this.toast(this.votedText(e.item, e.n), 4500);
        break;
      case 'vote': this.yearDue(); break;
      // a whole year may be the best on this map so far; the chronicle opens with the next HUD
      // update, once the year's badges (given right after this event) are in
      case 'yearEnd': if (!e.early) storeRecord(this.recordKey(), this.g.s.trips); break;
      // the map must not grow away under a finger or a dragged road: the loop refits once it is lifted
      case 'bounds': if (this.input?.busy) this.refit = true; else this.syncBounds(); break;
      case 'event': {
        const b = e.k === 'festival' ? this.g.s.b[e.at] : undefined;
        this.toast(tt(`toast.event.${e.k}.${e.start ? 'on' : 'off'}`, { shop: b ? tt('svc.' + b.t) : '' }), 5000);
        break;
      }
      case 'day': {
        // a short summary of yesterday: how people got around
        const d = this.g.s.stats.days[this.g.s.stats.days.length - 1];
        if (d?.modes && d.trips >= 10 && (d.modes.walk + d.modes.bus + d.modes.train) > 0) {
          const share = Math.round(((d.trips - d.modes.car) * 100) / Math.max(1, d.modes.car + d.modes.walk + d.modes.bus + d.modes.train));
          this.toast(tt('toast.daySum', { n: d.trips, pct: pct(Math.max(0, share)) }), 4000, 'low');
        }
        break;
      }
      default: break;
    }
  }

  /** A mission ended: stars are kept per browser; a page shows how it went. */
  private missionEnd(done: boolean, stars: number): void {
    const m = this.g.s.mission, def = m ? missionDef(m.id) : undefined;
    if (!def) return;
    if (done) {
      const best = this.missionStars();
      if ((best[def.id] ?? 0) < stars) { best[def.id] = stars; if (!this.lock.lost) write(MISSION_KEY, JSON.stringify(best)); }
    }
    this.save();
    const k = MISSIONS.findIndex((x) => x.id === def.id), next = MISSIONS[k + 1];
    const starRow = `<p class="stars" role="img" aria-label="${esc(tt('mission.starsAria', { count: stars }))}">${[0, 1, 2].map((q) => `<span class="${q < stars ? 'on' : ''}">${ICON.star}</span>`).join('')}</p>`;
    this.openDialog(`
      <h2>${t(done ? 'mission.done' : 'mission.failed', { name: t('mission.' + def.id) })}</h2>
      ${done ? starRow : ''}
      <p>${t(done ? 'mission.doneD' : 'mission.failedD')}</p>
      ${done ? `<ul class="small">${[t('mission.star1'), t('mission.star2', { n: Math.floor(def.days * 0.6) }), t('mission.star3', { n: money(def.budget) })].map((x, q) => `<li>${q < stars ? '★' : '☆'} ${x}</li>`).join('')}</ul>` : ''}
      <div class="btns">${done && next ? `<button class="btn primary" type="button" data-primary data-a="next">${t('mission.next')}</button>` : ''}${done ? '' : `<button class="btn primary" type="button" data-primary data-a="again">${t('mission.again')}</button>`}<button class="btn" type="button" data-a="list">${t('menu.missions')}</button><button class="btn" type="button" data-a="stay">${t('mission.stay')}</button></div>`, (root) => {
      root.querySelector('[data-a=next]')?.addEventListener('click', () => next && this.startMission(next));
      root.querySelector('[data-a=again]')?.addEventListener('click', () => this.startMission(def));
      root.querySelector('[data-a=list]')!.addEventListener('click', () => this.openMissions());
      root.querySelector('[data-a=stay]')!.addEventListener('click', () => this.closeDialog());
    }, { small: true });
  }

  /** Best stars per mission in this browser. */
  private missionStars(): Record<string, number> {
    try {
      const v = JSON.parse(read(MISSION_KEY) ?? '{}') as unknown;
      if (!v || typeof v !== 'object') return {};
      const out: Record<string, number> = {};
      for (const [k, n] of Object.entries(v as Record<string, unknown>)) if (typeof n === 'number' && n >= 1 && n <= 3) out[k] = Math.floor(n);
      return out;
    } catch { return {}; }
  }

  private startMission(def: MissionDef): void {
    const g = createGame({ mapType: def.map, size: def.size, sandbox: false, seed: def.seed, portrait: this.portrait() });
    setupMission(g, def);
    this.keepPrevious();
    this.input.cameraMoved = false;
    this.swapIn(g, false, false);
    this.toast(tt('toast.mission', { name: tt('mission.' + def.id), n: def.days }), 6000, 'now');
  }

  openMissions(): void {
    const best = this.missionStars(), keep = this.worthKeeping(), S = this.g.s;
    const stars = (n: number) => `<span class="stars sm" role="img" aria-label="${esc(tt('mission.starsAria', { count: n }))}">${[0, 1, 2].map((q) => `<span class="${q < n ? 'on' : ''}">${ICON.star}</span>`).join('')}</span>`;
    this.openDialog(`
      <h2>${t('menu.missions')}</h2>
      <p class="small">${t('mission.lead')}</p>
      ${keep && !S.mission ? `<p class="warnbox">${t('mission.replace', { town: S.town })}</p>` : ''}
      <div class="missions">${MISSIONS.map((m, k) => `<div class="mcard"><div><b>${k + 1}. ${t('mission.' + m.id)}</b>${stars(best[m.id] ?? 0)}<span class="small">${t('mission.' + m.id + '.d')}</span><span class="small mg">${m.goals.map((x) => t('goal.' + x.k, { n: num(x.n) })).join(' · ')} · ${t('mission.daysN', { n: m.days })}</span></div><button class="btn" type="button" data-m="${m.id}"${k === 0 ? ' data-focus' : ''}>${t('mission.play')}</button></div>`).join('')}</div>
      <div class="btns"><button class="btn primary" type="button" data-a="back">${t('btn.back')}</button></div>`, (root) => {
      for (const b of root.querySelectorAll<HTMLButtonElement>('[data-m]')) {
        b.addEventListener('click', () => { const def = missionDef(b.dataset.m!); if (def) this.startMission(def); });
      }
      root.querySelector('[data-a=back]')!.addEventListener('click', () => this.openMenu());
    }, { small: true });
  }

  /** Shows a message for `ms`. Game news queues up instead of replacing each other; see ToastPrio. */
  toast(msg: string, ms = 3400, prio: ToastPrio = 'normal'): void {
    // nothing new behind the error screen (the toasts are a live region)
    if (fatalShown) return;
    this.toastQ.single = lowLand();
    this.toastQ.push(msg, ms, performance.now(), prio);
    this.renderToasts();
  }

  private renderToasts(): void {
    const q = this.toastQ, now = performance.now();
    q.single = lowLand();
    q.update(now);
    const live = new Set(q.visible.map((x) => x.id));
    for (const [id, el] of this.toastEls) {
      if (live.has(id)) continue;
      this.toastEls.delete(id);
      el.classList.remove('show');
      setTimeout(() => { el.remove(); this.reserveToasts(); }, 260);
    }
    for (const x of q.visible) {
      if (this.toastEls.has(x.id)) continue;
      const el = document.createElement('div');
      el.className = 'toast';
      el.textContent = x.msg;
      this.toastBox.append(el);
      this.toastEls.set(x.id, el);
      void el.offsetWidth; // start the fade-in from the hidden state
      el.classList.add('show');
    }
    this.reserveToasts();
    clearTimeout(this.toastTimer);
    const next = q.nextChange();
    if (next !== null) this.toastTimer = window.setTimeout(() => this.renderToasts(), Math.max(0, next - now) + 10);
  }

  /** Tells screen readers something without showing it (uses the toast live region). */
  announce(msg: string): void {
    if (fatalShown) return;
    this.toastBox.querySelector(':scope > .sr')?.remove();
    const el = document.createElement('div');
    el.className = 'sr';
    el.textContent = msg;
    this.toastBox.append(el);
    clearTimeout(this.srTimer);
    this.srTimer = window.setTimeout(() => el.remove(), 7000);
  }

  /** While a dialog is open the toasts live inside it: the top layer would cover them, and the page behind is inert. */
  private placeToasts(): void {
    const host = this.dlg.open ? this.dlg : this.stage;
    if (this.toastBox.parentElement !== host) host.append(this.toastBox);
    this.reserveToasts();
  }

  /**
   * Inside a dialog the toasts sit at the bottom of the screen. Where they overlap the dialog, its content
   * gets that much room below, so the last buttons can scroll clear of them (--toasts, see the CSS).
   * Called whenever toasts come or go or the dialog changes; never from a ResizeObserver, since it
   * resizes the dialog (an observer loop error would bring up the error screen).
   */
  private reserveToasts(): void {
    const d = this.dlg, box = this.toastBox, top = d.scrollTop;
    // measure the dialog without the room it has now (nothing is painted in between)
    d.style.removeProperty('--toasts');
    if (!d.open || box.parentElement !== d || !box.offsetHeight) return;
    const over = d.getBoundingClientRect().bottom - box.getBoundingClientRect().top;
    if (over <= 0) return;
    d.style.setProperty('--toasts', `${Math.ceil(over) + 8}px`);
    d.scrollTop = top;
  }

  /** Moves focus only where the embedding frame allows it, without scrolling. */
  focusEl(el: HTMLElement | null | undefined): void {
    if (el && focusAllowed()) el.focus({ preventScroll: true });
  }

  // ------------------------------------------------------------------ chrome
  private buildChrome(): void {
    $('i-coin').innerHTML = ICON.coin;
    $('i-heart').innerHTML = ICON.heart;
    $('i-rest').innerHTML = ICON.rest;
    $('b-menu').innerHTML = ICON.menu;
    $('b-heat').innerHTML = ICON.heat;
    $('b-zin').innerHTML = ICON.zoomIn;
    $('b-zout').innerHTML = ICON.zoomOut;
    $('b-fit').innerHTML = ICON.fit;
    $('b-pause').addEventListener('click', () => this.setPaused(!this.paused));
    $('b-speed').addEventListener('click', () => this.setSpeed((this.speed % 3) + 1));
    $('b-heat').addEventListener('click', () => this.toggleHeat());
    $('b-sound').addEventListener('click', () => {
      this.audio.unlock();
      this.settings.muted = !this.settings.muted;
      this.applyAudio();
      saveSettings(this.settings);
    });
    $('b-menu').addEventListener('click', () => this.openMenu());
    $('b-zin').addEventListener('click', () => this.zoomCenter(1.35));
    $('b-zout').addEventListener('click', () => this.zoomCenter(1 / 1.35));
    $('b-fit').addEventListener('click', () => this.cam.fit());
    $('c-time').addEventListener('click', () => this.openStats());
    $('c-year').addEventListener('click', () => this.openStats());
    $('c-level').addEventListener('click', () => { const g = $<HTMLDetailsElement>('goals'); g.open = !g.open; });
    this.buildTools();
    this.applyStaticTexts();
    this.applyAudio();
    this.setPaused(false);
  }

  /** Undo the last building step (ends any drag first so it can't keep building from removed tiles). */
  undo(): void {
    this.input.cancelDrag();
    this.g.undo();
  }

  zoomCenter(f: number): void {
    this.cam.zoomAt(this.cam.W / 2, this.cam.H / 2, f);
    this.input.cameraMoved = true;
  }

  private buildTools(): void {
    const row = $('tool-row');
    // the short label (phones) is only visual: the full name is the accessible name, price and tip describe it
    const btn = (k: Tool) => `<button class="tool" type="button" data-tool="${k}"${GROUP_OF[k] ? ` data-group="${GROUP_OF[k]}"` : ''} aria-label="${esc(tt('tool.' + k))}" aria-describedby="cost-${k} tip-${k}" aria-keyshortcuts="${TOOL_KEYS[k].toUpperCase() === TOOL_KEYS[k] ? TOOL_KEYS[k] : TOOL_KEYS[k].toUpperCase()}">${ICON[k]}<span>${esc(tt('tool.' + k))}</span><span class="s">${esc(tt('tool.' + k + '.s'))}</span><small id="cost-${k}"></small><span id="tip-${k}" hidden>${esc(tt('tool.' + k + '.tip'))}</span><span class="cnt" aria-hidden="true" hidden></span></button>`;
    // Dorfjahr: the dock is the Werkhof; a tag on it names it and holds the loose bridge and tunnel pieces
    const piece = (id: string, ico: keyof typeof ICON) => `<span class="inv" id="${id}" role="img" hidden>${ICON[ico]}<b></b></span>`;
    let html = `<span class="dock-tag" id="d-tag" hidden><span class="dock-label" id="d-label"></span>${piece('d-bridge', 'bridgePiece')}${piece('d-tunnel', 'tunnelPiece')}</span>`
      + '<button class="tool grp" type="button" id="b-grp"></button>', last: Group | undefined;
    for (const k of TOOLS) {
      const gr = GROUP_OF[k];
      if (last && gr !== last) html += '<span class="sep" aria-hidden="true"></span>';
      last = gr;
      html += btn(k);
    }
    row.innerHTML = html
      + `<span class="gap"></span><button class="tool" type="button" id="b-undo" aria-label="${esc(tt('tool.undo'))}" aria-keyshortcuts="${isMac() ? 'Meta+Z' : 'Control+Z'}">${ICON.undo}<span>${esc(tt('tool.undo'))}</span><span class="s">${esc(tt('tool.undo.s'))}</span><small>${touchUI() ? '' : esc(undoKey())}</small></button>`;
    for (const b of row.querySelectorAll<HTMLButtonElement>('.tool[data-tool]')) {
      b.addEventListener('click', () => { this.audio.unlock(); this.setTool(b.dataset.tool as Tool); });
    }
    $('b-undo').addEventListener('click', () => { this.audio.unlock(); this.undo(); });
    $('b-grp').addEventListener('click', () => {
      this.audio.unlock();
      this.audio.sfx('click');
      // groups without a tool on the dock (a young Dorfjahr) are skipped
      const shown = GROUPS.filter((gr) => TOOLS.some((k) => GROUP_OF[k] === gr && this.onDock(k)));
      this.setGroup(shown[(shown.indexOf(this.group) + 1) % shown.length] ?? 'roads');
    });
    this.setGroup(this.group);
  }

  /** The Dorfjahr leaves tools off the dock until the Werkhof has had pieces for them. */
  private onDock(k: Tool): boolean {
    return !this.g.year || this.g.unlocked(k);
  }

  /** The tool group shown on narrow screens. */
  private group: Group = 'roads';
  private setGroup(gr: Group): void {
    this.group = gr;
    this.dockGroups();
    const b = $('b-grp'), label = tt('tool.group', { group: tt('grp.' + gr) });
    b.innerHTML = `${ICON[GROUP_ICON[gr]]}<span class="s">${esc(tt('grp.' + gr))}</span><small>${esc(tt('grp.more'))}</small>`;
    b.setAttribute('aria-label', label);
    b.title = label;
  }

  /** Narrow screens show one group of tools at a time, unless a young Dorfjahr has so few on the dock that all of them fit. */
  private dockGroups(): void {
    const few = !!this.g && TOOLS.filter((k) => GROUP_OF[k] && this.onDock(k)).length <= FEW_TOOLS;
    $('tools').dataset.g = few ? 'all' : this.group;
  }

  private applyStaticTexts(): void {
    const set = (id: string, key: string) => { const el = $(id); el.title = tt(key); el.setAttribute('aria-label', tt(key)); };
    set('b-heat', 'btn.heat');
    set('b-menu', 'btn.menu');
    set('b-zin', 'btn.zoomIn');
    set('b-zout', 'btn.zoomOut');
    set('b-fit', 'btn.fit');
    // these show values: hud() and setSpeed() put them into the accessible name; the loop marks the faster nights
    this.fastNight = null;
    $('c-time').title = tt('hud.clock');
    $('c-level').title = tt('hud.levelTip');
    $('c-money').title = tt('hud.money');
    $('l-money').textContent = tt('hud.money');
    this.setSpeed(this.speed);
    $('tools').setAttribute('aria-label', tt('a11y.tools'));
    $('d-label').textContent = tt('dock.werkhof');
    this.toolTips();
    $('b-undo').title = tt('tool.undo.tip', { key: undoKey() });
    // the Jahresband's marks and the dock's labels are in the language too
    this.bandKeys = [];
    this.dockKey = '';
  }

  /** Tool tips; in the Dorfjahr the eraser gives pieces back to the Werkhof instead of money. */
  private toolTips(): void {
    for (const b of document.querySelectorAll<HTMLButtonElement>('.tool[data-tool]')) {
      const k = b.dataset.tool, tip = tt(k === 'erase' && this.g?.year ? 'tool.erase.year' : `tool.${k}.tip`);
      b.title = tip;
      $(`tip-${k}`).textContent = tip;
    }
  }

  /** Shows the HUD of the mode: the Dorfjahr's date, hearts and Werkhof, or the classic money, mood and level. */
  private applyMode(): void {
    const year = this.g.year;
    $('app').dataset.mode = this.g.s.mode;
    for (const id of ['c-year', 'c-hearts']) $(id).hidden = !year;
    for (const id of ['c-money', 'c-mood', 'c-level']) $(id).hidden = year;
    if (!year) $('c-rest').hidden = true;
    // twelve cells, once per game; hud() fills them in
    $('yr-band').innerHTML = year ? '<i></i>'.repeat(YEAR.days) : '';
    this.bandKeys = [];
    this.dockKey = '';
    // a new game's Werkhof is no gift: the counts only pop when pieces arrive in this game
    for (const c of document.querySelectorAll<HTMLElement>('.tool>.cnt')) delete c.dataset.inv;
    this.toolTips();
  }

  setTool(k: Tool): void {
    if (!this.g.unlocked(k)) {
      // the Dorfjahr has no levels: the Werkhof has never had such pieces
      this.toast(this.g.year ? tt('toast.werkhof.' + (TOOL_PIECE[k] ?? 'bus')) : tt('toast.locked.' + k, { n: UNLOCK[k] }), undefined, 'now');
      this.audio.sfx('error');
      return;
    }
    const was = this.tool;
    this.tool = k;
    const gr = GROUP_OF[k];
    if (gr && gr !== this.group) this.setGroup(gr);
    this.audio.sfx('click');
    this.refreshTools();
    this.r.lines.show = k === 'line';
    if (k === 'line' && was !== 'line') {
      this.inspect({ kind: 'lines' });
      if (!this.g.s.stop.some((x) => x > 0)) this.toast(tt('toast.lineNoStops'), 5000, 'now');
    } else if (k !== 'line' && was === 'line') {
      this.dropDraft();
      if (this.inspected?.kind === 'lines') this.closeInspector();
    }
  }

  refreshTools(): void {
    if (!this.g) return;
    const g = this.g, S = g.s, year = g.year;
    for (const b of document.querySelectorAll<HTMLButtonElement>('.tool[data-tool]')) {
      const k = b.dataset.tool as Tool, ok = g.unlocked(k), on = k === this.tool;
      b.hidden = !this.onDock(k);
      b.classList.toggle('on', on);
      setAttr(b, 'aria-pressed', String(on));
      // Dorfjahr: the tile counts the pieces left in the Werkhof
      const piece = year ? this.toolPiece(k) : null, cnt = b.querySelector<HTMLElement>('.cnt')!, n = piece ? g.free(piece) : 0;
      cnt.hidden = !piece;
      if (piece && cnt.textContent !== String(n)) cnt.textContent = String(n);
      cnt.classList.toggle('zero', !!piece && n <= 0);
      // pieces granted (by the town meeting, the day's road pieces or a crossing): the count gives a little hop
      const total = piece && S.yr ? S.yr.inv[piece] : 0, was = cnt.dataset.inv;
      if (was !== undefined && total > Number(was) && !this.settings.reducedMotion) {
        cnt.classList.remove('up'); void cnt.offsetWidth; cnt.classList.add('up');
        cnt.addEventListener('animationend', () => cnt.classList.remove('up'), { once: true });
      }
      cnt.dataset.inv = String(total);
      setAttr(b, 'aria-label', piece ? tt('tool.count', { tool: tt('tool.' + k), n: num(n) }) : tt('tool.' + k));
      const cost = toolCost(k);
      const poor = ok && !S.sandbox && !year && cost > S.money;
      b.classList.toggle('lock', !ok);
      b.classList.toggle('poor', poor);
      const sm = b.querySelector('small')!;
      // the Dorfjahr pays with pieces, not money: the counts say it all
      if (year) { sm.textContent = ''; continue; }
      // the long and short forms; phones show the short one
      const long = !ok ? tt('cost.locked', { n: UNLOCK[k] }) : S.sandbox ? tt('cost.free')
        : k === 'erase' ? tt('cost.erase', { n: money(COST.clearTree) }) : tt('cost', { n: money(cost) });
      // phones: the eraser shows just the tree price («Baum CHF 2» does not fit its slot)
      const short = !ok ? tt('cost.lockedShort', { n: UNLOCK[k] })
        : k === 'erase' && !S.sandbox ? tt('cost', { n: money(COST.clearTree) }) : long;
      // one text when both forms agree; otherwise screen readers get the long form (it is the tool's description)
      const forms = short === long ? `<span class="lg sh">${esc(long)}</span>` : `<span class="lg">${esc(long)}</span><span class="sh" aria-hidden="true">${esc(short)}</span>`;
      const html = forms + (poor ? `<span class="sr"> · ${esc(tt('tip.poor'))}</span>` : '');
      if (sm.innerHTML !== html) sm.innerHTML = html;
    }
    // the Dorfjahr's dock is the Werkhof: its tag, with loose bridge and tunnel pieces once it has had some
    $('d-tag').hidden = !year;
    for (const [id, k] of [['d-bridge', 'bridge'], ['d-tunnel', 'tunnel']] as const) {
      const el = $(id), total = S.yr && year ? S.yr.inv[k] : 0;
      el.hidden = total <= 0;
      if (total <= 0) continue;
      const n = g.free(k);
      el.classList.toggle('zero', n <= 0);
      const label = tt('goals.invRow', { item: cap(tt('inv.' + k)), free: num(n), total: num(total) });
      el.querySelector('b')!.textContent = num(n);
      setAttr(el, 'aria-label', label);
      el.title = label;
    }
    // a divider only after a group with a tool on the dock; a narrow screen's group must have one too
    let seen = false;
    for (const el of $('tool-row').children as HTMLCollectionOf<HTMLElement>) {
      if (el.classList.contains('sep')) { el.hidden = !seen; seen = false; } else if (el.dataset.tool && !el.hidden) seen = true;
    }
    if (!TOOLS.some((k) => GROUP_OF[k] === this.group && this.onDock(k))) this.setGroup('roads');
    else this.dockGroups();
  }

  /** Dorfjahr: the Werkhof piece the tool's tile counts, if it has one. */
  private toolPiece(k: Tool): InvKey | null {
    const inv = this.g.s.yr?.inv;
    if (k === 'line' && inv && inv.bus <= 0 && inv.train > 0) return 'train';
    return TOOL_PIECE[k] ?? null;
  }

  setPaused(p: boolean): void {
    this.paused = p;
    const b = $('b-pause');
    b.innerHTML = p ? ICON.play : ICON.pause;
    // a toggle keeps one name; aria-pressed tells whether the game is paused
    b.setAttribute('aria-label', tt('btn.pause'));
    b.setAttribute('aria-pressed', String(p));
    // the tooltip says what a click does now; screen readers get only the key as description
    b.title = tt(p ? 'btn.playTip' : 'btn.pauseTip');
    b.setAttribute('aria-description', tt('btn.pauseKey'));
  }

  setSpeed(s: number): void {
    this.speed = s;
    this.paintSpeed();
  }

  private showNight(on: boolean): void {
    this.fastNight = on;
    this.paintSpeed();
  }

  /**
   * The speed button shows the speed the clock runs at: while the night runs faster, that speed with a
   * moon. Its accessible name keeps the chosen speed; the title tells about the night.
   */
  private paintSpeed(): void {
    const b = $('b-speed'), s = this.speed, on = !!this.fastNight;
    b.innerHTML = on ? `<i class="nm">${ICON.moon}</i>${Math.min(NIGHT_FAST.cap, s * NIGHT_FAST.mul)}×` : `${s}×`;
    b.classList.toggle('night', on);
    b.setAttribute('aria-label', `${tt('btn.speed')} ${s}×`);
    b.title = tt(on ? 'btn.nightFast' : 'btn.speed');
  }

  toggleHeat(): void {
    this.r.opts.showHeat = !this.r.opts.showHeat;
    $('b-heat').setAttribute('aria-pressed', String(this.r.opts.showHeat));
  }

  applyAudio(): void {
    const s = this.settings;
    this.audio.setVolumes(s.music, s.sfx, s.muted);
    const b = $('b-sound');
    b.innerHTML = s.muted ? ICON.soundOff : ICON.soundOn;
    b.title = tt(s.muted ? 'btn.soundOff' : 'btn.soundOn');
    b.setAttribute('aria-label', b.title);
  }

  private hud(): void {
    const g = this.g, S = g.s, h = g.hour(), hh = Math.floor(h), mm = Math.floor((h - hh) * 6) * 10;
    const clock = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`, season = tt('season.' + g.season());
    $('t-clock').textContent = clock;
    $('t-day').textContent = tt('hud.day', { n: g.dayN(), season });
    setAttr($('c-time'), 'aria-label', tt('hud.timeAria', { clock, n: g.dayN(), season }));
    const night = g.dark() > 0.25;
    if (night !== this.lastNight) { this.lastNight = night; $('i-clock').innerHTML = night ? ICON.moon : ICON.sun; }
    $<HTMLButtonElement>('b-undo').disabled = !g.canUndo();
    if (g.year) { this.yearHud(g.yearStatus()); return; }
    const cm = $('c-money');
    if (S.money !== this.moneyShown) {
      if (S.money > this.moneyShown) { cm.classList.add('money-flash'); setTimeout(() => cm.classList.remove('money-flash'), 500); }
      this.moneyShown = S.money;
      $('t-money').textContent = S.sandbox ? tt('hud.unlimited') : tt('cost', { n: money(S.money) });
      cm.classList.toggle('money-low', !S.sandbox && S.money < COST.road);
      this.refreshTools();
      // six digits: narrow phones drop the coin icon to make room
      cm.classList.toggle('money-big', !S.sandbox && Math.abs(S.money) >= 100000);
    }
    const m = Math.round(S.mood), mb = $('m-mood');
    mb.style.width = `${Math.max(4, m)}%`;
    mb.style.background = m >= 60 ? 'var(--leaf)' : m >= MOOD_GROWTH ? 'var(--warn)' : 'var(--red)';
    const f = m >= 60 ? 'h' : m >= MOOD_GROWTH ? 'n' : 's';
    if (f !== this.lastFace) { this.lastFace = f; $('i-face').innerHTML = face(f); }
    const cmood = $('c-mood'), moodTxt = tt('hud.mood', { n: m });
    if (cmood.title !== moodTxt) { cmood.title = moodTxt; cmood.setAttribute('aria-label', moodTxt); }
    const a = tripsForLevel(S.level), b = tripsForLevel(S.level + 1);
    $('t-level').textContent = tt('hud.level', { n: S.level });
    setAttr($('c-level'), 'aria-label', tt('hud.levelAria', { n: S.level, a: Math.max(0, S.trips - a), b: b - a }));
    $('m-level').style.width = `${Math.max(0, Math.min(100, ((S.trips - a) / (b - a)) * 100))}%`;
    $('t-trips').textContent = `${Math.max(0, S.trips - a)}/${b - a}`;
  }

  /** The Dorfjahr chips: date and Jahresband, hearts, Ruhetage; and the Werkhof counts on the dock. */
  private yearHud(st: YearStatus): void {
    const season = tt('season.' + st.season), cy = $('c-year');
    $('t-date').textContent = tt('hud.day', { n: st.day, season });
    // from the second year on, the year comes first: the label ends with what a click does
    // and what comes next (the panel with it may be closed): the next destination, else the next quarter
    const next = st.nextStake ? tt('goals.nextStake', { shop: tt('svc.' + st.nextStake.t), n: st.nextStake.day })
      : st.nextQuarterDay !== null ? tt('goals.nextQuarter', { n: st.nextQuarterDay }) : '';
    const yearTxt = (st.yearN > 1 ? `${tt('hud.yearN', { n: st.yearN })} · ` : '') + tt('hud.year', { n: st.dayInYear, of: YEAR.days, season, next: next && ` ${next}.` });
    if (cy.title !== yearTxt) { cy.title = yearTxt; cy.setAttribute('aria-label', yearTxt); }
    const ch = $('c-hearts'), heartsTxt = tt('hud.hearts', { count: st.hearts });
    $('t-hearts').textContent = num(st.hearts);
    if (ch.title !== heartsTxt) { ch.title = heartsTxt; ch.setAttribute('aria-label', heartsTxt); }
    const cr = $('c-rest'), restTxt = tt('hud.rest', { count: st.rests });
    cr.hidden = !(st.rests > 0 || st.hard);
    cr.classList.toggle('hard', st.hard);
    $('t-rest').textContent = num(st.rests);
    setAttr(cr, 'aria-label', st.hard ? `${restTxt}. ${tt('hud.hard')}` : restTxt);
    cr.title = st.hard ? tt('hud.hard') : restTxt;
    this.paintBand(st);
    const dock = INV_KEYS.map((k) => `${st.free[k]}/${st.inv[k]}`).join();
    if (dock !== this.dockKey) { this.dockKey = dock; this.refreshTools(); }
  }

  /** Fills in the Jahresband: days gone, today (how far along), and the marks; each cell only when it changed. */
  private paintBand(st: YearStatus): void {
    const cells = $('yr-band').children as HTMLCollectionOf<HTMLElement>, shop = st.nextStake ? tt('svc.' + st.nextStake.t) : '';
    st.band.forEach((c, k) => {
      const el = cells[k], p = Math.round(c.p * 100);
      const key = `${c.season}|${c.done}|${c.now}|${p}|${c.vote}|${c.stake && shop}|${c.quarter}`;
      if (!el || this.bandKeys[k] === key) return;
      this.bandKeys[k] = key;
      el.className = `s${c.season}${c.done ? ' done' : ''}${c.now ? ' now' : ''}`;
      el.style.setProperty('--p', `${p}%`);
      // marks on the days to come; a day gone by keeps only a thin tick in the colour of the quarter it founded
      const q = c.quarter >= 0 ? `<b class="mk q" style="--qc:${QUARTER_COLORS[c.quarter]}" title="${esc(tt(c.done ? 'band.founded' : 'band.quarter', { quarter: tt('q.' + c.quarter) }))}"></b>` : '';
      el.innerHTML = c.done ? q : (c.vote ? `<b class="mk vote" title="${esc(tt('band.vote'))}"></b>` : '')
        + (c.stake && shop ? `<b class="mk stake" title="${esc(tt('band.stake', { shop }))}"></b>` : '') + q;
    });
  }

  private goals(): void {
    if (this.g.year) { this.yearGoals(); return; }
    const g = this.g, S = g.s, a = tripsForLevel(S.level), b = tripsForLevel(S.level + 1), st = g.status();
    const m = S.mission, def = m ? missionDef(m.id) : undefined, sum = $('g-sum');
    sum.textContent = def ? tt('goals.sumMission', { name: tt('mission.' + def.id), count: Math.max(0, Math.ceil(missionDaysLeft(g))) }) : tt('goals.sum', { n: S.level, a: num(Math.max(0, S.trips - a)), b: num(b - a) });
    // the Werkhof count of a Dorfjahr played before in this window does not carry over
    if (sum.dataset.warn) { sum.dataset.warn = ''; sum.removeAttribute('aria-label'); sum.removeAttribute('title'); }
    const li: [string, string][] = [];
    let top = '';
    if (def && m) {
      // the mission's goals with progress, then the usual hints
      const rows = def.goals.map((x) => {
        const v = Math.min(x.n, goalValue(g, x)), done = v >= x.n;
        return `<li class="goal${done ? ' done' : ''}"><span>${t('goal.' + x.k, { n: num(x.n) })}</span><b>${num(v)}/${num(x.n)}</b></li>`;
      }).join('');
      const state = m.done ? t('mission.doneShort', { count: m.stars }) : m.failed ? t('mission.failedShort') : t('mission.left', { count: Math.max(0, Math.ceil(missionDaysLeft(g))) });
      top = `<div class="mission"><p><b>${t('mission.' + def.id)}</b> · ${state}</p><ul class="goals">${rows}</ul><p class="small">${t('mission.budget', { a: money(m.spent), b: money(def.budget) })}</p></div>`;
    } else {
      // sandbox has everything unlocked, so its next level only brings a shop
      const nl = S.level + 1, next = nl > LAST_DEF_LEVEL ? 'next.n' : S.sandbox ? 'next.sb.' + nl : 'next.' + nl;
      li.push(['', t('goals.next', { what: tt(next) })]);
    }
    for (const q of S.quests) {
      const p = Math.min(q.target, questProgress(g, q)), house = q.b >= 0 ? S.b[q.b] : undefined;
      const left = q.until - g.dayN();
      li.push(['quest', `${t('quest.' + q.k, { n: num(q.target), name: house?.n ?? '' })} <b>${q.target > 1 ? `${num(p)}/${num(q.target)}` : p ? '✓' : ''}</b> <span class="rw">${t('quest.reward', { n: money(q.reward) })} · ${t(left > 0 ? 'quest.days' : 'quest.today', { count: left + 1 })}</span>`]);
    }
    for (const e of S.events) {
      const shop = e.k === 'festival' && S.b[e.at] ? tt('svc.' + S.b[e.at].t) : '';
      li.push(['event', t('event.' + e.k, { shop })]);
    }
    li.push(...doorWarnings(st));
    if (st.gate && st.gate.door < 0 && (S.level >= 2 || st.emptyShops)) li.push(['warn', t('warn.gate')]);
    if (st.shopsNoTruck.length) li.push(['warn', t('warn.truck', { count: st.shopsNoTruck.length, shops: shopList(st.shopsNoTruck) })]);
    if (st.emptyShops) li.push(['warn', t('warn.empty', { count: st.emptyShops })]);
    if (st.noPark.length) li.push(['warn', t('warn.noPark', { count: st.noPark.length })]);
    if (st.queues.length) li.push(['warn', t('warn.queues', { count: st.queues.length, shops: shopList(st.queues) })]);
    // low mood only stops growth in cozy mode, and only while there is room for more homes
    if (S.mood < MOOD_GROWTH) li.push(['warn', t(!S.sandbox && st.houses < houseCap(S.size, S.level) ? 'warn.mood' : 'warn.moodLow')]);
    if (st.houses >= MAX_HOUSES[S.size]) li.push(['', t('goals.full')]);
    li.push(['', t(S.sandbox ? 'hint.sandbox' : hintKey('hint.' + Math.min(7, S.level)))]);
    const w = def ? 0 : Math.max(0, Math.min(100, ((S.trips - a) / (b - a)) * 100));
    const html = `${def ? '' : `<span class="meter"><i style="width:${w}%"></i></span>`}${top}<p>${t('goals.hearts', { count: S.trips })} · ${t('goals.people', { count: st.population })}</p><ul>${li.map(([c, x]) => `<li class="${c}">${x}</li>`).join('')}</ul>`;
    const body = $('g-body');
    if (body.innerHTML !== html) body.innerHTML = html;
  }

  /** Dorfjahr goals: what the Werkhof holds, what comes next, and places nobody can reach. */
  private yearGoals(): void {
    const g = this.g, S = g.s, ys = g.yearStatus(), st = g.status();
    // the chips show day and hearts: the summary names what the panel holds, with a count of the places
    // nobody can reach yet (homes and destinations, not hint lines), said in words to screen readers;
    // none while the coach shows (its first step asks for exactly those streets)
    const warn = doorWarnings(st), sum = $('g-sum');
    const n = S.tutorial >= 0 ? 0 : st.shopsNoDoor.length + st.worksNoDoor.length + st.noDoor + st.lost;
    const label = n ? tt('goals.sumHints', { name: tt('dock.werkhof'), count: n }) : null;
    sum.textContent = tt('dock.werkhof');
    sum.dataset.warn = n ? String(n) : '';
    // in words for screen readers, and as a tooltip for the mouse: the count is places, not Werkhof stock
    if (sum.getAttribute('aria-label') !== label) {
      if (label) { sum.setAttribute('aria-label', label); sum.title = label; } else { sum.removeAttribute('aria-label'); sum.removeAttribute('title'); }
    }
    const stock = INV_KEYS.filter((k) => ys.inv[k] > 0)
      .map((k) => `<li>${t('goals.invRow', { item: cap(tt('inv.' + k)), free: num(ys.free[k]), total: num(ys.inv[k]) })}</li>`).join('');
    const li: [string, string][] = [['event', t('goals.nextVote', { n: ys.nextVoteDay })]];
    if (ys.nextStake) li.push(['event', t('goals.nextStake', { shop: tt('svc.' + ys.nextStake.t), n: ys.nextStake.day })]);
    if (ys.nextQuarterDay !== null) li.push(['event', t('goals.nextQuarter', { n: ys.nextQuarterDay })]);
    li.push(...warn);
    const html = `<ul>${stock}</ul><ul>${li.map(([c, x]) => `<li class="${c}">${x}</li>`).join('')}</ul>`;
    const body = $('g-body');
    if (body.innerHTML !== html) body.innerHTML = html;
  }

  // ------------------------------------------------------------------ tutorial
  /** The coach steps of the mode (Dorfjahr: three), the text key of each and when a step is done. */
  private tutSteps(): { key: string; next: string; nextable: number[]; done: (() => boolean)[] } {
    const g = this.g, S = g.s;
    if (g.year) {
      return {
        key: 'tuty.', next: 'tut.ok', nextable: [2], done: [
          // a heart alone may come from a home already on the starter street: every home needs its street
          () => S.trips >= 1 && g.houses().every((b) => b.door >= 0),
          () => (S.yr?.votes ?? 0) >= 1,
          // the last step goes by itself after a while (counted from when it shows)
          () => { if (this.tutStep !== 2) this.tutUntil = S.time + TUT_YEAR_LAST; return S.time >= this.tutUntil; },
        ],
      };
    }
    return {
      key: 'tut.', next: 'tut.next', nextable: [2, 4, 5], done: [
        () => g.houses().every((b) => b.door >= 0 && planTrip(g, b, 'bakery') !== null),
        () => S.trips >= 5,
        () => this.input.cameraMoved,
        () => S.level >= 2,
        () => S.stats.roundabouts > 0,
        () => { const gt = g.gate(); return !gt || gt.door >= 0; },
      ],
    };
  }

  private tutorial(): void {
    const g = this.g, S = g.s, el = $('tutorial');
    if (S.tutorial < 0 || S.sandbox) { this.hideTutorial(el); return; }
    const { key, next, nextable, done } = this.tutSteps();
    while (S.tutorial >= 0 && S.tutorial < done.length && done[S.tutorial]()) S.tutorial++;
    if (S.tutorial >= done.length) { S.tutorial = -1; this.hideTutorial(el); return; }
    const step = S.tutorial;
    const pill = `<button class="tut-pill" type="button" data-t="open">${CHEVRON_UP}<span>${t('tut.pill', { a: step + 1, b: done.length })}</span></button>`;
    const min = `<button class="tut-min" type="button" data-t="min" aria-label="${t('tut.collapse')}" title="${t('tut.collapse')}">${CHEVRON_DOWN}</button>`;
    const html = `${pill}<p>${t(hintKey(key + step), { town: S.town })}</p><div class="tb"><span>${t('tut.step', { a: step + 1, b: done.length })}</span><div>${min}<button class="btn" type="button" data-t="skip">${t('tut.skip')}</button>${nextable.includes(step) ? `<button class="btn primary" type="button" data-t="next">${t(next)}</button>` : ''}</div></div>`;
    if (el.dataset.html !== html) {
      const hadFocus = el.contains(document.activeElement);
      el.dataset.html = html;
      el.innerHTML = html;
      el.querySelector('[data-t=skip]')?.addEventListener('click', () => { S.tutorial = -1; this.tutorial(); });
      el.querySelector('[data-t=next]')?.addEventListener('click', () => { S.tutorial++; this.tutorial(); });
      // phones: the pill opens the tutorial over the inspector, the chevron folds it away again
      el.querySelector('[data-t=open]')?.addEventListener('click', () => { el.classList.add('open'); this.focusEl(el.querySelector<HTMLElement>('[data-t=min]')); });
      el.querySelector('[data-t=min]')?.addEventListener('click', () => { el.classList.remove('open'); this.focusEl(el.querySelector<HTMLElement>('[data-t=open]')); });
      if (hadFocus) this.focusEl(el.querySelector<HTMLElement>('[data-t=next]') ?? el.querySelector<HTMLElement>('[data-t=skip]'));
    }
    // a new step is read out once (the panel itself is not a live region)
    if (this.tutStep >= 0 && step !== this.tutStep) this.announce(tt(hintKey(key + step), { town: S.town }));
    this.tutStep = step;
    el.hidden = this.dialogOpen;
  }

  private hideTutorial(el: HTMLElement): void {
    if (!el.hidden && el.contains(document.activeElement)) this.focusEl(this.cv);
    el.hidden = true;
    this.tutStep = -1;
  }

  // ------------------------------------------------------------------ tooltip text
  tipFor(i: number, car: Vehicle | null, spent: number | null): string {
    const g = this.g, S = g.s;
    if (spent !== null) return spent > 0 ? tt('tip.spent', { n: money(spent) }) : '';
    if (car) return this.carStatus(car);
    if (i < 0) return '';
    const bi = g.bld[i];
    if (bi >= 0) return this.buildingLine(S.b[bi]);
    if (S.kind[i] === KIND.LIGHT) return tt('tip.light', { a: S.lightA[i] || LIGHT_DEFAULT, b: S.lightB[i] || LIGHT_DEFAULT });
    const tool = this.tool, year = g.year;
    if (year && g.isStake(i)) return tt('tip.stake', { shop: tt('svc.' + S.yr!.stake!.t) });
    if (year && tool !== 'line' && !g.inBounds(i)) return tt('toast.fog');
    // the Dorfjahr pays with pieces: the tip says how many are left in the Werkhof
    const piece = year ? this.pieceAt(i) : null;
    const price = (n: number) => (year ? (piece ? tt('tip.left', { n: num(g.free(piece)) }) : tt('cost.free')) : S.sandbox ? tt('cost.free') : tt('cost', { n: money(n) }));
    // say so before the click when the town cannot pay (a Werkhof count of 0 says it already)
    const poor = year || this.affordable(i) ? '' : ` · ${tt('tip.poor')}`;
    const lockedBridge = () => (year ? tt('tip.bridgeYear') : tt('tip.bridgeLocked', { n: UNLOCK.bridge }));
    const lockedTunnel = () => (year ? tt('tip.tunnelYear') : tt('tip.tunnelLocked', { n: UNLOCK.tunnel }));
    switch (tool) {
      case 'road':
      case 'main': {
        const type = tool === 'main' ? ROAD.MAIN : ROAD.LOCAL, p = g.roadPrice(i, type);
        if (S.ter[i] === TER.WATER && !g.unlocked('bridge')) return lockedBridge();
        if (S.ter[i] === TER.ROCK && !g.unlocked('tunnel')) return lockedTunnel();
        if (p < 0) return tt(S.rail[i] ? 'tip.crossingNo' : 'tip.blocked');
        if (p === 0) return S.kind[i] === KIND.ROUNDABOUT ? tt('tip.kreiselTile') : '';
        if (S.road[i]) return tt('tip.upgrade', { price: price(p) }) + poor;
        if (S.ter[i] === TER.WATER) return tt('tip.bridge', { price: price(p) }) + poor;
        if (S.ter[i] === TER.ROCK) return tt('tip.tunnel', { price: price(p) }) + poor;
        if (S.rail[i]) return tt('tip.crossing', { price: price(p) }) + poor;
        return tt(tool === 'main' ? 'tip.main' : 'tip.road', { price: price(p) }) + poor;
      }
      case 'kreisel':
        if (S.kind[i] === KIND.ROUNDABOUT) return tt('tip.kreiselTile');
        return S.road[i] && g.deg(i) >= 3 && !S.rail[i] ? tt('tip.kreisel', { price: price(COST.kreisel) }) + poor : tt('tip.needs3');
      case 'ampel':
        return S.road[i] && g.deg(i) >= 3 && !S.rail[i] ? tt('tip.ampel', { price: price(COST.ampel) }) + poor : tt('tip.needs3');
      case 'tree':
        return S.ter[i] === TER.GRASS && !S.road[i] && !S.rail[i] ? tt('tip.tree', { price: price(COST.tree) }) + poor : '';
      case 'park':
        return (S.ter[i] === TER.GRASS || S.ter[i] === TER.TREE) && !S.road[i] && !S.rail[i] ? tt('tip.park', { price: price(COST.park) }) + poor : '';
      case 'stop': {
        if (S.stop[i] === STOP.BUS) return tt('tip.stopHere');
        const why = g.stopProblem(i);
        return why ? tt(why) : tt('tip.stop', { price: price(COST.stop) }) + poor;
      }
      case 'station': {
        if (S.stop[i] === STOP.STATION) return tt('tip.stationHere');
        const why = g.stationProblem(i);
        return why ? tt(why) : tt('tip.station', { price: price(COST.station) }) + poor;
      }
      case 'rail': {
        const p = g.railPrice(i);
        if (S.ter[i] === TER.WATER && !g.unlocked('bridge')) return lockedBridge();
        if (S.ter[i] === TER.ROCK && !g.unlocked('tunnel')) return lockedTunnel();
        if (p < 0) return tt(S.road[i] ? 'tip.crossingNo' : 'tip.blocked');
        if (p === 0) return S.rmain[i] ? tt('tip.mainline') : '';
        if (S.road[i]) return tt('tip.crossing', { price: price(p) }) + poor;
        return tt(S.ter[i] === TER.WATER ? 'tip.railBridge' : S.ter[i] === TER.ROCK ? 'tip.railTunnel' : 'tip.rail', { price: price(p) }) + poor;
      }
      case 'line':
        return S.stop[i] ? tt(this.draft ? 'tip.lineNext' : 'tip.lineStart') : tt('tip.lineTap');
      case 'erase':
        if (S.ter[i] === TER.TREE && !S.road[i] && !S.rail[i]) return tt('tip.clearTree', { price: price(COST.clearTree) }) + poor;
        if (S.rmain[i] && !S.road[i] && !S.stop[i]) return tt('tip.mainline');
        return S.road[i] || S.rail[i] || S.stop[i] || S.ter[i] === TER.PARK ? tt('tip.erase') : '';
    }
    return '';
  }

  /** What the current tool would cost on tile i (0 if nothing would be bought). */
  private priceAt(i: number): number {
    const g = this.g, S = g.s;
    switch (this.tool) {
      case 'road': return Math.max(0, g.roadPrice(i, ROAD.LOCAL));
      case 'main': return Math.max(0, g.roadPrice(i, ROAD.MAIN));
      // swapping lights for a roundabout (or back) refunds the old one
      case 'kreisel': return S.kind[i] === KIND.ROUNDABOUT ? 0 : COST.kreisel - (S.kind[i] === KIND.LIGHT ? COST.ampel : 0);
      case 'ampel': return S.kind[i] === KIND.LIGHT ? 0 : COST.ampel - (S.kind[i] === KIND.ROUNDABOUT ? COST.kreisel : 0);
      case 'tree': return COST.tree;
      case 'park': return COST.park;
      case 'stop': return S.stop[i] ? 0 : COST.stop;
      case 'station': return S.stop[i] ? 0 : COST.station;
      case 'rail': return Math.max(0, g.railPrice(i));
      // the eraser is free, except for clearing a tree
      case 'erase': return S.ter[i] === TER.TREE && !S.road[i] && !S.rail[i] && g.bld[i] < 0 ? COST.clearTree : 0;
      default: return 0;
    }
  }

  /** Dorfjahr: the Werkhof piece the current tool would use up on tile i (null if it takes none). */
  private pieceAt(i: number): InvKey | null {
    const g = this.g, S = g.s;
    switch (this.tool) {
      case 'road': return needRoad(g, i, ROAD.LOCAL);
      case 'main': return needRoad(g, i, ROAD.MAIN);
      case 'kreisel': return S.kind[i] === KIND.ROUNDABOUT ? null : 'kreisel';
      case 'ampel': return S.kind[i] === KIND.LIGHT ? null : 'ampel';
      case 'park': return S.ter[i] === TER.PARK ? null : 'park';
      case 'station': return S.stop[i] ? null : 'station';
      case 'rail': return needRail(g, i);
      default: return null;
    }
  }

  /** False when the current tool would cost more than the town has; in the Dorfjahr, when the Werkhof has no such piece left. */
  affordable(i: number): boolean {
    const g = this.g, S = g.s;
    if (S.sandbox || i < 0) return true;
    if (g.year) { const k = this.pieceAt(i); return !k || g.free(k) > 0; }
    return this.priceAt(i) <= S.money;
  }

  private buildingLine(b: Building): string {
    // Dorfjahr: homes and destinations belong to a quarter
    if (this.g.year && b.q >= 0 && b.t !== 'gate') {
      const quarter = tt('q.' + b.q);
      if (b.t === 'house') return `${tt('tip.house', { name: b.n, status: this.houseStatus(b) })} · ${tt('tip.quarter', { quarter })}`;
      return tt('tip.dest', { shop: b.t === 'work' ? tt(b.n) : tt('svc.' + b.t), quarter, count: b.pins, slots: b.slots, open: slipLayout(b).open, pat: pct(b.pat * 100) });
    }
    if (b.t === 'house') return tt('tip.house', { name: b.n, status: this.houseStatus(b) });
    if (b.t === 'gate') return tt('tip.gate', { count: b.visits });
    if (b.t === 'work') return tt('tip.work', { name: tt(b.n), n: b.staff, jobs: jobsOf(b) });
    if (!sellsGoods(b.t)) return tt('tip.service', { shop: tt('svc.' + b.t), n: b.vis, cap: capOf(b) });
    return tt('tip.shop', { shop: tt('svc.' + b.t), n: b.vis, stock: b.stock, max: stockMax(b) });
  }

  private houseStatus(b: Building): string {
    if (b.door < 0) return tt('status.noRoad');
    if (b.car) return this.vehicleStatus(b.car);
    if (b.out > 0) return tt('status.away', { count: b.out });
    if (b.want) return tt('status.wants', { to: tt('to.' + b.want) });
    return tt('status.home');
  }

  /** What a vehicle is doing, e.g. 'unterwegs zur Bäckerei', or 'in der Bäckerei' while parked there. */
  private vehicleStatus(c: Vehicle): string {
    if (c.kind === 'truck') return c.ph === 'out' ? tt('status.deliver', { to: tt('to.' + c.dest.t) }) : tt('status.return');
    if (c.kind === 'bus') return c.dwell > 0 ? tt('status.busStop') : tt('status.busRun');
    if (c.qd) return tt('status.queue');
    if (c.st === 'park') return tt('at.' + c.dest.t);
    return c.ph === 'out' ? tt('status.out', { to: tt('to.' + c.dest.t) }) : tt('status.back');
  }

  private lineName(l: Pick<Line, 'mode' | 'id'>): string {
    return tt(l.mode === 'bus' ? 'line.bus' : 'line.rail', { n: l.id });
  }

  private carStatus(c: Vehicle): string {
    const status = this.vehicleStatus(c);
    if (c.kind === 'truck') return tt('tip.truck', { status });
    if (c.kind === 'bus') {
      const l = this.g.s.lines.find((q) => q.id === c.line);
      return tt('tip.bus', { line: l ? this.lineName(l) : '', n: c.pax.length });
    }
    if (c.ext) return tt(c.ext === 1 ? 'tip.commuter' : 'tip.visitor', { status });
    return tt('tip.car', { name: c.home.n, status });
  }

  // ------------------------------------------------------------------ lines
  /** The line being drawn with the line tool. */
  private draft: { mode: 'bus' | 'rail'; stops: number[]; loop: boolean } | null = null;

  /** A tap with the line tool: adds the stop to the line being drawn. */
  lineTap(i: number): void {
    const S = this.g.s, k = S.stop[i];
    const no = (key: string) => { this.toast(tt(key), 4000, 'now'); this.audio.sfx('error'); };
    if (!k) { no('toast.lineTap'); return; }
    const mode = k === STOP.BUS ? 'bus' : 'rail';
    if (this.draft && this.draft.mode !== mode) { no(mode === 'bus' ? 'toast.lineModeRail' : 'toast.lineModeBus'); return; }
    const d = this.draft ?? (this.draft = { mode, stops: [], loop: false });
    if (d.stops.length >= 3 && i === d.stops[0] && !d.loop) {
      d.loop = true;
      this.toast(tt('toast.lineLoop'), 3000, 'now');
    } else if (d.stops[d.stops.length - 1] === i) return;
    else if (d.stops.includes(i)) { no('toast.lineTwice'); return; }
    else d.stops.push(i);
    this.audio.sfx('click');
    this.syncDraft();
    this.inspect({ kind: 'lines' });
  }

  private syncDraft(): void {
    const S = this.g.s, id = S.lines.reduce((m, l) => Math.max(m, l.id), 0) + 1;
    this.r.lines.draft = this.draft ? this.draft.stops.slice() : [];
    this.r.lines.color = LINE_COLORS[(id - 1) % LINE_COLORS.length];
  }

  private dropDraft(): void {
    this.draft = null;
    if (this.g) this.syncDraft();
  }

  /** Opens the drawn line (asks the village to pay for the first vehicle). */
  private openDraft(): void {
    const d = this.draft, g = this.g;
    if (!d) return;
    const why = lineProblem(g, d.mode, d.stops, d.loop);
    if (why) { this.toast(tt(why), 5000, 'now'); this.audio.sfx('error'); return; }
    g.pushUndo();
    const l = createLine(g, d.mode, d.stops, d.loop);
    if (!l) { g.dropUndo(); return; }
    this.dropDraft();
    this.toast(tt(d.mode === 'bus' ? 'toast.lineBus' : 'toast.lineRail', { line: this.lineName(l) }), 4500, 'now');
    this.hasProgress = true;
  }

  // ------------------------------------------------------------------ inspector
  inspect(sel: Selection): void {
    const el = $('inspector'), before = el.hidden ? '' : el.dataset.key;
    this.inspected = sel;
    this.r.selection = sel;
    this.inspT = 0;
    $('tutorial').classList.remove('open');
    // one floating panel at a time on a phone (see the goals' toggle)
    if (phone()) $<HTMLDetailsElement>('goals').open = false;
    this.renderInspector(true);
    // the panel is not a live region (its numbers tick); a new selection is read out once
    if (!el.hidden && el.dataset.key !== before) {
      const title = el.querySelector('h2')?.textContent ?? '', sub = el.querySelector('.sub')?.textContent ?? '';
      this.announce(sub ? `${title}. ${sub}` : title);
    }
    this.revealSelection();
  }

  closeInspector(): void {
    this.inspected = null;
    this.r.selection = null;
    const el = $('inspector');
    if (el.contains(document.activeElement)) this.focusEl(this.cv);
    el.hidden = true;
    el.innerHTML = '';
    el.dataset.key = '';
    $('tutorial').classList.remove('open');
    this.placeInspector();
  }

  /** Tells the layout and the camera which part of the map the inspector covers. */
  private placeInspector(): void {
    const el = $('inspector'), open = !el.hidden && !!this.inspected;
    this.stage.classList.toggle('insp', open);
    this.stage.style.setProperty('--insp-h', `${open ? el.offsetHeight : 0}px`);
    if (!open) { this.cam.setCover(0, 0); return; }
    const st = this.stage.getBoundingClientRect(), r = el.getBoundingClientRect();
    if (r.width > st.width * 0.6) this.cam.setCover(0, st.bottom - r.top);
    else this.cam.setCover(st.right - r.left, 0);
  }

  /** Glides the map so the selected thing is not hidden under the inspector. */
  private revealSelection(): void {
    const sel = this.inspected, el = $('inspector'), S = this.g.s;
    if (!sel || el.hidden) return;
    // measured where the map stays: a glide to a new fit (new panels) ends now, as the pan below would end it anyway
    this.cam.settle();
    // the spots to keep clear of the panel: the selection, or for the line editor every stop the player may tap
    let spots: number[][];
    if (sel.kind === 'lines') {
      spots = [];
      for (let i = 0; i < S.stop.length; i++) if (S.stop[i]) spots.push(this.cam.toScreen((i % S.cols) * T + T / 2, Math.floor(i / S.cols) * T + T / 2));
      if (!spots.length) return;
    } else if (sel.kind === 'car') spots = [this.cam.toScreen(sel.car.x, sel.car.y)];
    else if (sel.kind === 'train') spots = [this.cam.toScreen(sel.tr.x, sel.tr.y)];
    else {
      const b = sel.kind === 'building' ? S.b[sel.id] : null;
      const i = sel.kind === 'tile' ? sel.i : b ? b.y * S.cols + b.x : -1;
      if (i < 0) return;
      spots = [this.cam.toScreen((i % S.cols) * T + T / 2, Math.floor(i / S.cols) * T + T / 2)];
    }
    this.placeInspector();
    const xs = spots.map((p) => p[0]), ys = spots.map((p) => p[1]);
    const [x0, y0, x1, y1] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    const st = this.stage.getBoundingClientRect(), r = el.getBoundingClientRect();
    const half = (T * this.cam.s) / 2 + 10, one = spots.length === 1;
    if (r.width > st.width * 0.6) {
      // bottom sheet: keep the selection above it, clear of the tutorial pill (several stops: just clear of the sheet, never past the header)
      const top = r.top - st.top, limit = top - half - (one ? 56 : 8);
      const floor = one ? top / 2 : (parseFloat(getComputedStyle($('app')).getPropertyValue('--hud-t')) || 0) + half;
      if (y1 > limit) this.cam.glideBy(0, Math.min(0, Math.max(one ? floor - y1 : floor - y0, limit - y1)));
    } else {
      // side panel: only when the selection is level with it; several stops keep their left edge on screen
      const left = r.left - st.left, limit = left - half - 12, pTop = r.top - st.top, pBot = r.bottom - st.top;
      if (x1 > limit && y1 + half > pTop && y0 - half < pBot) this.cam.glideBy(Math.min(0, Math.max(one ? left / 2 - x1 : half - x0, limit - x1)), 0);
    }
  }

  inspectorOpen(): boolean { return !!this.inspected; }

  /** Inspector content: a structure key, HTML with live fields, and the live field values. */
  private inspectorView(sel: NonNullable<Selection>): { key: string; html: string; vals: Record<string, string>; icon: string | null } | null {
    const g = this.g, S = g.s, vals: Record<string, string> = {};
    const V = (k: string, v: string | number, tag = 'span') => { vals[k] = String(v); return `<${tag} data-v="${k}">${v}</${tag}>`; };
    // title and short subtitle; the icon, if any, is put in front of them. A long description goes below, at full width.
    const head = (title: string, sub: string, desc = '') => `<div class="ih"><div><h2>${title}</h2>${sub ? `<p class="sub">${sub}</p>` : ''}</div></div>${desc ? `<p class="sub desc">${desc}</p>` : ''}`;
    const row = (label: string, v: string) => `<div class="row2"><span>${label}</span>${v}</div>`;
    const bar = (label: string, k: string, a: number, b: number, low: boolean) => {
      vals[k + 'W'] = `${Math.max(0, Math.min(100, (a / Math.max(1, b)) * 100))}%`;
      return `<div class="row2"><span>${label}</span><span class="bar"><i class="${low ? 'low' : ''}" data-w="${k}W" style="width:${vals[k + 'W']}"></i></span>${V(k, `${a}/${b}`, 'b')}</div>`;
    };
    const act = (a: string, label: string, primary = false, aria = '') => `<button class="btn${primary ? ' primary' : ''}" type="button" data-act="${a}"${aria ? ` aria-label="${esc(aria)}"` : ''}>${label}</button>`;
    // the Dorfjahr pays with Werkhof pieces: say how many are left instead of a price
    const price = (n: number, piece: InvKey) => (g.year ? t('tip.left', { n: num(g.free(piece)) }) : S.sandbox ? t('cost.free') : t('cost', { n: money(n) }));
    const chip = (name: string, col: string) => `<span class="lchip" style="--c:${col}">${esc(name)}</span>`;
    // Dorfjahr: the quarter a home or place belongs to, with its colour
    const quarter = (q: number) => `<span class="qchip" style="--qc:${QUARTER_COLORS[q]}">${quarterEmblem(q)}${t('insp.quarter', { quarter: tt('q.' + q) })}</span>`;
    // upgrades cost money; the Dorfjahr has none (its own extensions come with the Werkhof)
    const upgrade = (b: Building) => g.year ? '' : b.lvl >= 2 ? `<p class="small">${t('insp.maxLevel')}</p>`
      : `<p>${act('upgrade', t('insp.upgrade', { price: price(UPGRADE_COST[b.lvl + 1], 'ausbau') }))}</p>`;
    if (sel.kind === 'lines') {
      const d = this.draft, regio = mainStations(g).length;
      const draft = d
        ? `<div class="draft"><p><b>${t(d.mode === 'bus' ? 'line.newBus' : 'line.newRail')}</b> · ${t('line.stops', { count: d.stops.length })}${d.loop ? ` · ${t('line.loop')}` : ''}</p>
           <p class="small">${t(d.stops.length < 2 ? 'line.more' : d.loop || d.stops.length < 3 ? 'line.ready' : 'line.readyLoop')}</p>
           <div class="btns">${d.stops.length >= 2 ? act('open', t('line.open', { price: price(d.mode === 'bus' ? COST.bus : COST.train, fleetKey(d.mode)) }), true) : ''}${act('drop', t('line.drop'))}</div></div>`
        : `<p class="small">${t('line.howto')}</p>`;
      // Dorfjahr: another vehicle needs a free one in the Werkhof
      const noFree = (l: Line) => g.year && g.free(fleetKey(l.mode)) <= 0;
      const lines = S.lines.map((l) => {
        const max = l.mode === 'bus' ? BUS.max : TRAIN.max, wait = l.stops.reduce((a, st) => a + (g.waiting.get(st) ?? []).filter((p) => p.line === l.id).length, 0);
        const none = noFree(l), why = none ? ` title="${esc(tt(l.mode === 'bus' ? 'line.noBus' : 'toast.werkhof.train'))}"` : '';
        vals[`${l.id}-`] = String(l.n <= 1);
        vals[`${l.id}+`] = String(l.n >= max || none);
        return `<div class="lrow"><span class="dot" style="background:${l.color}"></span><div class="lname"><b>${esc(this.lineName(l))}</b><span class="small">${t('line.stops', { count: l.stops.length })} · ${t(l.loop ? 'line.loop' : 'line.back')} · ${V('w' + l.id, t('line.waiting', { count: wait }))}</span></div>
          <span class="stepper"><button type="button" data-act="less:${l.id}" data-dis="${l.id}-" aria-disabled="${l.n <= 1}" aria-label="${esc(tt('line.less', { line: this.lineName(l) }))}">−</button><output aria-live="polite">${V('n' + l.id, t(l.mode === 'bus' ? 'line.buses' : 'line.trains', { count: l.n }))}</output><button type="button" data-act="more:${l.id}" data-dis="${l.id}+" aria-disabled="${l.n >= max || none}" aria-label="${esc(tt('line.more1', { line: this.lineName(l) }))}"${why}>+</button></span>
          <span class="lbtns">${l.stops.length >= 3 ? act('loop:' + l.id, t(l.loop ? 'line.makeBack' : 'line.makeLoop')) : ''}${act('del:' + l.id, t('line.delete'), false, tt('line.deleteAria', { line: this.lineName(l) }))}</span></div>`;
      }).join('');
      const cost = S.lines.reduce((a, l) => a + l.n * (l.mode === 'bus' ? UPKEEP.bus : UPKEEP.train), 0);
      return {
        key: `lines:${d ? `${d.mode}${d.stops.length}${d.loop ? 'l' : ''}` : '-'}:${S.lines.map((l) => `${l.id}${l.loop ? 'l' : ''}${noFree(l) ? '0' : ''}`).join(',')}`, icon: null, vals,
        html: `${head(t('line.title'), '')}${draft}${lines ? `<h3>${t('line.list')}</h3>${lines}` : ''}${cost && !S.sandbox && !g.year ? `<p class="small">${t('line.upkeep', { n: money(cost) })}</p>` : ''}<p class="small">${t(regio ? 'line.regio' : 'line.regioNone', { count: regio })}</p>`,
      };
    }
    if (sel.kind === 'train') {
      const tr = sel.tr;
      if (tr.dead) return null;
      const l = S.lines.find((q) => q.id === tr.line);
      const title = tr.kind === 'local' && l ? esc(this.lineName(l)) : t(tr.kind === 'ir' ? 'insp.ir' : 'insp.regio');
      return {
        key: `tr:${tr.id}`, icon: null, vals,
        html: `${head(title, V('st', t(tr.st === 'dwell' ? 'insp.trainStop' : tr.kind === 'ir' ? 'insp.irD' : 'insp.trainRun')))}${bar(t('insp.pax'), 'pax', tr.pax.length, tr.cap, false)}${row(t('insp.wagons'), `<b>${tr.wagons}</b>`)}`,
      };
    }
    if (sel.kind === 'car') {
      const c = sel.car;
      if (c.dead) return null;
      if (c.kind === 'bus') {
        const l = S.lines.find((q) => q.id === c.line);
        return { key: `bus:${c.id}`, icon: null, vals, html: `${head(l ? esc(this.lineName(l)) : t('insp.busT'), V('st', esc(cap(this.vehicleStatus(c)))))}${bar(t('insp.pax'), 'pax', c.pax.length, BUS.cap, false)}` };
      }
      // the heading names the family, so the subtitle is just the status; no trip timer while parked
      const parked = c.st === 'park';
      const title = c.kind === 'truck' ? t('insp.truck') : c.ext === 1 ? t('insp.commuter') : c.ext === 2 ? t('insp.visitor') : t('insp.car', { name: c.home.n });
      return { key: `car:${c.id}:${parked ? 'p' : 'd'}`, icon: null, vals, html: `${head(title, V('st', esc(cap(this.vehicleStatus(c)))))}${parked ? '' : `<p>${V('time', t('insp.time', { n: Math.round(c.tt) }))}</p>`}` };
    }
    if (sel.kind === 'building') {
      const b = S.b[sel.id];
      if (!b) return null;
      if (b.t === 'house') {
        const modeIco = (m?: Mode) => (m ? `<i class="mi" title="${esc(tt('mode.' + m))}">${ICON[MODE_ICON[m]]}</i>` : '');
        const year = g.year && b.q >= 0;
        const log = b.log.length
          ? `<ol>${b.log.slice(0, 4).map((l) => `<li><span>${modeIco(l.m)}${esc(tt(l.to === 'gate' ? 'svc.away' : 'svc.' + l.to))}</span><span>${t('stats.sec', { n: l.secs })}</span></li>`).join('')}</ol>`
          : `<p class="small">${t('insp.logEmpty')}</p>`;
        const jobs = b.jobs.length
          ? b.jobs.map((j) => (j >= 0 && S.b[j] ? tt(S.b[j].n) : tt(j === -2 ? 'insp.jobOut' : 'insp.jobNone'))).join(', ')
          : tt('insp.jobNone');
        const bl = bestLine(g, b), line = bl ? (bl.id < 0 ? tt('insp.regio') : (() => { const l = S.lines.find((q) => q.id === bl.id); return l ? this.lineName(l) : ''; })()) : '';
        // the Dorfjahr hides the mood and has no jobs: the quarter, the family and its trips
        return {
          key: `b:${b.id}:${b.lvl}`, icon: 'house', vals,
          html: `${head(t('insp.family', { name: b.n }), V('st', esc(cap(this.houseStatus(b)))))}
            ${year ? `<p class="qrow">${quarter(b.q)}</p>` : bar(t('insp.hap'), 'hap', Math.round(b.hap), 100, b.hap < MOOD_GROWTH)}
            <ul class="facts">
              <li><span>${t('insp.people')}</span>${V('pop', t('insp.peopleV', { n: b.pop, cars: b.cars }), 'b')}</li>
              ${b.jobs.some((j) => j !== -1) ? `<li><span>${t('insp.jobs')}</span><b>${esc(jobs)}</b></li>` : ''}
              ${S.lines.length || mainStations(g).length ? `<li><span>${t('insp.transit')}</span>${V('line', esc(line || tt('insp.noTransit')), 'b')}</li>` : ''}
            </ul>
            ${year ? '' : `<p class="small">${V('trees', t('insp.green', { n: g.treesNear(b), p: g.parksNear(b) }))} · ${t('insp.houseLvl', { n: b.lvl + 1 })}</p>`}
            <h3>${t('insp.log')}</h3>${V('log', log, 'div')}`,
        };
      }
      if (b.t === 'gate') {
        const open = b.door >= 0;
        return { key: `b:${b.id}:${open ? 'ok' : 'x'}`, icon: 'gate', vals, html: `${head(t('svc.gate'), '', `${t('insp.gateD')}${open ? '' : ` ${t('insp.gateConnect')}`}`)}<div class="row2"><span>${t('stats.deliveries')}</span>${V('del', b.visits, 'b')}</div><div class="row2"><span>${t('insp.gateTrucks')}</span>${V('tr', b.trucks, 'b')}</div>` };
      }
      if (b.t === 'work') {
        const locals = S.b.reduce((a, h) => a + (h.t === 'house' ? h.jobs.filter((j) => j === b.id).length : 0), 0);
        return {
          key: `b:${b.id}:${b.lvl}`, icon: 'work', vals,
          html: `${head(esc(tt(b.n)), V('st', b.door < 0 ? t('insp.noDoor') : t('insp.workSub', { n: b.staff })), t('insp.workD'))}
            ${bar(t('insp.staff'), 'staff', b.staff, jobsOf(b), false)}
            ${bar(t('insp.parking'), 'park', b.vis, capOf(b), b.vis >= capOf(b))}
            ${row(t('insp.locals'), V('loc', t('insp.localsV', { a: locals, b: jobsOf(b) }), 'b'))}
            ${row(t('insp.noPark'), V('np', b.noPark, 'b'))}
            ${upgrade(b)}`,
        };
      }
      const goods = sellsGoods(b.t), open = isOpenNow(g, b);
      if (g.year && b.q >= 0) {
        // a place of the Dorfjahr: its slip board, Geduld and Ruhetage, and an Ausbau from the Werkhof
        const pat = Math.round(b.pat * 100), hot = b.pat >= 0.6, none = g.free('ausbau') <= 0, had = (S.yr?.inv.ausbau ?? 0) > 0;
        // like the board: claimed slips first, folded (someone is on the way); red only for the open ones over the hooks
        const L = slipLayout(b), claimed = b.pins - L.open;
        const hooks = Array.from({ length: Math.max(b.slots, b.pins) }, (_, k) => `<i class="${k >= b.pins ? '' : k < claimed ? 'on done' : k < b.slots ? 'on' : 'on over'}"></i>`).join('');
        vals.patW = `${pat}%`;
        vals.ausbau = String(none);
        // like the dock, the Ausbau shows once the Werkhof ever had one
        const ausbau = b.lvl >= 2 ? `<p class="small">${t('insp.maxLevel')}</p>` : !had ? ''
          : `<p><button class="btn" type="button" data-act="upgrade" data-dis="ausbau" aria-disabled="${none}"${none ? ` title="${esc(tt('toast.werkhof.ausbau'))}"` : ''}>${ICON.ausbau}${t('insp.ausbau')}</button></p>`;
        return {
          key: `b:${b.id}:y${b.lvl}:${hot ? 'hot' : ''}:${had ? (none ? 'none' : 'free') : ''}`, icon: b.t, vals,
          html: `${head(t('svc.' + b.t), V('st', b.door < 0 ? t('insp.noDoor') : open ? t('insp.shopSub', { n: b.vis }) : t('insp.closed')))}
            <p class="qrow">${quarter(b.q)}</p>
            <div class="row2 board" style="--qc:${QUARTER_COLORS[b.q]}">${V('pins', t('insp.pins', { count: b.pins, slots: b.slots, open: L.open }))}${V('hooks', hooks, 'span')}</div>
            <div class="row2"><span>${V('pat', t('insp.pat', { n: pct(pat) }))}</span><span class="bar"><i class="pat${hot ? ' low' : ''}" data-w="patW" style="width:${pat}%;--qc:${QUARTER_COLORS[b.q]}"></i></span></div>
            ${bar(t('insp.places'), 'vis', b.vis, capOf(b), false)}
            <p class="small">${V('rests', t('insp.rests', { n: num(b.rests) }))}</p>
            ${ausbau}`,
        };
      }
      return {
        key: `b:${b.id}:${b.stock < 4 ? 'low' : 'ok'}:${b.lvl}`, icon: b.t, vals,
        html: `${head(t('svc.' + b.t), V('st', b.door < 0 ? t('insp.noDoor') : open ? t('insp.shopSub', { n: b.vis }) : t('insp.closed')))}
          ${bar(t('insp.places'), 'vis', b.vis, capOf(b), false)}
          ${row(t('insp.queue'), V('q', b.queue.length, 'b'))}
          ${goods ? bar(t('insp.stock'), 'stock', b.stock, stockMax(b), b.stock < 4) : ''}
          <div class="row2"><span>${t('insp.visits')}</span>${V('vis2', b.visits, 'b')}</div>${goods ? `<div class="row2"><span>${t('insp.deliveries')}</span>${V('dl', b.deliveries, 'b')}</div>` : ''}
          ${upgrade(b)}`,
      };
    }
    const i = sel.i, k = S.kind[i];
    const waiting = (g.occ.get(i) ?? []).filter((c) => c.v < 2).length;
    if (S.stop[i]) {
      const st = S.stop[i] === STOP.STATION, n = g.waiting.get(i)?.length ?? 0;
      const chips = S.lines.filter((l) => l.stops.includes(i)).map((l) => chip(this.lineName(l), l.color)).join('') + (st && S.rmain[i] ? chip(tt('insp.regio'), '#d33a2c') : '');
      return {
        key: `t:${i}:stop:${chips}`, icon: null, vals,
        html: `${head(t(st ? 'insp.station' : 'insp.stop', { town: S.town }), t(st ? 'insp.stationD' : 'insp.stopD'))}
          ${row(t('insp.waitingPeople'), V('wait', n, 'b'))}
          <div class="chips">${chips || `<span class="small">${t('insp.noLines')}</span>`}</div>
          <p class="btns">${g.unlocked('line') ? act('draw', t('insp.drawLine'), true) : ''}${act('rm', t('insp.remove'))}</p>`,
      };
    }
    if (S.road[i] && S.rail[i]) {
      const under = k === KIND.UNDER, closed = g.xing.has(i);
      return {
        key: `t:${i}:${under ? 'under' : 'xing'}`, icon: null, vals,
        html: `${head(t(under ? 'insp.under' : 'insp.xing'), t(under ? 'insp.underD' : 'insp.xingD'))}
          ${under ? '' : row(t('insp.barrier'), V('bar', t(closed ? 'insp.closedB' : 'insp.openB'), 'b'))}
          ${row(t('insp.waiting'), V('wait', waiting, 'b'))}
          <p>${under ? act('under', t('insp.underRm')) : act('under', t('insp.underBuild', { price: price(COST.under, 'bridge') }), true)}</p>`,
      };
    }
    if (k === KIND.LIGHT) {
      // each button names its direction and reports when it is at its limit (it stays focusable)
      const stepper = (axis: number, v: number, label: string) => {
        const btn = (d: -1 | 1, key: string, sym: string, lim: boolean) => {
          const id = `${axis}${d < 0 ? '-' : '+'}`;
          vals[id] = String(lim);
          return `<button type="button" data-ax="${axis}" data-d="${d}" data-dis="${id}" aria-disabled="${lim}" aria-label="${esc(tt(key, { dir: tt(label) }))}">${sym}</button>`;
        };
        return `<div class="row2 st"><span>${t(label)}</span><span class="stepper">${btn(-1, 'insp.lessAria', '−', v <= LIGHT_MIN)}<output aria-live="polite">${V('ax' + axis, t('stats.sec', { n: v }))}</output>${btn(1, 'insp.moreAria', '+', v >= LIGHT_MAX)}</span></div>`;
      };
      return { key: `t:${i}:light`, icon: null, vals, html: `${head(t('insp.light'), t('insp.lightD'))}${stepper(0, S.lightA[i] || LIGHT_DEFAULT, 'insp.lightNS')}${stepper(1, S.lightB[i] || LIGHT_DEFAULT, 'insp.lightEW')}<div class="row2"><span>${t('insp.waiting')}</span>${V('wait', waiting, 'b')}</div><p><button class="btn" type="button" data-rm="1">${t('insp.remove')}</button></p>` };
    }
    if (k === KIND.ROUNDABOUT) {
      return { key: `t:${i}:kreisel`, icon: null, vals, html: `${head(t('insp.kreisel'), t('insp.kreiselD'))}<div class="row2"><span>${t('insp.waiting')}</span>${V('wait', waiting, 'b')}</div><p><button class="btn" type="button" data-rm="1">${t('insp.remove')}</button></p>` };
    }
    return null;
  }

  /** A button in the inspector was pressed. */
  private inspectorAct(sel: NonNullable<Selection>, a: string): void {
    const g = this.g, S = g.s, [name, arg] = a.split(':'), l = arg ? S.lines.find((q) => q.id === Number(arg)) : undefined;
    let ok = true;
    switch (name) {
      case 'open': this.openDraft(); break;
      case 'drop': this.dropDraft(); break;
      case 'less': case 'more':
        if (!l) break;
        g.pushUndo();
        ok = setLineVehicles(g, l, l.n + (name === 'more' ? 1 : -1));
        if (!ok) g.dropUndo();
        break;
      case 'loop': if (l) { g.pushUndo(); setLineLoop(g, l, !l.loop); } break;
      case 'del': if (l) { g.pushUndo(); deleteLine(g, l); } break;
      case 'upgrade': {
        const b = sel.kind === 'building' ? S.b[sel.id] : undefined;
        if (b) { g.pushUndo(); ok = g.upgrade(b); if (!ok) g.dropUndo(); }
        break;
      }
      case 'under': if (sel.kind === 'tile') { g.pushUndo(); ok = g.toggleUnder(sel.i); if (!ok) g.dropUndo(); } break;
      case 'rm': if (sel.kind === 'tile') { g.pushUndo(); g.erase(sel.i); this.closeInspector(); return; } break;
      case 'draw':
        if (sel.kind !== 'tile') break;
        this.setTool('line');
        this.lineTap(sel.i);
        return;
    }
    if (!ok) this.audio.sfx('error');
    else if (name === 'less' || name === 'more' || name === 'loop') this.audio.sfx('click');
    this.renderInspector(true);
  }

  /** Builds the inspector once per selection, then only updates its live fields (so buttons keep working). */
  private renderInspector(rebuild = false): void {
    const sel = this.inspected, el = $('inspector'), g = this.g, S = g.s;
    if (!sel) return;
    const view = this.inspectorView(sel);
    if (!view) { this.closeInspector(); return; }
    if (!rebuild && !el.hidden && el.dataset.key === view.key) {
      for (const n of el.querySelectorAll<HTMLElement>('[data-v]')) {
        const v = view.vals[n.dataset.v!];
        if (v !== undefined && n.innerHTML !== v) n.innerHTML = v;
      }
      for (const n of el.querySelectorAll<HTMLElement>('[data-w]')) {
        const v = view.vals[n.dataset.w!];
        if (v !== undefined) n.style.width = v;
      }
      for (const n of el.querySelectorAll<HTMLElement>('[data-dis]')) {
        const v = view.vals[n.dataset.dis!];
        if (v !== undefined) setAttr(n, 'aria-disabled', v);
      }
      return;
    }
    // keep keyboard focus on the same control when the panel is rebuilt
    const ae = document.activeElement as HTMLElement | null;
    const refocus = ae && el.contains(ae)
      ? (ae.dataset.ax ? `[data-ax="${ae.dataset.ax}"][data-d="${ae.dataset.d}"]` : ae.dataset.rm ? '[data-rm]' : ae.dataset.act ? `[data-act="${ae.dataset.act}"]` : '[data-close]') : '';
    el.dataset.key = view.key;
    el.innerHTML = `<button class="x" type="button" data-close="1" aria-label="${t('insp.close')}">${ICON.close}</button>${view.html}`;
    el.querySelector('h2')?.setAttribute('id', 'insp-title');
    el.hidden = false;
    this.placeInspector();
    if (refocus) this.focusEl(el.querySelector<HTMLElement>(refocus));
    if (view.icon) {
      const cvs = document.createElement('canvas');
      cvs.className = 'ico';
      cvs.width = cvs.height = 88;
      const c2 = cvs.getContext('2d')!;
      c2.scale(88 / 32, 88 / 32);
      if (view.icon === 'house' && sel.kind === 'building') {
        c2.fillStyle = S.b[sel.id].c;
        c2.beginPath(); c2.moveTo(3, 18); c2.lineTo(16, 5); c2.lineTo(29, 18); c2.fill();
        c2.fillStyle = '#f6ebd6'; c2.fillRect(7, 18, 18, 11);
      } else drawIcon(c2, view.icon as Building['t'], 16, 16, 13);
      el.querySelector('.ih')?.prepend(cvs);
    }
    el.querySelector('[data-close]')?.addEventListener('click', () => this.closeInspector());
    for (const btn of el.querySelectorAll<HTMLButtonElement>('[data-ax]')) {
      btn.addEventListener('click', () => {
        if (sel.kind !== 'tile') return;
        const ax = Number(btn.dataset.ax) as 0 | 1, arr = ax === 0 ? S.lightA : S.lightB, before = arr[sel.i];
        g.setLightTime(sel.i, ax, Number(btn.dataset.d));
        this.audio.sfx(arr[sel.i] === before ? 'error' : 'click');
        this.renderInspector();
      });
    }
    el.querySelector('[data-rm]')?.addEventListener('click', () => {
      if (sel.kind !== 'tile') return;
      g.pushUndo();
      g.erase(sel.i);
      this.closeInspector();
    });
    for (const btn of el.querySelectorAll<HTMLButtonElement>('[data-act]')) {
      btn.addEventListener('click', () => {
        // a refused press says why (touch screens show no title)
        if (btn.getAttribute('aria-disabled') === 'true') { this.audio.sfx('error'); if (btn.title) this.toast(btn.title, undefined, 'now'); return; }
        this.inspectorAct(sel, btn.dataset.act!);
      });
    }
  }

  // ------------------------------------------------------------------ dialogs
  private initDialog(): void {
    const d = this.dlg, scrim = $('scrim');
    d.addEventListener('close', () => this.onDialogClose());
    d.addEventListener('cancel', (e) => { if (this.dlgFixed) e.preventDefault(); });
    // Backdrop: only a press that starts and ends outside the box closes, so a text selection
    // that ends outside does not. Pages with typed input never close this way.
    const outside = (e: MouseEvent) => {
      if (e.target === scrim) return true;
      if (e.target !== d) return false;
      const r = d.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    let downOutside = false;
    for (const el of [d, scrim]) {
      el.addEventListener('pointerdown', (e) => { downOutside = outside(e); });
      el.addEventListener('click', (e) => {
        if (downOutside && outside(e) && !this.dlgKeep) this.closeDialog();
        downOutside = false;
      });
    }
    // the start-up dialog is not a real modal and holds no focus: handle Escape, and Enter for its main action
    document.addEventListener('keydown', (e) => {
      if (!d.open || !d.classList.contains('nm')) return;
      if (e.key === 'Escape') { e.preventDefault(); if (!this.dlgFixed) this.closeDialog(); }
      else if (e.key === 'Enter' && (!document.activeElement || document.activeElement === document.body)) {
        const primary = d.querySelector<HTMLButtonElement>('[data-primary]');
        if (primary) { e.preventDefault(); primary.click(); }
      }
    });
    // the title bar is sticky; give it a soft edge once the page scrolls under it
    d.addEventListener('scroll', () => d.querySelector('.dh')?.classList.toggle('stuck', d.scrollTop > 2), { passive: true });
  }

  private onDialogClose(): void {
    if (this.dlg.open) return; // opened again before this event arrived
    closeNonModal(this.dlg);
    this.placeToasts();
    if (fatalShown) return;
    // the "open in another tab" notice cannot be dismissed: should a browser close it anyway, it comes back
    if (this.lock.lost) { setTimeout(() => this.showTabLost(), 0); return; }
    // back to where the player was (the button that opened it), else the map
    const r = this.returnFocus;
    this.returnFocus = null;
    this.focusEl(r && r.isConnected && r.getClientRects().length && !r.closest('[inert]') ? r : this.cv);
    if (this.warnPending) setTimeout(() => this.showSaveTrouble(), 0);
  }

  private openDialog(html: string, mount?: (root: HTMLElement) => void, opts: DialogOpts = {}): void {
    if (fatalShown) return; // nothing may cover the error screen
    const d = this.dlg, wasOpen = d.open;
    if (!wasOpen) {
      const ae = document.activeElement;
      this.returnFocus = ae instanceof HTMLElement && ae !== document.body && !d.contains(ae) ? ae : null;
    }
    const form = document.createElement('form');
    form.className = 'dlg';
    form.noValidate = true;
    form.innerHTML = `<div class="dh">${opts.fixed ? '' : `<button class="x" type="button" aria-label="${t('btn.close')}">${ICON.close}</button>`}</div>${html}`;
    form.addEventListener('submit', (e) => e.preventDefault());
    // Enter in a field triggers the dialog's main action (no real form submission: sandboxed frames block those)
    form.addEventListener('keydown', (e) => {
      const tgt = e.target as HTMLElement;
      if (e.key !== 'Enter' || tgt.tagName !== 'INPUT') return;
      const primary = form.querySelector<HTMLButtonElement>('[data-primary]');
      if (primary) { e.preventDefault(); primary.click(); }
    });
    form.querySelector('.x')?.addEventListener('click', () => this.closeDialog());
    // title and × share a sticky header, so they stay in view on long pages
    const h = form.querySelector('h2');
    if (h) {
      h.id = 'dlg-title';
      h.tabIndex = -1;
      if (opts.small) h.classList.add('sm');
      form.querySelector('.dh')!.prepend(h);
    }
    d.replaceChildren(form);
    this.dhObs.disconnect();
    this.dhObs.observe(form.querySelector('.dh')!);
    this.dlgFixed = !!opts.fixed;
    this.dlgKeep = !!opts.keep || this.dlgFixed;
    // no close request (Escape, back gesture) for a fixed page; elsewhere the browser default
    if (this.dlgFixed) d.setAttribute('closedby', 'none'); else d.removeAttribute('closedby');
    mount?.(form);
    if (!wasOpen) {
      if (!opts.boot && focusAllowed()) d.showModal();
      else openNonModal(d);
    }
    d.scrollTop = 0; // a new page starts at its top
    this.placeToasts();
    $('tutorial').hidden = true;
    $('tip').style.display = 'none';
    // focus the page's first meaningful control (the title on read-only pages); never at start-up
    if (!opts.boot) this.focusEl(form.querySelector<HTMLElement>('[data-focus]') ?? h ?? form.querySelector<HTMLElement>('.x'));
  }

  closeDialog(): void { if (this.dlg.open) this.dlg.close(); }

  openMenu(boot = false): void {
    const g = this.g, primary = this.hasProgress ? t('menu.continue') : t('menu.start');
    const items: [string, string][] = [['new', 'menu.new'], ['missions', 'menu.missions'], ['stats', 'menu.stats'], ['ach', 'menu.achievements'], ['settings', 'menu.settings'], ['help', 'menu.help'], ['save', 'menu.save']];
    const road = '<svg viewBox="0 0 34 34" aria-hidden="true"><rect x="2" y="2" width="30" height="30" rx="9" fill="#5a616c"/><path d="M17 5v5M17 14.5v5M17 24v5" stroke="#f6f1e4" stroke-width="2.4" stroke-linecap="round"/></svg>';
    // the Dorfjahr: colours that belong together, slips on the board, streets from the Werkhof
    const how: [string, string][] = g.year ? [
      [`<svg viewBox="0 0 34 34" aria-hidden="true">${[[10, 12], [24, 12], [17, 24]].map(([x, y], k) => `<circle cx="${x}" cy="${y}" r="7" fill="${QUARTER_COLORS[k]}" stroke="#5a616c" stroke-width="1.2"/>`).join('')}</svg>`, 'menu.how1.y'],
      [ICON.ballot, 'menu.how2.y'],
      [road, 'menu.how3.y'],
    ] : [
      [road, 'menu.how1'],
      [ICON.heart, g.s.sandbox ? 'menu.how2.sb' : 'menu.how2'],
      ['<svg viewBox="0 0 34 34" aria-hidden="true"><circle cx="17" cy="17" r="15" fill="#22305e"/><path d="M21 8.5a9 9 0 1 0 4.5 13.2A7.2 7.2 0 0 1 21 8.5z" fill="#ffd77a"/></svg>', 'menu.how3'],
    ];
    this.openDialog(`
      <h2>Kreiselglück</h2>
      ${this.saveNotices()}
      <p class="lead">${t('menu.lead', { town: g.s.town })}</p>
      <ul class="how">${how.map(([ico, k]) => `<li>${ico}<span>${t(k)}</span></li>`).join('')}</ul>
      <button class="btn primary" type="button" data-primary data-focus data-a="go" style="min-height:50px;font-size:18px">${primary}</button>
      <div class="grid2">${items.map(([a, k]) => `<button class="btn" type="button" data-a="${a}">${t(k)}</button>`).join('')}</div>
      <p class="small">${t(this.savingWorks() ? 'menu.foot' : 'menu.footNoSave')} <span class="ver">${t('menu.version', { v: __APP_VERSION__ })}</span></p>`, (root) => {
      // sound starts on the first gesture of any kind (see the constructor), so the buttons need no unlock
      root.querySelector('[data-a=go]')!.addEventListener('click', () => this.closeDialog());
      for (const b of root.querySelectorAll('[data-a=save-fix]')) b.addEventListener('click', () => this.openSave());
      const on = (a: string, f: () => void) => root.querySelector(`[data-a=${a}]`)!.addEventListener('click', f);
      on('new', () => this.openNewGame());
      on('missions', () => this.openMissions());
      on('settings', () => this.openSettings());
      on('stats', () => this.openStats());
      on('ach', () => this.openAchievements());
      on('help', () => this.openHelp());
      on('save', () => this.openSave());
    }, { boot });
  }

  /**
   * Warnings about saving at the top of the menu. The text is an alert: the menu is built fresh each
   * time, so it is read out as it appears (the start-up menu takes no focus, and opened later, focus
   * lands on the button below). The button stays outside the alert.
   */
  private saveNotices(): string {
    const box = (k: string) => `<div class="warnbox" style="display:grid;gap:8px;justify-items:start"><p role="alert">${t(k)}</p><button class="btn" type="button" data-a="save-fix">${t('save.fix')}</button></div>`;
    if (this.brokenRaw !== null) return box('save.heldNotice');
    let out = this.brokenNotice ? box('toast.saveBroken') : '';
    if (!this.savingWorks()) out += box(this.everSaved ? 'save.failNotice' : this.storeFull ? 'save.fullNotice' : 'save.blockedNotice');
    return out;
  }

  /** The current village holds work worth keeping when something replaces it (a level, or anything built). */
  private worthKeeping(): boolean {
    return this.g.canUndo() || villageWorthKeeping(this.g.s);
  }

  /** Under a "replace?" question: names the village that would drop out of the "previous village" slot. */
  private prevDropsHtml(): string {
    const prev = this.previous();
    return prev ? `<p class="small">${t('save.prevDrops', { town: prev.state.town, line: this.villageLine(prev.state) })}</p>` : '';
  }

  /** "Level 5 · 120 trips" (plain text) for confirmations. */
  private villageLine(S: GameState): string {
    return tt('save.villageLine', { level: num(S.level), count: S.trips });
  }

  /** Puts the current village into the "previous village" slot before it is replaced. */
  private keepPrevious(): void {
    if (!this.worthKeeping()) return;
    const json = JSON.stringify(serialize(this.g.s));
    this.prevMem = json;
    this.prevStored = !this.lock.lost && write(PREV_KEY, json);
  }

  /** The village in the "previous village" slot, if any. `temp`: only in memory, gone after a reload. */
  private previous(): { state: GameState; temp: boolean } | null {
    const raw = this.prevMem ?? read(PREV_KEY);
    if (!raw) return null;
    try { return { state: deserialize(JSON.parse(raw)), temp: this.prevMem !== null && !this.prevStored }; } catch { return null; }
  }

  /** Swaps another village in and saves it. */
  private swapIn(g: Game, warm: boolean, progress: boolean): void {
    this.setGame(g, warm);
    this.hasProgress = progress;
    this.save();
    this.closeDialog();
  }

  /** Brings back the previous village; the current one takes its place in the slot. */
  private restorePrevious(state: GameState): void {
    const cur = this.worthKeeping() ? JSON.stringify(serialize(this.g.s)) : null;
    const g = new Game(state);
    g.addGateIfMissing();
    this.swapIn(g, true, true);
    if (cur) {
      this.prevMem = cur;
      this.prevStored = !this.lock.lost && write(PREV_KEY, cur);
    } else {
      this.prevMem = null;
      this.prevStored = false;
      if (!this.lock.lost) remove(PREV_KEY);
    }
    this.toast(tt('toast.restored', { town: g.s.town }), undefined, 'now');
  }

  /** The page for founding a new village; `mode` is chosen at first (the current village's by default). */
  openNewGame(mode: GameMode = this.g.s.mode): void {
    const S = this.g.s, keep = this.worthKeeping();
    // with a mouse the name field gets focus; on touch screens that would pop up the keyboard
    const typeFirst = typeof matchMedia === 'function' && matchMedia('(pointer: fine)').matches;
    const radio = (name: string, v: string, title: string, desc: string, checked: boolean, focus = false, ico = '') =>
      `<label class="card"><input type="radio" name="${name}" value="${v}"${checked ? ' checked' : ''}${focus ? ' data-focus' : ''}><span class="cb">${ico ? `<i class="ci">${ico}</i>` : ''}<b>${title}</b>${desc ? `<span>${desc}</span>` : ''}</span></label>`;
    // the Dorfjahr's card shows a little Jahresband, one block per season
    const playIcon: Record<GameMode, string> = {
      year: `<svg viewBox="0 0 24 24" aria-hidden="true">${['#7fbf5a', '#3f8f34', '#d4823a', '#8fb4d6'].map((c, k) => `<rect x="${1 + k * 5.75}" y="3" width="4.75" height="18" rx="1.5" fill="${c}"/>`).join('')}</svg>`,
      cozy: ICON.heart, sandbox: ICON.tree,
    };
    this.openDialog(`
      <h2>${t('new.title')}</h2>
      ${keep ? `<p class="warnbox">${t('new.replace', { town: S.town })}</p>` : ''}
      <label class="field" for="nv-name">${t('new.name')}<input class="input" id="nv-name" maxlength="28" autocomplete="off" placeholder="Mattenwil"${typeFirst ? ' data-focus' : ''}></label>
      <fieldset><legend>${t('new.map')}</legend><div class="cards">${(['river', 'lake', 'alps'] as MapType[]).map((m) => radio('map', m, t('map.' + m), t(`map.${m}.d`), m === S.mapType, m === S.mapType && !typeFirst)).join('')}</div></fieldset>
      <fieldset><legend>${t('new.size')}</legend><div class="seg">${(['S', 'M', 'L'] as MapSize[]).map((z) => radio('size', z, t('size.' + z), '', z === (S.size ?? 'S'))).join('')}</div></fieldset>
      <fieldset><legend>${t('new.mode')}</legend><div class="cards modes">${(['year', 'cozy', 'sandbox'] as GameMode[]).map((m) => radio('mode', m, t('mode.' + m), t('mode.' + m + '.d'), m === mode, false, playIcon[m])).join('')}</div>
        <label class="hardrow" for="nv-hard"><span><b>${t('new.hard')}</b><span class="small">${t('new.hard.d')}</span></span><input type="checkbox" class="switch" id="nv-hard"${mode === 'year' ? '' : ' disabled'}></label></fieldset>
      <label class="field" for="nv-seed">${t('new.seed')}<input class="input" id="nv-seed" inputmode="numeric" pattern="[0-9]*" maxlength="9" autocomplete="off"></label>
      <div class="btns" id="nv-btns"><button class="btn primary" type="button" data-primary data-a="go">${t('new.go')}</button><button class="btn" type="button" data-a="back">${t('btn.back')}</button></div>
      ${keep ? `<div class="warnbox" id="nv-confirm" hidden style="display:grid;gap:10px;scroll-margin-bottom:32px"><p tabindex="-1" style="outline:none"><b>${t('new.replaceQ', { town: S.town })}</b> ${esc(this.villageLine(S))}</p>${this.prevDropsHtml()}<div class="btns"><button class="btn primary" type="button" data-a="yes">${t('new.replaceYes')}</button><button class="btn" type="button" data-a="no">${t('new.cancel')}</button></div></div>` : ''}`, (root) => {
      const val = (n: string) => (root.querySelector(`input[name=${n}]:checked`) as HTMLInputElement).value;
      const btns = root.querySelector('#nv-btns') as HTMLElement, confirm = root.querySelector<HTMLElement>('#nv-confirm');
      // the Herausforderung belongs to the Dorfjahr
      const hard = root.querySelector<HTMLInputElement>('#nv-hard')!;
      for (const r of root.querySelectorAll<HTMLInputElement>('input[name=mode]')) {
        r.addEventListener('change', () => { hard.disabled = val('mode') !== 'year'; if (hard.disabled) hard.checked = false; });
      }
      const found = () => {
        const seedTxt = (root.querySelector('#nv-seed') as HTMLInputElement).value.replace(/\D/g, ''), m = val('mode') as GameMode;
        const g = createGame({
          mapType: val('map') as MapType, size: val('size') as MapSize, mode: m, sandbox: m === 'sandbox', hard: m === 'year' && hard.checked,
          town: (root.querySelector('#nv-name') as HTMLInputElement).value, seed: seedTxt ? Number(seedTxt) : undefined,
          portrait: this.portrait(),
        });
        this.keepPrevious();
        this.input.cameraMoved = false;
        this.swapIn(g, false, false);
        if (g.s.sandbox) this.toast(tt('toast.sandbox'), undefined, 'now');
      };
      root.querySelector('[data-a=back]')!.addEventListener('click', () => this.openMenu());
      // with progress at stake, "found" (also Enter in a field) only asks; the village is replaced on "yes"
      root.querySelector('[data-a=go]')!.addEventListener('click', () => {
        if (!confirm) { found(); return; }
        btns.hidden = true;
        confirm.hidden = false;
        confirm.scrollIntoView({ block: 'nearest' });
        this.focusEl(confirm.querySelector<HTMLElement>('p'));
      });
      confirm?.querySelector('[data-a=yes]')!.addEventListener('click', found);
      confirm?.querySelector('[data-a=no]')!.addEventListener('click', () => {
        confirm.hidden = true;
        btns.hidden = false;
        this.focusEl(root.querySelector<HTMLElement>('[data-a=go]'));
      });
    }, { keep: true });
  }

  openSettings(): void {
    const s = this.settings;
    const vol = (v: number) => pct(v * 100);
    this.openDialog(`
      <h2>${t('set.title')}</h2>
      <div>
        <div class="setrow"><span id="st-lang-l">${t('set.lang')}</span><span class="seg" role="radiogroup" aria-labelledby="st-lang-l">${(['de', 'en'] as Lang[]).map((l) => `<label class="card"><input type="radio" name="lang" value="${l}"${s.lang === l ? ' checked data-focus' : ''}><span class="cb"><b>${l === 'de' ? 'Deutsch' : 'English'}</b></span></label>`).join('')}</span></div>
        <p class="mutehint" id="st-mute"${s.muted ? '' : ' hidden'}><span>${t('set.mutedHint')}</span><button class="btn" type="button" data-a="unmute">${t('set.unmute')}</button></p>
        <label class="setrow" for="st-music"><span>${t('set.music')}</span><input type="range" id="st-music" min="0" max="1" step="0.05" value="${s.music}" aria-valuetext="${vol(s.music)}"></label>
        <label class="setrow" for="st-sfx"><span>${t('set.sfx')}</span><input type="range" id="st-sfx" min="0" max="1" step="0.05" value="${s.sfx}" aria-valuetext="${vol(s.sfx)}"></label>
        <label class="setrow" for="st-motion"><span>${t('set.motion')}</span><input type="checkbox" class="switch" id="st-motion"${s.reducedMotion ? ' checked' : ''}></label>
        <label class="setrow" for="st-grid"><span>${t('set.grid')}</span><input type="checkbox" class="switch" id="st-grid"${s.grid ? ' checked' : ''}></label>
        <label class="setrow" for="st-night"><span>${t('set.nightFast')}</span><input type="checkbox" class="switch" id="st-night"${s.nightFast ? ' checked' : ''}></label>
      </div>
      <div class="btns"><button class="btn primary" type="button" data-a="back">${t('btn.back')}</button></div>`, (root) => {
      const persist = () => saveSettings(s);
      for (const r of root.querySelectorAll<HTMLInputElement>('input[name=lang]')) {
        r.addEventListener('change', () => {
          s.lang = r.value as Lang;
          setLang(s.lang);
          persist();
          this.buildTools();
          this.applyStaticTexts();
          this.refreshTools();
          this.setPaused(this.paused);
          this.applyAudio();
          this.lastNight = null;
          this.moneyShown = NaN;
          this.cv.setAttribute('aria-label', tt('a11y.canvas', { town: this.g.s.town }));
          if (this.inspected) this.renderInspector(true);
          this.hud();
          this.goals();
          $('tutorial').dataset.html = '';
          this.openSettings();
        });
      }
      const hint = root.querySelector<HTMLElement>('#st-mute')!;
      const unmute = () => { s.muted = false; hint.hidden = true; this.applyAudio(); };
      // a slider plays a short sample at its new volume; moving it while muted turns sound back on
      const slider = (id: string, set: (v: number) => void, sample: () => void) => {
        const el = root.querySelector<HTMLInputElement>('#' + id)!;
        el.addEventListener('input', () => {
          const v = Number(el.value);
          set(v);
          el.setAttribute('aria-valuetext', vol(v));
          this.audio.unlock();
          if (s.muted) unmute(); else this.applyAudio();
          sample();
          persist();
        });
      };
      slider('st-music', (v) => { s.music = v; }, () => this.audio.previewMusic());
      slider('st-sfx', (v) => { s.sfx = v; }, () => this.audio.sfx('trip'));
      root.querySelector('[data-a=unmute]')!.addEventListener('click', () => {
        unmute();
        persist();
        this.focusEl(root.querySelector<HTMLElement>('#st-music'));
      });
      (root.querySelector('#st-motion') as HTMLInputElement).addEventListener('change', (e) => { s.reducedMotion = (e.target as HTMLInputElement).checked; this.applyMotion(); persist(); });
      (root.querySelector('#st-grid') as HTMLInputElement).addEventListener('change', (e) => { s.grid = (e.target as HTMLInputElement).checked; this.r.opts.showGrid = s.grid; persist(); });
      (root.querySelector('#st-night') as HTMLInputElement).addEventListener('change', (e) => { s.nightFast = (e.target as HTMLInputElement).checked; persist(); });
      root.querySelector('[data-a=back]')!.addEventListener('click', () => this.openMenu());
    }, { small: true, keep: true });
  }

  openStats(): void {
    // the Dorfjahr counts hearts and Ruhetage; it has no mood to keep, no day trippers and no commuters
    const g = this.g, S = g.s, year = g.year, daysKey = year ? 'stats.daysYear' : 'stats.days';
    const days = [...S.stats.days.slice(-13), { ...g.todayStats(), today: true }] as ({ day: number; trips: number; time: number } & { today?: boolean })[];
    const max = Math.max(1, ...days.map((d) => d.trips));
    let roads = 0, kreisel = 0, lights = 0, bridges = 0;
    for (let i = 0; i < S.road.length; i++) {
      if (!S.road[i]) continue;
      roads++;
      if (S.kind[i] === KIND.ROUNDABOUT) kreisel++;
      if (S.kind[i] === KIND.LIGHT) lights++;
      if (S.ter[i] === TER.WATER) bridges++;
    }
    const recent = S.stats.days.slice(-3);
    const tripsR = recent.reduce((a, d) => a + d.trips, 0) + g.todayStats().trips;
    const timeR = recent.reduce((a, d) => a + d.time, 0) + g.todayStats().time;
    const avg = tripsR ? tt('stats.sec', { n: num(Math.round(timeR / tripsR)) }) : '–';
    const kpi = (v: string | number, k: string) => `<div class="kpi"><b>${esc(String(v))}</b><span>${t(k)}</span></div>`;
    const chart = days.length > 1 || days[0].trips > 0
      ? `<div class="chart" style="--n:${days.length}" role="img" aria-label="${esc(`${tt(daysKey)}. ${days.map((d) => `${d.today ? tt('stats.today') : tt('stats.dayN', { n: d.day })}: ${d.trips}`).join(', ')}`)}">${days.map((d) => `<div><em>${d.trips}</em><i class="${d.today ? 'today' : ''}" style="height:${(d.trips / max) * 100}%"></i></div>`).join('')}</div>
         <div class="chart-x" style="--n:${days.length}">${days.map((d) => `<span>${d.today ? t('stats.today') : d.day}</span>`).join('')}</div>`
      : `<p class="small">${t('stats.empty')}</p>`;
    // how people got around in the last days: the modal split
    const modes: Record<Mode, number> = { car: 0, walk: 0, bus: 0, train: 0 };
    for (const d of [...recent, g.todayStats()]) if (d.modes) for (const m of Object.keys(modes) as Mode[]) modes[m] += d.modes[m];
    const mTotal = modes.car + modes.walk + modes.bus + modes.train;
    const MODE_COL: Record<Mode, string> = { car: '#d9503f', walk: '#4f9a3c', bus: '#f0a24a', train: '#2f7fc1' };
    const share = (m: Mode) => (mTotal ? Math.round((modes[m] * 100) / mTotal) : 0);
    const split = mTotal
      ? `<div class="split" role="img" aria-label="${esc(`${tt('stats.split')}: ${(Object.keys(modes) as Mode[]).map((m) => `${tt('mode.' + m)} ${pct(share(m))}`).join(', ')}`)}">${(Object.keys(modes) as Mode[]).filter((m) => modes[m]).map((m) => `<i style="flex:${modes[m]};background:${MODE_COL[m]}"></i>`).join('')}</div>
         <div class="legend" aria-hidden="true">${(Object.keys(modes) as Mode[]).map((m) => `<span><i style="background:${MODE_COL[m]}"></i>${ICON[MODE_ICON[m]]}${t('mode.' + m)} ${pct(share(m))}</span>`).join('')}</div>`
      : `<p class="small">${t('stats.splitEmpty')}</p>`;
    const st = g.status(), h3 = (k: string) => `<h3 style="margin:0;font:600 16px Fredoka,Nunito,sans-serif">${t(k)}</h3>`;
    const transit = S.lines.length || S.stats.busRides || S.stats.trainRides || S.stats.stations;
    this.openDialog(`
      <h2>${t('stats.title')}</h2>
      <div class="kpis">${kpi(num(S.trips), year ? 'stats.hearts' : 'stats.trips')}${kpi(avg, 'stats.avg')}${kpi(num(st.population), 'stats.people')}${year ? kpi(num(S.yr?.rests ?? 0), 'stats.rests') : kpi(pct(S.mood), 'stats.mood')}</div>
      ${h3(daysKey)}
      ${chart}
      ${h3('stats.split')}
      ${split}
      ${transit ? `<div class="kpis">${kpi(num(S.lines.length), 'stats.lines')}${kpi(num(S.stats.busRides), 'stats.busRides')}${kpi(num(S.stats.trainRides), 'stats.trainRides')}${year ? '' : kpi(num(S.stats.visitors), 'stats.visitors')}</div>` : ''}
      <div class="kpis">${kpi(num(g.houses().length), 'stats.families')}${kpi(num(S.stats.walks), 'stats.walks')}${year ? '' : kpi(num(S.stats.commutes), 'stats.commutes')}${kpi(num(S.stats.parks), 'stats.parks')}</div>
      <div class="kpis k5">${kpi(num(roads), 'stats.roads')}${kpi(num(kreisel), 'stats.kreisel')}${kpi(num(lights), 'stats.lights')}${kpi(num(bridges), 'stats.bridges')}${kpi(num(S.stats.deliveries), 'stats.deliveries')}</div>
      <p class="small">${esc(S.town)} · ${t('map.' + S.mapType)} · ${t('size.' + S.size)} · ${t('stats.seed', { seed: S.seed })}</p>
      <div class="btns"><button class="btn primary" type="button" data-a="back">${t('btn.back')}</button></div>`, (root) => {
      root.querySelector('[data-a=back]')!.addEventListener('click', () => this.openMenu());
    }, { small: true });
  }

  openAchievements(): void {
    const g = this.g, S = g.s;
    // badges belong to the player: free building shows the ones earned in other villages
    const own = S.sandbox ? this.badges : S.achievements, shown = ACHIEVEMENTS.filter((a) => g.year || !a.year);
    const got = shown.filter((a) => own[a.id]).length, n = shown.length;
    this.openDialog(`
      <h2>${t('ach.title')}</h2>
      <p class="small">${!S.sandbox ? t('ach.count', { a: got, b: n }) : got ? t('ach.sandboxKept', { a: got, b: n }) : t('ach.sandbox')}</p>
      <div class="badges">${shown.map((a) => {
        const on = !!own[a.id], v = Math.min(a.target, a.value(g));
        const level = a.id === 'level5' || a.id === 'level10';
        const label = level ? t('ach.levelNow', { n: S.level }) : t('ach.progress', { a: v, b: a.target });
        const progress = !on && !S.sandbox && a.target > 1
          ? `<small class="prog"><span class="pbar"><span style="width:${Math.round((v / a.target) * 100)}%"></span></span>${label}</small>` : '';
        return `<div class="badge${on ? '' : ' off'}">${badge(a.id, on)}<div><b>${t('ach.' + a.id)}</b><span>${t(`ach.${a.id}.d`)}</span>${progress}</div></div>`;
      }).join('')}</div>
      <div class="btns"><button class="btn primary" type="button" data-a="back">${t('btn.back')}</button></div>`, (root) => {
      root.querySelector('[data-a=back]')!.addEventListener('click', () => this.openMenu());
    }, { small: true });
  }

  openHelp(): void {
    this.openDialog(`
      <h2>${t('help.title')}</h2>
      <div class="help">${[...(this.g.year ? ['year', 'build', 'junctions', 'driveways'] : ['goal', 'build', 'junctions', 'driveways', 'goods', 'people', 'transit', 'rail', 'challenges', 'mood']), 'camera', ...(touchUI() ? [] : ['keys'])].map((k) => `<p>${t(hintKey('help.' + k), { key: undoKey(), pct: pct(MOOD_GROWTH) })}</p>`).join('')}</div>
      <div class="btns"><button class="btn primary" type="button" data-a="back">${t('btn.back')}</button></div>`, (root) => {
      root.querySelector('[data-a=back]')!.addEventListener('click', () => this.openMenu());
    }, { small: true });
  }

  /** "Angenommen: Strassenstücke ×6 für den Werkhof." (the rail kit names all its parts) */
  private votedText(item: InvKey, n: number): string {
    return item === 'train' ? tt('toast.votedTrain') : tt('toast.voted', { item: cap(tt('inv.' + item)), n: num(n) });
  }

  /** The year is over and the Dorfchronik waits for an answer. */
  private chronicleDue(): boolean {
    const yr = this.g.s.yr;
    return !!yr && yr.ended && !yr.cont;
  }

  /** Where the best years are kept: per map type and size ('river-S'). */
  private recordKey(): string {
    return `${this.g.s.mapType}-${this.g.s.size}`;
  }

  /**
   * Opens what the Dorfjahr waits for once no other page is up: the chronicle when the year is over,
   * else the open town meeting. Both live in the save, so they come back after a reload.
   */
  private yearDue(): void {
    const yr = this.g.s.yr;
    if (!yr || !this.booted || fatalShown || this.lock.lost) return;
    // end-to-end runs without votes take slip A at once
    if (yr.vote && this.e2e?.votes === false) this.g.vote('a');
    if (this.dialogOpen) return;
    if (this.chronicleDue()) this.openChronicle();
    else if (yr.vote) this.openBallot(yr.vote);
  }

  /** The town meeting: two ballot slips; the chosen one is stamped, then its pieces go to the Werkhof. */
  private openBallot(v: VoteState): void {
    const calm = this.settings.reducedMotion;
    const slip = (k: 'a' | 'b') => {
      const it = v[k], id = 'vb-' + k;
      const what = it.item === 'train' ? t('vote.train') : `${cap(t('inv.' + it.item))} ×${num(it.n)}`;
      return `<button class="ballot" type="button" data-v="${k}" aria-labelledby="${id}-k ${id}-i" aria-describedby="${id}-d"${k === 'a' ? ' data-focus' : ''}><span class="paper">
        <span class="bk" id="${id}-k">${t('vote.slip', { k: k.toUpperCase() })}</span>
        <span class="bi">${ICON[PIECE_ICON[it.item]]}</span>
        <b class="bn" id="${id}-i">${what}</b>
        <span class="bd" id="${id}-d">${t('vote.d.' + it.item)}</span>
        <span class="stamp" aria-hidden="true">${t('vote.stamp')}</span>
      </span></button>`;
    };
    this.openDialog(`
      <h2>${t('vote.title')}</h2>
      <p class="lead">${t('vote.lead', { n: v.day, road: v.base })}</p>
      <div class="ballots">${slip('a')}${slip('b')}</div>`, (root) => {
      let cast = false;
      for (const b of root.querySelectorAll<HTMLButtonElement>('.ballot')) {
        b.addEventListener('click', () => {
          if (cast) return;
          cast = true;
          const pick = b.dataset.v as 'a' | 'b';
          root.classList.add('cast');
          b.classList.add('stamped');
          for (const o of root.querySelectorAll('.ballot')) o.setAttribute('aria-disabled', 'true');
          // the stamp lands with its sound (still, with reduced motion); the meeting's own stamp sound is then left out
          const done = () => {
            this.hush = 'stamp';
            const ok = this.g.vote(pick);
            this.hush = null;
            if (root.isConnected) this.closeDialog();
            if (!ok) return;
            this.toast(this.votedText(v[pick].item, v[pick].n), 4500);
            this.hasProgress = true;
            this.save();
          };
          setTimeout(() => this.audio.sfx('stamp'), calm ? 0 : STAMP_HIT_MS);
          setTimeout(done, STAMP_MS);
        });
      }
    }, { fixed: true });
  }

  /** The Dorfchronik at the end of the year (or of a Herausforderung): hearts, stars, the seasons and the days worth telling. */
  private openChronicle(): void {
    const g = this.g, S = g.s, yr = S.yr!, early = yr.early, hearts = S.trips, stars = yearStars(S);
    const days = yr.chron.filter((c) => c.day <= YEAR.days);
    const seasons = [0, 1, 2, 3].map((s) => days.reduce((a, c) => a + (Math.floor((c.day - 1) / SEASON_DAYS) === s ? c.hearts : 0), 0));
    const told = chronicleHighlights(S, CHRON_LINES).map((h) => {
      const d = h.d, html = h.k === 'quarter' ? t('chron.q', { d, quarter: tt('q.' + h.q) })
        : h.k === 'dest' ? t('chron.dest', { d, shop: afterColon(tt('the.' + h.t, { count: 1 })) })
          : h.k === 'rest' ? t('chron.rest', { d, at: tt('at.' + h.t) })
            : t('chron.pick', { d, item: h.item === 'train' ? tt('chron.kit') : tt('inv.' + h.item) });
      // a new quarter and its first place wear the quarter's colour
      return `<li class="${h.k}"${h.k === 'quarter' || h.k === 'dest' ? ` style="--qc:${QUARTER_COLORS[h.q]}"` : ''}>${html}</li>`;
    });
    // an earlier year on this map that did better (this one was noted as the year ended)
    const best = early ? 0 : readRecords()[this.recordKey()] ?? 0;
    // the year's badges, given as it ended
    const badges = ACHIEVEMENTS.filter((a) => a.year && S.achievements[a.id]).map((a) => tt('ach.' + a.id));
    this.openDialog(`
      <h2>${t('chron.title', { town: S.town })}</h2>
      <p class="lead">${early ? t('chron.early', { n: g.dayN() }) : t('chron.lead')}</p>
      <div class="chero">
        <span class="cheart" aria-hidden="true">${ICON.heart}</span>
        <div><b>${t('chron.hearts', { count: hearts })}</b>
          <p class="stars cstars">${[0, 1, 2].map((q) => `<span class="${q < stars ? 'on' : ''}" aria-hidden="true">${ICON.star}</span>`).join('')}<em>${t('chron.stars', { n: stars })}</em></p>
          <span>${t('chron.rests', { count: yr.rests })}</span>
          ${best > hearts ? `<span class="small">${t('chron.best', { n: num(best) })}</span>` : ''}
          ${badges.length ? `<span class="small">${t('chron.badges', { list: list(badges) })}</span>` : ''}</div>
      </div>
      <ul class="cseasons">${seasons.map((n, s) => `<li class="s${s}"><span class="sr">${t('chron.season', { season: tt('season.' + s), count: n })}</span><span aria-hidden="true">${t('season.' + s)}</span><b aria-hidden="true">${ICON.heart}${num(n)}</b></li>`).join('')}</ul>
      ${told.length ? `<h3 class="ctitle">${t('chron.days')}</h3><ol class="ctime">${told.join('')}</ol>` : ''}
      <div class="btns cfoot"><button class="btn primary" type="button" data-primary data-focus data-a="go">${t(early ? 'chron.soft' : 'chron.continue')}</button><button class="btn" type="button" data-a="new">${t('chron.new')}</button></div>`, (root) => {
      root.querySelector('[data-a=go]')!.addEventListener('click', () => {
        g.continueYear(early);
        this.hasProgress = true;
        this.save();
        this.closeDialog();
      });
      root.querySelector('[data-a=new]')!.addEventListener('click', () => this.openNewGame('year'));
    }, { fixed: true });
  }

  /** Copies text: the clipboard API first, then the old way. True only if it really worked. */
  private async copyText(text: string, area: HTMLTextAreaElement): Promise<boolean> {
    area.focus();
    area.select();
    try { await navigator.clipboard.writeText(text); return true; } catch { /* blocked or missing */ }
    // keep the text selected, so the player can still copy it by hand
    area.focus();
    area.select();
    try { return document.execCommand('copy'); } catch { return false; }
  }

  /** Export, import, the previous village and backups. `note` is a short status line at the top. */
  openSave(note = ''): void {
    const S = this.g.s, code = exportString(S), held = this.brokenRaw;
    const backup = held ?? read(BACKUP_KEY), prev = this.previous();
    this.brokenNotice = false;
    const h3 = (k: string) => `<h3 style="margin:0;font:600 17px Fredoka,Nunito,sans-serif">${t(k)}</h3>`;
    const backupHtml = backup === null ? '' : `<details${held !== null ? ' open' : ''}><summary>${t(held !== null ? 'save.backupHeld' : 'save.backup')}</summary><div style="display:grid;gap:10px;margin-top:10px">
        <p class="small">${t(held !== null ? 'save.backupHeldD' : 'save.backupD')}</p>
        <textarea class="input" id="sv-bak" readonly aria-label="${t('save.backup')}">${esc(backup)}</textarea>
        ${held !== null ? `<div class="btns"><button class="btn" type="button" data-a="bak-copy">${t('save.copy')}</button><button class="btn" type="button" data-a="bak-drop">${t('save.discard')}</button></div><p class="small" id="sv-bak-st" role="status"></p>` : ''}
      </div></details>`;
    this.openDialog(`
      <h2>${t('save.title')}</h2>
      ${note ? `<p class="small" id="sv-note" role="status" tabindex="-1" data-focus style="outline:none">${esc(note)}</p>` : ''}
      ${this.savingWorks() || held !== null ? '' : `<p class="warnbox">${t('save.notSaved')}</p>`}
      ${held !== null ? backupHtml : ''}
      ${h3('save.export')}
      <p class="small">${t('save.exportD')}</p>
      <textarea class="input" id="sv-out" readonly aria-label="${t('save.export')}">${esc(code)}</textarea>
      <div class="btns" style="align-items:center"><button class="btn" type="button" data-a="copy"${note ? '' : ' data-focus'}>${t('save.copy')}</button><span class="small" id="sv-copy" role="status" style="flex:1 1 220px"></span></div>
      ${prev ? `${h3('save.prev')}
      <p class="small">${t('save.prevD', { town: prev.state.town, line: this.villageLine(prev.state) })}${prev.temp ? ` ${t('save.prevTemp')}` : ''}</p>
      <div class="btns"><button class="btn" type="button" data-a="restore">${t('save.restore', { town: prev.state.town })}</button></div>` : ''}
      ${h3('save.import')}
      <p class="small">${t('save.importD')}</p>
      <textarea class="input" id="sv-in" aria-label="${t('save.import')}" spellcheck="false"></textarea>
      <p class="err" id="sv-err" role="alert" hidden></p>
      <div class="warnbox" id="sv-confirm" hidden style="display:grid;gap:10px;scroll-margin-bottom:32px"><p tabindex="-1" style="outline:none"></p>${this.prevDropsHtml()}<div class="btns"><button class="btn primary" type="button" data-a="yes">${t('save.replaceYes')}</button><button class="btn" type="button" data-a="no">${t('new.cancel')}</button></div></div>
      ${held === null ? backupHtml : ''}
      <div class="btns" id="sv-btns"><button class="btn primary" type="button" data-primary data-a="load">${t('save.load')}</button><button class="btn" type="button" data-a="back">${t('btn.back')}</button></div>`, (root) => {
      const $r = <E extends HTMLElement = HTMLElement>(sel: string) => root.querySelector(sel) as E;
      const out = $r<HTMLTextAreaElement>('#sv-out'), inp = $r<HTMLTextAreaElement>('#sv-in');
      const err = $r('#sv-err'), confirm = $r('#sv-confirm'), btns = $r('#sv-btns');
      const copyBtn = $r<HTMLButtonElement>('[data-a=copy]'), copySt = $r('#sv-copy');
      let copyT = 0;
      // the result shows in the dialog (it stays there) and as a toast right away
      copyBtn.addEventListener('click', async () => {
        const ok = await this.copyText(code, out);
        copySt.textContent = tt(ok ? 'toast.copied' : 'toast.copyFailed');
        this.toast(tt(ok ? 'toast.copied' : 'toast.copyFailed'), ok ? undefined : 6000, 'now');
        clearTimeout(copyT);
        if (!ok) return;
        copyBtn.textContent = tt('save.copied');
        copyT = window.setTimeout(() => { copyBtn.textContent = tt('save.copy'); }, 2000);
      });
      if (held !== null) {
        // the old save may be overwritten once the player has copied it or let it go
        const release = (msg: string) => {
          this.brokenRaw = null;
          const ok = this.save();
          this.openSave([msg, ok ? tt('save.resumed') : ''].filter(Boolean).join(' '));
        };
        $r('[data-a=bak-copy]').addEventListener('click', async () => {
          if (await this.copyText(held, $r<HTMLTextAreaElement>('#sv-bak'))) release(tt('toast.copied'));
          else $r('#sv-bak-st').textContent = tt('toast.copyFailed');
        });
        $r('[data-a=bak-drop]').addEventListener('click', () => release(''));
      }
      root.querySelector('[data-a=restore]')?.addEventListener('click', () => { if (prev) this.restorePrevious(prev.state); });
      let parsed: GameState | null = null;
      const load = () => {
        if (!parsed) return;
        const g = new Game(parsed);
        g.addGateIfMissing();
        this.keepPrevious();
        this.swapIn(g, true, true);
        this.toast(tt('toast.imported', { town: g.s.town }), undefined, 'now');
      };
      // the error is announced, tied to the field, and goes away once the text changes
      const reset = () => {
        parsed = null;
        err.hidden = true;
        err.textContent = '';
        inp.removeAttribute('aria-invalid');
        inp.removeAttribute('aria-describedby');
        confirm.hidden = true;
        btns.hidden = false;
      };
      inp.addEventListener('input', reset);
      $r('[data-a=load]').addEventListener('click', () => {
        try { parsed = importString(inp.value); } catch {
          parsed = null;
          err.hidden = false;
          err.textContent = tt('save.invalid');
          inp.setAttribute('aria-invalid', 'true');
          inp.setAttribute('aria-describedby', 'sv-err');
          return;
        }
        if (!this.worthKeeping()) { load(); return; }
        // replacing a village with progress needs a clear "yes"
        const q = confirm.querySelector('p')!;
        q.innerHTML = `<b>${t('save.replaceQ', { town: S.town, other: parsed.town })}</b> ${esc(this.villageLine(S))}. ${t('save.replaceD')}`;
        btns.hidden = true;
        confirm.hidden = false;
        confirm.scrollIntoView({ block: 'nearest' });
        this.focusEl(q);
      });
      confirm.querySelector('[data-a=yes]')!.addEventListener('click', load);
      confirm.querySelector('[data-a=no]')!.addEventListener('click', () => { reset(); this.focusEl(inp); });
      $r('[data-a=back]').addEventListener('click', () => this.openMenu());
    }, { small: true, keep: true });
  }
}

/** Shows a friendly error screen above everything and stops the game loop. It only promises a saved village when saving works. */
export function showFatal(err: unknown): void {
  const el = document.getElementById('fatal') as HTMLDialogElement | null;
  if (!el || fatalShown) return;
  fatalShown = true;
  // an open menu would sit on top and keep the page inert: close it first
  for (const d of document.querySelectorAll<HTMLDialogElement>('dialog[open]')) {
    if (d === el) continue;
    d.close();
    closeNonModal(d);
  }
  const msg = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
  // promise a saved village only when saving works; otherwise offer the save code to copy
  let text = t('err.text'), rescue = '';
  if (fatalHooks && !fatalHooks.saved()) {
    let code = '';
    try { code = fatalHooks.code(); } catch { code = ''; }
    text = t(code ? 'err.textUnsaved' : 'err.textNoSave');
    if (code) rescue = `<textarea class="input" readonly aria-label="${t('save.export')}">${esc(code)}</textarea>`;
  }
  el.innerHTML = `<h2 id="fatal-t">${t('err.title')}</h2><p id="fatal-d">${text}</p>${rescue}<details><summary>${t('err.details')}</summary><pre>${esc(msg)}</pre></details><button class="btn primary" type="button">${t('err.reload')}</button>`;
  const btn = el.querySelector('button')!;
  btn.addEventListener('click', () => location.reload());
  const show = () => {
    try {
      if (focusAllowed()) { el.showModal(); btn.focus(); } else openNonModal(el);
    } catch {
      openNonModal(el);
    }
  };
  // the screen must stay: closedby="none" keeps Escape from closing it, and where that is not
  // supported, a repeated Escape may still close it (the browser stops honouring preventDefault)
  el.addEventListener('cancel', (e) => e.preventDefault());
  el.addEventListener('close', () => { closeNonModal(el); show(); });
  show();
  console.error(err);
}

/** Is the shop open right now? */
function isOpenNow(g: Game, b: Building): boolean {
  const h = g.hour();
  return isOpen(b.t, h);
}

export { isShop };
