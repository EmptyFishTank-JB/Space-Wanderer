// Ominous, more musical descent score: an endless rising Shepard tone under
// a slow Phrygian motif, pressure drones and sinking metal groans.
import { noiseBuffer, filter, gain, impulse } from './synth.js';

const clamp01 = (x) => Math.max(0, Math.min(1, Number(x) || 0));
const ROOT = 55; // A1
const MOTIF = [0, null, 8, null, 7, null, 3, null, 0, null, 5, null, 3, null, 1, null];
const hz = (semi) => ROOT * 2 ** (semi / 12);

export class GiantScore {
  constructor(ctx, out) {
    this.ctx = ctx;
    this.bus = gain(ctx, 0);
    this.depthFilter = filter(ctx, 'lowpass', 4200, 0.65);
    this.bus.connect(this.depthFilter);
    this.depthFilter.connect(out);
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = impulse(ctx, 7, 0.88);
    this.wet = gain(ctx, 0.2);
    this.depthFilter.connect(this.reverb).connect(this.wet).connect(out);
    this.noise = noiseBuffer(ctx, 'pink', 2);

    // Nine octave-spaced voices glide up one octave at different registers.
    // Gaussian gain windows hide each voice's wrap, creating the Shepard illusion.
    this.shepard = Array.from({ length: 9 }, (_, i) => {
      const osc = ctx.createOscillator();
      const amp = gain(ctx, 0);
      osc.type = 'sine';
      osc.connect(amp).connect(this.bus);
      osc.start();
      return { osc, amp, octave: i - 1 };
    });

    // A pair of close sub frequencies beats slowly, like a stressed hull.
    this.drone = gain(ctx, 0);
    this.drone.connect(this.bus);
    this.droneOsc = [31.5, 32.1, 65].map((frequency, i) => {
      const osc = ctx.createOscillator();
      osc.type = i === 2 ? 'triangle' : 'sine';
      osc.frequency.value = frequency;
      osc.connect(this.drone);
      osc.start();
      return osc;
    });
    this.active = false;
    this.depth = 0.45;
    this.timer = null;
    this.nextEvent = 0;
    this.nextBeat = 0;
    this.shepardStart = 0;
    this.event = 0;
    this.beat = 0;
    this.setDepth(this.depth);
  }

  setDepth(depth) {
    this.depth = clamp01(depth);
    const now = this.ctx.currentTime;
    this.depthFilter.frequency.setTargetAtTime(4200 - this.depth * 3550, now, 0.8);
    this.droneOsc[0].frequency.setTargetAtTime(31.5 - this.depth * 7, now, 1.4);
    this.droneOsc[1].frequency.setTargetAtTime(32.1 - this.depth * 6.4, now, 1.6);
    this.droneOsc[2].frequency.setTargetAtTime(65 - this.depth * 13, now, 1.3);
    if (this.active) this.drone.gain.setTargetAtTime(0.08 + this.depth * 0.11, now, 1.4);
    this.updateShepard();
  }

  setActive(active) {
    active = !!active;
    if (active === this.active) return;
    this.active = active;
    const now = this.ctx.currentTime;
    this.bus.gain.cancelScheduledValues(now);
    this.drone.gain.cancelScheduledValues(now);
    if (active) {
      this.bus.gain.setTargetAtTime(0.3, now, 2.3);
      this.drone.gain.setTargetAtTime(0.08 + this.depth * 0.11, now, 2.8);
      this.nextEvent = now + 0.4;
      this.nextBeat = now + 0.75;
      this.shepardStart = now;
      if (!this.timer) this.timer = setInterval(() => this.schedule(), 180);
      this.schedule();
    } else {
      this.bus.gain.setTargetAtTime(0, now, 2.4);
      this.drone.gain.setTargetAtTime(0, now, 2.6);
      if (this.timer) clearInterval(this.timer);
      this.timer = null;
    }
  }

  groan(when, weight) {
    const osc = this.ctx.createOscillator();
    const lowpass = filter(this.ctx, 'lowpass', 820 - this.depth * 480, 1.1);
    const amp = gain(this.ctx, 0);
    const start = 112 + Math.random() * 55;
    const fall = 43 + Math.random() * 18;
    const span = 2.2 + this.depth * 2.8;
    osc.type = Math.random() < 0.6 ? 'sawtooth' : 'triangle';
    osc.frequency.setValueAtTime(start, when);
    osc.frequency.exponentialRampToValueAtTime(fall, when + span);
    osc.connect(lowpass).connect(amp).connect(this.bus);
    amp.gain.setValueAtTime(0.0001, when);
    amp.gain.linearRampToValueAtTime(0.035 * weight, when + 0.32);
    amp.gain.setTargetAtTime(0.0001, when + span, 0.75);
    osc.start(when);
    osc.stop(when + span + 3.2);
  }

  impact(when, emphasis = 1) {
    const depth = this.depth;
    const osc = this.ctx.createOscillator(), amp = gain(this.ctx, 0);
    osc.type = 'sine';
    osc.frequency.setValueAtTime(48 - depth * 9, when);
    osc.frequency.exponentialRampToValueAtTime(24 - depth * 4, when + 0.42);
    osc.connect(amp).connect(this.bus);
    amp.gain.setValueAtTime(0.0001, when);
    amp.gain.linearRampToValueAtTime((0.045 + depth * 0.08) * emphasis, when + 0.035);
    amp.gain.exponentialRampToValueAtTime(0.0001, when + 1.25 + depth * 0.45);
    osc.start(when); osc.stop(when + 1.8);

    const src = this.ctx.createBufferSource();
    const band = filter(this.ctx, 'bandpass', 420 + depth * 250, 0.7);
    const noiseAmp = gain(this.ctx, 0);
    src.buffer = this.noise;
    src.connect(band).connect(noiseAmp).connect(this.bus);
    noiseAmp.gain.setValueAtTime(0.0001, when);
    noiseAmp.gain.linearRampToValueAtTime((0.012 + depth * 0.02) * emphasis, when + 0.025);
    noiseAmp.gain.exponentialRampToValueAtTime(0.0001, when + 0.8 + depth * 0.8);
    src.start(when, Math.random() * 0.8);
    src.stop(when + 1.8);
  }

  dissonance(when) {
    const base = 82 + Math.random() * 24;
    for (const [ratio, peak, detune] of [[1, 0.014, -3], [1.414, 0.012, 4], [1.89, 0.008, -6]]) {
      const osc = this.ctx.createOscillator(), amp = gain(this.ctx, 0);
      const lowpass = filter(this.ctx, 'lowpass', 1450 - this.depth * 800, 0.7);
      osc.type = ratio === 1.414 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(base * ratio, when);
      osc.detune.value = detune;
      osc.connect(lowpass).connect(amp).connect(this.bus);
      amp.gain.setValueAtTime(0.0001, when);
      amp.gain.linearRampToValueAtTime(peak * (0.55 + this.depth), when + 1.8);
      amp.gain.setTargetAtTime(0.0001, when + 1.8, 1.8 + this.depth * 1.7);
      osc.start(when); osc.stop(when + 11 + this.depth * 10);
    }
  }

  musicalNote(when, index) {
    const note = MOTIF[index % MOTIF.length];
    if (note === null) return;
    // A slow, recurring line gives the fear a memorable shape; it sinks a
    // register and gains weight as pressure builds.
    const octave = 24 - this.depth * 9;
    const freq = hz(note + octave);
    const osc = this.ctx.createOscillator(), amp = gain(this.ctx, 0);
    const lowpass = filter(this.ctx, 'lowpass', 1150 - this.depth * 550, 0.7);
    osc.type = index % 4 === 2 ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(freq, when);
    osc.detune.value = index % 2 ? -3 : 2;
    osc.connect(lowpass).connect(amp).connect(this.bus);
    amp.gain.setValueAtTime(0.0001, when);
    amp.gain.linearRampToValueAtTime(0.022 + this.depth * 0.013, when + 0.16);
    amp.gain.setTargetAtTime(0.0001, when + 0.16, 0.85 + this.depth * 0.6);
    osc.start(when); osc.stop(when + 6);
  }

  updateShepard() {
    const now = this.ctx.currentTime;
    const period = 78 - this.depth * 26;
    const phase = ((now - this.shepardStart) / period + 1) % 1;
    for (const voice of this.shepard) {
      const position = voice.octave + phase;
      const frequency = hz(position * 12);
      const distance = (position - 2.25) / 1.42;
      const window = Math.exp(-0.5 * distance * distance);
      voice.osc.frequency.setTargetAtTime(frequency, now, 0.16);
      voice.amp.gain.setTargetAtTime(this.active ? window * (0.055 + this.depth * 0.024) : 0, now, 0.24);
    }
  }

  schedule() {
    if (!this.active) return;
    this.updateShepard();
    const horizon = this.ctx.currentTime + 0.55;
    while (this.nextBeat < horizon) {
      this.musicalNote(this.nextBeat, this.beat++);
      this.nextBeat += 60 / 52;
    }
    while (this.nextEvent < horizon) {
      const t = this.nextEvent, d = this.depth, n = this.event++;
      // Irregular pressure thuds and long sinking hull notes; denser deeper down.
      if (n % (d > 0.7 ? 2 : 3) !== 1) this.impact(t);
      this.groan(t + 0.3 + Math.random() * 0.7, 0.65 + d * 0.55);
      if (d > 0.18 && n % (d > 0.72 ? 2 : 3) === 0) this.dissonance(t + 0.8);
      this.nextEvent += 5.5 + Math.random() * 4.5 - d * 1.8;
    }
  }

  dispose() {
    this.setActive(false);
    this.droneOsc.forEach((osc) => { try { osc.stop(); } catch {} });
    this.shepard.forEach(({ osc }) => { try { osc.stop(); } catch {} });
    try { this.bus.disconnect(); this.depthFilter.disconnect(); this.reverb.disconnect(); this.wet.disconnect(); } catch {}
  }
}

export const GIANT_SCORE = Object.freeze({ defaultDepth: 0.45, maxDepth: 1 });
