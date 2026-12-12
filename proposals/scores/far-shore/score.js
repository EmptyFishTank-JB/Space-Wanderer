import { noiseBuffer, filter, gain, impulse } from '../../../src/audio/synth.js';

const ROOT_HZ = 73.41619198; // D2
const STEPS_PER_BAR = 8; // eighth-note grid in 4/4
const LOOKAHEAD_SECONDS = 0.5;
const SCHEDULER_MS = 100;
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const hz = (semitones) => ROOT_HZ * 2 ** (semitones / 12);

// Each part carries its own switch and level. Events are relative to the start
// of their section; parts can be reordered, removed or changed at runtime.
export const FAR_SHORE_ARRANGEMENT = {
  bpm: 60,
  stepsPerBar: STEPS_PER_BAR,
  sections: [
    { id: 'arrival', bars: 4, parts: [
      { id: 'low-foundation', instrument: 'drone', on: true, level: 0.8, events: [
        { step: 0, semitones: -12, duration: 40, attack: 7, release: 12, pan: -0.12 },
        { step: 0, semitones: -5, duration: 40, attack: 9, release: 12, pan: 0.12, level: 0.52 },
      ] },
      { id: 'open-choir', instrument: 'choir', on: true, level: 0.74, events: [
        ...[0, 7, 12, 15, 19].map((semitones, i) => ({ step: 0, semitones, duration: 32, attack: 7 + i * 0.5, release: 10, pan: -0.5 + i * 0.24, level: [0.92, 0.66, 0.62, 0.48, 0.33][i] })),
      ] },
      { id: 'bowed-halo', instrument: 'strings', on: true, level: 0.46, events: [
        ...[0, 7, 12, 19].map((semitones, i) => ({ step: 2, semitones: semitones + 12, duration: 28, attack: 5, release: 9, pan: 0.48 - i * 0.28, level: 0.48 })),
      ] },
    ] },
    { id: 'the-veil', bars: 4, parts: [
      { id: 'low-foundation', instrument: 'drone', on: true, level: 0.78, events: [
        { step: 0, semitones: -16, duration: 40, attack: 8, release: 12, pan: -0.1 },
        { step: 0, semitones: -4, duration: 40, attack: 9, release: 12, pan: 0.1, level: 0.46 },
      ] },
      { id: 'open-choir', instrument: 'choir', on: true, level: 0.72, events: [
        ...[-4, 8, 11, 15, 20].map((semitones, i) => ({ step: 0, semitones, duration: 32, attack: 7 + i * 0.5, release: 10, pan: -0.5 + i * 0.24, level: [0.88, 0.65, 0.6, 0.48, 0.34][i] })),
      ] },
      { id: 'falling-stars', instrument: 'bell', on: true, level: 0.54, events: [
        { step: 20, semitones: 50, duration: 12, pan: -0.48, level: 0.58 },
        { step: 28, semitones: 48, duration: 12, pan: 0.42, level: 0.52 },
      ] },
    ] },
    { id: 'descent', bars: 4, parts: [
      { id: 'low-foundation', instrument: 'drone', on: true, level: 0.82, events: [
        { step: 0, semitones: -19, duration: 40, attack: 8, release: 12, pan: -0.12 },
        { step: 0, semitones: -7, duration: 40, attack: 9, release: 12, pan: 0.12, level: 0.42 },
      ] },
      { id: 'open-choir', instrument: 'choir', on: true, level: 0.76, events: [
        ...[-7, 0, 3, 7, 14].map((semitones, i) => ({ step: 0, semitones: semitones + 12, duration: 34, attack: 7 + i * 0.48, release: 11, pan: -0.52 + i * 0.25, level: [0.9, 0.66, 0.58, 0.5, 0.35][i] })),
      ] },
      { id: 'bowed-halo', instrument: 'strings', on: true, level: 0.52, events: [
        ...[-7, 0, 7, 14].map((semitones, i) => ({ step: 8, semitones: semitones + 12, duration: 28, attack: 5.5, release: 10, pan: 0.5 - i * 0.3, level: 0.5 })),
      ] },
      { id: 'nebula-breath', instrument: 'breath', on: true, level: 0.26, events: [
        { step: 4, frequency: 720, duration: 20, attack: 6, release: 7, pan: -0.2 },
      ] },
    ] },
    { id: 'the-ache', bars: 4, parts: [
      { id: 'low-foundation', instrument: 'drone', on: true, level: 0.7, events: [
        { step: 0, semitones: -17, duration: 40, attack: 8, release: 12, pan: -0.1 },
        { step: 0, semitones: -5, duration: 40, attack: 9, release: 12, pan: 0.1, level: 0.45 },
      ] },
      { id: 'open-choir', instrument: 'choir', on: true, level: 0.78, events: [
        ...[-5, 2, 7, 9, 14].map((semitones, i) => ({ step: 0, semitones: semitones + 12, duration: 34, attack: 7 + i * 0.45, release: 11, pan: -0.52 + i * 0.25, level: [0.88, 0.62, 0.56, 0.52, 0.34][i] })),
      ] },
      { id: 'falling-stars', instrument: 'bell', on: true, level: 0.5, events: [
        { step: 4, semitones: 50, duration: 12, pan: 0.42, level: 0.58 },
        { step: 12, semitones: 45, duration: 12, pan: -0.4, level: 0.5 },
        { step: 24, semitones: 43, duration: 12, pan: 0.38, level: 0.5 },
      ] },
      { id: 'nebula-breath', instrument: 'breath', on: true, level: 0.3, events: [
        { step: 0, frequency: 920, duration: 22, attack: 7, release: 7, pan: 0.2 },
      ] },
    ] },
    { id: 'the-return', bars: 4, parts: [
      { id: 'low-foundation', instrument: 'drone', on: true, level: 0.82, events: [
        { step: 0, semitones: -12, duration: 40, attack: 8, release: 12, pan: -0.12 },
        { step: 0, semitones: -5, duration: 40, attack: 10, release: 12, pan: 0.12, level: 0.5 },
      ] },
      { id: 'open-choir', instrument: 'choir', on: true, level: 0.8, events: [
        ...[0, 7, 12, 15, 19].map((semitones, i) => ({ step: 0, semitones, duration: 34, attack: 6.5 + i * 0.5, release: 12, pan: -0.5 + i * 0.24, level: [0.92, 0.7, 0.65, 0.5, 0.36][i] })),
      ] },
      { id: 'falling-stars', instrument: 'bell', on: true, level: 0.42, events: [
        { step: 12, semitones: 43, duration: 14, pan: -0.44, level: 0.42 },
        { step: 28, semitones: 38, duration: 14, pan: 0.4, level: 0.38 },
      ] },
    ] },
    { id: 'the-open-sea', bars: 4, parts: [
      { id: 'low-foundation', instrument: 'drone', on: true, level: 0.72, events: [
        { step: 0, semitones: -12, duration: 44, attack: 9, release: 15, pan: -0.1 },
        { step: 0, semitones: -5, duration: 44, attack: 10, release: 15, pan: 0.1, level: 0.42 },
      ] },
      { id: 'open-choir', instrument: 'choir', on: true, level: 0.76, events: [
        ...[0, 7, 12, 19, 26].map((semitones, i) => ({ step: 0, semitones, duration: 38, attack: 8 + i * 0.4, release: 16, pan: -0.5 + i * 0.24, level: [0.86, 0.68, 0.58, 0.43, 0.27][i] })),
      ] },
      { id: 'bowed-halo', instrument: 'strings', on: true, level: 0.35, events: [
        ...[7, 12, 19].map((semitones, i) => ({ step: 8, semitones: semitones + 12, duration: 28, attack: 7, release: 13, pan: 0.48 - i * 0.42, level: 0.38 })),
      ] },
      { id: 'nebula-breath', instrument: 'breath', on: true, level: 0.22, events: [
        { step: 0, frequency: 640, duration: 24, attack: 8, release: 9, pan: -0.25 },
      ] },
    ] },
    { id: 'surrender', bars: 4, parts: [
      { id: 'low-foundation', instrument: 'drone', on: true, level: 0.74, events: [
        { step: 0, semitones: -14, duration: 44, attack: 10, release: 16, pan: -0.1 },
        { step: 0, semitones: -7, duration: 44, attack: 11, release: 16, pan: 0.1, level: 0.42 },
      ] },
      { id: 'open-choir', instrument: 'choir', on: true, level: 0.7, events: [
        ...[-2, 5, 10, 12, 17].map((semitones, i) => ({ step: 0, semitones, duration: 36, attack: 8 + i * 0.4, release: 16, pan: -0.48 + i * 0.23, level: [0.8, 0.62, 0.52, 0.42, 0.28][i] })),
      ] },
      { id: 'falling-stars', instrument: 'bell', on: true, level: 0.38, events: [
        { step: 16, semitones: 38, duration: 16, pan: 0.42, level: 0.34 },
        { step: 32, semitones: 36, duration: 18, pan: -0.4, level: 0.3 },
      ] },
    ] },
    { id: 'far-shore', bars: 4, parts: [
      { id: 'low-foundation', instrument: 'drone', on: true, level: 0.64, events: [
        { step: 0, semitones: -12, duration: 48, attack: 11, release: 18, pan: -0.08 },
        { step: 0, semitones: -5, duration: 48, attack: 12, release: 18, pan: 0.08, level: 0.38 },
      ] },
      { id: 'open-choir', instrument: 'choir', on: true, level: 0.7, events: [
        ...[0, 7, 12, 19, 26].map((semitones, i) => ({ step: 0, semitones, duration: 44, attack: 9 + i * 0.45, release: 19, pan: -0.48 + i * 0.23, level: [0.78, 0.6, 0.5, 0.4, 0.24][i] })),
      ] },
      { id: 'falling-stars', instrument: 'bell', on: true, level: 0.26, events: [
        { step: 16, semitones: 38, duration: 20, pan: -0.3, level: 0.22 },
      ] },
    ] },
  ],
};

export class FarShoreScore {
  constructor(ctx, out, arrangement = FAR_SHORE_ARRANGEMENT) {
    this.ctx = ctx;
    this.out = out;
    this.arrangement = arrangement;
    this.bus = gain(ctx, 0);
    this.bus.connect(out);

    this.reverb = ctx.createConvolver();
    this.reverb.buffer = impulse(ctx, 8.5, 0.8);
    this.reverbReturn = gain(ctx, 0.18);
    this.reverb.connect(this.reverbReturn).connect(this.bus);
    this.noise = noiseBuffer(ctx, 'pink', 4);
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
      this.bus.gain.setTargetAtTime(0.72, now, 0.85);
      this.timer = setInterval(() => this.schedule(), SCHEDULER_MS);
      this.schedule();
    } else {
      if (this.timer !== null) clearInterval(this.timer);
      this.timer = null;
      this.bus.gain.setTargetAtTime(0, now, 0.72);
    }
  }

  schedule() {
    if (!this.active) return;
    const sections = this.arrangement.sections;
    const stepsPerBar = this.arrangement.stepsPerBar || STEPS_PER_BAR;
    const totalSteps = sections.reduce((sum, section) => sum + Math.max(1, section.bars || 1) * stepsPerBar, 0);
    if (!totalSteps) return;
    const bpm = clamp(Number(this.arrangement.bpm) || 60, 30, 180);
    const stepSeconds = 30 / bpm;
    if (this.nextTime < this.ctx.currentTime - stepSeconds) {
      const missed = Math.ceil((this.ctx.currentTime - this.nextTime) / stepSeconds);
      this.position = (this.position + missed) % totalSteps;
      this.nextTime += missed * stepSeconds;
    }
    const horizon = this.ctx.currentTime + LOOKAHEAD_SECONDS;
    while (this.nextTime < horizon) {
      let position = this.position % totalSteps;
      let section = null;
      for (const candidate of sections) {
        const sectionSteps = Math.max(1, candidate.bars || 1) * stepsPerBar;
        if (position < sectionSteps) { section = candidate; break; }
        position -= sectionSteps;
      }
      if (section) {
        for (const part of section.parts || []) {
          if (part.on === false) continue;
          for (const event of part.events || []) {
            if (event.step !== position) continue;
            this.playEvent(part, event, this.nextTime, stepSeconds);
          }
        }
      }
      this.nextTime += stepSeconds;
      this.position = (this.position + 1) % totalSteps;
    }
  }

  playEvent(part, event, when, stepSeconds) {
    const level = clamp(Number(part.level ?? 0.5) * Number(event.level ?? 1), 0, 1);
    if (!level) return;
    const frequency = Number(event.frequency) || hz(Number(event.semitones) || 0);
    const duration = Math.max(stepSeconds, Number(event.duration || 1) * stepSeconds);
    const pan = clamp(Number(event.pan) || 0, -1, 1);
    const attack = Math.max(0.01, Number(event.attack) || (part.instrument === 'drone' ? 7 : 4.5));
    const release = Math.max(0.1, Number(event.release) || 8);
    if (part.instrument === 'breath') this.playBreath(frequency, when, duration, level, pan, attack, release);
    else if (part.instrument === 'bell') this.playBell(frequency, when, level, pan, release);
    else this.playSustain(part.instrument, frequency, when, duration, level, pan, attack, release);
  }

  routeVoice(when, pan) {
    const panner = this.ctx.createStereoPanner();
    panner.pan.setValueAtTime(pan, when);
    panner.connect(this.bus);
    panner.connect(this.reverb);
    return panner;
  }

  trackSources(sources, stopAt, nodes = []) {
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

  playSustain(instrument, frequency, when, duration, level, pan, attack, release) {
    const choir = instrument === 'choir';
    const drone = instrument === 'drone';
    const oscCount = choir ? 3 : drone ? 2 : 2;
    const route = this.routeVoice(when, pan);
    const sources = [];
    const nodes = [route];
    const peaks = choir ? [0.043, 0.036, 0.026] : drone ? [0.05, 0.018] : [0.032, 0.021];
    const offsets = choir ? [-6, 1, 7] : drone ? [-2, 3] : [-4, 4];
    const forms = [680, 1250, 2350];
    for (let i = 0; i < oscCount; i++) {
      const oscillator = this.ctx.createOscillator();
      const toneFilter = choir ? filter(this.ctx, 'bandpass', forms[i], 1.4) : filter(this.ctx, 'lowpass', drone ? 320 : 4200, 0.7);
      const amp = gain(this.ctx, 0);
      nodes.push(toneFilter, amp);
      oscillator.type = drone ? (i ? 'triangle' : 'sine') : choir ? (i === 1 ? 'sawtooth' : 'triangle') : (i ? 'sawtooth' : 'triangle');
      oscillator.frequency.setValueAtTime(frequency, when);
      oscillator.detune.setValueAtTime(offsets[i], when);
      oscillator.connect(toneFilter).connect(amp).connect(route);
      sources.push(oscillator);
      const partial = peaks[i] * level;
      amp.gain.setValueAtTime(0.0001, when);
      amp.gain.linearRampToValueAtTime(partial, when + Math.min(attack, duration * 0.84));
      const gate = when + duration;
      amp.gain.setValueAtTime(partial, gate);
      amp.gain.setTargetAtTime(0.0001, gate, release / 4);
    }
    const gate = when + duration;
    sources.forEach((source) => { source._when = when; });
    this.trackSources(sources, gate + release * 4.5, nodes);
  }

  playBell(frequency, when, level, pan, release) {
    const route = this.routeVoice(when, pan);
    const sources = [];
    const nodes = [route];
    const partials = [[1, 1], [2.01, 0.44], [2.98, 0.23], [4.17, 0.11]];
    for (const [ratio, amplitude] of partials) {
      const oscillator = this.ctx.createOscillator();
      const lowpass = filter(this.ctx, 'lowpass', 5200, 0.55);
      const amp = gain(this.ctx, 0);
      nodes.push(lowpass, amp);
      oscillator.type = 'sine';
      oscillator.frequency.setValueAtTime(frequency * ratio, when);
      oscillator.connect(lowpass).connect(amp).connect(route);
      sources.push(oscillator);
      oscillator._when = when;
      amp.gain.setValueAtTime(0.0001, when);
      amp.gain.linearRampToValueAtTime(level * 0.055 * amplitude, when + 0.018);
      amp.gain.setTargetAtTime(0.0001, when + 0.03, Math.max(0.1, release / (5 - amplitude)));
    }
    this.trackSources(sources, when + Math.max(4, release * 4), nodes);
  }

  playBreath(frequency, when, duration, level, pan, attack, release) {
    const source = this.ctx.createBufferSource();
    const band = filter(this.ctx, 'bandpass', frequency, 0.5);
    const amp = gain(this.ctx, 0);
    const route = this.routeVoice(when, pan);
    source.buffer = this.noise;
    source.connect(band).connect(amp).connect(route);
    band.frequency.setValueAtTime(Math.max(180, frequency * 0.5), when);
    band.frequency.linearRampToValueAtTime(Math.min(6500, frequency * 2.3), when + duration * 0.7);
    band.frequency.linearRampToValueAtTime(frequency, when + duration);
    amp.gain.setValueAtTime(0.0001, when);
    amp.gain.linearRampToValueAtTime(level * 0.018, when + Math.min(attack, duration * 0.65));
    amp.gain.setTargetAtTime(0.0001, when + duration, release / 4);
    source._when = when;
    this.trackSources([source], when + duration + release * 4, [band, amp, route]);
  }

  dispose() {
    this.setActive(false);
    const now = this.ctx.currentTime;
    for (const record of this.activeSources) {
      for (const source of record.sources) {
        try { source.stop(now); } catch {}
      }
    }
    this.activeSources.clear();
    try { this.bus.disconnect(); this.reverb.disconnect(); this.reverbReturn.disconnect(); } catch {}
  }
}
