import type { SfxName } from '../core/types';

/** Pentatonic progression: each bar picks notes from one of these chords. */
const CHORDS = [
  [261.63, 329.63, 392.0, 523.25],
  [220.0, 261.63, 329.63, 440.0],
  [293.66, 349.23, 440.0, 587.33],
  [196.0, 246.94, 293.66, 392.0],
];

/**
 * Tiny Web Audio engine: soft generative music plus synthesized effects.
 * Starts on the first user gesture; every call is a no-op before that.
 */
export class AudioEngine {
  private ac: AudioContext | null = null;
  private music: GainNode | null = null;
  private fx: GainNode | null = null;
  private nextNote = 0;
  private step = 0;
  private lastTrip = 0;
  private lastHonk = -9;
  private lastSlip = -9;
  private volMusic = 0.6;
  private volFx = 0.8;
  private muted = false;
  private lastPreview = -9;

  /** Safe to call on every user gesture: creates or resumes the context only while the page has user activation. */
  unlock(): void {
    const ua = typeof navigator !== 'undefined' ? navigator.userActivation : undefined;
    if (ua && !ua.isActive) return;
    if (!this.ac) {
      try {
        const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!Ctor) return;
        this.ac = new Ctor();
        const master = this.ac.createGain();
        master.gain.value = 0.9;
        master.connect(this.ac.destination);
        this.music = this.ac.createGain();
        this.fx = this.ac.createGain();
        this.music.connect(master);
        this.fx.connect(master);
        this.apply();
      } catch {
        this.ac = null;
        return;
      }
    }
    if (this.ac.state === 'suspended') this.ac.resume().catch(() => undefined);
  }

  setVolumes(music: number, fx: number, muted: boolean): void {
    this.volMusic = music;
    this.volFx = fx;
    this.muted = muted;
    this.apply();
  }

  private apply(): void {
    if (!this.ac || !this.music || !this.fx) return;
    const t = this.ac.currentTime;
    this.music.gain.setTargetAtTime(this.muted ? 0 : this.volMusic * 0.5, t, 0.1);
    this.fx.gain.setTargetAtTime(this.muted ? 0 : this.volFx, t, 0.05);
  }

  private tone(bus: GainNode | null, f: number, dur: number, type: OscillatorType, vol: number, when = 0): void {
    if (!this.ac || !bus || this.muted) return;
    const t = this.ac.currentTime + when, o = this.ac.createOscillator(), g = this.ac.createGain();
    o.type = type;
    o.frequency.value = f;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(bus);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  sfx(k: SfxName): void {
    const ac = this.ac;
    if (!ac || this.muted || ac.state !== 'running') return;
    const fx = this.fx;
    switch (k) {
      case 'place': {
        const t = ac.currentTime, o = ac.createOscillator(), g = ac.createGain();
        o.type = 'sine';
        o.frequency.setValueAtTime(210 + Math.random() * 30, t);
        o.frequency.exponentialRampToValueAtTime(70, t + 0.16);
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(0.16, t + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
        o.connect(g);
        g.connect(fx!);
        o.start(t);
        o.stop(t + 0.25);
        break;
      }
      case 'erase': this.tone(fx, 230, 0.09, 'triangle', 0.05); break;
      case 'click': this.tone(fx, 880, 0.04, 'triangle', 0.03); break;
      case 'error': this.tone(fx, 196, 0.12, 'triangle', 0.05); this.tone(fx, 165, 0.16, 'triangle', 0.05, 0.09); break;
      case 'tree': this.tone(fx, 990, 0.14, 'sine', 0.04); break;
      case 'trip':
        if (ac.currentTime - this.lastTrip < 0.14) return;
        this.lastTrip = ac.currentTime;
        this.tone(fx, 1318.5, 0.5, 'sine', 0.04);
        this.tone(fx, 1975.5, 0.6, 'sine', 0.022, 0.06);
        break;
      case 'delivery': this.tone(fx, 784, 0.25, 'triangle', 0.04); this.tone(fx, 1175, 0.3, 'triangle', 0.03, 0.08); break;
      case 'kreisel': [523, 659, 784].forEach((f, j) => this.tone(fx, f, 0.35, 'triangle', 0.05, j * 0.06)); break;
      case 'level': [523, 659, 784, 1047].forEach((f, j) => this.tone(fx, f, 0.8, 'triangle', 0.06, j * 0.12)); break;
      case 'achievement': [784, 988, 1175, 1568].forEach((f, j) => this.tone(fx, f, 0.6, 'sine', 0.045, j * 0.09)); break;
      case 'honk': {
        if (ac.currentTime - this.lastHonk < 5) return;
        this.lastHonk = ac.currentTime;
        const f = 330 + Math.random() * 80;
        this.tone(fx, f, 0.12, 'square', 0.018);
        this.tone(fx, f * 1.26, 0.12, 'square', 0.014);
        this.tone(fx, f, 0.16, 'square', 0.018, 0.17);
        this.tone(fx, f * 1.26, 0.16, 'square', 0.014, 0.17);
        break;
      }
      // Dorfjahr: a new order slip on a board, the ballot stamp, a Ruhetag, a new quarter, the Baugespann's wooden poles
      case 'slip':
        if (ac.currentTime - this.lastSlip < 1.2) return;
        this.lastSlip = ac.currentTime;
        this.tone(fx, 1568, 0.03, 'triangle', 0.015);
        this.tone(fx, 2093, 0.03, 'triangle', 0.015, 0.04);
        break;
      case 'stamp': this.tone(fx, 110, 0.14, 'sine', 0.08); this.tone(fx, 220, 0.05, 'triangle', 0.04); break;
      case 'rest': this.tone(fx, 392, 0.25, 'triangle', 0.05); this.tone(fx, 294, 0.25, 'triangle', 0.05, 0.25); break;
      case 'quarter': [523, 698, 880].forEach((f, j) => this.tone(fx, f, 0.4, 'triangle', 0.05, j * 0.07)); break;
      case 'stake': this.tone(fx, 660, 0.05, 'triangle', 0.04); this.tone(fx, 660, 0.05, 'triangle', 0.04, 0.12); break;
    }
  }

  /** A short soft chord on the music bus, so a volume change can be heard (e.g. while Settings is open). */
  previewMusic(): void {
    const ac = this.ac;
    if (!ac || this.muted || ac.state !== 'running' || ac.currentTime - this.lastPreview < 0.25) return;
    this.lastPreview = ac.currentTime;
    // let the new volume settle first (apply() glides the gain)
    this.tone(this.music, 392, 0.9, 'triangle', 0.07, 0.12);
    this.tone(this.music, 523.25, 0.9, 'triangle', 0.05, 0.2);
  }

  /** Call every frame; schedules the next soft note when due. */
  tick(night: boolean, active: boolean): void {
    const ac = this.ac;
    if (!ac || !active || this.muted || this.volMusic <= 0 || ac.state !== 'running') return;
    const t = ac.currentTime;
    if (t < this.nextNote) return;
    const chord = CHORDS[Math.floor(this.step / 8) % CHORDS.length];
    const f = chord[Math.floor(Math.random() * chord.length)] * (night ? 0.5 : 1);
    this.tone(this.music, f, 2.4, 'triangle', 0.05);
    if (this.step % 8 === 0) this.tone(this.music, chord[0] / 2, 4, 'sine', 0.05);
    if (Math.random() < 0.25) this.tone(this.music, f * 1.5, 1.6, 'sine', 0.02, 0.18);
    this.step++;
    this.nextNote = t + (night ? 1.2 : 0.72) + Math.random() * 0.8;
  }
}
