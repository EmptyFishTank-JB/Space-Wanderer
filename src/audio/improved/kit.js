// Shared building blocks of the improved scores (src/audio/improved/*.js): a base class that schedules ahead on
// the audio clock, voices with a filter envelope and a stereo position, a bell, a kick, noise hits, and a room
// plus an echo that every voice shares. Nothing here is a sample: oscillators, noise and filters only.
// The originals (src/audio/*-score.js) are untouched; these are for the audio test page (dev/audio.html) until the
// player has heard them and chosen.
import { noiseBuffer, filter, gain, impulse } from '../synth.js';

export const mtof = (root, semi) => root * 2 ** (semi / 12);
/** A pick from an array, by the random function. */
export const pick = (a, r = Math.random) => a[Math.floor(r() * a.length) % a.length];
/** A slow wander in 0..1 from two sines of long, unrelated periods (seconds); phases are chosen when the piece starts. */
export const wander = (t, p1, p2, ph1, ph2) => 0.5 + 0.28 * Math.sin(2 * Math.PI * t / p1 + ph1) + 0.22 * Math.sin(2 * Math.PI * t / p2 + ph2);

export class Kit {
  /**
   * opts: { level (the piece's own bus gain), room: [seconds, damp], wet, echo: { time, feedback, tone, wet } | null, fade: [in, out] time constants }
   * A subclass sets `tickMs` and implements schedule(horizonTime) and reset(now).
   */
  constructor(ctx, out, { level = 0.3, room = [3.2, 0.7], wet = 0.2, echo = null, fade = [1.2, 1.5], lookahead = 0.6 } = {}) {
    this.ctx = ctx; this.fade = fade; this.level = level; this.lookahead = lookahead;
    this.bus = gain(ctx, 0);
    this.dry = gain(ctx, 1);
    this.bus.connect(this.dry).connect(out);
    this.reverb = ctx.createConvolver(); this.reverb.buffer = impulse(ctx, room[0], room[1]);
    this.wetGain = gain(ctx, wet);
    this.bus.connect(this.reverb).connect(this.wetGain).connect(out);
    if (echo) {
      this.delay = ctx.createDelay(4); this.delay.delayTime.value = echo.time;
      const fb = gain(ctx, echo.feedback), tone = filter(ctx, 'lowpass', echo.tone ?? 2600, 0.5), send = gain(ctx, echo.wet ?? 0.25);
      this.echoIn = gain(ctx, 1);
      this.echoIn.connect(this.delay); this.delay.connect(tone); tone.connect(fb).connect(this.delay); tone.connect(send).connect(out);
    }
    this.noise = noiseBuffer(ctx, 'white', 2);
    this.active = false; this.timer = null; this.tickMs = 50;
  }

  setActive(on) {
    on = !!on;
    if (on === this.active) return;
    this.active = on;
    const now = this.ctx.currentTime;
    this.bus.gain.cancelScheduledValues(now);
    if (on) {
      this.bus.gain.setTargetAtTime(this.level, now, this.fade[0]);
      this.reset(now);
      if (!this.timer) this.timer = setInterval(() => this.pump(), this.tickMs);
      this.pump();
    } else {
      this.bus.gain.setTargetAtTime(0, now, this.fade[1]);
      if (this.timer) clearInterval(this.timer);
      this.timer = null;
      this.stopped();
    }
  }
  pump() { if (this.active) this.schedule(this.ctx.currentTime + this.lookahead); }
  stopped() {}
  dispose() { this.setActive(false); try { this.bus.disconnect(); this.reverb.disconnect(); this.wetGain.disconnect(); } catch { /* gone */ } }

  /** Where a voice goes: through a pan, into the bus, and (send > 0) the echo. */
  route(node, { pan = 0, send = 0 } = {}) {
    const c = this.ctx;
    let tail = node;
    if (pan && c.createStereoPanner) { const p = c.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan)); tail.connect(p); tail = p; }
    tail.connect(this.bus);
    if (send && this.echoIn) { const s = gain(c, send); tail.connect(s).connect(this.echoIn); }
  }

  /**
   * One note: `partials` oscillators ([type, ratio, level, detuneCents]) through a low-pass whose cutoff moves from
   * `cutoff` to `cutoff2` over the attack (a brass or string swell) or the whole note, then an amplitude envelope.
   */
  note(freq, when, { parts = [['sawtooth', 1, 1, 0]], peak = 0.05, attack = 0.02, hold = 0, release = 0.6, cutoff = 2000, cutoff2 = null, q = 0.7, pan = 0, send = 0, hp = 0, vib = null } = {}) {
    const c = this.ctx, amp = gain(c, 0), lp = filter(c, 'lowpass', cutoff, q), end = when + attack + hold + release * 1.7;
    // vib: [hz, cents], an optional vibrato that fades in over the attack (the generator's strings use it; nothing else does)
    let vibNode = null;
    if (vib) { const l = c.createOscillator(), d = gain(c, 0); l.frequency.value = vib[0]; d.gain.setValueAtTime(0, when); d.gain.linearRampToValueAtTime(vib[1], when + attack + 0.15); l.connect(d); l.start(when); l.stop(end + 0.05); vibNode = d; }
    if (cutoff2 !== null) lp.frequency.setValueAtTime(cutoff, when), lp.frequency.linearRampToValueAtTime(cutoff2, when + attack + hold + release * 0.5);
    let head = lp;
    if (hp) { const h = filter(c, 'highpass', hp, 0.7); lp.connect(h); head = h; }
    for (const [type, ratio, lvl, det] of parts) {
      const o = c.createOscillator(), g = gain(c, lvl / parts.length);
      o.type = type; o.frequency.setValueAtTime(freq * ratio, when); o.detune.value = det;
      o.connect(g).connect(lp); o.start(when); o.stop(end + 0.05);
      if (vibNode) vibNode.connect(o.detune);
    }
    head.connect(amp);
    amp.gain.setValueAtTime(0.0001, when);
    amp.gain.linearRampToValueAtTime(peak, when + attack);
    if (hold) amp.gain.setValueAtTime(peak, when + attack + hold);
    amp.gain.setTargetAtTime(0.0001, when + attack + hold, release / 4);
    this.route(amp, { pan, send });
  }

  /** A struck bell: a few inharmonic partials, the higher ones dying sooner. */
  bell(freq, when, { peak = 0.04, decay = 2.2, pan = 0, send = 0.4, bright = 1 } = {}) {
    for (const [r, l, d] of [[1, 1, 1], [2.01, 0.45 * bright, 0.6], [2.76, 0.3 * bright, 0.4], [5.4, 0.12 * bright, 0.22]]) {
      this.note(freq * r, when, { parts: [['sine', 1, 1, 0]], peak: peak * l, attack: 0.004, release: decay * d, cutoff: 9000, pan, send: send * (r > 2 ? 0.6 : 1) });
    }
  }

  /** A kick: a sine that falls, a click, and a second sine at the octave so a small speaker has something to play. */
  kick(when, { peak = 0.2, from = 130, to = 46, len = 0.2, click = 0.5, octave = 0.35 } = {}) {
    const c = this.ctx;
    for (const [mul, lvl] of [[1, 1], [2, octave]]) {
      const o = c.createOscillator(), a = gain(c, 0);
      o.type = 'sine'; o.frequency.setValueAtTime(from * mul, when); o.frequency.exponentialRampToValueAtTime(to * mul, when + len * 0.8);
      o.connect(a); a.gain.setValueAtTime(0.0001, when); a.gain.linearRampToValueAtTime(peak * lvl, when + 0.004); a.gain.exponentialRampToValueAtTime(0.0001, when + len * (mul === 1 ? 1.1 : 0.6));
      this.route(a); o.start(when); o.stop(when + len * 1.2 + 0.05);
    }
    if (click) this.hit(when, { freq: 2600, q: 0.8, type: 'bandpass', peak: peak * click, decay: 0.018 });
  }

  /** A burst of noise through a filter. */
  hit(when, { freq = 5000, q = 1, type = 'highpass', peak = 0.03, decay = 0.05, pan = 0, send = 0, offset = null, attack = 0 } = {}) {
    const c = this.ctx, s = c.createBufferSource(), f = filter(c, type, freq, q), a = gain(c, 0);
    s.buffer = this.noise; s.connect(f).connect(a);
    if (attack) { a.gain.setValueAtTime(0.0001, when); a.gain.linearRampToValueAtTime(peak, when + attack); a.gain.exponentialRampToValueAtTime(0.0001, when + attack + decay); decay += attack; } else { a.gain.setValueAtTime(peak, when); a.gain.exponentialRampToValueAtTime(0.0001, when + decay); }
    this.route(a, { pan, send });
    s.loop = true; s.start(when, offset ?? Math.random() * (this.noise.duration - 0.1)); s.stop(when + decay + 0.03);
  }
}
