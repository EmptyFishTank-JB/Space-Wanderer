// The sound of flying it yourself, all of it synthesized: the engines under
// the throttle, the gravity drive drone climbing with speed, the roar of a
// star's corona while scooping, the drive's charge whine, the guns (pulses
// that zap, a beam that hums), hits on the shield and on the hull,
// explosions, docking clamps, comms beeps and alarms. And a score in three
// moods that crossfade as things change: slow open pads and a sparse
// arpeggio for exploring, a driving pulse with percussion for a fight, warm
// chords for the stations. It plays through the observation window's own
// audio graph, so mute mutes it.
import { noiseBuffer, loop, osc, filter, gain } from './synth.js';
import { gainOf, defaultLevels } from './volume.js';
import { createMusicBus } from './levels.js';
import { MusicDirector, CROSSFADE_S } from './music-director.js';
import { CosmicScore } from './cosmic-score.js';
import { HorizonScore } from './horizon-score.js';
import { PlanetScore } from './planet-score.js';
import { MiningRingsScore } from './mining-rings-score.js';
import { MiningScoreV2 } from './improved/mining-v2.js';
import { SirensScore } from './sirens-score.js';
import { CitySound } from './city-sound.js';
import { setTarget, oneShotOpts, cleanThunder, finite } from './guard.js';
import { GcFx, gcsOfMode, GC_FX } from '../flight/gc-fx.js';

/** The composed scores the music director (music-director.js) can play, by their levels.js ids (Unbounded is the original, not the improved one). */
export const DIRECTED_SCORES = { 'score-cosmic': CosmicScore, 'score-horizon': HorizonScore, 'score-planet': PlanetScore, 'score-mining-rings': MiningRingsScore, 'improved-score-mining': MiningScoreV2, sirens: SirensScore };

const TC = 0.08;
const MAX_VOICES = 96; // (one-shot sources sounding at once: past this a new one-shot is dropped, not stacked)
const SAME_GAP_MS = 25; // (the same one-shot started again sooner than this is dropped: a sound asked for every frame plays once)
const MAX_ROLLS = 4; // (thunder rolls sounding at once)
const lerp = (a, b, k) => a + (b - a) * k;
/** The hull's voice against the engines (linear, on each recipe's own levels): tools/hull-voice-levels.mjs measures them (src/audio/hull-voice.js has the schedule). */
export const HULL_GAIN = { creak: 1.55, groan: 0.9, pop: 4.5, tick: 11 };

export class FlightAudio {
  /** opts (the measuring tool's): { musicTable, musicLimiter: false } to play the score without levels.js's gains or limiter. */
  constructor(opts = {}) { this.ctx = null; this.timers = {}; this.mood = null; this.levels = defaultLevels(); this.opts = opts; this.voices = 0; this.rolls = 0; this.lastPlay = {}; this.dropped = 0; this.faults = 0; }

  /**
   * Into the observation window's audio graph (out: its master). Everything goes through one of three channel buses
   * (volume.js): music (the score), effects (the one-shots, the guns' beam) and ambience (the drive, the roar of a
   * corona, the wind), each at its level (setLevels), under the master's.
   */
  attach(ctx, out, levels = null) {
    if (this.ctx || !ctx || ctx.state === 'closed') return;
    this.ctx = ctx;
    this.voices = 0; this.rolls = 0; this.lastPlay = {};
    // (the context lost, to an error from the audio device or the renderer, or closed: let go of it, quietly; the pilot attaches the next one: engine.js rebuilds it)
    if (ctx.addEventListener) { ctx.addEventListener('error', () => this.detach(ctx, 'error')); ctx.addEventListener('statechange', () => { if (ctx.state === 'closed') this.detach(ctx, 'closed'); }); }
    if (levels) this.levels = { ...this.levels, ...levels };
    this.out = gain(ctx, 0);
    this.out.connect(out);
    this.bus = {};
    for (const ch of ['music', 'effects', 'ambience']) { this.bus[ch] = gain(ctx, gainOf(this.levels[ch])); this.bus[ch].connect(this.out); }
    this.N = { white: noiseBuffer(ctx, 'white'), pink: noiseBuffer(ctx, 'pink'), brown: noiseBuffer(ctx, 'brown') };
    this.sfx = gain(ctx, 0.9); this.sfx.connect(this.bus.effects);
    const tones = (types, freqs, type, f, Q = 0.7, bus = null) => {
      const g = gain(ctx, 0), flt = filter(ctx, type, f, Q), o = types.map((t, i) => { const x = osc(ctx, t, freqs[i]); x.connect(flt); return x; });
      flt.connect(g).connect(bus || this.bus.ambience);
      return { g, f: flt, o };
    };
    const noise = (kind, type, f, Q = 0.7) => { const src = loop(ctx, this.N[kind]), flt = filter(ctx, type, f, Q), g = gain(ctx, 0); src.connect(flt).connect(g).connect(this.bus.ambience); return { g, f: flt }; };
    this.L = {
      engine: tones(['sawtooth', 'sawtooth', 'triangle'], [55, 55.6, 110], 'lowpass', 260),
      thrust: noise('brown', 'lowpass', 380),
      drone: tones(['sine', 'triangle', 'sine'], [41.2, 61.7, 82.4], 'lowpass', 600),
      streak: noise('pink', 'bandpass', 1500, 0.8),
      roar: noise('pink', 'bandpass', 700, 0.6),
      whine: tones(['sawtooth', 'sine'], [220, 440], 'bandpass', 900, 2),
      beam: tones(['sawtooth', 'square'], [740, 1110], 'bandpass', 1600, 3, this.bus.effects), // (the guns' hum: an effect)
      // the speeder (src/flight/speedfx.js drives them): its engines' note, the wind rushing past, and the hiss of the air at the edge of its speed
      speeder: tones(['sawtooth', 'sawtooth', 'square'], [70, 70.9, 35], 'lowpass', 500),
      wind: noise('pink', 'bandpass', 900, 0.5),
      hiss: noise('white', 'highpass', 3200, 0.7),
      // the tube (src/flight/tubesession.js, through the speeder's `tube` state): the hollow roar of the air in a closed tube, the wall's grind, the overcharge's whine
      hollow: noise('pink', 'bandpass', 180, 1.4),
      grind: noise('brown', 'bandpass', 520, 2),
      surge: tones(['sawtooth', 'sine'], [330, 660], 'bandpass', 1100, 3),
      // the Redline Burn (src/ui/pilot/redline.js drives them through redline()): the drive straining past its limit, a ragged roar under it, and the frame's shudder
      strain: tones(['sawtooth', 'sawtooth', 'square'], [62, 63.3, 31], 'lowpass', 420, 1.2),
      rage: noise('brown', 'bandpass', 240, 0.9),
      // the gravity drive's field (src/flight/gc-fx.js, gcNow): a deep hum building under the charge whine, a swell as it engages, then a faint shimmer in cruise
      field: tones(['sine', 'sine', 'triangle'], [46, 69.3, 92.6], 'lowpass', 260, 1.4),
    };
    // the score goes through levels.js's bus (each mood's gain, the bass reinforcement, the limiter) into the music channel
    this.musicBus = createMusicBus(ctx, this.bus.music, 'mood-explore', { table: this.opts.musicTable, limiter: this.opts.musicLimiter !== false });
    this.music = new Score(ctx, this.musicBus.input, this.musicBus);
    // the composed scores play through a bus of their own each (their calibrated gain), made when first wanted; the director picks (music-director.js)
    this.director = new MusicDirector({ seed: Math.floor(Math.random() * 2 ** 31) });
    this.tracks = {}; this.trackNow = null;
    // nobody flying (the walk closed, the cameras back): fall quiet
    this.seen = performance.now();
    this.idle = setInterval(() => { if (this.ctx && performance.now() - this.seen > 600) { try { this.set(this.out.gain, 0); this.music.setMood(null); this.playTrack(null); } catch (e) { this.fault('idle', e); } } }, 300);
  }

  /** Let go of the context (`ctx`: only if it's still this one; why: 'error' or 'closed' when it was lost): the timers stopped, the scores and the city quiet; attach() takes a new one. */
  detach(ctx = this.ctx, why = null) {
    if (!this.ctx || ctx !== this.ctx) return;
    clearInterval(this.idle); this.idle = null;
    try { this.music.setMood(null); } catch { /* gone with the context */ }
    for (const t of Object.values(this.tracks || {})) { clearTimeout(t.stopper); try { t.score.setActive(false); } catch { /* gone */ } }
    this.tracks = {}; this.trackNow = null; this.citySound = null; this.ctx = null;
    if (why) console.warn(`terrarium: the flight sound let go of its audio context (${why})`);
  }

  /** Something in the sound failed: counted and told once, never thrown into the frame. */
  fault(where, e) { if (this.faults++ < 3) console.warn(`terrarium: flight sound (${where}) failed`, e); }

  /** A continuous layer's param toward v (guard.js: never a value that isn't finite, inside the param's range, and not re-set every frame for nothing). */
  set(p, v) { setTarget(p, v, this.ctx.currentTime, TC); }

  /**
   * The gravity drive's sound, each frame (src/flight/gc-fx.js, the same clocks as the look from outside, on the audio clock): the field's hum climbing with the charge, its swell as it
   * engages (with the engines' last roar and cut: gcEngage), a faint shimmer in cruise; on the drop the field's collapse (gcCollapse) and the engines' stuttering relight, each catch a
   * pop (gcCatch) as the plumes catch. Returns { spool (0..1: the charge's share), mul (the engines' loudness: 0 cut) } for the engine layers.
   */
  gcNow(s, k) {
    const L = this.L, now = this.ctx.currentTime, G = this.gc || (this.gc = { fx: new GcFx(), ph: null, tD: -1e9, caught: 0 });
    const gcs = s.mode === 'charging' ? gcsOfMode('charging', s.charge || 0) : gcsOfMode(s.mode, 0);
    const was = G.ph, rec = G.fx.see('you', gcs, now), ph = rec ? rec.ph : null, look = rec ? G.fx.look('you', now) : null;
    G.ph = ph;
    if (ph === 'gc' && was === 'charge') this.play('gcEngage');
    if ((ph === 'off' || ph === 'dark') && was === 'gc') { this.play('gcCollapse'); G.tD = now; G.caught = 0; }
    // the relight's catches, each heard as the plumes catch (the last: the engines back to a steady burn)
    if (ph === 'off' && now - G.tD < 1.2) {
      const R = GC_FX.relight.catches;
      while (G.caught < R.length && now - G.tD >= R[G.caught][0] * (0.85 + 0.3 * rec.seed)) { this.play(G.caught === R.length - 1 ? 'gcLit' : 'gcCatch'); G.caught++; } // (relightAt's times: the same stretch by the record's seed)
    }
    const spool = ph === 'charge' ? Math.min(1, rec.k) : 0, field = look ? look.field : 0;
    this.set(L.field.g.gain, (0.11 * Math.min(1, field * 1.6) + 0.03 * spool) * k);
    L.field.o.forEach((o, i) => this.set(o.frequency, (46 + 40 * spool * spool + 12 * Math.min(1, field)) * [1, 1.505, 2.013][i]));
    this.set(L.field.f.frequency, 220 + 900 * spool + 500 * Math.min(1, field));
    return { spool, mul: look ? look.mul : 1 };
  }

  /**
   * The Redline Burn's own sound, each step: s { on, k (0..1: how far into its duration), heat (0..1.2), tumble (rad/s) } or null. The drive's note climbs and
   * roughens with the burn and the heat (a straining, uneven howl, the strain's two saws beating faster as it heats), the roar under it grows, and a tumble
   * swings it with the spin.
   */
  redline(s, dt) {
    if (!this.ctx) return;
    try { this.redlineNow(s, dt); } catch (e) { this.fault('redline', e); }
  }
  redlineNow(s, dt) {
    const L = this.L, on = !!(s && s.on), k = on ? s.k || 0 : 0, heat = s ? Math.min(1.2, s.heat || 0) : 0, sw = s && s.tumble ? 0.5 + 0.5 * Math.sin(this.ctx.currentTime * Math.max(1, s.tumble) * 2) : 1;
    this.set(L.strain.g.gain, on ? (0.06 + 0.06 * k + 0.04 * Math.max(0, heat - 0.6)) * sw : 0);
    L.strain.o.forEach((o, i) => this.set(o.frequency, (62 + 40 * k + 30 * Math.max(0, heat - 0.5)) * [1, 1.02 + 0.03 * heat, 0.5][i]));
    this.set(L.strain.f.frequency, 380 + 900 * k + 600 * heat);
    this.set(L.rage.g.gain, on ? (0.08 + 0.12 * k) * sw : s && s.tumble ? 0.05 : 0);
    this.set(L.rage.f.frequency, 180 + 420 * k + 300 * heat);
  }

  /**
   * The city's sound (city-sound.js), once a frame: `ear` is what the renderer saw (render-post.js cityEar: the ear in the city's frame, the clock and the hour, the city's life) or null where no city
   * is near, `cabin` whether the player is shut in a cockpit. It plays through the ambience channel (under its slider), and takes the music down a little in dense streets (the duck, 0..0.34).
   */
  city(ear, dt, cabin = false) {
    if (!this.ctx) return;
    try { this.cityNow(ear, finite(dt, 0), cabin); } catch (e) { this.fault('city', e); }
  }
  cityNow(ear, dt, cabin) {
    if (!this.citySound) { if (!ear) return; this.citySound = new CitySound(this.ctx, this.bus.ambience); }
    this.citySound.update(ear ? { ...ear, cabin } : null, dt);
    const want = ear ? this.citySound.info.duck || 0 : 0; this.duck = (this.duck || 0) + (want - (this.duck || 0)) * Math.min(1, dt * (want > (this.duck || 0) ? 0.7 : 0.35)); // (in slowly, out slower: the music does not pump)
    this.set(this.bus.music.gain, gainOf(this.levels.music) * (1 - this.duck));
  }

  /** The channels' levels (volume.js: { music, effects, ambience }, percent), at once, whether attached yet or not. */
  setLevels(levels) {
    this.levels = { ...this.levels, ...levels };
    if (!this.ctx) return;
    for (const ch of ['music', 'effects', 'ambience']) this.set(this.bus[ch].gain, gainOf(this.levels[ch]) * (ch === 'music' ? 1 - (this.duck || 0) : 1));
  }

  /**
   * Each frame. s: { active, inside (walking, not at the controls), mode, throttle,
   * boost, sc (km/s), scoop, heat, charge (0..1), glide (0..1: the glide's speed, a share of what it began at), firing,
   * laser ('pulse' | 'burst' | 'beam'), mood, alarm, speeder: { throttle, boost (0..1), pitch (the engines' note, 1 at rest), speed (0..1.4 of its top), wind (0..1), air (0..1: how thick the world's air is) } }.
   */
  update(s, dt) {
    if (!this.ctx) return;
    this.seen = performance.now();
    try { this.updateNow(s || {}, finite(dt, 0)); } catch (e) { this.fault('update', e); }
  }
  updateNow(s, dt) {
    const c = this.ctx, L = this.L;
    this.set(this.out.gain, s.active ? 1 : 0);
    if (!s.active) { this.music.setMood(null); this.playTrack(null); return; }
    const k = s.inside ? 0.45 : 1; // walking about inside, the drive is felt more than heard
    const normal = s.mode === 'normal' || s.mode === 'charging', sup = s.mode === 'gravity';
    const th = Math.abs(s.throttle || 0);
    const g = this.gcNow(s, k); // (the gravity drive: the engines spooled up by the charge, cut as it engages, relit on the drop)
    this.set(L.engine.g.gain, normal ? (0.035 + 0.07 * th + (s.boost ? 0.05 : 0) + 0.05 * g.spool) * g.mul * k : 0);
    L.engine.o.forEach((o, i) => this.set(o.frequency, (48 + 30 * th + (s.boost ? 18 : 0) + 34 * g.spool) * [1, 1.012, 2][i]));
    this.set(L.engine.f.frequency, 220 + 500 * th);
    this.set(L.thrust.g.gain, normal ? (0.03 + 0.1 * th + 0.08 * g.spool) * g.mul * k : 0);
    const lsc = Math.log10(Math.max(1, s.sc || 1));
    this.set(L.drone.g.gain, sup ? 0.09 * k : 0);
    L.drone.o.forEach((o, i) => this.set(o.frequency, (38 + 4 * lsc) * [1, 1.5, 2][i]));
    this.set(L.drone.f.frequency, 400 + 120 * lsc);
    this.set(L.streak.g.gain, sup ? (0.015 + 0.006 * lsc) * k : s.mode === 'hyper' ? 0.12 : 0);
    this.set(L.streak.f.frequency, s.mode === 'hyper' ? 600 + 400 * Math.sin(c.currentTime * 2) : 1200 + 300 * lsc);
    // (gliding: the air, or the drive's wash, rushing past, louder and brighter the faster it's going)
    this.set(L.roar.g.gain, (s.scoop > 0.03 ? 0.05 + 0.18 * s.scoop : 0) + (s.mode === 'hyper' ? 0.16 : 0) + (s.mode === 'glide' ? (0.04 + 0.08 * (s.glide || 0)) * k : 0));
    this.set(L.roar.f.frequency, 300 + 900 * (s.scoop || 0) + (s.heat || 0) * 600 + (s.mode === 'glide' ? 250 + 500 * (s.glide || 0) : 0));
    this.set(L.whine.g.gain, s.charge > 0 ? 0.03 + 0.06 * s.charge : 0);
    L.whine.o.forEach((o, i) => this.set(o.frequency, (180 + 900 * (s.charge || 0)) * [1, 2.01][i]));
    this.set(L.whine.f.frequency, 400 + 2400 * (s.charge || 0));
    // the guns: pulses and bursts zap in rhythm, a beam hums
    this.set(L.beam.g.gain, s.firing && s.laser === 'beam' ? 0.07 : 0);
    if (s.firing && s.laser !== 'beam') {
      this.gunT = (this.gunT || 0) - dt;
      if (this.gunT <= 0) { this.gunT = s.laser === 'burst' ? 0.16 : 0.11; this.play(s.laser === 'burst' ? 'burst' : 'zap'); }
    } else this.gunT = 0;
    // the speeder: the engines' note rises with its speed (and again on the boost), the wind rush grows with it (thinner where the world has no air), a hiss at the top end
    const sp = s.speeder;
    this.set(L.speeder.g.gain, sp ? (0.05 + 0.07 * (sp.throttle || 0) + 0.04 * (sp.boost || 0)) : 0);
    if (sp) {
      L.speeder.o.forEach((o, i) => this.set(o.frequency, 70 * (sp.pitch || 1) * [1, 1.013, 0.5][i]));
      this.set(L.speeder.f.frequency, 320 + 1300 * (sp.speed || 0) + 500 * (sp.boost || 0));
    }
    const windK = sp ? 0.45 + 0.55 * (sp.air || 0) : 0;
    this.set(L.wind.g.gain, sp ? (0.02 + 0.2 * (sp.wind || 0)) * windK : 0);
    this.set(L.wind.f.frequency, 500 + 1500 * (sp ? sp.wind || 0 : 0));
    this.set(L.hiss.g.gain, sp ? 0.1 * Math.max(0, (sp.speed || 0) - 0.55) * windK + 0.03 * (sp.boost || 0) : 0);
    // the tube: the roar is deepest and loudest closed in (a half-pipe thinner, a trough mostly open air), louder with the speed; the wall's grind follows the press of the pads (tubephys c.wall);
    // the overcharge's whine rises with the charge left (levels kept under the engines' 0.05..0.16 and the wind's 0.2)
    const tb = sp && sp.tube;
    const open = tb ? { tube: 1, half: 0.55, trough: 0.25 }[tb.section] ?? 1 : 0, spd = tb ? Math.min(1.4, tb.speed || 0) : 0;
    this.set(L.hollow.g.gain, tb ? (0.015 + 0.13 * Math.min(1, spd)) * open : 0);
    this.set(L.hollow.f.frequency, 120 + 260 * spd);
    this.set(L.grind.g.gain, tb ? 0.16 * Math.min(1, tb.wall || 0) * Math.min(1, 0.3 + spd) : 0);
    this.set(L.grind.f.frequency, 380 + 700 * spd);
    this.set(L.surge.g.gain, tb && tb.over > 0 ? 0.035 + 0.04 * tb.over : 0);
    L.surge.o.forEach((o, i) => this.set(o.frequency, (300 + 520 * (tb ? tb.over : 0)) * [1, 2.01][i]));
    // alarms: low shield, hull, heat
    if (s.alarm) { this.alarmT = (this.alarmT || 0) - dt; if (this.alarmT <= 0) { this.alarmT = 0.9; this.play('alarm'); } }
    this.playMusic(s, dt);
  }

  /**
   * The score for this frame. With s.music (the situation: music-director.js) the director picks a composed track or
   * one of the generative moods; without it, the mood s.mood plays as it always did.
   */
  playMusic(s, dt) {
    if (!s.music) { this.playTrack(null); this.music.setMood(s.mood); return; }
    const c = this.director.step(dt, { ...s.music, mood: s.mood });
    if (c.kind === 'track') { this.music.setMood(null); this.playTrack(c.id); }
    else { this.playTrack(null); this.music.setMood(c.kind === 'mood' ? c.mood : null); }
  }

  /** Crossfade to the composed track `id` (null: to none), the one playing fading out over CROSSFADE_S. */
  playTrack(id) {
    if (id === this.trackNow) return;
    const c = this.ctx, now = c.currentTime, tc = CROSSFADE_S / 4;
    const old = this.trackNow && this.tracks[this.trackNow];
    this.trackNow = id;
    if (old) {
      old.out.gain.cancelScheduledValues(now); old.out.gain.setTargetAtTime(0, now, tc);
      clearTimeout(old.stopper); old.stopper = setTimeout(() => { if (this.trackNow !== old.id) old.score.setActive(false); }, (CROSSFADE_S + 1) * 1000);
    }
    if (!id) return;
    let t = this.tracks[id];
    if (!t) {
      const out = gain(c, 0), bus = createMusicBus(c, this.bus.music, id, { table: this.opts.musicTable, limiter: this.opts.musicLimiter !== false });
      out.connect(bus.input);
      t = this.tracks[id] = { id, out, bus, score: new DIRECTED_SCORES[id](c, out), stopper: null };
    }
    clearTimeout(t.stopper);
    t.out.gain.cancelScheduledValues(now); t.out.gain.setTargetAtTime(1, now, tc);
    t.score.setActive(true);
  }

  /**
   * Thunder (lightning.js's thunderOf): after its delay, the crack of the nearest stretch of channel (if it's near
   * enough for the high notes to reach you), then the roll, loud where the channel lay side-on to you, its loudness
   * following the channel's arrivals bin by bin, through a filter only as bright as the distance leaves it. Inside a
   * hull, duller and quieter.
   */
  thunder(raw, { inside = false } = {}) {
    const th = cleanThunder(raw);
    if (!this.ctx || !th || th.delay > 30 || this.rolls >= MAX_ROLLS) return;
    try { this.thunderNow(th, inside); } catch (e) { this.fault('thunder', e); }
  }
  thunderNow(th, inside) {
    const c = this.ctx, t = c.currentTime + th.delay, k = th.loud * (inside ? 0.55 : 0.8), lp = th.lp * (inside ? 0.45 : 1);
    if (th.crack > 0.05) {
      const s = c.createBufferSource(); s.buffer = this.N.white; const fl = filter(c, 'highpass', 900), g = gain(c, 0);
      s.connect(fl).connect(g).connect(this.sfx);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.5 * k * th.crack, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
      s.start(t, Math.random()); s.stop(t + 0.3);
    }
    // the roll: the arrivals, smoothed a little (the air blurs them), then a long tail
    const n = th.bins.length, curve = new Float32Array(n + 1);
    for (let i = 0; i < n; i++) curve[i] = 0.0001 + k * 1.2 * (0.25 * (th.bins[i - 1] || 0) + 0.5 * th.bins[i] + 0.25 * (th.bins[i + 1] || 0)) ** 0.7;
    curve[n] = Math.max(0.0001, curve[n - 1] * 0.7, k * 0.25); // (the roll goes on after the channel's last arrival: echoes off the cloud)
    const dur = Math.max(0.05, th.dur), tail = 2.5 + dur;
    for (const [kind, f, q] of [['brown', lp, 0.7], ['pink', lp * 0.5, 0.9]]) {
      const s = c.createBufferSource(); s.buffer = this.N[kind]; s.loop = true;
      const fl = filter(c, 'lowpass', f, q), g = gain(c, 0);
      s.connect(fl).connect(g).connect(this.sfx);
      g.gain.setValueCurveAtTime(curve.map((v) => (kind === 'pink' ? v * 0.35 : v)), t, dur); // (nothing else may fall inside it)
      g.gain.setTargetAtTime(0.0001, t + dur + 0.001, tail / 2.5);
      fl.frequency.setValueAtTime(f, t); fl.frequency.exponentialRampToValueAtTime(Math.max(60, f * 0.4), t + dur + tail);
      s.start(t, Math.random() * 2); s.stop(t + dur + tail + 0.1);
      if (kind === 'brown') { this.rolls++; s.onended = () => { this.rolls = Math.max(0, this.rolls - 1); }; } // (one roll: counted while it sounds)
    }
  }

  /** The wave scanner's ping: a short tone, panned to where the signal lies (-1 port .. 1 starboard), higher when near. */
  ping(pan, k = 1, near = 0.5) {
    if (!this.ctx || this.voices >= MAX_VOICES) return;
    pan = Math.max(-1, Math.min(1, finite(pan, 0))); k = Math.max(0, Math.min(4, finite(k, 1))); near = Math.max(0, Math.min(1, finite(near, 0.5)));
    try { this.pingNow(pan, k, near); } catch (e) { this.fault('ping', e); }
  }
  pingNow(pan, k, near) {
    const c = this.ctx, t = c.currentTime + 0.01, o = c.createOscillator(), g = gain(c, 0), p = c.createStereoPanner ? c.createStereoPanner() : null;
    o.type = 'sine'; o.frequency.value = 520 + 900 * near;
    o.connect(g); if (p) { p.pan.value = Math.max(-1, Math.min(1, pan)); g.connect(p).connect(this.sfx); } else g.connect(this.sfx);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.06 * k, t + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
    o.start(t); o.stop(t + 0.22); this.voice(o);
  }

  /** A one-shot source counted while it sounds (MAX_VOICES). */
  voice(src) { this.voices++; src.onended = () => { this.voices = Math.max(0, this.voices - 1); }; }

  /** A one-shot. k: loudness (0..1), for distance. */
  play(name, opts) {
    const o = oneShotOpts(opts || {});
    if (!this.ctx || !(o.k > 0.01)) return;
    // (the same sound asked for again at once, or too many sounding: dropped, not stacked)
    const wall = performance.now();
    if (wall - (this.lastPlay[name] ?? -1e9) < SAME_GAP_MS || this.voices >= MAX_VOICES) { this.dropped++; return; }
    this.lastPlay[name] = wall;
    try { this.playNow(name, o); } catch (e) { this.fault(`play ${name}`, e); }
  }
  playNow(name, { k = 1, size = 60, pan = 0, snap = 0, pitch = 1 }) {
    const c = this.ctx, t = c.currentTime + 0.01;
    let out = this.sfx;
    if (pan && c.createStereoPanner) { out = c.createStereoPanner(); out.pan.value = Math.max(-1, Math.min(1, pan)); out.connect(this.sfx); } // (to one side: a pylon going by)
    const tone = (type, f0, f1, peak, a, d, when = t, hold = 0) => { const o = c.createOscillator(), g = gain(c, 0); o.type = type; o.frequency.value = f0; o.connect(g).connect(out); g.gain.setValueAtTime(0, when); g.gain.linearRampToValueAtTime(peak * k, when + a); if (hold) g.gain.setValueAtTime(peak * k, when + a + hold); g.gain.exponentialRampToValueAtTime(0.0001, when + a + hold + d); if (f1) o.frequency.exponentialRampToValueAtTime(f1, when + a + hold + d); o.start(when); o.stop(when + a + hold + d + 0.05); this.voice(o); }; // (hold: s held at the peak before the fall, the hull's long sounds)
    const burst = (kind, type, f0, f1, peak, a, d, Q = 0.8, when = t, hold = 0) => { const s = c.createBufferSource(); s.buffer = this.N[kind]; s.loop = true; const fl = filter(c, type, f0, Q), g = gain(c, 0); s.connect(fl).connect(g).connect(out); g.gain.setValueAtTime(0, when); g.gain.linearRampToValueAtTime(peak * k, when + a); if (hold) g.gain.setValueAtTime(peak * k, when + a + hold); g.gain.exponentialRampToValueAtTime(0.0001, when + a + hold + d); if (f1) fl.frequency.exponentialRampToValueAtTime(f1, when + a + hold + d); s.start(when, Math.random() * 2); s.stop(when + a + hold + d + 0.05); this.voice(s); };
    // stick-slip (a creak, a groan's grain): a sawtooth's run of clicks at r0 slowing to r1 a second, rung through resonances bands [[hz, Q, weight]]
    const slip = (r0, r1, bands, peak, a, d, when = t, hold = 0) => { const o = c.createOscillator(), g = gain(c, 0); o.type = 'sawtooth'; o.frequency.value = r0; for (const [f, Q, w] of bands) { const fl = filter(c, 'bandpass', f, Q), gw = gain(c, w); o.connect(fl).connect(gw).connect(g); } g.connect(out); g.gain.setValueAtTime(0, when); g.gain.linearRampToValueAtTime(peak * k, when + a); if (hold) g.gain.setValueAtTime(peak * k, when + a + hold); g.gain.exponentialRampToValueAtTime(0.0001, when + a + hold + d); o.frequency.exponentialRampToValueAtTime(r1, when + a + hold + d); o.start(when); o.stop(when + a + hold + d + 0.05); this.voice(o); };
    switch (name) {
      case 'zap': tone('square', 1800, 380, 0.07, 0.002, 0.09); burst('white', 'highpass', 4000, null, 0.03, 0.001, 0.03); break;
      case 'burst': tone('sawtooth', 1300, 240, 0.09, 0.002, 0.13); tone('square', 2600, 600, 0.03, 0.002, 0.08); break;
      // a Vesper Ray's contact call: a low moan sliding down, then a second note up, soft, with breath through it
      case 'rayCall': tone('sine', 150, 96, 0.1, 0.35, 1.3); tone('triangle', 300, 190, 0.025, 0.35, 1.2); tone('sine', 118, 176, 0.08, 0.3, 1.1, t + 1.5); tone('triangle', 236, 352, 0.02, 0.3, 1.0, t + 1.5); burst('pink', 'bandpass', 420, 260, 0.025, 0.4, 2.2, 1.2); break;
      // a Knockbell's knock, through the hull, hollow and low: one snap of its vanes (snap 1 shut, 2 open, a touch softer and lower; the double knock is the two, about
      // a second apart: fauna.js). With no snap named (the archived procedural Knockbell's call) it is the old pair 0.24 s apart.
      case 'knock': for (const [w, g] of snap ? [[0, snap === 2 ? 0.75 : 1]] : [[0, 1], [0.24, 0.75]]) { tone('sine', 190, 120, 0.16 * g, 0.004, 0.22, t + w); tone('triangle', 410, 260, 0.05 * g, 0.003, 0.12, t + w); burst('brown', 'bandpass', 700, 300, 0.12 * g, 0.002, 0.1, 1.4, t + w); } break;
      // a Keelhook taking hold: a clang through the hull; letting go: a scraping tear; holding on: a slow scrape
      case 'hookClang': tone('square', 260, 120, 0.06, 0.002, 0.25); tone('triangle', 1170, 900, 0.04, 0.002, 0.6); burst('white', 'bandpass', 1800, 900, 0.1, 0.002, 0.18, 2); break;
      case 'hookOff': burst('pink', 'bandpass', 900, 2400, 0.1, 0.01, 0.35, 1.2); tone('triangle', 700, 300, 0.03, 0.005, 0.3); break;
      case 'hookScrape': burst('brown', 'bandpass', 520, 380, 0.09, 0.15, 0.7, 3); burst('white', 'bandpass', 2600, 1900, 0.025, 0.12, 0.6, 4); break;
      case 'npcZap': tone('square', 1200, 260, 0.05, 0.002, 0.1); break;
      // kinetic guns: a multi-cannon's rattle, a round at a time; a cannon's heavy thump
      case 'mc': burst('white', 'bandpass', 1800, 700, 0.12, 0.001, 0.05, 1.4); tone('square', 160, 90, 0.06, 0.001, 0.04); break;
      case 'cannon': burst('brown', 'lowpass', 900, 120, 0.42, 0.002, 0.45); burst('white', 'lowpass', 4000, 500, 0.16, 0.001, 0.12); tone('sine', 90, 40, 0.25, 0.002, 0.35); break;
      case 'shieldHit': burst('pink', 'bandpass', 900, 2600, 0.18, 0.003, 0.25, 2); tone('sine', 330, 660, 0.06, 0.003, 0.2); break;
      case 'hullHit': burst('brown', 'lowpass', 500, 120, 0.3, 0.002, 0.3); for (const f of [410, 1030, 2350]) tone('triangle', f, f * 0.9, 0.05, 0.002, 0.35); break;
      case 'boom': {
        const big = Math.min(1.6, 0.6 + size / 120) * 0.7;
        burst('white', 'lowpass', 6000, 300, 0.45 * big, 0.004, 0.5);
        burst('brown', 'lowpass', 600, 60, 0.6 * big, 0.01, 1.8 + big);
        tone('sine', 70, 28, 0.5 * big, 0.005, 1.4);
        for (let i = 0; i < 6; i++) burst('white', 'bandpass', 1500 + Math.random() * 3000, null, 0.08, 0.002, 0.05, 2, t + 0.1 + Math.random() * 0.9); // debris crackle
        break;
      }
      // the speeder: air torn open as something close goes by (Doppler: the pitch falls through the pass), a gate's chime, the boost's kick, the lights and the start
      case 'whoosh': burst('pink', 'bandpass', 2600 * (0.8 + 0.4 * k), 420, 0.22 * k, 0.01, 0.38, 1.1); burst('white', 'highpass', 3000, 900, 0.06 * k, 0.005, 0.2); tone('sine', 520, 230, 0.03 * k, 0.005, 0.3); break;
      case 'gate': tone('sine', 880, null, 0.06, 0.004, 0.09); tone('sine', 1320, null, 0.05, 0.004, 0.14, t + 0.07); burst('pink', 'bandpass', 2800, 500, 0.18 * k, 0.01, 0.5, 1); break;
      case 'kick': tone('sine', 110, 38, 0.5, 0.004, 0.32); burst('pink', 'bandpass', 300, 3200, 0.3, 0.03, 0.9, 1.1); tone('sawtooth', 80, 210, 0.1, 0.02, 0.7); break;
      // the tube: a crystal taken (a bright bell over a short shimmer) and a ring gate passed (the air punched through the ring: a short, hollow, rising rush)
      case 'chime': tone('sine', 1568, null, 0.07, 0.003, 0.5); tone('sine', 2349, null, 0.04, 0.003, 0.35, t + 0.05); tone('triangle', 3136, null, 0.015, 0.003, 0.6, t + 0.1); burst('white', 'highpass', 5000, 7000, 0.02, 0.02, 0.3, 0.7); break;
      case 'ringpass': burst('pink', 'bandpass', 500, 1800, 0.2 * k, 0.05, 0.3, 1.1); burst('white', 'highpass', 3500, 1500, 0.05 * k, 0.02, 0.18); tone('sine', 180, 320, 0.05 * k, 0.04, 0.25); break;
      case 'count': tone('sine', 660, null, 0.09, 0.004, 0.16); break;
      case 'go': tone('sine', 1320, null, 0.1, 0.004, 0.5); tone('triangle', 1980, null, 0.04, 0.004, 0.4); break;
      case 'crash': burst('brown', 'lowpass', 700, 90, 0.5, 0.002, 0.5); burst('white', 'bandpass', 2400, 600, 0.2, 0.002, 0.2, 1.4); tone('sine', 85, 35, 0.4, 0.003, 0.4); break;
      case 'scrape': burst('brown', 'bandpass', 600, 300, 0.2, 0.002, 0.25, 2.5); burst('white', 'bandpass', 3000, 1800, 0.06, 0.002, 0.2, 3); break;
      // the gravity drive (gcNow): the engines' last roar as the field takes hold, a deep thump and a rising shimmer, then the cut; the field's collapse on the drop, a falling sweep
      // through a ripple; the relight: each catch a cough of the engines, the last one catching for good
      case 'gcEngage': tone('sine', 95, 34, 0.32, 0.004, 0.9); burst('brown', 'lowpass', 900, 90, 0.34, 0.004, 0.7); burst('pink', 'bandpass', 700, 3800, 0.12, 0.12, 0.9, 1.4); tone('triangle', 330, 660, 0.03, 0.15, 1.1); tone('sawtooth', 160, 45, 0.08, 0.002, 0.45); break;
      case 'gcCollapse': burst('pink', 'bandpass', 3200, 240, 0.14, 0.01, 0.8, 1.6); for (const w of [0, 0.12, 0.26]) tone('sine', 520 - w * 900, 260 - w * 400, 0.035, 0.004, 0.18, t + w); break;
      case 'gcCatch': burst('brown', 'lowpass', 700, 180, 0.2 * k, 0.003, 0.12); burst('white', 'bandpass', 1500, 600, 0.05 * k, 0.002, 0.06, 1.5); break;
      case 'gcLit': burst('brown', 'lowpass', 900, 300, 0.24, 0.004, 0.5); tone('sawtooth', 48, 70, 0.08, 0.02, 0.5); break;
      case 'scIn': burst('pink', 'lowpass', 200, 5000, 0.3, 0.3, 1.2); tone('sawtooth', 60, 30, 0.15, 0.05, 1.2); break;
      case 'boost': burst('pink', 'bandpass', 260, 2600, 0.34, 0.04, 1.3, 1.2); tone('sawtooth', 70, 170, 0.12, 0.03, 1.0); tone('sine', 55, 40, 0.2, 0.005, 0.4); break;
      case 'drop': burst('pink', 'lowpass', 4000, 150, 0.32, 0.01, 1.0); tone('sine', 120, 40, 0.25, 0.005, 0.8); break;
      case 'jump': burst('pink', 'lowpass', 100, 8000, 0.4, 0.8, 1.5); tone('sawtooth', 40, 400, 0.18, 0.6, 1.4); break;
      case 'arrive': burst('white', 'lowpass', 8000, 200, 0.35, 0.005, 1.6); tone('sine', 200, 50, 0.25, 0.005, 1.2); break;
      case 'clamp': tone('square', 90, 60, 0.25, 0.002, 0.15); tone('square', 90, 60, 0.22, 0.002, 0.15, t + 0.25); burst('white', 'highpass', 2000, 600, 0.12, 0.05, 0.6, 0.7, t + 0.3); break;
      case 'beep': tone('sine', 1320, null, 0.05, 0.005, 0.07); tone('sine', 1760, null, 0.04, 0.005, 0.07, t + 0.09); break;
      case 'alarm': tone('square', 880, 660, 0.05, 0.005, 0.25); break;
      // the Redline Burn: the light (a hard bang and a rising howl), the cut, the vent's long hiss, the tumble's klaxon, a part failing, the hull's groan and creak
      case 'redlineOn': burst('brown', 'lowpass', 600, 90, 0.45, 0.003, 0.6); tone('sawtooth', 50, 140, 0.16, 0.02, 1.2); burst('pink', 'bandpass', 300, 2400, 0.25, 0.05, 1.4, 1.1); break;
      case 'redlineOff': tone('sawtooth', 130, 45, 0.12, 0.01, 0.9); burst('pink', 'lowpass', 2000, 120, 0.18, 0.01, 0.9); break;
      case 'redlineVent': burst('white', 'highpass', 2500, 900, 0.3, 0.02, 2.2, 0.8); burst('pink', 'bandpass', 1400, 300, 0.18, 0.05, 2.4, 1.2); tone('sine', 90, 40, 0.15, 0.005, 0.6); break;
      case 'redlineAlarm': for (const w of [0, 0.3, 0.6]) tone('square', 660, 440, 0.06, 0.005, 0.22, t + w); break;
      case 'redlineFail': tone('square', 300, 90, 0.08, 0.002, 0.3); burst('white', 'bandpass', 2600, 700, 0.14, 0.002, 0.25, 2); break;
      // (pitch: a share of their own, deeper the nearer the hull's rating: src/audio/hull-voice.js; 1 for the burn's)
      // (the hull's voice, src/audio/hull-voice.js: HULL_GAIN sets each against the engines, measured with tools/hull-voice-levels.mjs, 2026-12-31: they were 18-40 LU under them)
      // the frame groaning: a slow low moan sliding down, its octave, and the rumble of the load through the structure
      case 'hullGroan': { const G = HULL_GAIN.groan; tone('sawtooth', 70 * pitch, 38 * pitch, 0.14 * G, 0.35, 1.2, t, 0.6); tone('triangle', 141 * pitch, 96 * pitch, 0.06 * G, 0.4, 1.1, t, 0.5); burst('brown', 'bandpass', 220 * pitch, 120 * pitch, 0.2 * G, 0.4, 1.2, 2.5, t, 0.5); slip(19, 12, [[330 * pitch, 7, 1], [780 * pitch, 9, 0.4]], 0.5 * G, 0.4, 1.0, t, 0.5); break; }
      // a creak: stick-slip, the plates catching and letting go in a fast run of small clicks (slowing as it goes) rung through the hull's resonances, with grit in it
      case 'hullCreak': { const G = HULL_GAIN.creak; slip(36 * Math.sqrt(pitch), 22 * Math.sqrt(pitch), [[640 * pitch, 9, 1], [1530 * pitch, 12, 0.55], [300 * pitch, 6, 0.5]], G, 0.06, 0.35, t, 0.22); burst('brown', 'bandpass', 900 * pitch, 500 * pitch, 0.05 * G, 0.05, 0.35, 4, t, 0.2); break; }
      // the hull under a fast climb of pressure: a sharp metallic pop, a plate's ring after it; and the ticks of it settling once you level off
      case 'hullPop': { const G = HULL_GAIN.pop; burst('white', 'bandpass', 2200 * pitch, 900 * pitch, 0.09 * G, 0.001, 0.06, 2.5); tone('triangle', 760 * pitch, 610 * pitch, 0.05 * G, 0.001, 0.35); burst('brown', 'lowpass', 400 * pitch, 120, 0.12 * G, 0.002, 0.18); break; }
      case 'hullTick': { const G = HULL_GAIN.tick; tone('square', 2600 * pitch, 2300 * pitch, 0.012 * G, 0.001, 0.02); burst('white', 'bandpass', 3400 * pitch, null, 0.025 * G, 0.001, 0.025, 3); tone('triangle', 1180 * pitch, 1120 * pitch, 0.02 * G, 0.001, 0.09); break; }
      // a derelict's beacon (the DSCF Charon's): one low, faint ping, ringing a long while, a thin octave over it
      case 'ping': tone('sine', 440, 432, 0.09, 0.01, 2.4); tone('sine', 880, null, 0.022, 0.01, 1.6); break;
      case 'scoop': burst('white', 'bandpass', 2400, null, 0.08, 0.005, 0.12, 3); tone('sine', 520, 780, 0.05, 0.005, 0.15); break;
      case 'step': burst('brown', 'lowpass', 700, 200, 0.16, 0.003, 0.09); burst('white', 'bandpass', 2500, null, 0.03, 0.002, 0.04, 2); break;
      case 'gear': tone('square', 140, 90, 0.08, 0.01, 0.4); burst('brown', 'lowpass', 300, null, 0.12, 0.05, 0.8); break;
      // on foot, in a fight (src/ui/infiltrate.js)
      case 'needle': burst('white', 'bandpass', 3200, 1800, 0.07, 0.001, 0.04, 2); tone('sine', 900, 500, 0.03, 0.001, 0.04); break;
      case 'arcshot': tone('sawtooth', 2400, 300, 0.08, 0.002, 0.12); burst('white', 'highpass', 5000, null, 0.05, 0.001, 0.05); tone('sine', 140, 80, 0.06, 0.002, 0.1); break;
      case 'slug': burst('white', 'lowpass', 5000, 400, 0.34, 0.002, 0.28); burst('brown', 'lowpass', 400, 80, 0.4, 0.004, 0.35); break;
      case 'stunshot': tone('sine', 420, 160, 0.09, 0.004, 0.22); burst('pink', 'bandpass', 700, 300, 0.05, 0.004, 0.18, 2); break;
      case 'click': tone('square', 2200, null, 0.03, 0.001, 0.02); break;
      case 'ui': tone('triangle', 1900, 1300, 0.05, 0.001, 0.035); burst('white', 'bandpass', 5200, null, 0.025, 0.001, 0.012, 3); break; // a menu's click under the mouse
      case 'reload': tone('square', 300, 220, 0.04, 0.002, 0.05); burst('white', 'bandpass', 1800, null, 0.05, 0.002, 0.04, 3, t + 0.35); tone('square', 520, 400, 0.05, 0.002, 0.05, t + 0.7); break;
      case 'thud': burst('brown', 'lowpass', 300, 60, 0.3, 0.004, 0.3); break;
      case 'hurt': burst('brown', 'lowpass', 900, 200, 0.22, 0.002, 0.18); tone('triangle', 180, 90, 0.06, 0.002, 0.2); break;
      case 'klaxon': tone('sawtooth', 520, 380, 0.05, 0.02, 0.5); tone('sawtooth', 525, 385, 0.04, 0.02, 0.5); break;
      case 'unlock': tone('sine', 660, null, 0.05, 0.003, 0.06); tone('sine', 990, null, 0.05, 0.003, 0.09, t + 0.08); break;
      case 'grab': burst('pink', 'bandpass', 1400, null, 0.06, 0.003, 0.08, 2); break;
      case 'hiss': burst('white', 'bandpass', 3800, 1600, 0.12, 0.08, 0.6, 1.5); burst('pink', 'bandpass', 600, 300, 0.06, 0.05, 0.5, 4); tone('sawtooth', 70, 50, 0.04, 0.05, 0.5); break;
      case 'claw': burst('white', 'highpass', 2600, 900, 0.2, 0.002, 0.12); burst('brown', 'lowpass', 500, 120, 0.25, 0.002, 0.2); break;
      default:
    }
  }
}

// ───────── the score ─────────
const MOODS = {
  explore: { bpm: 62, root: 110, scale: [0, 2, 4, 6, 7, 9, 11], vol: 0.26 }, // lydian: open, wondering
  combat: { bpm: 132, root: 82.41, scale: [0, 1, 3, 5, 7, 8, 10], vol: 0.24 }, // phrygian: tense
  station: { bpm: 84, root: 130.81, scale: [0, 2, 4, 7, 9], vol: 0.22 }, // major pentatonic: warm
};

/** Generative music, scheduled a little ahead on the audio clock, in whatever mood things are in. */
class Score {
  constructor(ctx, out, levels = null) {
    this.ctx = ctx;
    this.levels = levels; // levels.js's bus: told which mood's gain to use
    this.bus = gain(ctx, 0);
    this.lp = filter(ctx, 'lowpass', 4000);
    this.bus.connect(this.lp).connect(out);
    this.mood = null; this.step = 0; this.next = 0; this.timer = null;
    this.noise = noiseBuffer(ctx, 'white', 1);
  }
  setMood(m) {
    if (m === this.mood) return;
    const c = this.ctx, now = c.currentTime;
    this.mood = m;
    this.bus.gain.cancelScheduledValues(now);
    this.bus.gain.setTargetAtTime(0, now, 0.6); // fade what was playing
    if (!m) { if (this.timer) clearInterval(this.timer); this.timer = null; return; }
    setTimeout(() => {
      if (this.mood !== m) return;
      this.step = 0; this.next = c.currentTime + 0.1;
      if (this.levels) this.levels.setTrack(`mood-${m}`, 0.5);
      this.bus.gain.setTargetAtTime(MOODS[m].vol, c.currentTime, 1.2);
      if (!this.timer) this.timer = setInterval(() => this.schedule(), 200);
    }, 1500);
  }
  note(deg, oct = 0) { const M = MOODS[this.mood], s = M.scale, n = ((deg % s.length) + s.length) % s.length, o = Math.floor(deg / s.length) + oct; return M.root * 2 ** ((s[n] + 12 * o) / 12); }
  voice(type, f, when, peak, a, d, lpf = 2000, detune = 0) {
    const c = this.ctx, o = c.createOscillator(), g = c.createGain(), fl = c.createBiquadFilter();
    o.type = type; o.frequency.value = f; o.detune.value = detune; fl.type = 'lowpass'; fl.frequency.value = lpf;
    o.connect(fl).connect(g).connect(this.bus);
    g.gain.setValueAtTime(0, when); g.gain.linearRampToValueAtTime(peak, when + a); g.gain.setTargetAtTime(0, when + a, d / 3);
    o.start(when); o.stop(when + a + d * 1.5);
  }
  hit(when, f, peak, d) {
    const c = this.ctx, s = c.createBufferSource(), fl = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noise; fl.type = 'bandpass'; fl.frequency.value = f; fl.Q.value = 1.2;
    s.connect(fl).connect(g).connect(this.bus);
    g.gain.setValueAtTime(peak, when); g.gain.exponentialRampToValueAtTime(0.0001, when + d);
    s.start(when); s.stop(when + d + 0.02);
  }
  schedule() {
    if (!this.mood) return;
    const c = this.ctx, M = MOODS[this.mood], beat = 60 / M.bpm;
    while (this.next < c.currentTime + 0.8) {
      const t = this.next, st = this.step, bar = Math.floor(st / 8), pos = st % 8, r = Math.random();
      if (this.mood === 'explore') {
        // eighth notes; a pad every two bars, a sparse high arpeggio, a low pulse now and then
        if (pos === 0 && bar % 2 === 0) { const d0 = [0, 3, 5, 4][(bar / 2) % 4]; for (const [i, dg] of [[0, d0], [1, d0 + 2], [2, d0 + 4]]) this.voice('triangle', this.note(dg, 1), t, 0.05, 2.2, 8, 900, i * 7 - 7); this.voice('sine', this.note(d0, -1), t, 0.07, 1.5, 7, 400); }
        if (r < 0.32) this.voice('sine', this.note([0, 2, 4, 6, 7, 9][Math.floor(Math.random() * 6)], 2), t, 0.035, 0.01, 1.6, 3000);
      } else if (this.mood === 'combat') {
        const riff = [0, 0, 3, 0, 1, 0, 5, 4];
        this.voice('sawtooth', this.note(riff[pos], -1), t, 0.07, 0.005, beat * 0.45, 700);
        if (pos % 2 === 1) this.hit(t, 7000, 0.04, 0.04); // hats
        if (pos === 2 || pos === 6) this.hit(t, 1800, 0.12, 0.14); // snare
        if (pos === 0) { this.voice('sine', 55, t, 0.18, 0.003, 0.25, 200); if (bar % 2 === 1) for (const dg of [0, 2, 4]) this.voice('square', this.note(dg + (bar % 4 === 3 ? 1 : 0), 1), t, 0.025, 0.01, beat * 3, 1500); }
        if (pos === 4) this.voice('sine', 55, t, 0.12, 0.003, 0.2, 200);
        if (r < 0.12) this.voice('square', this.note(4 + Math.floor(Math.random() * 4), 2), t, 0.02, 0.005, 0.12, 2500);
      } else {
        // the station: a warm chord a bar, a gentle tune over it
        if (pos === 0) { const d0 = [0, 3, 4, 2][bar % 4]; for (const dg of [d0, d0 + 2, d0 + 4]) this.voice('triangle', this.note(dg), t, 0.045, 0.3, beat * 7, 1400); this.voice('sine', this.note(d0, -1), t, 0.07, 0.05, beat * 6, 500); }
        if ((pos % 2 === 0 && r < 0.55) || (pos % 2 === 1 && r < 0.15)) this.voice('sine', this.note(Math.floor(Math.random() * 7), 1), t, 0.04, 0.01, beat * 1.4, 2600);
      }
      this.step++;
      this.next += beat / 2;
    }
  }
}

export { lerp };
