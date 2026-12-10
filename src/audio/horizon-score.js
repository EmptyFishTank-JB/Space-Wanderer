// A quiet, expansive exploration score for open space or the dark side of a
// planet: fixed low anchors under slow, unresolved harmonies and distant lights.
import { filter, gain, impulse } from './synth.js';

const ANCHORS = [42, 38];
const ROOT = 51.913; // G#1
const SCALE = [0, 2, 5, 7, 9];
const PATH = [0, 7, 2, 9, 5, -2, 4, 0, 9, 2, -3, 7, 5, 12];
const hz = (semi) => ROOT * 2 ** (semi / 12);

export class HorizonScore {
  constructor(ctx, out) {
    this.ctx = ctx;
    this.bus = gain(ctx, 0);
    this.bus.connect(out);
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = impulse(ctx, 11, 0.82);
    this.wet = gain(ctx, 0.2);
    this.bus.connect(this.reverb).connect(this.wet).connect(out);

    // Keep the source tones exact and steady; their four-hertz difference
    // creates a slow, tactile shimmer beneath the changing musical layer.
    this.anchors = ANCHORS.map((frequency, index) => {
      const osc = ctx.createOscillator();
      const toneFilter = filter(ctx, 'lowpass', 115, 0.7);
      const level = gain(ctx, index === 0 ? 0.042 : 0.05);
      osc.type = 'sine';
      osc.frequency.value = frequency;
      osc.connect(toneFilter).connect(level).connect(this.bus);
      osc.start();
      return osc;
    });

    this.active = false;
    this.timer = null;
    this.nextChord = 0;
    this.nextSpark = 0;
    this.phrase = 0;
    this.note = 0;
  }

  setActive(active) {
    active = !!active;
    if (active === this.active) return;
    this.active = active;
    const now = this.ctx.currentTime;
    this.bus.gain.cancelScheduledValues(now);
    if (active) {
      this.bus.gain.setTargetAtTime(0.3, now, 2.2);
      this.nextChord = now + 0.2;
      this.nextSpark = now + 4.2;
      if (!this.timer) this.timer = setInterval(() => this.schedule(), 250);
      this.schedule();
    } else {
      this.bus.gain.setTargetAtTime(0, now, 2.5);
      if (this.timer) clearInterval(this.timer);
      this.timer = null;
    }
  }

  voice(type, frequency, when, { peak = 0.03, attack = 4, release = 14, cutoff = 1200, detune = 0 } = {}) {
    const osc = this.ctx.createOscillator();
    const toneFilter = filter(this.ctx, 'lowpass', cutoff, 0.7);
    const amp = gain(this.ctx, 0);
    osc.type = type;
    osc.frequency.setValueAtTime(frequency, when);
    osc.detune.value = detune;
    osc.connect(toneFilter).connect(amp).connect(this.bus);
    amp.gain.setValueAtTime(0.0001, when);
    amp.gain.linearRampToValueAtTime(peak, when + attack);
    amp.gain.setTargetAtTime(0.0001, when + attack, release / 4);
    osc.start(when);
    osc.stop(when + attack + release * 1.6);
  }

  chord(when) {
    const drift = PATH[(this.phrase * 5 + Math.floor(this.phrase / 3)) % PATH.length];
    const color = SCALE[(this.phrase * 2 + 1) % SCALE.length];
    [24, 31, 36 + color, 43].forEach((interval, i) => {
      this.voice(i === 2 ? 'sine' : 'triangle', hz(drift + interval), when, {
        peak: i === 0 ? 0.036 : 0.024,
        attack: 5.5 + i * 0.8,
        release: 17 + (i % 2) * 3,
        cutoff: 620 + i * 330,
        detune: i === 1 ? -4 : i === 3 ? 3 : 0,
      });
    });
    // An occasional quiet upper octave opens the harmony without adding a beat.
    if (this.phrase % 3 !== 1) this.voice('sine', hz(drift + 12), when, {
      peak: 0.02, attack: 7, release: 20, cutoff: 300,
    });
    this.phrase++;
  }

  sparkle(when) {
    const degree = SCALE[(this.note * 3 + this.phrase) % SCALE.length];
    const drift = PATH[Math.floor(this.note / 3) % PATH.length];
    const octave = this.note % 5 === 0 ? 5 : 4;
    this.voice(this.note % 4 === 0 ? 'sine' : 'triangle', hz(drift + degree + octave * 12), when, {
      peak: 0.014 + (this.note % 3) * 0.002,
      attack: 1.3 + (this.note % 4) * 0.45,
      release: 7 + (this.note % 3) * 2,
      cutoff: 2300 + (this.note % 3) * 550,
      detune: this.note % 2 ? 2 : -2,
    });
    this.note++;
  }

  schedule() {
    if (!this.active) return;
    const horizon = this.ctx.currentTime + 0.7;
    while (this.nextChord < horizon) {
      this.chord(this.nextChord);
      this.nextChord += 18 + Math.random() * 6;
    }
    while (this.nextSpark < horizon) {
      if (Math.random() < 0.78) this.sparkle(this.nextSpark);
      this.nextSpark += 4.5 + Math.random() * 6.5;
    }
  }

  dispose() {
    this.setActive(false);
    this.anchors.forEach((osc) => { try { osc.stop(); osc.disconnect(); } catch {} });
    try { this.bus.disconnect(); this.reverb.disconnect(); this.wet.disconnect(); } catch {}
  }
}

export const HORIZON_SCORE = Object.freeze({ anchorHz: ANCHORS, rootHz: ROOT, scaleSemitones: SCALE, nominalChordSeconds: [18, 24] });
