// Original orchestral combat cue built from synthesized choir, strings, brass,
// timpani and cymbal textures. No third-party recordings or melodies are used.
import { noiseBuffer, filter, gain, impulse } from './synth.js';

const BPM = 116;
const STEP = 60 / BPM / 2;
const ROOT = 73.416; // D2
const hz = (n) => ROOT * 2 ** (n / 12);
const OSTINATO = [0, 0, 7, 12, 7, 3, 7, 10, 0, 0, 7, 12, 10, 7, 3, 7];
const MOTIF = [0, 3, 7, 10, 12, 10, 7, 3, 1, 7, 10, 12, 15, 12, 10, 7];
const ROOTS = [0, -1, -5, -7];

export class LastStandScore {
  constructor(ctx, out) {
    this.ctx = ctx;
    this.bus = gain(ctx, 0);
    this.dry = gain(ctx, 0.78);
    this.wet = gain(ctx, 0.34);
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = impulse(ctx, 4.1, 0.62);
    this.bus.connect(this.dry).connect(out);
    this.bus.connect(this.reverb).connect(this.wet).connect(out);
    this.noise = noiseBuffer(ctx, 'pink', 2);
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
      this.next = now + 0.045;
      this.bus.gain.setTargetAtTime(0.31, now, 0.55);
      this.timer = setInterval(() => this.schedule(), 30);
      this.schedule();
    } else {
      this.bus.gain.setTargetAtTime(0, now, 0.22);
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  voice(frequency, when, { peak = 0.06, attack = 0.2, decay = 1.2, cutoff = 2400, detune = 0, shape = 'choir' } = {}) {
    const c = this.ctx;
    const count = shape === 'choir' ? 4 : shape === 'brass' ? 3 : 2;
    for (let i = 0; i < count; i++) {
      const osc = c.createOscillator();
      const formant = filter(c, shape === 'choir' ? 'bandpass' : 'lowpass', shape === 'choir' ? [720, 1150, 1850, 2600][i] : cutoff, shape === 'choir' ? 2.2 : 0.7);
      const amp = gain(c, 0);
      osc.type = shape === 'strings' ? (i ? 'sawtooth' : 'triangle') : shape === 'brass' ? (i === 2 ? 'triangle' : 'sawtooth') : (i % 2 ? 'triangle' : 'sawtooth');
      osc.frequency.setValueAtTime(frequency, when);
      osc.detune.value = detune + [-7, -2, 3, 8][i];
      osc.connect(formant).connect(amp).connect(this.bus);
      const partial = peak / count * (shape === 'choir' && i === 1 ? 1.25 : 1);
      amp.gain.setValueAtTime(0.0001, when);
      amp.gain.linearRampToValueAtTime(partial, when + attack);
      amp.gain.setTargetAtTime(0.0001, when + attack, Math.max(0.05, decay / 4));
      osc.start(when);
      osc.stop(when + attack + decay + 0.5);
    }
  }

  choir(frequency, when, opts = {}) { this.voice(frequency, when, { attack: 0.38, decay: 2.7, peak: 0.11, ...opts, shape: 'choir' }); }
  strings(frequency, when, opts = {}) { this.voice(frequency, when, { attack: 0.018, decay: 0.28, peak: 0.065, cutoff: 3600, ...opts, shape: 'strings' }); }
  brass(frequency, when, opts = {}) { this.voice(frequency, when, { attack: 0.065, decay: 0.55, peak: 0.085, cutoff: 1700, ...opts, shape: 'brass' }); }

  timpani(when, frequency = 52, peak = 0.22) {
    const c = this.ctx, osc = c.createOscillator(), amp = gain(c, 0), body = filter(c, 'lowpass', 380, 0.8);
    osc.type = 'sine'; osc.frequency.setValueAtTime(frequency * 1.6, when); osc.frequency.exponentialRampToValueAtTime(frequency * 0.82, when + 0.3);
    osc.connect(body).connect(amp).connect(this.bus);
    amp.gain.setValueAtTime(0.0001, when); amp.gain.linearRampToValueAtTime(peak, when + 0.012); amp.gain.setTargetAtTime(0.0001, when + 0.012, 0.46);
    osc.start(when); osc.stop(when + 2.1);
  }

  cymbal(when, { peak = 0.035, decay = 1.6, frequency = 6800 } = {}) {
    const c = this.ctx, src = c.createBufferSource(), hp = filter(c, 'highpass', frequency, 0.45), amp = gain(c, 0);
    src.buffer = this.noise; src.connect(hp).connect(amp).connect(this.bus);
    amp.gain.setValueAtTime(0.0001, when); amp.gain.linearRampToValueAtTime(peak, when + Math.min(0.65, decay * 0.35)); amp.gain.setTargetAtTime(0.0001, when + Math.min(0.65, decay * 0.35), decay / 4);
    src.start(when, Math.random() * 1.3); src.stop(when + decay + 0.15);
  }

  scheduleStep(when, index) {
    const p = index % 128, bar = Math.floor(p / 8), cell = p % 8;
    const section = bar < 4 ? 'march' : bar < 8 ? 'surge' : bar < 10 ? 'void' : bar < 14 ? 'battle' : 'finale';
    const root = ROOTS[Math.floor(bar / 4)];
    if (section !== 'void' && cell % 2 === 0) {
      if (cell === 0 || cell === 4 || (section !== 'march' && cell === 6)) this.timpani(when, cell === 0 ? 49 : 62, section === 'finale' ? 0.3 : 0.22);
      const semi = OSTINATO[(cell + (bar % 2) * 4) % OSTINATO.length] + root;
      this.strings(hz(semi + 12), when, { peak: cell === 0 ? 0.045 : 0.027, decay: STEP * 1.45 });
      this.strings(hz(root - 12), when, { peak: cell === 0 ? 0.06 : 0.034, cutoff: 520, decay: STEP * 1.7 });
    }
    if ((cell === 0 && [4, 8, 10, 14].includes(bar)) || (cell === 7 && [3, 7, 13, 15].includes(bar))) this.cymbal(when, { peak: section === 'finale' ? 0.065 : 0.04, decay: section === 'finale' ? 2.4 : 1.6 });
    if (['surge', 'battle', 'finale'].includes(section)) {
      if (cell === 0 || cell === 4) [0, 7, 12, 15].forEach((n, i) => this.choir(hz(root + n + 12), when, { peak: [0.105, 0.075, 0.072, 0.05][i], attack: 0.28, decay: STEP * 14 }));
      if (cell === 0 || (section !== 'surge' && cell === 6)) this.brass(hz(root + (bar % 4 === 3 ? 10 : 0) + 24), when, { peak: 0.07, decay: STEP * 4 });
      if (cell === 2 || cell === 6) this.strings(hz(root + MOTIF[(bar * 2 + cell / 2) % 16] + 24), when, { peak: section === 'finale' ? 0.05 : 0.035, cutoff: 2900, decay: STEP * 2.2 });
    }
    if ((bar === 8 || bar === 9) && cell === 0) this.choir(hz(root - 12), when, { peak: 0.07, attack: 1.2, decay: STEP * 20, cutoff: 850 });
  }

  schedule() {
    if (!this.active) return;
    const horizon = this.ctx.currentTime + 0.16;
    while (this.next < horizon) {
      this.scheduleStep(this.next, this.step);
      this.next += STEP; this.step = (this.step + 1) % 128;
    }
  }

  dispose() { this.setActive(false); try { this.bus.disconnect(); } catch {} }
}

export const LAST_STAND_SCORE = Object.freeze({ bpm: BPM, rootHz: ROOT, roots: ROOTS, ostinato: OSTINATO, motif: MOTIF });
