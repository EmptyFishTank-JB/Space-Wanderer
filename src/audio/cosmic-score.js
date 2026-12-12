// Slow, evolving free-flight score: open fifths, long overlapping swells,
// sparse high harmonics and no fixed beat or final cadence.
import { filter, gain, impulse } from './synth.js';

const SCALE = [0, 2, 5, 7, 9]; // open pentatonic color; avoid a strong major/minor pull
const ROOT = 55; // A1, a quiet gravitational center
const ROOT_PATH = [0, 7, 2, 9, 5, -2, 4, 0, 9, 2, -3, 7];
const hz = (semitones) => ROOT * 2 ** (semitones / 12);

export class CosmicScore {
  constructor(ctx, out) {
    this.ctx = ctx;
    this.bus = gain(ctx, 0);
    this.bus.connect(out);

    // A dark, long tail gives the sparse voices a sense of enormous space.
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = impulse(ctx, 8, 0.78);
    this.wet = gain(ctx, 0.18);
    this.bus.connect(this.reverb).connect(this.wet).connect(out);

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
      this.bus.gain.setTargetAtTime(0.28, now, 1.8);
      this.nextChord = now + 0.18;
      this.nextSpark = now + 3.5;
      if (!this.timer) this.timer = setInterval(() => this.schedule(), 250);
      this.schedule();
    } else {
      this.bus.gain.setTargetAtTime(0, now, 2.2);
      if (this.timer) clearInterval(this.timer);
      this.timer = null;
    }
  }

  voice(type, frequency, when, { peak = 0.04, attack = 3, release = 13, cutoff = 1400, detune = 0 } = {}) {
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
    // The chord path shifts by whole pentatonic steps but intentionally avoids
    // a repeating eight-bar loop, so exploration has no obvious musical edge.
    const path = ROOT_PATH[(this.phrase * 5 + Math.floor(this.phrase / 3)) % ROOT_PATH.length];
    const color = SCALE[(this.phrase * 2 + 1) % SCALE.length];
    const intervals = [24, 31, 36 + color, 43];
    intervals.forEach((semitone, i) => {
      const f = hz(path + semitone + 12);
      this.voice(i === 2 ? 'sine' : 'triangle', f, when, {
        peak: i === 0 ? 0.04 : 0.026,
        attack: i === 0 ? 5.5 : 4 + i * 0.8,
        release: 14 + (i % 2) * 3,
        cutoff: 650 + i * 350,
        detune: i === 1 ? -5 : i === 3 ? 4 : 0,
      });
    });
    // A very soft low swell arrives only with some chord changes, not as a beat.
    if (this.phrase % 3 !== 1) this.voice('sine', hz(path), when, {
      peak: 0.055, attack: 6.5, release: 17, cutoff: 150,
    });
    this.phrase++;
  }

  sparkle(when) {
    const step = SCALE[(this.note * 3 + this.phrase) % SCALE.length];
    const octave = 4 + ((this.note % 5 === 0) ? 1 : 0);
    const drift = ROOT_PATH[Math.floor(this.note / 3) % ROOT_PATH.length];
    this.voice(this.note % 4 === 0 ? 'sine' : 'triangle', hz(drift + step + octave * 12), when, {
      peak: 0.018 + (this.note % 3) * 0.003,
      attack: 0.9 + (this.note % 4) * 0.45,
      release: 5.5 + (this.note % 3) * 2,
      cutoff: 2600 + (this.note % 3) * 650,
      detune: this.note % 2 ? 3 : -2,
    });
    this.note++;
  }

  schedule() {
    if (!this.active) return;
    const now = this.ctx.currentTime;
    const horizon = now + 0.7;
    while (this.nextChord < horizon) {
      this.chord(this.nextChord);
      this.nextChord += 15 + Math.random() * 5.5;
    }
    while (this.nextSpark < horizon) {
      if (Math.random() < 0.82) this.sparkle(this.nextSpark);
      this.nextSpark += 3.2 + Math.random() * 5.8;
    }
  }

  dispose() {
    this.setActive(false);
    try { this.bus.disconnect(); this.reverb.disconnect(); this.wet.disconnect(); } catch {}
  }
}

export const COSMIC_SCORE = Object.freeze({ rootHz: ROOT, scaleSemitones: SCALE, nominalChordSeconds: [15, 20.5] });
