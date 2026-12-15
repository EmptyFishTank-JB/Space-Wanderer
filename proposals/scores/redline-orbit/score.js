import { noiseBuffer, filter, gain, impulse } from '../../../src/audio/synth.js';

const ROOT_HZ = 55; // A1
const STEPS_PER_BAR = 8;
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
const hz = (n) => ROOT_HZ * 2 ** (n / 12);

const repeat = (pattern, bars, tweak = () => ({})) => Array.from({ length: bars }, (_, bar) =>
  pattern.map((event) => ({ ...event, step: event.step + bar * STEPS_PER_BAR, ...tweak(bar, event) })),
).flat();
const kickBar = [{ step: 0 }, { step: 4 }, { step: 8 }, { step: 12 }, { step: 16 }, { step: 20 }, { step: 24 }, { step: 28 }];
const snareBar = [{ step: 4 }, { step: 12 }, { step: 20 }, { step: 28 }];
const hatBar = Array.from({ length: 16 }, (_, i) => ({ step: i * 2, level: i % 4 === 2 ? 0.52 : 0.3, duration: 0.22 }));
const arpA = [0, 7, 12, 19, 12, 7, 14, 19].map((semitones, i) => ({ step: i, semitones, duration: 0.42, level: i % 2 ? 0.7 : 0.88 }));
const arpB = [0, 7, 12, 19, 14, 7, 12, 21].map((semitones, i) => ({ step: i, semitones, duration: 0.42, level: i % 2 ? 0.66 : 0.84 }));
const leadA = [{ step: 6, semitones: 31 }, { step: 14, semitones: 28 }, { step: 22, semitones: 26 }, { step: 30, semitones: 21 }]
  .map((event) => ({ ...event, duration: 1.1, attack: 0.025, release: 0.5 }));
const leadB = [{ step: 2, semitones: 33 }, { step: 10, semitones: 31 }, { step: 18, semitones: 28 }, { step: 26, semitones: 24 }]
  .map((event) => ({ ...event, duration: 0.9, attack: 0.02, release: 0.42 }));

const part = (id, instrument, level, events, extra = {}) => ({ id, instrument, on: true, level, events, ...extra });
const section = (id, bars, parts) => ({ id, bars, parts });

// All note timing and mix controls live here; the player only interprets events.
export const REDLINE_ORBIT_ARRANGEMENT = {
  bpm: 154,
  stepsPerBar: STEPS_PER_BAR,
  sections: [
    section('launch', 4, [
      part('kick-drive', 'kick', 0.72, repeat(kickBar, 4, (bar, event) => bar === 3 && event.step % 8 === 4 ? { level: 0.72 } : {})),
      part('snare-drive', 'snare', 0.56, repeat(snareBar, 4)),
      part('hi-hat-engine', 'hat', 0.29, repeat(hatBar, 4)),
      part('sub-thrust', 'sub', 0.72, repeat([{ step: 0, semitones: 0, duration: 3.4 }, { step: 8, semitones: 0, duration: 3.4 }, { step: 16, semitones: -3, duration: 3.4 }, { step: 24, semitones: -5, duration: 3.4 }], 4)),
      part('velocity-arp', 'arp', 0.62, repeat(arpA, 4)),
      part('race-call', 'lead', 0.35, repeat(leadA, 4)),
    ]),
    section('planetary-circuit', 4, [
      part('kick-drive', 'kick', 0.78, repeat(kickBar, 4)),
      part('snare-drive', 'snare', 0.62, repeat(snareBar, 4, (bar) => bar === 3 ? { level: 1.2 } : {})),
      part('hi-hat-engine', 'hat', 0.34, repeat(hatBar, 4)),
      part('sub-thrust', 'sub', 0.76, repeat([{ step: 0, semitones: -3, duration: 3.5 }, { step: 8, semitones: -3, duration: 3.5 }, { step: 16, semitones: -5, duration: 3.5 }, { step: 24, semitones: -8, duration: 3.5 }], 4)),
      part('velocity-arp', 'arp', 0.68, repeat(arpB, 4)),
      part('race-call', 'lead', 0.42, repeat(leadB, 4)),
      part('boost-riser', 'sweep', 0.2, [{ step: 24, duration: 2.2, frequency: 360 }]),
    ]),
    section('orbital-slipstream', 4, [
      part('kick-drive', 'kick', 0.7, repeat(kickBar, 4, (bar, event) => bar % 2 === 1 && event.step % 8 === 4 ? { level: 0.65 } : {})),
      part('snare-drive', 'snare', 0.58, repeat(snareBar, 4)),
      part('hi-hat-engine', 'hat', 0.31, repeat(hatBar, 4)),
      part('sub-thrust', 'sub', 0.72, repeat([{ step: 0, semitones: -8, duration: 3.5 }, { step: 8, semitones: -8, duration: 3.5 }, { step: 16, semitones: -5, duration: 3.5 }, { step: 24, semitones: -3, duration: 3.5 }], 4)),
      part('velocity-arp', 'arp', 0.58, repeat(arpA, 4)),
      part('race-call', 'lead', 0.3, repeat(leadA, 4), { intensityLinked: true }),
      part('starfield-air', 'sweep', 0.11, [{ step: 0, duration: 18, frequency: 920, slow: true }]),
    ]),
    section('final-lap', 4, [
      part('kick-drive', 'kick', 0.82, repeat(kickBar, 4)),
      part('snare-drive', 'snare', 0.68, repeat(snareBar, 4)),
      part('hi-hat-engine', 'hat', 0.38, repeat(hatBar, 4)),
      part('sub-thrust', 'sub', 0.78, repeat([{ step: 0, semitones: 0, duration: 3.6 }, { step: 8, semitones: -3, duration: 3.6 }, { step: 16, semitones: -5, duration: 3.6 }, { step: 24, semitones: -3, duration: 3.6 }], 4)),
      part('velocity-arp', 'arp', 0.72, repeat(arpB, 4)),
      part('race-call', 'lead', 0.48, repeat(leadB, 4)),
      part('finish-flare', 'sweep', 0.2, [{ step: 28, duration: 2.0, frequency: 480 }]),
    ]),
  ],
};

const LOOKAHEAD_SECONDS = 0.5;
const SCHEDULER_MS = 100;

export class RedlineOrbitScore {
  constructor(ctx, out, arrangement = REDLINE_ORBIT_ARRANGEMENT) {
    this.ctx = ctx;
    this.arrangement = arrangement;
    this.bus = gain(ctx, 0);
    this.bus.connect(out);
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = impulse(ctx, 2.2, 0.84);
    this.wet = gain(ctx, 0.12);
    this.reverb.connect(this.wet).connect(this.bus);
    this.noise = noiseBuffer(ctx, 'pink', 3);
    this.activeSources = new Set();
    this.active = false;
    this.timer = null;
    this.position = 0;
    this.nextTime = 0;
    this.intensity = 0.78;
    this.targetIntensity = 0.78;
  }

  setArrangement(arrangement) {
    if (!arrangement || !Array.isArray(arrangement.sections)) throw new TypeError('Arrangement needs a sections array.');
    this.arrangement = arrangement;
    this.position = 0;
    if (this.active) this.nextTime = this.ctx.currentTime + 0.05;
  }

  setIntensity(value) {
    this.targetIntensity = clamp(Number(value) || 0, 0, 1);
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
      this.bus.gain.setTargetAtTime(0.54, now, 0.72);
      this.timer = setInterval(() => this.schedule(), SCHEDULER_MS);
      this.schedule();
    } else {
      if (this.timer !== null) clearInterval(this.timer);
      this.timer = null;
      this.bus.gain.setTargetAtTime(0, now, 0.75);
    }
  }

  schedule() {
    if (!this.active) return;
    this.intensity += (this.targetIntensity - this.intensity) * 0.18;
    const sections = this.arrangement.sections;
    const perBar = this.arrangement.stepsPerBar || STEPS_PER_BAR;
    const total = sections.reduce((n, s) => n + Math.max(1, s.bars || 1) * perBar, 0);
    const bpm = clamp(Number(this.arrangement.bpm) || 154, 50, 220);
    const stepSeconds = 30 / bpm;
    if (this.nextTime < this.ctx.currentTime - stepSeconds) {
      const missed = Math.ceil((this.ctx.currentTime - stepSeconds - this.nextTime) / stepSeconds);
      this.nextTime += missed * stepSeconds;
      this.position = (this.position + missed) % total;
    }
    const horizon = this.ctx.currentTime + LOOKAHEAD_SECONDS;
    while (this.nextTime < horizon) {
      let local = this.position, selected = null;
      for (const candidate of sections) {
        const length = Math.max(1, candidate.bars || 1) * perBar;
        if (local < length) { selected = candidate; break; }
        local -= length;
      }
      if (selected) for (const p of selected.parts || []) {
        if (p.on === false) continue;
        for (const e of p.events || []) if (e.step === local) this.playEvent(p, e, this.nextTime, stepSeconds);
      }
      this.nextTime += stepSeconds;
      this.position = (this.position + 1) % total;
    }
  }

  route(when, pan = 0) {
    const p = this.ctx.createStereoPanner();
    p.pan.setValueAtTime(clamp(pan, -1, 1), when);
    p.connect(this.bus); p.connect(this.reverb);
    return p;
  }

  finish(sources, nodes, stopAt) {
    const record = { sources, nodes: [...sources, ...nodes] };
    this.activeSources.add(record);
    let left = sources.length;
    for (const source of sources) {
      source.onended = () => {
        if (--left <= 0) {
          this.activeSources.delete(record);
          for (const node of record.nodes) { try { node.disconnect(); } catch {} }
        }
      };
      source.start(source._when);
      source.stop(stopAt);
    }
  }

  playEvent(part, event, when, stepSeconds) {
    const dynamic = part.intensityLinked ? 0.35 + this.intensity * 0.65 : 1;
    const level = clamp(Number(part.level ?? 0.5) * Number(event.level ?? 1) * dynamic, 0, 1);
    if (!level) return;
    const duration = Math.max(0.04, Number(event.duration || 1) * stepSeconds);
    const f = Number(event.frequency) || hz(Number(event.semitones) || 0);
    const pan = Number(event.pan) || 0;
    if (part.instrument === 'kick') return this.kick(when, level, pan);
    if (part.instrument === 'snare') return this.snare(when, level, pan);
    if (part.instrument === 'hat') return this.noiseHit(when, level * 0.28, pan, 'highpass', 8200, 0.04);
    if (part.instrument === 'sweep') return this.sweep(when, duration, level, pan, event.frequency || 700, !!event.slow);
    const attack = Number(event.attack) || (part.instrument === 'pad' ? 0.24 : 0.012);
    const release = Number(event.release) || (part.instrument === 'pad' ? 1.1 : 0.22);
    this.tones(when, duration, level, pan, f, part.instrument, attack, release);
  }

  tones(when, duration, level, pan, frequency, instrument, attack, release) {
    const route = this.route(when, pan), sources = [], nodes = [route];
    const sets = {
      sub: { waves: ['sine', 'triangle'], cents: [-2, 3], peaks: [0.09, 0.025], cutoff: 170 },
      arp: { waves: ['triangle', 'sine'], cents: [-4, 5], peaks: [0.045, 0.022], cutoff: 4200 },
      lead: { waves: ['sawtooth', 'triangle'], cents: [-3, 4], peaks: [0.038, 0.026], cutoff: 5200 },
      pad: { waves: ['triangle', 'sine', 'triangle'], cents: [-5, 1, 6], peaks: [0.025, 0.02, 0.014], cutoff: 1900 },
    }[instrument] || { waves: ['triangle'], cents: [0], peaks: [0.03], cutoff: 2000 };
    for (let i = 0; i < sets.waves.length; i++) {
      const osc = this.ctx.createOscillator(), filt = filter(this.ctx, 'lowpass', sets.cutoff, 0.72), amp = gain(this.ctx, 0);
      osc.type = sets.waves[i]; osc.frequency.setValueAtTime(frequency, when); osc.detune.setValueAtTime(sets.cents[i], when);
      osc.connect(filt).connect(amp).connect(route);
      const peak = sets.peaks[i] * level;
      amp.gain.setValueAtTime(0.0001, when);
      amp.gain.linearRampToValueAtTime(peak, when + Math.min(attack, duration * 0.7));
      amp.gain.setValueAtTime(peak, when + duration);
      amp.gain.setTargetAtTime(0.0001, when + duration, Math.max(0.025, release / 4));
      osc._when = when; sources.push(osc); nodes.push(filt, amp);
    }
    this.finish(sources, nodes, when + duration + release * 4.5);
  }

  kick(when, level, pan) {
    const route = this.route(when, pan), osc = this.ctx.createOscillator(), amp = gain(this.ctx, 0);
    osc.type = 'sine'; osc.frequency.setValueAtTime(112, when); osc.frequency.exponentialRampToValueAtTime(43, when + 0.13);
    osc.connect(amp).connect(route);
    amp.gain.setValueAtTime(0.0001, when); amp.gain.linearRampToValueAtTime(0.16 * level, when + 0.004); amp.gain.exponentialRampToValueAtTime(0.0001, when + 0.23);
    osc._when = when; this.finish([osc], [amp, route], when + 0.28);
    this.noiseHit(when, level * 0.018, pan, 'lowpass', 1500, 0.035);
  }

  snare(when, level, pan) {
    this.noiseHit(when, level * 0.085, pan, 'bandpass', 2400, 0.16);
    const route = this.route(when, pan), osc = this.ctx.createOscillator(), amp = gain(this.ctx, 0);
    osc.type = 'triangle'; osc.frequency.setValueAtTime(188, when); osc.frequency.exponentialRampToValueAtTime(112, when + 0.11); osc.connect(amp).connect(route);
    amp.gain.setValueAtTime(0.0001, when); amp.gain.linearRampToValueAtTime(0.035 * level, when + 0.005); amp.gain.exponentialRampToValueAtTime(0.0001, when + 0.17);
    osc._when = when; this.finish([osc], [amp, route], when + 0.2);
  }

  noiseHit(when, level, pan, type, cutoff, duration) {
    const src = this.ctx.createBufferSource(), filt = filter(this.ctx, type, cutoff, 0.7), amp = gain(this.ctx, 0), route = this.route(when, pan);
    src.buffer = this.noise; src.loop = true; src.connect(filt).connect(amp).connect(route);
    amp.gain.setValueAtTime(0.0001, when); amp.gain.linearRampToValueAtTime(level, when + 0.002); amp.gain.exponentialRampToValueAtTime(0.0001, when + duration);
    src._when = when; this.finish([src], [filt, amp, route], when + duration + 0.03);
  }

  sweep(when, duration, level, pan, frequency, slow) {
    const src = this.ctx.createBufferSource(), filt = filter(this.ctx, 'bandpass', frequency, 0.5), amp = gain(this.ctx, 0), route = this.route(when, pan);
    src.buffer = this.noise; src.loop = true; src.connect(filt).connect(amp).connect(route);
    const end = when + duration;
    filt.frequency.setValueAtTime(Math.max(120, frequency * 0.32), when);
    filt.frequency.linearRampToValueAtTime(frequency * (slow ? 1.35 : 2.8), end);
    amp.gain.setValueAtTime(0.0001, when); amp.gain.linearRampToValueAtTime(0.012 * level, when + duration * 0.68); amp.gain.setTargetAtTime(0.0001, end, 0.12);
    src._when = when; this.finish([src], [filt, amp, route], end + 0.7);
  }

  dispose() {
    this.setActive(false);
    const now = this.ctx.currentTime;
    for (const record of this.activeSources) {
      for (const source of record.sources) { try { source.stop(now); } catch {} }
      for (const node of record.nodes) { try { node.disconnect(); } catch {} }
    }
    this.activeSources.clear();
    try { this.bus.disconnect(); this.reverb.disconnect(); this.wet.disconnect(); } catch {}
  }
}
