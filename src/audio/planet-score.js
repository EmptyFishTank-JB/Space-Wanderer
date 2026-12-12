// A night-drive score for moving alone across a planet: a slow rolling bass,
// dark suspended chords, and sparse lights of melody in a long reverb.
import { filter, gain, impulse } from './synth.js';

const ROOT = 73.416; // D2
const SCALE = [0, 2, 3, 7, 9]; // minor pentatonic with an open, unresolved color
const PATH = [0, 7, 3, 10, 5, -2, 9, 2, 12, 5, -3, 7, 0, 10];
const hz = (semi) => ROOT * 2 ** (semi / 12);

export class PlanetScore {
  constructor(ctx, out) {
    this.ctx = ctx;
    this.bus = gain(ctx, 0);
    this.bus.connect(out);
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = impulse(ctx, 10, 0.84);
    this.wet = gain(ctx, 0.22);
    this.bus.connect(this.reverb).connect(this.wet).connect(out);
    this.active = false;
    this.timer = null;
    this.nextChord = 0;
    this.nextPulse = 0;
    this.nextLight = 0;
    this.phrase = 0;
    this.light = 0;
  }

  setActive(active) {
    active = !!active;
    if (active === this.active) return;
    this.active = active;
    const now = this.ctx.currentTime;
    this.bus.gain.cancelScheduledValues(now);
    if (active) {
      this.bus.gain.setTargetAtTime(0.3, now, 2.1);
      this.nextChord = now + 0.2;
      this.nextPulse = now + 1.5;
      this.nextLight = now + 5.5;
      if (!this.timer) this.timer = setInterval(() => this.schedule(), 250);
      this.schedule();
    } else {
      this.bus.gain.setTargetAtTime(0, now, 2.4);
      if (this.timer) clearInterval(this.timer);
      this.timer = null;
    }
  }

  voice(type, frequency, when, { peak = 0.03, attack = 2, release = 10, cutoff = 1100, detune = 0 } = {}) {
    const osc = this.ctx.createOscillator();
    const lowpass = filter(this.ctx, 'lowpass', cutoff, 0.7);
    const amp = gain(this.ctx, 0);
    osc.type = type;
    osc.frequency.setValueAtTime(frequency, when);
    osc.detune.value = detune;
    osc.connect(lowpass).connect(amp).connect(this.bus);
    amp.gain.setValueAtTime(0.0001, when);
    amp.gain.linearRampToValueAtTime(peak, when + attack);
    amp.gain.setTargetAtTime(0.0001, when + attack, release / 4);
    osc.start(when);
    osc.stop(when + attack + release * 1.6);
  }

  chord(when) {
    const root = PATH[(this.phrase * 5 + Math.floor(this.phrase / 4)) % PATH.length];
    const shade = SCALE[(this.phrase * 2 + 2) % SCALE.length];
    // Low open fifth with a suspended upper color; no major/minor resolution.
    [0, 7, 12 + shade, 19].forEach((interval, i) => {
      this.voice(i === 2 ? 'sine' : 'triangle', hz(root + 24 + interval), when, {
        peak: i === 0 ? 0.033 : 0.022,
        attack: 5.5 + i * 0.7,
        release: 16 + (i % 2) * 4,
        cutoff: 430 + i * 260,
        detune: i === 1 ? -4 : i === 3 ? 3 : 0,
      });
    });
    this.voice('sine', hz(root), when, { peak: 0.048, attack: 7, release: 19, cutoff: 190 });
    this.phrase++;
  }

  pulse(when) {
    // A gentle repeated swell suggests steady travel without turning into a beat.
    this.voice('sine', hz(-12), when, { peak: 0.022, attack: 1.8, release: 4.5, cutoff: 240 });
    this.voice('triangle', hz(0), when + 0.35, { peak: 0.014, attack: 2.2, release: 6, cutoff: 360 });
  }

  distantLight(when) {
    const offset = PATH[Math.floor(this.light / 2) % PATH.length];
    const degree = SCALE[(this.light * 3 + this.phrase) % SCALE.length];
    const octave = this.light % 4 === 0 ? 5 : 4;
    this.voice(this.light % 3 === 0 ? 'sine' : 'triangle', hz(offset + degree + octave * 12), when, {
      peak: 0.012 + (this.light % 3) * 0.002,
      attack: 1.2 + (this.light % 3) * 0.5,
      release: 7 + (this.light % 3) * 2,
      cutoff: 2100 + (this.light % 3) * 450,
      detune: this.light % 2 ? -2 : 2,
    });
    this.light++;
  }

  schedule() {
    if (!this.active) return;
    const horizon = this.ctx.currentTime + 0.7;
    while (this.nextChord < horizon) {
      this.chord(this.nextChord);
      this.nextChord += 18 + Math.random() * 5;
    }
    while (this.nextPulse < horizon) {
      this.pulse(this.nextPulse);
      this.nextPulse += 5.2 + Math.random() * 1.7;
    }
    while (this.nextLight < horizon) {
      if (Math.random() < 0.76) this.distantLight(this.nextLight);
      this.nextLight += 5.5 + Math.random() * 6.5;
    }
  }

  dispose() {
    this.setActive(false);
    try { this.bus.disconnect(); this.reverb.disconnect(); this.wet.disconnect(); } catch {}
  }
}

export const PLANET_SCORE = Object.freeze({ rootHz: ROOT, scaleSemitones: SCALE, nominalChordSeconds: [18, 23] });
