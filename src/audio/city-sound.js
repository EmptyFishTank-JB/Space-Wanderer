// The sound of a city (job 4 of "cities that feel alive"): the Web Audio half. city-ear.js reads the city's simulation and says what is to be heard; this builds the graph and plays it.
//
//   beds        the distant roar (sub-heavy, filtered, slow: all there is from a few km up), the traffic's wash, the crowd's murmur (talkers babbling in formants), the signs' and holograms' hum,
//               the yard's machinery, the housing's quiet and a TV through a wall, a club's bass bleeding through doors at night, rain. Faded by the district under the ear (a crossfade over the
//               block map) and the hour, and by height: nothing from orbit, the street's detail only near the ground.
//   voices      the point sources of the sim, a pool of 24 at most, each through an air-absorption lowpass, a distance gain, a panner (HRTF for the near pools) and a reverb send: passing cars (their
//               speeds, doppler, tires and whine, horns when a queue stands), buses (air brakes, door chime at the stops of their timetable), the monorail, the sky lanes and the blimps, people (babble,
//               footsteps, laughter), clubs' doors at night, lamps' buzz, the crossing's tick. Voices follow the sim's entities by id and keep them unless a clearly louder one comes.
//   space       two convolution reverbs made from generated impulse responses (a street canyon's flutter between the facades; a plaza's wider bounce), crossfaded and sent by how enclosed the street is.
//   the mix     everything through a glue compressor, a limiter and a soft ceiling, then into the AMBIENCE channel of the flight's sound (volume.js), under its slider; the music is ducked a little in dense streets.
// update(frame, dt) takes a frame as city-ear.js describes; with no frame (no city near) it fades and disconnects, and then costs nothing.
import { makeKit, noiseSrc, wander, biquad, osc, glide, Talker, SHOT, siren } from './city-synth.js';
import { EAR, CityEar, assign, ratesOf, eventsBetween, clubClock, clubSteps, doorOpen, doppler, distGain, absorbHz, occlusion, canyonIR, H } from './city-ear.js';
import { thunderBetween } from '../city/conditions.js';

/** The levels of the layers (linear, before the mix's limiter); the numbers were set by rendering scenes and measuring them (tools/city-sound-render.mjs). */
export const CITY_LEVELS = {
  master: 0.7,
  roar: 0.02, traffic: 0.20, crowd: 0.55, hum: 0.03, yard: 0.30, room: 0.10, tv: 0.10, bleed: 0.08, rain: 0.11, wind: 0.16,
  car: 0.3, ped: 0.8, bus: 1.0, rail: 1.0, air: 0.25, club: 0.9, fixed: 1.2, amb: 0.35,
};
const LOOK = 0.2; // how far ahead (s) the beats and events are scheduled
const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
const smooth = (u) => { u = clamp(u); return u * u * (3 - 2 * u); };

export class CitySound {
  /** ctx: an AudioContext (or an Offline one); out: where it plays (the ambience bus); opts: { rnd, levels, hrtf: false for equal power panning only }. */
  constructor(ctx, out, opts = {}) {
    this.ctx = ctx; this.out = out; this.rnd = opts.rnd || Math.random; this.L = { ...CITY_LEVELS, ...(opts.levels || {}) };
    this.S = makeKit(ctx, this.rnd); this.ears = new WeakMap(); this.acc = 1; this.lastFrame = null; this.prevPicks = new Map(); this.connected = false; this.idleFor = 0;
    this.info = { voices: 0, active: false, beds: null, duck: 0, shots: 0 }; this.clocks = new Map(); this.lastT = null; this.evT = null; this.ambBusy = []; this.lv = null; this.hrtf = opts.hrtf !== false;
    this.build();
  }
  // ───────── the graph ─────────
  build() {
    const { ctx, S, L } = this;
    this.root = ctx.createGain(); this.root.gain.value = 0; // (the whole city's gain: faded in and out)
    this.bedBus = ctx.createGain(); this.voiceBus = ctx.createGain(); this.revBus = ctx.createGain();
    this.sum = ctx.createGain(); this.cabin = biquad(S, 'lowpass', 20000, 0.5);
    for (const n of [this.bedBus, this.voiceBus, this.revBus]) n.connect(this.sum);
    this.sum.connect(this.cabin);
    const comp = (o) => { const c = ctx.createDynamicsCompressor(); for (const [k, v] of Object.entries(o)) c[k].value = v; return c; };
    this.glue = comp({ threshold: -26, knee: 14, ratio: 2.5, attack: 0.02, release: 0.35 }); this.limiter = comp({ threshold: -3, knee: 4, ratio: 20, attack: 0.004, release: 0.18 });
    const clip = ctx.createWaveShaper(), n = 2048, cv = new Float32Array(n); for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1, a = Math.abs(x); cv[i] = Math.sign(x) * (a <= 0.8 ? a : 0.8 + 0.17 * Math.tanh((a - 0.8) / 0.17)); } clip.curve = cv;
    this.trim = ctx.createGain(); this.trim.gain.value = L.master;
    this.cabin.connect(this.glue).connect(this.limiter).connect(clip).connect(this.trim).connect(this.root);
    // the reverbs: a street canyon's and a plaza's, from generated impulses
    this.revIn = ctx.createGain(); this.revWet = ctx.createGain(); this.revWet.gain.value = 0;
    this.rev = [{ w: 18, h: 90, s: 1.8, wall: 0.76 }, { w: 44, h: 30, s: 2.3, wall: 0.6 }].map((p) => {
      const c = ctx.createConvolver(), ir = canyonIR(ctx.sampleRate, { width: p.w, height: p.h, seconds: p.s, wall: p.wall }, this.rnd), buf = ctx.createBuffer(2, ir.L.length, ctx.sampleRate);
      buf.copyToChannel(ir.L, 0); buf.copyToChannel(ir.R, 1); c.buffer = buf; const g = ctx.createGain(); g.gain.value = 0; this.revIn.connect(c); c.connect(g).connect(this.revWet); return { c, g };
    });
    this.revWet.connect(this.revBus);
    this.buildBeds(); this.buildWind(); this.buildVoices();
  }
  /** A bed's lowpass'd, leveled chain helper: noise -> [filters] -> gain -> dest. Returns the gain node. */
  chain(kind, filters, dest, level = 1, rate = 1) {
    const S = this.S, src = noiseSrc(S, kind, rate); let n = src;
    for (const [type, f, Q] of filters) { const b = biquad(S, type, f, Q); n.connect(b); n = b; }
    const g = this.ctx.createGain(); g.gain.value = level; n.connect(g).connect(dest); return g;
  }
  buildBeds() {
    const { ctx, S } = this, B = (this.B = {});
    const bed = (name) => { const g = ctx.createGain(); g.gain.value = 0; g.connect(this.bedBus); B[name] = { out: g }; return B[name]; };
    // the roar: sub-heavy, filtered, slow: brown noise under a lowpass, narrow bands of noise near 40 and 55 Hz (a throb, never a tone), a rumble and a wash
    { const r = bed('roar'), lp = biquad(S, 'lowpass', 160, 0.6); lp.connect(r.out); r.lp = lp;
      const parts = [['brown', [['lowpass', 120, 0.7]], 0.5, 0.12], ['brown', [['bandpass', 41, 8]], 2.2, 0.08], ['brown', [['bandpass', 56, 7]], 2.0, 0.11], ['pink', [['bandpass', 190, 0.7]], 1.7, 0.17], ['pink', [['bandpass', 430, 0.6]], 1.6, 0.23], ['pink', [['bandpass', 900, 0.8]], 0.8, 0.3]];
      for (const [k, f, lv, wr] of parts) { const g = this.chain(k, f, lp, lv); wander(S, g.gain, lv * 0.35, wr); } }
    // the traffic's wash: the road noise of many cars passing, swelling and ebbing
    { const r = bed('traffic'), lp = biquad(S, 'lowpass', 3600, 0.5); lp.connect(r.out); r.lp = lp;
      for (const [f, Q, lv, wr] of [[260, 0.5, 1.0, 0.09], [700, 0.6, 0.85, 0.15], [1800, 0.7, 0.4, 0.22], [3600, 0.8, 0.12, 0.3]]) { const g = this.chain('pink', [['bandpass', f, Q]], lp, lv); wander(S, g.gain, lv * 0.55, wr); } }
    // the crowd: six talkers in a stereo spread, with a body of pink noise round 700 Hz
    { const r = bed('crowd'), lp = biquad(S, 'lowpass', 3800, 0.5), tl = []; lp.connect(r.out); r.lp = lp; r.talkers = tl;
      for (let i = 0; i < 6; i++) { const t = new Talker(S), p = ctx.createStereoPanner(); p.pan.value = (i / 5) * 1.7 - 0.85; t.out.gain.value = 0.34; t.out.connect(p).connect(lp); tl.push(t); }
      const g = this.chain('pink', [['bandpass', 720, 0.45]], lp, 0.34); wander(S, g.gain, 0.18, 0.12); }
    // the hum of signs and holograms: transformer harmonics as narrow bands of noise (alive, not a sine), a flicker, a little hiss
    { const r = bed('hum'), lp = biquad(S, 'lowpass', 6000, 0.5); lp.connect(r.out);
      for (const [f, Q, lv] of [[100, 16, 1.0], [200, 14, 0.7], [300, 12, 0.4], [500, 10, 0.18], [1200, 6, 0.06]]) { const g = this.chain('pink', [['bandpass', f, Q]], lp, lv * 5); wander(S, g.gain, lv * 2.2, 0.35 + f * 0.0004); }
      const h = this.chain('white', [['highpass', 5200, 0.7]], lp, 0.03); wander(S, h.gain, 0.02, 0.5); }
    // the yard: machinery: low resonances of noise, a motor's grind, a compressor's pump
    { const r = bed('yard'), lp = biquad(S, 'lowpass', 2600, 0.5); lp.connect(r.out);
      for (const [k, f, Q, lv, wr] of [['brown', 58, 6, 2.0, 0.1], ['brown', 115, 5, 1.6, 0.14], ['pink', 250, 2.5, 1.3, 0.18], ['pink', 640, 1.8, 0.7, 0.25], ['pink', 1500, 1.4, 0.3, 0.3]]) { const g = this.chain(k, [['bandpass', f, Q]], lp, lv); wander(S, g.gain, lv * 0.5, wr); } }
    // the quiet of the streets: far fans and ducts
    { const r = bed('room'), lp = biquad(S, 'lowpass', 1500, 0.5); lp.connect(r.out);
      for (const [k, f, Q, lv, wr] of [['pink', 140, 0.8, 1.2, 0.06], ['pink', 380, 1.2, 0.8, 0.1], ['brown', 62, 5, 0.9, 0.08], ['pink', 1100, 3, 0.25, 0.14]]) { const g = this.chain(k, [['bandpass', f, Q]], lp, lv); wander(S, g.gain, lv * 0.4, wr); } }
    // a TV and a radio through walls: two talkers and a bass pattern, all lowpassed hard; the beat is scheduled in update()
    { const r = bed('tv'), wall = biquad(S, 'lowpass', 780, 0.6), hp = biquad(S, 'highpass', 90, 0.6); wall.connect(hp).connect(r.out); r.wall = wall; r.talkers = [];
      for (let i = 0; i < 2; i++) { const t = new Talker(S, { pace: 0.7 + 0.2 * i }), p = ctx.createStereoPanner(); p.pan.value = i ? 0.5 : -0.4; t.out.gain.value = 1.3; t.out.connect(p).connect(wall); r.talkers.push(t); }
      r.music = ctx.createGain(); r.music.gain.value = 0.45; r.music.connect(wall); }
    // a club's bass bleeding through doors, far and many (kick and bass only, never bright)
    { const r = bed('bleed'), lp = biquad(S, 'lowpass', 240, 0.8); lp.connect(r.out); r.in = lp; r.lp = lp; }
    // rain on surfaces: the sheet's hiss, the patter, a low drum on the roofs; the drops are scheduled in update()
    { const r = bed('rain'), lp = biquad(S, 'lowpass', 9000, 0.5); lp.connect(r.out); r.in = lp;
      for (const [k, type, f, Q, lv, wr] of [['white', 'highpass', 1800, 0.6, 1.0, 0.2], ['pink', 'bandpass', 3400, 0.9, 1.3, 0.17], ['pink', 'bandpass', 900, 0.6, 0.5, 0.12], ['brown', 'lowpass', 220, 0.7, 0.3, 0.08]]) { const g = this.chain(k, [[type, f, Q]], lp, lv); wander(S, g.gain, lv * 0.3, wr); } }
  }
  buildWind() {
    const { S } = this, B = this.B, g = this.ctx.createGain(); g.gain.value = 0; g.connect(this.bedBus); B.wind = { out: g };
    const lp = biquad(S, 'lowpass', 2200, 0.5); lp.connect(g); B.wind.in = lp;
    for (const [k, type, f, Q, lv, wr] of [['pink', 'bandpass', 320, 0.5, 1.0, 0.12], ['pink', 'bandpass', 900, 0.8, 0.5, 0.2], ['brown', 'lowpass', 140, 0.7, 0.8, 0.07]]) { const n = this.chain(k, [[type, f, Q]], lp, lv); wander(S, n.gain, lv * 0.5, wr); }
  }
  buildVoices() {
    const P = EAR.POOL, hr = this.hrtf; this.voices = [];
    for (const kind of Object.keys(P)) for (let s = 0; s < P[kind]; s++) this.voices.push(new Voice(this, kind, s, hr));
    this.byKind = {}; for (const v of this.voices) (this.byKind[v.kind] ||= []).push(v);
  }
  // ───────── per frame ─────────
  /** Move the city's sound on to a frame (null: no city near). dt: seconds since the last call (the rate is held to EAR.HZ). */
  update(fr, dt = 1 / 60) {
    this.acc += dt; if (this.acc < 1 / EAR.HZ && fr) return; const step = this.acc; this.acc = 0;
    const now = this.ctx.currentTime;
    if (!fr || !fr.plan || fr.e[2] > 60000) { this.fade(now, step); return; }
    let ear = this.ears.get(fr.plan); if (!ear) { ear = new CityEar(fr.plan); this.ears.set(fr.plan, ear); }
    const r = ear.read(fr), b = r.beds;
    if (b.roar < 0.002 && b.mid < 0.01 && b.street < 0.01) { this.fade(now, step); return; } // (from orbit, or far from the city: nothing)
    this.idleFor = 0; this.wake(now);
    const L = this.L, tc = 0.35;
    // listener's velocity (for the doppler shift): from its own motion
    const pe = this.lastE, evel = pe && step < 1 ? [(fr.e[0] - pe[0]) / step, (fr.e[1] - pe[1]) / step, (fr.e[2] - pe[2]) / step] : [0, 0, 0]; this.lastE = fr.e.slice();
    this.fr = fr; this.evel = evel; this.canyon = r.canyon; this.budget = EAR.MAX_ONESHOTS; this.t0 = fr.t; this.a0 = now;
    // the cabin (a closed cockpit muffles the city, the voices too)
    glide(this.cabin.frequency, fr.cabin ? 1000 : 20000, now, 0.25); glide(this.trim.gain, L.master * (fr.cabin ? 0.55 : 1), now, 0.25);
    glide(this.root.gain, 1, now, 0.5);
    // the reverb: how wet the street is, plaza or canyon
    glide(this.revWet.gain, r.canyon.wet * 1.6 * (1 - 0.8 * clamp(fr.e[2] / 600)), now, 0.3); glide(this.rev[0].g.gain, 1 - r.canyon.plaza, now, 0.4); glide(this.rev[1].g.gain, r.canyon.plaza, now, 0.4);
    this.setBeds(b, now, tc);
    this.beats(r, fr, now);
    this.shots(ear, r, fr, now);
    this.voicesFor(r, fr, now);
    this.info = { voices: this.voices.filter((v) => v.on).length, active: true, beds: b, duck: r.duck, shots: EAR.MAX_ONESHOTS - this.budget, canyon: r.canyon, byKind: Object.fromEntries(Object.entries(this.byKind).map(([k, vs]) => [k, vs.filter((v) => v.on).length])) };
    this.lastT = fr.t;
  }
  wake(now) { if (!this.connected) { this.root.connect(this.out); this.connected = true; } void now; }
  fade(now, step) {
    if (!this.connected) { this.info = { voices: 0, active: false, beds: null, duck: 0, shots: 0 }; return; }
    glide(this.root.gain, 0, now, 0.4); this.idleFor += step;
    if (this.idleFor > 2.5) { // (silent for a while: out of the graph, so nothing is computed)
      try { this.root.disconnect(); } catch { /* gone */ } this.connected = false; for (const v of this.voices) v.release(); this.lastT = null; this.lastE = null; this.prevPicks.clear();
    }
    this.info = { voices: 0, active: false, beds: null, duck: 0, shots: 0 };
  }
  setBeds(b, now, tc) {
    const L = this.L, B = this.B, g = (n, v) => glide(B[n].out.gain, v, now, tc);
    g('roar', b.roar * L.roar); glide(B.roar.lp.frequency, b.roarHz, now, 0.8);
    g('traffic', b.traffic * L.traffic); glide(B.traffic.lp.frequency, 900 + 2700 * b.street, now, 0.6);
    g('crowd', b.crowd * L.crowd); glide(B.crowd.lp.frequency, 1500 + 2500 * b.street, now, 0.6);
    g('hum', b.hum * L.hum); g('yard', b.yard * L.yard);
    g('room', b.room * L.room); g('tv', b.tv * L.tv); g('bleed', b.bleed * L.bleed); g('rain', b.rain * L.rain); g('wind', b.wind * L.wind); glide(B.wind.in.frequency, 900 + 1900 * b.wind, now, 0.8);
    glide(B.rain.in.frequency, 9000 - 4500 * (1 - b.street), now, 0.5);
    // the talkers: schedule their syllables (the crowd's number by its level)
    const until = now + LOOK;
    B.crowd.talkers.forEach((t, i) => t.tick(now, until, b.crowd > 0.01 ? clamp(b.crowd * 3 - i * 0.12 + 0.2, 0, 1) * (0.45 + 0.1 * (i % 3)) : 0));
  }
  // beats: the clubs' bleed and the TV's music, on clocks of their own
  beats(r, fr, now) {
    const b = r.beds, hi = fr.t + LOOK; let lo = this.lastT == null ? fr.t : this.lastT + LOOK; if (hi - lo > 1) lo = hi - LOOK; if (hi <= lo) return;
    const at = (t) => now + (t - fr.t);
    if (b.bleed * this.L.bleed > 0.003) {
      const clk = this.clock('bleed'); for (const { at: t, i } of clubSteps(clk, lo, hi)) this.step(clk, i, at(t), this.B.bleed.in, 0.8, true);
    }
    if (b.tv * this.L.tv > 0.003) {
      const clk = this.clock('tv', 86 + (fr.plan.seed ? 0 : 0)); for (const { at: t, i } of clubSteps(clk, lo, hi)) this.step(clk, i, at(t), this.B.tv.music, 0.45, false);
      // (the TV's voices: speech with a pause now and then)
      const up = now + LOOK; this.B.tv.talkers.forEach((t, k) => t.tick(now, up, (0.5 + 0.2 * k) * (H(7, k, Math.floor(fr.t / 7)) < 0.65 ? 1 : 0)));
    }
  }
  clock(id, bpm) { let c = this.clocks.get(id); if (!c) { c = clubClock(String(this.fr ? this.fr.plan.seed : 'x'), id); if (bpm) { c.bpm = bpm; c.step = 60 / bpm / 4; } this.clocks.set(id, c); } return c; }
  /** One 16th of a club's pattern: four on the floor, an offbeat bass on a four-bar line, a clap on 2 and 4, hats (a muffled bleed has the kick and bass only). */
  step(clk, i, at, dest, k, bleed) {
    if (this.budget <= 0) return; const s = ((i % 16) + 16) % 16, bar = Math.floor(i / 16), S = this.S, line = [0, 0, 5, 3][bar % 4];
    if (s % 4 === 0) { SHOT.kick(S, dest, at, { k }); this.budget--; }
    if (s % 4 === 2) { SHOT.bass(S, dest, at, { note: clk.root + line + (bar % 8 > 3 && s === 14 ? 7 : 0), dur: 0.2, k }); this.budget--; }
    if (!bleed && (s === 4 || s === 12)) { SHOT.clap(S, dest, at, { k: k * 0.5 }); this.budget--; }
    if (!bleed && s % 2 === 0 && s % 4 !== 0) { SHOT.hat(S, dest, at, { k: k * 0.5, open: s === 10 }); this.budget--; }
  }
  // events from the clock: stalls, the yard, sirens, dogs, far horns, laughter, rain
  shots(ear, r, fr, now) {
    const b = r.beds, hi = fr.t + LOOK; let lo = this.evT == null ? fr.t : this.evT; this.evT = hi; if (hi - lo > 1) lo = hi - LOOK; if (hi <= lo) return;
    const evs = eventsBetween(ear.seedN, ratesOf(b), lo, hi), at = (t) => Math.max(now + 0.005, now + (t - fr.t)), S = this.S;
    this.thunder(fr, now, lo, hi);
    for (const ev of evs) {
      if (this.budget <= 0) break;
      const t = at(ev.at), pick = (list, n = 3) => list.length ? list[Math.min(list.length - 1, Math.floor(ev.r * Math.min(n, list.length)))] : null;
      const ring = (d0, d1, h = 1.5) => { const a = ev.r * 6.2832 * 7, d = d0 + (d1 - d0) * ((ev.r * 13) % 1); return [fr.e[0] + Math.cos(a) * d, fr.e[1] + Math.sin(a) * d, h]; };
      switch (ev.stream) {
        case 'clatter': { const f = ear.folk, st = f && f.steam.map((s) => ({ ...s, d: Math.hypot(s.x - fr.e[0], s.y - fr.e[1]) })).sort((p, q) => p.d - q.d), s = st && pick(st); this.ambient(s ? [s.x, s.y, 1.4] : ring(12, 60), t, 'clatter', { k: 1 }); break; }
        case 'press': this.ambient(this.yardPoint(fr, ev), t, 'press', { k: 1 }); break;
        case 'clank': this.ambient(this.yardPoint(fr, ev), t, 'clank', { k: 0.9 }); break;
        case 'steam': this.ambient(this.yardPoint(fr, ev), t, 'steam', { k: 0.9 }); break;
        case 'siren': this.siren(fr, t, ev); break;
        case 'dog': this.ambient(ring(40, 180, 2), t, 'bark', { k: 1 }); break;
        case 'honk': this.ambient(ring(30, 170, 1), t, 'horn', { k: 0.9, long: ev.r > 0.8 }); break;
        case 'laugh': { const p = pick(ear.folk ? ear.folk.figs.filter((q) => q.pose === 'talk' || q.role === 'club') : []); this.ambient(p ? [p.x, p.y, 1.6] : ring(15, 70, 1.6), t, 'laugh', { k: 0.8 }); break; }
        case 'drip': SHOT.drip(S, this.B.rain.in, t, { k: 1 }); this.budget--; break;
        case 'splash': this.ambient(ring(2, 16, 0.3 + 2 * (ev.r * 5 % 1)), t, 'splash', { k: 1.4 }); break;
        case 'gust': SHOT.gust(S, this.B.wind.in, t, { k: 0.5 + 0.5 * b.wind }); this.budget -= 2; break;
        default: break;
      }
    }
  }
  /** Thunder of the storm's bolts (conditions.js: the same bolts the picture flashes with), arriving after the flash by the sound's travel: at a place in the bolt's direction, as loud and as long as it is near. */
  thunder(fr, now, lo, hi) {
    const c = fr.cond; if (!c || !(c.storm > 0.15)) return;
    for (const b of thunderBetween(c.seed, lo, hi, c.storm)) {
      if (this.budget <= 2) break;
      const a = (b.at * 7.31) % 6.283, d = Math.min(520, b.dist), far = Math.min(1, b.dist / 4500), t = Math.max(now + 0.005, now + (b.at - fr.t));
      this.ambient([fr.e[0] + Math.cos(a) * d, fr.e[1] + Math.sin(a) * d, 90], t, 'thunder', { k: b.k * (1.5 - far), far });
    }
  }
  /** A point in the yard (the yard's blocks nearest the ear, one chosen by the event's draw), or a ring point when there are none. */
  yardPoint(fr, ev) {
    const plan = fr.plan, yb = (plan._yardBlocks ||= plan.recs.filter((r) => r.dist === 2).map((r) => [r.x, r.y, r.h]));
    if (!yb.length) return [fr.e[0] + 60, fr.e[1], 3];
    const near = yb.map((p) => ({ p, d: Math.hypot(p[0] - fr.e[0], p[1] - fr.e[1]) })).sort((a, b) => a.d - b.d).slice(0, 6), n = near[Math.min(near.length - 1, Math.floor(ev.r * near.length))].p;
    return [n[0], n[1], 2 + Math.min(10, n[2] * 0.3)];
  }
  /** A one-shot at a place: through a free ambient voice (none free: dropped; the cap holds). */
  ambient(pos, at, what, o) {
    const v = this.byKind.amb.find((q) => q.busyUntil < this.ctx.currentTime); if (!v) return;
    v.claim(this, `amb:${what}`, pos); v.busyUntil = at + (what === 'steam' ? 3.2 : what === 'press' ? 1.2 : what === 'bark' ? 1.4 : what === 'laugh' ? 1.2 : what === 'thunder' ? 7 : 1);
    const S = this.S, f = { clatter: SHOT.clatter, press: SHOT.press, clank: SHOT.clank, steam: SHOT.steam, bark: SHOT.bark, horn: SHOT.horn, laugh: SHOT.laugh, splash: SHOT.drip, thunder: SHOT.thunder }[what]; if (f) f(S, v.in, at, o);
    this.budget -= 2;
  }
  /** A siren passing at 100 to 450 m, along a line through the neighbourhood, for 8 to 16 s. */
  siren(fr, at, ev) {
    const v = this.byKind.amb.find((q) => q.busyUntil < this.ctx.currentTime); if (!v) return;
    const dur = 8 + 8 * ((ev.r * 7) % 1), a = ev.r * 6.2832 * 3, off = 120 + 330 * ((ev.r * 11) % 1), sp = 14 + 10 * ((ev.r * 5) % 1);
    const cx = fr.e[0] + Math.cos(a) * off, cy = fr.e[1] + Math.sin(a) * off, dx = -Math.sin(a), dy = Math.cos(a), dir = ev.r > 0.5 ? 1 : -1;
    v.claim(this, 'amb:siren', [cx, cy, 1.5]); v.busyUntil = at + dur + 0.5;
    const sir = siren(this.S, at, dur, { wail: ev.r < 0.5 }); sir.out.connect(v.in);
    const s0 = -dir * sp * dur / 2; v.path = { t0: fr.t + (at - this.a0), dur, from: [cx + dx * s0, cy + dy * s0], vel: [dx * dir * sp, dy * dir * sp], sir };
    this.budget -= 3;
  }
  voicesFor(r, fr, now) {
    const { picks } = assign(r.cand, this.prevPicks), active = new Set();
    this.prevPicks = new Map(picks.map((p) => [`${p.kind}:${p.slot}`, p.cand.id]));
    for (const p of picks) { const v = this.byKind[p.kind][p.slot]; active.add(v); v.drive(this, p.cand, r, fr, now); }
    // the ambient voices carrying a one-shot or a siren are driven by their own path
    for (const v of this.byKind.amb) { if (v.path) v.drivePath(this, fr, r, now); else if (v.busyUntil >= now) { active.add(v); v.drive(this, null, r, fr, now); } else v.release(); }
    for (const v of this.voices) if (v.kind !== 'amb' && !active.has(v)) v.release();
  }
  /** Stop everything and leave the graph. */
  dispose() { try { this.root.disconnect(); } catch { /* gone */ } this.connected = false; }
}

// ───────── a voice ─────────
class Voice {
  constructor(sys, kind, slot, hrtf) {
    const { ctx, S } = sys; this.sys = sys; this.kind = kind; this.slot = slot; this.on = false; this.cand = null; this.busyUntil = 0; this.path = null; this.pos = [0, 0, 0]; this.last = null; this.lastAt = 0;
    this.in = ctx.createGain(); this.lp = biquad(S, 'lowpass', 18000, 0.45); this.occ = biquad(S, 'lowpass', 20000, 0.5); this.g = ctx.createGain(); this.g.gain.value = 0; this.send = ctx.createGain(); this.send.gain.value = 0;
    this.pan = ctx.createPanner(); this.pan.panningModel = hrtf && kind !== 'rail' && kind !== 'amb' && !(kind === 'car' && slot >= 3) ? 'HRTF' : 'equalpower'; this.pan.distanceModel = 'linear'; this.pan.refDistance = 1; this.pan.maxDistance = 1e6; this.pan.rolloffFactor = 0;
    this.in.connect(this.lp).connect(this.occ); this.chainOut = [this.occ];
    this.kit = KITS[kind] ? KITS[kind](sys, this) : null; this.shotAt = 0; this.stepSeen = null; this.wired = false;
  }
  wire(on) {
    const s = this.sys;
    if (on && !this.wired) { this.occ.connect(this.g); this.occ.connect(this.send); this.g.connect(this.pan); this.pan.connect(s.voiceBus); this.send.connect(s.revIn); this.wired = true; }
    if (!on && this.wired) { this.occ.disconnect(); this.g.disconnect(); this.pan.disconnect(); this.send.disconnect(); this.wired = false; }
  }
  claim(sys, id, pos) { this.wire(true); this.on = true; this.id = id; this.pos = pos; }
  release() { if (!this.on && !this.wired) return; this.on = false; this.cand = null; this.last = null; if (this.path) { for (const n of this.path.sir.nodes) { try { n.stop(); } catch { /* stopped */ } } this.path = null; } if (this.kit && this.kit.idle) this.kit.idle(); this.wire(false); }
  /** Place the voice (rel: the source's place against the ear, in the ear's axes), with its level and its lowpass. */
  place(sys, p, fr, r, now, ref, level, extraLp = 20000, wet = 1) {
    const e = fr.e, dx = p[0] - e[0], dy = p[1] - e[1], dz = p[2] - e[2], d = Math.hypot(dx, dy, dz), f = fr.f, rr = fr.r, u = fr.u;
    const rel = [dx * rr[0] + dy * rr[1] + dz * rr[2], dx * u[0] + dy * u[1] + dz * u[2], -(dx * f[0] + dy * f[1] + dz * f[2])];
    const occ = occlusion(e[0], e[1], e[2], p[0], p[1], p[2], r.canyon.roofs ? Math.max(18, r.canyon.roofs) : 30);
    const gn = distGain(d, ref) * level * (1 - 0.55 * occ), hz = Math.min(extraLp, absorbHz(d) * (1 - 0.72 * occ));
    for (const [prm, v] of [[this.pan.positionX, rel[0]], [this.pan.positionY, rel[1]], [this.pan.positionZ, rel[2]]]) glide(prm, v, now, 0.04);
    glide(this.g.gain, gn, now, 0.06); glide(this.lp.frequency, Math.max(200, hz), now, 0.08);
    glide(this.send.gain, gn * (0.3 + 0.7 * smooth(d / 55)) * wet, now, 0.1);
    return { d, rel, occ, gn };
  }
  velOf(p, now) { // (velocity by finite difference of what the sim says: for the doppler)
    const l = this.last, dt = now - this.lastAt; this.last = p.slice(); this.lastAt = now;
    return l && dt > 0.01 && dt < 0.5 ? [(p[0] - l[0]) / dt, (p[1] - l[1]) / dt, (p[2] - l[2]) / dt] : [0, 0, 0];
  }
  drive(sys, c, r, fr, now) {
    if (!this.wired) this.wire(true);
    this.on = true;
    if (!c) { // an ambient one-shot's voice: stays where it was put
      this.place(sys, this.pos, fr, r, now, EAR.REF.amb, sys.L.amb); return;
    }
    const p = [c.x, c.y, c.z]; this.cand = c; this.pos = p;
    const vel = c.vx !== undefined ? [c.vx, c.vy, 0] : this.velOf(p, now), dop = doppler(p, vel, fr.e, sys.evel);
    const level = sys.L[c.kind === 'blimp' || c.kind === 'shuttle' || c.kind === 'flyer' ? 'air' : c.kind === 'lamp' || c.kind === 'signal' || c.kind === 'dog' ? 'fixed' : c.kind];
    let lpMax = 20000, wet = 1; if (c.kind === 'club') { lpMax = doorOpen('door', c.slot, fr.t) ? 1500 : 320; }
    const pl = this.place(sys, p, fr, r, now, c.ref, level * (c.level ?? 1), lpMax, wet);
    if (this.kit && this.kit.update) this.kit.update(sys, this, c, pl, dop, now, fr, r);
  }
  /** The voice of a moving ambient (a siren): its place from the path's line at the clock. */
  drivePath(sys, fr, r, now) {
    const P = this.path, u = fr.t - P.t0; if (u > P.dur + 0.3) { this.release(); return; }
    this.pos = [P.from[0] + P.vel[0] * u, P.from[1] + P.vel[1] * u, 1.5]; this.wire(true); this.on = true;
    const dop = doppler(this.pos, [P.vel[0], P.vel[1], 0], fr.e, sys.evel);
    P.sir.nodes.slice(0, 2).forEach((o) => glide(o.frequency, P.sir.base * dop * (P.sir.wail ? 1 : 1), now, 0.08));
    const d = Math.hypot(this.pos[0] - fr.e[0], this.pos[1] - fr.e[1]);
    this.place(sys, this.pos, fr, r, now, 40, sys.L.amb * 0.55 * (1 + 0.0 * d));
  }
}

// ───────── what each kind of voice is made of ─────────
const KITS = {
  car(sys, v) {
    const { ctx, S } = sys, tire = noiseSrc(S, 'pink'), tbp = biquad(S, 'bandpass', 900, 0.9), tg = ctx.createGain(); tire.connect(tbp).connect(tg).connect(v.in); tg.gain.value = 0;
    const hiss = noiseSrc(S, 'white'), hhp = biquad(S, 'highpass', 3500, 0.6), hg = ctx.createGain(); hiss.connect(hhp).connect(hg).connect(v.in); hg.gain.value = 0;
    const w1 = osc(S, 'sawtooth', 200), w2 = osc(S, 'sawtooth', 201), w3 = osc(S, 'triangle', 100), wl = biquad(S, 'lowpass', 900, 0.8), wg = ctx.createGain(); wg.gain.value = 0;
    for (const o of [w1, w2, w3]) o.connect(wl); wl.connect(wg).connect(v.in); wander(S, w1.detune, 14, 3);
    const rum = noiseSrc(S, 'brown'), rl = biquad(S, 'lowpass', 190, 0.7), rg = ctx.createGain(); rum.connect(rl).connect(rg).connect(v.in); rg.gain.value = 0;
    let lastHorn = -9;
    return {
      update(sys2, vo, c, pl, dop, now, fr) {
        const sp = c.v, k = clamp(sp / 13), big = c.type === 'truck' ? 1 : c.type === 'van' ? 0.5 : 0.15;
        glide(tg.gain, 0.5 * Math.pow(k, 1.25) * (0.7 + 0.5 * big), now, 0.08); glide(tbp.frequency, (520 + 70 * sp) * dop, now, 0.08);
        glide(hg.gain, 0.09 * Math.pow(k, 1.8), now, 0.08);
        const f0 = (c.type === 'truck' ? 80 + 20 * sp : c.type === 'van' ? 125 + 30 * sp : 150 + 34 * sp) * dop;
        glide(w1.frequency, f0, now, 0.06); glide(w2.frequency, f0 * 1.005, now, 0.06); glide(w3.frequency, f0 * 0.5, now, 0.06); glide(wl.frequency, 500 + f0 * 2.2, now, 0.08);
        glide(wg.gain, 0.07 * (0.15 + 0.85 * clamp(sp / 9)) * (1 + 0.8 * big) * (c.brake ? 0.5 : 1), now, 0.08);
        glide(rg.gain, (0.05 + 0.5 * big) * (0.35 + 0.65 * clamp(sp / 6)), now, 0.1);
        // a jammed car leans on the horn now and then (the queue's own time standing)
        if (c.wait > 5 && fr.t - lastHorn > 4 && H(c.id.length, hashOf(c.id), Math.floor(fr.t * 2)) < 0.03 * clamp((c.wait - 5) / 12) && sys2.budget > 0) { lastHorn = fr.t; SHOT.horn(sys2.S, v.in, now + 0.02, { k: 0.9, long: H(hashOf(c.id), 5, Math.floor(fr.t)) < 0.3 }); sys2.budget--; }
      },
      idle() { tg.gain.value = hg.gain.value = wg.gain.value = rg.gain.value = 0; },
    };
  },
  ped(sys, v) {
    const S = sys.S, t = new Talker(S), g = sys.ctx.createGain(); g.gain.value = 0.9; t.out.connect(g).connect(v.in);
    let stepAt = -9, lastPhase = null, lastId = null;
    return {
      update(sys2, vo, c, pl, dop, now, fr) {
        const until = now + LOOK; t.tick(now, until, c.talk ? (c.role === 'club' ? 0.8 : 0.55) * clamp(1.4 - pl.d / 40) : 0);
        if (c.id !== lastId) { lastId = c.id; lastPhase = c.phase; t.pitch = 110 + 110 * H(c.key | 0, 3) + (H(c.key | 0, 4) < 0.5 ? 60 : 0); }
        if (c.moving) { const a = Math.floor(c.phase), b = Math.floor(lastPhase); if (a !== b && sys2.budget > 0 && pl.d < 38) { const gap = Math.min(3, Math.abs(a - b)); for (let i = 0; i < gap; i++) { SHOT.footstep(S, v.in, now + 0.01 + i * 0.12, { k: 0.8 * clamp(1.3 - pl.d / 40), side: (a + i) % 2 ? 1 : -1 }); sys2.budget--; } } }
        lastPhase = c.phase; void stepAt; void dop;
      },
      idle() { t.tick(0, 0, 0); },
    };
  },
  bus(sys, v) {
    const { ctx, S } = sys, tire = noiseSrc(S, 'pink'), tbp = biquad(S, 'bandpass', 600, 0.8), tg = ctx.createGain(); tire.connect(tbp).connect(tg).connect(v.in); tg.gain.value = 0;
    const w = [osc(S, 'sawtooth', 90), osc(S, 'sawtooth', 90.6), osc(S, 'triangle', 45)], wl = biquad(S, 'lowpass', 500, 0.8), wg = ctx.createGain(); wg.gain.value = 0; for (const o of w) o.connect(wl); wl.connect(wg).connect(v.in);
    const rum = noiseSrc(S, 'brown'), rl = biquad(S, 'lowpass', 150, 0.7), rg = ctx.createGain(); rum.connect(rl).connect(rg).connect(v.in); rg.gain.value = 0;
    let tauPrev = null;
    return {
      update(sys2, vo, c, pl, dop, now) {
        const sp = c.v, k = clamp(sp / 8.5), f0 = (80 + 16 * sp) * dop;
        glide(tg.gain, 0.4 * Math.pow(k, 1.2), now, 0.1); glide(tbp.frequency, (420 + 55 * sp) * dop, now, 0.1);
        w.forEach((o, i) => glide(o.frequency, f0 * [1, 1.007, 0.5][i], now, 0.1)); glide(wg.gain, 0.12 * (0.25 + 0.75 * k), now, 0.1); glide(rg.gain, 0.35 * (0.4 + 0.6 * k), now, 0.12);
        // the timetable's moments: braking into a stop, the doors, the chime, away again (offsets from the event's own start and end)
        const e = c.ev; if (!e) return; const tau = c.tau;
        if (tauPrev != null && tau > tauPrev && tau - tauPrev < 2 ) {
          const cross = (x) => tauPrev < x && tau >= x;
          if (e.stop >= 0) {
            if (cross(e.t0 + 0.4)) { SHOT.airBrake(S, v.in, now + 0.02, { k: 0.9, dur: 1.1 }); sys2.budget--; }
            if (cross(e.t0 + 1.6)) { SHOT.chime(S, v.in, now + 0.02, { k: 0.8 }); sys2.budget--; }
            if (cross(e.t1 - 3.4)) { SHOT.chime(S, v.in, now + 0.02, { k: 0.7 }); sys2.budget--; }
            if (cross(e.t1 - 1.6)) { SHOT.airBrake(S, v.in, now + 0.02, { k: 0.8, dur: 0.8 }); sys2.budget--; }
          }
        }
        tauPrev = tau;
      },
      idle() { tg.gain.value = wg.gain.value = rg.gain.value = 0; tauPrev = null; },
    };
  },
  rail(sys, v) {
    const { ctx, S } = sys, wheel = noiseSrc(S, 'pink'), wb = biquad(S, 'bandpass', 800, 0.7), wg = ctx.createGain(); wheel.connect(wb).connect(wg).connect(v.in); wg.gain.value = 0;
    const lm = [noiseSrc(S, 'pink'), noiseSrc(S, 'pink')], lb = [biquad(S, 'bandpass', 420, 6), biquad(S, 'bandpass', 850, 7)], lg = ctx.createGain(); lg.gain.value = 0; lm.forEach((n, i) => n.connect(lb[i]).connect(lg)); lg.connect(v.in);
    const rum = noiseSrc(S, 'brown'), rl = biquad(S, 'lowpass', 120, 0.7), rg = ctx.createGain(); rum.connect(rl).connect(rg).connect(v.in); rg.gain.value = 0;
    let sPrev = null, lastState = null, lastStation = null;
    return {
      update(sys2, vo, c, pl, dop, now) {
        const sp = c.v, k = clamp(sp / 14);
        glide(wg.gain, 0.5 * Math.pow(k, 1.2), now, 0.1); glide(wb.frequency, (500 + 40 * sp) * dop, now, 0.1);
        glide(lg.gain, 0.5 * (0.1 + 0.9 * k), now, 0.1); lb.forEach((b, i) => glide(b.frequency, (260 + 40 * sp) * (i + 1) * dop, now, 0.1)); glide(rg.gain, 0.8 * (0.3 + 0.7 * k), now, 0.15);
        // a tak at each joint of the rail (12 m), and the doors' chime and hiss when it stops at a station
        if (sPrev != null) { const a = Math.floor(c.s / 12), b = Math.floor(sPrev / 12); if (a > b && a - b < 4 && sp > 1.5 && sys2.budget > 0) { for (let i = 0; i < 2; i++) SHOT.rail(S, v.in, now + 0.01 + i * 0.09, { k: 0.45 * k }); sys2.budget -= 2; } }
        sPrev = c.s;
        if (lastState === 'run' && c.state === 'dwell' && c.station !== lastStation) { SHOT.airBrake(S, v.in, now + 0.02, { k: 1, dur: 1.6 }); sys2.budget--; }
        if (lastState === 'dwell' && c.state === 'run') { SHOT.chime(S, v.in, now + 0.02, { k: 0.7 }); sys2.budget--; }
        lastState = c.state; lastStation = c.station;
      },
      idle() { wg.gain.value = lg.gain.value = rg.gain.value = 0; sPrev = null; lastState = null; },
    };
  },
  air(sys, v) {
    const { ctx, S } = sys, w = [osc(S, 'sawtooth', 190), osc(S, 'sawtooth', 190.9), osc(S, 'triangle', 95)], wl = biquad(S, 'lowpass', 800, 0.9), wg = ctx.createGain(); wg.gain.value = 0; for (const o of w) o.connect(wl); wl.connect(wg).connect(v.in); wander(S, w[0].detune, 20, 2);
    const fan = noiseSrc(S, 'pink'), fb = biquad(S, 'bandpass', 650, 0.9), fg = ctx.createGain(); fan.connect(fb).connect(fg).connect(v.in); fg.gain.value = 0;
    const props = [osc(S, 'sawtooth', 52), osc(S, 'sawtooth', 53.4), osc(S, 'triangle', 26.5)], pl2 = biquad(S, 'lowpass', 240, 0.7), pg = ctx.createGain(); pg.gain.value = 0; for (const o of props) o.connect(pl2); pl2.connect(pg).connect(v.in);
    const am = osc(S, 'sine', 7.6), ag = ctx.createGain(); ag.gain.value = 0.35; am.connect(ag).connect(pg.gain); // (the props' beat)
    const wash = noiseSrc(S, 'brown'), wl2 = biquad(S, 'lowpass', 260, 0.7), wsg = ctx.createGain(); wash.connect(wl2).connect(wsg).connect(v.in); wsg.gain.value = 0;
    return {
      update(sys2, vo, c, pl, dop, now) {
        const blimp = c.kind === 'blimp', shuttle = c.kind === 'shuttle', f0 = (shuttle ? 105 : 188) * dop;
        glide(wg.gain, blimp ? 0 : (shuttle ? 0.22 : 0.16), now, 0.15); w.forEach((o, i) => glide(o.frequency, f0 * [1, 1.005, 0.5][i], now, 0.1)); glide(wl.frequency, shuttle ? 420 : 760, now, 0.2);
        glide(fg.gain, blimp ? 0.12 : shuttle ? 0.42 : 0.3, now, 0.15); glide(fb.frequency, (shuttle ? 380 : 640) * dop, now, 0.15);
        glide(pg.gain, blimp ? 0.3 : 0, now, 0.4); props.forEach((o, i) => glide(o.frequency, [52, 53.4, 26.5][i] * dop, now, 0.2)); glide(wsg.gain, shuttle ? 0.5 : blimp ? 0.3 : 0.12, now, 0.2);
      },
      idle() { wg.gain.value = fg.gain.value = pg.gain.value = wsg.gain.value = 0; },
    };
  },
  club() { return null; },
  fixed(sys, v) {
    const { ctx, S } = sys, h = [noiseSrc(S, 'pink'), noiseSrc(S, 'pink'), noiseSrc(S, 'pink')], hb = [biquad(S, 'bandpass', 100, 14), biquad(S, 'bandpass', 200, 12), biquad(S, 'bandpass', 300, 10)], hg = ctx.createGain(); hg.gain.value = 0;
    h.forEach((n, i) => n.connect(hb[i]).connect(hg)); hg.connect(v.in); wander(S, hg.gain, 0.015, 3);
    let next = 0, lastId = null, clk = null;
    return {
      update(sys2, vo, c, pl, dop, now, fr) {
        if (c.id !== lastId) { lastId = c.id; next = now; }
        glide(hg.gain, c.kind === 'lamp' ? 0.9 : 0, now, 0.2);
        if (c.kind === 'lamp' && sys2.budget > 0 && H(hashOf(c.id), Math.floor(fr.t / 3)) < 0.03 && now > next) { SHOT.crackle(S, v.in, now + 0.02, { k: 0.5 }); next = now + 3; sys2.budget--; }
        if (c.kind === 'signal') { const per = 1 / c.rate; while (next < now + LOOK && sys2.budget > 0) { if (next >= now) { SHOT.tick(S, v.in, next, { k: 1 }); sys2.budget--; } next += per; } if (next < now) next = now; }
        if (c.kind === 'dog' && sys2.budget > 0 && H(hashOf(c.id), Math.floor(fr.t / 6)) < 0.08 && now > next) { SHOT.bark(S, v.in, now + 0.05, { k: 0.8 }); next = now + 6; sys2.budget -= 2; }
        void clk;
      },
      idle() { hg.gain.value = 0; },
    };
  },
  amb() { return null; },
};
// the club pool: each door plays a pattern on a clock of its own, muffled by the wall, its door opening now and then
KITS.club = function club(sys) { let lastT = null, id = null; return { update(sys2, vo, c, pl, dop, now, fr) {
  if (c.id !== id) { id = c.id; lastT = null; } const clk = sys2.clock(c.slot), hi = fr.t + LOOK; let lo = lastT == null ? fr.t : lastT + LOOK; if (hi - lo > 1) lo = hi - LOOK; lastT = fr.t;
  if (hi > lo) for (const { at, i } of clubSteps(clk, lo, hi)) { if (sys2.budget <= 0) break; sys2.step(clk, i, now + (at - fr.t), vo.in, 0.9, false); }
  void pl; void dop; }, idle() {} }; };
const hashOf = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };
