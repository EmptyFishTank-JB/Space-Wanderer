// The gravity drive seen from outside and heard in the seat (the owner, 2027-01-02: "I want the gravity cruise engaging to be visible like the boosters glowing and then extinguishing or
// something that would realistically happen"). Gravitational cruise is a field drive, not thrust, so what shows is the handover from the one to the other:
//
//   charge   the drive spools the engines up as the field builds: the plumes lengthen and whiten, the trail takes the boost's hot glow, the nozzles go white-hot, and a faint blue-white
//            shimmer grows on the hull's edges (the field shell); a hum climbs under the charge whine.
//   engage   a bright flash at the nozzles, then the engines cut: the plumes shrink back into the nozzles and gutter out over GC_FX.outS, the nozzles cool from white-blue through orange to
//            a dull red and go dark over a few seconds, and the trail, no longer fed, is left behind; the field shell flares once and settles to a faint steady shimmer. The speed effects
//            (render.js dust) take over from there.
//   drop     the field collapses with a ripple (a bright band running down the hull, nose to tail), and the engines relight: a few stuttering catches, then a steady burn.
//
// Pure data, importable in Node (tests/gc-fx.test.mjs). GcFx keeps one small record a craft (by its model id) and turns the craft's drive state each frame into a look, m.gc:
//   { plume, mul, flash, heat, field, ripple, boost, len }   plume: a burn (0..1.3) the plumes are drawn at least at; mul: the craft's own burn is multiplied by it (0: the engines cut);
//   flash: the nozzle flash (0..1); heat: the nozzles' leftover heat after the cut (0..1, the color ramp heatColor); field: the field shell's strength (0..1); ripple: the collapse's band,
//   its place down the hull (0 none, else 0..1 nose to tail); boost: the trail's glow (engine-trail.js boostOf); len: the hull's length (m, for the ripple's band).
// The card only reads it (render.js plumes(), gpu-models.js modelInstance): the processor draws what it drew before. Nothing is read back from the card.
//
// A craft's drive state, m.gcs: a number 0..1 while it charges (the share done), GCS.on in gravitational cruise, GCS.off in normal space (engines on), GCS.dark out of cruise with its engines
// left off (the glide down to a world), or null/undefined where it is none of these (hyperspace, docked: its record forgotten, no effect).

/** The drive states a model gives (m.gcs), besides the charge's 0..1. */
export const GCS = { on: 2, off: -1, dark: -2 };

/** The numbers: times in seconds. */
export const GC_FX = {
  flashTau: 0.11, flashS: 0.55, // the nozzle flash's e-fold, and how long it is drawn
  outS: 0.45, // the plumes shrinking back and guttering out after the flash
  coolTau: 1.6, coolS: 7, // the nozzles' heat after the cut: its e-fold, and when it is gone
  field: { charge0: 0.05, charge1: 0.55, flare: 1, flareTau: 0.4, steady: 0.14, cancelTau: 0.35 },
  spool: { k0: 0.35, k1: 1.25, pow: 1.4, boost0: 0.35, boost1: 0.85 }, // the plume's burn over the charge, and where the trail takes the glow
  ripple: { s: 0.8, field: 0.7 }, // the collapse's run down the hull, and the field's strength at its start
  // the relight: [start, length] of each catch (s after the drop), the last one the steady burn; at each catch the burn is at least `min`, between them the engines are out (mul `gap`)
  relight: { catches: [[0.12, 0.05], [0.23, 0.04], [0.34, 0.08], [0.5, Infinity]], min: 0.5, gap: 0, flash: 0.35 },
  forgetS: 15, // a record not seen for this long is let go
};

const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const seedOf = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return ((h >>> 0) % 10007) / 10007; };
const hash = (a, b) => { const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return x - Math.floor(x); };

/**
 * The nozzles' color at a leftover heat h (0..1), as [r, g, b] 0..255 of light added at full strength (the caller scales it by heatGlow): white-blue hot, then white, yellow-orange, orange-red
 * and a dull red as it cools (a blackbody's run, pushed a little blue at the top, where the exhaust's own light is). out: a reused array.
 */
export function heatColor(h, out = [0, 0, 0]) {
  const K = [[0, 110, 18, 6], [0.25, 190, 45, 12], [0.5, 255, 120, 35], [0.72, 255, 205, 130], [0.88, 250, 240, 235], [1, 200, 220, 255]];
  const x = clamp01(h);
  let i = 0;
  while (i < K.length - 2 && x > K[i + 1][0]) i++;
  const a = K[i], b = K[i + 1], f = clamp01((x - a[0]) / (b[0] - a[0]));
  out[0] = a[1] + (b[1] - a[1]) * f; out[1] = a[2] + (b[2] - a[2]) * f; out[2] = a[3] + (b[3] - a[3]) * f;
  return out;
}
/** How strongly the leftover heat glows (0..1): a cooling metal dims much faster than it reddens. */
export const heatGlow = (h) => Math.pow(clamp01(h), 1.6);

/** The relight's burn multiplier and floor at dt seconds after the drop (seed 0..1 stretches the pattern a little, so a fleet doesn't catch in step): { on, mul, min, flash }. */
export function relightAt(dt, seed = 0, out = { on: false, mul: 1, min: 0, flash: 0 }) {
  const R = GC_FX.relight, s = 0.85 + 0.3 * seed;
  out.on = false; out.mul = R.gap; out.min = 0; out.flash = 0;
  for (const [a, l] of R.catches) {
    const t0 = a * s, t1 = t0 + l * s;
    if (dt >= t0 && dt < t1) {
      out.on = true; out.mul = 1; out.min = l === Infinity ? 0 : R.min;
      out.flash = R.flash * Math.exp(-(dt - t0) / 0.06);
      if (l === Infinity) { const w = dt - t0; out.min = R.min * Math.max(0, 1 - w / 0.4); } // (the steady burn: from the catch's floor down to the craft's own)
      return out;
    }
  }
  return out;
}

/** A fresh look (every field at rest). */
export const restLook = () => ({ plume: 0, mul: 1, flash: 0, heat: 0, field: 0, ripple: 0, boost: 0, len: 40, thrust: -1 });

/**
 * The look of a craft's record at time t (pure: the record and t give it). rec: { ph ('off' | 'charge' | 'gc' | 'dark'), k (the charge), tE (engaged at), tD (dropped at), tC (a charge
 * cancelled at), kC (the charge it had), relit (whether a drop relights the engines), seed }. Returns out (restLook's shape), or null where nothing shows.
 */
export function lookAt(rec, t, out = restLook()) {
  const F = GC_FX, S = F.spool, FL = F.field;
  Object.assign(out, restLook());
  let any = false;
  if (rec.ph === 'charge') {
    const k = clamp01(rec.k);
    out.plume = S.k0 + (S.k1 - S.k0) * Math.pow(k, S.pow);
    out.boost = smooth(S.boost0, S.boost1, k);
    out.field = FL.charge0 + (FL.charge1 - FL.charge0) * k * k;
    out.thrust = Math.min(1, 0.4 + 0.6 * k); // (the nozzles white-hot as the engines spool)
    return out;
  }
  if (rec.ph === 'gc') {
    out.mul = 0; out.field = FL.steady; any = true;
    const dt = t - rec.tE;
    if (dt >= 0 && dt < F.coolS + F.outS) {
      if (dt < F.flashS) out.flash = Math.exp(-dt / F.flashTau);
      if (dt < F.outS) {
        // the plumes drawn back into the nozzles, guttering as they go
        const g = 1 - smooth(0, F.outS, dt), gut = dt > F.outS * 0.4 ? 0.55 + 0.45 * hash(Math.floor(dt * 40), rec.seed * 100) : 1;
        out.plume = S.k1 * g * gut; out.boost = g;
      }
      out.heat = dt < F.outS ? 1 : Math.exp(-(dt - F.outS) / F.coolTau);
      if (out.heat < 0.02) out.heat = 0;
      out.field += FL.flare * Math.exp(-dt / FL.flareTau);
      out.thrust = dt < F.outS ? 1 - smooth(0, F.outS, dt) : 0;
    } else out.thrust = 0;
    return out;
  }
  // out of cruise (or never in it): a collapse and relight playing out, a cancelled charge dying away
  const dD = t - rec.tD;
  if (dD >= 0 && dD < 2) {
    if (dD < F.ripple.s) { out.ripple = Math.max(1e-3, dD / F.ripple.s); out.field = F.ripple.field * (1 - smooth(0, F.ripple.s, dD)); any = true; }
    if (rec.relit) {
      const r = relightAt(dD, rec.seed);
      if (r.mul < 1 || r.min > 0 || r.flash > 0.01) { out.mul = r.mul; out.plume = r.min; out.flash = r.flash; any = true; }
    } else { out.mul = 0; any = true; }
    const heat = rec.heatD * Math.exp(-dD / F.coolTau);
    if (heat > 0.02) { out.heat = heat; any = true; }
  } else if (rec.ph === 'dark') { out.mul = 0; any = true; }
  const dC = t - rec.tC;
  if (dC >= 0 && dC < 1.5 && rec.kC > 0) {
    const d = Math.exp(-dC / FL.cancelTau);
    out.plume = Math.max(out.plume, (S.k0 + (S.k1 - S.k0) * Math.pow(rec.kC, S.pow)) * d);
    out.field = Math.max(out.field, (FL.charge0 + (FL.charge1 - FL.charge0) * rec.kC * rec.kC) * d);
    out.boost = Math.max(out.boost, smooth(S.boost0, S.boost1, rec.kC) * d);
    any = true;
  }
  return any ? out : null;
}

/** The drive state (m.gcs) of the pilot's craft: its mode, and its charge's share (0..1). */
export function gcsOfMode(mode, chargeK) {
  if (mode === 'charging') return clamp01(chargeK);
  if (mode === 'gravity') return GCS.on;
  if (mode === 'normal' || mode === 'landed' || mode === 'docked') return GCS.off;
  if (mode === 'glide') return GCS.dark;
  return null;
}
/** The drive state of a station's traffic (traffic.js: phase, charge). */
export function gcsOfTraffic(n) {
  if (n.phase === 'charging') return clamp01(n.charge || 0);
  if (n.phase === 'away' || n.phase === 'in') return GCS.on;
  if (n.phase === 'approach' || n.phase === 'out' || n.phase === 'docked') return GCS.off;
  return null;
}

/** The drive effects of every craft that has them: one record a craft, kept between frames. */
export class GcFx {
  constructor() { this.recs = new Map(); this.lastT = -Infinity; }
  /** The record of key, told its drive state gcs (see GCS) at time t: the changes of state are what set its clocks. null gcs: the record forgotten. */
  see(key, gcs, t) {
    let rec = this.recs.get(key);
    if (gcs == null || !Number.isFinite(gcs)) { if (rec) this.recs.delete(key); return null; }
    if (rec && t < rec.seen - 1) rec = null; // (the clock went back: a load, a new session)
    if (!rec) { rec = { ph: null, k: 0, tE: -1e9, tD: -1e9, tC: -1e9, kC: 0, heatD: 0, relit: true, seed: seedOf(String(key)), seen: t }; this.recs.set(key, rec); }
    const was = rec.ph;
    let ph;
    if (gcs >= 0 && gcs <= 1) ph = 'charge';
    else if (gcs === GCS.on) ph = 'gc';
    else if (gcs === GCS.dark) ph = 'dark';
    else ph = 'off';
    if (ph !== was) {
      if (ph === 'gc' && was === 'charge') rec.tE = t; // (engaged: the flash and the cut. Into cruise any other way (out of hyperspace, a new record): no flash)
      if ((ph === 'off' || ph === 'dark') && was === 'gc') {
        rec.tD = t; rec.relit = ph === 'off';
        const L = lookAt(rec, t - 1e-6); // (the heat the nozzles still had, carried on cooling)
        rec.heatD = L ? L.heat : 0;
      }
      if (ph === 'off' && was === 'dark') rec.relit = true;
      if (was === 'charge' && ph !== 'gc') { rec.tC = t; rec.kC = rec.k; }
      rec.ph = ph;
    }
    if (ph === 'charge') rec.k = gcs;
    rec.seen = t;
    return rec;
  }
  /** A craft's look at t (after see()), or null. */
  look(key, t) { const rec = this.recs.get(key); return rec ? lookAt(rec, t) : null; }
  /**
   * Each frame, over the models about to be drawn: each with a drive state (m.gcs) is seen, and given m.gc (its look) where something shows. tier: the effects' level from the
   * graphics preset (0: LOW, no field shell; 1 and up: all of it). Records not seen for GC_FX.forgetS are let go. Returns how many models were given a look.
   */
  dress(models, t, tier = 2) {
    let n = 0;
    for (const m of models) {
      if (m.gcs === undefined || !m.id) continue;
      const rec = this.see(m.id, m.gcs, t);
      if (!rec) continue;
      const L = lookAt(rec, t);
      if (!L) continue;
      if (tier < 1) { L.field = 0; L.ripple = 0; }
      L.len = (m.cls && m.cls.len) || m.gcLen || 40;
      m.gc = L; n++;
    }
    if (t - this.lastT > 1 || t < this.lastT) { for (const [k, r] of this.recs) if (t - r.seen > GC_FX.forgetS || t < r.seen - 1) this.recs.delete(k); this.lastT = t; }
    return n;
  }
}

/** The burn a model's plumes are drawn at, its look (m.gc) given: its own burn k times mul, at least plume. */
export const gcBurn = (g, k) => (g ? Math.max(k * g.mul, g.plume) : k);
/** The nozzle glow (the card's model shader: thrust) with the look given: the engines' own (th) times mul, at least the look's own (thrust, -1 none). */
export const gcThrust = (g, th) => (g ? Math.max((th || 0) * g.mul, g.thrust) : th || 0);
