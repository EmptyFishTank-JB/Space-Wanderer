// The hull's own voice under pressure (2026-12-30, the owner's ask): down in a giant's air, or under a sea, the hull creaks and groans as the ambient pressure climbs,
// more often and deeper-pitched as it nears and passes its rating; quiet and rare in the upper air, frequent and heavy deep down. It pops when the pressure climbs fast
// (a quick descent: the frame taking up the load in jumps) and ticks as it settles once you level off (the strain let go in small steps).
//
// Pure and seeded by time: the moments come from the clock cut in SLOT_S slots, each a hashed chance by the rates at that moment, so they never fall into a pattern and
// are the same at any frame rate. The pilot (src/ui/pilot/redline.js) plays them through flightsound.js's one-shots (the audio guard makes their options finite) and
// rumbles the groans (haptics 'hullGroan'); a dive (src/flight/divesession.js) the same under the sea. Held while the Redline Burn is lit (it has its own hull sounds) and
// for a moment after one of its creaks or groans, so the two never double up.

/** s: the clock's slots, each one chance of each sound. */
export const SLOT_S = 0.05;
/**
 * The numbers (f: the ambient pressure over the hull's rating).
 * creak: from F0 of the rating up, every ~90 s at first, rising as (f / FULL)^EXP to every RATE_MAX⁻¹ s at FULL and past.
 * groan: from G0 of the rating up, rising as ((f - G0) / (FULL - G0))² to GROAN_MAX a second.
 * pop: when the pressure climbs faster than POP_X of the rating a second (smoothed over SMOOTH_S), POP_K times the excess a second, at most POP_MAX, louder deep.
 * tick: the strain a fast climb leaves (STRAIN_K times the excess a second, at most STRAIN_MAX ticks' worth), let go in ticks once the climb is under LEVEL_X for LEVEL_S.
 * quiet: s held after the Redline Burn's own hull sound.
 */
export const HULL = {
  F0: 0.02, CREAK_MIN: 1 / 90, CREAK_MAX: 0.4, FULL: 1.2, EXP: 2.2,
  G0: 0.4, GROAN_MAX: 0.25,
  POP_X: 0.0008, POP_K: 300, POP_MAX: 0.6,
  STRAIN_K: 400, STRAIN_MAX: 6, LEVEL_X: 0.0004, LEVEL_S: 0.4,
  SMOOTH_S: 0.5, QUIET_S: 2.5,
};
const clamp01 = (x) => Math.max(0, Math.min(1, x));
/** A hash of the slot (0..1). */
function h01(a, b, c) {
  let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(c | 0, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Creaks a second at f (pressure over rating). */
export const creakRate = (f) => (f < HULL.F0 ? 0 : HULL.CREAK_MIN + (HULL.CREAK_MAX - HULL.CREAK_MIN) * Math.min(1, f / HULL.FULL) ** HULL.EXP);
/** Groans a second at f. */
export const groanRate = (f) => (f < HULL.G0 ? 0 : HULL.GROAN_MAX * Math.min(1, (f - HULL.G0) / (HULL.FULL - HULL.G0)) ** 2);
/** Pops a second for a climb of x (the rating's share a second) at f. */
export const popRate = (x, f) => Math.min(HULL.POP_MAX, HULL.POP_K * Math.max(0, x - HULL.POP_X)) * (0.3 + 0.7 * clamp01(f));
/** The pitch the hull's sounds take at f: thin and high in the upper air, deep near the rating and past (a share of the sound's own pitch). */
export const pitchOf = (f) => 1.2 - 0.5 * Math.min(1, f / HULL.FULL);

/**
 * How loud each sound is at f (0..1, before the pilot's own share): a floor that is heard over the engines even near the cloud tops (2026-12-31: the owner heard none,
 * the creaks there at a tenth of the engines' level), climbing to full at the rating. A tick is quieter, a scatter of small ones.
 */
export const LOUD = { hullCreak: [0.6, 0.4], hullGroan: [0.65, 0.35], hullPop: [0.55, 0.45], hullTick: [0.45, 0.25] };
export const loudOf = (name, f) => { const [a, b] = LOUD[name] || [0.5, 0.5]; return a + b * clamp01(f); };

/** A new voice's state. seed: anything (a craft's, a session's): two hulls side by side don't creak together. */
export const newHullVoice = (seed = 1) => ({ seed: seed | 0, t: null, bar: null, x: 0, strain: 0, levelT: 0, ticks: [], quietUntil: -1 });

/**
 * One step. o: { t (s, the game's clock), bar (the ambient pressure), rated (the hull's rating, bar), burn (the Redline Burn lit), redline (its own creak or groan this step) }.
 * Returns the sounds due: [{ name ('hullCreak', 'hullGroan', 'hullPop', 'hullTick'), k (loudness 0..1), pitch, rumble (0..1: how hard the pad shakes; 0 none) }].
 */
export function hullVoiceStep(V, { t, bar, rated, burn = false, redline = false }) {
  const out = [];
  if (redline && Number.isFinite(t)) V.quietUntil = t + HULL.QUIET_S;
  if (!Number.isFinite(t) || !Number.isFinite(bar) || !(rated > 0)) { V.t = null; V.bar = null; return out; }
  if (V.t == null || t < V.t || t - V.t > 1) { V.t = t; V.bar = bar; V.x = 0; return out; } // (the first step, or the clock jumped: nothing heard for the gap)
  const dt = t - V.t, f = bar / rated;
  // the climb, smoothed: the share of the rating a second (descending: up)
  if (dt > 0) { const x = (bar - V.bar) / rated / dt, a = Math.min(1, dt / HULL.SMOOTH_S); V.x += (x - V.x) * a; }
  const quiet = burn || t < V.quietUntil;
  // the strain a fast climb builds, let go in ticks once you level off
  if (V.x > HULL.POP_X) { V.strain = Math.min(HULL.STRAIN_MAX, V.strain + HULL.STRAIN_K * (V.x - HULL.POP_X) * dt); V.levelT = 0; }
  else if (Math.abs(V.x) < HULL.LEVEL_X) {
    V.levelT += dt;
    if (V.levelT >= HULL.LEVEL_S && V.strain >= 0.5) {
      const n = Math.min(6, Math.round(V.strain) + 1);
      let at = t;
      for (let i = 0; i < n; i++) { at += 0.15 + 0.55 * h01(Math.floor(t * 20), i, V.seed ^ 0x71c); V.ticks.push({ at, k: loudOf('hullTick', f) * (0.7 + 0.3 * h01(Math.floor(t * 20), i + 9, V.seed)) }); }
      V.strain = 0;
    }
  } else V.levelT = 0;
  const p0 = pitchOf(f), cr = creakRate(f), gr = groanRate(f), pr = popRate(V.x, f);
  for (let s = Math.floor(V.t / SLOT_S) + 1, s1 = Math.floor(t / SLOT_S); s <= s1; s++) {
    if (quiet) break;
    const jitter = (k) => 1 + 0.16 * (h01(s, k, V.seed) - 0.5);
    if (h01(s, 1, V.seed) < gr * SLOT_S) out.push({ name: 'hullGroan', k: loudOf('hullGroan', f), pitch: p0 * jitter(2), rumble: 0.35 + 0.5 * clamp01(f) });
    else if (h01(s, 3, V.seed) < cr * SLOT_S) out.push({ name: 'hullCreak', k: loudOf('hullCreak', f), pitch: p0 * jitter(4), rumble: 0 });
    if (h01(s, 5, V.seed) < pr * SLOT_S) out.push({ name: 'hullPop', k: loudOf('hullPop', f), pitch: p0 * jitter(6), rumble: 0.15 * clamp01(f) });
  }
  // the settling ticks as they come due (dropped while quiet)
  for (let i = V.ticks.length - 1; i >= 0; i--) if (V.ticks[i].at <= t) { const tk = V.ticks.splice(i, 1)[0]; if (!quiet) out.push({ name: 'hullTick', k: tk.k, pitch: p0, rumble: 0 }); }
  if (burn) { V.strain = 0; V.ticks.length = 0; }
  V.t = t; V.bar = bar;
  return out;
}
