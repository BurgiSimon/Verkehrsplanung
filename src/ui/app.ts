import { ACHIEVEMENTS } from '../core/achievements';
import {
  COST, KIND, LIGHT_DEFAULT, ROAD, SIM_DT, STOCK_MAX, T, TER, UNLOCK, tripsForLevel,
  type MapSize, type MapType, type Tool,
} from '../core/constants';
import { Game, createGame, isShop } from '../core/game';
import { planTrip } from '../core/routing';
import { BACKUP_KEY, LEGACY_KEY, SAVE_KEY, deserialize, exportString, importString, serialize } from '../core/save';
import type { Building, GameEvent, GameState, Vehicle } from '../core/types';
import { AudioEngine } from '../audio/audio';
import { Camera } from '../render/camera';
import { Renderer, type Selection } from '../render/renderer';
import { icon as drawIcon } from '../render/sprites';
import { saveSettings, type Settings } from '../settings';
import {
  PREV_KEY, TabLock, canStore, cleanBadges, mergeBadges, read, readBadges, remove, storeBadges, tryWrite, worthKeeping as villageWorthKeeping, write,
  type Badges,
} from '../storage';
import { ICON, badge, face } from './icons';
import { esc, getLang, money, setLang, t, tt, type Lang } from './i18n';
import { Input } from './input';

const TOOLS: Tool[] = ['road', 'main', 'kreisel', 'ampel', 'tree', 'erase'];
const $ = <E extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as E;

declare global {
  interface Window {
    claude?: { hot?: { snapshot?: (fn: () => unknown) => void; ready?: (fn: (d: unknown) => void) => void; data?: unknown } };
  }
}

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
  private lastFace = '';
  private lastNight: boolean | null = null;
  private moneyShown = NaN;
  private inspected: Selection = null;
  private dlg = $<HTMLDialogElement>('dlg');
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

  constructor(public settings: Settings) {
    setLang(settings.lang);
    this.applyMotion();
    this.r = new Renderer(this.cv, this.placeholderGame(), this.cam);
    this.input = new Input(this, this.cv);
    this.buildChrome();
    this.dlg.addEventListener('close', () => {
      this.dialogOpen = false;
      // the "open in another tab" notice cannot be dismissed
      if (this.lock.lost) { setTimeout(() => this.showTabLost(), 0); return; }
      this.cv.focus({ preventScroll: true });
      if (this.warnPending) setTimeout(() => this.showSaveTrouble(), 0);
    });
    this.dlg.addEventListener('cancel', (e) => { if (this.lock.lost) e.preventDefault(); });
    this.dlg.addEventListener('click', (e) => { if (e.target === this.dlg && !this.lock.lost) this.dlg.close(); });
    new ResizeObserver(() => this.resize()).observe(this.stage);
    $('goals').addEventListener('toggle', () => this.resize());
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
    // a first save shows right away whether this browser keeps the village; the menu reports it
    if (this.brokenRaw === null) this.save();
    else this.storeOk = canStore();
    this.saveWarned = !this.hostSaves && !this.savingWorks();
    this.booted = true;
    fatalHooks = { saved: () => this.savingWorks(), code: () => exportString(this.g.s) };
    this.openMenu(false);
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
    this.cv.setAttribute('aria-label', tt('a11y.canvas', { town: g.s.town }));
    if (!this.g.unlocked(this.tool)) this.tool = 'road';
    this.refreshTools();
    this.hud();
    this.goals();
    this.tutorial();
    this.syncBadges();
  }

  private loop(ts: number): void {
    const dt = Math.min(0.1, Math.max(0, (ts - this.lastTs) / 1000));
    this.lastTs = ts;
    try {
      this.input.update(dt);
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
      root.querySelector(':scope > .x')?.remove();
      // a fresh start loads the newest save and makes this tab the one that saves
      root.querySelector('[data-a=here]')!.addEventListener('click', () => location.reload());
    }, true);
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
    }, true);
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

  resize(): void {
    const r = this.stage.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const goals = $<HTMLDetailsElement>('goals');
    const inset = r.width >= 900 && r.width > r.height && goals.open ? goals.offsetWidth + 24 : 0;
    this.r.resize(r.width, r.height, dpr);
    this.cam.setViewport(r.width, r.height, inset);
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
        if (typeof p.shop === 'string') p.shop = tt('svc.' + p.shop);
        this.toast(tt(e.key, p), e.ms);
        break;
      }
      case 'sfx': this.audio.sfx(e.name); break;
      case 'season': this.toast(tt('toast.season', { season: tt('season.' + e.season), town: this.g.s.town })); break;
      case 'level': {
        const base = e.level <= 6 && e.added ? tt('toast.level.' + e.level)
          : e.added ? tt('toast.level.n', { n: e.level, shop: tt('svc.' + e.added) }) : tt('toast.levelPlain', { n: e.level });
        this.toast(this.g.s.sandbox ? base : `${base} ${tt('toast.bonus', { n: 150 })}`, 6500);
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

  toast(msg: string, ms = 3400): void {
    const el = $('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => el.classList.remove('show'), ms);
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
    row.innerHTML = TOOLS.map((k) => `<button class="tool" type="button" data-tool="${k}">${ICON[k]}<span>${esc(tt('tool.' + k))}</span><span class="s">${esc(tt('tool.' + k + '.s'))}</span><small></small></button>`).join('')
      + `<span class="gap"></span><button class="tool" type="button" id="b-undo">${ICON.undo}<span>${esc(tt('tool.undo'))}</span><span class="s">${esc(tt('tool.undo.s'))}</span><small>${getLang() === 'de' ? 'Strg+Z' : 'Ctrl+Z'}</small></button>`;
    for (const b of row.querySelectorAll<HTMLButtonElement>('.tool[data-tool]')) {
      b.addEventListener('click', () => { this.audio.unlock(); this.setTool(b.dataset.tool as Tool); });
    }
    $('b-undo').addEventListener('click', () => { this.audio.unlock(); this.undo(); });
  }

  private applyStaticTexts(): void {
    const set = (id: string, key: string) => { const el = $(id); el.title = tt(key); el.setAttribute('aria-label', tt(key)); };
    set('b-speed', 'btn.speed');
    set('b-heat', 'btn.heat');
    set('b-menu', 'btn.menu');
    set('b-zin', 'btn.zoomIn');
    set('b-zout', 'btn.zoomOut');
    set('b-fit', 'btn.fit');
    set('c-time', 'hud.clock');
    set('c-money', 'hud.money');
    set('c-level', 'hud.levelTip');
    $('tools').setAttribute('aria-label', getLang() === 'de' ? 'Werkzeuge' : 'Tools');
    for (const b of document.querySelectorAll<HTMLButtonElement>('.tool[data-tool]')) b.title = tt(`tool.${b.dataset.tool}.tip`);
    $('b-undo').title = tt('tool.undo.tip');
  }

  setTool(k: Tool): void {
    if (!this.g.unlocked(k)) {
      this.toast(tt('toast.toolLocked', { tool: tt('tool.' + k), n: UNLOCK[k] }));
      this.audio.sfx('error');
      return;
    }
    this.tool = k;
    this.audio.sfx('click');
    this.refreshTools();
  }

  refreshTools(): void {
    if (!this.g) return;
    for (const b of document.querySelectorAll<HTMLButtonElement>('.tool[data-tool]')) {
      const k = b.dataset.tool as Tool, ok = this.g.unlocked(k);
      b.classList.toggle('lock', !ok);
      b.classList.toggle('on', k === this.tool);
      b.setAttribute('aria-pressed', String(k === this.tool));
      const sm = b.querySelector('small')!;
      sm.textContent = !ok ? tt('cost.locked', { n: UNLOCK[k] }) : k === 'erase' || this.g.s.sandbox ? tt('cost.free') : tt('cost', { n: COST[k === 'road' ? 'road' : k] });
    }
  }

  setPaused(p: boolean): void {
    this.paused = p;
    const b = $('b-pause');
    b.innerHTML = p ? ICON.play : ICON.pause;
    b.title = tt(p ? 'btn.play' : 'btn.pause');
    b.setAttribute('aria-label', b.title);
    b.setAttribute('aria-pressed', String(p));
  }

  setSpeed(s: number): void {
    this.speed = s;
    $('b-speed').textContent = `${s}×`;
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
    $('t-clock').textContent = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
    $('t-day').textContent = tt('hud.day', { n: g.dayN(), season: tt('season.' + g.season()) });
    const night = g.dark() > 0.25;
    if (night !== this.lastNight) { this.lastNight = night; $('i-clock').innerHTML = night ? ICON.moon : ICON.sun; }
    const cm = $('c-money');
    if (S.money !== this.moneyShown) {
      if (S.money > this.moneyShown) { cm.classList.add('money-flash'); setTimeout(() => cm.classList.remove('money-flash'), 500); }
      this.moneyShown = S.money;
      $('t-money').textContent = S.sandbox ? tt('hud.unlimited') : `CHF ${money(S.money)}`;
      cm.classList.toggle('money-low', !S.sandbox && S.money < COST.road);
    }
    const m = Math.round(S.mood), mb = $('m-mood');
    mb.style.width = `${Math.max(4, m)}%`;
    mb.style.background = m >= 60 ? 'var(--leaf)' : m >= 40 ? 'var(--warn)' : 'var(--red)';
    const f = m >= 60 ? 'h' : m >= 40 ? 'n' : 's';
    if (f !== this.lastFace) { this.lastFace = f; $('i-face').innerHTML = face(f); }
    $('c-mood').title = tt('hud.mood', { n: m });
    const a = tripsForLevel(S.level), b = tripsForLevel(S.level + 1);
    $('t-level').textContent = tt('hud.level', { n: S.level });
    $('m-level').style.width = `${Math.max(0, Math.min(100, ((S.trips - a) / (b - a)) * 100))}%`;
    $('t-trips').textContent = `${Math.max(0, S.trips - a)}/${b - a}`;
    $<HTMLButtonElement>('b-undo').disabled = !g.canUndo();
  }

  private goals(): void {
    const g = this.g, S = g.s, a = tripsForLevel(S.level), b = tripsForLevel(S.level + 1), st = g.status();
    $('g-sum').textContent = tt('goals.sum', { n: S.level, a: Math.max(0, S.trips - a), b: b - a });
    const li: [string, string][] = [];
    li.push(['', t('goals.next', { what: tt(S.level + 1 <= 6 ? 'next.' + (S.level + 1) : 'next.n') })]);
    if (st.shopsNoDoor.length) {
      const names = [...new Set(st.shopsNoDoor.map((x) => tt('svc.' + x.t)))].join(', ');
      li.push(['warn', t(st.shopsNoDoor.length > 1 ? 'warn.shopN' : 'warn.shop1', { shops: names })]);
    }
    if (st.noDoor) li.push(['warn', t(st.noDoor === 1 ? 'warn.noDoor1' : 'warn.noDoorN', { n: st.noDoor })]);
    if (st.lost) li.push(['warn', t(st.lost === 1 ? 'warn.lost1' : 'warn.lostN', { n: st.lost })]);
    if (st.gate && st.gate.door < 0 && (S.level >= 2 || st.emptyShops)) li.push(['warn', t('warn.gate')]);
    if (st.emptyShops) li.push(['warn', t(st.emptyShops === 1 ? 'warn.empty1' : 'warn.emptyN', { n: st.emptyShops })]);
    if (S.mood < 45) li.push(['warn', t('warn.mood')]);
    li.push(['', t(S.sandbox ? 'hint.sandbox' : 'hint.' + Math.min(5, S.level))]);
    const pct = Math.max(0, Math.min(100, ((S.trips - a) / (b - a)) * 100));
    const html = `<span class="meter"><i style="width:${pct}%"></i></span><p>${t('goals.hearts', { n: S.trips, f: st.houses })}</p><ul>${li.map(([c, s]) => `<li class="${c}">${s}</li>`).join('')}</ul>`;
    const body = $('g-body');
    if (body.innerHTML !== html) body.innerHTML = html;
  }

  // ------------------------------------------------------------------ tutorial
  private tutorial(): void {
    const g = this.g, S = g.s, el = $('tutorial');
    if (S.tutorial < 0 || S.sandbox) { el.hidden = true; return; }
    const done = [
      () => g.houses().every((b) => b.door >= 0 && planTrip(g, b, 'bakery') !== null),
      () => S.trips >= 5,
      () => this.input.cameraMoved,
      () => S.level >= 2,
      () => S.stats.roundabouts > 0,
      () => { const gt = g.gate(); return !gt || gt.door >= 0; },
    ];
    while (S.tutorial >= 0 && S.tutorial < done.length && done[S.tutorial]()) S.tutorial++;
    if (S.tutorial >= done.length) { S.tutorial = -1; el.hidden = true; return; }
    const step = S.tutorial, nextable = step === 2 || step === 4 || step === 5;
    const html = `<p>${t('tut.' + step, { town: S.town })}</p><div class="tb"><span>${t('tut.step', { a: step + 1, b: done.length })}</span><div><button class="btn" type="button" data-t="skip">${t('tut.skip')}</button>${nextable ? `<button class="btn primary" type="button" data-t="next">${t('tut.next')}</button>` : ''}</div></div>`;
    if (el.dataset.html !== html) {
      el.dataset.html = html;
      el.innerHTML = html;
      el.querySelector('[data-t=skip]')?.addEventListener('click', () => { S.tutorial = -1; this.tutorial(); });
      el.querySelector('[data-t=next]')?.addEventListener('click', () => { S.tutorial++; this.tutorial(); });
    }
    el.hidden = this.dialogOpen;
  }

  // ------------------------------------------------------------------ tooltip text
  tipFor(i: number, car: Vehicle | null, spent: number | null): string {
    const g = this.g, S = g.s;
    if (spent !== null) return spent > 0 ? tt('tip.spent', { n: spent }) : '';
    if (car) return this.carStatus(car);
    if (i < 0) return '';
    const bi = g.bld[i];
    if (bi >= 0) return this.buildingLine(S.b[bi]);
    if (S.kind[i] === KIND.LIGHT) return tt('tip.light', { a: S.lightA[i] || LIGHT_DEFAULT, b: S.lightB[i] || LIGHT_DEFAULT });
    const tool = this.tool, free = S.sandbox;
    const c = (n: number) => (free ? 0 : n);
    switch (tool) {
      case 'road':
      case 'main': {
        const type = tool === 'main' ? ROAD.MAIN : ROAD.LOCAL, p = g.roadPrice(i, type);
        if (S.ter[i] === TER.WATER && !g.unlocked('bridge')) return tt('tip.bridgeLocked', { n: UNLOCK.bridge });
        if (p < 0) return tt('tip.blocked');
        if (p === 0) return S.kind[i] === KIND.ROUNDABOUT ? tt('tip.kreiselTile') : '';
        if (S.road[i]) return tt('tip.upgrade', { n: c(p) });
        if (S.ter[i] === TER.WATER) return tt('tip.bridge', { n: c(p) });
        return tt(tool === 'main' ? 'tip.main' : 'tip.road', { n: c(p) });
      }
      case 'kreisel':
        if (S.kind[i] === KIND.ROUNDABOUT) return tt('tip.kreiselTile');
        return S.road[i] && g.deg(i) >= 3 ? tt('tip.kreisel', { n: c(COST.kreisel) }) : tt('tip.needs3');
      case 'ampel':
        return S.road[i] && g.deg(i) >= 3 ? tt('tip.ampel', { n: c(COST.ampel) }) : tt('tip.needs3');
      case 'tree':
        return S.ter[i] === TER.GRASS && !S.road[i] ? tt('tip.tree', { n: c(COST.tree) }) : '';
      case 'erase':
        return S.road[i] || S.ter[i] === TER.TREE ? tt('tip.erase') : '';
    }
    return '';
  }

  private buildingLine(b: Building): string {
    if (b.t === 'house') return tt('tip.house', { name: b.n, status: this.houseStatus(b) });
    if (b.t === 'gate') return tt('tip.gate', { n: b.visits });
    return tt('tip.shop', { shop: tt('svc.' + b.t), n: b.vis, stock: b.stock, max: STOCK_MAX });
  }

  private houseStatus(b: Building): string {
    if (b.car) {
      if (b.car.st === 'park') return tt('status.visit');
      return b.car.ph === 'out' ? tt('status.out', { to: tt('to.' + b.car.dest.t) }) : tt('status.back');
    }
    if (b.door < 0) return tt('status.noRoad');
    if (b.want) return tt('status.wants', { to: tt('to.' + b.want) });
    return tt('status.home');
  }

  private carStatus(c: Vehicle): string {
    if (c.kind === 'truck') return tt('tip.truck', { status: c.ph === 'out' ? tt('status.deliver', { to: tt('to.' + c.dest.t) }) : tt('status.return') });
    return tt('tip.car', { name: c.home.n, status: c.ph === 'out' ? tt('status.out', { to: tt('to.' + c.dest.t) }) : tt('status.back') });
  }

  // ------------------------------------------------------------------ inspector
  inspect(sel: Selection): void {
    this.inspected = sel;
    this.r.selection = sel;
    this.inspT = 0;
    this.renderInspector(true);
  }

  closeInspector(): void {
    this.inspected = null;
    this.r.selection = null;
    const el = $('inspector');
    el.hidden = true;
    el.innerHTML = '';
    el.dataset.key = '';
  }

  inspectorOpen(): boolean { return !!this.inspected; }

  /** Inspector content: a structure key, HTML with live fields, and the live field values. */
  private inspectorView(sel: NonNullable<Selection>): { key: string; html: string; vals: Record<string, string>; icon: string | null } | null {
    const g = this.g, S = g.s, vals: Record<string, string> = {};
    const V = (k: string, v: string | number, tag = 'span') => { vals[k] = String(v); return `<${tag} data-v="${k}">${v}</${tag}>`; };
    if (sel.kind === 'car') {
      const c = sel.car;
      if (c.dead) return null;
      return { key: `car:${c.id}`, icon: null, vals, html: `<h2>${t(c.kind === 'truck' ? 'insp.truck' : 'insp.car', { name: c.home.n })}</h2><p class="sub">${V('st', esc(this.carStatus(c)))}</p><p>${V('time', t('insp.time', { n: Math.round(c.tt) }))}</p>` };
    }
    if (sel.kind === 'building') {
      const b = S.b[sel.id];
      if (!b) return null;
      if (b.t === 'house') {
        const log = b.log.length
          ? `<ol>${b.log.map((l) => `<li><span>${esc(tt('svc.' + l.to))}</span><span>${t('stats.sec', { n: l.secs })}</span></li>`).join('')}</ol>`
          : `<p class="small">${t('insp.logEmpty')}</p>`;
        return { key: `b:${b.id}`, icon: 'house', vals, html: `<h2>${t('insp.family', { name: b.n })}</h2><p class="sub">${V('st', esc(this.houseStatus(b)))}</p><p class="small">${V('trees', t('insp.trees', { n: g.treesNear(b) }))}</p><h3>${t('insp.log')}</h3>${V('log', log, 'div')}` };
      }
      if (b.t === 'gate') {
        return { key: `b:${b.id}`, icon: 'gate', vals, html: `<h2>${t('svc.gate')}</h2><p class="sub">${t('insp.gateD')}</p><div class="row2"><span>${t('stats.deliveries')}</span>${V('del', b.visits, 'b')}</div><div class="row2"><span>${t('insp.gateTrucks')}</span>${V('tr', b.trucks, 'b')}</div>` };
      }
      vals.stockW = `${(b.stock / STOCK_MAX) * 100}%`;
      return {
        key: `b:${b.id}:${b.stock < 4 ? 'low' : 'ok'}`, icon: b.t, vals,
        html: `<h2>${t('svc.' + b.t)}</h2><p class="sub">${V('st', b.door < 0 ? t('insp.noDoor') : t('tip.shop', { shop: tt('svc.' + b.t), n: b.vis, stock: b.stock, max: STOCK_MAX }))}</p>
          <div class="row2"><span>${t('insp.stock')}</span><span class="bar"><i class="${b.stock < 4 ? 'low' : ''}" data-w="stockW" style="width:${vals.stockW}"></i></span>${V('stock', `${b.stock}/${STOCK_MAX}`, 'b')}</div>
          <div class="row2"><span>${t('insp.visits')}</span>${V('vis', b.visits, 'b')}</div><div class="row2"><span>${t('insp.deliveries')}</span>${V('dl', b.deliveries, 'b')}</div>`,
      };
    }
    const i = sel.i, k = S.kind[i];
    const waiting = (g.occ.get(i) ?? []).filter((c) => c.v < 2).length;
    if (k === KIND.LIGHT) {
      const stepper = (axis: number, v: number, label: string) => `<div class="row2"><span>${label}</span><span class="stepper"><button type="button" data-ax="${axis}" data-d="-1" aria-label="${t('insp.less')}">−</button><output>${V('ax' + axis, `${v} s`)}</output><button type="button" data-ax="${axis}" data-d="1" aria-label="${t('insp.more')}">+</button></span></div>`;
      return { key: `t:${i}:light`, icon: null, vals, html: `<h2>${t('insp.light')}</h2><p class="sub">${t('insp.lightD')}</p>${stepper(0, S.lightA[i] || LIGHT_DEFAULT, t('insp.lightNS'))}${stepper(1, S.lightB[i] || LIGHT_DEFAULT, t('insp.lightEW'))}<div class="row2"><span>${t('insp.waiting')}</span>${V('wait', waiting, 'b')}</div><p><button class="btn" type="button" data-rm="1">${t('insp.remove')}</button></p>` };
    }
    if (k === KIND.ROUNDABOUT) {
      return { key: `t:${i}:kreisel`, icon: null, vals, html: `<h2>${t('insp.kreisel')}</h2><p class="sub">${t('insp.kreiselD')}</p><div class="row2"><span>${t('insp.waiting')}</span>${V('wait', waiting, 'b')}</div><p><button class="btn" type="button" data-rm="1">${t('insp.remove')}</button></p>` };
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
      return;
    }
    el.dataset.key = view.key;
    el.innerHTML = `<button class="x" type="button" data-close="1" aria-label="${t('insp.close')}">${ICON.close}</button>${view.html}`;
    el.hidden = false;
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
      el.querySelector('h2')?.before(cvs);
    }
    el.querySelector('[data-close]')?.addEventListener('click', () => this.closeInspector());
    for (const btn of el.querySelectorAll<HTMLButtonElement>('[data-ax]')) {
      btn.addEventListener('click', () => {
        if (sel.kind !== 'tile') return;
        g.setLightTime(sel.i, Number(btn.dataset.ax) as 0 | 1, Number(btn.dataset.d));
        this.audio.sfx('click');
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
  private openDialog(html: string, mount?: (root: HTMLElement) => void, small = false): void {
    const d = this.dlg;
    d.innerHTML = `<form class="dlg" novalidate><button class="x" type="button" aria-label="${t('btn.close')}">${ICON.close}</button>${html}</form>`;
    const form = d.querySelector('form')!;
    form.addEventListener('submit', (e) => e.preventDefault());
    // Enter in a field triggers the dialog's main action (no real form submission: sandboxed frames block those)
    form.addEventListener('keydown', (e) => {
      const tgt = e.target as HTMLElement;
      if (e.key !== 'Enter' || tgt.tagName !== 'INPUT') return;
      const primary = form.querySelector<HTMLButtonElement>('[data-primary]');
      if (primary) { e.preventDefault(); primary.click(); }
    });
    form.querySelector('.x')!.addEventListener('click', () => this.closeDialog());
    const h = d.querySelector('h2');
    if (h) { h.id = 'dlg-title'; if (small) h.classList.add('sm'); }
    mount?.(d.querySelector('.dlg') as HTMLElement);
    if (!d.open) d.showModal();
    this.dialogOpen = true;
    $('tutorial').hidden = true;
    $('tip').style.display = 'none';
  }

  closeDialog(): void { if (this.dlg.open) this.dlg.close(); }

  openMenu(focusPrimary = true): void {
    const g = this.g, primary = this.hasProgress ? t('menu.continue') : t('menu.start');
    const items: [string, string][] = [['new', 'menu.new'], ['settings', 'menu.settings'], ['stats', 'menu.stats'], ['ach', 'menu.achievements'], ['help', 'menu.help'], ['save', 'menu.save']];
    this.openDialog(`
      <h2>Kreiselglück</h2>
      ${this.saveNotices()}
      <p class="lead">${t('menu.lead', { town: g.s.town })}</p>
      <ul class="how">
        <li><svg viewBox="0 0 34 34" aria-hidden="true"><rect x="2" y="2" width="30" height="30" rx="9" fill="#5a616c"/><path d="M17 5v5M17 14.5v5M17 24v5" stroke="#f6f1e4" stroke-width="2.4" stroke-linecap="round"/></svg><span>${t('menu.how1')}</span></li>
        <li>${ICON.heart}<span>${t('menu.how2')}</span></li>
        <li><svg viewBox="0 0 34 34" aria-hidden="true"><circle cx="17" cy="17" r="15" fill="#22305e"/><path d="M21 8.5a9 9 0 1 0 4.5 13.2A7.2 7.2 0 0 1 21 8.5z" fill="#ffd77a"/></svg><span>${t('menu.how3')}</span></li>
      </ul>
      <button class="btn primary" type="button" data-primary data-a="go" style="min-height:50px;font-size:18px">${primary}</button>
      <div class="grid2">${items.map(([a, k]) => `<button class="btn" type="button" data-a="${a}">${t(k)}</button>`).join('')}</div>
      <p class="small">${t(this.savingWorks() ? 'menu.foot' : 'menu.footNoSave')}</p>`, (root) => {
      root.querySelector('[data-a=go]')!.addEventListener('click', () => { this.audio.unlock(); this.closeDialog(); });
      for (const b of root.querySelectorAll('[data-a=save-fix]')) b.addEventListener('click', () => this.openSave());
      const on = (a: string, f: () => void) => root.querySelector(`[data-a=${a}]`)!.addEventListener('click', () => { this.audio.unlock(); f(); });
      on('new', () => this.openNewGame());
      on('settings', () => this.openSettings());
      on('stats', () => this.openStats());
      on('ach', () => this.openAchievements());
      on('help', () => this.openHelp());
      on('save', () => this.openSave());
      if (focusPrimary) setTimeout(() => (root.querySelector('[data-a=go]') as HTMLButtonElement).focus(), 0);
    });
  }

  /** Warnings about saving at the top of the menu. */
  private saveNotices(): string {
    const box = (k: string) => `<div class="warnbox" role="status" style="display:grid;gap:8px;justify-items:start"><p>${t(k)}</p><button class="btn" type="button" data-a="save-fix">${t('save.fix')}</button></div>`;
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
    return tt('save.villageLine', { level: S.level, trips: money(S.trips) });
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
    this.toast(tt('toast.restored', { town: g.s.town }));
  }

  openNewGame(): void {
    const S = this.g.s, keep = this.worthKeeping();
    const radio = (name: string, v: string, title: string, desc: string, checked: boolean) =>
      `<label class="card"><input type="radio" name="${name}" value="${v}"${checked ? ' checked' : ''}><span class="cb"><b>${title}</b>${desc ? `<span>${desc}</span>` : ''}</span></label>`;
    this.openDialog(`
      <h2>${t('new.title')}</h2>
      ${keep ? `<p class="warnbox">${t('new.replace', { town: S.town })}</p>` : ''}
      <label class="field" for="nv-name">${t('new.name')}<input class="input" id="nv-name" maxlength="28" autocomplete="off" placeholder="Mattenwil"></label>
      <fieldset><legend>${t('new.map')}</legend><div class="cards">${(['river', 'lake', 'alps'] as MapType[]).map((m) => radio('map', m, t('map.' + m), t(`map.${m}.d`), m === S.mapType)).join('')}</div></fieldset>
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
        this.toast(tt(g.s.sandbox ? 'toast.sandbox' : 'toast.welcome', { town: g.s.town }));
      };
      root.querySelector('[data-a=back]')!.addEventListener('click', () => this.openMenu());
      // with progress at stake, "found" (also Enter in a field) only asks; the village is replaced on "yes"
      root.querySelector('[data-a=go]')!.addEventListener('click', () => {
        if (!confirm) { found(); return; }
        btns.hidden = true;
        confirm.hidden = false;
        confirm.scrollIntoView({ block: 'nearest' });
        confirm.querySelector<HTMLElement>('p')!.focus({ preventScroll: true });
      });
      confirm?.querySelector('[data-a=yes]')!.addEventListener('click', found);
      confirm?.querySelector('[data-a=no]')!.addEventListener('click', () => {
        confirm.hidden = true;
        btns.hidden = false;
        root.querySelector<HTMLElement>('[data-a=go]')!.focus();
      });
    });
  }

  openSettings(): void {
    const s = this.settings;
    this.openDialog(`
      <h2>${t('set.title')}</h2>
      <div>
        <div class="setrow"><span>${t('set.lang')}</span><span class="seg" role="radiogroup">${(['de', 'en'] as Lang[]).map((l) => `<label class="card"><input type="radio" name="lang" value="${l}"${s.lang === l ? ' checked' : ''}><span class="cb"><b>${l === 'de' ? 'Deutsch' : 'English'}</b></span></label>`).join('')}</span></div>
        <label class="setrow" for="st-music"><span>${t('set.music')}</span><input type="range" id="st-music" min="0" max="1" step="0.05" value="${s.music}"></label>
        <label class="setrow" for="st-sfx"><span>${t('set.sfx')}</span><input type="range" id="st-sfx" min="0" max="1" step="0.05" value="${s.sfx}"></label>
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
      (root.querySelector('#st-music') as HTMLInputElement).addEventListener('input', (e) => { s.music = Number((e.target as HTMLInputElement).value); this.audio.unlock(); this.applyAudio(); persist(); });
      (root.querySelector('#st-sfx') as HTMLInputElement).addEventListener('input', (e) => { s.sfx = Number((e.target as HTMLInputElement).value); this.audio.unlock(); this.applyAudio(); this.audio.sfx('trip'); persist(); });
      (root.querySelector('#st-motion') as HTMLInputElement).addEventListener('change', (e) => { s.reducedMotion = (e.target as HTMLInputElement).checked; this.applyMotion(); persist(); });
      (root.querySelector('#st-grid') as HTMLInputElement).addEventListener('change', (e) => { s.grid = (e.target as HTMLInputElement).checked; this.r.opts.showGrid = s.grid; persist(); });
      root.querySelector('[data-a=back]')!.addEventListener('click', () => this.openMenu());
    }, true);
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
    const avg = tripsR ? Math.round(timeR / tripsR) : 0;
    const kpi = (v: string | number, k: string) => `<div class="kpi"><b>${esc(String(v))}</b><span>${t(k)}</span></div>`;
    const chart = days.length > 1 || days[0].trips > 0
      ? `<div class="chart" style="--n:${days.length}" role="img" aria-label="${t('stats.days')}">${days.map((d) => `<div><em>${d.trips}</em><i class="${d.today ? 'today' : ''}" style="height:${(d.trips / max) * 100}%"></i></div>`).join('')}</div>
         <div class="chart-x" style="--n:${days.length}">${days.map((d) => `<span>${d.today ? t('stats.today') : d.day}</span>`).join('')}</div>`
      : `<p class="small">${t('stats.empty')}</p>`;
    this.openDialog(`
      <h2>${t('stats.title')}</h2>
      <div class="kpis">${kpi(money(S.trips), 'stats.trips')}${kpi(t('stats.sec', { n: avg }), 'stats.avg')}${kpi(g.houses().length, 'stats.families')}${kpi(Math.round(S.mood) + ' %', 'stats.mood')}</div>
      <h3 style="margin:0;font:600 16px Fredoka,Nunito,sans-serif">${t('stats.days')}</h3>
      ${chart}
      <div class="kpis">${kpi(roads, 'stats.roads')}${kpi(kreisel, 'stats.kreisel')}${kpi(lights, 'stats.lights')}${kpi(bridges, 'stats.bridges')}${kpi(S.stats.deliveries, 'stats.deliveries')}</div>
      <p class="small">${esc(S.town)} · ${t('map.' + S.mapType)} · ${t('size.' + S.size)} · ${t('stats.seed', { seed: S.seed })}</p>
      <div class="btns"><button class="btn primary" type="button" data-a="back">${t('btn.back')}</button></div>`, (root) => {
      root.querySelector('[data-a=back]')!.addEventListener('click', () => this.openMenu());
    }, true);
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
        const progress = !on && !S.sandbox && a.target > 1 ? ` ${t('ach.progress', { a: v, b: a.target })}` : '';
        return `<div class="badge${on ? '' : ' off'}">${badge(a.id, on)}<div><b>${t('ach.' + a.id)}</b><span>${t(`ach.${a.id}.d`)}${progress}</span></div></div>`;
      }).join('')}</div>
      <div class="btns"><button class="btn primary" type="button" data-a="back">${t('btn.back')}</button></div>`, (root) => {
      root.querySelector('[data-a=back]')!.addEventListener('click', () => this.openMenu());
    }, true);
  }

  openHelp(): void {
    this.openDialog(`
      <h2>${t('help.title')}</h2>
      <div class="help">${['goal', 'build', 'junctions', 'driveways', 'goods', 'mood', 'camera', 'keys'].map((k) => `<p>${t('help.' + k)}</p>`).join('')}</div>
      <div class="btns"><button class="btn primary" type="button" data-a="back">${t('btn.back')}</button></div>`, (root) => {
      root.querySelector('[data-a=back]')!.addEventListener('click', () => this.openMenu());
    }, true);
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
      ${note ? `<p class="small" id="sv-note" role="status" tabindex="-1" style="outline:none">${esc(note)}</p>` : ''}
      ${this.savingWorks() || held !== null ? '' : `<p class="warnbox">${t('save.notSaved')}</p>`}
      ${held !== null ? backupHtml : ''}
      ${h3('save.export')}
      <p class="small">${t('save.exportD')}</p>
      <textarea class="input" id="sv-out" readonly aria-label="${t('save.export')}">${esc(code)}</textarea>
      <div class="btns" style="align-items:center"><button class="btn" type="button" data-a="copy">${t('save.copy')}</button><span class="small" id="sv-copy" role="status" style="flex:1 1 220px"></span></div>
      ${prev ? `${h3('save.prev')}
      <p class="small">${t('save.prevD', { town: prev.state.town, line: this.villageLine(prev.state) })}${prev.temp ? ` ${t('save.prevTemp')}` : ''}</p>
      <div class="btns"><button class="btn" type="button" data-a="restore">${t('save.restore', { town: prev.state.town })}</button></div>` : ''}
      ${h3('save.import')}
      <p class="small">${t('save.importD')}</p>
      <textarea class="input" id="sv-in" aria-label="${t('save.import')}" spellcheck="false"></textarea>
      <p class="err" id="sv-err" hidden>${t('save.invalid')}</p>
      <div class="warnbox" id="sv-confirm" hidden style="display:grid;gap:10px;scroll-margin-bottom:32px"><p tabindex="-1" style="outline:none"></p>${this.prevDropsHtml()}<div class="btns"><button class="btn primary" type="button" data-a="yes">${t('save.replaceYes')}</button><button class="btn" type="button" data-a="no">${t('new.cancel')}</button></div></div>
      ${held === null ? backupHtml : ''}
      <div class="btns" id="sv-btns"><button class="btn primary" type="button" data-primary data-a="load">${t('save.load')}</button><button class="btn" type="button" data-a="back">${t('btn.back')}</button></div>`, (root) => {
      const $r = <E extends HTMLElement = HTMLElement>(sel: string) => root.querySelector(sel) as E;
      const out = $r<HTMLTextAreaElement>('#sv-out'), inp = $r<HTMLTextAreaElement>('#sv-in');
      const err = $r('#sv-err'), confirm = $r('#sv-confirm'), btns = $r('#sv-btns');
      root.querySelector<HTMLElement>('#sv-note')?.focus();
      $r('[data-a=copy]').addEventListener('click', async () => {
        const ok = await this.copyText(code, out);
        $r('#sv-copy').textContent = tt(ok ? 'toast.copied' : 'toast.copyFailed');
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
        this.toast(tt('toast.imported', { town: g.s.town }));
      };
      const reset = () => { parsed = null; err.hidden = true; confirm.hidden = true; btns.hidden = false; };
      inp.addEventListener('input', reset);
      $r('[data-a=load]').addEventListener('click', () => {
        try { parsed = importString(inp.value); } catch { parsed = null; err.hidden = false; return; }
        if (!this.worthKeeping()) { load(); return; }
        // replacing a village with progress needs a clear "yes"
        const q = confirm.querySelector('p')!;
        q.innerHTML = `<b>${t('save.replaceQ', { town: S.town, other: parsed.town })}</b> ${esc(this.villageLine(S))}. ${t('save.replaceD')}`;
        btns.hidden = true;
        confirm.hidden = false;
        confirm.scrollIntoView({ block: 'nearest' });
        q.focus({ preventScroll: true });
      });
      confirm.querySelector('[data-a=yes]')!.addEventListener('click', load);
      confirm.querySelector('[data-a=no]')!.addEventListener('click', () => { reset(); inp.focus(); });
      $r('[data-a=back]').addEventListener('click', () => this.openMenu());
    }, true);
  }
}

/** Set by the app: whether the village is saved, and its export code for the error screen. */
let fatalHooks: { saved: () => boolean; code: () => string } | null = null;

/** Shows a friendly error screen. It only promises a saved village when saving works. */
export function showFatal(err: unknown): void {
  const el = document.getElementById('fatal');
  if (!el || !el.hidden) return;
  const msg = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
  let text = t('err.text'), rescue = '';
  if (fatalHooks && !fatalHooks.saved()) {
    let code = '';
    try { code = fatalHooks.code(); } catch { code = ''; }
    text = t(code ? 'err.textUnsaved' : 'err.textNoSave');
    if (code) rescue = `<textarea class="input" readonly aria-label="${t('save.export')}">${esc(code)}</textarea>`;
  }
  el.innerHTML = `<div class="box" role="alertdialog" aria-labelledby="fatal-t"><h2 id="fatal-t">${t('err.title')}</h2><p>${text}</p>${rescue}<details><summary>${t('err.details')}</summary><pre>${esc(msg)}</pre></details><button class="btn primary" type="button">${t('err.reload')}</button></div>`;
  el.hidden = false;
  el.querySelector('button')!.addEventListener('click', () => location.reload());
  console.error(err);
}

export { isShop };
