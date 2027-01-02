// The drives' trails on the graphics card (the owner, 2026-12-31: "the boosting trail is choppy and not a full trail. The trail that is left behind when not boosting needs to be more like a smoke or
// chem trail before it fades away"). Pure data, importable in Node (tests/engine-trail.test.mjs); render.js plumes() feeds it and gpu-fx-draw.js draws what it writes into the particle list.
//
//   TrailBank  a fixed ring buffer of samples a nozzle (TRAIL.tracks nozzles, TRAIL.samples each, all typed arrays made once): the place the plume ends, sampled TRAIL.hz times a second of the game's
//              clock and filled in between frames (a slow frame or a fast ship leaves no gap: the samples a frame skipped are laid along the way it came), each kept in the frame its craft flies in.
//   ribbons    each nozzle's samples as two ribbons of instanced quads (gpu-fx-glsl.js RIBBON_*): a Catmull-Rom spline through the samples (each instance the span between two samples, with their
//              neighbors for the tangents, so the strip is one smooth piece), turned to face the eye. The GLOW: the boost's hot trail (and the Redline Burn's), white near the nozzle, blue along it,
//              fading over TRAIL.glow.life. The SMOKE: what the burn leaves behind, lit by the star and the worlds' light (not glowing): in vacuum the gas spreads and is gone in a second, faint;
//              in cold air it condenses into a contrail that starts a little behind the nozzle, lingers, widens and softens, its billows fixed in the air (noise along the length it was laid).
//
// Card only: the processor keeps the puffs it drew before (render.js plumes()).

/** The trails' numbers. Life in seconds, widths in nozzle radii (r) or meters, speeds in m/s. */
export const TRAIL = {
  tracks: 16, // nozzles with a trail at once (the oldest is reused past that)
  samples: 320, // samples kept a nozzle: TRAIL.hz times the longest life, with room
  hz: 20, // samples a second of game time (the spline is drawn in TRAIL.sub pieces between two)
  sub: 6,
  gap: 0.25, // s: a nozzle not fed for longer starts a new run (the old one is not joined to it)
  tau: 0.8, // s: how fast the exhaust's own push dies away
  glow: { life: 0.9, w0: 0.85, wGrow: 1.6, amp: 0.55, outer: [70, 110, 255], red: [255, 110, 50] },
  smoke: {
    vacLife: 1.8, airLife: 14, // s
    vacSpread: 3.0, // r a second: the gas spreading in vacuum
    airSpread: 1.5, airSpreadR: 0.5, airPow: 0.65, // a contrail's widening: (airSpreadR r + airSpread m) * age^airPow
    vacDens: 0.3, airDens: 1.0, // the share it covers at its middle, fresh, at full burn
    vacGap: 0.05, airGap: 0.15, // s it takes to show (the exhaust cooling till its water condenses)
    vac: [150, 156, 168], air: [236, 238, 242],
    drift: 0.6, // m/s: a contrail's slow drift in the air
  },
  ribbons: { glow: 1024, smoke: 2048 }, // instances a frame the card draws (24 floats each)
  floats: 24,
  minPx: 0.75, // the narrowest a ribbon is drawn, in retro pixels (thinner: wider and fainter, its light kept)
};

const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

/** The glow at a sample's age: { w (m), a (amplitude) }; heat 0..1 (the boost's push when it was laid), r the nozzle's radius (m). a is 0 at the end of its life. */
export function glowAt(age, heat, r, out = { w: 0, a: 0 }) {
  const G = TRAIL.glow, x = clamp01(age / G.life);
  out.w = r * (G.w0 + G.wGrow * x); out.a = heat * G.amp * (1 - x) * (1 - x);
  return out;
}
/** A trail's smoke life (s) in air of contrail strength airK (0 vacuum or warm air, 1 cold thick air). */
export const smokeLife = (airK) => TRAIL.smoke.vacLife + (TRAIL.smoke.airLife - TRAIL.smoke.vacLife) * clamp01(airK);
/** The smoke at a sample's age: { w (m), a (density 0..1) }; s its strength when laid (smokeStrength), r the nozzle's radius (m), airK as smokeLife's. */
export function smokeAt(age, s, r, airK, out = { w: 0, a: 0 }) {
  const S = TRAIL.smoke, k = clamp01(airK), L = smokeLife(k), x = clamp01(age / L), w0 = r * 1.1;
  const wv = r * S.vacSpread * age, wa = (S.airSpreadR * r + S.airSpread) * Math.pow(Math.max(0, age), S.airPow);
  const w = w0 + wv + (wa - wv) * k;
  const gap = S.vacGap + (S.airGap - S.vacGap) * k;
  out.w = w; out.a = s * smooth(0, gap, age) * Math.pow(1 - x, 1.6) * Math.sqrt(w0 / w);
  return out;
}
/** How strong a burn's smoke is when laid: the burn's push k, the air's contrail strength. */
export const smokeStrength = (k, airK) => Math.min(1, k) * (TRAIL.smoke.vacDens + (TRAIL.smoke.airDens - TRAIL.smoke.vacDens) * clamp01(airK));
/**
 * The contrail strength of the air a craft is in (0..1): how much air (atmo: the world's air, 0..1; alt: km over its ground or 1-bar level; depth: how deep its air goes, km) times how cold it is
 * there. A contrail forms where the exhaust's water freezes, in cold air (on Earth above about 8 km, the Schmidt-Appleman criterion): a giant's air is cold everywhere a ship flies; a solid world's
 * only high up (from 15% of its air's depth, full by 45%), so a racer on the ground leaves no contrail, only its exhaust's short haze.
 */
export function contrailK(atmo, alt, depth, giant) {
  if (!(atmo > 0) || !(depth > 0) || alt > depth) return 0;
  const thick = clamp01(atmo * 1.3 * (1 - Math.max(0, alt) / depth));
  const cold = giant ? 1 : smooth(0.15, 0.45, alt / depth);
  return thick * cold;
}
/** Whether a model is boosting, 0..1: its own word (m.boost, the pilot's ship and the cloud race's rivals), else a burn past full (a racer's boost, burnK over 1). The Redline Burn counts, and the gravity drive's spool (m.gc.boost). */
export function boostOf(m, k) {
  if (m.redline > 0) return 1;
  if (m.gc && m.gc.boost > 0) return Math.min(1, m.gc.boost); // (the gravity drive spooling the engines up, and their last burst as it engages: gc-fx.js)
  if (m.boost != null) return m.boost ? 1 : 0;
  return clamp01((k - 1) / 0.2);
}

const clusters = new WeakMap();
/**
 * A craft's nozzles grouped for their trails (exhausts: render.js exhaustsOf, [{ p, d, r }] in its frame, m): nozzles that touch (centers within 1.6 (ri + rj), the same way) are one cluster, whose
 * exhaust merges a few meters back into one trail (the survey ship's two banks of twelve: two trails, not twenty-four). Each: { p (the centroid), d, r (the cluster's half-width: its farthest
 * nozzle's edge, times 0.75), rm (its nozzles' mean radius: where the plume ends), n }. Kept by the array (a fixed hull's is the same each frame).
 */
export function clusterExhausts(ex) {
  if (!ex || !ex.length) return [];
  let out = clusters.get(ex);
  if (out) return out;
  const n = ex.length, up = Array.from({ length: n }, (_, i) => i), find = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    const a = ex[i], b = ex[j], dd = a.d[0] * b.d[0] + a.d[1] * b.d[1] + a.d[2] * b.d[2];
    if (dd > 0.97 && Math.hypot(a.p[0] - b.p[0], a.p[1] - b.p[1], a.p[2] - b.p[2]) <= 1.6 * (a.r + b.r)) up[find(i)] = find(j);
  }
  const groups = new Map();
  for (let i = 0; i < n; i++) { const k = find(i); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(ex[i]); }
  out = [];
  for (const g of groups.values()) {
    const c = [0, 0, 0], d = [0, 0, 0];
    let rm = 0;
    for (const e of g) for (let k = 0; k < 3; k++) { c[k] += e.p[k] / g.length; d[k] += e.d[k]; }
    const dl = Math.hypot(d[0], d[1], d[2]) || 1;
    for (let k = 0; k < 3; k++) d[k] /= dl;
    let r = 0;
    for (const e of g) { rm += e.r / g.length; r = Math.max(r, Math.hypot(e.p[0] - c[0], e.p[1] - c[1], e.p[2] - c[2]) + e.r); }
    out.push({ p: c, d, r: g.length > 1 ? r * 0.75 : g[0].r, rm, n: g.length });
  }
  clusters.set(ex, out);
  return out;
}

const strSeed = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return ((h >>> 0) % 10007) / 10007; };

/**
 * The nozzles' samples. Positions are kept in the craft's frame (km; world km where it has none), each with the exhaust's push (km/s in the same frame, dying away over TRAIL.tau) and a drift.
 * Nothing is allocated after the constructor but a track's key and frame.
 */
export class TrailBank {
  constructor(tracks = TRAIL.tracks, samples = TRAIL.samples) {
    this.T = tracks; this.N = samples;
    const n = tracks * samples;
    this.P = new Float64Array(n * 3); this.V = new Float64Array(n * 3); this.Dr = new Float32Array(n * 3);
    this.B = new Float64Array(n); this.U = new Float64Array(n); // birth (s), length along the run (m)
    this.R = new Float32Array(n); this.H = new Float32Array(n); this.S = new Float32Array(n); this.A = new Float32Array(n); // nozzle radius (m), glow heat, smoke strength, contrail air
    this.K = new Uint8Array(n); // 1: the first sample of a run
    this.head = new Int32Array(tracks); this.count = new Int32Array(tracks);
    this.key = new Array(tracks).fill(null); this.fr = new Array(tracks).fill(null); this.frKey = new Array(tracks).fill('');
    this.seenT = new Float64Array(tracks).fill(-1e9); this.sampT = new Float64Array(tracks).fill(-1e9); this.used = new Float64Array(tracks);
    this.seenP = new Float64Array(tracks * 3); this.seed = new Float32Array(tracks);
    // the head (this frame's nozzle) for each track fed this frame, and its values
    this.hP = new Float64Array(tracks * 3); this.hV = new Float64Array(tracks * 3); this.hR = new Float32Array(tracks); this.hH = new Float32Array(tracks); this.hS = new Float32Array(tracks); this.hA = new Float32Array(tracks);
    this.hT = new Float64Array(tracks).fill(-1e9); this.red = new Float32Array(tracks); // (the Redline Burn's share: the glow toward red)
    this.g = { w: 0, a: 0 }; this.sm = { w: 0, a: 0 }; this.q = [0, 0, 0]; this.lp = [0, 0, 0];
    this.idx = new Map();
    this.scratch = new Float64Array((samples + 1) * 3); // (the eye-relative points of the track being drawn)
    this.pw = new Float32Array((samples + 1) * 4); // (each point's glow w, a and smoke w, a)
    this.pu = new Float64Array(samples + 1); this.pk = new Uint8Array(samples + 1);
  }
  /** The track for a key, made (or the least recently fed one reused) where there is none. */
  track(key) {
    let i = this.idx.get(key);
    if (i !== undefined) return i;
    i = -1;
    for (let j = 0; j < this.T; j++) if (this.key[j] === null) { i = j; break; }
    if (i < 0) { i = 0; for (let j = 1; j < this.T; j++) if (this.used[j] < this.used[i]) i = j; this.idx.delete(this.key[i]); }
    this.key[i] = key; this.idx.set(key, i); this.count[i] = 0; this.head[i] = 0; this.seenT[i] = -1e9; this.sampT[i] = -1e9; this.hT[i] = -1e9; this.seed[i] = strSeed(key);
    return i;
  }
  /** One sample at slot (track i), at local p, born at tb, the run's length u. */
  push(i, p, v, tb, u, brk) {
    const N = this.N, s = i * N + this.head[i], o = s * 3;
    this.P[o] = p[0]; this.P[o + 1] = p[1]; this.P[o + 2] = p[2];
    this.V[o] = v[0]; this.V[o + 1] = v[1]; this.V[o + 2] = v[2];
    const ds = this.seed[i] * 6.283 + tb * 0.37, dr = TRAIL.smoke.drift * 0.001 * this.hA[i]; // (a contrail drifts slowly in the air; none in vacuum)
    this.Dr[o] = Math.cos(ds) * dr; this.Dr[o + 1] = Math.sin(ds) * dr; this.Dr[o + 2] = Math.sin(ds * 1.7) * dr * 0.5;
    this.B[s] = tb; this.U[s] = u; this.R[s] = this.hR[i]; this.H[s] = this.hH[i]; this.S[s] = this.hS[i]; this.A[s] = this.hA[i]; this.K[s] = brk ? 1 : 0;
    this.head[i] = (this.head[i] + 1) % N; if (this.count[i] < N) this.count[i]++;
  }
  /**
   * A nozzle fed this frame at game time t: key (the craft and the nozzle), its frame (fr, frKey), p (the plume's end, km in that frame), v (the exhaust's push, km/s in that frame), r (m), heat
   * (glow 0..1), smoke (smokeStrength), airK (contrailK). The samples since the last are laid along the way from the last frame's place to this one (none skipped, however slow the frame).
   */
  feed(key, fr, frKey, t, p, v, r, heat, smoke, airK, red = 0) {
    const i = this.track(key), N = this.N, o3 = i * 3;
    this.used[i] = t;
    this.hP[o3] = p[0]; this.hP[o3 + 1] = p[1]; this.hP[o3 + 2] = p[2]; this.hV[o3] = v[0]; this.hV[o3 + 1] = v[1]; this.hV[o3 + 2] = v[2];
    this.hR[i] = r; this.hH[i] = heat; this.hS[i] = smoke; this.hA[i] = airK; this.hT[i] = t; this.red[i] = red;
    const fresh = this.frKey[i] !== frKey || t - this.seenT[i] > TRAIL.gap || t < this.seenT[i];
    if (fresh) {
      this.fr[i] = fr; this.frKey[i] = frKey;
      this.push(i, p, v, t, 0, true);
      this.sampT[i] = t;
    } else {
      const t0 = this.seenT[i], dt = t - t0, step = 1 / TRAIL.hz;
      let n = Math.floor((t - this.sampT[i]) / step);
      if (n > TRAIL.hz) { this.sampT[i] = t - TRAIL.hz * step; n = TRAIL.hz; } // (a second at most laid at once)
      const sp = this.seenP, q = this.q;
      for (let k = 1; k <= n; k++) {
        const tb = this.sampT[i] + step, f = dt > 0 ? clamp01((tb - t0) / dt) : 1;
        q[0] = sp[o3] + (p[0] - sp[o3]) * f; q[1] = sp[o3 + 1] + (p[1] - sp[o3 + 1]) * f; q[2] = sp[o3 + 2] + (p[2] - sp[o3 + 2]) * f;
        const last = (i * N + (this.head[i] + N - 1) % N), lo = last * 3;
        const u = this.U[last] + Math.hypot(q[0] - this.P[lo], q[1] - this.P[lo + 1], q[2] - this.P[lo + 2]) * 1000;
        this.push(i, q, v, tb, u, false);
        this.sampT[i] = tb;
      }
    }
    this.seenT[i] = t; this.seenP[o3] = p[0]; this.seenP[o3 + 1] = p[1]; this.seenP[o3 + 2] = p[2];
  }
  /** Tracks whose newest sample has outlived both its ribbons let go. */
  prune(t) {
    for (let i = 0; i < this.T; i++) {
      if (this.key[i] === null) continue;
      if (this.hT[i] === t) continue;
      const n = this.count[i];
      if (!n) { this.free(i); continue; }
      const s = i * this.N + (this.head[i] + this.N - 1) % this.N;
      if (t - this.B[s] > Math.max(TRAIL.glow.life, smokeLife(this.A[s])) || t < this.B[s] - 1) this.free(i);
    }
  }
  free(i) { this.idx.delete(this.key[i]); this.key[i] = null; this.fr[i] = null; this.frKey[i] = ''; this.count[i] = 0; this.head[i] = 0; }
  /** Every track is let go (a new system, a jump). */
  reset() { for (let i = 0; i < this.T; i++) if (this.key[i] !== null) this.free(i); }
  /**
   * The ribbons into the particle list (gpu-fx.js FxList: ribbonSlot, Rgl, Rsm): for each live track, its points (the samples, oldest first, and this frame's nozzle where it was fed now) made
   * eye-relative meters by toEye(i, localP, out, o) (the track's frame, as the caller has it this frame; false: its frame is gone, the track let go). Returns { glow, smoke } instances laid.
   */
  ribbons(t, FX, toEye, tint = null) {
    let ng = 0, ns = 0;
    const N = this.N, X = this.scratch, PW = this.pw, PU = this.pu, PK = this.pk, tau = TRAIL.tau, G = TRAIL.glow, Sm = TRAIL.smoke;
    for (let i = 0; i < this.T; i++) {
      if (this.key[i] === null || !this.count[i]) continue;
      const n = this.count[i], first = (this.head[i] + N - n) % N, live = this.hT[i] === t;
      let m = 0, ok = true, red = 0;
      for (let j = 0; j < n; j++) {
        const s = i * N + (first + j) % N, o = s * 3, age = t - this.B[s];
        if (age > Math.max(G.life, smokeLife(this.A[s])) + 0.5) continue; // (long gone: older than both lives, but the one just past is kept, so the ribbon tapers to it)
        const e = Math.min(1, 1 - Math.exp(-age / tau)) * tau, mo = m * 3;
        const lx = this.P[o] + this.V[o] * e + this.Dr[o] * age, ly = this.P[o + 1] + this.V[o + 1] * e + this.Dr[o + 1] * age, lz = this.P[o + 2] + this.V[o + 2] * e + this.Dr[o + 2] * age;
        const pl = this.lp; pl[0] = lx; pl[1] = ly; pl[2] = lz;
        if (!toEye(i, pl, X, mo)) { ok = false; break; }
        const g = glowAt(age, this.H[s], this.R[s], this.g), sm = smokeAt(age, this.S[s], this.R[s], this.A[s], this.sm);
        PW[m * 4] = g.w; PW[m * 4 + 1] = g.a; PW[m * 4 + 2] = sm.w; PW[m * 4 + 3] = sm.a; PU[m] = this.U[s]; PK[m] = this.K[s];
        m++;
      }
      if (!ok) { this.free(i); continue; }
      if (live) {
        const o3 = i * 3, pl = this.lp, mo = m * 3;
        pl[0] = this.hP[o3]; pl[1] = this.hP[o3 + 1]; pl[2] = this.hP[o3 + 2];
        if (toEye(i, pl, X, mo)) {
          const g = glowAt(0, this.hH[i], this.hR[i], this.g), sm = smokeAt(0, this.hS[i], this.hR[i], this.hA[i], this.sm), last = i * N + (this.head[i] + N - 1) % N, lo = last * 3;
          PW[m * 4] = g.w; PW[m * 4 + 1] = g.a; PW[m * 4 + 2] = sm.w; PW[m * 4 + 3] = sm.a;
          PU[m] = this.U[last] + Math.hypot(pl[0] - this.P[lo], pl[1] - this.P[lo + 1], pl[2] - this.P[lo + 2]) * 1000; PK[m] = 0;
          m++;
        }
      }
      if (m < 2) continue;
      red = this.red[i];
      const seed = this.seed[i], aK = this.hA[i] >= 0 ? this.hA[i] : 0;
      const gc0 = G.outer[0] + (G.red[0] - G.outer[0]) * red, gc1 = G.outer[1] + (G.red[1] - G.outer[1]) * red, gc2 = G.outer[2] + (G.red[2] - G.outer[2]) * red;
      for (let j = 0; j + 1 < m; j++) {
        if (PK[j + 1]) continue; // (a new run starts there: not joined to the last)
        const jm = j > 0 && !PK[j] ? j - 1 : -1, jp = j + 2 < m && !PK[j + 2] ? j + 2 : -1;
        for (let kind = 0; kind < 2; kind++) {
          const aA = PW[j * 4 + 1 + kind * 2], aB = PW[(j + 1) * 4 + 1 + kind * 2];
          if (aA < 0.003 && aB < 0.003) continue;
          const o = FX.ribbonSlot(kind);
          if (o < 0) break;
          const A = kind ? FX.Rsm : FX.Rgl, j1 = j * 3, j2 = (j + 1) * 3;
          for (let c = 0; c < 3; c++) {
            const p1 = X[j1 + c], p2 = X[j2 + c];
            A[o + c] = jm >= 0 ? X[jm * 3 + c] : 2 * p1 - p2;
            A[o + 4 + c] = p1; A[o + 8 + c] = p2;
            A[o + 12 + c] = jp >= 0 ? X[jp * 3 + c] : 2 * p2 - p1;
          }
          A[o + 3] = aA; A[o + 7] = PW[j * 4 + kind * 2]; A[o + 11] = PW[(j + 1) * 4 + kind * 2]; A[o + 15] = aB;
          if (kind) { const c = tint || Sm.air, v = Sm.vac; A[o + 16] = v[0] + (c[0] - v[0]) * aK; A[o + 17] = v[1] + (c[1] - v[1]) * aK; A[o + 18] = v[2] + (c[2] - v[2]) * aK; ns++; } else { A[o + 16] = gc0; A[o + 17] = gc1; A[o + 18] = gc2; ng++; }
          A[o + 19] = kind;
          A[o + 20] = PU[j]; A[o + 21] = PU[j + 1]; A[o + 22] = 0.4; A[o + 23] = seed;
        }
      }
    }
    return { glow: ng, smoke: ns };
  }
}
