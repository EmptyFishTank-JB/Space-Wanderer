import { noiseBuffer, filter, gain, impulse } from '../../../src/audio/synth.js';

const ROOT_HZ = 130.8128; // C3
const STEPS_PER_BAR = 8; // eighth notes in 4/4
const LOOKAHEAD_SECONDS = 0.5;
const SCHEDULER_MS = 100;
const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
const hz = (semitones) => ROOT_HZ * 2 ** (semitones / 12);

// Events use an eighth-note step relative to their section. A part's `on` and
// `level` fields remain live data, so parts can be changed without score logic.
export const STATION_CONCOURSE_ARRANGEMENT = {
  bpm: 82,
  stepsPerBar: STEPS_PER_BAR,
  sections: [
    { id: 'arrivals', bars: 4, parts: [
      { id: 'warm-hall', instrument: 'pad', on: true, level: 0.72, events: [
        ...[19, 26, 30, 33, 38].map((semitones, i) => ({ step: 0, semitones, duration: 34, attack: 3.8 + i * 0.25, release: 6.5, pan: -0.48 + i * 0.23, level: [0.8, 0.62, 0.5, 0.42, 0.28][i] })),
      ] },
      { id: 'low-current', instrument: 'bass', on: true, level: 0.62, events: [
        { step: 0, semitones: -17, duration: 30, attack: 3.2, release: 5.5, pan: -0.08 },
        { step: 16, semitones: -5, duration: 18, attack: 2.8, release: 4.8, pan: 0.08, level: 0.62 },
      ] },
      { id: 'footfall-figure', instrument: 'keys', on: true, level: 0.48, events: [
        { step: 4, semitones: 38, duration: 5, attack: 0.28, release: 1.4, pan: -0.32, level: 0.52 },
        { step: 12, semitones: 33, duration: 5, attack: 0.28, release: 1.4, pan: 0.25, level: 0.46 },
        { step: 20, semitones: 30, duration: 5, attack: 0.28, release: 1.4, pan: -0.18, level: 0.44 },
        { step: 28, semitones: 26, duration: 5, attack: 0.28, release: 1.4, pan: 0.34, level: 0.48 },
      ] },
      { id: 'wayfinding-lights', instrument: 'bell', on: true, level: 0.35, events: [
        { step: 16, semitones: 50, duration: 8, pan: 0.42, level: 0.42 },
      ] },
    ] },
    { id: 'crossings', bars: 4, parts: [
      { id: 'warm-hall', instrument: 'pad', on: true, level: 0.68, events: [
        ...[12, 19, 23, 26, 33].map((semitones, i) => ({ step: 0, semitones, duration: 34, attack: 3.8 + i * 0.25, release: 6.5, pan: -0.48 + i * 0.23, level: [0.78, 0.62, 0.5, 0.42, 0.27][i] })),
      ] },
      { id: 'low-current', instrument: 'bass', on: true, level: 0.58, events: [
        { step: 0, semitones: -12, duration: 30, attack: 3.4, release: 5.5, pan: -0.08 },
        { step: 16, semitones: 0, duration: 18, attack: 2.8, release: 4.8, pan: 0.08, level: 0.58 },
      ] },
      { id: 'footfall-figure', instrument: 'keys', on: true, level: 0.44, events: [
        { step: 2, semitones: 40, duration: 5, attack: 0.28, release: 1.4, pan: 0.3, level: 0.48 },
        { step: 10, semitones: 33, duration: 5, attack: 0.28, release: 1.4, pan: -0.26, level: 0.44 },
        { step: 20, semitones: 31, duration: 5, attack: 0.28, release: 1.4, pan: 0.18, level: 0.46 },
        { step: 28, semitones: 26, duration: 5, attack: 0.28, release: 1.4, pan: -0.3, level: 0.42 },
      ] },
      { id: 'wayfinding-lights', instrument: 'bell', on: true, level: 0.34, events: [
        { step: 8, semitones: 47, duration: 8, pan: -0.4, level: 0.38 },
        { step: 24, semitones: 52, duration: 8, pan: 0.36, level: 0.32 },
      ] },
      { id: 'ventilation-air', instrument: 'air', on: true, level: 0.2, events: [
        { step: 0, frequency: 760, duration: 26, attack: 5, release: 5, pan: -0.18 },
      ] },
    ] },
    { id: 'stillpoint', bars: 4, parts: [
      { id: 'warm-hall', instrument: 'pad', on: true, level: 0.7, events: [
        ...[4, 11, 14, 19, 26].map((semitones, i) => ({ step: 0, semitones, duration: 34, attack: 4 + i * 0.25, release: 6.8, pan: -0.48 + i * 0.23, level: [0.78, 0.6, 0.5, 0.4, 0.27][i] })),
      ] },
      { id: 'low-current', instrument: 'bass', on: true, level: 0.58, events: [
        { step: 0, semitones: -19, duration: 30, attack: 3.8, release: 5.8, pan: -0.08 },
        { step: 16, semitones: -7, duration: 18, attack: 3, release: 5, pan: 0.08, level: 0.58 },
      ] },
      { id: 'footfall-figure', instrument: 'keys', on: true, level: 0.4, events: [
        { step: 4, semitones: 35, duration: 5, attack: 0.32, release: 1.5, pan: -0.32, level: 0.4 },
        { step: 14, semitones: 31, duration: 5, attack: 0.32, release: 1.5, pan: 0.26, level: 0.42 },
        { step: 22, semitones: 26, duration: 5, attack: 0.32, release: 1.5, pan: -0.2, level: 0.38 },
      ] },
      { id: 'wayfinding-lights', instrument: 'bell', on: true, level: 0.3, events: [
        { step: 20, semitones: 50, duration: 9, pan: -0.36, level: 0.34 },
      ] },
    ] },
    { id: 'departures', bars: 4, parts: [
      { id: 'warm-hall', instrument: 'pad', on: true, level: 0.7, events: [
        ...[2, 9, 14, 19, 26].map((semitones, i) => ({ step: 0, semitones, duration: 36, attack: 4 + i * 0.25, release: 8, pan: -0.48 + i * 0.23, level: [0.76, 0.62, 0.52, 0.42, 0.28][i] })),
      ] },
      { id: 'low-current', instrument: 'bass', on: true, level: 0.56, events: [
        { step: 0, semitones: -15, duration: 32, attack: 4, release: 7, pan: -0.08 },
        { step: 16, semitones: -5, duration: 24, attack: 3.2, release: 8, pan: 0.08, level: 0.56 },
      ] },
      { id: 'footfall-figure', instrument: 'keys', on: true, level: 0.38, events: [
        { step: 6, semitones: 38, duration: 6, attack: 0.34, release: 1.7, pan: 0.3, level: 0.42 },
        { step: 16, semitones: 33, duration: 6, attack: 0.34, release: 1.7, pan: -0.28, level: 0.38 },
        { step: 26, semitones: 30, duration: 6, attack: 0.34, release: 1.7, pan: 0.24, level: 0.36 },
      ] },
      { id: 'wayfinding-lights', instrument: 'bell', on: true, level: 0.3, events: [
        { step: 10, semitones: 45, duration: 9, pan: 0.38, level: 0.32 },
        { step: 30, semitones: 50, duration: 10, pan: -0.36, level: 0.3 },
      ] },
      { id: 'ventilation-air', instrument: 'air', on: true, level: 0.18, events: [
        { step: 8, frequency: 680, duration: 22, attack: 5, release: 6, pan: 0.16 },
      ] },
    ] },
  ],
};

export class StationConcourseScore {
  constructor(ctx, out, arrangement = STATION_CONCOURSE_ARRANGEMENT) {
    this.ctx = ctx;
    this.arrangement = arrangement;
    this.bus = gain(ctx, 0);
    this.bus.connect(out);
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = impulse(ctx, 5.5, 0.76);
    this.reverbReturn = gain(ctx, 0.14);
    this.reverb.connect(this.reverbReturn).connect(this.bus);
    this.noise = noiseBuffer(ctx, 'pink', 6);
    this.activeSources = new Set();
    this.active = false;
    this.timer = null;
    this.position = 0;
    this.nextTime = 0;
  }

  setArrangement(arrangement) {
    if (!arrangement || !Array.isArray(arrangement.sections)) throw new TypeError('Arrangement needs a sections array.');
    this.arrangement = arrangement;
    this.position = 0;
    if (this.active) this.nextTime = this.ctx.currentTime + 0.05;
  }

  setActive(on) {
    on = !!on;
    if (on === this.active) return;
    this.active = on;
    const now = this.ctx.currentTime;
    this.bus.gain.cancelScheduledValues(now);
    if (on) {
      this.position = 0;
      this.nextTime = now + 0.05;
      this.bus.gain.setTargetAtTime(0.66, now, 0.95);
      this.timer = setInterval(() => this.schedule(), SCHEDULER_MS);
      this.schedule();
    } else {
      if (this.timer !== null) clearInterval(this.timer);
      this.timer = null;
      this.bus.gain.setTargetAtTime(0, now, 0.9);
    }
  }

  schedule() {
    if (!this.active) return;
    const sections = this.arrangement.sections;
    const stepsPerBar = this.arrangement.stepsPerBar || STEPS_PER_BAR;
    const totalSteps = sections.reduce((sum, section) => sum + Math.max(1, section.bars || 1) * stepsPerBar, 0);
    if (!totalSteps) return;
    const bpm = clamp(Number(this.arrangement.bpm) || 82, 30, 180);
    const stepSeconds = 30 / bpm;
    if (this.nextTime < this.ctx.currentTime - stepSeconds) {
      const missed = Math.ceil((this.ctx.currentTime - this.nextTime) / stepSeconds);
      this.position = (this.position + missed) % totalSteps;
      this.nextTime += missed * stepSeconds;
    }
    const horizon = this.ctx.currentTime + LOOKAHEAD_SECONDS;
    while (this.nextTime < horizon) {
      let localStep = this.position % totalSteps;
      let section = null;
      for (const candidate of sections) {
        const sectionSteps = Math.max(1, candidate.bars || 1) * stepsPerBar;
        if (localStep < sectionSteps) { section = candidate; break; }
        localStep -= sectionSteps;
      }
      if (section) {
        for (const part of section.parts || []) {
          if (part.on === false) continue;
          for (const event of part.events || []) {
            if (event.step === localStep) this.playEvent(part, event, this.nextTime, stepSeconds);
          }
        }
      }
      this.nextTime += stepSeconds;
      this.position = (this.position + 1) % totalSteps;
    }
  }

  routeVoice(when, pan) {
    const panner = this.ctx.createStereoPanner();
    panner.pan.setValueAtTime(clamp(Number(pan) || 0, -1, 1), when);
    panner.connect(this.bus);
    panner.connect(this.reverb);
    return panner;
  }

  trackSources(sources, nodes, stopAt) {
    const record = { sources, nodes: [...sources, ...nodes] };
    this.activeSources.add(record);
    let remaining = sources.length;
    for (const source of sources) {
      source.onended = () => {
        remaining -= 1;
        if (remaining <= 0) {
          this.activeSources.delete(record);
          for (const node of record.nodes) { try { node.disconnect(); } catch {} }
        }
      };
      source.start(source._when);
      source.stop(stopAt);
    }
  }

  playEvent(part, event, when, stepSeconds) {
    const level = clamp(Number(part.level ?? 0.5) * Number(event.level ?? 1), 0, 1);
    if (!level) return;
    const duration = Math.max(stepSeconds, Number(event.duration || 1) * stepSeconds);
    const pan = Number(event.pan) || 0;
    const attack = Math.max(0.01, Number(event.attack) || 2.5);
    const release = Math.max(0.1, Number(event.release) || 5.5);
    const frequency = Number(event.frequency) || hz(Number(event.semitones) || 0);
    if (part.instrument === 'bell') this.playBell(frequency, when, level, pan, release);
    else if (part.instrument === 'air') this.playAir(frequency, when, duration, level, pan, attack, release);
    else this.playTonal(part.instrument, frequency, when, duration, level, pan, attack, release);
  }

  playTonal(instrument, frequency, when, duration, level, pan, attack, release) {
    const isPad = instrument === 'pad';
    const isBass = instrument === 'bass';
    const count = isPad ? 3 : 2;
    const peaks = isPad ? [0.04, 0.03, 0.022] : isBass ? [0.045, 0.018] : instrument === 'keys' ? [0.034, 0.012] : [0.03, 0.022];
    const offsets = isPad ? [-5, 1, 6] : [-3, 4];
    const cutoff = isBass ? 300 : isPad ? 1850 : instrument === 'keys' ? 3200 : 4300;
    const route = this.routeVoice(when, pan);
    const sources = [];
    const nodes = [route];
    const gate = when + duration;
    for (let i = 0; i < count; i++) {
      const oscillator = this.ctx.createOscillator();
      const toneFilter = filter(this.ctx, 'lowpass', cutoff, 0.65);
      const amp = gain(this.ctx, 0);
      oscillator.type = isBass ? (i === 0 ? 'sine' : 'triangle') : isPad ? (i === 1 ? 'sine' : 'triangle') : i === 0 ? 'triangle' : 'sine';
      oscillator.frequency.setValueAtTime(frequency, when);
      oscillator.detune.setValueAtTime(offsets[i], when);
      oscillator.connect(toneFilter).connect(amp).connect(route);
      const peak = peaks[i] * level;
      amp.gain.setValueAtTime(0.0001, when);
      amp.gain.linearRampToValueAtTime(peak, when + Math.min(attack, duration * 0.8));
      amp.gain.setValueAtTime(peak, gate);
      amp.gain.setTargetAtTime(0.0001, gate, release / 4);
      sources.push(oscillator);
      nodes.push(toneFilter, amp);
      oscillator._when = when;
    }
    this.trackSources(sources, nodes, gate + release * 4.5);
  }

  playBell(frequency, when, level, pan, release) {
    const route = this.routeVoice(when, pan);
    const sources = [];
    const nodes = [route];
    for (const [ratio, partial] of [[1, 1], [2.01, 0.42], [2.98, 0.2], [4.13, 0.08]]) {
      const oscillator = this.ctx.createOscillator();
      const toneFilter = filter(this.ctx, 'lowpass', 5000, 0.6);
      const amp = gain(this.ctx, 0);
      oscillator.type = 'sine';
      oscillator.frequency.setValueAtTime(frequency * ratio, when);
      oscillator.connect(toneFilter).connect(amp).connect(route);
      amp.gain.setValueAtTime(0.0001, when);
      amp.gain.linearRampToValueAtTime(level * 0.045 * partial, when + 0.02);
      amp.gain.setTargetAtTime(0.0001, when + 0.03, Math.max(0.12, release / 4));
      sources.push(oscillator);
      nodes.push(toneFilter, amp);
      oscillator._when = when;
    }
    this.trackSources(sources, nodes, when + Math.max(4, release * 4));
  }

  playAir(frequency, when, duration, level, pan, attack, release) {
    const source = this.ctx.createBufferSource();
    const band = filter(this.ctx, 'bandpass', frequency, 0.45);
    const amp = gain(this.ctx, 0);
    const route = this.routeVoice(when, pan);
    source.buffer = this.noise;
    source.loop = true;
    source.connect(band).connect(amp).connect(route);
    band.frequency.setValueAtTime(Math.max(180, frequency * 0.55), when);
    band.frequency.linearRampToValueAtTime(Math.min(5000, frequency * 1.8), when + duration * 0.65);
    band.frequency.linearRampToValueAtTime(frequency, when + duration);
    amp.gain.setValueAtTime(0.0001, when);
    amp.gain.linearRampToValueAtTime(level * 0.012, when + Math.min(attack, duration * 0.65));
    amp.gain.setTargetAtTime(0.0001, when + duration, release / 4);
    source._when = when;
    this.trackSources([source], [band, amp, route], when + duration + release * 4);
  }

  dispose() {
    this.setActive(false);
    const now = this.ctx.currentTime;
    for (const record of this.activeSources) {
      for (const source of record.sources) { try { source.stop(now); } catch {} }
      for (const node of record.nodes) { try { node.disconnect(); } catch {} }
    }
    this.activeSources.clear();
    try { this.bus.disconnect(); this.reverb.disconnect(); this.reverbReturn.disconnect(); } catch {}
  }
}
