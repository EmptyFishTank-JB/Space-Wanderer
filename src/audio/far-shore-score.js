// A slow, original elegy for deep space: synthetic bowed tones, breathy choir
// colors and a sparse descending bell line, with no third-party recordings.
import { noiseBuffer, filter, gain, impulse } from './synth.js';

const BPM = 60;
const STEP = 60 / BPM / 2;
const ROOT = 73.416; // D2
const ROOTS = [0, -2, -5, -7, -3, -5, -10, -7];
const MOTIF = [14, null, 12, null, 10, null, 7, null, 5, null, 3, null, 2, null, 0, null];
const hz = (n) => ROOT * 2 ** (n / 12);

export class FarShoreScore {
  constructor(ctx, out) {
    this.ctx = ctx;
    this.bus = gain(ctx, 0);
    this.dry = gain(ctx, 0.68);
    this.wet = gain(ctx, 0.42);
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = impulse(ctx, 9.5, 0.78);
    this.bus.connect(this.dry).connect(out);
    this.bus.connect(this.reverb).connect(this.wet).connect(out);
    this.breath = noiseBuffer(ctx, 'pink', 3);
    this.active = false;
    this.timer = null;
    this.step = 0;
    this.next = 0;
  }

  setActive(active) {
    active = !!active;
    if (active === this.active || !this.ctx) return;
    this.active = active;
    const now = this.ctx.currentTime;
    this.bus.gain.cancelScheduledValues(now);
    if (active) {
      this.step = 0;
      this.next = now + 0.08;
      this.bus.gain.setTargetAtTime(0.29, now, 2.8);
      this.timer = setInterval(() => this.schedule(), 35);
      this.schedule();
    } else {
      this.bus.gain.setTargetAtTime(0, now, 2.4);
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  pad(frequency, when, { peak = 0.035, attack = 4, release = 13, cutoff = 1250, shape = 'triangle', detune = 0 } = {}) {
    const c = this.ctx;
    for (const [shift, level, wave] of [[-5, 0.48, shape], [3, 0.32, 'sine'], [6, 0.2, 'triangle']]) {
      const osc = c.createOscillator(), f = filter(c, 'lowpass', cutoff, 0.55), a = gain(c, 0);
      osc.type = wave; osc.frequency.setValueAtTime(frequency, when); osc.detune.value = shift + detune;
      osc.connect(f).connect(a).connect(this.bus);
      a.gain.setValueAtTime(0.0001, when); a.gain.linearRampToValueAtTime(peak * level, when + attack);
      a.gain.setTargetAtTime(0.0001, when + attack, release / 4);
      osc.start(when); osc.stop(when + attack + release * 1.7);
    }
  }

  bell(frequency, when, peak = 0.015) {
    const c = this.ctx, a = gain(c, 0), fundamental = c.createOscillator(), overtone = c.createOscillator();
    const f = filter(c, 'lowpass', 3600, 0.7);
    fundamental.type = 'sine'; fundamental.frequency.setValueAtTime(frequency, when);
    overtone.type = 'sine'; overtone.frequency.setValueAtTime(frequency * 2.01, when);
    fundamental.connect(f); overtone.connect(f); f.connect(a).connect(this.bus);
    a.gain.setValueAtTime(0.0001, when); a.gain.linearRampToValueAtTime(peak, when + 0.035);
    a.gain.setTargetAtTime(0.0001, when + 0.035, 1.9);
    fundamental.start(when); overtone.start(when);
    fundamental.stop(when + 8); overtone.stop(when + 5);
  }

  breathSweep(when, { peak = 0.012, duration = 5 } = {}) {
    const c = this.ctx, src = c.createBufferSource(), f = filter(c, 'bandpass', 950, 0.35), a = gain(c, 0);
    src.buffer = this.breath; src.connect(f).connect(a).connect(this.bus);
    f.frequency.setValueAtTime(420, when); f.frequency.linearRampToValueAtTime(2400, when + duration * 0.65); f.frequency.linearRampToValueAtTime(800, when + duration);
    a.gain.setValueAtTime(0.0001, when); a.gain.linearRampToValueAtTime(peak, when + duration * 0.55); a.gain.setTargetAtTime(0.0001, when + duration * 0.55, duration / 5);
    src.start(when, Math.random() * 1.2); src.stop(when + duration + 0.3);
  }

  scheduleStep(when, index) {
    const step = index % 128, bar = Math.floor(step / 8), cell = step % 8;
    const root = ROOTS[Math.floor(bar / 2) % ROOTS.length];
    if (cell === 0 && bar % 2 === 0) {
      const chord = [0, 7, 14, 17];
      chord.forEach((n, i) => this.pad(hz(root + n + 12), when, { peak: [0.035, 0.024, 0.021, 0.015][i], attack: 5.5 + i * 0.6, release: 16 + (i % 2) * 3, cutoff: 760 + i * 420 }));
      if (bar % 4 === 0) this.pad(hz(root - 12), when, { peak: 0.048, attack: 7.5, release: 19, cutoff: 185, shape: 'sine' });
    }
    const motif = MOTIF[cell];
    if (motif !== null && cell % 4 === 2 && (bar % 2 === 1 || bar % 4 === 3)) {
      this.bell(hz(root + motif + 36), when, bar > 11 ? 0.02 : 0.014);
    }
    if (cell === 0 && [3, 7, 11, 15].includes(bar)) this.breathSweep(when, { peak: bar === 15 ? 0.02 : 0.012, duration: 7 });
  }

  schedule() {
    if (!this.active) return;
    const horizon = this.ctx.currentTime + 0.25;
    while (this.next < horizon) {
      this.scheduleStep(this.next, this.step);
      this.next += STEP; this.step = (this.step + 1) % 128;
    }
  }

  dispose() { this.setActive(false); try { this.bus.disconnect(); this.reverb.disconnect(); this.dry.disconnect(); this.wet.disconnect(); } catch {} }
}

export const FAR_SHORE_SCORE = Object.freeze({ bpm: BPM, rootHz: ROOT, roots: ROOTS, motifSemitones: MOTIF });
