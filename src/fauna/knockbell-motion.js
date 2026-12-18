// The Knockbell's motion, the user's decisions of 2026-12-18 (assets/fauna/knockbell/KNOCKBELL_HANDOVER.md, "Motion"; the numbers are the
// model's own `motion`, src/fauna/data/knockbell.js), as pure functions of a creature's seed and the time: no state, no DOM, so the world can ask
// for any t (fauna.js membersOf) and a test can look at any moment.
//
//   knock 1: the vanes snap shut in 0.12 s and it jets upward; it coasts up shut for 1.0 s; knock 2: they snap open in 0.12 s, overshooting
//   to 1.08 and settling over 0.6 s; it drifts open, sinking slowly, for a while that differs each time; sometimes it repeats the pair 1.8 s
//   after the first. The tiers follow each other by 0.025 s (the top first). The double knock the pilot hears is these two snaps.
import { MODEL } from './data/knockbell.js';
import { hash } from '../render/gfx.js';

export const MOTION = MODEL.motion;
const K = MOTION.knock, R = MOTION.rise, SP = MOTION.spine, G = MOTION.glow, TAU = Math.PI * 2;
/** Tiers (Node_1..Node_6) and spine segments (Seg_0..Seg_6). */
export const TIERS = 6, SEGS = 7;
/** Seconds from knock 1's start to knock 2's start: the snap, then the coast shut. */
export const KNOCK2_AT = K.snap_s + K.hold_s;
/** Seconds from a pair's start to its vanes being settled open again. */
export const PAIR_S = KNOCK2_AT + K.snap_s + K.settle_s;
/** The creatures keep to slots of SLOT_S seconds, a pair (or two) starting somewhere in the first JITTER_S of each: so the drifts between them differ (about 4 to 11 s). */
export const SLOT_S = 9, JITTER_S = 3.5, REPEAT_CHANCE = 0.35;
/** The least a vane's openness goes to (past open): the overshoot of the snap open. */
export const OVERSHOOT = K.open_overshoot;

const ease = (u) => { u = u < 0 ? 0 : u > 1 ? 1 : u; return u * u * (3 - 2 * u); };
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);

/**
 * How open the vanes are (0 shut, 1 open, up to OVERSHOOT) q seconds after a pair's start: snapped shut in snap_s, shut (a slight flutter) for
 * hold_s, snapped open in snap_s to OVERSHOOT and settled to 1 over settle_s, open after.
 */
export function pairOpen(q, t = 0) {
  if (q < 0) return 1;
  if (q < K.snap_s) return 1 - ease(q / K.snap_s);
  if (q < KNOCK2_AT) return K.shut_flutter * (0.5 + 0.5 * Math.sin(t * 9));
  if (q < KNOCK2_AT + K.snap_s) return OVERSHOOT * ease((q - KNOCK2_AT) / K.snap_s);
  if (q < PAIR_S) return OVERSHOOT - (OVERSHOOT - 1) * ease((q - KNOCK2_AT - K.snap_s) / K.settle_s);
  return 1;
}

/** The pairs of knocks that start in slot n of a creature seeded s: [t1 (knock 1's start, absolute seconds)] (one, and sometimes a second K.repeat_after_s later). */
export function pairsIn(seed, n) {
  const t1 = n * SLOT_S + hash(seed, n, 71) * JITTER_S, out = [t1];
  if (hash(seed, n, 72) < REPEAT_CHANCE) out.push(t1 + K.repeat_after_s);
  return out;
}
/** The pairs that can matter at t (this slot's and the slot before's: nothing reaches further), oldest first. */
export function pairsAt(seed, t) {
  const n = Math.floor(t / SLOT_S);
  return [...pairsIn(seed, n - 1), ...pairsIn(seed, n)];
}
/** The vanes' openness at time t from a list of pair starts: the latest pair begun by t decides (open before any). */
export function openAt(pairs, t) {
  let q = -1;
  for (const p of pairs) if (p <= t) q = t - p;
  return pairOpen(q, t);
}
/** A tier's openness: the tiers follow by tier_lag_s each, the top (tier 1) first. */
export const tierOpen = (pairs, t, tier) => openAt(pairs, t - K.tier_lag_s * (tier - 1));

// ───────── the height: a jellyfish's ─────────
const DT = 1 / 30;
/**
 * The vertical speed (m/s) and height (m) of a creature over one slot, stepped as the handover says: at each knock 1 vz += 2.3, at each knock 2
 * vz -= 0.35, and every step vz += (-(0.6 + 3.0*open)*vz - 0.85*open)*dt. Starts the slot sinking at the open terminal speed. Returns { z: Float32Array
 * (a height every DT from the slot's start, 0 at the start), n }. `from` is the slot's start; pairs its pair starts.
 */
export function riseTable(pairs, from, steps = Math.ceil(SLOT_S / DT)) {
  const z = new Float32Array(steps + 1), drag0 = R.drag_shut_per_s, drag1 = R.drag_open_per_s - R.drag_shut_per_s;
  let vz = -R.sink_open_mps2 / R.drag_open_per_s, h = 0;
  for (let i = 1; i <= steps; i++) {
    const t0 = from + (i - 1) * DT, t1 = from + i * DT;
    for (const p of pairs) {
      if (p >= t0 && p < t1) vz += R.impulse_at_knock1_mps; // (knock 1)
      if (p + KNOCK2_AT >= t0 && p + KNOCK2_AT < t1) vz -= R.check_at_knock2_mps; // (knock 2)
    }
    const open = clamp01(openAt(pairs, t1));
    vz += (-(drag0 + drag1 * open) * vz - R.sink_open_mps2 * open) * DT;
    h += vz * DT;
    z[i] = h;
  }
  return { z, n: steps };
}
const slotCache = new Map();
/** The rise table of slot n for a seed (kept: a few dozen at a time). */
function slotRise(seed, n) {
  const key = `${seed}:${n}`;
  let r = slotCache.get(key);
  if (!r) {
    r = riseTable(pairsIn(seed, n), n * SLOT_S);
    if (slotCache.size > 96) slotCache.delete(slotCache.keys().next().value);
    slotCache.set(key, r);
  }
  return r;
}
/**
 * A creature's height (m) at time t, as its own slots' stepping gives it, with what each slot gains or loses over its length spread evenly across
 * it (the slot ends where it began: a creature that climbs a pair and sinks through the drift stays among its own few meters; the bands it lives
 * in are the roaming groups' own: fauna.js groupAt).
 */
export function heightAt(seed, t) {
  const n = Math.floor(t / SLOT_S), r = slotRise(seed, n), x = Math.min(r.n - 1e-9, (t - n * SLOT_S) / DT), i = Math.floor(x), f = x - i;
  const raw = r.z[i] * (1 - f) + r.z[i + 1] * f;
  return raw - ((t - n * SLOT_S) / SLOT_S) * r.z[r.n];
}

// ───────── the whole state ─────────
const D2R = Math.PI / 180;
/**
 * A creature's pose parameters at time t: { open (the top tier's), shut: [6] (shut_T1..6 weights: 1 shut, 0 open, below 0 past open), wave: [6] (the rim
 * wave's amount a tier: openness squared), phase (the wave's), seg: [7] { s (scale along its own axis), ax, ay (turns, radians: about X, about Y) },
 * glow (the Blender material's emission strength), glowK (that in the game's glow units), z (height, m), knock: null | { key, kind (1 shut, 2 open), age } (the snap
 * that began within the last 0.3 s: the sound's moment) }.
 */
export function knockbellState(seed, t) {
  const pairs = pairsAt(seed, t), o = pairs.length ? openAt(pairs, t) : 1;
  const shut = [], wave = [];
  for (let k = 1; k <= TIERS; k++) { const ok = tierOpen(pairs, t, k); shut.push(1 - ok); wave.push(clamp01(ok) ** 2); }
  // the spine: each Seg_k runs a little behind the one above, ringing after the squeeze (knock 1) and the stretch (knock 2)
  const seg = [], leanShut = clamp01(1 - o);
  for (let k = 0; k < SEGS; k++) {
    const tk = t - SP.lag_down_s * k;
    let s = 1 + SP.idle_stretch * Math.sin((TAU * tk) / SP.idle_period_s - 0.7 * k) + SP.open_stretch * clamp01(openAt(pairs, tk));
    for (const p of pairs) {
      for (const [at, A] of [[p, SP.knock1_squeeze], [p + KNOCK2_AT, SP.knock2_stretch]]) {
        const d = tk - at;
        if (d > 0 && d < 3) s += A * (1 - Math.exp(-d / SP.attack_s)) * Math.exp(-d / SP.decay_s) * Math.cos((TAU * d) / SP.ring_s);
      }
    }
    const g = k / (SEGS - 1);
    seg.push({
      s: Math.max(SP.min_scale, s),
      ax: g * SP.sway_deg[0] * D2R * Math.sin((TAU * t) / SP.sway_period_s[0]),
      ay: g * SP.sway_deg[1] * D2R * Math.sin((TAU * t) / SP.sway_period_s[1]) + g * 1.5 * D2R * leanShut, // (and leaning 1.5 degrees times k/6 while shut)
    });
  }
  const oc = clamp01(o), glow = G.base + G.open * oc + G.pulse * oc * Math.sin((TAU * t) / G.pulse_period_s);
  // the snap in the last 0.3 s, for the sound: each knock is one snap
  let knock = null;
  for (const p of pairs) for (const [at, kind] of [[p, 1], [p + KNOCK2_AT, 2]]) if (t >= at && t - at < 0.3) knock = { key: `${Math.round(at * 1000)}:${kind}`, kind, age: t - at };
  return { open: o, shut, wave, phase: (TAU * t) / MOTION.rim_wave.period_s, seg, glow, glowK: glowUnits(glow), z: heightAt(seed, t), knock };
}
/** The Blender material's emission strength (1.5 shut .. about 5.2 open, 6.4 at the pulse's peak) in the game's lamp units: 1 is the nodes' full color (as the old pulse's top), the peak a little over. */
export const glowUnits = (g) => g / (G.base + G.open);
