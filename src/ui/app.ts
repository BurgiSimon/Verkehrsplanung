import { ACHIEVEMENTS } from '../core/achievements';
import {
  COST, KIND, LEVEL_BONUS, LIGHT_DEFAULT, LIGHT_MAX, LIGHT_MIN, MAX_HOUSES, MOOD_GROWTH, ROAD, SIM_DT, STOCK_MAX, T, TER, UNLOCK, houseCap, tripsForLevel,
  type MapSize, type MapType, type Tool,
} from '../core/constants';
import { Game, createGame, isShop } from '../core/game';
import { planTrip } from '../core/routing';
import { BACKUP_KEY, LEGACY_KEY, SAVE_KEY, deserialize, exportString, importString, serialize } from '../core/save';
import type { Building, GameEvent, GameState, Vehicle } from '../core/types';
import { AudioEngine } from '../audio/audio';
import { Camera, type Box, type Panels } from '../render/camera';
import { Renderer, type Selection } from '../render/renderer';
import { icon as drawIcon } from '../render/sprites';
import { saveSettings, type Settings } from '../settings';
import {
  PREV_KEY, TabLock, canStore, cleanBadges, mergeBadges, read, readBadges, remove, storeBadges, tryWrite, worthKeeping as villageWorthKeeping, write,
  type Badges,
} from '../storage';
import { ICON, badge, face } from './icons';
import { cap, esc, getLang, list, money, num, pct, setLang, t, tt, type Lang } from './i18n';
import { Input } from './input';
import { ToastQueue, type ToastPrio } from './toasts';

const TOOLS: Tool[] = ['road', 'main', 'kreisel', 'ampel', 'tree', 'erase'];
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
/** Phone layouts (same as the CSS): bottom-sheet inspector in portrait, side panel in landscape. */
const PHONE_MQ = '(max-width:600px), (max-height:500px) and (orientation:landscape)';
const phone = () => typeof matchMedia === 'function' && matchMedia(PHONE_MQ).matches;
/** Short landscape phones (same as the CSS): room for one toast at a time. */
const oneToast = () => typeof matchMedia === 'function' && matchMedia('(max-height:500px) and (orientation:landscape)').matches;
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
  dialogOpen = false;
  /** The menu offers "continue" rather than "let's go". */
  hasProgress = false;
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
  private lastFace = '';
  private lastNight: boolean | null = null;
  private moneyShown = NaN;
  private inspected: Selection = null;
  /** Last measured tutorial panel, kept while the tutorial runs (dialogs hide it for a while). */
  private tutBox: Box | null = null;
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
    this.input = new Input(this, this.cv);
    this.buildChrome();
    this.initDialog();
    // audio may only start after a user gesture: take the first one of any kind
    const unlock = () => this.audio.unlock();
    for (const ev of ['pointerdown', 'pointerup', 'keydown', 'click', 'touchend']) addEventListener(ev, unlock, { capture: true, passive: true });
    // the stage size and the panels floating over the map decide the camera fit
    const ro = new ResizeObserver(() => this.resize());
    for (const el of [this.stage, $('goals'), $('tutorial')]) ro.observe(el);
    new ResizeObserver(() => this.placeInspector()).observe($('inspector'));
    const goals = $<HTMLDetailsElement>('goals');
    goals.addEventListener('toggle', () => { this.resize(); $('c-level').setAttribute('aria-expanded', String(goals.open)); });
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
    let state: GameState | null = null;
    const tryLoad = (raw: unknown) => { try { state = deserialize(raw); } catch { state = null; } };
    if (hotData && typeof hotData === 'object' && 'v' in (hotData as object)) {
      // the host snapshot also carries the settings; the save reader gets the village only
      const game: Record<string, unknown> = { ...(hotData as Record<string, unknown>) };
      delete game.settings;
      tryLoad(game);
    }
    if (!state) {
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
      this.setGame(createGame({ mapType: 'river', size: 'S', sandbox: false, portrait: this.portrait() }), false);
      this.hasProgress = false;
    }
    $<HTMLDetailsElement>('goals').open = this.cam.W >= 900 && this.cam.W > this.cam.H;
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

  portrait(): boolean { return this.cam.W < this.cam.H * 0.9; }

  setGame(g: Game, warm: boolean): void {
    this.unsub?.();
    this.g = g;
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
      if (running) {
        this.acc += dt * this.speed;
        let n = 0;
        while (this.acc >= SIM_DT && n < 12) { this.g.tick(SIM_DT); this.acc -= SIM_DT; n++; }
        if (n >= 12) this.acc = 0;
      }
      this.g.flush();
      this.r.frame(ts / 1000, dt);
      this.hudT -= dt;
      if (this.hudT <= 0) { this.hudT = 0.25; this.hud(); this.goals(); this.tutorial(); }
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
    if (this.toastQ.single !== oneToast()) this.renderToasts();
    const r = this.stage.getBoundingClientRect();
    const sized = this.r.resize(r.width, r.height, this.dpr());
    // the map must not slide away under a finger or a dragged road: wait until it is lifted
    this.refit = !sized && smooth && !!this.input?.busy;
    if (this.refit) return;
    this.cam.setViewport(r.width, r.height, this.panels(r), smooth && !sized && !this.settings.reducedMotion);
    // turned with the inspector open: the panel moved (sheet or side panel), keep the selection out from under it
    if (sized && this.inspected) this.revealSelection();
    // a resized canvas is blank: draw now, before the browser shows it
    if (this.g) this.r.frame(performance.now() / 1000, 0);
  }

  /** Panels floating over the map that the camera fit keeps clear. */
  private panels(stage: DOMRect): Panels {
    const box = (el: HTMLElement): Box => {
      const b = el.getBoundingClientRect();
      return { x0: Math.round(b.left - stage.left), y0: Math.round(b.top - stage.top), x1: Math.round(b.right - stage.left), y1: Math.round(b.bottom - stage.top) };
    };
    const goals = $<HTMLDetailsElement>('goals');
    // wide screens dock the open goals panel; elsewhere only its summary row stays on the map
    const docked = stage.width >= 900 && stage.width > stage.height && goals.open;
    const tut = $('tutorial'), S = this.g?.s;
    const folded = this.stage.classList.contains('insp') && phone();
    if (!S || S.tutorial < 0 || S.sandbox) this.tutBox = null;
    else if (!tut.hidden) {
      // phones fold the tutorial into a pill while the inspector is open; the fit keeps clear of the
      // unfolded panel, so measure it unfolded (in the same task: nothing is painted in between, and
      // the observers only see the final size). A rotation then fits to this orientation's panel.
      if (folded) this.stage.classList.remove('insp');
      this.tutBox = this.tallest(tut, box(tut), stage.height);
      if (folded) this.stage.classList.add('insp');
    }
    // the town entrance and the start street should not end up under a panel
    const spot = (x: number, y: number, m: number): Box => ({ x0: (x - m) * T, y0: (y - m) * T, x1: (x + 1 + m) * T, y1: (y + 1 + m) * T });
    const gate = this.g?.gate();
    const focus = S ? [spot(S.start[0], S.start[1], 1), ...(gate ? [spot(gate.x, gate.y, 0)] : [])] : [];
    return { need: [box(docked ? goals : $('g-sum'))], nice: this.tutBox ? [this.tutBox] : [], focus };
  }

  /**
   * The tutorial panel as tall as its longest step, so the camera fit stays the same from
   * step to step. Measured once per language, town, width and font state.
   */
  private tallest(el: HTMLElement, b: Box, stageH: number): Box {
    const p = el.querySelector('p'), town = this.g.s.town;
    const key = `${getLang()}|${town}|${b.x1 - b.x0}|${document.fonts?.status ?? ''}`;
    if (p && key !== this.tutTall.key) {
      // try every step's text, with a «Next» button in the bar as some steps have one
      const keep = p.innerHTML, bar = el.querySelector('.tb div');
      let next: HTMLElement | null = null;
      if (bar && !el.querySelector('[data-t=next]')) {
        next = document.createElement('button');
        next.className = 'btn primary';
        next.textContent = tt('tut.next');
        bar.append(next);
      }
      let h = 0;
      for (let k = 0; t(`tut.${k}`) !== `tut.${k}`; k++) {
        p.innerHTML = t(hintKey(`tut.${k}`), { town });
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
      case 'sfx': this.audio.sfx(e.name); break;
      case 'season': this.toast(tt('toast.season', { season: tt('season.' + e.season), town: this.g.s.town })); break;
      case 'level': {
        // sandbox has everything unlocked already, so it only announces the new shop;
        // the farm shop is not always across the water
        const sb = this.g.s.sandbox;
        const lvKey = e.level === 3 && e.across === false ? 'toast.level.3near' : 'toast.level.' + e.level;
        const base = e.level <= 6 && e.added && !sb ? tt(lvKey)
          : e.added ? tt('toast.level.n', { n: e.level, shop: tt('svc.' + e.added) }) : tt('toast.levelPlain', { n: e.level });
        this.toast(sb ? base : `${base} ${tt('toast.bonus', { n: money(LEVEL_BONUS) })}`, 6500);
        this.hasProgress = true;
        this.refreshTools();
        this.save();
        break;
      }
      case 'achievement':
        this.toast(tt('toast.achievement', { name: tt('ach.' + e.id) }), 4500);
        if (!this.badges[e.id]) { this.badges[e.id] = this.g.s.achievements[e.id] || 1; this.storeBadges(); }
        break;
      case 'heart': if (e.pay !== 0) this.hasProgress = true; break;
      default: break;
    }
  }

  /** Shows a message for `ms`. Game news queues up instead of replacing each other; see ToastPrio. */
  toast(msg: string, ms = 3400, prio: ToastPrio = 'normal'): void {
    // nothing new behind the error screen (the toasts are a live region)
    if (fatalShown) return;
    this.toastQ.single = oneToast();
    this.toastQ.push(msg, ms, performance.now(), prio);
    this.renderToasts();
  }

  private renderToasts(): void {
    const q = this.toastQ, now = performance.now();
    q.single = oneToast();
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
    row.innerHTML = TOOLS.map((k, n) => `<button class="tool" type="button" data-tool="${k}" aria-label="${esc(tt('tool.' + k))}" aria-describedby="cost-${k} tip-${k}" aria-keyshortcuts="${n + 1}">${ICON[k]}<span>${esc(tt('tool.' + k))}</span><span class="s">${esc(tt('tool.' + k + '.s'))}</span><small id="cost-${k}"></small><span id="tip-${k}" hidden>${esc(tt('tool.' + k + '.tip'))}</span></button>`).join('')
      + `<span class="gap"></span><button class="tool" type="button" id="b-undo" aria-label="${esc(tt('tool.undo'))}" aria-keyshortcuts="${isMac() ? 'Meta+Z' : 'Control+Z'}">${ICON.undo}<span>${esc(tt('tool.undo'))}</span><span class="s">${esc(tt('tool.undo.s'))}</span><small>${touchUI() ? '' : esc(undoKey())}</small></button>`;
    for (const b of row.querySelectorAll<HTMLButtonElement>('.tool[data-tool]')) {
      b.addEventListener('click', () => { this.audio.unlock(); this.setTool(b.dataset.tool as Tool); });
    }
    $('b-undo').addEventListener('click', () => { this.audio.unlock(); this.undo(); });
  }

  private applyStaticTexts(): void {
    const set = (id: string, key: string) => { const el = $(id); el.title = tt(key); el.setAttribute('aria-label', tt(key)); };
    set('b-heat', 'btn.heat');
    set('b-menu', 'btn.menu');
    set('b-zin', 'btn.zoomIn');
    set('b-zout', 'btn.zoomOut');
    set('b-fit', 'btn.fit');
    // these show values: hud() and setSpeed() put them into the accessible name
    $('b-speed').title = tt('btn.speed');
    $('c-time').title = tt('hud.clock');
    $('c-level').title = tt('hud.levelTip');
    $('c-money').title = tt('hud.money');
    $('l-money').textContent = tt('hud.money');
    this.setSpeed(this.speed);
    $('tools').setAttribute('aria-label', tt('a11y.tools'));
    for (const b of document.querySelectorAll<HTMLButtonElement>('.tool[data-tool]')) b.title = tt(`tool.${b.dataset.tool}.tip`);
    $('b-undo').title = tt('tool.undo.tip', { key: undoKey() });
  }

  setTool(k: Tool): void {
    if (!this.g.unlocked(k)) {
      this.toast(tt('toast.locked.' + k, { n: UNLOCK[k] }), undefined, 'now');
      this.audio.sfx('error');
      return;
    }
    this.tool = k;
    this.audio.sfx('click');
    this.refreshTools();
  }

  refreshTools(): void {
    if (!this.g) return;
    const S = this.g.s;
    for (const b of document.querySelectorAll<HTMLButtonElement>('.tool[data-tool]')) {
      const k = b.dataset.tool as Tool, ok = this.g.unlocked(k);
      const cost = k === 'erase' ? 0 : COST[k];
      const poor = ok && !S.sandbox && cost > S.money;
      b.classList.toggle('lock', !ok);
      b.classList.toggle('on', k === this.tool);
      b.classList.toggle('poor', poor);
      setAttr(b, 'aria-pressed', String(k === this.tool));
      const sm = b.querySelector('small')!;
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
    const b = $('b-speed');
    b.textContent = `${s}×`;
    b.setAttribute('aria-label', `${tt('btn.speed')} ${s}×`);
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
    $<HTMLButtonElement>('b-undo').disabled = !g.canUndo();
  }

  private goals(): void {
    const g = this.g, S = g.s, a = tripsForLevel(S.level), b = tripsForLevel(S.level + 1), st = g.status();
    $('g-sum').textContent = tt('goals.sum', { n: S.level, a: num(Math.max(0, S.trips - a)), b: num(b - a) });
    const li: [string, string][] = [];
    // sandbox has everything unlocked, so its next level only brings a shop
    const nl = S.level + 1, next = S.sandbox && nl <= 4 ? 'next.sb.' + nl : nl <= 6 ? 'next.' + nl : 'next.n';
    li.push(['', t('goals.next', { what: tt(next) })]);
    if (st.shopsNoDoor.length) li.push(['warn', t('warn.shops', { count: st.shopsNoDoor.length, shops: shopList(st.shopsNoDoor) })]);
    if (st.noDoor) li.push(['warn', t('warn.noDoor', { count: st.noDoor })]);
    if (st.lost) li.push(['warn', t('warn.lost', { count: st.lost })]);
    if (st.gate && st.gate.door < 0 && (S.level >= 2 || st.emptyShops)) li.push(['warn', t('warn.gate')]);
    if (st.shopsNoTruck.length) li.push(['warn', t('warn.truck', { count: st.shopsNoTruck.length, shops: shopList(st.shopsNoTruck) })]);
    if (st.emptyShops) li.push(['warn', t('warn.empty', { count: st.emptyShops })]);
    // low mood only stops growth in cozy mode, and only while there is room for more homes
    if (S.mood < MOOD_GROWTH) li.push(['warn', t(!S.sandbox && st.houses < houseCap(S.size, S.level) ? 'warn.mood' : 'warn.moodLow')]);
    if (st.houses >= MAX_HOUSES[S.size]) li.push(['', t('goals.full')]);
    li.push(['', t(S.sandbox ? 'hint.sandbox' : hintKey('hint.' + Math.min(5, S.level)))]);
    const w = Math.max(0, Math.min(100, ((S.trips - a) / (b - a)) * 100));
    const html = `<span class="meter"><i style="width:${w}%"></i></span><p>${t('goals.hearts', { count: S.trips })} · ${t('goals.families', { count: st.houses })}</p><ul>${li.map(([c, s]) => `<li class="${c}">${s}</li>`).join('')}</ul>`;
    const body = $('g-body');
    if (body.innerHTML !== html) body.innerHTML = html;
  }

  // ------------------------------------------------------------------ tutorial
  private tutorial(): void {
    const g = this.g, S = g.s, el = $('tutorial');
    if (S.tutorial < 0 || S.sandbox) { this.hideTutorial(el); return; }
    const done = [
      () => g.houses().every((b) => b.door >= 0 && planTrip(g, b, 'bakery') !== null),
      () => S.trips >= 5,
      () => this.input.cameraMoved,
      () => S.level >= 2,
      () => S.stats.roundabouts > 0,
      () => { const gt = g.gate(); return !gt || gt.door >= 0; },
    ];
    while (S.tutorial >= 0 && S.tutorial < done.length && done[S.tutorial]()) S.tutorial++;
    if (S.tutorial >= done.length) { S.tutorial = -1; this.hideTutorial(el); return; }
    const step = S.tutorial, nextable = step === 2 || step === 4 || step === 5;
    const pill = `<button class="tut-pill" type="button" data-t="open">${CHEVRON_UP}<span>${t('tut.pill', { a: step + 1, b: done.length })}</span></button>`;
    const min = `<button class="tut-min" type="button" data-t="min" aria-label="${t('tut.collapse')}" title="${t('tut.collapse')}">${CHEVRON_DOWN}</button>`;
    const html = `${pill}<p>${t(hintKey('tut.' + step), { town: S.town })}</p><div class="tb"><span>${t('tut.step', { a: step + 1, b: done.length })}</span><div>${min}<button class="btn" type="button" data-t="skip">${t('tut.skip')}</button>${nextable ? `<button class="btn primary" type="button" data-t="next">${t('tut.next')}</button>` : ''}</div></div>`;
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
    if (this.tutStep >= 0 && step !== this.tutStep) this.announce(tt(hintKey('tut.' + step), { town: S.town }));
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
    const tool = this.tool;
    const price = (n: number) => (S.sandbox ? tt('cost.free') : tt('cost', { n: money(n) }));
    // say so before the click when the town cannot pay
    const poor = this.affordable(i) ? '' : ` · ${tt('tip.poor')}`;
    switch (tool) {
      case 'road':
      case 'main': {
        const type = tool === 'main' ? ROAD.MAIN : ROAD.LOCAL, p = g.roadPrice(i, type);
        if (S.ter[i] === TER.WATER && !g.unlocked('bridge')) return tt('tip.bridgeLocked', { n: UNLOCK.bridge });
        if (p < 0) return tt('tip.blocked');
        if (p === 0) return S.kind[i] === KIND.ROUNDABOUT ? tt('tip.kreiselTile') : '';
        if (S.road[i]) return tt('tip.upgrade', { price: price(p) }) + poor;
        if (S.ter[i] === TER.WATER) return tt('tip.bridge', { price: price(p) }) + poor;
        return tt(tool === 'main' ? 'tip.main' : 'tip.road', { price: price(p) }) + poor;
      }
      case 'kreisel':
        if (S.kind[i] === KIND.ROUNDABOUT) return tt('tip.kreiselTile');
        return S.road[i] && g.deg(i) >= 3 ? tt('tip.kreisel', { price: price(COST.kreisel) }) + poor : tt('tip.needs3');
      case 'ampel':
        return S.road[i] && g.deg(i) >= 3 ? tt('tip.ampel', { price: price(COST.ampel) }) + poor : tt('tip.needs3');
      case 'tree':
        return S.ter[i] === TER.GRASS && !S.road[i] ? tt('tip.tree', { price: price(COST.tree) }) + poor : '';
      case 'erase':
        if (S.ter[i] === TER.TREE && !S.road[i]) return tt('tip.clearTree', { price: price(COST.clearTree) }) + poor;
        return S.road[i] ? tt('tip.erase') : '';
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
      // the eraser is free, except for clearing a tree
      case 'erase': return S.ter[i] === TER.TREE && !S.road[i] && g.bld[i] < 0 ? COST.clearTree : 0;
      default: return 0;
    }
  }

  /** False when the current tool would cost more than the town has. */
  affordable(i: number): boolean {
    const S = this.g.s;
    return S.sandbox || i < 0 || this.priceAt(i) <= S.money;
  }

  private buildingLine(b: Building): string {
    if (b.t === 'house') return tt('tip.house', { name: b.n, status: this.houseStatus(b) });
    if (b.t === 'gate') return tt('tip.gate', { count: b.visits });
    return tt('tip.shop', { shop: tt('svc.' + b.t), n: b.vis, stock: b.stock, max: STOCK_MAX });
  }

  private houseStatus(b: Building): string {
    if (b.car) return this.vehicleStatus(b.car);
    if (b.door < 0) return tt('status.noRoad');
    if (b.want) return tt('status.wants', { to: tt('to.' + b.want) });
    return tt('status.home');
  }

  /** What a vehicle is doing, e.g. 'unterwegs zur Bäckerei', or 'in der Bäckerei' while parked there. */
  private vehicleStatus(c: Vehicle): string {
    if (c.kind === 'truck') return c.ph === 'out' ? tt('status.deliver', { to: tt('to.' + c.dest.t) }) : tt('status.return');
    if (c.st === 'park') return tt('at.' + c.dest.t);
    return c.ph === 'out' ? tt('status.out', { to: tt('to.' + c.dest.t) }) : tt('status.back');
  }

  private carStatus(c: Vehicle): string {
    const status = this.vehicleStatus(c);
    return c.kind === 'truck' ? tt('tip.truck', { status }) : tt('tip.car', { name: c.home.n, status });
  }

  // ------------------------------------------------------------------ inspector
  inspect(sel: Selection): void {
    const el = $('inspector'), before = el.hidden ? '' : el.dataset.key;
    this.inspected = sel;
    this.r.selection = sel;
    this.inspT = 0;
    $('tutorial').classList.remove('open');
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
    let wx: number, wy: number;
    if (sel.kind === 'car') { wx = sel.car.x; wy = sel.car.y; } else {
      const b = sel.kind === 'building' ? S.b[sel.id] : null;
      const i = sel.kind === 'tile' ? sel.i : b ? b.y * S.cols + b.x : -1;
      if (i < 0) return;
      wx = (i % S.cols) * T + T / 2;
      wy = Math.floor(i / S.cols) * T + T / 2;
    }
    this.placeInspector();
    const [sx, sy] = this.cam.toScreen(wx, wy);
    const st = this.stage.getBoundingClientRect(), r = el.getBoundingClientRect();
    const half = (T * this.cam.s) / 2 + 10;
    if (r.width > st.width * 0.6) {
      // bottom sheet: keep the selection above it, clear of the tutorial pill
      const top = r.top - st.top, limit = top - half - 56;
      if (sy > limit) this.cam.glideBy(0, Math.min(0, Math.max(top / 2, limit) - sy));
    } else {
      const left = r.left - st.left, limit = left - half - 12;
      if (sx > limit) this.cam.glideBy(Math.min(0, Math.max(left / 2, limit) - sx), 0);
    }
  }

  inspectorOpen(): boolean { return !!this.inspected; }

  /** Inspector content: a structure key, HTML with live fields, and the live field values. */
  private inspectorView(sel: NonNullable<Selection>): { key: string; html: string; vals: Record<string, string>; icon: string | null } | null {
    const g = this.g, S = g.s, vals: Record<string, string> = {};
    const V = (k: string, v: string | number, tag = 'span') => { vals[k] = String(v); return `<${tag} data-v="${k}">${v}</${tag}>`; };
    // title and short subtitle; the icon, if any, is put in front of them. A long description goes below, at full width.
    const head = (title: string, sub: string, desc = '') => `<div class="ih"><div><h2>${title}</h2>${sub ? `<p class="sub">${sub}</p>` : ''}</div></div>${desc ? `<p class="sub desc">${desc}</p>` : ''}`;
    if (sel.kind === 'car') {
      const c = sel.car;
      if (c.dead) return null;
      // the heading names the family, so the subtitle is just the status; no trip timer while parked
      const parked = c.st === 'park';
      return { key: `car:${c.id}:${parked ? 'p' : 'd'}`, icon: null, vals, html: `${head(t(c.kind === 'truck' ? 'insp.truck' : 'insp.car', { name: c.home.n }), V('st', esc(cap(this.vehicleStatus(c)))))}${parked ? '' : `<p>${V('time', t('insp.time', { n: Math.round(c.tt) }))}</p>`}` };
    }
    if (sel.kind === 'building') {
      const b = S.b[sel.id];
      if (!b) return null;
      if (b.t === 'house') {
        const log = b.log.length
          ? `<ol>${b.log.map((l) => `<li><span>${esc(tt('svc.' + l.to))}</span><span>${t('stats.sec', { n: l.secs })}</span></li>`).join('')}</ol>`
          : `<p class="small">${t('insp.logEmpty')}</p>`;
        return { key: `b:${b.id}`, icon: 'house', vals, html: `${head(t('insp.family', { name: b.n }), V('st', esc(cap(this.houseStatus(b)))))}<p class="small">${V('trees', t('insp.trees', { n: g.treesNear(b) }))}</p><h3>${t('insp.log')}</h3>${V('log', log, 'div')}` };
      }
      if (b.t === 'gate') {
        const open = b.door >= 0;
        return { key: `b:${b.id}:${open ? 'ok' : 'x'}`, icon: 'gate', vals, html: `${head(t('svc.gate'), '', `${t('insp.gateD')}${open ? '' : ` ${t('insp.gateConnect')}`}`)}<div class="row2"><span>${t('stats.deliveries')}</span>${V('del', b.visits, 'b')}</div><div class="row2"><span>${t('insp.gateTrucks')}</span>${V('tr', b.trucks, 'b')}</div>` };
      }
      vals.stockW = `${(b.stock / STOCK_MAX) * 100}%`;
      return {
        key: `b:${b.id}:${b.stock < 4 ? 'low' : 'ok'}`, icon: b.t, vals,
        html: `${head(t('svc.' + b.t), V('st', b.door < 0 ? t('insp.noDoor') : t('insp.shopSub', { n: b.vis })))}
          <div class="row2"><span>${t('insp.stock')}</span><span class="bar"><i class="${b.stock < 4 ? 'low' : ''}" data-w="stockW" style="width:${vals.stockW}"></i></span>${V('stock', `${b.stock}/${STOCK_MAX}`, 'b')}</div>
          <div class="row2"><span>${t('insp.visits')}</span>${V('vis', b.visits, 'b')}</div><div class="row2"><span>${t('insp.deliveries')}</span>${V('dl', b.deliveries, 'b')}</div>`,
      };
    }
    const i = sel.i, k = S.kind[i];
    const waiting = (g.occ.get(i) ?? []).filter((c) => c.v < 2).length;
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
    const refocus = ae && el.contains(ae) ? (ae.dataset.ax ? `[data-ax="${ae.dataset.ax}"][data-d="${ae.dataset.d}"]` : ae.dataset.rm ? '[data-rm]' : '[data-close]') : '';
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
    this.dialogOpen = false;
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
    this.dialogOpen = true;
    this.placeToasts();
    $('tutorial').hidden = true;
    $('tip').style.display = 'none';
    // focus the page's first meaningful control (the title on read-only pages); never at start-up
    if (!opts.boot) this.focusEl(form.querySelector<HTMLElement>('[data-focus]') ?? h ?? form.querySelector<HTMLElement>('.x'));
  }

  closeDialog(): void { if (this.dlg.open) this.dlg.close(); }

  openMenu(boot = false): void {
    const g = this.g, primary = this.hasProgress ? t('menu.continue') : t('menu.start');
    const items: [string, string][] = [['new', 'menu.new'], ['settings', 'menu.settings'], ['stats', 'menu.stats'], ['ach', 'menu.achievements'], ['help', 'menu.help'], ['save', 'menu.save']];
    this.openDialog(`
      <h2>Kreiselglück</h2>
      ${this.saveNotices()}
      <p class="lead">${t('menu.lead', { town: g.s.town })}</p>
      <ul class="how">
        <li><svg viewBox="0 0 34 34" aria-hidden="true"><rect x="2" y="2" width="30" height="30" rx="9" fill="#5a616c"/><path d="M17 5v5M17 14.5v5M17 24v5" stroke="#f6f1e4" stroke-width="2.4" stroke-linecap="round"/></svg><span>${t('menu.how1')}</span></li>
        <li>${ICON.heart}<span>${t(g.s.sandbox ? 'menu.how2.sb' : 'menu.how2')}</span></li>
        <li><svg viewBox="0 0 34 34" aria-hidden="true"><circle cx="17" cy="17" r="15" fill="#22305e"/><path d="M21 8.5a9 9 0 1 0 4.5 13.2A7.2 7.2 0 0 1 21 8.5z" fill="#ffd77a"/></svg><span>${t('menu.how3')}</span></li>
      </ul>
      <button class="btn primary" type="button" data-primary data-focus data-a="go" style="min-height:50px;font-size:18px">${primary}</button>
      <div class="grid2">${items.map(([a, k]) => `<button class="btn" type="button" data-a="${a}">${t(k)}</button>`).join('')}</div>
      <p class="small">${t(this.savingWorks() ? 'menu.foot' : 'menu.footNoSave')} <span class="ver">${t('menu.version', { v: __APP_VERSION__ })}</span></p>`, (root) => {
      // sound starts on the first gesture of any kind (see the constructor), so the buttons need no unlock
      root.querySelector('[data-a=go]')!.addEventListener('click', () => this.closeDialog());
      for (const b of root.querySelectorAll('[data-a=save-fix]')) b.addEventListener('click', () => this.openSave());
      const on = (a: string, f: () => void) => root.querySelector(`[data-a=${a}]`)!.addEventListener('click', f);
      on('new', () => this.openNewGame());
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

  openNewGame(): void {
    const S = this.g.s, keep = this.worthKeeping();
    // with a mouse the name field gets focus; on touch screens that would pop up the keyboard
    const typeFirst = typeof matchMedia === 'function' && matchMedia('(pointer: fine)').matches;
    const radio = (name: string, v: string, title: string, desc: string, checked: boolean, focus = false) =>
      `<label class="card"><input type="radio" name="${name}" value="${v}"${checked ? ' checked' : ''}${focus ? ' data-focus' : ''}><span class="cb"><b>${title}</b>${desc ? `<span>${desc}</span>` : ''}</span></label>`;
    this.openDialog(`
      <h2>${t('new.title')}</h2>
      ${keep ? `<p class="warnbox">${t('new.replace', { town: S.town })}</p>` : ''}
      <label class="field" for="nv-name">${t('new.name')}<input class="input" id="nv-name" maxlength="28" autocomplete="off" placeholder="Mattenwil"${typeFirst ? ' data-focus' : ''}></label>
      <fieldset><legend>${t('new.map')}</legend><div class="cards">${(['river', 'lake', 'alps'] as MapType[]).map((m) => radio('map', m, t('map.' + m), t(`map.${m}.d`), m === S.mapType, m === S.mapType && !typeFirst)).join('')}</div></fieldset>
      <fieldset><legend>${t('new.size')}</legend><div class="seg">${(['S', 'M', 'L'] as MapSize[]).map((z) => radio('size', z, t('size.' + z), '', z === (S.size ?? 'S'))).join('')}</div></fieldset>
      <fieldset><legend>${t('new.mode')}</legend><div class="cards">${radio('mode', 'cozy', t('mode.cozy'), t('mode.cozy.d'), !S.sandbox)}${radio('mode', 'sandbox', t('mode.sandbox'), t('mode.sandbox.d'), S.sandbox)}</div></fieldset>
      <label class="field" for="nv-seed">${t('new.seed')}<input class="input" id="nv-seed" inputmode="numeric" pattern="[0-9]*" maxlength="9" autocomplete="off"></label>
      <div class="btns" id="nv-btns"><button class="btn primary" type="button" data-primary data-a="go">${t('new.go')}</button><button class="btn" type="button" data-a="back">${t('btn.back')}</button></div>
      ${keep ? `<div class="warnbox" id="nv-confirm" hidden style="display:grid;gap:10px;scroll-margin-bottom:32px"><p tabindex="-1" style="outline:none"><b>${t('new.replaceQ', { town: S.town })}</b> ${esc(this.villageLine(S))}</p>${this.prevDropsHtml()}<div class="btns"><button class="btn primary" type="button" data-a="yes">${t('new.replaceYes')}</button><button class="btn" type="button" data-a="no">${t('new.cancel')}</button></div></div>` : ''}`, (root) => {
      const val = (n: string) => (root.querySelector(`input[name=${n}]:checked`) as HTMLInputElement).value;
      const btns = root.querySelector('#nv-btns') as HTMLElement, confirm = root.querySelector<HTMLElement>('#nv-confirm');
      const found = () => {
        const seedTxt = (root.querySelector('#nv-seed') as HTMLInputElement).value.replace(/\D/g, '');
        const g = createGame({
          mapType: val('map') as MapType, size: val('size') as MapSize, sandbox: val('mode') === 'sandbox',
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
      root.querySelector('[data-a=back]')!.addEventListener('click', () => this.openMenu());
    }, { small: true, keep: true });
  }

  openStats(): void {
    const g = this.g, S = g.s;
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
      ? `<div class="chart" style="--n:${days.length}" role="img" aria-label="${esc(`${tt('stats.days')}. ${days.map((d) => `${d.today ? tt('stats.today') : tt('stats.dayN', { n: d.day })}: ${d.trips}`).join(', ')}`)}">${days.map((d) => `<div><em>${d.trips}</em><i class="${d.today ? 'today' : ''}" style="height:${(d.trips / max) * 100}%"></i></div>`).join('')}</div>
         <div class="chart-x" style="--n:${days.length}">${days.map((d) => `<span>${d.today ? t('stats.today') : d.day}</span>`).join('')}</div>`
      : `<p class="small">${t('stats.empty')}</p>`;
    this.openDialog(`
      <h2>${t('stats.title')}</h2>
      <div class="kpis">${kpi(num(S.trips), 'stats.trips')}${kpi(avg, 'stats.avg')}${kpi(num(g.houses().length), 'stats.families')}${kpi(pct(S.mood), 'stats.mood')}</div>
      <h3 style="margin:0;font:600 16px Fredoka,Nunito,sans-serif">${t('stats.days')}</h3>
      ${chart}
      <div class="kpis k5">${kpi(num(roads), 'stats.roads')}${kpi(num(kreisel), 'stats.kreisel')}${kpi(num(lights), 'stats.lights')}${kpi(num(bridges), 'stats.bridges')}${kpi(num(S.stats.deliveries), 'stats.deliveries')}</div>
      <p class="small">${esc(S.town)} · ${t('map.' + S.mapType)} · ${t('size.' + S.size)} · ${t('stats.seed', { seed: S.seed })}</p>
      <div class="btns"><button class="btn primary" type="button" data-a="back">${t('btn.back')}</button></div>`, (root) => {
      root.querySelector('[data-a=back]')!.addEventListener('click', () => this.openMenu());
    }, { small: true });
  }

  openAchievements(): void {
    const g = this.g, S = g.s;
    // badges belong to the player: free building shows the ones earned in other villages
    const own = S.sandbox ? this.badges : S.achievements;
    const got = ACHIEVEMENTS.filter((a) => own[a.id]).length, n = ACHIEVEMENTS.length;
    this.openDialog(`
      <h2>${t('ach.title')}</h2>
      <p class="small">${!S.sandbox ? t('ach.count', { a: got, b: n }) : got ? t('ach.sandboxKept', { a: got, b: n }) : t('ach.sandbox')}</p>
      <div class="badges">${ACHIEVEMENTS.map((a) => {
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
      <div class="help">${['goal', 'build', 'junctions', 'driveways', 'goods', 'mood', 'camera', ...(touchUI() ? [] : ['keys'])].map((k) => `<p>${t(hintKey('help.' + k), { key: undoKey(), pct: pct(MOOD_GROWTH) })}</p>`).join('')}</div>
      <div class="btns"><button class="btn primary" type="button" data-a="back">${t('btn.back')}</button></div>`, (root) => {
      root.querySelector('[data-a=back]')!.addEventListener('click', () => this.openMenu());
    }, { small: true });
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

export { isShop };
