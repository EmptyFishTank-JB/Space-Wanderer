// A more arranged Ore Run variation: firmer kick/backbeat, syncopated fills,
// and a recurring open-chord chorus. The original MiningScore stays intact.
import { noiseBuffer, filter, gain, impulse } from './synth.js';

const BPM = 104;
const STEP = 60 / BPM / 2;
const ROOT = 55; // A1
const SCALE = [0, 2, 3, 7, 9];
const BASS = [0, null, -5, null, -2, null, -7, null, 0, null, -5, null, 2, null, -7, null];
const LEAD = [null, 7, null, 10, 12, null, 7, null, null, 14, null, 10, 7, null, 3, null];
const CHORUS_LEAD = [12, null, 10, 7, null, 3, 7, null, 12, null, 14, 12, 10, null, 7, 3];
const CHORUS_BASS = [0, null, null, -5, -2, null, -7, -5, 0, null, null, 2, -5, null, -2, -7];

const hz = (semi) => ROOT * 2 ** (semi / 12);

export class MiningScoreHeavy {
  constructor(ctx, out) {
    this.ctx = ctx;
    this.bus = gain(ctx, 0);
    this.bus.connect(out);
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = impulse(ctx, 2.8, 0.7);
    this.wet = gain(ctx, 0.12);
    this.bus.connect(this.reverb).connect(this.wet).connect(out);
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
      this.bus.gain.setTargetAtTime(0.25, now, 0.85);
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

  kick(when, emphasis = 1) {
    // The paired low thump and short body tone make the pulse read on small
    // speakers as well as headphones, without borrowing Far Horizon's drones.
    const osc = this.ctx.createOscillator(), amp = gain(this.ctx, 0);
    const body = this.ctx.createOscillator(), bodyAmp = gain(this.ctx, 0);
    osc.type = 'sine';
    osc.frequency.setValueAtTime(105, when);
    osc.frequency.exponentialRampToValueAtTime(43, when + 0.19);
    osc.connect(amp).connect(this.bus);
    amp.gain.setValueAtTime(0.0001, when);
    amp.gain.linearRampToValueAtTime(0.19 * emphasis, when + 0.008);
    amp.gain.exponentialRampToValueAtTime(0.0001, when + 0.24);
    body.type = 'triangle';
    body.frequency.setValueAtTime(82, when);
    body.connect(bodyAmp).connect(this.bus);
    bodyAmp.gain.setValueAtTime(0.0001, when);
    bodyAmp.gain.linearRampToValueAtTime(0.045 * emphasis, when + 0.006);
    bodyAmp.gain.exponentialRampToValueAtTime(0.0001, when + 0.13);
    osc.start(when); osc.stop(when + 0.27);
    body.start(when); body.stop(when + 0.16);
  }

  chorusChord(when, phrase) {
    const root = [0, -5, -2, -7][phrase % 4];
    // A restrained open fifth in the chorus gives the busier riff a wider lift.
    [12, 19, 24].forEach((interval, i) => this.tone(i === 1 ? 'sine' : 'triangle', hz(root + interval), when, {
      peak: i === 0 ? 0.023 : 0.016,
      attack: 0.16,
      decay: 3.1 + i * 0.35,
      cutoff: 820 + i * 320,
      detune: i === 2 ? 3 : i === 0 ? -2 : 0,
    }));
  }

  scheduleStep(when, index) {
    const pos = index % 16;
    const bar = Math.floor(index / 8);
    // Four-bar verse / four-bar chorus / two-bar breakdown / four-bar return
    // / two-bar turn-around. The 16-bar cycle repeats with small random fills.
    const form = index % 128;
    const chorus = (form >= 32 && form < 64) || (form >= 80 && form < 112);
    const breakdown = form >= 64 && form < 80;
    const phrase = Math.floor(form / 32);
    const bass = chorus ? CHORUS_BASS[pos] : BASS[pos];
    const lead = chorus ? CHORUS_LEAD[pos] : LEAD[pos];
    const r = Math.random();

    if (!breakdown) {
      // A firm beat-one / beat-three kick pattern drives the groove; upbeats
      // add a little push into the next bar. The chorus hits hardest.
      if ([0, 4, 8, 12].includes(pos)) this.kick(when, (pos === 0 || pos === 8 ? 1 : 0.78) * (chorus ? 1.14 : 1));
      if ([7, 15].includes(pos) && r < (chorus ? 0.72 : 0.38)) this.kick(when, 0.52);

      // Metal backbeats answer the kick, with occasional loose extra clanks.
      if ([2, 6, 10, 14].includes(pos)) this.clank(when, (pos === 6 || pos === 14 ? 1.1 : 0.82) * (chorus ? 1.12 : 1));
      if ([7, 15].includes(pos) && r < 0.28) this.clank(when, 0.58);
      if (pos % 2 === 1) this.tick(when, { peak: chorus ? (pos % 4 === 3 ? 0.015 : 0.009) : (pos % 4 === 3 ? 0.012 : 0.006) });
    } else if ([0, 8].includes(pos)) {
      // Pull most of the kit back in the breakdown, then let the return land.
      this.kick(when, 0.68);
      this.tick(when, { frequency: 900, peak: 0.008, decay: 0.08, type: 'bandpass' });
    }

    if (chorus && form % 32 === 0) this.chorusChord(when, phrase);
    if (chorus && form % 32 === 0) this.chorusChord(when + STEP * 8, phrase + 1);
    if (bass !== null) this.tone('sawtooth', hz(bass - 12), when, {
      peak: chorus ? 0.047 : 0.04, attack: 0.004, decay: STEP * 1.7, cutoff: 430,
    });
    if (bass !== null) this.tone('triangle', hz(bass), when, {
      peak: chorus ? 0.047 : 0.036, attack: 0.008, decay: STEP * 1.45, cutoff: 260,
    });
    if (lead !== null && r < 0.82) {
      this.tone('triangle', hz(lead + 12), when + 0.015, {
        peak: chorus ? ([0, 8].includes(pos) ? 0.048 : 0.031) : ([4, 12].includes(pos) ? 0.037 : 0.024),
        attack: chorus ? 0.016 : 0.008, decay: chorus ? 0.28 : ([4, 12].includes(pos) ? 0.23 : 0.13),
        cutoff: chorus ? 2600 : 2100, detune: pos % 2 ? 3 : -2,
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
    try { this.bus.disconnect(); this.reverb.disconnect(); this.wet.disconnect(); } catch {}
  }
}

export const MINING_SCORE_HEAVY = Object.freeze({ bpm: BPM, rootHz: ROOT, scaleSemitones: SCALE, formSteps: 128 });
