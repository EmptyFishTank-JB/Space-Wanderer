// GeneratedScore: plays a generator plan (plan.js) on the audio clock through the improved scores' kit (the same
// voices, room and echo). Same shape as the other scores: new GeneratedScore(ctx, out, { seed, settings } | { plan }),
// setActive(true | false), dispose(); plus setIntensity(0..1) and position().
//
// How it plays:
//  * the plan's events are flattened to one list sorted by time and scheduled `lookahead` seconds ahead on the audio
//    context's clock (so a throttled tab does not stall it); at the end of the list the next lap follows with no
//    gap: nothing is cut at the seam (the pads are crossfaded chord to chord, a note's tail rings on into the next
//    lap, the room and the echo run on), so the loop point is a chord change like any other;
//  * humanized, but deterministic: each event's timing (a few ms for the bass and the kit, more for the pads and
//    the melody, with the melody sitting a hair late) and velocity come from a hash of the seed, the lap and the
//    event's place, not Math.random;
//  * dynamics: each section's level and the ramp across its last bar toward the next one scale the velocities;
//  * intensity (0..1, default 1) is a live input: lower and the high layers drop out (the pad stays), the way a game
//    would thin the music in a quiet moment; every event has a rank and plays when its rank is at most the intensity.
import { Kit } from '../improved/kit.js';
import { generatePlan, STEPS_PER_BAR } from './plan.js';
import { midiToHz } from './theory.js';
import { hashSeed } from './rng.js';

const BASE_LEVEL = 0.3;
// events play when their rank is at most the intensity: the pad always, the high layers first to go
const RANK = { pad: 0, bass: 0.12, kick: 0.2, melody: 0.28, hat: 0.4, perc: 0.4, snare: 0.42, strings: 0.5, fx: 0.55, arp: 0.62, bells: 0.72, tom: 0.4 };

export class GeneratedScore extends Kit {
  constructor(ctx, out, opts = {}) {
    const plan = opts.plan || generatePlan(opts.seed ?? 1, opts.settings);
    const sp = plan.space, beat = 60 / plan.bpm;
    super(ctx, out, {
      level: BASE_LEVEL * 10 ** (((plan.level?.gainDb ?? 0) + (opts.trimDb ?? 0)) / 20),
      room: [sp.room, sp.damp], wet: sp.wet, echo: { time: beat * sp.echoBeats, feedback: sp.echoFeedback, tone: 2200 + 1800 * plan.timbre.cutoffMul / 2.2, wet: sp.echoWet },
      fade: [1.2, 1.6], lookahead: 2.2,
    });
    this.tickMs = 100;
    this.plan = plan;
    this.intensity = opts.intensity ?? 1;
    this.seedHash = hashSeed(plan.seed);
    this.stepSec = plan.stepSec; this.loopSec = plan.loopSteps * plan.stepSec;
    this.queue = flatten(plan);
    this.origin = 0; this.lap = 0; this.idx = 0;
    this.stats = { scheduled: 0, laps: 0 };
  }

  setIntensity(x) { this.intensity = Math.min(1, Math.max(0, +x || 0)); }

  reset(now) { this.origin = now + 0.15; this.lap = 0; this.idx = 0; }

  /** Where the piece is now: lap, section, bar in the loop (0-based), and seconds into the loop. */
  position(time = this.ctx.currentTime) {
    const t = time - this.origin;
    if (!this.active || t < 0) return { lap: 0, bar: 0, section: this.plan.sections[0].id, sectionIndex: 0, barInSection: 0, seconds: 0 };
    const lap = Math.floor(t / this.loopSec), s = t - lap * this.loopSec;
    const bar = Math.min(this.plan.loopBars - 1, Math.floor(s / (this.stepSec * STEPS_PER_BAR)));
    const si = this.plan.sections.findIndex((x) => bar >= x.startBar && bar < x.startBar + x.bars);
    return { lap, bar, section: this.plan.sections[si].id, sectionIndex: si, barInSection: bar - this.plan.sections[si].startBar, seconds: s };
  }

  schedule(horizon) {
    const q = this.queue;
    for (;;) {
      const e = q[this.idx], base = this.origin + this.lap * this.loopSec + e.t;
      if (base > horizon) break;
      this.play(e, base);
      if (++this.idx >= q.length) { this.idx = 0; this.lap++; this.stats.laps = this.lap; }
    }
  }

  /** The dynamics at a step of the loop: the section's level, easing to the next section's over its last bar. */
  dynAt(step) {
    const secs = this.plan.sections, bar = step / STEPS_PER_BAR;
    const i = secs.findIndex((s) => bar >= s.startBar && bar < s.startBar + s.bars), s = secs[Math.max(0, i)];
    const next = secs[(Math.max(0, i) + 1) % secs.length], into = bar - (s.startBar + s.bars - 1);
    if (into <= 0) return s.dyn;
    const k = into * into * (3 - 2 * into);
    return s.dyn + (next.dyn - s.dyn) * k;
  }

  /** A deterministic number in [-1, 1) for an event of this lap. */
  jitter(i, salt) {
    let h = (this.seedHash ^ Math.imul(this.lap + 1, 0x9e3779b1) ^ Math.imul(i + 1, 0x85ebca6b) ^ Math.imul(salt + 1, 0xc2b2ae35)) >>> 0;
    h = Math.imul(h ^ (h >>> 16), 0x7feb352d); h = Math.imul(h ^ (h >>> 15), 0x846ca68b); h ^= h >>> 16;
    return ((h >>> 0) / 4294967296) * 2 - 1;
  }

  play(item, base) {
    const { e, kind, i } = item, P = this.plan, T = P.timbre;
    if ((RANK[item.layer] ?? 0.5) > this.intensity + 1e-9) return;
    if (item.onlyLap !== undefined && item.onlyLap !== this.lap) return;
    const ms = { pad: 0.022, melody: 0.012, strings: 0.02, arp: 0.007, bells: 0.015, bass: 0.005, kick: 0.003, snare: 0.004, hat: 0.004, perc: 0.006, fx: 0, tom: 0.005 }[item.layer] ?? 0.008;
    const late = item.layer === 'melody' ? 0.008 : 0;
    const sw = e.s !== undefined && T.swing && (e.s % 2 === 1) ? T.swing * 2 * this.stepSec : 0;
    const when = Math.max(base + sw + late + this.jitter(i, 1) * ms, this.ctx.currentTime);
    const dyn = this.dynAt(e.s ?? 0), vel = Math.max(0.05, (item.v ?? e.v ?? 0.6) * (0.4 + 0.6 * dyn) * (0.7 + 0.3 * this.intensity) * (1 + 0.09 * this.jitter(i, 2)));
    const dur = (e.d || 1) * this.stepSec, cm = T.cutoffMul, cold = T.cold, pan0 = this.jitter(i, 3);
    this.stats.scheduled++;
    const W = P.settings;
    switch (kind) {
      case 'pad': this.pad(e, when, vel, dyn, cm, cold, item.lead); break;
      case 'bass': {
        const drone = W.drive === 'drone', f = midiToHz(e.n), saw = 0.25 + 0.5 * (1 - cold);
        this.note(f, when, { parts: [['sine', 1, 1, 0], ['triangle', 2, 0.55, 0], ['sawtooth', 2, saw, 3]], peak: 0.085 * vel, attack: drone ? 0.09 : 0.008, hold: Math.max(0, dur - (drone ? 0.09 : 0.008)) * 0.9, release: drone ? 0.9 : 0.25 + dur * 0.25, cutoff: 240 * cm, cutoff2: (drone ? 480 : 1000) * cm, q: 1.3 });
        break;
      }
      case 'arp': this.pluck(midiToHz(e.n), when, dur, 0.034 * vel, (e.s % 2 ? 0.35 : -0.35) + pan0 * 0.1, 0.4, cm, cold); break;
      case 'melody':
        if (e.t === 'bell') this.bell(midiToHz(e.n), when, { peak: 0.05 * vel, decay: 1.4 + 2.2 * W.vast, pan: 0.25 * pan0, send: 0.5, bright: 0.5 + 1.1 * (cm / 2.2) });
        else if (e.t === 'string') this.string(midiToHz(e.n), when, dur, 0.052 * vel, 0.2 * pan0, cm, cold, 0.06);
        else this.pluck(midiToHz(e.n), when, dur, 0.06 * vel, 0.3 * pan0, 0.55, cm, cold);
        break;
      case 'strings': this.string(midiToHz(e.n), when, dur, 0.024 * vel, e.n % 2 ? 0.45 : -0.45, cm, cold, 0.5 + 0.9 * W.vast); break;
      case 'bells': this.bell(midiToHz(e.n), when, { peak: 0.026 * vel, decay: 1.8 + 2.4 * W.vast, pan: pan0 * 0.8, send: 0.6, bright: 0.5 + 1.1 * (cm / 2.2) }); break;
      case 'drum': this.drum(e, when, vel, pan0, cm, cold); break;
      case 'fx': this.fx(e, when, vel, dur, cm); break;
      default: break;
    }
  }

  // ─── the voices ───
  /** A pad chord note, twice: a little detuned and panned apart, so it is wide. */
  pad(e, when, vel, dyn, cm, cold, lead) {
    const T = this.plan.timbre, dur = e.steps * this.stepSec, W = this.plan.settings;
    const parts = [['sawtooth', 1, 1.1 * (1 - cold), -9], ['sawtooth', 1, 1.1 * (1 - cold), 8], ['triangle', 1, 0.8, 0], ['square', 1, 0.5 * cold, 5], ['sine', 2, 0.1 + 0.4 * cold, 0]].filter((p) => p[2] > 0.001);
    const att = T.padAttack, cutoff = 650 * cm * (0.75 + 0.5 * dyn), k = e.voicing.length;
    e.voicing.forEach((m, vi) => {
      const f = midiToHz(m), spread = k > 1 ? (vi / (k - 1) - 0.5) * 1.3 : 0;
      for (const side of [-1, 1]) {
        const g = f * 2 ** (side * 3 / 1200);
        this.note(g, when + vi * 0.03, { parts, peak: (0.03 - vi * 0.0025) * vel * 0.62, attack: att, hold: lead > 0 ? dur : Math.max(0, dur - att * 0.4), release: 1.5 + 1.6 * W.vast, cutoff, cutoff2: cutoff * 1.5, q: T.q, pan: Math.max(-1, Math.min(1, spread + side * 0.28)) });
      }
    });
  }
  pluck(f, when, dur, peak, pan, send, cm, cold) {
    const W = this.plan.settings;
    this.note(f, when, { parts: [['triangle', 1, 1, -3], ['sawtooth', 1, 0.45 * (1 - cold), 3], ['sine', 2, 0.3, 0], ['square', 1, 0.3 * cold, 0]].filter((p) => p[2] > 0.001), peak, attack: 0.005, hold: 0, release: 0.35 + Math.min(1.4, dur * 0.8) * (0.6 + 0.8 * W.vast), cutoff: 3800 * cm, cutoff2: 900 * cm, q: 0.9 + 1.2 * cold, pan, send });
  }
  string(f, when, dur, peak, pan, cm, cold, attack) {
    const W = this.plan.settings;
    this.note(f, when, { parts: [['sawtooth', 1, 1 - 0.5 * cold, -10], ['sawtooth', 1, 1 - 0.5 * cold, 10], ['triangle', 1, 0.6, 0], ['square', 1, 0.5 * cold, 0]].filter((p) => p[2] > 0.001), peak, attack, hold: Math.max(0, dur - attack), release: 0.9 + 1.2 * W.vast, cutoff: 1500 * cm, cutoff2: 2600 * cm, q: 0.8, pan, send: 0.3, vib: [5.2, 9] });
  }
  drum(e, when, vel, pan0, cm, cold) {
    const hatF = 6500 + 2500 * (cm / 2.2);
    switch (e.k) {
      case 'kick': this.kick(when, { peak: 0.19 * vel, from: 135 - 15 * cold, to: 47, len: 0.2 + 0.05 * this.plan.settings.vast, click: 0.55 }); break;
      case 'snare':
        this.hit(when, { freq: 1900, q: 0.7, type: 'bandpass', peak: 0.075 * vel, decay: 0.15, pan: 0.05 * pan0, send: 0.25 });
        this.hit(when, { freq: 7000, q: 0.7, type: 'highpass', peak: 0.03 * vel, decay: 0.09, pan: 0.05 * pan0 });
        this.note(185, when, { parts: [['sine', 1, 1, 0]], peak: 0.07 * vel, attack: 0.002, release: 0.12, cutoff: 1200 });
        break;
      case 'hat': this.hit(when, { freq: hatF, q: 0.8, type: 'highpass', peak: 0.045 * vel, decay: 0.032, pan: 0.4 * pan0 }); break;
      case 'ohat': this.hit(when, { freq: hatF * 0.9, q: 0.8, type: 'highpass', peak: 0.04 * vel, decay: 0.24, pan: 0.3, send: 0.1 }); break;
      case 'shaker': this.hit(when, { freq: 5200, q: 1.1, type: 'bandpass', peak: 0.05 * vel, decay: 0.06, attack: 0.012, pan: 0.5 * pan0 }); break;
      case 'tick': this.hit(when, { freq: 3300, q: 9, type: 'bandpass', peak: 0.07 * vel, decay: 0.02, pan: 0.6 * pan0, send: 0.15 }); break;
      case 'tom': this.kick(when, { peak: 0.16 * vel, from: e.p ? 150 : 115, to: e.p ? 85 : 62, len: 0.4, click: 0.18, octave: 0.5 }); break;
      default: break;
    }
  }
  fx(e, when, vel, dur, cm) {
    if (e.k === 'crash') this.hit(when, { freq: 5200, q: 0.6, type: 'highpass', peak: 0.05 * vel, decay: 1.9, pan: 0.2, send: 0.35 });
    else if (e.k === 'boom') this.kick(when, { peak: 0.2 * vel, from: 78, to: 30, len: 1.0, click: 0, octave: 0.4 });
    else if (e.k === 'riser') this.riser(when, dur, 0.05 * vel, cm);
  }
  /** A noise riser: a band-pass sweeping up while it swells, ending where the next section begins. */
  riser(when, dur, peak, cm) {
    const c = this.ctx, s = c.createBufferSource(), f = c.createBiquadFilter(), a = c.createGain();
    f.type = 'bandpass'; f.Q.value = 1.4;
    f.frequency.setValueAtTime(400, when); f.frequency.exponentialRampToValueAtTime(5200 * cm / 1.5, when + dur);
    a.gain.setValueAtTime(0.0001, when); a.gain.exponentialRampToValueAtTime(peak, when + dur * 0.97); a.gain.linearRampToValueAtTime(0, when + dur + 0.05);
    s.buffer = this.noise; s.loop = true; s.connect(f).connect(a);
    this.route(a, { pan: 0, send: 0.2 });
    s.start(when, 0.1); s.stop(when + dur + 0.1);
  }
}

/** The plan's events as one list sorted by time: { t (s in the loop), kind, layer (the rank's name), e, i }. */
export function flatten(plan) {
  const ss = plan.stepSec, items = [];
  for (const c of plan.chords) {
    const sec = plan.sections.find((x) => c.bar >= x.startBar && c.bar < x.startBar + x.bars);
    // a chord's pad starts half its attack early, so the old chord is still full while the new one swells: no dip at a change.
    // The first chord's early start belongs to the end of the loop (it is the seam's crossfade); on the very first lap it just starts.
    const v = 0.55 + 0.45 * (sec?.layers.pad ?? 1), lead = plan.timbre.padAttack * 0.5, t = c.s * ss - lead;
    if (t >= 0) items.push({ t, kind: 'pad', layer: 'pad', e: c, v, lead });
    else {
      items.push({ t: 0, kind: 'pad', layer: 'pad', e: c, v, lead: 0, onlyLap: 0 });
      items.push({ t: plan.loopSteps * ss + t, kind: 'pad', layer: 'pad', e: c, v, lead });
    }
  }
  for (const k of ['melody', 'bass', 'arp', 'strings', 'bells']) for (const e of plan.events[k]) items.push({ t: e.s * ss, kind: k, layer: k, e });
  for (const e of plan.events.drums) items.push({ t: e.s * ss, kind: 'drum', layer: e.k === 'kick' ? 'kick' : e.k === 'snare' ? 'snare' : e.k === 'tom' ? 'tom' : e.k === 'hat' || e.k === 'ohat' ? 'hat' : 'perc', e });
  for (const e of plan.events.fx) items.push({ t: e.s * ss, kind: 'fx', layer: 'fx', e });
  items.sort((a, b) => a.t - b.t);
  items.forEach((it, i) => { it.i = i; });
  return items;
}
