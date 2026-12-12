// A black hole's accretion disk, traced through bent light (used by render.js blackHole, which lays it over the lens).
//
// The disk is a volume: a slab of glowing gas with real thickness (flaring outward, soft top and bottom) from the
// innermost stable orbit (3 Schwarzschild radii) out. For a pixel near the hole the light ray is followed back from the
// eye past the hole as a Schwarzschild photon path. Its bending depends on one number, the impact parameter b (the
// ray's closest approach were it straight, in Schwarzschild radii), so the paths are made once (bendTable): u = rs/r
// against the turn angle φ, from  u'' = -u + 1.5 u²  with u = 0, u' = 1/b at the eye. The ray lies in one plane
// through the hole and the eye, at φ round from the eye's direction toward the pixel's, so its point at φ is
// r(φ)·(cos φ · c + sin φ · e) (c: toward the eye, e: the pixel's direction on the picture). The ray is marched in φ in
// a few dozen adaptive steps, fine where it is in the slab and long where it is not; at each step the gas there adds
// light and dims what's behind (optical depth along the path). That gives, with no special cases, the near side, the far
// side arched over and under the shadow (a second crossing of the plane, at φ + π), and the thin rings of the
// further crossings hugging the shadow. A ray that reaches u = 1 is in the horizon: black.
// The gas: hotter and whiter inward (T ∝ r^-3/4), orange then red outward, Doppler beaming and gravitational shift
// from its Keplerian speed (g³ on the brightness, g on the temperature, the side coming toward us brighter and bluer),
// streaks and clumps that orbit at Keplerian rates (faster inward) so the disk slowly swirls.
// Pure (no drawing): the renderer calls makeView once a frame and traceRay for each pixel.
import { hash, strHash } from '../render/gfx.js';

export const RS_ISCO = 3; // (innermost stable orbit, in Schwarzschild radii)
export const B_CRIT = (3 * Math.sqrt(3)) / 2; // (the shadow's impact parameter, 2.598 rs)
/**
 * The disk's look, a named style: 'soft' (the first: thick, hazy, warm) or 'sharp' (a thin slab, banded and streaked with
 * real gaps between the lanes, a crisp inner edge and photon ring, vivid colors). The in-flight default is this one
 * constant; a stage may set its own (star.diskStyle: the menu's scene 17 is 'sharp').
 */
export const DISK_STYLE = 'soft';
export const STYLES = ['soft', 'sharp'];
/** The quiet hole's activity (Sagittarius A*): a dim thick ring, as the Event Horizon Telescope shows it. */
export const QUIET = 0.06;

// ───────── the bent light: the photon paths ─────────
export const DPHI = 0.0125, NPHI = Math.round((5 * Math.PI) / DPHI) + 2;
let TABLE = null;
/** The impact parameters the table is made for: fine round the shadow's edge, sparser far out. */
function bGrid() {
  const bs = [0.02];
  for (let b = 0.1; b < 2.2; b += 0.1) bs.push(b);
  for (let b = 2.2; b < 3.2; b += 0.02) bs.push(+b.toFixed(3));
  for (let b = 3.2; b < 12; b += 0.05) bs.push(+b.toFixed(3));
  for (let b = 12; b <= 44; b *= 1.025) bs.push(b);
  return Float64Array.from(bs);
}
/**
 * The photon paths: U[i * NPHI + j] = u (= rs / r) at turn angle j · DPHI for the ray of impact parameter bs[i]; 0 once
 * it has gone out again, 1 once it is in the horizon. tot[i]: the angle it ends at (π + its deflection), Infinity if
 * it winds past the table or falls in.
 */
export function bendTable() {
  if (TABLE) return TABLE;
  const bs = bGrid(), nb = bs.length, U = new Float32Array(nb * NPHI), tot = new Float64Array(nb), fall = new Float64Array(nb);
  const h = DPHI / 2, acc = (u) => -u + 1.5 * u * u;
  for (let i = 0; i < nb; i++) {
    let u = 0, v = 1 / bs[i], peaked = false, dead = false, gone = false, up = 0;
    tot[i] = Infinity; fall[i] = Infinity;
    const row = i * NPHI;
    for (let j = 0; j < NPHI; j++) {
      U[row + j] = dead ? 1 : gone ? 0 : u;
      if (dead || gone) continue;
      up = u;
      for (let s = 0; s < 2; s++) {
        const k1u = v, k1v = acc(u), k2u = v + h * 0.5 * k1v, k2v = acc(u + h * 0.5 * k1u), k3u = v + h * 0.5 * k2v, k3v = acc(u + h * 0.5 * k2u), k4u = v + h * k3v, k4v = acc(u + h * k3u);
        u += (h / 6) * (k1u + 2 * k2u + 2 * k3u + k4u); v += (h / 6) * (k1v + 2 * k2v + 2 * k3v + k4v);
      }
      if (v < 0) peaked = true;
      if (u >= 1) { dead = true; fall[i] = (j + 1) * DPHI; }
      else if (peaked && u <= 0) { gone = true; tot[i] = (j + up / (up - u)) * DPHI; } // (where it crosses zero, between the steps)
    }
  }
  TABLE = { bs, nb, U, tot, fall };
  return TABLE;
}
/** The table's row at or below b (and how far between it and the next, 0..1). */
export function bRow(b, T = bendTable()) {
  const bs = T.bs;
  if (b <= bs[0]) return [0, 0];
  if (b >= bs[T.nb - 1]) return [T.nb - 2, 1];
  let lo = 0, hi = T.nb - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (bs[m] <= b) lo = m; else hi = m; }
  return [lo, (b - bs[lo]) / (bs[hi] - bs[lo])];
}
/** u at turn angle phi on the ray of impact parameter b (interpolated). */
export function uAt(b, phi, T = bendTable()) {
  const [i, f] = bRow(b, T), x = phi / DPHI, j = Math.max(0, Math.min(NPHI - 2, Math.floor(x))), q = x - j, a = i * NPHI + j, c = a + NPHI;
  const u0 = T.U[a] * (1 - f) + T.U[c] * f, u1 = T.U[a + 1] * (1 - f) + T.U[c + 1] * f;
  return u0 + (u1 - u0) * q;
}
/** How far a ray of impact parameter b is turned, rad (π + this is its path's angle): Infinity falling in or winding. */
export function deflection(b, T = bendTable()) {
  const [i, f] = bRow(b, T), t = T.tot[i] * (1 - f) + T.tot[i + 1] * f;
  return Number.isFinite(t) ? t - Math.PI : Infinity;
}
/** Where a ray crosses the disk's plane: [{ phi, r }] for each angle (up to the table's end) at which it is on it (r in rs, ≥ 1). cn = c·n, en = e·n. */
export function planeCrossings(b, cn, en, T = bendTable()) {
  const out = [], p0 = Math.atan2(-cn, en);
  for (let phi = p0 < 0 ? p0 + Math.PI : p0; phi < (NPHI - 2) * DPHI; phi += Math.PI) {
    if (phi < DPHI) continue;
    const u = uAt(b, phi, T);
    if (u > 1e-4 && u < 1) out.push({ phi, r: 1 / u });
  }
  return out;
}

// ───────── which holes have what ─────────
/**
 * What a black hole's gas is, from what the game knows of its system: { activity (0..1), n (the disk's normal), spin
 * (±1) } or null for none.
 *   - A lone black hole (no other star in its system): no disk at all, only the lens.
 *   - One with a companion star (star.b.companion) to feed it: a bright full disk, activity 0.6 to 1 by the system's seed.
 *   - Sagittarius A* and any other real, quiet galactic-center hole (a catalog id 'real:...'): the faint dim ring (QUIET).
 * st.activity / st.diskN / st.diskStyle (a stage's own) override.
 */
export function holeGas(st, scene) {
  if (!st || !st.b || st.b.cls !== 'BH') return null;
  const id = (scene && scene.sys && scene.sys.id) || '', seed = (scene && scene.seed) || 0;
  let a = st.activity;
  if (a == null) {
    if (/^real:/.test(id)) a = QUIET;
    else if (st.b.companion) a = 0.6 + 0.4 * hash(strHash(`${seed}:${id}`), 3, 91);
    else return null;
  }
  if (!(a > 0)) return null;
  const h = strHash(`${seed}:${id}:disk`), tilt = 0.15 + hash(h, 1, 5) * 1.0, az = hash(h, 2, 5) * Math.PI * 2;
  const n = st.diskN ? norm(st.diskN) : [Math.sin(tilt) * Math.cos(az), Math.sin(tilt) * Math.sin(az), Math.cos(tilt)];
  const style = STYLES.includes(st.diskStyle) ? st.diskStyle : DISK_STYLE;
  return { activity: a, n, spin: st.diskSpin || (hash(h, 3, 5) < 0.5 ? 1 : -1), seed: h, style };
}

// ───────── the gas ─────────
const norm = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sstep = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Black-body-ish color (0..1 channels, brightest = 1) by temperature, K: a table from 1500 to 20000 K, in log steps. */
const LUT_N = 256, LUT = new Float32Array(LUT_N * 3), LUT_S = new Float32Array(LUT_N * 3), T_LO = 1500, T_HI = 20000;
(function buildLut() {
  for (let i = 0; i < LUT_N; i++) {
    const T = T_LO * (T_HI / T_LO) ** (i / (LUT_N - 1)), t = T / 100;
    let r, g, b;
    r = t <= 66 ? 255 : 329.7 * (t - 60) ** -0.1332;
    g = t <= 66 ? 99.47 * Math.log(t) - 161.1 : 288.1 * (t - 60) ** -0.0755;
    b = t >= 66 ? 255 : t <= 19 ? 0 : 138.5 * Math.log(t - 10) - 305.0;
    r = Math.max(0, Math.min(255, r)); g = Math.max(0, Math.min(255, g)); b = Math.max(0, Math.min(255, b));
    const m = Math.max(r, g, b, 1);
    LUT[i * 3] = r / m; LUT[i * 3 + 1] = g / m; LUT[i * 3 + 2] = b / m;
    // (the sharp style's: the same hues, the weaker channels pulled down so the color stays vivid and does not wash to cream)
    LUT_S[i * 3] = (r / m) ** 2.4; LUT_S[i * 3 + 1] = (g / m) ** 2.4; LUT_S[i * 3 + 2] = (b / m) ** 2.4;
  }
})();

/** The streaks and clumps: a texture tiling round the disk (angle) and out (log radius), value noise of a few scales stretched along the orbit. */
const PN_W = 256, PN_H = 128, PAT = new Float32Array(PN_W * PN_H);
(function buildPattern() {
  const oct = [[4, 30, 0.42], [11, 70, 0.33], [30, 120, 0.25]];
  const cell = (cx, cy, nx, ny, s) => hash((((cx % nx) + nx) % nx) | 0, cy | 0, s);
  for (let y = 0; y < PN_H; y++) {
    for (let x = 0; x < PN_W; x++) {
      let v = 0;
      oct.forEach(([nx, ny, w], s) => {
        const fx = (x / PN_W) * nx, fy = (y / PN_H) * ny, x0 = Math.floor(fx), y0 = Math.floor(fy), tx = sstep(0, 1, fx - x0), ty = sstep(0, 1, fy - y0);
        const a = cell(x0, y0, nx, ny, 77 + s), b = cell(x0 + 1, y0, nx, ny, 77 + s), c = cell(x0, y0 + 1, nx, ny, 77 + s), d = cell(x0 + 1, y0 + 1, nx, ny, 77 + s);
        v += w * ((a + (b - a) * tx) * (1 - ty) + (c + (d - c) * tx) * ty);
      });
      PAT[y * PN_W + x] = v;
    }
  }
})();
const LNR0 = Math.log(RS_ISCO), LNR1 = Math.log(18);
function pattern(ang, R) {
  const fx = (((ang / (2 * Math.PI)) % 1) + 1) % 1 * PN_W, fy = Math.max(0, Math.min(PN_H - 1.001, ((Math.log(R) - LNR0) / (LNR1 - LNR0)) * PN_H));
  const x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0, x1 = (x0 + 1) % PN_W, o = y0 * PN_W, o1 = o + PN_W;
  return (PAT[o + x0] * (1 - tx) + PAT[o + x1] * tx) * (1 - ty) + (PAT[o1 + x0] * (1 - tx) + PAT[o1 + x1] * tx) * ty;
}
/** The pattern's turn in seconds of the game: Keplerian, so the inner gas goes round faster (a ring at 3 rs once in ~12 s). */
export const SWIRL = 2.7;
const RESET = 40; // (the shear is let go every RESET s, the two copies of the pattern crossfaded, so it never winds into a blur)

/** The parameters the gas has at an activity (0 quiet … 1 feeding). */
export function gasParams(a, style = 'soft') {
  const P = {
    style,
    rOut: 6.2 + 9.8 * a, // (a quiet ring reaches a few rs; a full disk some 16)
    kh: 3.0 - 2.4 * a, // (and is thick, a hot flow; a feeding disk thin)
    gain: 0.16 + 1.5 * Math.pow(a, 1.3),
    kappa: 0.3 + 0.8 * a,
    T0: 3900 + 3300 * a,
    ring: 0.25 + 0.8 * a, // (the thin photon ring's strength)
    ringW: 0.045, // (its width, as a fraction of the shadow's)
    expo: 2.2, // (the renderer's exposure on the gas's light)
    edge: 0.55, // (how far in rs the gas's inner edge fades in)
    outer: 0.55, // (where the outer fade starts, as a fraction of rOut)
    flat: false, // (a flat-topped, crisp-edged slab rather than a Gaussian)
    sat: false, // (the vivid colors)
    bandD: 0, bandK: 0, // (the lanes: their depth and their tightness in log radius)
    gapC: 0.12, // (how much gas the gaps between clumps still hold)
    punch: 0, // (how hard the streaks' contrast is pushed)
  };
  if (style === 'sharp') {
    // thinner and opaque (so a thin slab still reads as a solid band), crisp rims, bright lanes with dark gaps, vivid hues
    P.kh *= 0.4; P.kappa *= 1.8; P.gain *= 1.35; P.rOut *= 0.9; P.ring = 0.6 + 1.0 * a; P.ringW = 0.016; P.expo = 1.05; P.edge = 0.12; P.outer = 0.8;
    P.flat = true; P.sat = true; P.bandD = 0.9; P.bandK = 15; P.gapC = 0.0; P.punch = 1;
  }
  return P;
}
export const halfHeight = (a, R, style = 'soft') => halfH(gasParams(a, style), R);
const halfH = (P, R) => P.kh * R * (0.014 + 0.003 * R);
/** How far on the picture the gas can reach from the hole's middle, in rs (b). */
export const reachB = (a) => gasParams(a).rOut * 1.1 + 1.5;

/**
 * The view for a frame: the gas (holeGas), the direction to the eye c (a unit vector from the hole) and the picture's
 * right ex and up ey (world, square to c: ex × ey = c). All the dot products the ray needs, once.
 */
export function makeView(G, c, ex, ey, t = 0) {
  const n = G.n, p1 = norm(cross(n, Math.abs(n[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0])), p2 = cross(n, p1);
  const sw = (G.spin || 1);
  // (p1 × p2 = n turns the way the gas goes when spin = 1: for -1 the plane is flipped)
  const P = gasParams(G.activity, G.style), RD = radial(G.activity, P), cn_ = cross(c, n); // (E × c · n = E · (c × n): which way along the picture the gas comes toward us)
  const ph = ((t % RESET) + RESET) % RESET, wA = Math.sin((Math.PI * ph) / RESET) ** 2, tB = (t + RESET / 2) % RESET;
  return {
    G, P, RD, sw, T: bendTable(), cn: dot(n, c), nx: dot(n, ex), ny: dot(n, ey), c1: dot(c, p1), c2: dot(c, p2) * sw, x1: dot(ex, p1), x2: dot(ex, p2) * sw, y1: dot(ey, p1), y2: dot(ey, p2) * sw,
    sx: dot(ex, cn_), sy: dot(ey, cn_), sk: 1 / Math.max(0.15, Math.hypot(cn_[0], cn_[1], cn_[2])), tA: ph, tB, wA, rsInv: 1, seed: (G.seed % 997) * 0.01,
  };
}

/**
 * Trace one ray: the pixel at b rs from the hole's middle, in direction (ux, uy) on the picture. Writes into out:
 * out[0..2] the gas's light (linear, 0..inf), out[3] how much of what's behind it shows through (0 if the ray ends in the
 * horizon), and returns the number of steps taken.
 */
/** What the gas is at radius R, tabled (every 0.02 rs from 3): its Keplerian pull-round, speed, and the light it gives. Kept for the last activity asked. */
const RAD_N = 1000, RAD_STEP = 0.02;
let RADK = null, RAD = null; // (RADK: the activity and style it was made for)
function radial(a, P) {
  const key = `${a}|${P.style}`;
  if (RADK === key) return RAD;
  RADK = key;
  const f = new Float32Array(RAD_N * 6);
  for (let i = 0; i < RAD_N; i++) {
    const R = RS_ISCO + i * RAD_STEP, beta = Math.sqrt(0.5 / Math.max(0.8, R - 1));
    f[i * 6] = SWIRL * Math.pow(R, -1.5); f[i * 6 + 1] = beta; f[i * 6 + 2] = 1 / Math.sqrt(1 - beta * beta);
    f[i * 6 + 3] = P.gain * Math.pow(RS_ISCO / R, 2.1) * 3.4; f[i * 6 + 4] = Math.log((P.T0 * Math.pow(RS_ISCO / R, 0.75)) / T_LO); f[i * 6 + 5] = RS_ISCO / R;
  }
  RAD = f;
  return f;
}
const COS = new Float64Array(NPHI), SIN = new Float64Array(NPHI);
for (let j = 0; j < NPHI; j++) { COS[j] = Math.cos(j * DPHI); SIN[j] = Math.sin(j * DPHI); }
const WIN = new Int32Array(16);
export function traceRay(V, b, ux, uy, out) {
  const { T, P } = V, U = T.U;
  out[0] = out[1] = out[2] = 0; out[3] = 1;
  const [ib, fb] = bRow(b, T), rowA = ib * NPHI, rowB = rowA + NPHI, fa = 1 - fb;
  const en = ux * V.nx + uy * V.ny, E1 = ux * V.x1 + uy * V.y1, E2 = ux * V.x2 + uy * V.y2, cn = V.cn, c1 = V.c1, c2 = V.c2;
  const falls = b < B_CRIT * 0.995 ? 0 : 1; // (inside the shadow the ray ends in the horizon whatever is in front)
  const lut = P.sat ? LUT_S : LUT, sw = V.sw, rIn = RS_ISCO, rOut = P.rOut, kap = P.kappa, tA = V.tA, tB = V.tB, wA = V.wA, RD = V.RD, LT = Math.log(T_HI / T_LO), HLN = Math.log(T_LO);
  const uLo = 1 / (rOut * 1.25), uAtJ = (k) => U[rowA + k] * fa + U[rowB + k] * fb;
  // where along the path the ray can be in the gas: round each crossing of the disk's plane (the angles p0 + kπ) the
  // stretch in which it is within the slab's thickness of the plane; a ray running nearly in the plane has the whole path
  let nw = 0;
  const m = Math.hypot(cn, en), END = NPHI - 3;
  if (m < 0.45) { // (a ray this near the plane can run through the slab without crossing it: the whole path is looked over)
    let j0 = -1, prev = 0;
    for (let k = 1; k < END; k += 4) { const uk = uAtJ(k); if (uk >= uLo) { j0 = k; break; } if (uk < prev) break; prev = uk; }
    if (j0 < 0) { out[3] = falls; return 0; }
    WIN[0] = j0; WIN[1] = END; nw = 1;
  } else {
    let p0 = Math.atan2(-cn, en); if (p0 < 0) p0 += Math.PI;
    for (let phi = p0; phi < END * DPHI && nw < 7; phi += Math.PI) {
      const jc = Math.round(phi / DPHI);
      if (jc < 2) continue;
      const uc = uAtJ(jc);
      if (uc <= 1e-5) break;
      if (uc >= 0.999) { if (1 / uc < rIn - 0.5) break; }
      const rc = 1 / uc;
      if (rc < rIn - 0.6 || rc > rOut * 1.3) continue;
      const hc = halfH(P, Math.max(rc, rIn)), w = Math.min(1.6, (3.6 * hc) / (rc * m)), a = Math.max(1, Math.floor((phi - w) / DPHI)), c = Math.min(END, Math.ceil((phi + w) / DPHI));
      if (nw && a <= WIN[nw * 2 - 1]) WIN[nw * 2 - 1] = c; else { WIN[nw * 2] = a; WIN[nw * 2 + 1] = c; nw++; }
    }
    if (!nw) { out[3] = falls; return 0; }
  }
  let C0 = 0, C1 = 0, C2 = 0, trem = 1, steps = 0, dead = false;
  for (let wi = 0; wi < nw && trem > 0.02 && !dead; wi++) {
    let j = WIN[wi * 2];
    const jEnd = WIN[wi * 2 + 1];
    while (j < jEnd && trem > 0.02) {
      steps++;
      const u = U[rowA + j] * fa + U[rowB + j] * fb;
      if (u >= 0.999) { dead = true; break; }
      if (u <= 1e-5) break; // (out again)
      const up = ((U[rowA + j + 1] * fa + U[rowB + j + 1] * fb) - u) / DPHI, r = 1 / u, rp = -up / (u * u);
      const cp = COS[j], sp = SIN[j], q = cn * cp + en * sp;
      const z = r * q, pa = c1 * cp + E1 * sp, pb = c2 * cp + E2 * sp, R0 = r * Math.sqrt(pa * pa + pb * pb);
      const dz = rp * q + r * (-cn * sp + en * cp);
      const hh = halfH(P, R0 > rIn ? R0 : rIn), az = z < 0 ? -z : z;
      let step;
      if (az > 3.4 * hh || R0 < rIn - 0.3 || R0 > rOut * 1.15) {
        // out of the slab: stride toward it as fast as the path's climb allows
        const need = az > 3.4 * hh ? (az - 2.8 * hh) / ((dz < 0 ? -dz : dz) + 1e-4) : 0.06;
        step = Math.max(1, Math.min(R0 < rIn - 0.3 ? 6 : 20, Math.floor((0.7 * need) / DPHI)));
        j += step; continue;
      }
      // in the slab: the gas here and the path's length over this step (sized to the slab's thickness and the gas's scale)
      const dsr = Math.sqrt(rp * rp + r * r), dza = (dz < 0 ? -dz : dz);
      step = Math.max(1, Math.min(14, Math.round(Math.min((0.55 * hh) / (dza + 0.05 * dsr), (0.2 * R0) / dsr) / DPHI)));
      const R = R0 > rIn ? R0 : rIn, ds = dsr * DPHI * step;
      const zz = z / hh, zq = zz * zz, dens = Math.exp(-0.5 * (P.flat ? zq * zq : zq)) * sstep(rIn - 0.2, rIn + P.edge, R) * (1 - sstep(rOut * P.outer, rOut, R));
      if (dens > 0.004) {
        const Pa = r * pa, Pb = r * pb;
        // the gas's speed (Keplerian, a static observer's: β = √(1/2(r−1))), its direction n × P, against the light's way out
        const ri = Math.min(RAD_N - 1, ((R - rIn) * 50) | 0) * 6, beta = RD[ri + 1], gam = RD[ri + 2];
        const dPa = rp * pa + r * (-c1 * sp + E1 * cp), dPb = rp * pb + r * (-c2 * sp + E2 * cp), dl = Math.sqrt(dPa * dPa + dPb * dPb + dz * dz) || 1;
        const rr = Math.sqrt(Pa * Pa + Pb * Pb) || 1, cosT = (Pb * dPa - Pa * dPb) / (rr * dl); // (v̂ · k̂: v̂ = (−Pb, Pa)/rr, k̂ = −dP/dφ/dl)
        const g = (1 / (gam * (1 - beta * cosT))) * Math.sqrt(1 - 1 / (r > 1.05 ? r : 1.05)), lg = Math.log(g);
        // the pattern: streaks and clumps orbiting at Keplerian rates, two copies crossfaded as the shear is let go
        const ang = Math.atan2(Pb, Pa), om = RD[ri] * sw;
        let pv = 0;
        if (wA > 0.03) pv += wA * pattern(ang - om * tA, R);
        if (wA < 0.97) pv += (1 - wA) * pattern(ang - om * tB + 1.7, R);
        let clump;
        if (P.punch) {
          // lanes (concentric, bent by the streaks) and streaks with real gaps between them
          const lane = sstep(0.3, 0.6, 0.5 + 0.5 * Math.sin(Math.log(R) * P.bandK + pv * 3.1)), x = sstep(0.25, 0.8, pv * 1.9 - 0.15);
          clump = P.gapC + 3.0 * (1 - P.bandD + P.bandD * lane) * (0.15 + 0.85 * x);
        } else { const x = Math.max(0, pv * 2.4 - 0.7); clump = P.gapC + 2.6 * x * Math.sqrt(x); }
        const dtau = kap * dens * ds * (0.4 + 0.6 * clump) * (0.3 + 0.7 * RD[ri + 5]), e = Math.exp(-dtau);
        let li = Math.round(((RD[ri + 4] + lg + 0.35 * (pv - 0.5)) / LT) * (LUT_N - 1)); li = (li < 0 ? 0 : li > LUT_N - 1 ? LUT_N - 1 : li) * 3;
        const a = trem * (1 - e) * RD[ri + 3] * clump * Math.exp(3.2 * lg);
        trem *= e;
        C0 += a * lut[li]; C1 += a * lut[li + 1]; C2 += a * lut[li + 2];
      }
      j += step;
    }
  }
  out[0] = C0; out[1] = C1; out[2] = C2; out[3] = dead ? 0 : trem * falls;
  return steps;
}

/**
 * The thin photon ring hugging the shadow's edge, which the traced rays (a few turns only) leave too thin to see: its
 * light (a warm white) at impact parameter b, more on the side coming toward us. s: the side, -1..1.
 */
export function photonRing(P, b, s, minW = 0) {
  const x = (b - B_CRIT * 1.03) / Math.max(B_CRIT * (P.ringW || 0.045), minW);
  return P.ring * Math.exp(-x * x) * (0.55 + 0.6 * (s + 1)) * (b >= B_CRIT * 0.99 ? 1 : 0);
}
