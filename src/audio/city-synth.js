// The city's sounds, made from noise and oscillators (no samples): the helpers (a slow random modulator, noise sources that never repeat the same start), a talker that babbles in
// the shape of speech (a buzzing pitch through formant filters, gated in syllables, so a crowd of them reads as a crowd and no word is ever said), and the one-shot recipes (footsteps,
// a club's kick and bass, horns, the bus's air brakes and chime, a stall's clatter, the yard's press and clanks, a dog, a laugh, the siren, the crossing's tick, raindrops).
// Every recipe takes (S, dest, at, o): S the sounds' kit (ctx, noise buffers, a random function), dest the node it plays into, `at` the audio time, o the options.
// Every envelope starts and ends at zero (a ramp in, an exponential out stopped late), so nothing clicks.
import { noiseBuffer } from './synth.js';

const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
/** A kit: the context, the shared noise buffers, a slow random-walk buffer for modulation, and the random function. */
export function makeKit(ctx, rnd = Math.random) {
  const wn = ctx.createBuffer(1, 4000 * 48, 4000), d = wn.getChannelData(0); // (a slow noise at 4 kHz, 48 s, looping seamlessly: the modulator's shape)
  let a = 0, b = 0, mx = 1e-9;
  for (let i = 0; i < d.length; i++) { a += (rnd() * 2 - 1 - a) * 0.0016; b += (a - b) * 0.0016; d[i] = b; mx = Math.max(mx, Math.abs(b)); }
  const seam = 4000 * 4; for (let i = 0; i < seam; i++) { const k = i / seam; d[d.length - seam + i] = d[d.length - seam + i] * (1 - k) + d[i] * k; }
  for (let i = 0; i < d.length; i++) d[i] /= mx * 0.6;
  return { ctx, rnd, N: { pink: noiseBuffer(ctx, 'pink', 8), brown: noiseBuffer(ctx, 'brown', 8), white: noiseBuffer(ctx, 'white', 4) }, wander: wn };
}
const gainNode = (S, v = 0) => { const g = S.ctx.createGain(); g.gain.value = v; return g; };
export const biquad = (S, type, f, Q = 0.7) => { const n = S.ctx.createBiquadFilter(); n.type = type; n.frequency.value = f; n.Q.value = Q; return n; };
/** A looping noise source (kind 'pink' | 'brown' | 'white') from a random point of its buffer, started now. */
export function noiseSrc(S, kind, rate = 1) {
  const s = S.ctx.createBufferSource(); s.buffer = S.N[kind]; s.loop = true; s.playbackRate.value = rate; s.start(0, S.rnd() * s.buffer.duration * 0.9); return s;
}
/** A slow random modulation of a param: base value plus ±depth, wandering at about `rate` Hz (from the shared slow-noise buffer, started at a random point). Returns the nodes to stop. */
export function wander(S, param, depth, rate = 0.2) {
  const s = S.ctx.createBufferSource(); s.buffer = S.wander; s.loop = true; s.playbackRate.value = rate * (0.85 + 0.3 * S.rnd()); s.start(0, S.rnd() * 40);
  const g = gainNode(S, depth); s.connect(g).connect(param); return { s, g };
}
export const osc = (S, type, f) => { const o = S.ctx.createOscillator(); o.type = type; o.frequency.value = f; o.start(); return o; };
/** A param glide (the smoothing of a control, a short time constant). */
export const glide = (p, v, now, tc = 0.05) => p.setTargetAtTime(v, now, tc);

/** A one-shot gain envelope on a gain node: 0 -> peak over a, then an exponential fall with time constant d/3 (nearly gone by d*2.2, when the caller stops its source). */
function env(g, at, a, peak, d) {
  g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(peak, at + Math.max(0.001, a)); g.gain.setTargetAtTime(0, at + a, d / 3);
}
const endOf = (at, a, d) => at + a + d * 2.4;
function burst(S, dest, at, { kind = 'white', type = 'bandpass', f = 2000, fEnd = null, Q = 1, a = 0.002, d = 0.05, peak = 0.3, pan = 0, rate = 1 }) {
  const s = noiseSrc(S, kind, rate), fl = biquad(S, type, f, Q), g = gainNode(S, 0);
  if (fEnd) { fl.frequency.setValueAtTime(f, at); fl.frequency.exponentialRampToValueAtTime(Math.max(20, fEnd), at + a + d); }
  env(g, at, a, peak, d); s.connect(fl).connect(g);
  let out = g; if (pan && S.ctx.createStereoPanner) { const p = S.ctx.createStereoPanner(); p.pan.value = pan; g.connect(p); out = p; }
  out.connect(dest); s.stop(endOf(at, a, d));
}
function tone(S, dest, at, { type = 'sine', f = 440, fEnd = null, a = 0.003, d = 0.2, peak = 0.3, detune = 0, lp = 0 }) {
  const o = S.ctx.createOscillator(), g = gainNode(S, 0); o.type = type; o.frequency.setValueAtTime(f, at); o.detune.value = detune;
  if (fEnd) o.frequency.exponentialRampToValueAtTime(Math.max(10, fEnd), at + a + d * 0.6);
  env(g, at, a, peak, d); let n = o; if (lp) { const l = biquad(S, 'lowpass', lp, 0.5); o.connect(l); n = l; } n.connect(g).connect(dest); o.start(at); o.stop(endOf(at, a, d));
}
const R = (S, a, b) => a + (b - a) * S.rnd();

// ───────── a talker: speech's shape without a word ─────────
const VOWELS = [[730, 1090, 2440], [530, 1840, 2480], [270, 2290, 3010], [570, 840, 2410], [300, 870, 2240], [660, 1720, 2410], [440, 1020, 2240]];
/**
 * A voice babbling in phrases: a sawtooth (the glottis, its pitch wandering down each phrase) through three formant filters whose centers jump from vowel to vowel in syllables of 80 to 220 ms,
 * with breath and now and then a consonant's burst; a phrase is 3 to 8 syllables, then a pause. Several of them at once are a crowd's murmur. Output: `out` (a gain node).
 */
export class Talker {
  constructor(S, { pitch = 130 + 110 * S.rnd(), female = S.rnd() < 0.5, pace = 0.8 + 0.5 * S.rnd() } = {}) {
    this.S = S; const ctx = S.ctx; this.pitch = female ? pitch * 1.6 : pitch; this.fs = female ? 1.17 : 1; this.pace = pace;
    this.src = osc(S, 'sawtooth', this.pitch); this.src2 = osc(S, 'sawtooth', this.pitch * 1.006);
    this.vib = osc(S, 'sine', 5 + 1.5 * S.rnd()); this.vg = gainNode(S, this.pitch * 0.012); this.vib.connect(this.vg); this.vg.connect(this.src.frequency); this.vg.connect(this.src2.frequency);
    this.breath = noiseSrc(S, 'pink'); this.bg = gainNode(S, 0.5);
    this.voiced = gainNode(S, 0.5); this.src.connect(this.voiced); this.src2.connect(this.voiced);
    this.f = [biquad(S, 'bandpass', 700, 7), biquad(S, 'bandpass', 1500, 9), biquad(S, 'bandpass', 2500, 10)];
    this.fg = [gainNode(S, 1), gainNode(S, 0.62), gainNode(S, 0.3)];
    this.sum = gainNode(S, 1); this.env = gainNode(S, 0); this.out = gainNode(S, 1);
    this.breath.connect(this.bg).connect(this.sum); // (breath goes through the same formants)
    this.voiced.connect(this.sum);
    this.f.forEach((f, i) => { this.sum.connect(f); f.connect(this.fg[i]).connect(this.env); });
    this.env.connect(this.out);
    this.cons = biquad(S, 'highpass', 3000, 0.7); this.cg = gainNode(S, 0); this.breath.connect(this.cons).connect(this.cg).connect(this.out);
    this.next = 0; this.left = 0; this.p0 = this.pitch; this.nodes = [this.src, this.src2, this.vib, this.breath];
    void ctx;
  }
  /** Schedule the syllables from `this.next` up to `until` (audio times) at a loudness `k` (0..1). */
  tick(now, until, k) {
    const S = this.S, rnd = S.rnd;
    if (this.next < now) this.next = now + rnd() * 0.2;
    if (k < 0.01) { this.next = Math.max(this.next, until); return; }
    while (this.next < until) {
      const at = this.next;
      if (this.left <= 0) { this.left = 3 + Math.floor(rnd() * 6); this.p0 = this.pitch * (0.9 + 0.25 * rnd()); this.gap = 0; }
      const V = VOWELS[(rnd() * VOWELS.length) | 0], dur = (0.07 + 0.15 * rnd()) / this.pace, fall = 1 - 0.14 * (1 - this.left / 8), pr = this.p0 * fall * (0.95 + 0.1 * rnd());
      for (let i = 0; i < 3; i++) { this.f[i].frequency.setTargetAtTime(V[i] * this.fs * (0.96 + 0.08 * rnd()), at, 0.012); }
      this.src.frequency.setTargetAtTime(pr, at, 0.02); this.src2.frequency.setTargetAtTime(pr * 1.006, at, 0.02);
      const peak = k * (0.5 + 0.5 * rnd()) * (this.left === 1 ? 0.7 : 1);
      this.env.gain.setTargetAtTime(peak, at, 0.014); this.env.gain.setTargetAtTime(peak * 0.15, at + dur * 0.55, 0.03);
      if (rnd() < 0.3) { this.cg.gain.setValueAtTime(0.0, at); this.cg.gain.linearRampToValueAtTime(0.35 * k, at + 0.006); this.cg.gain.setTargetAtTime(0, at + 0.008, 0.012); }
      this.next = at + dur + 0.01 + (rnd() < 0.18 ? 0.04 : 0);
      this.left--;
      if (this.left <= 0) { this.env.gain.setTargetAtTime(0, this.next - 0.02, 0.03); this.next += (0.25 + 0.9 * rnd()) / this.pace; }
    }
  }
  stop() { for (const n of this.nodes) { try { n.stop(); } catch { /* stopped */ } } }
}

// ───────── one-shots ─────────
export const SHOT = {
  /** A footstep on pavement: a heel's tick, the body's thump, never the same twice. o: { k, side (-1, 1), soft }. */
  footstep(S, dest, at, o = {}) {
    const k = (o.k ?? 1) * R(S, 0.7, 1.1), f = R(S, 0.8, 1.3), soft = o.soft ? 0.5 : 1;
    burst(S, dest, at, { f: 1500 * f, Q: 0.9, a: 0.001, d: 0.04, peak: 0.55 * k * soft, pan: (o.side || 0) * 0.1 });
    burst(S, dest, at, { type: 'highpass', f: 3200 * f, Q: 0.6, a: 0.0006, d: 0.012, peak: 0.22 * k * soft });
    tone(S, dest, at, { f: 125 * f, fEnd: 58, a: 0.002, d: 0.07, peak: 0.5 * k });
  },
  kick(S, dest, at, o = {}) {
    const k = o.k ?? 1; tone(S, dest, at, { f: o.f0 || 150, fEnd: 46, a: 0.002, d: 0.3, peak: 0.95 * k }); tone(S, dest, at, { f: 62, a: 0.004, d: 0.22, peak: 0.45 * k });
    burst(S, dest, at, { f: 2800, Q: 0.8, a: 0.0005, d: 0.01, peak: 0.25 * k });
  },
  bass(S, dest, at, o = {}) {
    const f = 440 * Math.pow(2, ((o.note ?? 43) - 69) / 12), dur = o.dur ?? 0.22, k = o.k ?? 1;
    for (const det of [-6, 6]) {
      const osc1 = S.ctx.createOscillator(), osc2 = S.ctx.createOscillator(), lp = biquad(S, 'lowpass', 1100, 3), g = gainNode(S, 0);
      osc1.type = 'sawtooth'; osc2.type = 'square'; osc1.frequency.value = f; osc2.frequency.value = f / 2; osc1.detune.value = det; osc2.detune.value = -det;
      lp.frequency.setValueAtTime(1200, at); lp.frequency.exponentialRampToValueAtTime(140, at + dur);
      env(g, at, 0.005, 0.28 * k, dur); osc1.connect(lp); osc2.connect(lp); lp.connect(g).connect(dest);
      osc1.start(at); osc2.start(at); osc1.stop(endOf(at, 0.005, dur)); osc2.stop(endOf(at, 0.005, dur));
    }
  },
  hat(S, dest, at, o = {}) { burst(S, dest, at, { type: 'highpass', f: 7500, Q: 0.7, a: 0.0008, d: o.open ? 0.12 : 0.035, peak: 0.16 * (o.k ?? 1) }); },
  clap(S, dest, at, o = {}) {
    const k = o.k ?? 1;
    for (let i = 0; i < 3; i++) burst(S, dest, at + i * 0.011, { f: 1500, Q: 1.3, a: 0.0008, d: 0.018, peak: 0.3 * k });
    burst(S, dest, at + 0.033, { f: 1300, Q: 1.1, a: 0.002, d: 0.14, peak: 0.28 * k });
  },
  /** A car's horn: two notes a third apart (never exactly the same pitch), a short blast or a long. o: { k, long }. */
  horn(S, dest, at, o = {}) {
    const root = R(S, 380, 460), dur = o.long ? R(S, 0.5, 0.9) : R(S, 0.11, 0.22), k = o.k ?? 1;
    for (const [mult, det] of [[1, 0], [1.26, 5], [2.0, -4]]) {
      const oscn = S.ctx.createOscillator(), g = gainNode(S, 0), bp = biquad(S, 'bandpass', 1100, 0.7); oscn.type = 'sawtooth'; oscn.frequency.value = root * mult; oscn.detune.value = det + R(S, -3, 3);
      g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(0.18 * k * (mult > 1.9 ? 0.4 : 1), at + 0.018); g.gain.setValueAtTime(0.18 * k * (mult > 1.9 ? 0.4 : 1), at + dur); g.gain.linearRampToValueAtTime(0, at + dur + 0.06);
      oscn.connect(bp).connect(g).connect(dest); oscn.start(at); oscn.stop(at + dur + 0.1);
    }
  },
  /** The bus's air brake / kneeling: a rush of air with a thunk. o: { k, dur }. */
  airBrake(S, dest, at, o = {}) {
    const k = o.k ?? 1, dur = o.dur ?? R(S, 0.9, 1.5);
    burst(S, dest, at, { f: 5200, fEnd: 2600, Q: 0.45, a: 0.012, d: dur, peak: 0.5 * k });
    burst(S, dest, at, { type: 'highpass', f: 7000, Q: 0.5, a: 0.02, d: dur * 0.6, peak: 0.12 * k });
    tone(S, dest, at + 0.01, { f: 84, fEnd: 52, a: 0.004, d: 0.14, peak: 0.55 * k });
  },
  /** A two-note door chime (a bell: partials a little out of tune, each fading at its own rate). */
  chime(S, dest, at, o = {}) {
    const k = o.k ?? 1;
    [[0, 988], [0.36, 784]].forEach(([dt, f]) => [[1, 1, 0.9], [2.76, 0.32, 0.45], [5.4, 0.12, 0.2]].forEach(([m, a, d]) => tone(S, dest, at + dt, { f: f * m * R(S, 0.998, 1.002), a: 0.003, d, peak: 0.22 * a * k })));
  },
  clink(S, dest, at, o = {}) {
    const f = R(S, 1900, 5200), k = (o.k ?? 1) * R(S, 0.5, 1);
    [[1, 1, 0.12], [2.76, 0.5, 0.07], [5.4, 0.25, 0.04], [8.9, 0.1, 0.025]].forEach(([m, a, d]) => { const ff = f * m * R(S, 0.99, 1.01); if (ff < 13000) tone(S, dest, at, { f: ff, a: 0.0008, d: d * R(S, 0.7, 1.6), peak: 0.16 * a * k }); });
    burst(S, dest, at, { type: 'highpass', f: 5000, a: 0.0004, d: 0.008, peak: 0.12 * k });
  },
  /** A stall's pots, plates and coins: a handful of clinks and a clunk over about half a second. */
  clatter(S, dest, at, o = {}) {
    const n = 3 + ((S.rnd() * 5) | 0), k = o.k ?? 1; let t = at;
    for (let i = 0; i < n; i++) { SHOT.clink(S, dest, t, { k: k * R(S, 0.5, 1) }); t += R(S, 0.03, 0.17); }
    burst(S, dest, at + R(S, 0, 0.1), { type: 'lowpass', f: 900, Q: 0.7, a: 0.002, d: 0.09, peak: 0.35 * k });
    tone(S, dest, at + R(S, 0, 0.12), { f: R(S, 180, 320), fEnd: 110, a: 0.002, d: 0.08, peak: 0.25 * k });
  },
  /** A metal clank: a few inharmonic partials struck, ringing 0.15 to 0.6 s, with a knock. */
  clank(S, dest, at, o = {}) {
    const f = R(S, 150, 520), k = o.k ?? 1;
    [[1, 1, 0.5], [2.4, 0.6, 0.32], [3.9, 0.4, 0.2], [5.6, 0.25, 0.12], [7.7, 0.12, 0.07]].forEach(([m, a, d]) => tone(S, dest, at, { f: f * m * R(S, 0.99, 1.01), a: 0.0008, d: d * R(S, 0.7, 1.5), peak: 0.3 * a * k }));
    burst(S, dest, at, { f: 1800, Q: 0.8, a: 0.0006, d: 0.02, peak: 0.4 * k });
  },
  /** The yard's press: a deep thud, the shed's ring, a clank a beat later. */
  press(S, dest, at, o = {}) {
    const k = o.k ?? 1;
    tone(S, dest, at, { f: 88, fEnd: 36, a: 0.004, d: 0.4, peak: 0.95 * k }); burst(S, dest, at, { type: 'lowpass', f: 520, Q: 0.7, a: 0.003, d: 0.28, peak: 0.6 * k });
    SHOT.clank(S, dest, at + R(S, 0.07, 0.14), { k: 0.55 * k });
  },
  steam(S, dest, at, o = {}) { const dur = R(S, 1.2, 2.6), k = o.k ?? 1; burst(S, dest, at, { f: 5600, fEnd: 2800, Q: 0.55, a: 0.18, d: dur, peak: 0.42 * k }); burst(S, dest, at, { type: 'highpass', f: 7500, a: 0.2, d: dur * 0.7, peak: 0.1 * k }); },
  /** A dog's barking: 2 to 4 barks, each a pitched pulse through two formants with a breathy attack, a little lower each time. */
  bark(S, dest, at, o = {}) {
    const n = 2 + ((S.rnd() * 3) | 0), k = o.k ?? 1, base = R(S, 280, 420); let t = at;
    for (let i = 0; i < n; i++) {
      const f = base * (1 - 0.06 * i), dur = R(S, 0.1, 0.16), vk = k * (1 - 0.1 * i);
      for (const [F, Q, gk] of [[650, 3, 1], [1450, 4, 0.55]]) {
        const s = S.ctx.createOscillator(), bp = biquad(S, 'bandpass', F * R(S, 0.92, 1.1), Q), g = gainNode(S, 0);
        s.type = 'sawtooth'; s.frequency.setValueAtTime(f * 1.25, t); s.frequency.exponentialRampToValueAtTime(f * 0.8, t + dur);
        g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.45 * vk * gk, t + 0.012); g.gain.setTargetAtTime(0, t + 0.03, dur * 0.4);
        s.connect(bp).connect(g).connect(dest); s.start(t); s.stop(t + dur * 2.5 + 0.1);
      }
      burst(S, dest, t, { f: 1100, Q: 0.8, a: 0.002, d: 0.06, peak: 0.35 * vk });
      t += R(S, 0.2, 0.34);
    }
  },
  /** A laugh: a run of 'ha's falling in pitch and fading. */
  laugh(S, dest, at, o = {}) {
    const n = 4 + ((S.rnd() * 4) | 0), k = o.k ?? 1, f0 = R(S, 200, 330); let t = at;
    for (let i = 0; i < n; i++) {
      const dur = R(S, 0.08, 0.12), f = f0 * (1 - 0.035 * i), vk = k * (1 - 0.1 * i);
      for (const [F, Q, gk] of [[760, 6, 1], [1250, 8, 0.6], [2500, 9, 0.25]]) {
        const s = S.ctx.createOscillator(), bp = biquad(S, 'bandpass', F * R(S, 0.95, 1.06), Q), g = gainNode(S, 0);
        s.type = 'sawtooth'; s.frequency.value = f * R(S, 0.97, 1.04);
        g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.4 * vk * gk, t + 0.01); g.gain.setTargetAtTime(0, t + 0.02, dur * 0.4);
        s.connect(bp).connect(g).connect(dest); s.start(t); s.stop(t + dur * 2.6 + 0.05);
      }
      burst(S, dest, t, { f: 2200, Q: 0.7, a: 0.003, d: 0.07, peak: 0.25 * vk });
      t += dur + R(S, 0.04, 0.09);
    }
  },
  /** The crossing's tick: a short woody beep (2.1 kHz with its octave a little out), and the click of the relay. */
  tick(S, dest, at, o = {}) {
    const k = o.k ?? 1; tone(S, dest, at, { f: 2100 * R(S, 0.99, 1.01), a: 0.0015, d: 0.035, peak: 0.35 * k }); tone(S, dest, at, { f: 4250, a: 0.001, d: 0.012, peak: 0.08 * k });
    burst(S, dest, at, { f: 3000, Q: 1, a: 0.0004, d: 0.006, peak: 0.15 * k });
  },
  /** A lamp's flicker: a few crackles. */
  crackle(S, dest, at, o = {}) { const n = 2 + ((S.rnd() * 4) | 0); for (let i = 0; i < n; i++) burst(S, dest, at + R(S, 0, 0.12), { f: R(S, 1500, 4000), Q: 0.8, a: 0.0004, d: 0.008, peak: 0.25 * (o.k ?? 1) }); },
  /** A raindrop on a surface: a tick and a small high plink, its pitch from the surface. */
  drip(S, dest, at, o = {}) {
    const k = (o.k ?? 1) * R(S, 0.3, 1), hard = S.rnd() < 0.35;
    burst(S, dest, at, { f: R(S, 2500, 7000), Q: 1.2, a: 0.0004, d: hard ? 0.02 : 0.012, peak: 0.3 * k, pan: R(S, -0.9, 0.9) });
    if (hard) tone(S, dest, at, { f: R(S, 1800, 4200), fEnd: R(S, 2500, 5200), a: 0.0005, d: 0.014, peak: 0.07 * k });
  },
  /** A gust of wind: a swell of band-passed noise rising and falling over a few seconds, its pitch sweeping up and down. */
  gust(S, dest, at, o = {}) {
    const k = o.k ?? 1, d = R(S, 1.8, 3.6);
    burst(S, dest, at, { kind: 'pink', f: R(S, 260, 420), fEnd: R(S, 650, 1100), Q: 0.7, a: d * 0.4, d, peak: 0.55 * k, pan: R(S, -0.4, 0.4), rate: R(S, 0.8, 1.2) });
    burst(S, dest, at + d * 0.2, { kind: 'brown', type: 'lowpass', f: 300, Q: 0.6, a: d * 0.35, d: d * 0.8, peak: 0.4 * k });
  },
  /** Thunder: a crack that fades into a long rumble (low brown noise swelling and rolling), the farther the duller and longer. o.far 0..1. */
  thunder(S, dest, at, o = {}) {
    const k = o.k ?? 1, far = o.far ?? 0.5, d = 2.4 + 3.6 * far;
    if (far < 0.4) burst(S, dest, at, { kind: 'white', type: 'bandpass', f: 2600, fEnd: 500, Q: 0.6, a: 0.002, d: 0.12, peak: 0.5 * k * (1 - far) });
    burst(S, dest, at + 0.02, { kind: 'brown', type: 'lowpass', f: 420 - 220 * far, fEnd: 70, Q: 0.7, a: 0.12 + 0.5 * far, d, peak: 1.3 * k });
    for (let i = 0; i < 3; i++) burst(S, dest, at + R(S, 0.4, d * 0.9), { kind: 'brown', type: 'lowpass', f: 220 - 100 * far, fEnd: 60, Q: 0.7, a: 0.3, d: d * 0.6, peak: 0.6 * k * (0.5 + 0.5 * S.rnd()) });
  },
  /** Joints in the monorail's rail: a 'tak' as a bogie passes. */
  rail(S, dest, at, o = {}) { const k = o.k ?? 1; burst(S, dest, at, { f: 900 * R(S, 0.9, 1.15), Q: 2, a: 0.001, d: 0.05, peak: 0.5 * k }); tone(S, dest, at, { f: 95, fEnd: 62, a: 0.002, d: 0.06, peak: 0.35 * k }); },
};

// ───────── the siren ─────────
/**
 * A siren on the move: two tones (hi-lo) or a wail, a horn's harsh edge, lasting `dur` s. Returns { out, stop(), setPitch(k) } (the caller moves it and stops it).
 */
export function siren(S, at, dur, { wail = S.rnd() < 0.5, base = R(S, 620, 760) } = {}) {
  const out = gainNode(S, 0), a = S.ctx.createOscillator(), b = S.ctx.createOscillator(), bp = biquad(S, 'bandpass', 1300, 0.55), lp = biquad(S, 'lowpass', 3200, 0.7);
  a.type = 'sawtooth'; b.type = 'square'; a.frequency.value = base; b.frequency.value = base * 1.003;
  const lfo = S.ctx.createOscillator(), lg = gainNode(S, 0); lfo.frequency.value = wail ? 0.28 : 0.9; lfo.type = wail ? 'sine' : 'square'; lg.gain.value = wail ? base * 0.42 : base * 0.22; lfo.connect(lg); lg.connect(a.frequency); lg.connect(b.frequency);
  const gs = gainNode(S, 0.5); a.connect(gs); b.connect(gs); gs.connect(bp).connect(lp).connect(out);
  out.gain.setValueAtTime(0, at); out.gain.linearRampToValueAtTime(1, at + Math.min(1.5, dur * 0.25)); out.gain.setValueAtTime(1, at + dur * 0.7); out.gain.linearRampToValueAtTime(0, at + dur);
  for (const o of [a, b, lfo]) { o.start(at); o.stop(at + dur + 0.05); }
  return { out, nodes: [a, b, lfo], base, wail };
}
void clamp;
