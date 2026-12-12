// Busy industrial pulse for asteroid work, with a quiet harmonic edge that
// keeps the belt feeling exposed. Pirate fire still switches to CombatScore.
import { noiseBuffer, filter, gain } from './synth.js';

const BPM = 104;
const STEP = 60 / BPM / 2;
const ROOT = 55; // A1
const SCALE = [0, 2, 3, 7, 9];
const BASS = [0, null, -5, null, -2, null, -7, null, 0, null, -5, null, 2, null, -7, null];
const LEAD = [null, 7, null, 10, 12, null, 7, null, null, 14, null, 10, 7, null, 3, null];

const hz = (semi) => ROOT * 2 ** (semi / 12);

export class MiningScore {
  constructor(ctx, out) {
    this.ctx = ctx;
    this.bus = gain(ctx, 0);
    this.bus.connect(out);
    this.noise = noiseBuffer(ctx, 'white', 1.5);
    this.active = false;
    this.timer = null;
    this.step = 0;
    this.next = 0;
  }

  setActive(active) {
    active = !!active;
    if (active === this.active) return;
    this.active = active;
    const now = this.ctx.currentTime;
    this.bus.gain.cancelScheduledValues(now);
    if (active) {
      this.step = 0;
      this.next = now + 0.06;
      this.bus.gain.setTargetAtTime(0.24, now, 0.85);
      if (!this.timer) this.timer = setInterval(() => this.schedule(), 70);
      this.schedule();
    } else {
      this.bus.gain.setTargetAtTime(0, now, 0.9);
      if (this.timer) clearInterval(this.timer);
      this.timer = null;
    }
  }

  tone(type, frequency, when, { peak = 0.035, attack = 0.006, decay = 0.12, cutoff = 1800, detune = 0 } = {}) {
    const osc = this.ctx.createOscillator();
    const lowpass = filter(this.ctx, 'lowpass', cutoff, 0.8);
    const amp = gain(this.ctx, 0);
    osc.type = type;
    osc.frequency.setValueAtTime(frequency, when);
    osc.detune.value = detune;
    osc.connect(lowpass).connect(amp).connect(this.bus);
    amp.gain.setValueAtTime(0.0001, when);
    amp.gain.linearRampToValueAtTime(peak, when + attack);
    amp.gain.exponentialRampToValueAtTime(0.0001, when + attack + decay);
    osc.start(when);
    osc.stop(when + attack + decay + 0.04);
  }

  tick(when, { frequency = 4200, peak = 0.009, decay = 0.035, type = 'highpass' } = {}) {
    const src = this.ctx.createBufferSource();
    const band = filter(this.ctx, type, frequency, 1.1);
    const amp = gain(this.ctx, 0);
    src.buffer = this.noise;
    src.connect(band).connect(amp).connect(this.bus);
    amp.gain.setValueAtTime(peak, when);
    amp.gain.exponentialRampToValueAtTime(0.0001, when + decay);
    src.start(when, Math.random() * (this.noise.duration - decay));
    src.stop(when + decay + 0.015);
  }

  clank(when, emphasis = 1) {
    // Several inharmonic partials make it feel like the ship's own tools and ore.
    for (const [ratio, level, length] of [[1, 0.034, 0.09], [2.73, 0.023, 0.13], [4.18, 0.012, 0.18]]) {
      this.tone('triangle', 230 * ratio * (0.97 + Math.random() * 0.06), when, {
        peak: level * emphasis, attack: 0.003, decay: length, cutoff: 3600,
      });
    }
  }

  scheduleStep(when, index) {
    const pos = index % 16;
    const bar = Math.floor(index / 8);
    const bass = BASS[pos];
    const lead = LEAD[pos];
    const r = Math.random();

    // Punchy but rounded low accents give the work a steady, hand-on-tools push.
    if ([0, 6, 8, 14].includes(pos)) {
      const osc = this.ctx.createOscillator(), amp = gain(this.ctx, 0);
      osc.type = 'sine';
      osc.frequency.setValueAtTime(pos === 0 || pos === 8 ? 86 : 67, when);
      osc.frequency.exponentialRampToValueAtTime(39, when + 0.16);
      osc.connect(amp).connect(this.bus);
      amp.gain.setValueAtTime(0.0001, when);
      amp.gain.linearRampToValueAtTime(pos === 0 ? 0.11 : 0.075, when + 0.005);
      amp.gain.exponentialRampToValueAtTime(0.0001, when + 0.2);
      osc.start(when); osc.stop(when + 0.23);
    }
    // Slightly loose metal-on-metal accents, with offbeat ticks to keep things busy.
    if ([2, 7, 10, 15].includes(pos)) this.clank(when, pos === 7 || pos === 15 ? 1.15 : 0.8);
    if (pos % 2 === 1) this.tick(when, { peak: pos % 4 === 3 ? 0.012 : 0.007 });
    if (bass !== null) this.tone('sawtooth', hz(bass - 12), when, {
      peak: 0.038, attack: 0.004, decay: STEP * 1.55, cutoff: 410,
    });
    if (lead !== null && r < 0.82) {
      this.tone('triangle', hz(lead + 12), when + 0.015, {
        peak: [4, 12].includes(pos) ? 0.037 : 0.024,
        attack: 0.008, decay: [4, 12].includes(pos) ? 0.23 : 0.13,
        cutoff: 2100, detune: pos % 2 ? 3 : -2,
      });
    }
    // An occasional uneasy interval hangs above the groove: danger in the belt.
    if (index % 64 === 48) this.tone('sine', hz(6 + 24), when, {
      peak: 0.018, attack: 0.22, decay: 1.1, cutoff: 1100, detune: -5,
    });
    if (bar % 4 === 3 && pos === 7 && r < 0.35) this.tick(when, { frequency: 1050, peak: 0.018, decay: 0.11, type: 'bandpass' });
  }

  schedule() {
    if (!this.active) return;
    const horizon = this.ctx.currentTime + 0.32;
    while (this.next < horizon) {
      this.scheduleStep(this.next, this.step++);
      this.next += STEP;
    }
  }

  dispose() {
    this.setActive(false);
    try { this.bus.disconnect(); } catch {}
  }
}

export const MINING_SCORE = Object.freeze({ bpm: BPM, rootHz: ROOT, scaleSemitones: SCALE });
