// A distinct ship-engagement score. It begins on the shared A pedal used by
// exploration, then brings in a Phrygian half-step, pulsed bass and impacts.
// The first bar works as an abrupt cue; a short bus fade lets it also enter
// cleanly over the exploration bed. No external audio assets are required.
import { noiseBuffer, filter, gain } from './synth.js';

const BPM = 122;
const STEP = 60 / BPM / 2; // eighth notes
const ROOT = 110; // A2: shared pivot with the exploration score
const MOTIF = [0, null, 1, 7, null, 5, 8, 7, 0, null, 1, 10, null, 8, 5, 1];
const BASS = [0, null, null, -12, null, null, -10, null, 0, null, -3, null, null, -5, -10, null];

const hz = (semi) => ROOT * 2 ** (semi / 12);

export class CombatScore {
  constructor(ctx, out) {
    this.ctx = ctx;
    this.bus = gain(ctx, 0);
    this.bus.connect(out);
    this.noise = noiseBuffer(ctx, 'white', 1);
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
      this.next = now + 0.035; // immediate downbeat; the opening A is a pivot
      this.bus.gain.setTargetAtTime(0.24, now, 0.38);
      if (!this.timer) this.timer = setInterval(() => this.schedule(), 80);
      this.schedule();
    } else {
      this.bus.gain.setTargetAtTime(0, now, 0.32);
      if (this.timer) clearInterval(this.timer);
      this.timer = null;
    }
  }

  tone(type, frequency, when, { peak = 0.06, attack = 0.006, decay = 0.18, cutoff = 1800, detune = 0 } = {}) {
    const c = this.ctx, osc = c.createOscillator(), f = filter(c, 'lowpass', cutoff), a = gain(c, 0);
    osc.type = type;
    osc.frequency.setValueAtTime(frequency, when);
    osc.detune.value = detune;
    osc.connect(f).connect(a).connect(this.bus);
    a.gain.setValueAtTime(0.0001, when);
    a.gain.linearRampToValueAtTime(peak, when + attack);
    a.gain.exponentialRampToValueAtTime(0.0001, when + attack + decay);
    osc.start(when);
    osc.stop(when + attack + decay + 0.03);
  }

  noiseHit(when, { frequency = 1800, q = 1.4, peak = 0.04, decay = 0.09, type = 'bandpass' } = {}) {
    const c = this.ctx, src = c.createBufferSource(), f = filter(c, type, frequency, q), a = gain(c, 0);
    src.buffer = this.noise;
    src.connect(f).connect(a).connect(this.bus);
    a.gain.setValueAtTime(peak, when);
    a.gain.exponentialRampToValueAtTime(0.0001, when + decay);
    src.start(when, Math.random() * Math.max(0.01, this.noise.duration - decay));
    src.stop(when + decay + 0.02);
  }

  kick(when, level = 1) {
    const c = this.ctx, osc = c.createOscillator(), a = gain(c, 0);
    osc.type = 'sine';
    osc.frequency.setValueAtTime(88, when);
    osc.frequency.exponentialRampToValueAtTime(38, when + 0.19);
    osc.connect(a).connect(this.bus);
    a.gain.setValueAtTime(0.0001, when);
    a.gain.linearRampToValueAtTime(0.14 * level, when + 0.004);
    a.gain.exponentialRampToValueAtTime(0.0001, when + 0.22);
    osc.start(when);
    osc.stop(when + 0.25);
  }

  scheduleStep(when, index) {
    const p = ((index % 16) + 16) % 16;
    const loop = Math.floor(index / 16);
    const lead = MOTIF[p];
    const bass = BASS[p];

    // The low A and a single impact make the cue legible when it starts cold.
    if (p === 0) {
      this.kick(when, loop % 2 === 0 ? 1 : 0.78);
      this.tone('sine', hz(-24), when, { peak: 0.11, attack: 0.025, decay: STEP * 3.7, cutoff: 190 });
      this.tone('triangle', hz(0), when, { peak: 0.045, attack: 0.05, decay: STEP * 2.2, cutoff: 850, detune: -4 });
    }
    if (p === 6 || p === 14) this.kick(when, 0.68);
    if (p === 4 || p === 12) {
      this.noiseHit(when, { frequency: 1150, q: 1.1, peak: 0.065, decay: 0.16 });
      this.tone('triangle', hz(-5), when, { peak: 0.025, attack: 0.004, decay: 0.12, cutoff: 700 });
    }
    if (p % 2 === 1) this.noiseHit(when, { type: 'highpass', frequency: 6200, q: 0.7, peak: 0.012, decay: 0.035 });

    if (bass !== null) this.tone('sawtooth', hz(bass - 12), when, { peak: 0.055, attack: 0.008, decay: STEP * 1.35, cutoff: 520 });
    if (lead !== null) {
      const accent = [0, 3, 6, 8, 11, 14].includes(p);
      const octave = loop % 4 === 3 && p === 14 ? 2 : 1;
      this.tone(accent ? 'triangle' : 'sine', hz(lead + 12 * octave), when, {
        peak: accent ? 0.052 : 0.033, attack: 0.004, decay: accent ? 0.20 : 0.12,
        cutoff: accent ? 2400 : 1700, detune: accent ? 3 : 0,
      });
    }
    // A quiet, held dissonance arrives later in the phrase, not on the opening.
    if (p === 8) this.tone('triangle', hz(1 + 12), when, { peak: 0.018, attack: 0.12, decay: STEP * 5, cutoff: 1100, detune: -6 });
  }

  schedule() {
    if (!this.active) return;
    const horizon = this.ctx.currentTime + 0.35;
    while (this.next < horizon) {
      this.scheduleStep(this.next, this.step);
      this.step++;
      this.next += STEP;
    }
  }

  dispose() {
    this.setActive(false);
    try { this.bus.disconnect(); } catch {}
  }
}

export const COMBAT_SCORE = Object.freeze({ bpm: BPM, rootHz: ROOT, motifSemitones: MOTIF, bassSemitones: BASS });
