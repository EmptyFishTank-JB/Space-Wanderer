// Cosmic Sirens: a slow, dark, sorrowful score for the edge of the known, rebuilt
// as code from a recording. It plays an arrangement (src/audio/sirens-arrangement.js:
// named sections, each with parts that can be switched off, removed, reordered or
// turned up and down), scheduled on the AudioContext's own clock a good way ahead,
// so a throttled or backgrounded tab does not stall or drift it. The loop is
// seamless: the drone never stops (the last section leads into the first), and
// every tone is a mono source panned only a little, so it sums to mono intact.
//
// Same shape as the other scores: new SirensScore(ctx, out); setActive(true | false)
// fades in and out; dispose(). Beyond that: setArrangement(), getArrangement(),
// position() and `stats` (what has been scheduled, by part).
import { gain, filter, impulse } from './synth.js';
import {
  defaultArrangement, validateArrangement, noteHz, droneKnots, droneLevelsAt, lapVoices, voicesBetween,
  voiceEnvelope, envelopeFrom, locate, timeline, loopLength, PART_ORDER,
} from './sirens-arrangement.js';

export * from './sirens-arrangement.js';

const LOOKAHEAD = 24; // seconds scheduled ahead of the clock
const TICK_MS = 500; // how often the look-ahead is topped up (a throttled tab runs this once a second: still far inside it)
const FADE_OUT = 0.35; // a tone that is cut (its part switched off) fades over this

export class SirensScore {
  constructor(ctx, out, arrangement = defaultArrangement(), { lookahead = LOOKAHEAD, tickMs = TICK_MS } = {}) {
    this.ctx = ctx;
    this.lookahead = lookahead;
    this.tickMs = tickMs;
    this.bus = gain(ctx, 0); // fades the whole score in and out
    this.level = gain(ctx, 1); // the arrangement's master
    this.mix = gain(ctx, 1); // every voice and the drone
    this.tone = filter(ctx, 'lowpass', 3200, 0.5); // dark: nothing bright gets through
    this.mix.connect(this.tone);
    this.tone.connect(this.level);
    // a long dark room, kept low
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = impulse(ctx, 8, 0.85);
    this.wet = gain(ctx, 0.16);
    // (the room hears the tones, not the sub-bass: a 30 Hz note through a room only turns to mud, and random-phase)
    this.send = filter(ctx, 'highpass', 150, 0.7);
    this.tone.connect(this.send).connect(this.reverb).connect(this.wet).connect(this.level);
    this.level.connect(this.bus).connect(out);

    this.active = false;
    this.timer = null;
    this.drones = new Map(); // note -> { osc, osc2, lift, amp }
    this.live = []; // tones scheduled and not yet over: { id, part, t0, t1, amp, nodes }
    this.done = new Set(); // lap:key of tones already scheduled
    this.origin = 0; // context time at which loop time 0 (of lap 0) falls
    this.anchor = 0; // the loop time it was last (re)started at
    this.cursor = 0; // scheduled up to this loop time
    this.record = null; // set to [] to log what is scheduled (tests)
    this.stats = { total: 0, byPart: {}, bySection: {} };
    this.setArrangement(arrangement);
  }

  // ───────── arrangement ─────────
  getArrangement() { return this.arr; }

  /** Swap in a (valid) arrangement. Playing, it carries on in the same section where it can, and the change is heard within a moment. */
  setArrangement(arr) {
    const r = validateArrangement(arr);
    if (!r.ok) throw new Error(`bad arrangement: ${r.errors[0]}`);
    const was = this.active ? this.position() : null, before = was ? droneLevelsAt(this.arr, was.time, this.knots) : null, old = this.arr;
    // only the level or the tone changed (the sections are the same): nothing to re-plan
    const same = !!old && JSON.stringify(old.sections) === JSON.stringify(arr.sections);
    this.arr = arr;
    if (same) return this.applyTone(arr);
    this.knots = droneKnots(arr);
    this.lapList = lapVoices(arr);
    this.L = loopLength(arr);
    this.hasDrone = Object.keys(this.knots.notes);
    this.applyTone(arr);
    if (this.active) this.restartAt(was && this.L > 0 ? this.resumeAt(was, old) : 0, undefined, before);
  }

  /** The master level and the tone follow at once. */
  applyTone(arr) {
    const now = this.ctx.currentTime;
    this.tone.frequency.setTargetAtTime(arr.tone.lowpassHz, now, 0.1);
    this.wet.gain.setTargetAtTime(arr.tone.reverb, now, 0.1);
    this.level.gain.setTargetAtTime(arr.master, now, 0.1);
    for (const d of this.drones.values()) d.lift.gain.setTargetAtTime(arr.tone.bassLift, now, 0.1);
  }

  /** Where to carry on in the new arrangement from a position {id, offset} in the old one: the same place in the same section if it is still on, else the start of the next section that is. */
  resumeAt(was, old) {
    const tl = timeline(this.arr), here = tl.find((e) => e.id === was.id);
    if (here) return here.start + Math.min(was.offset, Math.max(0, here.end - here.start - 0.01));
    const i = old.sections.findIndex((x) => x.id === was.id);
    for (let k = 1; i >= 0 && k <= old.sections.length; k++) {
      const next = tl.find((e) => e.id === old.sections[(i + k) % old.sections.length].id);
      if (next) return next.start;
    }
    return 0;
  }

  /** Where it is in the loop now: { id, offset, time, lap } or null. */
  position() {
    if (!this.active || !(this.L > 0)) return null;
    const t = Math.max(this.anchor, this.ctx.currentTime - this.origin), p = locate(this.arr, t); // (never before where it was last anchored: a restart begins a moment ahead)
    return p ? { ...p, lap: Math.floor(t / this.L) } : null;
  }

  // ───────── scheduling ─────────
  /** Start (from the top of the loop, at context time `when` if given) or stop (fading out). */
  setActive(active, when) {
    active = !!active;
    if (active === this.active) return;
    this.active = active;
    const now = this.ctx.currentTime;
    this.bus.gain.cancelScheduledValues(now);
    if (active) {
      this.bus.gain.setTargetAtTime(1, now, 1.6);
      this.restartAt(0, when);
      if (!this.timer) this.timer = setInterval(() => this.pump(), this.tickMs);
    } else {
      this.bus.gain.setTargetAtTime(0, now, 1.6);
      if (this.timer) clearInterval(this.timer);
      this.timer = null;
      // nothing more is scheduled; what sounds fades with the bus and is then stopped
      this.cancelLive(now, 3);
      this.stopDrones(now, 3);
    }
  }

  /**
   * Anchor the loop so that loop time `t` is `when` (default: now), drop whatever was queued (tones not yet
   * begun are cut, those sounding fade out in a third of a second, and the same tones that should still be
   * sounding are started part-way in), and fill the look-ahead. `before`: the drone's levels as they were, to ramp from.
   */
  restartAt(t, when = this.ctx.currentTime + 0.05, before = null) {
    const now = this.ctx.currentTime;
    this.cancelLive(now, FADE_OUT);
    this.done.clear();
    this.origin = when - t;
    this.anchor = t;
    this.cursor = t;
    this.stats = { total: 0, byPart: {}, bySection: {} };
    const L = this.L, levels = L > 0 ? droneLevelsAt(this.arr, t, this.knots) : {};
    for (const note of this.hasDrone) this.ensureDrone(note);
    for (const [note, d] of this.drones) {
      const g = d.amp.gain;
      g.cancelScheduledValues(now);
      if (before) { g.setValueAtTime(before[note] || 0, now); g.linearRampToValueAtTime(levels[note] || 0, when + 0.3); } else g.setValueAtTime(levels[note] || 0, when);
    }
    this.droneLap = L > 0 ? Math.floor(t / L) : 0;
    this.droneFrom = t + (before ? 0.3 : 0);
    if (L > 0) this.scheduleDroneLap(this.droneLap, this.droneFrom);
    this.pump();
  }

  /** Top up the look-ahead. Called by the timer; safe to call any time. */
  pump(until = this.ctx.currentTime + this.lookahead) {
    if (!this.active || !(this.L > 0)) return;
    this.scheduleUntil(until);
  }

  /** Schedule everything up to context time `until`, for a score that is anchored (restartAt) and whose clock is running. */
  scheduleUntil(until) {
    if (!(this.L > 0)) return;
    const now = this.ctx.currentTime;
    const from = Math.max(this.cursor, now - this.origin), to = until - this.origin;
    if (to > from) {
      // tones that were over before `from` (a stalled timer) are skipped; those under way start part-way in
      for (const e of voicesBetween(this.arr, from, to, this.lapList, this.L)) {
        if (this.done.has(e.id)) continue;
        this.done.add(e.id);
        this.voice(e);
      }
      // the drone, a lap at a time, as each lap's start comes inside the look-ahead
      while ((this.droneLap + 1) * this.L < to) this.scheduleDroneLap(++this.droneLap, -Infinity);
      this.cursor = to;
    }
    // forget what is long over
    for (let i = this.live.length - 1; i >= 0; i--) if (this.live[i].end < now - 1) this.live.splice(i, 1);
    if (this.done.size > 400) {
      const keepFrom = Math.floor((now - this.origin) / this.L) - 1;
      for (const id of this.done) if (Number(id.split(':')[0]) < keepFrom) this.done.delete(id);
    }
  }

  // ───────── the drone ─────────
  ensureDrone(note) {
    if (this.drones.has(note)) return this.drones.get(note);
    const c = this.ctx, hz = noteHz(note);
    const amp = gain(c, 0), lift = gain(c, this.arr.tone.bassLift);
    const osc = c.createOscillator(); osc.type = 'sine'; osc.frequency.value = hz;
    osc.connect(amp);
    // under 45 Hz, an octave up as well, so a small speaker hears the note at all
    let osc2 = null;
    if (hz < 45) {
      osc2 = c.createOscillator(); osc2.type = 'sine'; osc2.frequency.value = hz * 2;
      osc2.connect(lift).connect(amp);
      osc2.start();
    }
    osc.start();
    amp.connect(this.mix);
    const d = { osc, osc2, lift, amp, hz };
    this.drones.set(note, d);
    return d;
  }

  /** Let the drone go: fade each note, stop it a little later. */
  stopDrones(now, fade) {
    for (const d of this.drones.values()) {
      try {
        d.amp.gain.cancelScheduledValues(now);
        d.amp.gain.setTargetAtTime(0, now, fade / 3);
        d.osc.stop(now + fade * 2); if (d.osc2) d.osc2.stop(now + fade * 2);
      } catch { /* already stopped */ }
    }
    this.drones.clear();
  }

  /** The knots of one lap of the drone's levels, after loop time `after` (the lap's first knot is the previous lap's last, so it is not sent twice). */
  scheduleDroneLap(lap, after) {
    const L = this.L, now = this.ctx.currentTime;
    for (const note of this.hasDrone) {
      const d = this.ensureDrone(note), knots = this.knots.notes[note];
      for (let i = lap === 0 || after > -Infinity ? 0 : 1; i < knots.length; i++) {
        const abs = lap * L + knots[i][0];
        if (abs <= after) continue;
        d.amp.gain.linearRampToValueAtTime(knots[i][1], Math.max(now, this.origin + abs));
      }
    }
  }

  // ───────── the tones ─────────
  voice(e) {
    const c = this.ctx, now = c.currentTime, vc = e.voice;
    const abs0 = this.origin + e.t0, abs1 = this.origin + e.t1;
    if (abs1 <= now + 0.02) return; // over already
    const start = Math.max(abs0, now + 0.02), skip = start - abs0;
    const env = envelopeFrom(voiceEnvelope({ ...vc, amp: e.peak }), skip);
    const amp = gain(c, 0), pan = c.createStereoPanner ? c.createStereoPanner() : null;
    if (pan) pan.pan.value = e.pan;
    amp.gain.setValueAtTime(env[0][1], start);
    for (let i = 1; i < env.length; i++) amp.gain.linearRampToValueAtTime(env[i][1], start + env[i][0]);
    const out = pan ? amp.connect(pan) : amp;
    out.connect(this.mix);

    const nodes = [amp, pan].filter(Boolean), oscs = [];
    const partials = [[1, 1], ...(vc.harm || [])];
    let trem = null;
    // a pulsing tone: its level beats (an LFO on a second gain, between 1 and 1 - depth)
    const body = vc.pulse ? gain(c, 1 - vc.pulse.depth / 2) : null;
    if (body) {
      trem = c.createOscillator(); trem.type = 'sine'; trem.frequency.value = vc.pulse.rate;
      const depth = gain(c, vc.pulse.depth / 2);
      trem.connect(depth).connect(body.gain);
      body.connect(amp);
      trem.start(start); trem.stop(abs1 + 0.1);
      oscs.push(trem); nodes.push(body, depth);
    }
    for (const [mult, ratio] of partials) {
      const o = c.createOscillator(), g = ratio === 1 ? null : gain(c, ratio);
      o.type = 'sine';
      o.frequency.setValueAtTime(e.hz * mult, start);
      if (vc.glide) {
        const gs = abs0 + vc.glide.at, ge = gs + vc.glide.dur, to = noteHz(vc.glide.to) * mult;
        if (ge > start) {
          if (gs > start) o.frequency.setValueAtTime(e.hz * mult, gs);
          else o.frequency.setValueAtTime(e.hz * mult * (to / (e.hz * mult)) ** ((start - gs) / vc.glide.dur), start);
          o.frequency.exponentialRampToValueAtTime(to, ge);
        } else o.frequency.setValueAtTime(to, start);
      }
      (g ? o.connect(g) : o).connect(body || amp);
      if (g) nodes.push(g);
      o.start(start); o.stop(abs1 + 0.1);
      oscs.push(o);
    }
    const rec = { id: e.id, part: e.part, section: e.section, t0: e.t0, t1: e.t1, end: abs1, oscs, amp, nodes };
    oscs[oscs.length - 1].onended = () => { for (const n of nodes) { try { n.disconnect(); } catch { /* gone */ } } };
    this.live.push(rec);
    this.stats.total++;
    this.stats.byPart[e.part] = (this.stats.byPart[e.part] || 0) + 1;
    this.stats.bySection[e.section] = (this.stats.bySection[e.section] || 0) + 1;
    if (this.record) this.record.push({ when: start, id: e.id, part: e.part, section: e.section, note: vc.note, hz: e.hz, peak: e.peak, skip });
  }

  /** Cut every tone that has not begun, and fade out the ones that sound (over `fade` seconds). */
  cancelLive(now, fade) {
    for (const r of this.live) {
      try {
        if (this.origin + r.t0 > now + 0.05) {
          for (const o of r.oscs) o.stop(now);
        } else {
          r.amp.gain.cancelScheduledValues(now);
          r.amp.gain.setTargetAtTime(0, now, fade / 3);
          for (const o of r.oscs) o.stop(now + fade * 2);
        }
      } catch { /* already stopped */ }
    }
    this.live = [];
  }

  /** For an OfflineAudioContext (rendering, tests): anchor at loop time `t` at the start of the clock and schedule `seconds` of it, with no timer and no fade-in. */
  renderOffline(seconds, t = 0) {
    this.active = true;
    this.bus.gain.value = 1;
    this.restartAt(t, 0);
    this.scheduleUntil(seconds);
  }

  dispose() {
    this.setActive(false);
    try { this.bus.disconnect(); this.level.disconnect(); this.mix.disconnect(); this.tone.disconnect(); this.send.disconnect(); this.reverb.disconnect(); this.wet.disconnect(); } catch { /* gone */ }
  }
}

export const SIRENS_SCORE = Object.freeze({ lookahead: LOOKAHEAD, parts: PART_ORDER });
